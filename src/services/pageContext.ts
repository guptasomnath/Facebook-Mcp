/**
 * Helpers every AI-facing service uses:
 *  - resolvePage(): find which page the AI means and load its token
 *  - withFacebookErrors(): turn Graph API errors into messages the AI can act on
 */
import { adminUrl } from '../config/env.js';
import type { Page } from '../db/types.js';
import { GraphApiError } from '../facebook/graphClient.js';
import { connectionsRepo } from '../repositories/connections.repo.js';
import { pagesRepo, readPageToken } from '../repositories/pages.repo.js';
import { AppError } from '../utils/errors.js';

export interface PageContext {
  page: Page;
  /** Decrypted page access token — never return it to the AI. */
  token: string;
}

/**
 * Finds an AI-enabled page by Facebook Page ID or name.
 * Without `pageRef`: uses the default page, or the only enabled page.
 */
export async function resolvePage(pageRef?: string): Promise<PageContext> {
  const enabledPages = await pagesRepo.listAiEnabled();
  if (enabledPages.length === 0) {
    throw new AppError(
      `No Facebook Pages are enabled for AI. An admin must log in and enable a page at ${adminUrl}`,
      'NOT_FOUND',
    );
  }

  const available = enabledPages.map((p) => `"${p.name}" (${p.fbPageId})`).join(', ');
  let page: Page | undefined;

  if (pageRef) {
    const wanted = pageRef.trim().toLowerCase();
    page = enabledPages.find((p) => p.fbPageId === wanted || p.name.toLowerCase() === wanted);
    if (!page) {
      throw new AppError(
        `Page "${pageRef}" was not found or is not enabled for AI. Available pages: ${available}`,
        'NOT_FOUND',
      );
    }
  } else {
    page = enabledPages.find((p) => p.isDefault) ?? (enabledPages.length === 1 ? enabledPages[0] : undefined);
    if (!page) {
      throw new AppError(
        `More than one page is available and none is the default. Pass "page". Available pages: ${available}`,
      );
    }
  }

  const connection = await connectionsRepo.findById(page.connectionId);
  if (!connection || connection.status === 'needs_relogin') {
    throw reconnectError(page);
  }

  return { page, token: readPageToken(page) };
}

/** Runs Facebook calls for a page, converting Graph API errors into AppErrors. */
export async function withFacebookErrors<T>(page: Page, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof GraphApiError)) throw error;

    if (error.isTokenInvalid) {
      // The admin must log in again; until then every page from this login is blocked.
      await connectionsRepo.markNeedsRelogin(page.connectionId);
      throw reconnectError(page);
    }
    if (error.isRateLimited) {
      throw new AppError(
        'Facebook rate limit reached. Wait a few minutes before trying again.',
        'RATE_LIMITED',
      );
    }
    if (error.isPermissionError) {
      throw new AppError(
        `Facebook denied permission: ${error.message}. Check that the app has the required permissions and the admin still has a role on the page.`,
        'PERMISSION_DENIED',
      );
    }
    throw new AppError(`Facebook API error: ${error.message}`, 'UPSTREAM_ERROR');
  }
}

function reconnectError(page: Page): AppError {
  return new AppError(
    `The Facebook connection for page "${page.name}" has expired or was revoked. An admin must log in again at ${adminUrl}`,
    'RECONNECT_REQUIRED',
  );
}
