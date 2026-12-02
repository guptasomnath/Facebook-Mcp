/** Entry point: checks the database, starts the HTTP server and the Instagram worker. */
import { env } from './config/env.js';
import { pool } from './db/client.js';
import { createApp } from './http/app.js';
import { errorMessage } from './utils/errors.js';
import { logger } from './utils/logger.js';
import { startInstagramPublisher } from './workers/instagramPublisher.js';

try {
  await pool.query('select 1');
} catch (error) {
  logger.fatal({ error: errorMessage(error) }, 'Cannot connect to Postgres. Is DATABASE_URL correct and the database running?');
  process.exit(1);
}

const httpServer = createApp().listen(env.PORT, () => {
  logger.info(`Server listening on port ${env.PORT}`);
  logger.info(`Admin page:   ${env.PUBLIC_BASE_URL}/admin`);
  logger.info(`MCP endpoint: ${env.PUBLIC_BASE_URL}/mcp`);
});

const stopInstagramPublisher = startInstagramPublisher(env.IG_WORKER_INTERVAL_SECONDS * 1000);

async function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  stopInstagramPublisher();
  httpServer.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
