import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import jwt from 'jsonwebtoken';
import { google } from 'googleapis';
import { env, getGoogleOAuthMissingFields, isGoogleOAuthConfigured } from '../config/env.js';
import { getDb } from '../db/migrate.js';
import { decryptSecret, encryptSecret } from './cryptoService.js';
import { logger } from '../utils/logger.js';

const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
  'openid',
];

interface OAuthConnectionRow {
  id: string;
  provider: string;
  email: string;
  expected_email: string;
  encrypted_access_token: string;
  encrypted_refresh_token: string;
  token_expiry: number;
  scope: string;
  connected_at: string;
  updated_at: string;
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

export interface GmailSendInput {
  toEmail: string;
  toName?: string;
  subject: string;
  htmlBody: string;
  textBody: string;
  unsubscribeUrl?: string;
}

export interface GmailSendResult {
  messageId: string;
  threadId: string | null;
}

export class GmailError extends Error {
  public readonly code: string;
  public readonly isPermanent: boolean;

  constructor(message: string, code: string, isPermanent: boolean) {
    super(message);
    this.code = code;
    this.isPermanent = isPermanent;
  }
}

function createOAuth2Client() {
  if (!isGoogleOAuthConfigured()) {
    throw new GmailError(
      `Google OAuth is not configured. Missing: ${getGoogleOAuthMissingFields().join(', ')}`,
      'OAUTH_NOT_CONFIGURED',
      true
    );
  }
  return new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}

export function generateOAuthState(adminId: string): string {
  return jwt.sign(
    { adminId, nonce: crypto.randomBytes(16).toString('hex') },
    env.JWT_SECRET,
    { expiresIn: '10m' }
  );
}

export function verifyOAuthState(state: string): { adminId: string } {
  const payload = jwt.verify(state, env.JWT_SECRET) as { adminId?: string };
  if (!payload.adminId) {
    throw new Error('Invalid OAuth state');
  }
  return { adminId: payload.adminId };
}

export function buildGmailAuthUrl(adminId: string): string {
  const oauth2Client = createOAuth2Client();
  const state = generateOAuthState(adminId);
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent select_account',
    scope: GMAIL_SCOPES,
    login_hint: env.GMAIL_SENDER_ADDRESS,
    include_granted_scopes: false,
    state,
  });
}

