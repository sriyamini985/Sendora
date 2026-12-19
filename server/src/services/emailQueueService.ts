import { EventEmitter } from 'node:events';
import { env } from '../config/env.js';
import { getDb } from '../db/migrate.js';
import {
  getGmailStatus,
  GmailError,
  sendIndividualGmailMessage,
  type GmailSendInput,
  type GmailSendResult,
} from './gmailService.js';
import {
  buildEmailSafeHtmlDocument,
  htmlToPlainText,
  renderHtmlWithPlaceholders,
  renderTextWithPlaceholders,
} from './templateService.js';
import { buildUnsubscribeUrl, isEmailSuppressed } from './complianceService.js';
import { logger } from '../utils/logger.js';

export type CampaignStatus =
  | 'Draft'
  | 'Scheduled'
  | 'Sending'
  | 'Paused'
  | 'Completed'
  | 'Failed'
  | 'Cancelled';

export type DeliveryStatus =
  | 'pending'
  | 'sending'
  | 'accepted_by_gmail'
  | 'delivery_confirmed'
  | 'bounced_or_rejected'
  | 'failed'
  | 'cancelled';

export interface QueueProgressEvent {
  campaignId: string;
  status: CampaignStatus;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  pendingCount: number;
  cancelledCount: number;
  lastDelivery?: {
    id: string;
    recipientEmail: string;
    recipientName: string;
    status: DeliveryStatus;
    errorMessage: string | null;
    timestamp: string;
  };
}

interface CampaignRow {
  id: string;
  name: string;
  list_id: string;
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
  error_summary: string | null;
  created_by: string;
}

interface DeliveryWithRecipientRow {
  id: string;
  campaign_id: string;
  recipient_id: string;
  recipient_name: string;
  recipient_email: string;
  status: DeliveryStatus;
  attempt_count: number;
  next_retry_at: string | null;
  college: string;
  event: string;
  registration_id: string;
  raw_data_json: string;
}

export type EmailSenderFn = (input: GmailSendInput) => Promise<GmailSendResult>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function computeBackoffDelayMs(attempt: number, baseMs = 2000): number {
  const exponential = baseMs * Math.pow(2, Math.max(0, attempt - 1));
  const jitter = Math.floor(Math.random() * 500);
  return Math.min(60_000, exponential + jitter);
}

class EmailQueueEngine extends EventEmitter {
  private readonly activeWorkers = new Set<string>();
  private schedulerTimer: NodeJS.Timeout | null = null;
  private senderFn: EmailSenderFn = sendIndividualGmailMessage;

  public setSenderForTesting(fn: EmailSenderFn): void {
    this.senderFn = fn;
  }

  public resetSender(): void {
    this.senderFn = sendIndividualGmailMessage;
  }

