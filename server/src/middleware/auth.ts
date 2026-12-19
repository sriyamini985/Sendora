import type { Request, Response, NextFunction } from 'express';
import { verifySessionToken, getAdminById, type AdminUser } from '../services/authService.js';

export const SESSION_COOKIE_NAME = 'bss_session';

export interface AuthenticatedRequest extends Request {
  admin?: AdminUser;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token || typeof token !== 'string') {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = verifySessionToken(token);
    const admin = getAdminById(payload.sub);
    if (!admin) {
      res.status(401).json({ error: 'Invalid session' });
      return;
    }
    req.admin = admin;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid' });
  }
}