export async function handleGmailOAuthCallback(code: string): Promise<{
  email: string;
  matchesExpected: boolean;
}> {
  const oauth2Client = createOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);

  if (!tokens.access_token) {
    throw new GmailError('Google OAuth did not return an access token', 'NO_ACCESS_TOKEN', true);
  }

  oauth2Client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
  const userInfo = await oauth2.userinfo.get();
  const email = (userInfo.data.email ?? '').trim().toLowerCase();

  if (!email) {
    throw new GmailError('Unable to verify connected Google account email', 'EMAIL_NOT_VERIFIED', true);
  }

  const db = getDb();
  const existing = db.get<OAuthConnectionRow>(
    'SELECT * FROM oauth_connections WHERE provider = ?',
    ['gmail']
  );

  // Preserve previously stored refresh token if Google omits it on re-consent
  const refreshToken =
    tokens.refresh_token ||
    (existing?.encrypted_refresh_token ? decryptSecret(existing.encrypted_refresh_token) : '');

  if (!refreshToken) {
    throw new GmailError(
      'Google did not issue a refresh token. Revoke app access in Google Account permissions and reconnect.',
      'NO_REFRESH_TOKEN',
      true
    );
  }

  const now = new Date().toISOString();
  const expiry = tokens.expiry_date ?? Date.now() + 3500 * 1000;
  const scopeStr = tokens.scope ?? GMAIL_SCOPES.join(' ');

  if (existing) {
    db.run(
      `UPDATE oauth_connections
       SET email = ?, expected_email = ?, encrypted_access_token = ?, encrypted_refresh_token = ?,
           token_expiry = ?, scope = ?, updated_at = ?
       WHERE provider = ?`,
      [
        email,
        env.GMAIL_SENDER_ADDRESS.toLowerCase(),
        encryptSecret(tokens.access_token),
        encryptSecret(refreshToken),
        expiry,
        scopeStr,
        now,
        'gmail',
      ]
    );
  } else {
    db.run(
      `INSERT INTO oauth_connections
       (id, provider, email, expected_email, encrypted_access_token, encrypted_refresh_token, token_expiry, scope, connected_at, updated_at)
       VALUES (?, 'gmail', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        email,
        env.GMAIL_SENDER_ADDRESS.toLowerCase(),
        encryptSecret(tokens.access_token),
        encryptSecret(refreshToken),
        expiry,
        scopeStr,
        now,
        now,
      ]
    );
  }

  logger.info('Gmail OAuth account connected', {
    email,
    matchesExpected: email === env.GMAIL_SENDER_ADDRESS.toLowerCase(),
  });

  return {
    email,
    matchesExpected: email === env.GMAIL_SENDER_ADDRESS.toLowerCase(),
  };
}

export function disconnectGmail(): void {
  const db = getDb();
  db.run('DELETE FROM oauth_connections WHERE provider = ?', ['gmail']);
  logger.info('Gmail OAuth connection removed');
}

export function getSentCountLast24Hours(): number {
  const db = getDb();
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const row = db.get<{ count: number }>(
    `SELECT COUNT(*) as count
     FROM campaign_deliveries
     WHERE status IN ('accepted_by_gmail', 'delivery_confirmed')
       AND sent_at >= ?`,
    [cutoff]
  );
  return row?.count ?? 0;
}

export function getGmailStatus(): GmailConnectionStatus {
  const db = getDb();
  const row = db.get<OAuthConnectionRow>(
    'SELECT * FROM oauth_connections WHERE provider = ?',
    ['gmail']
  );

  const missingFields = getGoogleOAuthMissingFields();
  const expectedEmail = env.GMAIL_SENDER_ADDRESS.toLowerCase();

  return {
    configured: missingFields.length === 0,
    missingEnvFields: missingFields,
    connected: Boolean(row),
    connectedEmail: row?.email ?? null,
    expectedSenderEmail: expectedEmail,
    senderName: env.GMAIL_SENDER_NAME,
    redirectUri: env.GOOGLE_REDIRECT_URI,
    accountMatchesExpected: row ? row.email.toLowerCase() === expectedEmail : false,
    tokenExpiry: row?.token_expiry ?? null,
    hasRefreshToken: Boolean(row?.encrypted_refresh_token),
    scopes: row?.scope ? row.scope.split(/\s+/).filter(Boolean) : [],
    connectedAt: row?.connected_at ?? null,
    dailyQuotaLimit: env.DAILY_GMAIL_QUOTA_LIMIT,
    sentLast24Hours: getSentCountLast24Hours(),
  };
}

export async function checkSenderDomainDns(email = env.GMAIL_SENDER_ADDRESS) {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  if (!domain) {
    return { domain: '', spf: null, dmarc: null, mxCount: 0, note: 'Invalid sender domain' };
  }

  let spf: string | null = null;
  let dmarc: string | null = null;
  let mxCount = 0;

  try {
    const txt = await dns.resolveTxt(domain);
    const flat = txt.map((parts) => parts.join(''));
    spf = flat.find((r) => r.toLowerCase().startsWith('v=spf1')) ?? null;
  } catch {
    spf = null;
  }

  try {
    const dmarcTxt = await dns.resolveTxt(`_dmarc.${domain}`);
    const flat = dmarcTxt.map((parts) => parts.join(''));
    dmarc = flat.find((r) => r.toLowerCase().startsWith('v=dmarc1')) ?? null;
  } catch {
    dmarc = null;
  }

  try {
    const mx = await dns.resolveMx(domain);
    mxCount = mx.length;
  } catch {
    mxCount = 0;
  }

  const isGmailConsumer = domain === 'gmail.com' || domain === 'googlemail.com';
  return {
    domain,
    spf,
    dmarc,
    mxCount,
    isGmailConsumer,
    dkimNote: isGmailConsumer
      ? 'Google automatically signs @gmail.com outbound messages via Gmail API with DKIM.'
      : 'Ensure Google Workspace / provider DKIM selector TXT record (google._domainkey) is active in DNS.',
  };
}

async function getAuthenticatedGmailClient() {
  const db = getDb();
  const row = db.get<OAuthConnectionRow>(
    'SELECT * FROM oauth_connections WHERE provider = ?',
    ['gmail']
  );

  if (!row) {
    throw new GmailError(
      'No Gmail account connected. Connect brainandspinesociety.bass@gmail.com in Gmail Settings.',
      'GMAIL_NOT_CONNECTED',
      true
    );
  }

  const expectedEmail = env.GMAIL_SENDER_ADDRESS.toLowerCase();
  if (row.email.toLowerCase() !== expectedEmail) {
    throw new GmailError(
      `Connected Gmail account (${row.email}) does not match configured official sender (${expectedEmail}). Reconnect using ${expectedEmail}.`,
      'SENDER_ACCOUNT_MISMATCH',
      true
    );
  }

  const oauth2Client = createOAuth2Client();
  const accessToken = decryptSecret(row.encrypted_access_token);
  const refreshToken = decryptSecret(row.encrypted_refresh_token);

  oauth2Client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
    expiry_date: row.token_expiry,
  });

  oauth2Client.on('tokens', (newTokens) => {
    try {
      const updates: string[] = [];
      const params: (string | number)[] = [];
      if (newTokens.access_token) {
        updates.push('encrypted_access_token = ?');
        params.push(encryptSecret(newTokens.access_token));
      }
      if (newTokens.refresh_token) {
        updates.push('encrypted_refresh_token = ?');
        params.push(encryptSecret(newTokens.refresh_token));
      }
      if (newTokens.expiry_date) {
        updates.push('token_expiry = ?');
        params.push(newTokens.expiry_date);
      }
      if (updates.length > 0) {
        updates.push('updated_at = ?');
        params.push(new Date().toISOString());
        params.push('gmail');
        db.run(
          `UPDATE oauth_connections SET ${updates.join(', ')} WHERE provider = ?`,
          params
        );
      }
    } catch (err) {
      logger.error('Failed to persist refreshed Gmail token', {
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  });

  // Proactively refresh if expiring within 60 seconds
  if (!row.token_expiry || row.token_expiry <= Date.now() + 60_000) {
    const refreshed = await oauth2Client.getAccessToken();
    if (!refreshed.token) {
      throw new GmailError(
        'Failed to refresh Gmail OAuth access token. Please reconnect the Gmail account.',
        'TOKEN_REFRESH_FAILED',
        true
      );
    }
  }

  return {
    oauth2Client,
    senderEmail: row.email,
    gmail: google.gmail({ version: 'v1', auth: oauth2Client }),
  };
}

export async function refreshGmailTokenManually(): Promise<GmailConnectionStatus> {
  const { oauth2Client } = await getAuthenticatedGmailClient();
  const res = await oauth2Client.refreshAccessToken();
  const db = getDb();
  if (res.credentials.access_token) {
    db.run(
      `UPDATE oauth_connections
       SET encrypted_access_token = ?, token_expiry = ?, updated_at = ?
       WHERE provider = ?`,
      [
        encryptSecret(res.credentials.access_token),
        res.credentials.expiry_date ?? Date.now() + 3500 * 1000,
        new Date().toISOString(),
        'gmail',
      ]
    );
  }
  return getGmailStatus();
}

function encodeRfc2047(text: string): string {
  // Always UTF-8 Base64 encode header values containing non-ASCII or special chars
  if (/^[\x20-\x7E]*$/.test(text)) {
    return text;
  }
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function formatAddress(name: string | undefined, email: string): string {
  const cleanEmail = sanitizeHeaderValue(email);
  const cleanName = sanitizeHeaderValue(name ?? '').replace(/"/g, '');
  if (!cleanName) return cleanEmail;
  return `"${encodeRfc2047(cleanName)}" <${cleanEmail}>`;
}

export function buildRawMimeMessage(params: {
  fromName: string;
  fromEmail: string;
  toName?: string;
  toEmail: string;
  subject: string;
  htmlBody: string;
  textBody: string;
  unsubscribeUrl?: string;
}): string {
  const boundary = `bss_boundary_${crypto.randomBytes(12).toString('hex')}`;
  const fromHeader = formatAddress(params.fromName, params.fromEmail);
  const toHeader = formatAddress(params.toName, params.toEmail);
  const subjectHeader = encodeRfc2047(sanitizeHeaderValue(params.subject));

  const optionalHeaders: string[] = [];
  if (params.unsubscribeUrl) {
    const cleanUrl = sanitizeHeaderValue(params.unsubscribeUrl);
    optionalHeaders.push(`List-Unsubscribe: <${cleanUrl}>`);
    optionalHeaders.push('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
  }

  const lines = [
    `From: ${fromHeader}`,
    `To: ${toHeader}`,
    `Reply-To: ${sanitizeHeaderValue(params.fromEmail)}`,
    `Subject: ${subjectHeader}`,
    ...optionalHeaders,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.textBody, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.htmlBody, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'),
    '',
    `--${boundary}--`,
  ];

  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

export function classifyGmailApiError(err: unknown): GmailError {
  if (err instanceof GmailError) return err;

  const anyErr = err as {
    code?: number | string;
    status?: number;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
    response?: { status?: number; data?: { error?: { message?: string; errors?: Array<{ reason?: string }> } } };
  };

  const httpStatus = Number(anyErr?.response?.status ?? anyErr?.status ?? anyErr?.code ?? 0);
  const reasons = [
    ...(anyErr?.errors?.map((e) => e.reason ?? '') ?? []),
    ...(anyErr?.response?.data?.error?.errors?.map((e) => e.reason ?? '') ?? []),
  ];
  const message =
    anyErr?.response?.data?.error?.message ??
    anyErr?.message ??
    'Unknown Gmail API error';

  // Daily sending quota exceeded is permanent for the current window (do not tight-retry)
  if (reasons.includes('dailyLimitExceeded')) {
    return new GmailError(
      'Gmail daily sending limit reached. Pause the campaign and resume after quota resets.',
      'DAILY_LIMIT_EXCEEDED',
      true
    );
  }

  // Transient rate limits & server errors -> retryable with exponential backoff
  if (
    httpStatus === 429 ||
    httpStatus === 500 ||
    httpStatus === 502 ||
    httpStatus === 503 ||
    httpStatus === 504 ||
    reasons.includes('rateLimitExceeded') ||
    reasons.includes('userRateLimitExceeded') ||
    reasons.includes('backendError') ||
    ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(String(anyErr?.code))
  ) {
    return new GmailError(message, `TRANSIENT_${httpStatus || anyErr?.code || 'ERROR'}`, false);
  }

  // Permanent failures (400 invalid recipient/header, 401/403 auth/revoked, 404)
  return new GmailError(message, `PERMANENT_${httpStatus || 'ERROR'}`, true);
}

export async function sendIndividualGmailMessage(
  input: GmailSendInput
): Promise<GmailSendResult> {
  // Check quota guard before hitting Gmail API
  const sent24h = getSentCountLast24Hours();
  if (sent24h >= env.DAILY_GMAIL_QUOTA_LIMIT) {
    throw new GmailError(
      `Configured 24-hour safety quota (${env.DAILY_GMAIL_QUOTA_LIMIT}) reached. Pause and resume once quota window clears.`,
      'SAFETY_QUOTA_REACHED',
      true
    );
  }

  const { gmail, senderEmail } = await getAuthenticatedGmailClient();

  const raw = buildRawMimeMessage({
    fromName: env.GMAIL_SENDER_NAME,
    fromEmail: senderEmail,
    toName: input.toName,
    toEmail: input.toEmail,
    subject: input.subject,
    htmlBody: input.htmlBody,
    textBody: input.textBody,
    unsubscribeUrl: input.unsubscribeUrl,
  });

  try {
    const response = await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw },
    });

    if (!response.data.id) {
      throw new GmailError('Gmail API did not return a message ID', 'NO_MESSAGE_ID', false);
    }

    return {
      messageId: response.data.id,
      threadId: response.data.threadId ?? null,
    };
  } catch (err) {
    throw classifyGmailApiError(err);
  }
}
