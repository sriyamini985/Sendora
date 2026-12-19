import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  buildGmailAuthUrl,
  checkSenderDomainDns,
  disconnectGmail,
  getGmailStatus,
  handleGmailOAuthCallback,
  refreshGmailTokenManually,
  sendIndividualGmailMessage,
  verifyOAuthState,
} from '../services/gmailService.js';
import {
  buildEmailSafeHtmlDocument,
  htmlToPlainText,
  renderHtmlWithPlaceholders,
  renderTextWithPlaceholders,
} from '../services/templateService.js';
import { getRecipientsForList } from '../services/spreadsheetService.js';
import { HttpError } from '../middleware/errorHandler.js';

export const gmailRouter = Router();

gmailRouter.get('/status', requireAuth, (_req, res) => {
  res.json(getGmailStatus());
});

gmailRouter.get('/dns-check', requireAuth, async (_req, res, next) => {
  try {
    const result = await checkSenderDomainDns();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

gmailRouter.get('/oauth/url', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const url = buildGmailAuthUrl(req.admin!.id);
    res.json({ url });
  } catch (err) {
    next(new HttpError(400, err instanceof Error ? err.message : 'Unable to generate OAuth URL'));
  }
});

gmailRouter.get('/oauth/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';

  const redirectBase = `${env.APP_BASE_URL}/gmail-settings`;

  if (errorParam) {
    res.redirect(`${redirectBase}?oauth=error&message=${encodeURIComponent(errorParam)}`);
    return;
  }

  if (!code || !state) {
    res.redirect(
      `${redirectBase}?oauth=error&message=${encodeURIComponent('Missing OAuth code or state')}`
    );
    return;
  }

  try {
    verifyOAuthState(state);
    const result = await handleGmailOAuthCallback(code);
    res.redirect(
      `${redirectBase}?oauth=success&email=${encodeURIComponent(result.email)}&matches=${result.matchesExpected}`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OAuth callback failed';
    res.redirect(`${redirectBase}?oauth=error&message=${encodeURIComponent(msg)}`);
  }
});

gmailRouter.post('/refresh', requireAuth, async (_req, res, next) => {
  try {
    const status = await refreshGmailTokenManually();
    res.json(status);
  } catch (err) {
    next(new HttpError(400, err instanceof Error ? err.message : 'Token refresh failed'));
  }
});

gmailRouter.post('/disconnect', requireAuth, (_req, res) => {
  disconnectGmail();
  res.json(getGmailStatus());
});

const testEmailSchema = z.object({
  toEmail: z.string().email(),
  subject: z.string().min(1).max(300),
  bodyHtml: z.string().min(1),
  listId: z.string().optional(),
  recipientId: z.string().optional(),
});

gmailRouter.post('/test-email', requireAuth, async (req, res, next) => {
  try {
    const payload = testEmailSchema.parse(req.body);
    let placeholderCtx = {
      name: 'Dr. Test Recipient',
      email: payload.toEmail,
      college: 'Brain & Spine Medical Institute',
      event: 'Annual Neuro-Spine Symposium',
      registrationId: 'BSS-TEST-001',
      rawData: {} as Record<string, string>,
    };

    if (payload.listId && payload.recipientId) {
      const recipients = getRecipientsForList(payload.listId);
      const found = recipients.find((r) => r.id === payload.recipientId);
      if (found) {
        placeholderCtx = {
          name: found.name,
          email: found.email,
          college: found.college,
          event: found.event,
          registrationId: found.registration_id,
          rawData: found.raw_data,
        };
      }
    }

    const renderedSubject = `[TEST] ${renderTextWithPlaceholders(payload.subject, placeholderCtx)}`;
    const renderedBody = renderHtmlWithPlaceholders(payload.bodyHtml, placeholderCtx);
    const fullHtml = buildEmailSafeHtmlDocument({
      subject: renderedSubject,
      bodyHtml: renderedBody,
      includeFooter: true,
    });
    const textBody = htmlToPlainText(fullHtml);

    const result = await sendIndividualGmailMessage({
      toEmail: payload.toEmail,
      toName: placeholderCtx.name,
      subject: renderedSubject,
      htmlBody: fullHtml,
      textBody,
    });

    res.json({
      ok: true,
      toEmail: payload.toEmail,
      messageId: result.messageId,
      threadId: result.threadId,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(err);
      return;
    }
    next(new HttpError(400, err instanceof Error ? err.message : 'Failed to send test email'));
  }
});
