import fs from 'fs';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');
import { config } from '../config';

export type SqlValue = string | number | null;

export interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number | bigint;
}

class DbClient {
  private db: InstanceType<typeof DatabaseSync>;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.initSchema();
  }

  private initSchema() {
    const candidates = [
      path.resolve(__dirname, 'schema.sql'),
      path.resolve(process.cwd(), 'src/db/schema.sql'),
      path.resolve(process.cwd(), 'backend/dist/db/schema.sql'),
      path.resolve(process.cwd(), 'backend/src/db/schema.sql'),
    ];
    const schemaPath = candidates.find((p) => fs.existsSync(p));
    if (!schemaPath) {
      throw new Error(`schema.sql not found in: ${candidates.join(', ')}`);
    }
    const sql = fs.readFileSync(schemaPath, 'utf-8');
    this.db.exec(sql);
  }

  all<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  get<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T | undefined {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  run(sql: string, ...params: SqlValue[]): RunResult {
    const stmt = this.db.prepare(sql);
    return stmt.run(...params) as RunResult;
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}

let instance: DbClient | null = null;

export function getDb(customPath?: string): DbClient {
  if (!instance || customPath) {
    instance = new DbClient(customPath || config.databasePath);
  }
  return instance;
}
