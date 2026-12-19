import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';

export const CSRF_COOKIE_NAME = 'bss_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set([
  '/auth/login',
  '/api/auth/login',
  '/auth/register',
  '/api/auth/register',
  '/auth/forgot-password',
  '/api/auth/forgot-password',
  '/auth/reset-password',
  '/api/auth/reset-password',
  '/compliance/unsubscribe',
  '/api/compliance/unsubscribe',
  '/gmail/oauth/callback',
  '/api/gmail/oauth/callback',
]);

export function ensureCsrfCookie(req: Request, res: Response, next: NextFunction): void {
  if (!req.cookies?.[CSRF_COOKIE_NAME]) {
    const token = crypto.randomBytes(24).toString('base64url');
    res.cookie(CSRF_COOKIE_NAME, token, {
      httpOnly: false,
      sameSite: env.COOKIE_SAME_SITE,
      secure: env.NODE_ENV === 'production' || env.COOKIE_SAME_SITE === 'none',
      path: '/',
    });
  }
  next();
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  const pathOnly = req.originalUrl.split('?')[0];
  if (
    SAFE_METHODS.has(req.method) ||
    CSRF_EXEMPT_PATHS.has(req.path) ||
    CSRF_EXEMPT_PATHS.has(pathOnly)
  ) {
    next();
    return;
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.get(CSRF_HEADER_NAME);

  if (!cookieToken || !headerToken || typeof cookieToken !== 'string') {
    res.status(403).json({ error: 'Missing CSRF token' });
    return;
  }

  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error: 'Invalid CSRF token' });
    return;
  }

  next();
}
