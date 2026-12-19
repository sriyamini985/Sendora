import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env, getAllowedCorsOrigins } from './config/env.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { csrfProtection, ensureCsrfCookie } from './middleware/csrf.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.routes.js';
import { gmailRouter } from './routes/gmail.routes.js';
import { recipientsRouter } from './routes/recipients.routes.js';
import { templatesRouter } from './routes/templates.routes.js';
import { campaignsRouter } from './routes/campaigns.routes.js';
import { reportsRouter } from './routes/reports.routes.js';
import { complianceRouter } from './routes/compliance.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy:
        env.NODE_ENV === 'production'
          ? {
              directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                imgSrc: ["'self'", 'data:', 'https:'],
                connectSrc: ["'self'"],
                frameSrc: ["'self'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
              },
            }
          : false,
      crossOriginEmbedderPolicy: false,
    })
  );

  const allowedOrigins = getAllowedCorsOrigins();
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes(origin)) {
          cb(null, true);
        } else {
          cb(new Error('Origin not allowed by CORS policy'));
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());
  app.use(ensureCsrfCookie);
  app.use('/api', apiRateLimiter);
  app.use('/api', csrfProtection);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sendora-bulk-email-platform' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/gmail', gmailRouter);
  app.use('/api/recipients', recipientsRouter);
  app.use('/api/templates', templatesRouter);
  app.use('/api/campaigns', campaignsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/compliance', complianceRouter);

  // Serve built React frontend in production if present
  const clientDistPath = path.resolve(process.cwd(), '../client/dist');
  if (env.NODE_ENV === 'production' && fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
