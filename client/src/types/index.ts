export type NavSection =
  | 'dashboard'
  | 'new-campaign'
  | 'recipients'
  | 'templates'
  | 'history'
  | 'reports'
  | 'suppression'
  | 'gmail-settings';

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  created_at: string;
}

export interface GmailConnectionStatus {
  configured: boolean;
  missingEnvFields: string[];
  connected: boolean;
  connectedEmail: string | null;
  expectedSenderEmail: string;
  senderName: string;
  redirectUri: string;
  accountMatchesExpected: boolean;
  tokenExpiry: number | null;
  hasRefreshToken: boolean;
  scopes: string[];
  connectedAt: string | null;
  dailyQuotaLimit: number;
  sentLast24Hours: number;
}

export interface DnsCheckResult {
  domain: string;
  spf: string | null;
  dmarc: string | null;
  mxCount: number;
  isGmailConsumer?: boolean;
  dkimNote?: string;
}

export interface ColumnMapping {
  name: string;
  email: string;
  college: string;
  event: string;
  registrationId: string;
}

export interface RecipientList {
  id: string;
  name: string;
  source_filename: string;
  file_type: string;
  headers: string[];
  column_mapping: ColumnMapping;
  total_rows: number;
  valid_count: number;
  invalid_count: number;
  duplicate_count: number;
  consent_confirmed?: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface RecipientRow {
  id: string;
  list_id: string;
  row_index: number;
  name: string;
  email: string;
  normalized_email: string;
  college: string;
  event: string;
  registration_id: string;
  raw_data: Record<string, string>;
  is_valid: boolean;
  is_duplicate: boolean;
  unsubscribed?: boolean;
  validation_error: string | null;
}

export interface SuppressedEmailItem {
  id: string;
  email: string;
  normalized_email: string;
  reason: 'unsubscribed' | 'bounced' | 'complaint' | 'manual';
  source: string;
  created_at: string;
}

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  body_html: string;
  design_json: Record<string, unknown>;
  placeholders: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type CampaignStatus =
  | 'Draft'
  | 'Scheduled'
  | 'Sending'
  | 'Paused'
  | 'Completed'
  | 'Failed'
  | 'Cancelled';

export interface Campaign {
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
  created_at: string;
  updated_at: string;
}

export interface DashboardSummary {
  metrics: {
    totalCampaigns: number;
    totalRecipients: number;
    sentEmails: number;
    failedEmails: number;
    pendingEmails: number;
  };
  recentCampaigns: Campaign[];
  gmail: GmailConnectionStatus;
}

export interface PlaceholderAnalysis {
  usedPlaceholders: string[];
  unmappedPlaceholders: string[];
  emptyValueWarnings: Array<{ placeholder: string; missingCount: number }>;
}

export interface PreflightResult {
  campaignId: string;
  totalValidRecipients: number;
  skippedInvalidCount: number;
  skippedDuplicateCount: number;
  skippedSuppressedCount?: number;
  consentConfirmed?: boolean;
  gmailReady: boolean;
  gmailStatus: GmailConnectionStatus;
  placeholderAnalysis: PlaceholderAnalysis;
}

export interface DeliveryReportItem {
  id: string;
  campaign_id: string;
  recipient_id: string;
  recipient_name: string;
  recipient_email: string;
  personalized_subject: string;
  status:
    | 'pending'
    | 'sending'
    | 'accepted_by_gmail'
    | 'delivery_confirmed'
    | 'bounced_or_rejected'
    | 'failed'
    | 'cancelled';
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
    status: string;
    errorMessage: string | null;
    timestamp: string;
  };
}
