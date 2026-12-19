import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { z } from 'zod';

const candidateEnvPaths = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '..', '.env'),
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

const DEV_DEFAULT_JWT = 'dev-insecure-jwt-secret-change-in-production-32chars';
const DEV_DEFAULT_ENC = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_NAME: z.string().default('Sendora'),
  APP_TAGLINE: z.string().default('Send Smarter. Reach Further.'),
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
  SERVER_BASE_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGINS: z.string().optional().default(''),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  DB_CLIENT: z.enum(['sqlite', 'postgres']).default('sqlite'),
  SQLITE_DB_PATH: z.string().default('./data/bss_email_automation.sqlite'),
  DATABASE_URL: z.string().optional().default(''),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters')
    .default(DEV_DEFAULT_JWT),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .min(32, 'TOKEN_ENCRYPTION_KEY must be at least 32 characters')
    .default(DEV_DEFAULT_ENC),
  ALLOW_SELF_REGISTRATION: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false'),
  ADMIN_EMAIL: z.string().email().default('admin@sendora.app'),
  ADMIN_PASSWORD: z.string().min(8).default('ChangeMeNow!2026'),
  ADMIN_NAME: z.string().default('Sendora Administrator'),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REDIRECT_URI: z
    .string()
    .default('http://localhost:4000/api/gmail/oauth/callback'),
  GMAIL_SENDER_ADDRESS: z
    .string()
    .email()
    .default('brainandspinesociety.bass@gmail.com'),
  GMAIL_SENDER_NAME: z.string().default('Sendora'),
  SOCIETY_CONTACT_EMAIL: z
    .string()
    .email()
    .default('brainandspinesociety.bass@gmail.com'),
  SOCIETY_CONTACT_ADDRESS: z
    .string()
    .default('Sendora Mailer Secretariat'),
  DEFAULT_SEND_INTERVAL_MS: z.coerce.number().int().min(250).max(60000).default(1500),
  MIN_SEND_INTERVAL_MS: z.coerce.number().int().min(250).max(10000).default(500),
  DAILY_GMAIL_QUOTA_LIMIT: z.coerce.number().int().min(1).max(2000).default(450),
  MAX_RETRY_ATTEMPTS: z.coerce.number().int().min(0).max(6).default(3),
});

export const env = envSchema.parse(process.env);

export function getAllowedCorsOrigins(): string[] {
  const configured = env.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return configured.length > 0 ? configured : [env.APP_BASE_URL];
}

export function assertProductionSecurity(): void {
  if (env.NODE_ENV !== 'production') return;

  const issues: string[] = [];
  if (env.JWT_SECRET === DEV_DEFAULT_JWT || env.JWT_SECRET.includes('change-this')) {
    issues.push('JWT_SECRET must be replaced with a unique high-entropy production secret.');
  }
  if (env.TOKEN_ENCRYPTION_KEY === DEV_DEFAULT_ENC) {
    issues.push('TOKEN_ENCRYPTION_KEY must be replaced with a unique 64-hex-char production key.');
  }
  if (env.ADMIN_PASSWORD === 'ChangeMeNow!2026') {
    issues.push('ADMIN_PASSWORD must not use the default development password in production.');
  }
  if (env.APP_BASE_URL.includes('localhost') || env.SERVER_BASE_URL.includes('localhost')) {
    issues.push('APP_BASE_URL and SERVER_BASE_URL must use production HTTPS domains (no localhost).');
  }
  if (!env.APP_BASE_URL.startsWith('https://') || !env.SERVER_BASE_URL.startsWith('https://')) {
    issues.push('Production APP_BASE_URL and SERVER_BASE_URL should use HTTPS.');
  }

  if (issues.length > 0) {
    throw new Error(`Production security check failed:\n- ${issues.join('\n- ')}`);
  }
}

export function getGoogleOAuthMissingFields(): string[] {
  const missing: string[] = [];
  if (!env.GOOGLE_CLIENT_ID.trim()) missing.push('GOOGLE_CLIENT_ID');
  if (!env.GOOGLE_CLIENT_SECRET.trim()) missing.push('GOOGLE_CLIENT_SECRET');
  if (!env.GOOGLE_REDIRECT_URI.trim()) missing.push('GOOGLE_REDIRECT_URI');
  return missing;
}

export function isGoogleOAuthConfigured(): boolean {
  return getGoogleOAuthMissingFields().length === 0;
}