  public recomputeCampaignCounts(campaignId: string): QueueProgressEvent | null {
    const db = getDb();
    const counts = db.get<{
      total: number;
      sent: number;
      failed: number;
      pending: number;
      cancelled: number;
    }>(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN status IN ('accepted_by_gmail', 'delivery_confirmed') THEN 1 ELSE 0 END) as sent,
         SUM(CASE WHEN status IN ('failed', 'bounced_or_rejected') THEN 1 ELSE 0 END) as failed,
         SUM(CASE WHEN status IN ('pending', 'sending') THEN 1 ELSE 0 END) as pending,
         SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
       FROM campaign_deliveries
       WHERE campaign_id = ?`,
      [campaignId]
    );

    const campaign = db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', [campaignId]);
    if (!campaign || !counts) return null;

    const total = counts.total ?? 0;
    const sent = counts.sent ?? 0;
    const failed = counts.failed ?? 0;
    const pending = counts.pending ?? 0;
    const cancelled = counts.cancelled ?? 0;

    db.run(
      `UPDATE campaigns
       SET total_recipients = ?, sent_count = ?, failed_count = ?, pending_count = ?, cancelled_count = ?, updated_at = ?
       WHERE id = ?`,
      [total, sent, failed, pending, cancelled, new Date().toISOString(), campaignId]
    );

    return {
      campaignId,
      status: campaign.status,
      totalRecipients: total,
      sentCount: sent,
      failedCount: failed,
      pendingCount: pending,
      cancelledCount: cancelled,
    };
  }

  public startWorker(campaignId: string): void {
    if (this.activeWorkers.has(campaignId)) {
      return;
    }
    this.activeWorkers.add(campaignId);
    void this.processCampaignLoop(campaignId).finally(() => {
      this.activeWorkers.delete(campaignId);
    });
  }

  private emitProgress(event: QueueProgressEvent): void {
    this.emit('progress', event);
    this.emit(`campaign:${event.campaignId}`, event);
  }

  private async processCampaignLoop(campaignId: string): Promise<void> {
    const db = getDb();
    logger.info('Starting email queue worker', { campaignId });

    try {
      while (true) {
        const campaign = db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', [campaignId]);
        if (!campaign || campaign.status !== 'Sending') {
          break;
        }

        const nowIso = new Date().toISOString();

        // Find next due pending delivery (atomic single worker per campaign)
        const nextDelivery = db.get<DeliveryWithRecipientRow>(
          `SELECT
             d.id, d.campaign_id, d.recipient_id, d.recipient_name, d.recipient_email,
             d.status, d.attempt_count, d.next_retry_at,
             r.college, r.event, r.registration_id, r.raw_data_json
           FROM campaign_deliveries d
           JOIN recipients r ON r.id = d.recipient_id
           WHERE d.campaign_id = ?
             AND d.status = 'pending'
             AND (d.next_retry_at IS NULL OR d.next_retry_at <= ?)
           ORDER BY r.row_index ASC
           LIMIT 1`,
          [campaignId, nowIso]
        );

        if (!nextDelivery) {
          // Check if there are pending deliveries waiting on retry backoff
          const waitingRetry = db.get<{ next_retry_at: string }>(
            `SELECT next_retry_at
             FROM campaign_deliveries
             WHERE campaign_id = ? AND status = 'pending' AND next_retry_at IS NOT NULL
             ORDER BY next_retry_at ASC
             LIMIT 1`,
            [campaignId]
          );

          if (waitingRetry) {
            const waitMs = Math.max(
              500,
              Math.min(5000, new Date(waitingRetry.next_retry_at).getTime() - Date.now())
            );
            await sleep(waitMs);
            continue;
          }

          // No pending items remain: finalize campaign status
          const counts = this.recomputeCampaignCounts(campaignId);
          const finalStatus: CampaignStatus =
            counts && counts.sentCount === 0 && counts.failedCount > 0 ? 'Failed' : 'Completed';
          const completedAt = new Date().toISOString();

          db.run(
            `UPDATE campaigns SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
            [finalStatus, completedAt, completedAt, campaignId]
          );

