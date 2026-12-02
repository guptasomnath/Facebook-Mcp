import { publishJobsRepo } from '../repositories/publishJobs.repo.js';
import { AppError } from '../utils/errors.js';
import { advanceInstagramJob } from './instagram.service.js';
import { toPublishResult, type PublishResult } from './publishResult.js';

/** Current status of a publish job. Instagram jobs are moved forward first, so the answer is fresh. */
export async function getPublishStatus(jobId: string): Promise<PublishResult> {
  let job = await publishJobsRepo.findById(jobId);
  if (!job) throw new AppError(`Publish job "${jobId}" was not found.`, 'NOT_FOUND');

  if (job.platform === 'instagram' && job.status === 'processing') {
    job = (await advanceInstagramJob(job.id)) ?? job;
  }
  return toPublishResult(job);
}
