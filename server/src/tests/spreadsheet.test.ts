import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { SQLiteAdapter } from '../db/sqliteAdapter.js';
import { runMigrations, setDbForTesting } from '../db/migrate.js';
import {
  applyColumnMappingToList,
  createRecipientListFromUpload,
  getRecipientsForList,
  parseSpreadsheetBuffer,
} from '../services/spreadsheetService.js';

test('parses 110-row Excel workbook, detects email column, flags invalid & duplicates, preserves raw data', () => {
  const db = new SQLiteAdapter(':memory:');
  runMigrations(db);
  setDbForTesting(db);

  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i <= 108; i++) {
    rows.push({
      Name: `Dr. Delegate ${i}`,
      Email: `delegate${i}@medicalcollege.org`,
      College: `Institute ${i}`,
      Event: i % 2 === 0 ? 'Spine Workshop' : 'Neuro Seminar',
      RegistrationID: `BSS${100 + i}`,
      City: `City ${i}`,
    });
  }
  // Add 1 invalid email and 1 duplicate email
  rows.push({
    Name: 'Invalid User',
    Email: 'not-an-email',
    College: 'Test College',
    Event: 'Workshop',
    RegistrationID: 'BSS998',
    City: 'Test',
  });
  rows.push({
    Name: 'Duplicate User',
    Email: 'DELEGATE1@medicalcollege.org',
    College: 'Test College',
    Event: 'Workshop',
    RegistrationID: 'BSS999',
    City: 'Test',
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Delegates');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  const parsed = parseSpreadsheetBuffer(buf, 'delegates.xlsx');
  assert.equal(parsed.rows.length, 110);
  assert.equal(parsed.detectedMapping.email, 'Email');
  assert.equal(parsed.detectedMapping.name, 'Name');
  assert.equal(parsed.detectedMapping.registrationId, 'RegistrationID');

  const list = createRecipientListFromUpload({
    name: 'Test 110 List',
    sourceFilename: 'delegates.xlsx',
    fileType: 'xlsx',
    headers: parsed.headers,
    rows: parsed.rows,
    mapping: parsed.detectedMapping,
    createdBy: 'admin-1',
  });

  assert.equal(list.total_rows, 110);
  assert.equal(list.valid_count, 108);
  assert.equal(list.invalid_count, 1);
  assert.equal(list.duplicate_count, 1);

  const stored = getRecipientsForList(list.id);
  assert.equal(stored[0].raw_data.City, 'City 1');

  // Remapping test
  const remapped = applyColumnMappingToList(list.id, {
    ...parsed.detectedMapping,
    college: 'City',
  });
  const afterRemap = getRecipientsForList(remapped.id);
  assert.equal(afterRemap[0].college, 'City 1');

  db.close();
});
