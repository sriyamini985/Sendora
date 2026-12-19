import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDraftDocumentBuffer } from '../services/draftDocumentService.js';

test('parses txt and md draft documents with Subject extraction and placeholder preservation', async () => {
  const txtBuf = Buffer.from(
    'Subject: Invitation to {{Event}}\n\nDear {{Name}},\nWelcome from {{College}}.',
    'utf8'
  );
  const txtRes = await parseDraftDocumentBuffer(txtBuf, 'invite.txt');
  assert.equal(txtRes.subject, 'Invitation to {{Event}}');
  assert.equal(txtRes.bodyHtml.includes('Dear {{Name}},'), true);
  assert.equal(txtRes.bodyHtml.includes('Welcome from {{College}}.'), true);

  const mdBuf = Buffer.from(
    'Subject: Brain & Spine Workshop\n\n## Dear {{Name}}\n\nPlease bring **{{RegistrationID}}**.\n\n- Venue: Main Hall',
    'utf8'
  );
  const mdRes = await parseDraftDocumentBuffer(mdBuf, 'draft.md');
  assert.equal(mdRes.subject, 'Brain & Spine Workshop');
  assert.equal(mdRes.bodyHtml.includes('<strong>{{RegistrationID}}</strong>'), true);
  assert.equal(mdRes.bodyHtml.includes('<li>Venue: Main Hall</li>'), true);
});

test('parses html draft document, extracts title/subject, and strips dangerous scripts', async () => {
  const htmlBuf = Buffer.from(
    '<html><head><title>Annual Symposium</title></head><body><p>Hello {{Name}}</p><script>alert(1)</script></body></html>',
    'utf8'
  );
  const htmlRes = await parseDraftDocumentBuffer(htmlBuf, 'draft.html');
  assert.equal(htmlRes.subject, 'Annual Symposium');
  assert.equal(htmlRes.bodyHtml.includes('Hello {{Name}}'), true);
  assert.equal(htmlRes.bodyHtml.includes('<script>'), false);
});
