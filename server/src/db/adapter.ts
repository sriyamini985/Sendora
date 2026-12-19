export type SqlParam = string | number | null | Uint8Array;

export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface DatabaseAdapter {
  readonly dialect: 'sqlite' | 'postgres';
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  run(sql: string, params?: SqlParam[]): RunResult;
  exec(sql: string): void;
  transaction<T>(fn: () => T): T;
  close(): void;
}
