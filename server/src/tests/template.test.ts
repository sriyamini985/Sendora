import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTemplatePlaceholders,
  buildEmailSafeHtmlDocument,
  extractPlaceholders,
  renderHtmlWithPlaceholders,
  renderTextWithPlaceholders,
  sanitizeEmailHtml,
} from '../services/templateService.js';

test('sanitizes dangerous scripts and renders escaped dynamic placeholders', () => {
  const dirtyHtml =
    '<p>Hello {{Name}} from {{College}}</p><script>alert("xss")</script><a href="javascript:alert(1)">Click</a>';
  const sanitized = sanitizeEmailHtml(dirtyHtml);
  assert.equal(sanitized.includes('<script>'), false);
  assert.equal(sanitized.includes('javascript:'), false);

  const rendered = renderHtmlWithPlaceholders(dirtyHtml, {
    name: 'Dr. <Rahul>',
    email: 'rahul@gmail.com',
    college: 'ABC College',
    event: 'Workshop',
    registrationId: 'BSS101',
    rawData: { Department: 'Neurosurgery' },
  });

  assert.equal(rendered.includes('Dr. &lt;Rahul&gt;'), true);
  assert.equal(rendered.includes('ABC College'), true);

  const subj = renderTextWithPlaceholders('Welcome {{Name}} ({{RegistrationID}})', {
    name: 'Rahul',
    registrationId: 'BSS101',
  });
  assert.equal(subj, 'Welcome Rahul (BSS101)');

  const fullDoc = buildEmailSafeHtmlDocument({
    subject: subj,
    bodyHtml: rendered,
    includeFooter: true,
  });
  assert.equal(fullDoc.includes('<!DOCTYPE html>'), true);
  assert.equal(fullDoc.includes('Brain &amp; Spine Society'), true);
});

test('analyzeTemplatePlaceholders detects missing columns and empty values', () => {
  const used = extractPlaceholders('Hi {{Name}} - {{MissingCol}} - {{College}}');
  assert.deepEqual(used, ['Name', 'MissingCol', 'College']);

  const analysis = analyzeTemplatePlaceholders({
    subject: 'Invite {{Name}}',
    bodyHtml: '<p>{{College}} - {{MissingCol}}</p>',
    headers: ['Name', 'Email', 'College'],
    columnMapping: { name: 'Name', email: 'Email', college: 'College' },
    recipients: [
      { name: 'Rahul', email: 'r@example.com', college: 'ABC' },
      { name: 'Priya', email: 'p@example.com', college: '' },
    ],
  });

  assert.deepEqual(analysis.unmappedPlaceholders, ['MissingCol']);
  const collegeWarn = analysis.emptyValueWarnings.find((w) => w.placeholder === 'College');
  assert.equal(collegeWarn?.missingCount, 1);
});
