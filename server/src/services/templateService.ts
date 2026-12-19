import sanitizeHtml from 'sanitize-html';
import { env } from '../config/env.js';

const PLACEHOLDER_REGEX = /{{\s*([a-zA-Z0-9_ .-]+?)\s*}}/g;

const ALLOWED_TAGS = [
  'a',
  'b',
  'blockquote',
  'br',
  'center',
  'code',
  'div',
  'em',
  'font',
  'h1',
  'h2',
  'h3',
  'h4',
  'hr',
  'i',
  'img',
  'li',
  'ol',
  'p',
  'pre',
  'span',
  'strong',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
];

export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      '*': ['style', 'align', 'valign', 'bgcolor', 'width', 'height', 'class', 'dir'],
      a: ['href', 'target', 'rel', 'style', 'title'],
      img: ['src', 'alt', 'width', 'height', 'style', 'border'],
      table: ['border', 'cellpadding', 'cellspacing', 'width', 'align', 'bgcolor', 'style', 'role'],
      td: ['colspan', 'rowspan', 'align', 'valign', 'width', 'height', 'bgcolor', 'style'],
      th: ['colspan', 'rowspan', 'align', 'valign', 'width', 'height', 'bgcolor', 'style'],
      font: ['color', 'face', 'size'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'data'],
    allowedSchemesByTag: {
      img: ['http', 'https', 'data'],
      a: ['http', 'https', 'mailto'],
    },
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      }),
    },
  });
}

