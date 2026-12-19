import { assertProductionSecurity, env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { seedDefaultAdmin } from './services/authService.js';
import { seedDefaultTemplates } from './services/templateStoreService.js';
import { emailQueueEngine } from './services/emailQueueService.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

function bootstrap() {
  assertProductionSecurity();
  runMigrations();
  seedDefaultAdmin();
  seedDefaultTemplates();
  emailQueueEngine.recoverAndStartScheduler();

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info('Sendora Bulk Email Automation server started', {
      port: env.PORT,
      env: env.NODE_ENV,
      expectedSender: env.GMAIL_SENDER_ADDRESS,
    });
  });

  const shutdown = () => {
    logger.info('Gracefully shutting down server');
    emailQueueEngine.stopScheduler();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap();
