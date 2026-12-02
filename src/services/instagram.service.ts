/**
 * Instagram features used by the AI.
 *
 * Flow of a publish job:
 *   publishToInstagram()  → creates media container(s), job status = "processing"
 *   advanceInstagramJob() → checks processing; publishes once Instagram is ready
 *                           (called right away, by the background worker, and by get_publish_status)
 */
import type { Page, PublishJob } from '../db/types.js';
import {
  containerParams,
  createContainer,
  getContainerStatus,
  getMedia,
  getMediaPermalink,
  getPublishingQuota,
  publishContainer,
  type ContainerStatus,
  type MediaItem,
} from '../facebook/instagram.js';
import { pagesRepo, readPageToken } from '../repositories/pages.repo.js';
import { publishJobsRepo, type PublishJobChanges } from '../repositories/publishJobs.repo.js';
import { AppError, errorMessage } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { resolvePage, withFacebookErrors, type PageContext } from './pageContext.js';
import { toPublishResult, type PublishResult } from './publishResult.js';

export type InstagramPostType = 'image' | 'carousel' | 'reel' | 'story';

export interface InstagramPublishInput {
  page?: string;
  postType: InstagramPostType;
  media: MediaItem[];
  caption?: string;
  shareReelToFeed?: boolean;
}

/** How long a tool call waits for Instagram before returning "processing". */
const WAIT_FOR_PUBLISH_MS = 25_000;
const POLL_EVERY_MS = 3_000;

// ─── Read ──────────────────────────────────────────────────────────────────

export async function getInstagramPosts(input: { page?: string; limit: number; after?: string }) {
  const { page, token } = await resolvePage(input.page);
  const igUserId = requireInstagram(page);

  const response = await withFacebookErrors(page, () =>
    getMedia(igUserId, token, { limit: input.limit, after: input.after }),
  );

  return {
    instagramAccount: { id: igUserId, username: page.igUsername },
    posts: response.data.map((media) => ({
      id: media.id,
      caption: media.caption,
      type: media.media_product_type === 'REELS' ? 'REEL' : media.media_type,
      mediaUrl: media.media_url,
      thumbnailUrl: media.thumbnail_url,
      permalink: media.permalink,
      timestamp: media.timestamp,
      likes: media.like_count ?? 0,
      comments: media.comments_count ?? 0,
    })),
    nextCursor: response.paging?.next ? response.paging.cursors?.after : undefined,
  };
}

// ─── Publish ───────────────────────────────────────────────────────────────

export async function publishToInstagram(input: InstagramPublishInput): Promise<PublishResult> {
  validateMedia(input);
  const context = await resolvePage(input.page);
  const igUserId = requireInstagram(context.page);
  await ensureQuotaAvailable(context, igUserId);

  const job = await publishJobsRepo.create({
    pageId: context.page.id,
    fbPageId: context.page.fbPageId,
    platform: 'instagram',
    postType: input.postType,
    payload: { ...input },
    status: 'processing',
  });

  try {
    const containers = await withFacebookErrors(context.page, () =>
      createContainers(igUserId, context.token, input),
    );
    await publishJobsRepo.update(job.id, containers);
  } catch (error) {
    await publishJobsRepo.update(job.id, { status: 'failed', error: errorMessage(error) });
    throw error;
  }

  const finalJob = await waitUntilDone(job.id, WAIT_FOR_PUBLISH_MS);
  return toPublishResult(finalJob);
}

/** Step 1: create the container(s) Instagram will download and process. */
async function createContainers(
  igUserId: string,
  token: string,
  input: InstagramPublishInput,
): Promise<PublishJobChanges> {
  const [first] = input.media;

  switch (input.postType) {
    case 'image': {
      const container = await createContainer(igUserId, token, containerParams.image(first.url, input.caption));
      return { containerId: container.id };
    }
    case 'reel': {
      const params = containerParams.reel(first.url, input.caption, input.shareReelToFeed);
      const container = await createContainer(igUserId, token, params);
      return { containerId: container.id };
    }
    case 'story': {
      const container = await createContainer(igUserId, token, containerParams.story(first));
      return { containerId: container.id };
    }
    case 'carousel': {
      // The carousel container itself is created later, once every item has finished processing.
      const childContainerIds: string[] = [];
      for (const item of input.media) {
        const child = await createContainer(igUserId, token, containerParams.carouselItem(item));
        childContainerIds.push(child.id);
      }
      return { childContainerIds };
    }
  }
}

// ─── Progress (step 2) ─────────────────────────────────────────────────────

/** Jobs currently being advanced, so the worker and a tool call never publish the same job twice. */
const jobsInProgress = new Set<string>();

