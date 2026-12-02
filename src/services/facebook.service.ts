/** Facebook Page features used by the AI: read posts, create text/photo/video posts. */
import type { PostType } from '../db/types.js';
import {
  createFeedPost,
  getPagePosts,
  getPermalink,
  publishReelFromUrl,
  uploadPhoto,
  uploadVideoFromUrl,
  type GraphPost,
} from '../facebook/posts.js';
import { publishJobsRepo } from '../repositories/publishJobs.repo.js';
import { AppError, errorMessage } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { resolvePage, withFacebookErrors, type PageContext } from './pageContext.js';
import { toPublishResult, type PublishResult } from './publishResult.js';

// ─── Read ──────────────────────────────────────────────────────────────────

export interface GetPostsInput {
  page?: string;
  limit: number;
  after?: string;
  since?: string;
  until?: string;
}

export async function getPosts(input: GetPostsInput) {
  const { page, token } = await resolvePage(input.page);

  const response = await withFacebookErrors(page, () =>
    getPagePosts(page.fbPageId, token, {
      limit: input.limit,
      after: input.after,
      since: toUnixSeconds(input.since),
      until: toUnixSeconds(input.until),
    }),
  );

  return {
    page: { id: page.fbPageId, name: page.name },
    posts: response.data.map(simplifyPost),
    /** Pass as `after` to get the next (older) page of posts. */
    nextCursor: response.paging?.next ? response.paging.cursors?.after : undefined,
  };
}

function simplifyPost(post: GraphPost) {
  return {
    id: post.id,
    message: post.message,
    createdTime: post.created_time,
    permalink: post.permalink_url,
    type: post.status_type,
    imageUrl: post.full_picture,
    attachments: post.attachments?.data.map((a) => ({ type: a.media_type, url: a.url, title: a.title })),
    reactions: post.reactions?.summary?.total_count ?? 0,
    comments: post.comments?.summary?.total_count ?? 0,
    shares: post.shares?.count ?? 0,
  };
}

// ─── Publish ───────────────────────────────────────────────────────────────

export interface TextPostInput {
  page?: string;
  message: string;
  link?: string;
  scheduleAt?: string;
}

export async function createTextPost(input: TextPostInput): Promise<PublishResult> {
  const scheduledTime = toScheduledTime(input.scheduleAt);
  const context = await resolvePage(input.page);

  return runFacebookPublish(context, 'text', input, Boolean(scheduledTime), async () => {
    const post = await createFeedPost(context.page.fbPageId, context.token, {
      message: input.message,
      link: input.link,
      scheduledPublishTime: scheduledTime,
    });
    return { postId: post.id };
  });
}

export interface PhotoPostInput {
  page?: string;
  imageUrls: string[];
  caption?: string;
  scheduleAt?: string;
}

export async function createPhotoPost(input: PhotoPostInput): Promise<PublishResult> {
  const scheduledTime = toScheduledTime(input.scheduleAt);
  const isScheduled = Boolean(scheduledTime);
  const context = await resolvePage(input.page);
  const { fbPageId } = context.page;

  return runFacebookPublish(context, 'photo', input, isScheduled, async () => {
    // One photo: a single upload creates the post.
    if (input.imageUrls.length === 1) {
      const photo = await uploadPhoto(fbPageId, context.token, {
        url: input.imageUrls[0],
        message: input.caption,
        published: !isScheduled,
        scheduledPublishTime: scheduledTime,
      });
      return { postId: photo.post_id ?? photo.id };
    }

    // Several photos: upload each unpublished, then attach them all to one feed post.
    const photoIds: string[] = [];
    for (const url of input.imageUrls) {
      const photo = await uploadPhoto(fbPageId, context.token, {
        url,
        published: false,
        temporary: isScheduled,
      });
      photoIds.push(photo.id);
    }
    const post = await createFeedPost(fbPageId, context.token, {
      message: input.caption,
      attachedMediaIds: photoIds,
      scheduledPublishTime: scheduledTime,
    });
    return { postId: post.id };
  });
}

export interface VideoPostInput {
  page?: string;
  videoUrl: string;
  format: 'video' | 'reel';
  title?: string;
  description?: string;
  scheduleAt?: string;
}

export async function createVideoPost(input: VideoPostInput): Promise<PublishResult> {
  if (input.format === 'reel' && input.scheduleAt) {
    throw new AppError('Scheduling is not supported for reels. Remove scheduleAt or use format "video".');
  }
  const scheduledTime = toScheduledTime(input.scheduleAt);
  const context = await resolvePage(input.page);
  const { fbPageId } = context.page;
  const processingNote = 'Facebook may take a few minutes to process the video before it is visible.';

  if (input.format === 'reel') {
    return runFacebookPublish(
      context,
      'reel',
      input,
      false,
      async () => {
        const reel = await publishReelFromUrl(fbPageId, context.token, {
          videoUrl: input.videoUrl,
          description: input.description,
        });
        return { postId: reel.videoId };
      },
      processingNote,
    );
  }

  return runFacebookPublish(
    context,
    'video',
    input,
    Boolean(scheduledTime),
    async () => {
      const video = await uploadVideoFromUrl(fbPageId, context.token, {
        fileUrl: input.videoUrl,
        title: input.title,
        description: input.description,
        scheduledPublishTime: scheduledTime,
      });
      return { postId: video.id };
    },
    processingNote,
  );
}

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Records a publish job, runs the Facebook calls, and stores the outcome.
 * Every publish attempt (success or failure) is visible on the admin page.
 */
async function runFacebookPublish(
  context: PageContext,
  postType: PostType,
  payload: object,
  isScheduled: boolean,
  publish: () => Promise<{ postId: string }>,
  note?: string,
): Promise<PublishResult> {
  const { page, token } = context;
  const job = await publishJobsRepo.create({
    pageId: page.id,
    fbPageId: page.fbPageId,
    platform: 'facebook',
    postType,
    payload: { ...payload },
  });

  try {
    const { postId } = await withFacebookErrors(page, publish);
    const permalink = await getPermalink(postId, token).catch((error) => {
      logger.debug({ postId, error: errorMessage(error) }, 'Could not load permalink');
      return undefined;
    });

    const finishedJob = await publishJobsRepo.update(job.id, {
      status: isScheduled ? 'scheduled' : 'published',
      externalId: postId,
      permalink: permalink ?? null,
    });
    return toPublishResult(finishedJob, note);
  } catch (error) {
    await publishJobsRepo.update(job.id, { status: 'failed', error: errorMessage(error) });
    throw error;
  }
}

/** ISO date → Unix seconds (undefined stays undefined). */
function toUnixSeconds(isoDate?: string): number | undefined {
  return isoDate ? Math.floor(new Date(isoDate).getTime() / 1000) : undefined;
}

const MIN_SCHEDULE_AHEAD_SECONDS = 10 * 60;

/** Facebook only accepts scheduled times at least 10 minutes in the future. */
function toScheduledTime(scheduleAt?: string): number | undefined {
  const seconds = toUnixSeconds(scheduleAt);
  if (seconds === undefined) return undefined;

  const earliest = Math.floor(Date.now() / 1000) + MIN_SCHEDULE_AHEAD_SECONDS;
  if (seconds < earliest) {
    throw new AppError('scheduleAt must be at least 10 minutes in the future.');
  }
  return seconds;
}
