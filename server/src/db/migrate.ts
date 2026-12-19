import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import type { DatabaseAdapter } from './adapter.js';
import { SQLiteAdapter } from './sqliteAdapter.js';
import { logger } from '../utils/logger.js';

let dbInstance: DatabaseAdapter | null = null;

export function getDb(): DatabaseAdapter {
  if (!dbInstance) {
    if (env.DB_CLIENT === 'postgres') {
      throw new Error(
        'PostgreSQL runtime requires installing pg and enabling async PostgresAdapter; use DB_CLIENT=sqlite for initial deployment.'
      );
    }
    dbInstance = new SQLiteAdapter(env.SQLITE_DB_PATH);
  }
  return dbInstance;
}

export function setDbForTesting(adapter: DatabaseAdapter): void {
  dbInstance = adapter;
}

function ensureColumn(db: DatabaseAdapter, table: string, column: string, definition: string): void {
  if (db.dialect !== 'sqlite') return;
  const cols = db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function runMigrations(db: DatabaseAdapter = getDb()): void {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  // Additive non-destructive migrations for existing databases
  ensureColumn(db, 'recipient_lists', 'consent_confirmed', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'recipients', 'unsubscribed', 'INTEGER NOT NULL DEFAULT 0');

  logger.info('Database schema verified and migrated', { dialect: db.dialect });
}
