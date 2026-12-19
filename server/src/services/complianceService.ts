import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { getDb } from '../db/migrate.js';
import { validateEmailAddress } from '../utils/validation.js';
import { HttpError } from '../middleware/errorHandler.js';

export type SuppressionReason = 'unsubscribed' | 'bounced' | 'complaint' | 'manual';

export interface SuppressedEmailRecord {
  id: string;
  user_id: string;
  email: string;
  normalized_email: string;
  reason: SuppressionReason;
  source: string;
  created_at: string;
}

interface UnsubscribeTokenPayload {
  typ: 'unsub';
  uid: string;
  email: string;
  cid?: string;
}

export function generateUnsubscribeToken(params: {
  userId: string;
  email: string;
  campaignId?: string;
}): string {
  const payload: UnsubscribeTokenPayload = {
    typ: 'unsub',
    uid: params.userId,
    email: params.email.trim().toLowerCase(),
    cid: params.campaignId,
  };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '180d' });
}

export function buildUnsubscribeUrl(params: {
  userId: string;
  email: string;
  campaignId?: string;
}): string {
  const token = generateUnsubscribeToken(params);
  return `${env.SERVER_BASE_URL}/api/compliance/unsubscribe?token=${encodeURIComponent(token)}`;
}

export function verifyUnsubscribeToken(token: string): UnsubscribeTokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET) as Partial<UnsubscribeTokenPayload>;
  if (decoded.typ !== 'unsub' || !decoded.uid || !decoded.email) {
    throw new HttpError(400, 'Invalid unsubscribe token');
  }
  return decoded as UnsubscribeTokenPayload;
}

export function suppressEmail(params: {
  userId: string;
  email: string;
  reason: SuppressionReason;
  source?: string;
}): SuppressedEmailRecord {
  const db = getDb();
  const check = validateEmailAddress(params.email);
  if (!check.isValid) {
    throw new HttpError(400, check.error ?? 'Invalid email address');
  }

  const now = new Date().toISOString();
  const existing = db.get<SuppressedEmailRecord>(
    'SELECT * FROM suppressed_emails WHERE user_id = ? AND normalized_email = ?',
    [params.userId, check.normalized]
  );

  if (existing) {
    db.run(
      `UPDATE suppressed_emails SET reason = ?, source = ? WHERE id = ?`,
      [params.reason, params.source ?? existing.source, existing.id]
    );
  } else {
    db.run(
      `INSERT INTO suppressed_emails (id, user_id, email, normalized_email, reason, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        params.userId,
        params.email.trim(),
        check.normalized,
        params.reason,
        params.source ?? '',
        now,
      ]
    );
  }

  // Flag matching recipient rows owned by this user and cancel pending deliveries
  db.run(
    `UPDATE recipients
     SET unsubscribed = 1, updated_at = ?
     WHERE normalized_email = ?
       AND list_id IN (SELECT id FROM recipient_lists WHERE created_by = ?)`,
    [now, check.normalized, params.userId]
  );

  db.run(
    `UPDATE campaign_deliveries
     SET status = 'cancelled',
         error_code = 'SUPPRESSED',
         error_message = ?,
         updated_at = ?
     WHERE LOWER(recipient_email) = ?
       AND status = 'pending'
       AND campaign_id IN (SELECT id FROM campaigns WHERE created_by = ?)`,
    [`Suppressed (${params.reason})`, now, check.normalized, params.userId]
  );

  return db.get<SuppressedEmailRecord>(
    'SELECT * FROM suppressed_emails WHERE user_id = ? AND normalized_email = ?',
    [params.userId, check.normalized]
  )!;
}

export function processOneClickUnsubscribe(token: string): { email: string } {
  const payload = verifyUnsubscribeToken(token);
  suppressEmail({
    userId: payload.uid,
    email: payload.email,
    reason: 'unsubscribed',
    source: payload.cid ? `campaign:${payload.cid}` : 'unsubscribe_link',
  });
  return { email: payload.email };
}

export function isEmailSuppressed(userId: string, email: string): boolean {
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  const row = db.get<{ id: string }>(
    'SELECT id FROM suppressed_emails WHERE user_id = ? AND normalized_email = ?',
    [userId, normalized]
  );
  return Boolean(row);
}

export function getSuppressedEmailSet(userId: string): Set<string> {
  const db = getDb();
  const rows = db.all<{ normalized_email: string }>(
    'SELECT normalized_email FROM suppressed_emails WHERE user_id = ?',
    [userId]
  );
  return new Set(rows.map((r) => r.normalized_email));
}

export function listSuppressedEmails(params: {
  userId: string;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  const db = getDb();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = ['user_id = ?'];
  const sqlParams: (string | number)[] = [params.userId];

  if (params.search?.trim()) {
    const q = `%${params.search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(email) LIKE ? OR LOWER(reason) LIKE ?)');
    sqlParams.push(q, q);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const countRow = db.get<{ total: number }>(
    `SELECT COUNT(*) as total FROM suppressed_emails ${where}`,
    sqlParams
  );
  const total = countRow?.total ?? 0;

  const items = db.all<SuppressedEmailRecord>(
    `SELECT * FROM suppressed_emails ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...sqlParams, pageSize, offset]
  );

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function removeSuppressedEmail(userId: string, id: string): void {
  const db = getDb();
  const result = db.run(
    'DELETE FROM suppressed_emails WHERE id = ? AND user_id = ?',
    [id, userId]
  );
  if (result.changes === 0) {
    throw new HttpError(404, 'Suppressed email entry not found');
  }
}