          if (counts) {
            this.emitProgress({ ...counts, status: finalStatus });
          }
          logger.info('Campaign queue finished', { campaignId, finalStatus });
          break;
        }

        // Guard against duplicate sends: update only if currently pending
        const claimed = db.run(
          `UPDATE campaign_deliveries
           SET status = 'sending', updated_at = ?
           WHERE id = ? AND status = 'pending'`,
          [nowIso, nextDelivery.id]
        );

        if (claimed.changes === 0) {
          continue;
        }

        // Compliance guard: never send to an unsubscribed / bounced / suppressed email
        if (isEmailSuppressed(campaign.created_by, nextDelivery.recipient_email)) {
          const ts = new Date().toISOString();
          db.run(
            `UPDATE campaign_deliveries
             SET status = 'cancelled',
                 error_code = 'SUPPRESSED',
                 error_message = 'Skipped: recipient is on suppression/unsubscribe list',
                 updated_at = ?
             WHERE id = ?`,
            [ts, nextDelivery.id]
          );
          const progress = this.recomputeCampaignCounts(campaignId);
          if (progress) {
            this.emitProgress({
              ...progress,
              lastDelivery: {
                id: nextDelivery.id,
                recipientEmail: nextDelivery.recipient_email,
                recipientName: nextDelivery.recipient_name,
                status: 'cancelled',
                errorMessage: 'Recipient suppressed/unsubscribed',
                timestamp: ts,
              },
            });
          }
          continue;
        }

        const rawData = JSON.parse(nextDelivery.raw_data_json) as Record<string, string>;
        const placeholderCtx = {
          name: nextDelivery.recipient_name,
          email: nextDelivery.recipient_email,
          college: nextDelivery.college,
          event: nextDelivery.event,
          registrationId: nextDelivery.registration_id,
          rawData,
        };

        const unsubscribeUrl = buildUnsubscribeUrl({
          userId: campaign.created_by,
          email: nextDelivery.recipient_email,
          campaignId: campaign.id,
        });

        const personalizedSubject = renderTextWithPlaceholders(
          campaign.subject_snapshot,
          placeholderCtx
        );
        const personalizedInnerHtml = renderHtmlWithPlaceholders(
          campaign.body_html_snapshot,
          placeholderCtx
        );
        const fullHtml = buildEmailSafeHtmlDocument({
          subject: personalizedSubject,
          bodyHtml: personalizedInnerHtml,
          includeFooter: true,
          unsubscribeUrl,
        });
        const textBody = `${htmlToPlainText(fullHtml)}\n\nUnsubscribe: ${unsubscribeUrl}`;

        try {
          const result = await this.senderFn({
            toEmail: nextDelivery.recipient_email,
            toName: nextDelivery.recipient_name || undefined,
            subject: personalizedSubject,
            htmlBody: fullHtml,
            textBody,
            unsubscribeUrl,
          });

          const sentAt = new Date().toISOString();
          db.run(
            `UPDATE campaign_deliveries
             SET status = 'accepted_by_gmail',
                 personalized_subject = ?,
                 gmail_message_id = ?,
                 gmail_thread_id = ?,
                 error_code = NULL,
                 error_message = NULL,
                 sent_at = ?,
                 updated_at = ?
             WHERE id = ?`,
            [
              personalizedSubject,
              result.messageId,
              result.threadId,
              sentAt,
              sentAt,
              nextDelivery.id,
            ]
          );

          const progress = this.recomputeCampaignCounts(campaignId);
          if (progress) {
            this.emitProgress({
              ...progress,
              lastDelivery: {
                id: nextDelivery.id,
                recipientEmail: nextDelivery.recipient_email,
                recipientName: nextDelivery.recipient_name,
                status: 'accepted_by_gmail',
                errorMessage: null,
                timestamp: sentAt,
              },
            });
          }
        } catch (err) {
          const gmailErr =
            err instanceof GmailError
              ? err
              : new GmailError(
                  err instanceof Error ? err.message : 'Unknown error',
                  'UNKNOWN_ERROR',
                  true
                );

          const nextAttempt = nextDelivery.attempt_count + 1;
          const nowTs = new Date().toISOString();

          // If OAuth/Quota/Sender mismatch occurs, pause campaign cleanly so admin can fix it
          if (
            [
              'OAUTH_NOT_CONFIGURED',
              'GMAIL_NOT_CONNECTED',
              'SENDER_ACCOUNT_MISMATCH',
              'TOKEN_REFRESH_FAILED',
              'DAILY_LIMIT_EXCEEDED',
              'SAFETY_QUOTA_REACHED',
            ].includes(gmailErr.code)
          ) {
            db.run(
              `UPDATE campaign_deliveries
               SET status = 'pending',
                   personalized_subject = ?,
                   error_code = ?,
                   error_message = ?,
                   updated_at = ?
               WHERE id = ?`,
              [personalizedSubject, gmailErr.code, gmailErr.message, nowTs, nextDelivery.id]
            );

            db.run(
              `UPDATE campaigns
               SET status = 'Paused', error_summary = ?, updated_at = ?
               WHERE id = ?`,
              [gmailErr.message, nowTs, campaignId]
            );

            const progress = this.recomputeCampaignCounts(campaignId);
            if (progress) {
              this.emitProgress({
                ...progress,
                status: 'Paused',
                lastDelivery: {
                  id: nextDelivery.id,
                  recipientEmail: nextDelivery.recipient_email,
                  recipientName: nextDelivery.recipient_name,
                  status: 'pending',
                  errorMessage: gmailErr.message,
                  timestamp: nowTs,
                },
              });
            }
            logger.warn('Campaign paused due to Gmail auth/quota condition', {
              campaignId,
              code: gmailErr.code,
            });
            break;
          }

          if (!gmailErr.isPermanent && nextAttempt <= env.MAX_RETRY_ATTEMPTS) {
            const delayMs = computeBackoffDelayMs(nextAttempt);
            const retryAt = new Date(Date.now() + delayMs).toISOString();

            db.run(
              `UPDATE campaign_deliveries
               SET status = 'pending',
                   personalized_subject = ?,
                   attempt_count = ?,
                   next_retry_at = ?,
                   error_code = ?,
                   error_message = ?,
                   is_permanent_failure = 0,
                   updated_at = ?
               WHERE id = ?`,
              [
                personalizedSubject,
                nextAttempt,
                retryAt,
                gmailErr.code,
                `Temporary failure (retry ${nextAttempt}/${env.MAX_RETRY_ATTEMPTS}): ${gmailErr.message}`,
                nowTs,
                nextDelivery.id,
              ]
            );

            const progress = this.recomputeCampaignCounts(campaignId);
            if (progress) {
              this.emitProgress({
                ...progress,
                lastDelivery: {
                  id: nextDelivery.id,
                  recipientEmail: nextDelivery.recipient_email,
                  recipientName: nextDelivery.recipient_name,
                  status: 'pending',
                  errorMessage: gmailErr.message,
                  timestamp: nowTs,
                },
              });
            }
          } else {
            db.run(
              `UPDATE campaign_deliveries
               SET status = 'failed',
                   personalized_subject = ?,
                   attempt_count = ?,
                   next_retry_at = NULL,
                   error_code = ?,
                   error_message = ?,
                   is_permanent_failure = ?,
                   updated_at = ?
               WHERE id = ?`,
              [
                personalizedSubject,
                nextAttempt,
                gmailErr.code,
                gmailErr.message,
                gmailErr.isPermanent ? 1 : 0,
                nowTs,
                nextDelivery.id,
              ]
            );

            const progress = this.recomputeCampaignCounts(campaignId);
            if (progress) {
              this.emitProgress({
                ...progress,
                lastDelivery: {
                  id: nextDelivery.id,
                  recipientEmail: nextDelivery.recipient_email,
                  recipientName: nextDelivery.recipient_name,
                  status: 'failed',
                  errorMessage: gmailErr.message,
                  timestamp: nowTs,
                },
              });
            }
          }
        }

        // Respect configurable sending interval between individual messages
        const interval = Math.max(env.MIN_SEND_INTERVAL_MS, campaign.send_interval_ms);
        await sleep(interval);
      }
    } catch (unexpected) {
      logger.error('Unexpected error in campaign queue worker', {
        campaignId,
        error: unexpected instanceof Error ? unexpected.message : 'unknown',
      });
    }
  }

  public recoverAndStartScheduler(): void {
    const db = getDb();
    // Recover any deliveries stuck in 'sending' during an unclean shutdown
    db.run(
      `UPDATE campaign_deliveries SET status = 'pending', updated_at = ? WHERE status = 'sending'`,
      [new Date().toISOString()]
    );

    const activeSending = db.all<{ id: string }>(
      `SELECT id FROM campaigns WHERE status = 'Sending'`
    );
    for (const c of activeSending) {
      this.startWorker(c.id);
    }

    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
    }

    this.schedulerTimer = setInterval(() => {
      this.checkScheduledCampaigns();
    }, 15_000);
  }

  public stopScheduler(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private checkScheduledCampaigns(): void {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const due = db.all<{ id: string }>(
      `SELECT id FROM campaigns WHERE status = 'Scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?`,
      [nowIso]
    );

    if (due.length === 0) return;

    const gmailStatus = getGmailStatus();
    for (const c of due) {
      if (!gmailStatus.configured || !gmailStatus.connected || !gmailStatus.accountMatchesExpected) {
        const msg =
          'Scheduled campaign could not start because official Gmail account is not connected or does not match.';
        db.run(
          `UPDATE campaigns SET status = 'Failed', error_summary = ?, updated_at = ? WHERE id = ?`,
          [msg, nowIso, c.id]
        );
        continue;
      }

      db.run(
        `UPDATE campaigns SET status = 'Sending', started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ?`,
        [nowIso, nowIso, c.id]
      );
      this.startWorker(c.id);
    }
  }
}

export const emailQueueEngine = new EmailQueueEngine();
