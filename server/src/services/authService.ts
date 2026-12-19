import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { getDb } from '../db/migrate.js';
import { generateRandomToken, hashPassword, verifyPassword } from './cryptoService.js';
import { getGmailStatus, sendIndividualGmailMessage } from './gmailService.js';
import { logger } from '../utils/logger.js';
import { HttpError } from '../middleware/errorHandler.js';

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  created_at: string;
}

interface AdminRow extends AdminUser {
  password_hash: string;
  updated_at: string;
}

export interface SessionTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: string;
}

export function seedDefaultAdmin(): void {
  const db = getDb();
  const existing = db.get<{ count: number }>('SELECT COUNT(*) as count FROM admins');
  if (existing && existing.count > 0) {
    return;
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const passwordHash = hashPassword(env.ADMIN_PASSWORD);

  db.run(
    `INSERT INTO admins (id, email, name, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'admin', ?, ?)`,
    [id, env.ADMIN_EMAIL.toLowerCase(), env.ADMIN_NAME, passwordHash, now, now]
  );

  logger.info('Seeded initial administrator account', { email: env.ADMIN_EMAIL.toLowerCase() });
}

export function registerUser(params: {
  email: string;
  name: string;
  password: string;
}): AdminUser {
  if (!env.ALLOW_SELF_REGISTRATION) {
    throw new HttpError(403, 'Public registration is disabled by administrator policy.');
  }

  const db = getDb();
  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = db.get<{ id: string }>(
    'SELECT id FROM admins WHERE LOWER(email) = LOWER(?)',
    [normalizedEmail]
  );
  if (existing) {
    throw new HttpError(409, 'An account with this email address already exists.');
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(params.password);

  db.run(
    `INSERT INTO admins (id, email, name, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'user', ?, ?)`,
    [id, normalizedEmail, params.name.trim(), passwordHash, now, now]
  );

  logger.info('Registered new user account', { userId: id });
  return {
    id,
    email: normalizedEmail,
    name: params.name.trim(),
    role: 'user',
    created_at: now,
  };
}

export function authenticateAdmin(email: string, password: string): AdminUser | null {
  const db = getDb();
  const row = db.get<AdminRow>(
    'SELECT id, email, name, password_hash, role, created_at, updated_at FROM admins WHERE LOWER(email) = LOWER(?)',
    [email.trim()]
  );

  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    created_at: row.created_at,
  };
}

export function getAdminById(id: string): AdminUser | null {
  const db = getDb();
  const row = db.get<AdminUser>(
    'SELECT id, email, name, role, created_at FROM admins WHERE id = ?',
    [id]
  );
  return row ?? null;
}

export function changeAdminPassword(
  adminId: string,
  currentPassword: string,
  newPassword: string
): boolean {
  const db = getDb();
  const row = db.get<AdminRow>('SELECT * FROM admins WHERE id = ?', [adminId]);
  if (!row) return false;
  if (!verifyPassword(currentPassword, row.password_hash)) return false;

  const newHash = hashPassword(newPassword);
  db.run('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', [
    newHash,
    new Date().toISOString(),
    adminId,
  ]);
  return true;
}

function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function requestPasswordReset(email: string): Promise<{ dispatched: boolean }> {
  const db = getDb();
  const row = db.get<AdminRow>(
    'SELECT id, email, name FROM admins WHERE LOWER(email) = LOWER(?)',
    [email.trim()]
  );

  if (!row) {
    return { dispatched: false };
  }

  const rawToken = generateRandomToken(32);
  const tokenHash = hashResetToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 60 * 1000).toISOString();

  db.run('DELETE FROM password_resets WHERE admin_id = ? AND used_at IS NULL', [row.id]);
  db.run(
    `INSERT INTO password_resets (id, admin_id, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), row.id, tokenHash, expiresAt, now.toISOString()]
  );

  const resetUrl = `${env.APP_BASE_URL}/?resetToken=${encodeURIComponent(rawToken)}`;
  const gmailStatus = getGmailStatus();

  if (gmailStatus.configured && gmailStatus.connected && gmailStatus.accountMatchesExpected) {
    try {
      await sendIndividualGmailMessage({
        toEmail: row.email,
        toName: row.name,
        subject: `${env.APP_NAME} — Password Reset Request`,
        htmlBody: `<div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 560px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #0f294a;">Reset Your ${env.APP_NAME} Password</h2>
          <p>Hello ${row.name},</p>
          <p>We received a request to reset your ${env.APP_NAME} account password. This link expires in 30 minutes.</p>
          <p style="margin: 24px 0;"><a href="${resetUrl}" style="display: inline-block; padding: 12px 24px; background: #0d9488; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">Reset Password</a></p>
          <p style="font-size: 12px; color: #64748b;">If you did not request a password reset, you can safely ignore this message.</p>
        </div>`,
        textBody: `Hello ${row.name},\n\nReset your ${env.APP_NAME} password within 30 minutes using this link:\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
      });
      return { dispatched: true };
    } catch (err) {
      logger.warn('Password reset email dispatch failed', {
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  return { dispatched: false };
}

export function resetPasswordWithToken(rawToken: string, newPassword: string): void {
  const db = getDb();
  const tokenHash = hashResetToken(rawToken.trim());
  const nowIso = new Date().toISOString();

  const record = db.get<{
    id: string;
    admin_id: string;
    expires_at: string;
    used_at: string | null;
  }>('SELECT * FROM password_resets WHERE token_hash = ?', [tokenHash]);

  if (!record || record.used_at || record.expires_at <= nowIso) {
    throw new HttpError(400, 'Password reset token is invalid or has expired.');
  }

  const newHash = hashPassword(newPassword);
  db.transaction(() => {
    db.run('UPDATE admins SET password_hash = ?, updated_at = ? WHERE id = ?', [
      newHash,
      nowIso,
      record.admin_id,
    ]);
    db.run('UPDATE password_resets SET used_at = ? WHERE id = ?', [nowIso, record.id]);
  });

  logger.info('Password reset completed', { adminId: record.admin_id });
}

export function signSessionToken(user: AdminUser): string {
  const payload: SessionTokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '12h' });
}

export function verifySessionToken(token: string): SessionTokenPayload {
  return jwt.verify(token, env.JWT_SECRET) as SessionTokenPayload;
}
