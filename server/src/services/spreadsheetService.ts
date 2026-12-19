import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { getDb } from '../db/migrate.js';
import { validateEmailAddress, type ColumnMapping } from '../utils/validation.js';

export interface ParsedSpreadsheetResult {
  headers: string[];
  rows: Record<string, string>[];
  detectedMapping: ColumnMapping;
}

export interface RecipientListRecord {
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
  consent_confirmed: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface RecipientRecord {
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
  unsubscribed: boolean;
  validation_error: string | null;
  created_at: string;
  updated_at: string;
}

const HEADER_CANDIDATES: Record<keyof ColumnMapping, string[]> = {
  email: ['email', 'e-mail', 'emailaddress', 'email_address', 'mail', 'recipientemail'],
  name: ['name', 'fullname', 'full_name', 'participantname', 'delegate', 'doctorname', 'recipient'],
  college: ['college', 'institution', 'hospital', 'university', 'organization', 'institute', 'affiliation'],
  event: ['event', 'workshop', 'seminar', 'conference', 'session', 'program'],
  registrationId: ['registrationid', 'registration_id', 'regid', 'reg_id', 'id', 'badgeid'],
};

export function detectColumnMapping(headers: string[]): ColumnMapping {
  const findMatch = (candidates: string[]): string => {
    for (const h of headers) {
      const normalized = h.trim().toLowerCase().replace(/[\s_-]+/g, '');
      if (candidates.includes(normalized)) return h;
    }
    for (const h of headers) {
      const normalized = h.trim().toLowerCase();
      if (candidates.some((c) => normalized.includes(c))) return h;
    }
    return '';
  };

  return {
    email: findMatch(HEADER_CANDIDATES.email),
    name: findMatch(HEADER_CANDIDATES.name),
    college: findMatch(HEADER_CANDIDATES.college),
    event: findMatch(HEADER_CANDIDATES.event),
    registrationId: findMatch(HEADER_CANDIDATES.registrationId),
  };
}

export function parseSpreadsheetBuffer(
  buffer: Buffer,
  filename: string
): ParsedSpreadsheetResult {
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error(`Spreadsheet "${filename}" contains no sheets`);
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    throw new Error('Spreadsheet is empty');
  }

  const rawHeaders = (matrix[0] ?? []).map((cell, idx) => {
    const trimmed = String(cell ?? '').trim();
    return trimmed || `Column_${idx + 1}`;
  });

  // Ensure unique header names
  const seenHeaders = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seenHeaders.get(h) ?? 0;
    seenHeaders.set(h, count + 1);
    return count === 0 ? h : `${h}_${count + 1}`;
  });

  const rows: Record<string, string>[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const rowArr = matrix[i] ?? [];
    const record: Record<string, string> = {};
    let hasAnyValue = false;

    for (let col = 0; col < headers.length; col++) {
      const val = String(rowArr[col] ?? '').trim();
      if (val) hasAnyValue = true;
      record[headers[col]] = val;
    }

    if (hasAnyValue) {
      rows.push(record);
    }
  }

  if (rows.length === 0) {
    throw new Error('Spreadsheet contains headers but no data rows');
  }

  const detectedMapping = detectColumnMapping(headers);
  return { headers, rows, detectedMapping };
}

function recomputeListStats(listId: string): void {
  const db = getDb();
  const rows = db.all<{
    id: string;
    email: string;
    normalized_email: string;
    is_valid: number;
  }>(
    'SELECT id, email, normalized_email, is_valid FROM recipients WHERE list_id = ? ORDER BY row_index ASC',
    [listId]
  );

  const seenEmails = new Set<string>();
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;

  db.transaction(() => {
    for (const row of rows) {
      const check = validateEmailAddress(row.email);
      let isDuplicate = 0;
      let isValid = check.isValid ? 1 : 0;
      let validationError = check.error;

      if (check.isValid) {
        if (seenEmails.has(check.normalized)) {
          isDuplicate = 1;
          duplicateCount += 1;
          validationError = 'Duplicate email address in this list';
        } else {
          seenEmails.add(check.normalized);
          validCount += 1;
        }
      } else {
        invalidCount += 1;
      }

      db.run(
        `UPDATE recipients
         SET normalized_email = ?, is_valid = ?, is_duplicate = ?, validation_error = ?
         WHERE id = ?`,
        [check.normalized, isValid, isDuplicate, validationError, row.id]
      );
    }

    db.run(
      `UPDATE recipient_lists
       SET total_rows = ?, valid_count = ?, invalid_count = ?, duplicate_count = ?, updated_at = ?
       WHERE id = ?`,
      [rows.length, validCount, invalidCount, duplicateCount, new Date().toISOString(), listId]
    );
  });
}

