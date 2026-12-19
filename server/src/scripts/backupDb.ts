import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';

const dbPath = path.resolve(process.cwd(), env.SQLITE_DB_PATH);
if (!fs.existsSync(dbPath)) {
  console.error(`Database file not found at ${dbPath}`);
  process.exit(1);
}

const backupDir = path.resolve(path.dirname(dbPath), 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destPath = path.join(backupDir, `sendora-backup-${stamp}.sqlite`);

const db = new DatabaseSync(dbPath);
// Flush WAL frames cleanly into the main database file before copying
db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
db.close();

fs.copyFileSync(dbPath, destPath);
console.log(`Database backup created: ${destPath}`);
