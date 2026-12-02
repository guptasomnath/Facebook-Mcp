import { query } from '../db/client.js';
import type { PublishJob } from '../db/types.js';

export type NewPublishJob = Pick<
  PublishJob,
  'pageId' | 'fbPageId' | 'platform' | 'postType' | 'payload'
> & {
  /** Defaults to 'pending'. */
  status?: PublishJob['status'];
};

export type PublishJobChanges = Partial<
  Pick<
    PublishJob,
    'status' | 'containerId' | 'childContainerIds' | 'externalId' | 'permalink' | 'error'
  >
>;

/** Columns of `publish_jobs`, aliased to the `PublishJob` field names. */
const COLUMNS = `
  id,
  page_id             AS "pageId",
  fb_page_id          AS "fbPageId",
  platform,
  post_type           AS "postType",
  payload,
  status,
  container_id        AS "containerId",
  child_container_ids AS "childContainerIds",
  external_id         AS "externalId",
  permalink,
  error,
  created_at          AS "createdAt",
  updated_at          AS "updatedAt"`;

/** The columns `update()` may change. Only these names are ever put into the SQL text. */
const CHANGE_COLUMNS: Record<keyof PublishJobChanges, string> = {
  status: 'status',
  containerId: 'container_id',
  childContainerIds: 'child_container_ids',
  externalId: 'external_id',
  permalink: 'permalink',
  error: 'error',
};

export const publishJobsRepo = {
  async create(input: NewPublishJob): Promise<PublishJob> {
    const [job] = await query<PublishJob>(
      `INSERT INTO publish_jobs (page_id, fb_page_id, platform, post_type, payload, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${COLUMNS}`,
      [
        input.pageId,
        input.fbPageId,
        input.platform,
        input.postType,
        JSON.stringify(input.payload),
        input.status ?? 'pending',
      ],
    );
    return job;
  },

  /** Sets the given fields (undefined ones are left as they are). */
  async update(id: string, changes: PublishJobChanges): Promise<PublishJob> {
    const values: unknown[] = [id];
    const assignments = ['updated_at = now()'];
    for (const [field, column] of Object.entries(CHANGE_COLUMNS)) {
      const value = changes[field as keyof PublishJobChanges];
      if (value !== undefined) {
        values.push(value);
        assignments.push(`${column} = $${values.length}`);
      }
    }

    const [job] = await query<PublishJob>(
      `UPDATE publish_jobs SET ${assignments.join(', ')} WHERE id = $1 RETURNING ${COLUMNS}`,
      values,
    );
    return job;
  },

  async findById(id: string): Promise<PublishJob | undefined> {
    const [job] = await query<PublishJob>(`SELECT ${COLUMNS} FROM publish_jobs WHERE id = $1`, [
      id,
    ]);
    return job;
  },

  async listProcessingInstagram(): Promise<PublishJob[]> {
    return query<PublishJob>(
      `SELECT ${COLUMNS} FROM publish_jobs
       WHERE platform = 'instagram' AND status = 'processing'
       ORDER BY created_at ASC`,
    );
  },

  async listRecent(limit = 20): Promise<PublishJob[]> {
    return query<PublishJob>(
      `SELECT ${COLUMNS} FROM publish_jobs ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
  },
};