export function createRecipientListFromUpload(params: {
  name: string;
  sourceFilename: string;
  fileType: string;
  headers: string[];
  rows: Record<string, string>[];
  mapping: ColumnMapping;
  consentConfirmed?: boolean;
  createdBy: string;
}): RecipientListRecord {
  const db = getDb();
  const listId = crypto.randomUUID();
  const now = new Date().toISOString();
  const consentVal = params.consentConfirmed === false ? 0 : 1;

  db.transaction(() => {
    db.run(
      `INSERT INTO recipient_lists
       (id, name, source_filename, file_type, headers_json, column_mapping_json, total_rows, valid_count, invalid_count, duplicate_count, consent_confirmed, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?)`,
      [
        listId,
        params.name,
        params.sourceFilename,
        params.fileType,
        JSON.stringify(params.headers),
        JSON.stringify(params.mapping),
        consentVal,
        params.createdBy,
        now,
        now,
      ]
    );

    const seen = new Set<string>();
    let validCount = 0;
    let invalidCount = 0;
    let duplicateCount = 0;

    params.rows.forEach((rawRow, idx) => {
      const emailRaw = params.mapping.email ? (rawRow[params.mapping.email] ?? '') : '';
      const nameRaw = params.mapping.name ? (rawRow[params.mapping.name] ?? '') : '';
      const collegeRaw = params.mapping.college ? (rawRow[params.mapping.college] ?? '') : '';
      const eventRaw = params.mapping.event ? (rawRow[params.mapping.event] ?? '') : '';
      const regRaw = params.mapping.registrationId
        ? (rawRow[params.mapping.registrationId] ?? '')
        : '';

      const check = validateEmailAddress(emailRaw);
      let isDuplicate = 0;
      let validationError = check.error;

      if (check.isValid) {
        if (seen.has(check.normalized)) {
          isDuplicate = 1;
          duplicateCount += 1;
          validationError = 'Duplicate email address in this list';
        } else {
          seen.add(check.normalized);
          validCount += 1;
        }
      } else {
        invalidCount += 1;
      }

      db.run(
        `INSERT INTO recipients
         (id, list_id, row_index, name, email, normalized_email, college, event, registration_id, raw_data_json, is_valid, is_duplicate, validation_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          listId,
          idx + 1,
          nameRaw.trim(),
          emailRaw.trim(),
          check.normalized,
          collegeRaw.trim(),
          eventRaw.trim(),
          regRaw.trim(),
          JSON.stringify(rawRow),
          check.isValid ? 1 : 0,
          isDuplicate,
          validationError,
          now,
          now,
        ]
      );
    });

    db.run(
      `UPDATE recipient_lists
       SET total_rows = ?, valid_count = ?, invalid_count = ?, duplicate_count = ?, updated_at = ?
       WHERE id = ?`,
      [params.rows.length, validCount, invalidCount, duplicateCount, now, listId]
    );
  });

  const created = getRecipientListById(listId);
  if (!created) throw new Error('Failed to create recipient list');
  return created;
}

export function applyColumnMappingToList(
  listId: string,
  mapping: ColumnMapping,
  ownerId?: string
): RecipientListRecord {
  const db = getDb();
  const list = getRecipientListById(listId, ownerId);
  if (!list) throw new Error('Recipient list not found');

  const rows = db.all<{ id: string; raw_data_json: string }>(
    'SELECT id, raw_data_json FROM recipients WHERE list_id = ? ORDER BY row_index ASC',
    [listId]
  );

  const now = new Date().toISOString();

  db.transaction(() => {
    db.run(
      'UPDATE recipient_lists SET column_mapping_json = ?, updated_at = ? WHERE id = ?',
      [JSON.stringify(mapping), now, listId]
    );

    for (const row of rows) {
      const rawData = JSON.parse(row.raw_data_json) as Record<string, string>;
      const emailRaw = mapping.email ? (rawData[mapping.email] ?? '') : '';
      const nameRaw = mapping.name ? (rawData[mapping.name] ?? '') : '';
      const collegeRaw = mapping.college ? (rawData[mapping.college] ?? '') : '';
      const eventRaw = mapping.event ? (rawData[mapping.event] ?? '') : '';
      const regRaw = mapping.registrationId ? (rawData[mapping.registrationId] ?? '') : '';

      db.run(
        `UPDATE recipients
         SET name = ?, email = ?, college = ?, event = ?, registration_id = ?, updated_at = ?
         WHERE id = ?`,
        [
          nameRaw.trim(),
          emailRaw.trim(),
          collegeRaw.trim(),
          eventRaw.trim(),
          regRaw.trim(),
          now,
          row.id,
        ]
      );
    }
  });

  recomputeListStats(listId);
  return getRecipientListById(listId)!;
}

export function getAllRecipientLists(ownerId?: string): RecipientListRecord[] {
  const db = getDb();
  const sql = ownerId
    ? 'SELECT * FROM recipient_lists WHERE created_by = ? ORDER BY created_at DESC'
    : 'SELECT * FROM recipient_lists ORDER BY created_at DESC';
  const rows = db.all<{
    id: string;
    name: string;
    source_filename: string;
    file_type: string;
    headers_json: string;
    column_mapping_json: string;
    total_rows: number;
    valid_count: number;
    invalid_count: number;
    duplicate_count: number;
    consent_confirmed: number;
    created_by: string;
    created_at: string;
    updated_at: string;
  }>(sql, ownerId ? [ownerId] : []);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    source_filename: r.source_filename,
    file_type: r.file_type,
    headers: JSON.parse(r.headers_json) as string[],
    column_mapping: JSON.parse(r.column_mapping_json) as ColumnMapping,
    total_rows: r.total_rows,
    valid_count: r.valid_count,
    invalid_count: r.invalid_count,
    duplicate_count: r.duplicate_count,
    consent_confirmed: Boolean(r.consent_confirmed ?? 1),
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function getRecipientListById(
  listId: string,
  ownerId?: string
): RecipientListRecord | null {
  const db = getDb();
  const sql = ownerId
    ? 'SELECT * FROM recipient_lists WHERE id = ? AND created_by = ?'
    : 'SELECT * FROM recipient_lists WHERE id = ?';
  const r = db.get<{
    id: string;
    name: string;
    source_filename: string;
    file_type: string;
    headers_json: string;
    column_mapping_json: string;
    total_rows: number;
    valid_count: number;
    invalid_count: number;
    duplicate_count: number;
    consent_confirmed: number;
    created_by: string;
    created_at: string;
    updated_at: string;
  }>(sql, ownerId ? [listId, ownerId] : [listId]);

  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    source_filename: r.source_filename,
    file_type: r.file_type,
    headers: JSON.parse(r.headers_json) as string[],
    column_mapping: JSON.parse(r.column_mapping_json) as ColumnMapping,
    total_rows: r.total_rows,
    valid_count: r.valid_count,
    invalid_count: r.invalid_count,
    duplicate_count: r.duplicate_count,
    consent_confirmed: Boolean(r.consent_confirmed ?? 1),
    created_by: r.created_by,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function getRecipientsForList(listId: string, ownerId?: string): RecipientRecord[] {
  if (ownerId) {
    const list = getRecipientListById(listId, ownerId);
    if (!list) throw new Error('Recipient list not found');
  }
  const db = getDb();
  const rows = db.all<{
    id: string;
    list_id: string;
    row_index: number;
    name: string;
    email: string;
    normalized_email: string;
    college: string;
    event: string;
    registration_id: string;
    raw_data_json: string;
    is_valid: number;
    is_duplicate: number;
    unsubscribed: number;
    validation_error: string | null;
    created_at: string;
    updated_at: string;
  }>('SELECT * FROM recipients WHERE list_id = ? ORDER BY row_index ASC', [listId]);

  return rows.map((r) => ({
    id: r.id,
    list_id: r.list_id,
    row_index: r.row_index,
    name: r.name,
    email: r.email,
    normalized_email: r.normalized_email,
    college: r.college,
    event: r.event,
    registration_id: r.registration_id,
    raw_data: JSON.parse(r.raw_data_json) as Record<string, string>,
    is_valid: Boolean(r.is_valid),
    is_duplicate: Boolean(r.is_duplicate),
    unsubscribed: Boolean(r.unsubscribed),
    validation_error: r.validation_error,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function addRecipientToList(
  listId: string,
  input: {
    name?: string;
    email: string;
    college?: string;
    event?: string;
    registrationId?: string;
  },
  ownerId?: string
): RecipientListRecord {
  const db = getDb();
  const list = getRecipientListById(listId, ownerId);
  if (!list) {
    throw new Error('Recipient list not found');
  }

  const maxRow = db.get<{ max_idx: number | null }>(
    'SELECT MAX(row_index) as max_idx FROM recipients WHERE list_id = ?',
    [listId]
  );
  const nextIdx = (maxRow?.max_idx ?? 0) + 1;
  const now = new Date().toISOString();

  const name = (input.name ?? '').trim();
  const email = input.email.trim();
  const college = (input.college ?? '').trim();
  const event = (input.event ?? '').trim();
  const registrationId = (input.registrationId ?? '').trim();

  const rawData: Record<string, string> = {};
  if (list.column_mapping.name) rawData[list.column_mapping.name] = name;
  else rawData.Name = name;
  if (list.column_mapping.email) rawData[list.column_mapping.email] = email;
  else rawData.Email = email;
  if (list.column_mapping.college) rawData[list.column_mapping.college] = college;
  else if (college) rawData.College = college;
  if (list.column_mapping.event) rawData[list.column_mapping.event] = event;
  else if (event) rawData.Event = event;
  if (list.column_mapping.registrationId) rawData[list.column_mapping.registrationId] = registrationId;
  else if (registrationId) rawData.RegistrationID = registrationId;

  const check = validateEmailAddress(email);

  db.run(
    `INSERT INTO recipients
     (id, list_id, row_index, name, email, normalized_email, college, event, registration_id, raw_data_json, is_valid, is_duplicate, validation_error, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      listId,
      nextIdx,
      name,
      email,
      check.normalized,
      college,
      event,
      registrationId,
      JSON.stringify(rawData),
      check.isValid ? 1 : 0,
      check.error,
      now,
      now,
    ]
  );

  recomputeListStats(listId);
  return getRecipientListById(listId)!;
}

export function updateRecipientRow(
  listId: string,
  recipientId: string,
  updates: {
    name?: string;
    email?: string;
    college?: string;
    event?: string;
    registrationId?: string;
  },
  ownerId?: string
): RecipientListRecord {
  if (ownerId && !getRecipientListById(listId, ownerId)) {
    throw new Error('Recipient list not found');
  }
  const db = getDb();
  const existing = db.get<{
    id: string;
    name: string;
    email: string;
    college: string;
    event: string;
    registration_id: string;
  }>('SELECT * FROM recipients WHERE id = ? AND list_id = ?', [recipientId, listId]);

  if (!existing) {
    throw new Error('Recipient not found');
  }

  db.run(
    `UPDATE recipients
     SET name = ?, email = ?, college = ?, event = ?, registration_id = ?, updated_at = ?
     WHERE id = ? AND list_id = ?`,
    [
      (updates.name ?? existing.name).trim(),
      (updates.email ?? existing.email).trim(),
      (updates.college ?? existing.college).trim(),
      (updates.event ?? existing.event).trim(),
      (updates.registrationId ?? existing.registration_id).trim(),
      new Date().toISOString(),
      recipientId,
      listId,
    ]
  );

  recomputeListStats(listId);
  return getRecipientListById(listId)!;
}

export function deleteRecipientsFromList(
  listId: string,
  recipientIds: string[],
  ownerId?: string
): RecipientListRecord {
  if (ownerId && !getRecipientListById(listId, ownerId)) {
    throw new Error('Recipient list not found');
  }
  const db = getDb();
  if (recipientIds.length === 0) {
    return getRecipientListById(listId, ownerId)!;
  }

  db.transaction(() => {
    const placeholders = recipientIds.map(() => '?').join(', ');
    db.run(
      `DELETE FROM recipients WHERE list_id = ? AND id IN (${placeholders})`,
      [listId, ...recipientIds]
    );
  });

  recomputeListStats(listId);
  return getRecipientListById(listId, ownerId)!;
}

export function deleteInvalidOrDuplicateRecipients(
  listId: string,
  mode: 'invalid' | 'duplicate' | 'both',
  ownerId?: string
): RecipientListRecord {
  if (ownerId && !getRecipientListById(listId, ownerId)) {
    throw new Error('Recipient list not found');
  }
  const db = getDb();
  if (mode === 'invalid') {
    db.run('DELETE FROM recipients WHERE list_id = ? AND is_valid = 0', [listId]);
  } else if (mode === 'duplicate') {
    db.run('DELETE FROM recipients WHERE list_id = ? AND is_duplicate = 1', [listId]);
  } else {
    db.run('DELETE FROM recipients WHERE list_id = ? AND (is_valid = 0 OR is_duplicate = 1)', [
      listId,
    ]);
  }
  recomputeListStats(listId);
  return getRecipientListById(listId, ownerId)!;
}

export function deleteRecipientList(listId: string, ownerId?: string): void {
  const list = getRecipientListById(listId, ownerId);
  if (!list) {
    throw new Error('Recipient list not found');
  }
  const db = getDb();
  const inUse = db.get<{ count: number }>(
    'SELECT COUNT(*) as count FROM campaigns WHERE list_id = ?',
    [listId]
  );
  if (inUse && inUse.count > 0) {
    throw new Error('Cannot delete recipient list because it is referenced by one or more campaigns.');
  }
  db.run('DELETE FROM recipient_lists WHERE id = ?', [listId]);
}
