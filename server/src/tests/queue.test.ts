import test from 'node:test';
import assert from 'node:assert/strict';
import { SQLiteAdapter } from '../db/sqliteAdapter.js';
import { runMigrations, setDbForTesting } from '../db/migrate.js';
import { createRecipientListFromUpload } from '../services/spreadsheetService.js';
import {
  cancelPendingCampaign,
  createCampaign,
  getCampaignById,
  retryFailedDeliveries,
} from '../services/campaignService.js';
import { emailQueueEngine } from '../services/emailQueueService.js';
import { GmailError } from '../services/gmailService.js';
import { getCampaignReport } from '../services/reportService.js';

test('emailQueueEngine handles individual personalized sends, transient retries, and permanent failures without duplicates', async () => {
  const db = new SQLiteAdapter(':memory:');
  runMigrations(db);
  setDbForTesting(db);

  const rows = [
    { Name: 'Rahul', Email: 'rahul@example.com', College: 'ABC', Event: 'Workshop', RegistrationID: 'BSS101' },
    { Name: 'Priya', Email: 'priya@example.com', College: 'XYZ', Event: 'Seminar', RegistrationID: 'BSS102' },
    { Name: 'Bad', Email: 'permfail@example.com', College: 'DEF', Event: 'Seminar', RegistrationID: 'BSS103' },
  ];

  const list = createRecipientListFromUpload({
    name: 'Queue Test List',
    sourceFilename: 'test.csv',
    fileType: 'csv',
    headers: ['Name', 'Email', 'College', 'Event', 'RegistrationID'],
    rows,
    mapping: {
      name: 'Name',
      email: 'Email',
      college: 'College',
      event: 'Event',
      registrationId: 'RegistrationID',
    },
    createdBy: 'admin-1',
  });

  const campaign = createCampaign({
    name: 'Queue Unit Test',
    listId: list.id,
    subject: 'Hello {{Name}} ({{RegistrationID}})',
    bodyHtml: '<p>Dear {{Name}}, welcome to {{Event}} at {{College}}.</p>',
    sendIntervalMs: 500,
    createdBy: 'admin-1',
  });

  const sentTo: Array<{ toEmail: string; subject: string; htmlBody: string }> = [];
  let priyaAttempts = 0;

  emailQueueEngine.setSenderForTesting(async (input) => {
    if (input.toEmail === 'priya@example.com' && priyaAttempts === 0) {
      priyaAttempts += 1;
      throw new GmailError('Rate limited', 'TRANSIENT_429', false);
    }
    if (input.toEmail === 'permfail@example.com') {
      throw new GmailError('Invalid recipient', 'PERMANENT_400', true);
    }
    sentTo.push({ toEmail: input.toEmail, subject: input.subject, htmlBody: input.htmlBody });
    return { messageId: `msg-${sentTo.length}`, threadId: `thr-${sentTo.length}` };
  });

  // Start campaign directly in DB for unit test (bypassing live OAuth credential requirement)
  db.run(`UPDATE campaigns SET status = 'Sending', started_at = ? WHERE id = ?`, [
    new Date().toISOString(),
    campaign.id,
  ]);
  emailQueueEngine.startWorker(campaign.id);

  // Wait for completion (including 1 transient backoff of ~2s)
  const deadline = Date.now() + 12_000;
  let finalCampaign = getCampaignById(campaign.id)!;
  while (finalCampaign.status === 'Sending' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    finalCampaign = getCampaignById(campaign.id)!;
  }

  emailQueueEngine.resetSender();

  assert.equal(finalCampaign.status, 'Completed');
  assert.equal(finalCampaign.sent_count, 2);
  assert.equal(finalCampaign.failed_count, 1);
  assert.equal(finalCampaign.pending_count, 0);

  // Verify each email was personalized individually
  assert.equal(sentTo.length, 2);
  assert.equal(sentTo.some((m) => m.toEmail === 'rahul@example.com' && m.subject === 'Hello Rahul (BSS101)'), true);
  assert.equal(sentTo.some((m) => m.toEmail === 'priya@example.com' && m.htmlBody.includes('Seminar')), true);

  const report = getCampaignReport(campaign.id);
  const failedItem = report.items.find((i) => i.recipient_email === 'permfail@example.com');
  assert.equal(failedItem?.status, 'failed');
  assert.equal(failedItem?.is_permanent_failure, true);

  // Verify cancelling a draft campaign works cleanly
  const draft2 = createCampaign({
    name: 'Cancel Test',
    listId: list.id,
    subject: 'Test',
    bodyHtml: '<p>Hi</p>',
    createdBy: 'admin-1',
  });
  const cancelled = cancelPendingCampaign(draft2.id);
  assert.equal(cancelled.status, 'Cancelled');
  assert.equal(cancelled.cancelled_count, 3);

  db.close();
});
