/**
 * Background loop that finishes Instagram posts whose media was still processing
 * when the tool call returned (common for reels and video carousels).
 */
import { publishJobsRepo } from '../repositories/publishJobs.repo.js';
import { advanceInstagramJob } from '../services/instagram.service.js';
import { errorMessage } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/** Starts the worker. Returns a function that stops it. */
export function startInstagramPublisher(intervalMs: number): () => void {
  let isRunning = false;

  const tick = async () => {
    if (isRunning) return; // previous tick still busy
    isRunning = true;
    try {
      const jobs = await publishJobsRepo.listProcessingInstagram();
      for (const job of jobs) {
        const updated = await advanceInstagramJob(job.id);
        if (updated && updated.status !== 'processing') {
          logger.info({ jobId: job.id, status: updated.status }, 'Instagram job finished');
        }
      }
    } catch (error) {
      logger.error({ error: errorMessage(error) }, 'Instagram publisher tick failed');
    } finally {
      isRunning = false;
    }
  };

  const timer = setInterval(tick, intervalMs);
  return () => clearInterval(timer);
}
