import path from 'node:path';
import mammoth from 'mammoth';
import { sanitizeEmailHtml } from './templateService.js';

export interface ImportedDraftResult {
  filename: string;
  fileType: string;
  subject: string | null;
  bodyHtml: string;
  warnings: string[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractLeadingSubjectFromHtml(html: string): {
  subject: string | null;
  bodyHtml: string;
} {
  const match = html.match(/^\s*<(?:p|div|h[1-4])[^>]*>\s*(?:<[^>]+>\s*)*Subject\s*:\s*([^<]+?)\s*(?:<\/[^>]+>\s*)*<\/(?:p|div|h[1-4])>/i);
  if (match) {
    return {
      subject: match[1].trim(),
      bodyHtml: html.slice(match[0].length).trim(),
    };
  }
  return { subject: null, bodyHtml: html };
}

function extractLeadingSubjectFromLines(text: string): {
  subject: string | null;
  content: string;
} {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && /^subject\s*:/i.test(lines[0].trim())) {
    const subject = lines[0].trim().replace(/^subject\s*:\s*/i, '').trim();
    const rest = lines.slice(1).join('\n').replace(/^\n+/, '');
    return { subject: subject || null, content: rest };
  }
  return { subject: null, content: normalized };
}

function plainTextToEmailHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return '<p></p>';

  return paragraphs
    .map((block) => {
      const escaped = escapeHtml(block).replace(/\n/g, '<br/>');
      return `<p style="margin: 0 0 14px 0;">${escaped}</p>`;
    })
    .join('\n');
}

function markdownToEmailHtml(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inList = false;

  const formatInline = (raw: string): string => {
    let s = escapeHtml(raw);
    // Links [text](https://...)
    s = s.replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" style="color: #0d9488; text-decoration: underline;">$1</a>'
    );
    // Bold **text**
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // Italic *text*
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return s;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) {
        out.push('<ul style="margin: 0 0 14px 0; padding-left: 20px;">');
        inList = true;
      }
      out.push(`<li>${formatInline(trimmed.replace(/^[-*]\s+/, ''))}</li>`);
      continue;
    }

    if (inList) {
      out.push('</ul>');
      inList = false;
    }

    if (/^###\s+/.test(trimmed)) {
      out.push(
        `<h3 style="margin: 0 0 10px 0; color: #0f294a;">${formatInline(trimmed.replace(/^###\s+/, ''))}</h3>`
      );
    } else if (/^##\s+/.test(trimmed)) {
      out.push(
        `<h2 style="margin: 0 0 12px 0; color: #0f294a;">${formatInline(trimmed.replace(/^##\s+/, ''))}</h2>`
      );
    } else if (/^#\s+/.test(trimmed)) {
      out.push(
        `<h1 style="margin: 0 0 14px 0; color: #0f294a;">${formatInline(trimmed.replace(/^#\s+/, ''))}</h1>`
      );
    } else {
      out.push(`<p style="margin: 0 0 14px 0;">${formatInline(trimmed)}</p>`);
    }
  }

  if (inList) out.push('</ul>');
  return out.join('\n') || '<p></p>';
}

export async function parseDraftDocumentBuffer(
  buffer: Buffer,
  filename: string
): Promise<ImportedDraftResult> {
  const ext = path.extname(filename).toLowerCase();
  const warnings: string[] = [];

  if (ext === '.docx') {
    const result = await mammoth.convertToHtml({ buffer });
    for (const msg of result.messages) {
      if (msg.type === 'warning') warnings.push(msg.message);
    }
    const sanitized = sanitizeEmailHtml(result.value);
    const extracted = extractLeadingSubjectFromHtml(sanitized);
    if (!extracted.bodyHtml.trim()) {
      throw new Error('The uploaded Word document appears to be empty.');
    }
    return {
      filename,
      fileType: 'docx',
      subject: extracted.subject,
      bodyHtml: extracted.bodyHtml,
      warnings,
    };
  }

  if (ext === '.html' || ext === '.htm') {
    const rawHtml = buffer.toString('utf8');
    const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const inner = bodyMatch ? bodyMatch[1] : rawHtml;
    const sanitized = sanitizeEmailHtml(inner);
    const extracted = extractLeadingSubjectFromHtml(sanitized);
    const subject = extracted.subject ?? (titleMatch ? titleMatch[1].trim() : null);

    if (!extracted.bodyHtml.trim()) {
      throw new Error('The uploaded HTML document contains no email body content.');
    }

    return {
      filename,
      fileType: ext.replace('.', ''),
      subject: subject || null,
      bodyHtml: extracted.bodyHtml,
      warnings,
    };
  }

  if (ext === '.md') {
    const raw = buffer.toString('utf8');
    const { subject, content } = extractLeadingSubjectFromLines(raw);
    const html = sanitizeEmailHtml(markdownToEmailHtml(content));
    return {
      filename,
      fileType: 'md',
      subject,
      bodyHtml: html,
      warnings,
    };
  }

  if (ext === '.txt') {
    const raw = buffer.toString('utf8');
    const { subject, content } = extractLeadingSubjectFromLines(raw);
    const html = sanitizeEmailHtml(plainTextToEmailHtml(content));
    return {
      filename,
      fileType: 'txt',
      subject,
      bodyHtml: html,
      warnings,
    };
  }

  throw new Error('Unsupported draft document format. Upload .docx, .html, .htm, .md, or .txt.');
}