/** Moves a "processing" Instagram job one step forward. Safe to call any number of times. */
export async function advanceInstagramJob(jobId: string): Promise<PublishJob | undefined> {
  if (jobsInProgress.has(jobId)) return publishJobsRepo.findById(jobId);
  jobsInProgress.add(jobId);

  try {
    const job = await publishJobsRepo.findById(jobId);
    if (!job || job.platform !== 'instagram' || job.status !== 'processing') return job;

    const page = job.pageId ? await pagesRepo.findById(job.pageId) : undefined;
    if (!page?.igUserId) {
      return publishJobsRepo.update(job.id, {
        status: 'failed',
        error: 'The page or its Instagram account is no longer connected.',
      });
    }

    try {
      const changes = await withFacebookErrors(page, () => nextStep(job, page));
      return changes ? publishJobsRepo.update(job.id, changes) : job;
    } catch (error) {
      return publishJobsRepo.update(job.id, { status: 'failed', error: errorMessage(error) });
    }
  } finally {
    jobsInProgress.delete(jobId);
  }
}

/** Returns the changes to save, or null when Instagram is still processing. */
async function nextStep(job: PublishJob, page: Page): Promise<PublishJobChanges | null> {
  const igUserId = page.igUserId!;
  const token = readPageToken(page);

  // Carousel: wait for every item, then create the carousel container.
  if (!job.containerId && job.childContainerIds?.length) {
    const statuses = await Promise.all(
      job.childContainerIds.map((id) => getContainerStatus(id, token)),
    );
    const broken = statuses.find((s) => isFailed(s.status_code));
    if (broken) {
      return { status: 'failed', error: `A carousel item could not be processed: ${broken.status ?? broken.status_code}` };
    }
    if (!statuses.every((s) => s.status_code === 'FINISHED')) return null;

    const caption = (job.payload as Partial<InstagramPublishInput>).caption;
    const carousel = await createContainer(
      igUserId,
      token,
      containerParams.carousel(job.childContainerIds, caption),
    );
    return { containerId: carousel.id }; // published on the next step
  }

  if (!job.containerId) {
    return { status: 'failed', error: 'No Instagram media container was created.' };
  }

  const container = await getContainerStatus(job.containerId, token);
  switch (container.status_code) {
    case 'IN_PROGRESS':
      return null;
    case 'ERROR':
    case 'EXPIRED':
      return {
        status: 'failed',
        error: `Instagram could not process the media: ${container.status ?? container.status_code}`,
      };
    case 'PUBLISHED':
      return { status: 'published' };
    case 'FINISHED': {
      const media = await publishContainer(igUserId, token, job.containerId);
      const permalink = await getMediaPermalink(media.id, token).catch(() => undefined);
      return { status: 'published', externalId: media.id, permalink: permalink ?? null };
    }
  }
}

/** Advances the job until it is no longer processing, or the time runs out. */
async function waitUntilDone(jobId: string, timeoutMs: number): Promise<PublishJob> {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const job = await advanceInstagramJob(jobId);
    if (!job) throw new AppError(`Publish job ${jobId} not found.`, 'NOT_FOUND');
    if (job.status !== 'processing' || Date.now() + POLL_EVERY_MS > deadline) return job;
    await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
  }
}

// ─── Validation ────────────────────────────────────────────────────────────

function validateMedia({ postType, media }: InstagramPublishInput): void {
  const kinds = media.map((m) => m.type);

  switch (postType) {
    case 'image':
      if (media.length !== 1 || kinds[0] !== 'image') {
        throw new AppError('An Instagram "image" post needs exactly one item with type "image".');
      }
      return;
    case 'reel':
      if (media.length !== 1 || kinds[0] !== 'video') {
        throw new AppError('An Instagram "reel" needs exactly one item with type "video".');
      }
      return;
    case 'story':
      if (media.length !== 1) {
        throw new AppError('An Instagram "story" needs exactly one image or video.');
      }
      return;
    case 'carousel':
      if (media.length < 2 || media.length > 10) {
        throw new AppError('An Instagram "carousel" needs between 2 and 10 items.');
      }
      return;
  }
}

function requireInstagram(page: Page): string {
  if (!page.igUserId) {
    throw new AppError(
      `Page "${page.name}" has no linked Instagram professional account. Link one in Meta Business Suite, then the admin must log in again.`,
      'NOT_FOUND',
    );
  }
  return page.igUserId;
}

/** Instagram allows a limited number of API posts per 24 hours. */
async function ensureQuotaAvailable(context: PageContext, igUserId: string): Promise<void> {
  const quota = await getPublishingQuota(igUserId, context.token).catch((error) => {
    // The quota check is a courtesy — if it fails, let the publish call report the real problem.
    logger.warn({ error: errorMessage(error) }, 'Could not read Instagram publishing quota');
    return undefined;
  });

  if (quota && quota.used >= quota.total) {
    throw new AppError(
      `Instagram publishing limit reached (${quota.used}/${quota.total} posts in the last 24 hours). Try again later.`,
      'RATE_LIMITED',
    );
  }
}

function isFailed(status: ContainerStatus): boolean {
  return status === 'ERROR' || status === 'EXPIRED';
}
