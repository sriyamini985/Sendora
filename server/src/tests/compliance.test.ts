import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SQLiteAdapter } from '../db/sqliteAdapter.js';
import { runMigrations, setDbForTesting } from '../db/migrate.js';
import { seedDefaultAdmin } from '../services/authService.js';
import { seedDefaultTemplates } from '../services/templateStoreService.js';
import { createRecipientListFromUpload } from '../services/spreadsheetService.js';
import {
  buildUnsubscribeUrl,
  isEmailSuppressed,
  listSuppressedEmails,
  processOneClickUnsubscribe,
} from '../services/complianceService.js';
import { createCampaign } from '../services/campaignService.js';
import { createApp } from '../app.js';

function startServer() {
  const app = createApp();
  const server = http.createServer(app);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('compliance unsubscribe suppresses contact and excludes them from future campaigns', async () => {
  const db = new SQLiteAdapter(':memory:');
  runMigrations(db);
  setDbForTesting(db);

  const list = createRecipientListFromUpload({
    name: 'Compliance Test',
    sourceFilename: 'test.csv',
    fileType: 'csv',
    headers: ['Name', 'Email'],
    rows: [
      { Name: 'Alice', Email: 'alice@example.com' },
      { Name: 'Bob', Email: 'bob@example.com' },
    ],
    mapping: { name: 'Name', email: 'Email', college: '', event: '', registrationId: '' },
    consentConfirmed: true,
    createdBy: 'user-a',
  });

  const unsubUrl = buildUnsubscribeUrl({
    userId: 'user-a',
    email: 'bob@example.com',
  });
  const token = new URL(unsubUrl).searchParams.get('token')!;
  const result = processOneClickUnsubscribe(token);
  assert.equal(result.email, 'bob@example.com');
  assert.equal(isEmailSuppressed('user-a', 'bob@example.com'), true);
  assert.equal(isEmailSuppressed('user-b', 'bob@example.com'), false);

  const suppressedList = listSuppressedEmails({ userId: 'user-a' });
  assert.equal(suppressedList.total, 1);

  const campaign = createCampaign({
    name: 'Filtered Campaign',
    listId: list.id,
    subject: 'Hello {{Name}}',
    bodyHtml: '<p>Hi {{Name}}</p>',
    createdBy: 'user-a',
  });

  // Bob must be excluded automatically
  assert.equal(campaign.total_recipients, 1);
  db.close();
});

test('multi-user registration, password reset, and tenant isolation prevent cross-user IDOR', async () => {
  const db = new SQLiteAdapter(':memory:');
  runMigrations(db);
  setDbForTesting(db);
  seedDefaultAdmin();
  seedDefaultTemplates();

  const { server, baseUrl } = await startServer();
  try {
    const health = await fetch(`${baseUrl}/api/health`);
    const csrfCookie = health.headers
      .getSetCookie()
      .find((c) => c.startsWith('bss_csrf='))!
      .split(';')[0]
      .split('=')[1];

    // Register User A
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'User A',
        email: 'usera@sendora.test',
        password: 'StrongPassword1!',
      }),
    });
    assert.equal(regA.status, 201);
    const cookieA = regA.headers
      .getSetCookie()
      .find((c) => c.startsWith('bss_session='))!
      .split(';')[0];

    // Register User B
    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'User B',
        email: 'userb@sendora.test',
        password: 'StrongPassword2!',
      }),
    });
    assert.equal(regB.status, 201);
    const cookieB = regB.headers
      .getSetCookie()
      .find((c) => c.startsWith('bss_session='))!
      .split(';')[0];

    // User A creates a template
    const tplRes = await fetch(`${baseUrl}/api/templates`, {
      method: 'POST',
      headers: {
        Cookie: `${cookieA}; bss_csrf=${csrfCookie}`,
        'X-CSRF-Token': csrfCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Private Template A',
        subject: 'Secret A',
        bodyHtml: '<p>Confidential</p>',
      }),
    });
    assert.equal(tplRes.status, 201);
    const { template } = (await tplRes.json()) as { template: { id: string } };

    // User B CANNOT read or delete User A's template
    const getByB = await fetch(`${baseUrl}/api/templates/${template.id}`, {
      headers: { Cookie: `${cookieB}; bss_csrf=${csrfCookie}` },
    });
    assert.equal(getByB.status, 404);

    const delByB = await fetch(`${baseUrl}/api/templates/${template.id}`, {
      method: 'DELETE',
      headers: {
        Cookie: `${cookieB}; bss_csrf=${csrfCookie}`,
        'X-CSRF-Token': csrfCookie,
      },
    });
    assert.equal(delByB.status, 400);

    // Forgot password returns generic ok response without leaking account existence
    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nonexistent@sendora.test' }),
    });
    assert.equal(forgotRes.status, 200);
  } finally {
    server.close();
    db.close();
  }
});
