import crypto from 'node:crypto';
import { getDb } from '../db/migrate.js';
import { extractPlaceholders, sanitizeEmailHtml } from './templateService.js';

export interface EmailTemplateRecord {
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

const DEFAULT_TEMPLATE_BODY = `<h2 style="margin: 0 0 14px 0; color: #0f294a; font-size: 22px; font-weight: 700;">Invitation: {{Event}}</h2>
<p style="margin: 0 0 14px 0; color: #334155;">Dear <strong>{{Name}}</strong>,</p>
<p style="margin: 0 0 14px 0; color: #334155;">We are pleased to confirm your participation from <strong>{{College}}</strong> for the upcoming <strong>{{Event}}</strong> hosted by the Brain &amp; Spine Society.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 18px 0; background-color: #f0fdfa; border-left: 4px solid #0d9488; border-radius: 4px;">
  <tr>
    <td style="padding: 14px 18px; font-size: 14px; color: #0f294a;">
      <strong>Registration ID:</strong> {{RegistrationID}}<br/>
      <strong>Registered Email:</strong> {{Email}}<br/>
      <strong>Institution:</strong> {{College}}
    </td>
  </tr>
</table>
<p style="margin: 0 0 20px 0; color: #334155;">Please retain your Registration ID for badge pickup and CME attendance verification at the venue.</p>
<p style="margin: 0 0 20px 0;">
  <a href="https://brainandspinesociety.org" style="display: inline-block; padding: 12px 24px; background-color: #0d9488; color: #ffffff; text-decoration: none; font-weight: 700; border-radius: 6px;">View Event Schedule</a>
</p>
<p style="margin: 0; color: #475569;">Warm regards,<br/><strong>Organizing Secretariat</strong><br/>Brain &amp; Spine Society</p>`;

export function seedDefaultTemplates(): void {
  const db = getDb();
  const countRow = db.get<{ count: number }>('SELECT COUNT(*) as count FROM email_templates');
  if (countRow && countRow.count > 0) return;

  const now = new Date().toISOString();
  const subject = 'Brain & Spine Society — {{Event}} Confirmation ({{RegistrationID}})';
  const body = sanitizeEmailHtml(DEFAULT_TEMPLATE_BODY);
  const placeholders = Array.from(
    new Set([...extractPlaceholders(subject), ...extractPlaceholders(body)])
  );

  db.run(
    `INSERT INTO email_templates
     (id, name, subject, body_html, design_json, placeholders_json, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'system', ?, ?)`,
    [
      crypto.randomUUID(),
      'Conference & Workshop Confirmation',
      subject,
      body,
      JSON.stringify({ backgroundColor: '#f1f5f9' }),
      JSON.stringify(placeholders),
      now,
      now,
    ]
  );
}

export function listTemplates(ownerId?: string): EmailTemplateRecord[] {
  const db = getDb();
  const sql = ownerId
    ? `SELECT * FROM email_templates WHERE created_by = ? OR created_by = 'system' ORDER BY updated_at DESC`
    : 'SELECT * FROM email_templates ORDER BY updated_at DESC';
  const rows = db.all<{
    id: string;
    name: string;
    subject: string;
    body_html: string;
    design_json: string;
    placeholders_json: string;
    created_by: string;
    created_at: string;
    updated_at: string;
  }>(sql, ownerId ? [ownerId] : []);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    subject: r.subject,
    body_html: r.body_html,
    design_json: JSON.parse(r.design_json || '{}') as Record<string, unknown>,
    placeholders: JSON.parse(r.placeholders_json || '[]') as string[],
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function getTemplateById(id: string, ownerId?: string): EmailTemplateRecord | null {
  const db = getDb();
  const sql = ownerId
    ? `SELECT * FROM email_templates WHERE id = ? AND (created_by = ? OR created_by = 'system')`
    : 'SELECT * FROM email_templates WHERE id = ?';
  const r = db.get<{
    id: string;
    name: string;
    subject: string;
    body_html: string;
    design_json: string;
    placeholders_json: string;
    created_by: string;
    created_at: string;
    updated_at: string;
  }>(sql, ownerId ? [id, ownerId] : [id]);
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    subject: r.subject,
    body_html: r.body_html,
    design_json: JSON.parse(r.design_json || '{}') as Record<string, unknown>,
    placeholders: JSON.parse(r.placeholders_json || '[]') as string[],
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function createTemplate(params: {
  name: string;
  subject: string;
  bodyHtml: string;
  designJson?: Record<string, unknown>;
  createdBy: string;
}): EmailTemplateRecord {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const sanitized = sanitizeEmailHtml(params.bodyHtml);
  const placeholders = Array.from(
    new Set([...extractPlaceholders(params.subject), ...extractPlaceholders(sanitized)])
  );

  db.run(
    `INSERT INTO email_templates
     (id, name, subject, body_html, design_json, placeholders_json, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.name.trim(),
      params.subject.trim(),
      sanitized,
      JSON.stringify(params.designJson ?? {}),
      JSON.stringify(placeholders),
      params.createdBy,
      now,
      now,
    ]
  );

  return getTemplateById(id)!;
}

export function updateTemplate(
  id: string,
  params: {
    name?: string;
    subject?: string;
    bodyHtml?: string;
    designJson?: Record<string, unknown>;
  },
  ownerId?: string
): EmailTemplateRecord {
  const db = getDb();
  const existing = getTemplateById(id, ownerId);
  if (!existing) throw new Error('Template not found');
  if (ownerId && existing.created_by === 'system') {
    throw new Error('Starter system templates cannot be overwritten directly; save as a new template.');
  }

  const nextName = (params.name ?? existing.name).trim();
  const nextSubject = (params.subject ?? existing.subject).trim();
  const nextBody = params.bodyHtml !== undefined ? sanitizeEmailHtml(params.bodyHtml) : existing.body_html;
  const nextDesign = params.designJson ?? existing.design_json;
  const placeholders = Array.from(
    new Set([...extractPlaceholders(nextSubject), ...extractPlaceholders(nextBody)])
  );

  db.run(
    `UPDATE email_templates
     SET name = ?, subject = ?, body_html = ?, design_json = ?, placeholders_json = ?, updated_at = ?
     WHERE id = ?`,
    [
      nextName,
      nextSubject,
      nextBody,
      JSON.stringify(nextDesign),
      JSON.stringify(placeholders),
      new Date().toISOString(),
      id,
    ]
  );

  return getTemplateById(id)!;
}

export function deleteTemplate(id: string, ownerId?: string): void {
  const db = getDb();
  if (ownerId) {
    const existing = getTemplateById(id, ownerId);
    if (!existing) throw new Error('Template not found');
    if (existing.created_by === 'system') {
      throw new Error('Starter system templates cannot be deleted.');
    }
    db.run('DELETE FROM email_templates WHERE id = ? AND created_by = ?', [id, ownerId]);
    return;
  }
  db.run('DELETE FROM email_templates WHERE id = ?', [id]);
}
