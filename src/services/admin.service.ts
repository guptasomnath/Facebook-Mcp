/** Admin-only features: Facebook login and page management. Never exposed to the AI. */
import { env } from '../config/env.js';
import {
  buildLoginUrl,
  exchangeCodeForUserToken,
  exchangeForLongLivedToken,
  getGrantedScopes,
  getMe,
} from '../facebook/auth.js';
import { listManagedPages } from '../facebook/pages.js';
import { connectionsRepo } from '../repositories/connections.repo.js';
import { oauthStatesRepo } from '../repositories/oauthStates.repo.js';
import { pagesRepo } from '../repositories/pages.repo.js';
import { publishJobsRepo } from '../repositories/publishJobs.repo.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/** Returns the Facebook login URL to redirect the admin to. */
export async function startLogin(): Promise<string> {
  const state = await oauthStatesRepo.create();
  return buildLoginUrl(state);
}

/**
 * Handles the redirect back from Facebook:
 * code → short-lived token → long-lived token → save the admin's pages (+ Instagram) in the DB.
 */
export async function completeLogin(code: string, state: string) {
  const stateIsValid = await oauthStatesRepo.consume(state);
  if (!stateIsValid) {
    throw new AppError('This login link has expired or was already used. Please try again.');
  }

  const shortLived = await exchangeCodeForUserToken(code);
  const longLived = await exchangeForLongLivedToken(shortLived.access_token);
  const userToken = longLived.access_token;

  const me = await getMe(userToken);
  if (!env.ADMIN_FB_USER_IDS.includes(me.id)) {
    logger.warn({ fbUserId: me.id, name: me.name }, 'Rejected login from non-admin Facebook user');
    throw new AppError(
      `${me.name} is not an admin of this server. To allow this account, add ${me.id} to ADMIN_FB_USER_IDS in .env and restart the server.`,
    );
  }

  const [scopes, managedPages] = await Promise.all([
    getGrantedScopes(userToken),
    listManagedPages(userToken),
  ]);

  const connection = await connectionsRepo.save({
    fbUserId: me.id,
    name: me.name,
    userToken,
    tokenExpiresAt: longLived.expires_in ? new Date(Date.now() + longLived.expires_in * 1000) : null,
    scopes,
  });

  await pagesRepo.saveMany(
    connection.id,
    managedPages.map((page) => ({
      fbPageId: page.id,
      name: page.name,
      pageToken: page.access_token,
      igUserId: page.instagram_business_account?.id ?? null,
      igUsername: page.instagram_business_account?.username ?? null,
    })),
  );

  logger.info({ admin: me.name, pages: managedPages.length }, 'Admin connected Facebook');
  return { fbUserId: me.id, name: me.name, pageCount: managedPages.length };
}

/** Everything the admin dashboard shows. */
export async function getDashboardData() {
  const [connections, pages, recentJobs] = await Promise.all([
    connectionsRepo.listAll(),
    pagesRepo.listAll(),
    publishJobsRepo.listRecent(20),
  ]);

  return {
    connections: connections.map((connection) => ({
      ...connection,
      missingScopes: env.FB_LOGIN_CONFIG_ID
        ? [] // permissions come from the login configuration, not FB_SCOPES
        : env.FB_SCOPES.filter((scope) => !connection.scopes.includes(scope)),
    })),
    pages,
    recentJobs,
  };
}

export async function setPageAiEnabled(pageId: string, aiEnabled: boolean): Promise<void> {
  await pagesRepo.setAiEnabled(pageId, aiEnabled);
}

export async function setDefaultPage(pageId: string): Promise<void> {
  await pagesRepo.setDefault(pageId);
}
