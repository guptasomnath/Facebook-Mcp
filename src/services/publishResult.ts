/** The shape every publishing tool returns to the AI. */
import type { PublishJob } from '../db/types.js';

export interface PublishResult {
  jobId: string;
  platform: PublishJob['platform'];
  postType: PublishJob['postType'];
  status: PublishJob['status'];
  postId?: string;
  permalink?: string;
  error?: string;
  /** Plain-language summary for the AI to relay to the user. */
  message: string;
}

export function toPublishResult(job: PublishJob, note?: string): PublishResult {
  return {
    jobId: job.id,
    platform: job.platform,
    postType: job.postType,
    status: job.status,
    postId: job.externalId ?? undefined,
    permalink: job.permalink ?? undefined,
    error: job.error ?? undefined,
    message: [describeStatus(job), note].filter(Boolean).join(' '),
  };
}

function describeStatus(job: PublishJob): string {
  switch (job.status) {
    case 'published':
      return `Published to ${job.platform}.`;
    case 'scheduled':
      return `Scheduled on ${job.platform}.`;
    case 'processing':
      return `${job.platform} is still processing the media. It will be published automatically; call get_publish_status with jobId "${job.id}" to check.`;
    case 'failed':
      return `Publishing failed: ${job.error ?? 'unknown error'}`;
    case 'pending':
      return 'Publishing has not started yet.';
  }
}
