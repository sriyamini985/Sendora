import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  exportCampaignReportFile,
  getCampaignReport,
  updateDeliveryOutcome,
} from '../services/reportService.js';

export const reportsRouter = Router();

reportsRouter.get('/campaigns/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = req.query.page ? Number(req.query.page) : 1;
    const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 50;
    res.json(
      getCampaignReport(String(req.params.id), {
        status,
        search,
        ownerId: req.admin!.id,
        page,
        pageSize,
      })
    );
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/campaigns/:id/export', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const file = exportCampaignReportFile(String(req.params.id), format, req.admin!.id);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) {
    next(err);
  }
});

const outcomeSchema = z.object({
  status: z.enum(['delivery_confirmed', 'bounced_or_rejected']),
  errorMessage: z.string().optional(),
});

reportsRouter.patch(
  '/deliveries/:deliveryId/status',
  requireAuth,
  (req: AuthenticatedRequest, res, next) => {
    try {
      const { status, errorMessage } = outcomeSchema.parse(req.body);
      updateDeliveryOutcome(
        String(req.params.deliveryId),
        status,
        errorMessage,
        req.admin!.id
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);
