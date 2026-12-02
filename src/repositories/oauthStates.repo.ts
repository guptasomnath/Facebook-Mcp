import { query } from '../db/client.js';
import { randomToken } from '../utils/crypto.js';

const STATE_TTL = '10 minutes';

export const oauthStatesRepo = {
  /** Creates a one-time `state` value for a login attempt (and clears old ones). */
  async create(): Promise<string> {
    await query('DELETE FROM oauth_states WHERE expires_at < now()');

    const state = randomToken();
    await query(
      'INSERT INTO oauth_states (state, expires_at) VALUES ($1, now() + $2::interval)',
      [state, STATE_TTL],
    );
    return state;
  },

  /** Returns true if the state is valid. It can only be used once. */
  async consume(state: string): Promise<boolean> {
    const deleted = await query(
      'DELETE FROM oauth_states WHERE state = $1 AND expires_at > now() RETURNING state',
      [state],
    );
    return deleted.length === 1;
  },
};
