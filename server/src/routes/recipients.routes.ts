import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  addRecipientToList,
  applyColumnMappingToList,
  createRecipientListFromUpload,
  deleteInvalidOrDuplicateRecipients,
  deleteRecipientList,
  deleteRecipientsFromList,
  getAllRecipientLists,
  getRecipientListById,
  getRecipientsForList,
  parseSpreadsheetBuffer,
  updateRecipientRow,
} from '../services/spreadsheetService.js';
import { columnMappingSchema } from '../utils/validation.js';
import { HttpError } from '../middleware/errorHandler.js';

export const recipientsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.xlsx', '.xls', '.csv'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new HttpError(400, 'Only .xlsx, .xls, and .csv files are supported'));
    }
  },
});

recipientsRouter.post(
  '/upload',
  requireAuth,
  upload.single('file'),
  (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.file) {
        throw new HttpError(400, 'Please upload a .xlsx, .xls, or .csv file');
      }

      const parsed = parseSpreadsheetBuffer(req.file.buffer, req.file.originalname);
      const ext = path.extname(req.file.originalname).toLowerCase().replace('.', '');

      let mapping = parsed.detectedMapping;
      if (typeof req.body.columnMapping === 'string' && req.body.columnMapping.trim()) {
        mapping = columnMappingSchema.parse(JSON.parse(req.body.columnMapping));
      }

      // If no email column auto-detected, fall back to first header so user can remap in UI
      if (!mapping.email) {
        mapping = { ...mapping, email: parsed.headers[0] ?? '' };
      }

      const listName =
        (typeof req.body.name === 'string' && req.body.name.trim()) ||
        path.basename(req.file.originalname, path.extname(req.file.originalname));
      const consentConfirmed = req.body.consentConfirmed !== 'false';

      const list = createRecipientListFromUpload({
        name: listName,
        sourceFilename: req.file.originalname,
        fileType: ext,
        headers: parsed.headers,
        rows: parsed.rows,
        mapping,
        consentConfirmed,
        createdBy: req.admin!.id,
      });

      const recipients = getRecipientsForList(list.id, req.admin!.id);
      res.status(201).json({ list, recipients });
    } catch (err) {
      next(err);
    }
  }
);

recipientsRouter.get('/lists', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ lists: getAllRecipientLists(req.admin!.id) });
});

recipientsRouter.get('/lists/:listId', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const listId = String(req.params.listId);
    const list = getRecipientListById(listId, req.admin!.id);
    if (!list) throw new HttpError(404, 'Recipient list not found');
    const recipients = getRecipientsForList(listId, req.admin!.id);
    res.json({ list, recipients });
  } catch (err) {
    next(err);
  }
});

recipientsRouter.put('/lists/:listId/mapping', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const listId = String(req.params.listId);
    const mapping = columnMappingSchema.parse(req.body);
    const list = applyColumnMappingToList(listId, mapping, req.admin!.id);
    const recipients = getRecipientsForList(listId, req.admin!.id);
    res.json({ list, recipients });
  } catch (err) {
    next(err);
  }
});

const addRowSchema = z.object({
  name: z.string().optional().default(''),
  email: z.string().min(1, 'Email is required'),
  college: z.string().optional().default(''),
  event: z.string().optional().default(''),
  registrationId: z.string().optional().default(''),
});

recipientsRouter.post('/lists/:listId/rows', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const listId = String(req.params.listId);
    const input = addRowSchema.parse(req.body);
    const list = addRecipientToList(listId, input, req.admin!.id);
    const recipients = getRecipientsForList(listId, req.admin!.id);
    res.status(201).json({ list, recipients });
  } catch (err) {
    next(err);
  }
});

const updateRowSchema = z.object({
  name: z.string().optional(),
  email: z.string().optional(),
  college: z.string().optional(),
  event: z.string().optional(),
  registrationId: z.string().optional(),
});

recipientsRouter.patch('/lists/:listId/rows/:recipientId', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const listId = String(req.params.listId);
    const recipientId = String(req.params.recipientId);
    const updates = updateRowSchema.parse(req.body);
    const list = updateRecipientRow(listId, recipientId, updates, req.admin!.id);
    const recipients = getRecipientsForList(listId, req.admin!.id);
    res.json({ list, recipients });
  } catch (err) {
    next(err);
  }
});

const deleteRowsSchema = z.object({
  recipientIds: z.array(z.string().min(1)).min(1),
});

recipientsRouter.post('/lists/:listId/delete-rows', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const listId = String(req.params.listId);
    const { recipientIds } = deleteRowsSchema.parse(req.body);
    const list = deleteRecipientsFromList(listId, recipientIds, req.admin!.id);
    const recipients = getRecipientsForList(listId, req.admin!.id);
    res.json({ list, recipients });
  } catch (err) {
    next(err);
  }
});

const cleanupSchema = z.object({
  mode: z.enum(['invalid', 'duplicate', 'both']),
});

recipientsRouter.post('/lists/:listId/cleanup', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const listId = String(req.params.listId);
    const { mode } = cleanupSchema.parse(req.body);
    const list = deleteInvalidOrDuplicateRecipients(listId, mode, req.admin!.id);
    const recipients = getRecipientsForList(listId, req.admin!.id);
    res.json({ list, recipients });
  } catch (err) {
    next(err);
  }
});

recipientsRouter.delete('/lists/:listId', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    deleteRecipientList(String(req.params.listId), req.admin!.id);
    res.json({ ok: true });
  } catch (err) {
    next(new HttpError(400, err instanceof Error ? err.message : 'Unable to delete list'));
  }
});
