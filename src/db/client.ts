import pg from 'pg';
import { env } from '../config/env.js';

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });

/** The pool, or a client inside a transaction. */
export type Db = pg.Pool | pg.PoolClient;

/** Runs a parameterized query ($1, $2, ...) and returns the rows. */
export async function query<T extends pg.QueryResultRow>(
  text: string,
  values: unknown[] = [],
  db: Db = pool,
): Promise<T[]> {
  const result = await db.query<T>(text, values);
  return result.rows;
}

/** Runs `fn` inside BEGIN/COMMIT on one connection; rolls back if it throws. */
export async function transaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let brokenConnection: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      // Do not hand a connection in an unknown state back to the pool.
      brokenConnection = rollbackError as Error;
    }
    throw error;
  } finally {
    client.release(brokenConnection);
  }
}
