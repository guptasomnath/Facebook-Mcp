/**
 * TypeScript shapes of the database rows, as the repositories return them (camelCase).
 * The tables themselves are defined in ./migrations/*.sql — keep the two in sync.
 */

export type ConnectionStatus = 'active' | 'needs_relogin';
export type Platform = 'facebook' | 'instagram';
export type JobStatus =
  | 'pending' // created, not sent to Facebook yet
  | 'processing' // Instagram is still processing the media
  | 'scheduled' // accepted by Facebook, will go live later
  | 'published'
  | 'failed';

export type PostType = 'text' | 'photo' | 'video' | 'reel' | 'image' | 'carousel' | 'story';

/** One row per admin who logged in with Facebook (table `fb_connections`). */
export interface FbConnection {
  id: string;
  fbUserId: string;
  name: string;
  /** Long-lived user token (~60 days), encrypted. Only used to refresh the page list. */
  userTokenEnc: string;
  tokenExpiresAt: Date | null;
  scopes: string[];
  status: ConnectionStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Facebook Pages the admin manages, with the token used to post as the page (table `pages`). */
export interface Page {
  id: string;
  connectionId: string;
  fbPageId: string;
  name: string;
  /** Page access token, encrypted. Does not expire on a timer. */
  pageTokenEnc: string;
  /** Linked Instagram professional account (null if none). */
  igUserId: string | null;
  igUsername: string | null;
  /** Only pages the admin enabled are visible to the AI. */
  aiEnabled: boolean;
  /** Used when the AI does not say which page to use. */
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Every publish attempt (table `publish_jobs`). */
export interface PublishJob {
  id: string;
  pageId: string | null;
  fbPageId: string;
  platform: Platform;
  postType: PostType;
  /** What the AI asked for (message, media URLs, ...). */
  payload: Record<string, unknown>;
  status: JobStatus;
  /** Instagram: the media container to publish. */
  containerId: string | null;
  /** Instagram carousel: one container per item, created before the carousel container. */
  childContainerIds: string[] | null;
  /** ID of the published post / media on Facebook or Instagram. */
  externalId: string | null;
  permalink: string | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}
