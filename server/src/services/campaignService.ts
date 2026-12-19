import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { getDb } from '../db/migrate.js';
import { getGmailStatus } from './gmailService.js';
import { getRecipientListById, getRecipientsForList } from './spreadsheetService.js';
import { getSuppressedEmailSet } from './complianceService.js';
import {
  analyzeTemplatePlaceholders,
  sanitizeEmailHtml,
} from './templateService.js';
import { emailQueueEngine, type CampaignStatus } from './emailQueueService.js';
import { HttpError } from '../middleware/errorHandler.js';

export interface CampaignRecord {
  id: string;
  name: string;
  list_id: string;
  list_name?: string;
  template_id: string | null;
  subject_snapshot: string;
  body_html_snapshot: string;
  sender_email: string;
  status: CampaignStatus;
  send_interval_ms: number;
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  pending_count: number;
  cancelled_count: number;
  confirmed_by: string | null;
  confirmed_at: string | null;
  error_summary: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function createCampaign(params: {
  name: string;
  listId: string;
  templateId?: string | null;
  subject: string;
  bodyHtml: string;
  sendIntervalMs?: number;
  scheduledAt?: string | null;
  createdBy: string;
}): CampaignRecord {
  const db = getDb();
  const list = getRecipientListById(params.listId, params.createdBy);
  if (!list) {
    throw new HttpError(404, 'Selected recipient list not found');
  }

  const suppressed = getSuppressedEmailSet(params.createdBy);
  const allRecipients = getRecipientsForList(params.listId, params.createdBy);
  const validRecipients = allRecipients.filter(
    (r) =>
      r.is_valid &&
      !r.is_duplicate &&
      !r.unsubscribed &&
      !suppressed.has(r.normalized_email)
  );

  if (validRecipients.length === 0) {
    throw new HttpError(
      400,
      'Selected recipient list contains no eligible (valid, unique, non-suppressed) recipients'
    );
  }

  const sanitizedBody = sanitizeEmailHtml(params.bodyHtml);
  const campaignId = crypto.randomUUID();
  const now = new Date().toISOString();
  const interval = Math.max(
    env.MIN_SEND_INTERVAL_MS,
    params.sendIntervalMs ?? env.DEFAULT_SEND_INTERVAL_MS
  );

  db.transaction(() => {
    db.run(
      `INSERT INTO campaigns
       (id, name, list_id, template_id, subject_snapshot, body_html_snapshot, sender_email, status, send_interval_ms, scheduled_at, total_recipients, sent_count, failed_count, pending_count, cancelled_count, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?, 0, 0, ?, 0, ?, ?, ?)`,
      [
        campaignId,
        params.name.trim(),
        params.listId,
        params.templateId ?? null,
        params.subject.trim(),
        sanitizedBody,
        env.GMAIL_SENDER_ADDRESS.toLowerCase(),
        interval,
        params.scheduledAt ?? null,
        validRecipients.length,
        validRecipients.length,
        params.createdBy,
        now,
        now,
      ]
    );

    for (const r of validRecipients) {
      db.run(
        `INSERT INTO campaign_deliveries
         (id, campaign_id, recipient_id, recipient_name, recipient_email, status, attempt_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
        [crypto.randomUUID(), campaignId, r.id, r.name, r.email, now, now]
      );
    }
  });

  return getCampaignById(campaignId, params.createdBy)!;
}

export function preflightCampaignCheck(campaignId: string, ownerId?: string) {
  const campaign = getCampaignById(campaignId, ownerId);
  if (!campaign) throw new HttpError(404, 'Campaign not found');

  const list = getRecipientListById(campaign.list_id);
  if (!list) throw new HttpError(404, 'Recipient list not found');

  const suppressed = getSuppressedEmailSet(campaign.created_by);
  const allRecipients = getRecipientsForList(campaign.list_id);
  const uniqueValid = allRecipients.filter((r) => r.is_valid && !r.is_duplicate);
  const skippedSuppressedCount = uniqueValid.filter(
    (r) => r.unsubscribed || suppressed.has(r.normalized_email)
  ).length;
  const eligibleRecipients = uniqueValid.filter(
    (r) => !r.unsubscribed && !suppressed.has(r.normalized_email)
  );

  const placeholderAnalysis = analyzeTemplatePlaceholders({
    subject: campaign.subject_snapshot,
    bodyHtml: campaign.body_html_snapshot,
    headers: list.headers,
    columnMapping: list.column_mapping,
    recipients: eligibleRecipients.map((r) => ({
      name: r.name,
      email: r.email,
      college: r.college,
      event: r.event,
      registrationId: r.registration_id,
      rawData: r.raw_data,
    })),
  });

  const gmail = getGmailStatus();

  return {
    campaignId: campaign.id,
    totalValidRecipients: eligibleRecipients.length,
    skippedInvalidCount: list.invalid_count,
    skippedDuplicateCount: list.duplicate_count,
    skippedSuppressedCount,
    consentConfirmed: list.consent_confirmed,
    gmailReady: gmail.configured && gmail.connected && gmail.accountMatchesExpected,
    gmailStatus: gmail,
    placeholderAnalysis,
  };
}

export function launchCampaign(params: {
  campaignId: string;
  confirmedBy: string;
  scheduledAt?: string | null;
  ownerId?: string;
}): CampaignRecord {
  const db = getDb();
  const campaign = getCampaignById(params.campaignId, params.ownerId);
  if (!campaign) throw new HttpError(404, 'Campaign not found');

  if (!['Draft', 'Paused', 'Scheduled'].includes(campaign.status)) {
    throw new HttpError(400, `Cannot launch campaign from "${campaign.status}" status`);
  }

  const gmail = getGmailStatus();
  if (!gmail.configured) {
    throw new HttpError(
      400,
      `Google OAuth is not configured (${gmail.missingEnvFields.join(', ')}). Configure credentials before sending.`
    );
  }
  if (!gmail.connected) {
    throw new HttpError(
      400,
      `Connect official Gmail account (${gmail.expectedSenderEmail}) before launching a campaign.`
    );
  }
  if (!gmail.accountMatchesExpected) {
    throw new HttpError(
      403,
      `Connected Gmail (${gmail.connectedEmail}) does not match configured sender (${gmail.expectedSenderEmail}).`
    );
  }

  const now = new Date().toISOString();

  if (params.scheduledAt) {
    const schedDate = new Date(params.scheduledAt);
    if (Number.isNaN(schedDate.getTime()) || schedDate.getTime() <= Date.now()) {
      throw new HttpError(400, 'Scheduled date/time must be in the future');
    }

    db.run(
      `UPDATE campaigns
       SET status = 'Scheduled', scheduled_at = ?, confirmed_by = ?, confirmed_at = ?, error_summary = NULL, updated_at = ?
       WHERE id = ?`,
      [schedDate.toISOString(), params.confirmedBy, now, now, campaign.id]
    );
    return getCampaignById(campaign.id, params.ownerId)!;
  }

  db.run(
    `UPDATE campaigns
     SET status = 'Sending', started_at = COALESCE(started_at, ?), confirmed_by = ?, confirmed_at = ?, error_summary = NULL, updated_at = ?
     WHERE id = ?`,
    [now, params.confirmedBy, now, now, campaign.id]
  );

  emailQueueEngine.startWorker(campaign.id);
  return getCampaignById(campaign.id, params.ownerId)!;
}

export function pauseCampaign(campaignId: string, ownerId?: string): CampaignRecord {
  const db = getDb();
  const campaign = getCampaignById(campaignId, ownerId);
  if (!campaign) throw new HttpError(404, 'Campaign not found');
  if (campaign.status !== 'Sending' && campaign.status !== 'Scheduled') {
    throw new HttpError(400, `Cannot pause campaign in "${campaign.status}" status`);
  }

  db.run(`UPDATE campaigns SET status = 'Paused', updated_at = ? WHERE id = ?`, [
    new Date().toISOString(),
    campaignId,
  ]);
  return getCampaignById(campaignId, ownerId)!;
}

export function resumeCampaign(campaignId: string, ownerId?: string): CampaignRecord {
  return launchCampaign({ campaignId, confirmedBy: 'resumed', ownerId });
}

export function cancelPendingCampaign(campaignId: string, ownerId?: string): CampaignRecord {
  const db = getDb();
  const campaign = getCampaignById(campaignId, ownerId);
  if (!campaign) throw new HttpError(404, 'Campaign not found');

  const now = new Date().toISOString();
  db.transaction(() => {
    db.run(
      `UPDATE campaign_deliveries
       SET status = 'cancelled', updated_at = ?
       WHERE campaign_id = ? AND status = 'pending'`,
      [now, campaignId]
    );

    const nextStatus: CampaignStatus =
      campaign.sent_count > 0 ? 'Completed' : 'Cancelled';

    db.run(
      `UPDATE campaigns
       SET status = ?, completed_at = ?, updated_at = ?
       WHERE id = ?`,
      [nextStatus, now, now, campaignId]
    );
  });

  emailQueueEngine.recomputeCampaignCounts(campaignId);
  return getCampaignById(campaignId, ownerId)!;
}

export function retryFailedDeliveries(campaignId: string, ownerId?: string): CampaignRecord {
  const db = getDb();
  const campaign = getCampaignById(campaignId, ownerId);
  if (!campaign) throw new HttpError(404, 'Campaign not found');

  const gmail = getGmailStatus();
  if (!gmail.configured || !gmail.connected || !gmail.accountMatchesExpected) {
    throw new HttpError(
      400,
      `Connect official Gmail account (${gmail.expectedSenderEmail}) before retrying failed recipients.`
    );
  }

  const now = new Date().toISOString();
  const result = db.run(
    `UPDATE campaign_deliveries
     SET status = 'pending', attempt_count = 0, next_retry_at = NULL, is_permanent_failure = 0, error_code = NULL, error_message = NULL, updated_at = ?
     WHERE campaign_id = ? AND status IN ('failed', 'bounced_or_rejected')`,
    [now, campaignId]
  );

  if (result.changes === 0) {
    throw new HttpError(400, 'No failed recipients available to retry in this campaign');
  }

  db.run(
    `UPDATE campaigns
     SET status = 'Sending', completed_at = NULL, error_summary = NULL, updated_at = ?
     WHERE id = ?`,
    [now, campaignId]
  );

  emailQueueEngine.recomputeCampaignCounts(campaignId);
  emailQueueEngine.startWorker(campaignId);
  return getCampaignById(campaignId, ownerId)!;
}

export function listCampaigns(filters?: {
  status?: string;
  search?: string;
  ownerId?: string;
  page?: number;
  pageSize?: number;
}): {
  campaigns: CampaignRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
} {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.ownerId) {
    conditions.push('c.created_by = ?');
    params.push(filters.ownerId);
  }
  if (filters?.status && filters.status !== 'All') {
    conditions.push('c.status = ?');
    params.push(filters.status);
  }
  if (filters?.search?.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(c.name) LIKE ? OR LOWER(c.subject_snapshot) LIKE ?)');
    params.push(q, q);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countRow = db.get<{ total: number }>(
    `SELECT COUNT(*) as total FROM campaigns c ${where}`,
    params
  );
  const total = countRow?.total ?? 0;
  const page = Math.max(1, filters?.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters?.pageSize ?? 50));
  const offset = (page - 1) * pageSize;

  const campaigns = db.all<CampaignRecord>(
    `SELECT c.*, l.name as list_name
     FROM campaigns c
     LEFT JOIN recipient_lists l ON l.id = c.list_id
     ${where}
     ORDER BY c.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    campaigns,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function getCampaignById(campaignId: string, ownerId?: string): CampaignRecord | null {
  const db = getDb();
  const sql = ownerId
    ? `SELECT c.*, l.name as list_name
       FROM campaigns c
       LEFT JOIN recipient_lists l ON l.id = c.list_id
       WHERE c.id = ? AND c.created_by = ?`
    : `SELECT c.*, l.name as list_name
       FROM campaigns c
       LEFT JOIN recipient_lists l ON l.id = c.list_id
       WHERE c.id = ?`;
  const row = db.get<CampaignRecord>(sql, ownerId ? [campaignId, ownerId] : [campaignId]);
  return row ?? null;
}

export function deleteCampaign(campaignId: string, ownerId?: string): void {
  const db = getDb();
  const campaign = getCampaignById(campaignId, ownerId);
  if (!campaign) {
    throw new HttpError(404, 'Campaign not found');
  }
  if (campaign.status === 'Sending') {
    throw new HttpError(
      400,
      'Cannot delete an actively sending campaign. Pause or cancel it first.'
    );
  }
  db.run('DELETE FROM campaigns WHERE id = ?', [campaignId]);
}

export function getDashboardSummary(ownerId?: string) {
  const db = getDb();
  const where = ownerId ? 'WHERE created_by = ?' : '';
  const stats = db.get<{
    total_campaigns: number;
    total_recipients: number;
    sent_emails: number;
    failed_emails: number;
    pending_emails: number;
  }>(
    `SELECT
       COUNT(*) as total_campaigns,
       COALESCE(SUM(total_recipients), 0) as total_recipients,
       COALESCE(SUM(sent_count), 0) as sent_emails,
       COALESCE(SUM(failed_count), 0) as failed_emails,
       COALESCE(SUM(pending_count), 0) as pending_emails
     FROM campaigns ${where}`,
    ownerId ? [ownerId] : []
  );

  const recentCampaigns = listCampaigns({ ownerId, page: 1, pageSize: 8 }).campaigns;
  const gmail = getGmailStatus();

  return {
    metrics: {
      totalCampaigns: stats?.total_campaigns ?? 0,
      totalRecipients: stats?.total_recipients ?? 0,
      sentEmails: stats?.sent_emails ?? 0,
      failedEmails: stats?.failed_emails ?? 0,
      pendingEmails: stats?.pending_emails ?? 0,
    },
    recentCampaigns,
    gmail,
  };
}
