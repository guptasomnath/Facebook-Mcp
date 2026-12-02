/**
 * Admin session = a signed cookie holding "<facebookUserId>|<expiresAtMs>".
 * Signed with SESSION_SECRET (cookie-parser), so it cannot be forged or edited.
 */
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

const COOKIE_NAME = 'fbmcp_admin';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function startAdminSession(res: Response, fbUserId: string): void {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  res.cookie(COOKIE_NAME, `${fbUserId}|${expiresAt}`, {
    signed: true,
    httpOnly: true,
    sameSite: 'lax', // also blocks cross-site form posts to /admin (CSRF)
    secure: env.PUBLIC_BASE_URL.startsWith('https://'),
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

export function endAdminSession(res: Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

/** The logged-in admin's Facebook user ID, or undefined. */
export function getAdminId(req: Request): string | undefined {
  const value: unknown = req.signedCookies?.[COOKIE_NAME];
  if (typeof value !== 'string') return undefined;

  const [fbUserId, expiresAt] = value.split('|');
  const isValid =
    Boolean(fbUserId) &&
    Number(expiresAt) > Date.now() &&
    env.ADMIN_FB_USER_IDS.includes(fbUserId); // removing an ID from .env revokes access
  return isValid ? fbUserId : undefined;
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!getAdminId(req)) {
    res.redirect('/admin');
    return;
  }
  next();
}
