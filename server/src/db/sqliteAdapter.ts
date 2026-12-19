import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DatabaseAdapter, RunResult, SqlParam } from './adapter.js';

export class SQLiteAdapter implements DatabaseAdapter {
  public readonly dialect = 'sqlite' as const;
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    const resolved = dbPath === ':memory:' ? ':memory:' : path.resolve(process.cwd(), dbPath);
    if (resolved !== ':memory:') {
      const dir = path.dirname(resolved);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    this.db = new DatabaseSync(resolved);
    if (resolved !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = NORMAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA cache_size = -16000;');
  }

  public get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...params) as T | undefined;
    return row;
  }

  public all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  public run(sql: string, params: SqlParam[] = []): RunResult {
    const stmt = this.db.prepare(sql);
    const info = stmt.run(...params);
    return {
      changes: Number(info.changes),
      lastInsertRowid: info.lastInsertRowid,
    };
  }

  public exec(sql: string): void {
    this.db.exec(sql);
  }

  public transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  public close(): void {
    this.db.close();
  }
}
