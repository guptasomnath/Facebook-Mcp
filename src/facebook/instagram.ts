/**
 * Instagram (professional account linked to a Facebook Page).
 *
 * Publishing is always two steps:
 *   1. create a "media container" from a PUBLIC media URL (Instagram downloads it)
 *   2. once the container status is FINISHED, publish it
 */
import { graphGet, graphPost, type GraphParams, type Paged } from './graphClient.js';

export type MediaKind = 'image' | 'video';

export interface MediaItem {
  url: string;
  type: MediaKind;
}

export type ContainerStatus = 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED';

export interface InstagramMedia {
  id: string;
  caption?: string;
  media_type: string;
  media_product_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp: string;
  like_count?: number;
  comments_count?: number;
}

/** Graph API parameters for each kind of container. */
export const containerParams = {
  image: (imageUrl: string, caption?: string): GraphParams => ({
    image_url: imageUrl,
    caption,
  }),

  reel: (videoUrl: string, caption?: string, shareToFeed?: boolean): GraphParams => ({
    media_type: 'REELS',
    video_url: videoUrl,
    caption,
    share_to_feed: shareToFeed,
  }),

  story: (item: MediaItem): GraphParams =>
    item.type === 'image'
      ? { media_type: 'STORIES', image_url: item.url }
      : { media_type: 'STORIES', video_url: item.url },

  carouselItem: (item: MediaItem): GraphParams =>
    item.type === 'image'
      ? { image_url: item.url, is_carousel_item: true }
      : { media_type: 'VIDEO', video_url: item.url, is_carousel_item: true },

  carousel: (childContainerIds: string[], caption?: string): GraphParams => ({
    media_type: 'CAROUSEL',
    children: childContainerIds.join(','),
    caption,
  }),
};

export function createContainer(igUserId: string, pageToken: string, params: GraphParams) {
  return graphPost<{ id: string }>(`${igUserId}/media`, { accessToken: pageToken, params });
}

export function getContainerStatus(containerId: string, pageToken: string) {
  return graphGet<{ status_code: ContainerStatus; status?: string }>(containerId, {
    accessToken: pageToken,
    params: { fields: 'status_code,status' },
  });
}

export function publishContainer(igUserId: string, pageToken: string, containerId: string) {
  return graphPost<{ id: string }>(`${igUserId}/media_publish`, {
    accessToken: pageToken,
    params: { creation_id: containerId },
  });
}

export async function getMediaPermalink(mediaId: string, pageToken: string) {
  const media = await graphGet<{ permalink?: string }>(mediaId, {
    accessToken: pageToken,
    params: { fields: 'permalink' },
  });
  return media.permalink;
}

/** How many posts were published through the API in the last 24 hours, and the limit. */
export async function getPublishingQuota(igUserId: string, pageToken: string) {
  const response = await graphGet<{
    data: { quota_usage: number; config?: { quota_total: number } }[];
  }>(`${igUserId}/content_publishing_limit`, {
    accessToken: pageToken,
    params: { fields: 'quota_usage,config' },
  });
  const entry = response.data[0];
  if (!entry?.config) return undefined;
  return { used: entry.quota_usage, total: entry.config.quota_total };
}

export function getMedia(
  igUserId: string,
  pageToken: string,
  options: { limit: number; after?: string },
) {
  return graphGet<Paged<InstagramMedia>>(`${igUserId}/media`, {
    accessToken: pageToken,
    params: {
      fields:
        'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count',
      ...options,
    },
  });
}
