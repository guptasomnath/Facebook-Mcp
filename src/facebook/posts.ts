/** Facebook Page posts: read, text/link, photos, videos and reels. */
import { env } from '../config/env.js';
import {
  GRAPH_VIDEO_URL,
  graphGet,
  graphPost,
  type GraphParams,
  type Paged,
} from './graphClient.js';

export interface GraphPost {
  id: string;
  message?: string;
  created_time: string;
  permalink_url?: string;
  full_picture?: string;
  status_type?: string;
  attachments?: { data: { media_type?: string; url?: string; title?: string }[] };
  reactions?: { summary?: { total_count?: number } };
  comments?: { summary?: { total_count?: number } };
  shares?: { count?: number };
}

const POST_FIELDS = [
  'id',
  'message',
  'created_time',
  'permalink_url',
  'full_picture',
  'status_type',
  'attachments{media_type,url,title}',
  'reactions.summary(total_count).limit(0)',
  'comments.summary(total_count).limit(0)',
  'shares',
].join(',');

export interface GetPostsOptions {
  limit: number;
  after?: string;
  /** Unix seconds */
  since?: number;
  /** Unix seconds */
  until?: number;
}

/** Posts published by the Page (newest first). */
export function getPagePosts(pageId: string, pageToken: string, options: GetPostsOptions) {
  return graphGet<Paged<GraphPost>>(`${pageId}/posts`, {
    accessToken: pageToken,
    params: { fields: POST_FIELDS, ...options },
  });
}

export interface FeedPostInput {
  message?: string;
  link?: string;
  /** IDs of unpublished photos to attach (multi-photo post). */
  attachedMediaIds?: string[];
  /** Unix seconds. When set the post is scheduled instead of published now. */
  scheduledPublishTime?: number;
}

/** Text, link or multi-photo post. */
export function createFeedPost(pageId: string, pageToken: string, input: FeedPostInput) {
  const params: GraphParams = { message: input.message, link: input.link };

  input.attachedMediaIds?.forEach((mediaId, index) => {
    params[`attached_media[${index}]`] = JSON.stringify({ media_fbid: mediaId });
  });

  if (input.scheduledPublishTime) {
    params.published = false;
    params.scheduled_publish_time = input.scheduledPublishTime;
  }

  return graphPost<{ id: string }>(`${pageId}/feed`, { accessToken: pageToken, params });
}

export interface PhotoInput {
  url: string;
  message?: string;
  /** false = upload only (to attach to a multi-photo post later). */
  published: boolean;
  /** Required for unpublished photos used in a scheduled post. */
  temporary?: boolean;
  scheduledPublishTime?: number;
}

/** Uploads a photo from a public URL. Returns the photo id and (if published) the post id. */
export function uploadPhoto(pageId: string, pageToken: string, input: PhotoInput) {
  return graphPost<{ id: string; post_id?: string }>(`${pageId}/photos`, {
    accessToken: pageToken,
    params: {
      url: input.url,
      message: input.message,
      published: input.published,
      temporary: input.temporary,
      scheduled_publish_time: input.scheduledPublishTime,
    },
  });
}

export interface VideoInput {
  fileUrl: string;
  title?: string;
  description?: string;
  scheduledPublishTime?: number;
}

/** Regular Page video from a public URL. Facebook downloads and processes it in the background. */
export function uploadVideoFromUrl(pageId: string, pageToken: string, input: VideoInput) {
  const scheduled = input.scheduledPublishTime !== undefined;
  return graphPost<{ id: string }>(`${pageId}/videos`, {
    baseUrl: GRAPH_VIDEO_URL,
    accessToken: pageToken,
    params: {
      file_url: input.fileUrl,
      title: input.title,
      description: input.description,
      published: scheduled ? false : undefined,
      scheduled_publish_time: input.scheduledPublishTime,
    },
  });
}

/**
 * Facebook Reel from a public URL. Three steps:
 * 1. start an upload session  2. tell Facebook the file URL  3. finish + publish.
 */
export async function publishReelFromUrl(
  pageId: string,
  pageToken: string,
  input: { videoUrl: string; description?: string },
): Promise<{ videoId: string }> {
  const session = await graphPost<{ video_id: string; upload_url?: string }>(
    `${pageId}/video_reels`,
    { accessToken: pageToken, params: { upload_phase: 'start' } },
  );

  const uploadUrl =
    session.upload_url ??
    `https://rupload.facebook.com/video-upload/${env.FB_GRAPH_VERSION}/${session.video_id}`;
  await graphPost<{ success: boolean }>(uploadUrl, {
    headers: { Authorization: `OAuth ${pageToken}`, file_url: input.videoUrl },
  });

  await graphPost<{ success: boolean }>(`${pageId}/video_reels`, {
    accessToken: pageToken,
    params: {
      upload_phase: 'finish',
      video_id: session.video_id,
      video_state: 'PUBLISHED',
      description: input.description,
    },
  });

  return { videoId: session.video_id };
}

/** Public link to a post/photo/video. Facebook returns some of these as relative paths. */
export async function getPermalink(objectId: string, pageToken: string): Promise<string | undefined> {
  const response = await graphGet<{ permalink_url?: string }>(objectId, {
    accessToken: pageToken,
    params: { fields: 'permalink_url' },
  });
  const link = response.permalink_url;
  if (!link) return undefined;
  return link.startsWith('/') ? `https://www.facebook.com${link}` : link;
}
