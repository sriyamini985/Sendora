const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'access_token',
  'refresh_token',
  'encrypted_access_token',
  'encrypted_refresh_token',
  'client_secret',
  'authorization',
  'token',
  'cookie',
  'jwt_secret',
  'token_encryption_key',
]);

function sanitizeMeta(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMeta(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    const ts = new Date().toISOString();
    if (meta) {
      console.log(`[${ts}] INFO: ${message}`, JSON.stringify(sanitizeMeta(meta)));
    } else {
      console.log(`[${ts}] INFO: ${message}`);
    }
  },
  warn(message: string, meta?: Record<string, unknown>) {
    const ts = new Date().toISOString();
    if (meta) {
      console.warn(`[${ts}] WARN: ${message}`, JSON.stringify(sanitizeMeta(meta)));
    } else {
      console.warn(`[${ts}] WARN: ${message}`);
    }
  },
  error(message: string, meta?: Record<string, unknown>) {
    const ts = new Date().toISOString();
    if (meta) {
      console.error(`[${ts}] ERROR: ${message}`, JSON.stringify(sanitizeMeta(meta)));
    } else {
      console.error(`[${ts}] ERROR: ${message}`);
    }
  },
};