export function extractPlaceholders(text: string): string[] {
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  const regex = new RegExp(PLACEHOLDER_REGEX.source, 'g');
  while ((match = regex.exec(text)) !== null) {
    const key = match[1].trim();
    if (key) found.add(key);
  }
  return Array.from(found);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface RecipientPlaceholderContext {
  name?: string;
  email?: string;
  college?: string;
  event?: string;
  registrationId?: string;
  rawData?: Record<string, string>;
}

export function resolvePlaceholderValue(
  key: string,
  recipient: RecipientPlaceholderContext
): string {
  const normalized = key.trim().toLowerCase().replace(/[\s_-]+/g, '');

  const standardLookup: Record<string, string | undefined> = {
    name: recipient.name,
    fullname: recipient.name,
    email: recipient.email,
    emailaddress: recipient.email,
    college: recipient.college,
    institution: recipient.college,
    organization: recipient.college,
    event: recipient.event,
    registrationid: recipient.registrationId,
    regid: recipient.registrationId,
  };

  if (standardLookup[normalized] !== undefined && standardLookup[normalized] !== '') {
    return String(standardLookup[normalized]);
  }

  if (recipient.rawData) {
    if (recipient.rawData[key] !== undefined) {
      return String(recipient.rawData[key]);
    }
    for (const [rawKey, rawVal] of Object.entries(recipient.rawData)) {
      if (rawKey.trim().toLowerCase().replace(/[\s_-]+/g, '') === normalized) {
        return String(rawVal ?? '');
      }
    }
  }

  return '';
}

export function renderTextWithPlaceholders(
  template: string,
  recipient: RecipientPlaceholderContext
): string {
  return template.replace(PLACEHOLDER_REGEX, (_full, key: string) => {
    return resolvePlaceholderValue(key, recipient);
  });
}

export function renderHtmlWithPlaceholders(
  bodyHtml: string,
  recipient: RecipientPlaceholderContext
): string {
  const sanitized = sanitizeEmailHtml(bodyHtml);
  return sanitized.replace(PLACEHOLDER_REGEX, (_full, key: string) => {
    const val = resolvePlaceholderValue(key, recipient);
    return escapeHtml(val);
  });
}

export function buildEmailSafeHtmlDocument(params: {
  subject: string;
  bodyHtml: string;
  backgroundColor?: string;
  includeFooter?: boolean;
  unsubscribeUrl?: string;
}): string {
  const bg = params.backgroundColor || '#f1f5f9';
  const includeFooter = params.includeFooter !== false;
  const unsubLink = params.unsubscribeUrl
    ? `<p style="margin: 8px 0 0 0; font-size: 11px;"><a href="${escapeHtml(params.unsubscribeUrl)}" style="color: #0d9488; text-decoration: underline;">Unsubscribe from future emails</a></p>`
    : '';

  const footerHtml = includeFooter
    ? `
      <tr>
        <td style="padding: 20px 28px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; font-family: Arial, Helvetica, sans-serif; font-size: 12px; line-height: 1.6; color: #475569;">
          <p style="margin: 0 0 6px 0; font-weight: 700; color: #0f294a;">${escapeHtml(env.GMAIL_SENDER_NAME)}</p>
          <p style="margin: 0 0 4px 0;">${escapeHtml(env.SOCIETY_CONTACT_ADDRESS)}</p>
          <p style="margin: 0 0 8px 0;">Official Contact: <a href="mailto:${escapeHtml(env.SOCIETY_CONTACT_EMAIL)}" style="color: #0d9488; text-decoration: none;">${escapeHtml(env.SOCIETY_CONTACT_EMAIL)}</a></p>
          <p style="margin: 0; font-size: 11px; color: #64748b;">Sent via ${escapeHtml(env.APP_NAME)} (${escapeHtml(env.APP_TAGLINE)}). To update your communication preferences, use the unsubscribe link below or reply to ${escapeHtml(env.SOCIETY_CONTACT_EMAIL)}.</p>
          ${unsubLink}
        </td>
      </tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${escapeHtml(params.subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: ${escapeHtml(bg)}; font-family: Arial, Helvetica, sans-serif; color: #1e293b; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: ${escapeHtml(bg)}; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 600px; background-color: #ffffff; border-radius: 10px; overflow: hidden; border: 1px solid #e2e8f0;">
          <tr>
            <td style="padding: 20px 28px; background-color: #0f294a; border-bottom: 4px solid #0d9488;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-family: Arial, Helvetica, sans-serif; font-size: 18px; font-weight: 700; color: #ffffff; letter-spacing: 0.3px;">
                    ${escapeHtml(env.GMAIL_SENDER_NAME)}
                  </td>
                  <td align="right" style="font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #99f6e4; text-transform: uppercase; letter-spacing: 1px;">
                    ${escapeHtml(env.APP_NAME)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px; font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.65; color: #1e293b;">
              ${params.bodyHtml}
            </td>
          </tr>
          ${footerHtml}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function analyzeTemplatePlaceholders(params: {
  subject: string;
  bodyHtml: string;
  headers: string[];
  columnMapping: {
    name?: string;
    email?: string;
    college?: string;
    event?: string;
    registrationId?: string;
  };
  recipients: RecipientPlaceholderContext[];
}): {
  usedPlaceholders: string[];
  unmappedPlaceholders: string[];
  emptyValueWarnings: Array<{ placeholder: string; missingCount: number }>;
} {
  const used = Array.from(
    new Set([
      ...extractPlaceholders(params.subject),
      ...extractPlaceholders(params.bodyHtml),
    ])
  );

  const normalizedHeaders = new Set(
    params.headers.map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ''))
  );

  const mappedKeys = new Set<string>();
  if (params.columnMapping.name) mappedKeys.add('name');
  if (params.columnMapping.email) mappedKeys.add('email');
  if (params.columnMapping.college) mappedKeys.add('college');
  if (params.columnMapping.event) mappedKeys.add('event');
  if (params.columnMapping.registrationId) mappedKeys.add('registrationid');

  const unmappedPlaceholders: string[] = [];
  const emptyValueWarnings: Array<{ placeholder: string; missingCount: number }> = [];

  for (const placeholder of used) {
    const norm = placeholder.trim().toLowerCase().replace(/[\s_-]+/g, '');
    const hasColumn = mappedKeys.has(norm) || normalizedHeaders.has(norm);
    if (!hasColumn) {
      unmappedPlaceholders.push(placeholder);
    }

    let missingCount = 0;
    for (const r of params.recipients) {
      const val = resolvePlaceholderValue(placeholder, r);
      if (!val.trim()) {
        missingCount += 1;
      }
    }
    if (missingCount > 0) {
      emptyValueWarnings.push({ placeholder, missingCount });
    }
  }

  return {
    usedPlaceholders: used,
    unmappedPlaceholders,
    emptyValueWarnings,
  };
}
