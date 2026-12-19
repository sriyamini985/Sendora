import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  cancelPendingCampaign,
  createCampaign,
  deleteCampaign,
  getCampaignById,
  getDashboardSummary,
  launchCampaign,
  listCampaigns,
  pauseCampaign,
  preflightCampaignCheck,
  resumeCampaign,
  retryFailedDeliveries,
} from '../services/campaignService.js';
import { emailQueueEngine, type QueueProgressEvent } from '../services/emailQueueService.js';
import { HttpError } from '../middleware/errorHandler.js';

export const campaignsRouter = Router();

campaignsRouter.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(getDashboardSummary(req.admin!.id));
});

campaignsRouter.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const page = req.query.page ? Number(req.query.page) : 1;
  const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 25;
  res.json(
    listCampaigns({
      status,
      search,
      ownerId: req.admin!.id,
      page,
      pageSize,
    })
  );
});

const createCampaignSchema = z.object({
  name: z.string().min(1, 'Campaign name is required').max(150),
  listId: z.string().min(1, 'Recipient list is required'),
  templateId: z.string().nullable().optional(),
  subject: z.string().min(1, 'Subject is required').max(300),
  bodyHtml: z.string().min(1, 'HTML body is required'),
  sendIntervalMs: z.number().int().min(500).max(60000).optional(),
  scheduledAt: z.string().nullable().optional(),
});

campaignsRouter.post('/', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const payload = createCampaignSchema.parse(req.body);
    const campaign = createCampaign({ ...payload, createdBy: req.admin!.id });
    res.status(201).json({ campaign });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.get('/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
  const campaign = getCampaignById(String(req.params.id), req.admin!.id);
  if (!campaign) {
    next(new HttpError(404, 'Campaign not found'));
    return;
  }
  res.json({ campaign });
});

campaignsRouter.get('/:id/preflight', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    res.json(preflightCampaignCheck(String(req.params.id), req.admin!.id));
  } catch (err) {
    next(err);
  }
});

const launchSchema = z.object({
  confirm: z.literal(true, {
    errorMap: () => ({ message: 'Explicit administrator confirmation is required before sending' }),
  }),
  scheduledAt: z.string().nullable().optional(),
});

campaignsRouter.post('/:id/launch', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const payload = launchSchema.parse(req.body);
    const campaign = launchCampaign({
      campaignId: String(req.params.id),
      confirmedBy: req.admin!.email,
      scheduledAt: payload.scheduledAt,
      ownerId: req.admin!.id,
    });
    res.json({ campaign });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.post('/:id/pause', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const campaign = pauseCampaign(String(req.params.id), req.admin!.id);
    res.json({ campaign });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.post('/:id/resume', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const campaign = resumeCampaign(String(req.params.id), req.admin!.id);
    res.json({ campaign });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.post('/:id/cancel', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const campaign = cancelPendingCampaign(String(req.params.id), req.admin!.id);
    res.json({ campaign });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.post('/:id/retry-failed', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    const campaign = retryFailedDeliveries(String(req.params.id), req.admin!.id);
    res.json({ campaign });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.delete('/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
  try {
    deleteCampaign(String(req.params.id), req.admin!.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

campaignsRouter.get('/:id/stream', requireAuth, (req: AuthenticatedRequest, res) => {
  const campaignId = String(req.params.id);
  const campaign = getCampaignById(campaignId, req.admin!.id);
  if (!campaign) {
    res.status(404).json({ error: 'Campaign not found' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const initial: QueueProgressEvent = {
    campaignId: campaign.id,
    status: campaign.status,
    totalRecipients: campaign.total_recipients,
    sentCount: campaign.sent_count,
    failedCount: campaign.failed_count,
    pendingCount: campaign.pending_count,
    cancelledCount: campaign.cancelled_count,
  };
  res.write(`data: ${JSON.stringify(initial)}\n\n`);

  const onProgress = (evt: QueueProgressEvent) => {
    res.write(`data: ${JSON.stringify(evt)}\n\n`);
  };

  emailQueueEngine.on(`campaign:${campaignId}`, onProgress);

  const heartbeat = setInterval(() => {
    res.write(`: heartbeat\n\n`);
  }, 15_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    emailQueueEngine.off(`campaign:${campaignId}`, onProgress);
  });
});
