/** Facebook Login for the admin (browser only — the AI never uses these routes). */
import { Router } from 'express';
import { GraphApiError } from '../../facebook/graphClient.js';
import { completeLogin, startLogin } from '../../services/admin.service.js';
import { AppError, errorMessage } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { startAdminSession } from '../adminSession.js';
import { renderMessagePage } from '../views/adminViews.js';

export const authRouter = Router();

/** "Connect Facebook" button → Facebook login dialog. */
authRouter.get('/start', async (_req, res) => {
  res.redirect(await startLogin());
});

/** Facebook redirects here with ?code=...&state=... (or ?error=... if the admin cancelled). */
authRouter.get('/callback', async (req, res) => {
  const { code, state, error, error_description: errorDescription } = req.query;

  if (typeof error === 'string') {
    res.status(400).send(renderMessagePage('Facebook login cancelled', String(errorDescription ?? error)));
    return;
  }
  if (typeof code !== 'string' || typeof state !== 'string') {
    res.status(400).send(renderMessagePage('Login failed', 'Facebook did not return a login code.'));
    return;
  }

  try {
    const admin = await completeLogin(code, state);
    startAdminSession(res, admin.fbUserId);
    res.redirect('/admin');
  } catch (err) {
    logger.error({ error: errorMessage(err) }, 'Facebook login failed');
    const message =
      err instanceof AppError
        ? err.message
        : err instanceof GraphApiError
          ? `Facebook returned an error: ${err.message}`
          : 'Unexpected error. Check the server logs.';
    res.status(400).send(renderMessagePage('Login failed', message));
  }
});
