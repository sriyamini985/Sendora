import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  createTemplate,
  deleteTemplate,
  getTemplateById,
  listTemplates,
  updateTemplate,
} from '../services/templateStoreService.js';
import {
  analyzeTemplatePlaceholders,
  buildEmailSafeHtmlDocument,
  htmlToPlainText,
  renderHtmlWithPlaceholders,
  renderTextWithPlaceholders,
} from '../services/templateService.js';
import { parseDraftDocumentBuffer } from '../services/draftDocumentService.js';
import { getRecipientListById, getRecipientsForList } from '../services/spreadsheetService.js';
import { HttpError } from '../middleware/errorHandler.js';

export const templatesRouter = Router();

const draftUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.docx', '.html', '.htm', '.md', '.txt'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new HttpError(400, 'Supported draft document formats: .docx, .html, .htm, .md, .txt'));
    }
  },
});

templatesRouter.post(
  '/import-document',
  requireAuth,
  draftUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new HttpError(400, 'Please select a draft document (.docx, .html, .md, or .txt)');
      }
      const imported = await parseDraftDocumentBuffer(req.file.buffer, req.file.originalname);
      res.json(imported);
    } catch (err) {
      next(err);
    }
  }
);

const templateBodySchema = z.object({
  name: z.string().min(1, 'Template name is required').max(150),
  subject: z.string().min(1, 'Subject is required').max(300),
  bodyHtml: z.string().min(1, 'Email body is required'),
  designJson: z.record(z.unknown()).optional(),
});

templatesRouter.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ templates: listTemplates(req.admin!.id) });
});

templatesRouter.get('/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
  const t = getTemplateById(String(req.params.id), req.admin!.id);
  if (!t) {
    next(new HttpError(404, 'Template not found'));
    return;
  }
  res.json({ template: t });
});

templatesRouter.post('/', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const data = templateBodySchema.parse(req.body);
    const template = createTemplate({ ...data, createdBy: req.admin!.id });
    res.status(201).json({ template });
  } catch (err) {
    next(err);
  }
});

templatesRouter.put('/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const data = templateBodySchema.partial().parse(req.body);
    const template = updateTemplate(String(req.params.id), data, req.admin!.id);
    res.json({ template });
  } catch (err) {
    next(new HttpError(400, err instanceof Error ? err.message : 'Unable to update template'));
  }
});

templatesRouter.delete('/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    deleteTemplate(String(req.params.id), req.admin!.id);
    res.json({ ok: true });
  } catch (err) {
    next(new HttpError(400, err instanceof Error ? err.message : 'Unable to delete template'));
  }
});

const previewSchema = z.object({
  subject: z.string().default(''),
  bodyHtml: z.string().default(''),
  backgroundColor: z.string().optional(),
  listId: z.string().optional(),
  recipientId: z.string().optional(),
});

templatesRouter.post('/preview', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const payload = previewSchema.parse(req.body);
    let placeholderCtx = {
      name: 'Rahul Sharma',
      email: 'rahul@gmail.com',
      college: 'ABC Medical College',
      event: 'Annual Summit 2026',
      registrationId: 'SND101',
      rawData: {} as Record<string, string>,
    };

    let placeholderAnalysis: ReturnType<typeof analyzeTemplatePlaceholders> | null = null;

    if (payload.listId) {
      const list = getRecipientListById(payload.listId, req.admin!.id);
      if (list) {
        const allRecipients = getRecipientsForList(payload.listId, req.admin!.id);
        const validRecipients = allRecipients.filter((r) => r.is_valid && !r.is_duplicate);

        const target =
          (payload.recipientId && allRecipients.find((r) => r.id === payload.recipientId)) ||
          validRecipients[0] ||
          allRecipients[0];

        if (target) {
          placeholderCtx = {
            name: target.name,
            email: target.email,
            college: target.college,
            event: target.event,
            registrationId: target.registration_id,
            rawData: target.raw_data,
          };
        }

        placeholderAnalysis = analyzeTemplatePlaceholders({
          subject: payload.subject,
          bodyHtml: payload.bodyHtml,
          headers: list.headers,
          columnMapping: list.column_mapping,
          recipients: validRecipients.map((r) => ({
            name: r.name,
            email: r.email,
            college: r.college,
            event: r.event,
            registrationId: r.registration_id,
            rawData: r.raw_data,
          })),
        });
      }
    }

    const renderedSubject = renderTextWithPlaceholders(payload.subject, placeholderCtx);
    const renderedInnerHtml = renderHtmlWithPlaceholders(payload.bodyHtml, placeholderCtx);
    const emailSafeHtml = buildEmailSafeHtmlDocument({
      subject: renderedSubject,
      bodyHtml: renderedInnerHtml,
      backgroundColor: payload.backgroundColor,
      includeFooter: true,
    });
    const plainText = htmlToPlainText(emailSafeHtml);

    res.json({
      renderedSubject,
      emailSafeHtml,
      plainText,
      placeholderAnalysis,
      previewRecipient: placeholderCtx,
    });
  } catch (err) {
    next(err);
  }
});
