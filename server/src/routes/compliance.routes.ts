import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  listSuppressedEmails,
  processOneClickUnsubscribe,
  removeSuppressedEmail,
  suppressEmail,
} from '../services/complianceService.js';
import { env } from '../config/env.js';

export const complianceRouter = Router();

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderUnsubscribeHtml(title: string, body: string, isError = false): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(title)} — ${escapeHtml(env.APP_NAME)}</title>
</head>
<body style="margin:0;padding:40px 16px;background:#f8fafc;font-family:Inter,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(15,41,74,0.06);">
    <div style="background:#0f294a;padding:20px 24px;border-bottom:4px solid #0d9488;color:#fff;">
      <div style="font-size:18px;font-weight:700;">${escapeHtml(env.APP_NAME)}</div>
      <div style="font-size:12px;color:#99f6e4;">${escapeHtml(env.APP_TAGLINE)}</div>
    </div>
    <div style="padding:28px 24px;">
      <h1 style="margin:0 0 12px 0;font-size:18px;color:${isError ? '#be123c' : '#0f294a'};">${escapeHtml(title)}</h1>
      <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">${body}</p>
    </div>
  </div>
</body>
</html>`;
}

complianceRouter.get('/unsubscribe', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!token) {
    res.status(400).send(renderUnsubscribeHtml('Invalid Request', 'Missing unsubscribe token.', true));
    return;
  }

  try {
    const { email } = processOneClickUnsubscribe(token);
    res.send(
      renderUnsubscribeHtml(
        'You Have Been Unsubscribed',
        `<strong>${escapeHtml(email)}</strong> has been added to the suppression list and will no longer receive campaign emails from this sender.`
      )
    );
  } catch {
    res
      .status(400)
      .send(
        renderUnsubscribeHtml(
          'Invalid or Expired Link',
          'This unsubscribe link is invalid or has expired. Please reply to the sender to opt out.',
          true
        )
      );
  }
});

// RFC 8058 One-Click Unsubscribe POST handler
complianceRouter.post('/unsubscribe', (req, res) => {
  const token =
    (typeof req.query.token === 'string' ? req.query.token : '') ||
    (typeof req.body?.token === 'string' ? req.body.token : '');

  if (!token) {
    res.status(400).json({ error: 'Missing unsubscribe token' });
    return;
  }

  try {
    const { email } = processOneClickUnsubscribe(token);
    res.json({ ok: true, email });
  } catch {
    res.status(400).json({ error: 'Invalid or expired unsubscribe token' });
  }
});

complianceRouter.get('/suppression', requireAuth, (req: AuthenticatedRequest, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const page = req.query.page ? Number(req.query.page) : 1;
  const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 25;
  res.json(
    listSuppressedEmails({
      userId: req.admin!.id,
      search,
      page,
      pageSize,
    })
  );
});

const suppressSchema = z.object({
  email: z.string().email(),
  reason: z.enum(['unsubscribed', 'bounced', 'complaint', 'manual']).default('manual'),
  source: z.string().optional(),
});

complianceRouter.post('/suppression', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const data = suppressSchema.parse(req.body);
    const entry = suppressEmail({
      userId: req.admin!.id,
      email: data.email,
      reason: data.reason,
      source: data.source ?? 'dashboard',
    });
    res.status(201).json({ entry });
  } catch (err) {
    next(err);
  }
});

complianceRouter.delete(
  '/suppression/:id',
  requireAuth,
  (req: AuthenticatedRequest, res, next) => {
    try {
      removeSuppressedEmail(req.admin!.id, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);
