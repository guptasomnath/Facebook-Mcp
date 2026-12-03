import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { errorMessage } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { requireMcpApiKey } from './requireMcpApiKey.js';
import { adminRouter } from './routes/admin.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { mcpRouter } from './routes/mcp.routes.js';
import { uploadsRouter } from './routes/uploads.routes.js';
import { renderMessagePage } from './views/adminViews.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cookieParser(env.SESSION_SECRET));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/', (_req, res) => {
    res.redirect('/admin');
  });

  // Admin (browser)
  app.use('/auth/facebook', authRouter);
  app.use('/admin', express.urlencoded({ extended: false }), adminRouter);

  // AI tools. "/mcp/<key>" (key in the URL, for ChatGPT) must be registered before "/mcp" (key in a header).
  const mcpJson = express.json({ limit: '1mb' });
  app.use('/mcp/:key', mcpJson, requireMcpApiKey, mcpRouter);
  app.use('/mcp', mcpJson, requireMcpApiKey, mcpRouter);
  app.use('/uploads', uploadsRouter); // image/video upload (POST) + public media files (GET)

  app.use(handleError);
  return app;
}

/** Last-resort error handler (Express 5 forwards rejected async handlers here). */
function handleError(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof ZodError) {
    res.status(400).send(renderMessagePage('Invalid request', 'The request contained an invalid value.'));
    return;
  }
  logger.error({ error: errorMessage(error) }, 'Unhandled request error');
  res.status(500).send(renderMessagePage('Server error', 'Something went wrong. Check the server logs.'));
}
