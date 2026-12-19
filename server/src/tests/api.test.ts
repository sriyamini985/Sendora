import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import * as XLSX from 'xlsx';
import { SQLiteAdapter } from '../db/sqliteAdapter.js';
import { runMigrations, setDbForTesting } from '../db/migrate.js';
import { seedDefaultAdmin } from '../services/authService.js';
import { seedDefaultTemplates } from '../services/templateStoreService.js';
import { createApp } from '../app.js';

function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('HTTP API end-to-end: auth, CSRF, 110-row Excel upload, template preview, campaign preflight, strict OAuth gate, and report export', async () => {
  const db = new SQLiteAdapter(':memory:');
  runMigrations(db);
  setDbForTesting(db);
  seedDefaultAdmin();
  seedDefaultTemplates();

  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Health endpoint
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const setCookieHeaders = healthRes.headers.getSetCookie();
    const csrfCookie = setCookieHeaders
      .find((c) => c.startsWith('bss_csrf='))
      ?.split(';')[0]
      .split('=')[1];
    assert.ok(csrfCookie);

    // 2. Unauthenticated access rejected
    const unauthRes = await fetch(`${baseUrl}/api/campaigns/dashboard`);
    assert.equal(unauthRes.status, 401);

    // 3. Login as seeded admin
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@brainandspinesociety.org',
        password: 'ChangeMeNow!2026',
      }),
    });
    assert.equal(loginRes.status, 200);
    const sessionCookie = loginRes.headers
      .getSetCookie()
      .find((c) => c.startsWith('bss_session='))
      ?.split(';')[0];
    assert.ok(sessionCookie);

    const authHeaders = {
      Cookie: `${sessionCookie}; bss_csrf=${csrfCookie}`,
      'X-CSRF-Token': csrfCookie!,
    };

    // 4. CSRF check blocks missing X-CSRF-Token on POST
    const noCsrfRes = await fetch(`${baseUrl}/api/templates`, {
      method: 'POST',
      headers: {
        Cookie: `${sessionCookie}; bss_csrf=${csrfCookie}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'X', subject: 'Y', bodyHtml: '<p>Z</p>' }),
    });
    assert.equal(noCsrfRes.status, 403);

    // 5. Gmail status reports un-connected state accurately in fresh DB (never fakes connection)
    const gmailRes = await fetch(`${baseUrl}/api/gmail/status`, { headers: authHeaders });
    assert.equal(gmailRes.status, 200);
    const gmailStatus = (await gmailRes.json()) as { configured: boolean; connected: boolean };
    assert.equal(typeof gmailStatus.configured, 'boolean');
    assert.equal(gmailStatus.connected, false);

    // 6. Upload 110-recipient Excel workbook
    const rows = [
      { Name: 'Rahul', Email: 'rahul@gmail.com', College: 'ABC College', Event: 'Workshop', RegistrationID: 'BSS101' },
      { Name: 'Priya', Email: 'priya@gmail.com', College: 'XYZ College', Event: 'Seminar', RegistrationID: 'BSS102' },
    ];
    for (let i = 3; i <= 110; i++) {
      rows.push({
        Name: `Dr. Delegate ${i}`,
        Email: `delegate${i}@neurospine-institute.org`,
        College: `Medical College ${i}`,
        Event: i % 2 === 0 ? 'Workshop' : 'Seminar',
        RegistrationID: `BSS${100 + i}`,
      });
    }
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Delegates');
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(xlsxBuf)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      'delegates-110.xlsx'
    );

    const uploadRes = await fetch(`${baseUrl}/api/recipients/upload`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const uploaded = (await uploadRes.json()) as {
      list: { id: string; total_rows: number; valid_count: number };
    };
    assert.equal(uploaded.list.total_rows, 110);
    assert.equal(uploaded.list.valid_count, 110);

    // 7. Create Draft Campaign & run preflight
    const campRes = await fetch(`${baseUrl}/api/campaigns`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'API E2E Campaign',
        listId: uploaded.list.id,
        subject: 'Hello {{Name}} ({{RegistrationID}})',
        bodyHtml: '<p>Welcome to {{Event}} at {{College}}</p>',
        sendIntervalMs: 1500,
      }),
    });
    assert.equal(campRes.status, 201);
    const createdCamp = (await campRes.json()) as { campaign: { id: string; total_recipients: number } };
    assert.equal(createdCamp.campaign.total_recipients, 110);

    const preflightRes = await fetch(
      `${baseUrl}/api/campaigns/${createdCamp.campaign.id}/preflight`,
      { headers: authHeaders }
    );
    assert.equal(preflightRes.status, 200);
    const preflight = (await preflightRes.json()) as {
      totalValidRecipients: number;
      gmailReady: boolean;
      placeholderAnalysis: { unmappedPlaceholders: string[] };
    };
    assert.equal(preflight.totalValidRecipients, 110);
    assert.equal(preflight.gmailReady, false);
    assert.deepEqual(preflight.placeholderAnalysis.unmappedPlaceholders, []);

    // 8. Attempting to launch without OAuth configured is rejected (never fakes sending)
    const launchRes = await fetch(
      `${baseUrl}/api/campaigns/${createdCamp.campaign.id}/launch`,
      {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      }
    );
    assert.equal(launchRes.status, 400);

    // 9. Export CSV report
    const exportRes = await fetch(
      `${baseUrl}/api/reports/campaigns/${createdCamp.campaign.id}/export?format=csv`,
      { headers: authHeaders }
    );
    assert.equal(exportRes.status, 200);
    const csvText = await exportRes.text();
    assert.equal(csvText.includes('rahul@gmail.com'), true);
    assert.equal(csvText.includes('delegate110@neurospine-institute.org'), true);

    // 10. Add a recipient manually and delete a recipient row
    const addRowRes = await fetch(
      `${baseUrl}/api/recipients/lists/${uploaded.list.id}/rows`,
      {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Dr. Added',
          email: 'added@neurospine-institute.org',
          college: 'Added College',
          event: 'Workshop',
          registrationId: 'BSS999',
        }),
      }
    );
    assert.equal(addRowRes.status, 201);
    const addedPayload = (await addRowRes.json()) as {
      list: { total_rows: number };
      recipients: Array<{ id: string; email: string }>;
    };
    assert.equal(addedPayload.list.total_rows, 111);
    const addedRow = addedPayload.recipients.find((r) => r.email === 'added@neurospine-institute.org');
    assert.ok(addedRow);

    const delRowRes = await fetch(
      `${baseUrl}/api/recipients/lists/${uploaded.list.id}/delete-rows`,
      {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientIds: [addedRow!.id] }),
      }
    );
    assert.equal(delRowRes.status, 200);
    const afterDelRow = (await delRowRes.json()) as { list: { total_rows: number } };
    assert.equal(afterDelRow.list.total_rows, 110);

    // 11. Delete campaign and then delete recipient list
    const delCampRes = await fetch(`${baseUrl}/api/campaigns/${createdCamp.campaign.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delCampRes.status, 200);

    const delListRes = await fetch(`${baseUrl}/api/recipients/lists/${uploaded.list.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(delListRes.status, 200);
  } finally {
    server.close();
    db.close();
  }
});
