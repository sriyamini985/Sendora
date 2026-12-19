import { Router } from 'express';
import { z } from 'zod';
import {
  authenticateAdmin,
  changeAdminPassword,
  registerUser,
  requestPasswordReset,
  resetPasswordWithToken,
  signSessionToken,
} from '../services/authService.js';
import { requireAuth, SESSION_COOKIE_NAME, type AuthenticatedRequest } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { env } from '../config/env.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email(),
});

const resetPasswordSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

authRouter.get('/config', (_req, res) => {
  res.json({
    appName: env.APP_NAME,
    tagline: env.APP_TAGLINE,
    allowRegistration: env.ALLOW_SELF_REGISTRATION,
  });
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ admin: req.admin });
});

authRouter.post('/register', authRateLimiter, (req, res, next) => {
  try {
    const { email, name, password } = registerSchema.parse(req.body);
    const user = registerUser({ email, name, password });
    const token = signSessionToken(user);

    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: env.COOKIE_SAME_SITE,
      secure: env.NODE_ENV === 'production' || env.COOKIE_SAME_SITE === 'none',
      maxAge: 12 * 60 * 60 * 1000,
      path: '/',
    });

    res.status(201).json({ admin: user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimiter, (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const admin = authenticateAdmin(email, password);
    if (!admin) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const token = signSessionToken(admin);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: env.COOKIE_SAME_SITE,
      secure: env.NODE_ENV === 'production' || env.COOKIE_SAME_SITE === 'none',
      maxAge: 12 * 60 * 60 * 1000,
      path: '/',
    });

    res.json({ admin });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);
    const result = await requestPasswordReset(email);
    res.json({
      ok: true,
      dispatched: result.dispatched,
      message:
        'If an account exists for that email and outbound mail is connected, a password reset link has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authRateLimiter, (req, res, next) => {
  try {
    const { token, newPassword } = resetPasswordSchema.parse(req.body);
    resetPasswordWithToken(token, newPassword);
    res.json({ ok: true, message: 'Password has been reset. You can now sign in.' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

authRouter.post('/change-password', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const ok = changeAdminPassword(req.admin!.id, currentPassword, newPassword);
    if (!ok) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
