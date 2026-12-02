import { query } from '../db/client.js';
import type { FbConnection } from '../db/types.js';
import { encrypt } from '../utils/crypto.js';

export interface SaveConnectionInput {
  fbUserId: string;
  name: string;
  userToken: string;
  tokenExpiresAt: Date | null;
  scopes: string[];
}

/** Columns of `fb_connections`, aliased to the `FbConnection` field names. */
const COLUMNS = `
  id,
  fb_user_id       AS "fbUserId",
  name,
  user_token_enc   AS "userTokenEnc",
  token_expires_at AS "tokenExpiresAt",
  scopes,
  status,
  created_at       AS "createdAt",
  updated_at       AS "updatedAt"`;

export const connectionsRepo = {
  /** Creates or refreshes the connection for this Facebook user (status goes back to active). */
  async save(input: SaveConnectionInput): Promise<FbConnection> {
    const [connection] = await query<FbConnection>(
      `INSERT INTO fb_connections (fb_user_id, name, user_token_enc, token_expires_at, scopes, status)
       VALUES ($1, $2, $3, $4, $5, 'active')
       ON CONFLICT (fb_user_id) DO UPDATE SET
         name             = EXCLUDED.name,
         user_token_enc   = EXCLUDED.user_token_enc,
         token_expires_at = EXCLUDED.token_expires_at,
         scopes           = EXCLUDED.scopes,
         status           = EXCLUDED.status,
         updated_at       = now()
       RETURNING ${COLUMNS}`,
      [input.fbUserId, input.name, encrypt(input.userToken), input.tokenExpiresAt, input.scopes],
    );
    return connection;
  },

  async findById(id: string): Promise<FbConnection | undefined> {
    const [connection] = await query<FbConnection>(
      `SELECT ${COLUMNS} FROM fb_connections WHERE id = $1`,
      [id],
    );
    return connection;
  },

  async listAll(): Promise<FbConnection[]> {
    return query<FbConnection>(`SELECT ${COLUMNS} FROM fb_connections ORDER BY name ASC`);
  },

  async markNeedsRelogin(id: string): Promise<void> {
    await query(
      `UPDATE fb_connections SET status = 'needs_relogin', updated_at = now() WHERE id = $1`,
      [id],
    );
  },
};
