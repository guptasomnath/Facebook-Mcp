/**
 * Applies pending SQL migrations from ./migrations, in file-name order (0000_..., 0001_..., ...).
 * Each file runs once, in its own transaction, and is then recorded in `schema_migrations`.
 * Only needs DATABASE_URL, so it can run before the rest of .env is filled in.
 */
import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

/** Works from both src/db (tsx) and dist/db (node). */
const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);

/** Arbitrary key for pg_advisory_lock, so two servers starting at once do not migrate twice. */
const MIGRATION_LOCK_KEY = 815_340_221;

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });

try {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.name));
    const files = (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith('.sql')).sort();
    const pending = files.filter((file) => !applied.has(file));

    for (const file of pending) {
      const sql = await readFile(new URL(file, MIGRATIONS_DIR), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        });
      }
      console.log(`  applied ${file}`);
    }

    console.log(
      pending.length
        ? `✅ Applied ${pending.length} migration(s)`
        : '✅ Database is up to date',
    );
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
    client.release();
  }
} catch (error) {
  console.error('❌ Migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
