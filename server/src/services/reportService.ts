import * as XLSX from 'xlsx';
import { getDb } from '../db/migrate.js';
import { getCampaignById } from './campaignService.js';
import { suppressEmail } from './complianceService.js';
import { HttpError } from '../middleware/errorHandler.js';

export interface DeliveryReportRow {
  id: string;
  campaign_id: string;
  recipient_id: string;
  recipient_name: string;
  recipient_email: string;
  personalized_subject: string;
  status: string;
  status_label: string;
  attempt_count: number;
  gmail_message_id: string | null;
  gmail_thread_id: string | null;
  error_code: string | null;
  error_message: string | null;
  is_permanent_failure: boolean;
  sent_at: string | null;
  updated_at: string;
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  sending: 'Sending',
  accepted_by_gmail: 'Accepted by Gmail for sending',
  delivery_confirmed: 'Delivery confirmed',
  bounced_or_rejected: 'Bounced or rejected',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function getCampaignReport(
  campaignId: string,
  filters?: {
    status?: string;
    search?: string;
    ownerId?: string;
    page?: number;
    pageSize?: number;
    forExport?: boolean;
  }
) {
  const campaign = getCampaignById(campaignId, filters?.ownerId);
  if (!campaign) {
    throw new HttpError(404, 'Campaign not found');
  }

  const db = getDb();
  const conditions = ['campaign_id = ?'];
  const params: (string | number)[] = [campaignId];

  if (filters?.status && filters.status !== 'All') {
    conditions.push('status = ?');
    params.push(filters.status);
  }
  if (filters?.search?.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(recipient_name) LIKE ? OR LOWER(recipient_email) LIKE ?)');
    params.push(q, q);
  }

  const where = conditions.join(' AND ');
  const countRow = db.get<{ total: number }>(
    `SELECT COUNT(*) as total FROM campaign_deliveries WHERE ${where}`,
    params
  );
  const total = countRow?.total ?? 0;

  const page = Math.max(1, filters?.page ?? 1);
  const maxPageSize = filters?.forExport ? 100000 : 500;
  const pageSize = Math.min(maxPageSize, Math.max(1, filters?.pageSize ?? 100));
  const offset = (page - 1) * pageSize;

  const rows = db.all<{
    id: string;
    campaign_id: string;
    recipient_id: string;
    recipient_name: string;
    recipient_email: string;
    personalized_subject: string;
    status: string;
    attempt_count: number;
    gmail_message_id: string | null;
    gmail_thread_id: string | null;
    error_code: string | null;
    error_message: string | null;
    is_permanent_failure: number;
    sent_at: string | null;
    updated_at: string;
  }>(
    `SELECT * FROM campaign_deliveries
     WHERE ${where}
     ORDER BY updated_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const items: DeliveryReportRow[] = rows.map((r) => ({
    id: r.id,
    campaign_id: r.campaign_id,
    recipient_id: r.recipient_id,
    recipient_name: r.recipient_name,
    recipient_email: r.recipient_email,
    personalized_subject: r.personalized_subject,
    status: r.status,
    status_label: STATUS_LABELS[r.status] ?? r.status,
    attempt_count: r.attempt_count,
    gmail_message_id: r.gmail_message_id,
    gmail_thread_id: r.gmail_thread_id,
    error_code: r.error_code,
    error_message: r.error_message,
    is_permanent_failure: Boolean(r.is_permanent_failure),
    sent_at: r.sent_at,
    updated_at: r.updated_at,
  }));

  return {
    campaign,
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function exportCampaignReportFile(
  campaignId: string,
  format: 'xlsx' | 'csv',
  ownerId?: string
): { buffer: Buffer; filename: string; mimeType: string } {
  const { campaign, items } = getCampaignReport(campaignId, {
    ownerId,
    page: 1,
    pageSize: 100000,
    forExport: true,
  });

  const exportRows = items.map((item) => ({
    'Recipient Name': item.recipient_name,
    'Email Address': item.recipient_email,
    'Personalized Subject': item.personalized_subject,
    'Sending Status': item.status_label,
    'Status Code': item.status,
    Timestamp: item.sent_at ?? item.updated_at,
    'Gmail Message ID': item.gmail_message_id ?? '',
    Attempts: item.attempt_count,
    'Error Message': item.error_message ?? '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Delivery Report');

  const safeSlug = campaign.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'campaign';

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    return {
      buffer: Buffer.from(csv, 'utf8'),
      filename: `${safeSlug}-delivery-report.csv`,
      mimeType: 'text/csv; charset=utf-8',
    };
  }

  const xlsxBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return {
    buffer: xlsxBuffer,
    filename: `${safeSlug}-delivery-report.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

export function updateDeliveryOutcome(
  deliveryId: string,
  status: 'delivery_confirmed' | 'bounced_or_rejected',
  errorMessage?: string,
  ownerId?: string
): void {
  const db = getDb();
  const row = db.get<{
    id: string;
    campaign_id: string;
    recipient_email: string;
    created_by: string;
  }>(
    `SELECT d.id, d.campaign_id, d.recipient_email, c.created_by
     FROM campaign_deliveries d
     JOIN campaigns c ON c.id = d.campaign_id
     WHERE d.id = ?`,
    [deliveryId]
  );
  if (!row || (ownerId && row.created_by !== ownerId)) {
    throw new HttpError(404, 'Delivery record not found');
  }

  db.run(
    `UPDATE campaign_deliveries
     SET status = ?, error_message = ?, updated_at = ?
     WHERE id = ?`,
    [status, errorMessage ?? null, new Date().toISOString(), deliveryId]
  );

  if (status === 'bounced_or_rejected') {
    suppressEmail({
      userId: row.created_by,
      email: row.recipient_email,
      reason: 'bounced',
      source: `campaign:${row.campaign_id}`,
    });
  }
}
