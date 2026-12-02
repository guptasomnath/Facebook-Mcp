import { query, transaction } from '../db/client.js';
import type { Page } from '../db/types.js';
import { decrypt, encrypt } from '../utils/crypto.js';

export interface SavePageInput {
  fbPageId: string;
  name: string;
  pageToken: string;
  igUserId: string | null;
  igUsername: string | null;
}

/** Columns of `pages`, aliased to the `Page` field names. */
const COLUMNS = `
  id,
  connection_id  AS "connectionId",
  fb_page_id     AS "fbPageId",
  name,
  page_token_enc AS "pageTokenEnc",
  ig_user_id     AS "igUserId",
  ig_username    AS "igUsername",
  ai_enabled     AS "aiEnabled",
  is_default     AS "isDefault",
  created_at     AS "createdAt",
  updated_at     AS "updatedAt"`;

export const pagesRepo = {
  /**
   * Inserts new pages and refreshes existing ones after an admin login.
   * The admin's choices (ai_enabled, is_default) are kept for pages that already exist.
   */
  async saveMany(connectionId: string, items: SavePageInput[]): Promise<void> {
    await transaction(async (client) => {
      for (const item of items) {
        await query(
          `INSERT INTO pages (connection_id, fb_page_id, name, page_token_enc, ig_user_id, ig_username)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (fb_page_id) DO UPDATE SET
             connection_id  = EXCLUDED.connection_id,
             name           = EXCLUDED.name,
             page_token_enc = EXCLUDED.page_token_enc,
             ig_user_id     = EXCLUDED.ig_user_id,
             ig_username    = EXCLUDED.ig_username,
             updated_at     = now()`,
          [
            connectionId,
            item.fbPageId,
            item.name,
            encrypt(item.pageToken),
            item.igUserId,
            item.igUsername,
          ],
          client,
        );
      }
    });
  },

  async findById(id: string): Promise<Page | undefined> {
    const [page] = await query<Page>(`SELECT ${COLUMNS} FROM pages WHERE id = $1`, [id]);
    return page;
  },

  async listAll(): Promise<Page[]> {
    return query<Page>(`SELECT ${COLUMNS} FROM pages ORDER BY name ASC`);
  },

  async listAiEnabled(): Promise<Page[]> {
    return query<Page>(`SELECT ${COLUMNS} FROM pages WHERE ai_enabled ORDER BY name ASC`);
  },

  async setAiEnabled(id: string, aiEnabled: boolean): Promise<void> {
    // A disabled page cannot stay the default.
    await query(
      `UPDATE pages
       SET ai_enabled = $2,
           is_default = is_default AND $2,
           updated_at = now()
       WHERE id = $1`,
      [id, aiEnabled],
    );
  },

  /** Makes this page the only default (and enables it for AI). One statement, so it is atomic. */
  async setDefault(id: string): Promise<void> {
    await query(
      `UPDATE pages
       SET is_default = (id = $1),
           ai_enabled = ai_enabled OR id = $1,
           updated_at = now()
       WHERE is_default OR id = $1`,
      [id],
    );
  },
};

/** Decrypts the page access token. Never send the result to the AI or the logs. */
export function readPageToken(page: Page): string {
  return decrypt(page.pageTokenEnc);
}
