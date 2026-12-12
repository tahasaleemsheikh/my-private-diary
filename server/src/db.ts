import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import type { Config } from './config.ts';

/** The small database surface the server needs. Works with Postgres (pg) and embedded PGlite. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  /** Runs fn inside a transaction; the callback gets a Db bound to it. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// bigint columns hold millisecond timestamps and sizes, which fit safely in a JS number.
pg.types.setTypeParser(20, (v: string) => Number(v));

export function pgDb(connectionString: string): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    ssl: /sslmode=require|neon\.tech|supabase\.co/.test(connectionString) ? { rejectUnauthorized: false } : undefined,
  });
  const fromClient = (client: pg.PoolClient): Db => ({
    async query<T>(sql: string, params: unknown[] = []) {
      return (await client.query(sql, params)).rows as T[];
    },
    async exec(sql: string) {
      await client.query(sql);
    },
    transaction: (fn) => fn(fromClient(client)),
    async close() {},
  });
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await pool.query(sql, params)).rows as T[];
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(fromClient(client));
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

type PgliteLike = Pick<PGlite, 'query' | 'exec'>;

function wrapPglite(conn: PgliteLike, root: PGlite | null): Db {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await conn.query<T>(sql, params)).rows;
    },
    async exec(sql: string) {
      await conn.exec(sql);
    },
    async transaction<T>(fn: (tx: Db) => Promise<T>) {
      if (!root) return fn(wrapPglite(conn, null)); // already inside one
      return root.transaction((tx) => fn(wrapPglite(tx as unknown as PgliteLike, null)));
    },
    async close() {
      await root?.close();
    },
  };
}

export async function pgliteDb(dataDir: string): Promise<Db> {
  const memory = dataDir === ':memory:' || dataDir === '';
  if (!memory) mkdirSync(dataDir, { recursive: true });
  const db = memory ? await PGlite.create() : await PGlite.create(dataDir);
  return wrapPglite(db, db);
}

export async function openDb(config: Config): Promise<Db> {
  return config.databaseUrl ? pgDb(config.databaseUrl) : pgliteDb(config.dataDir);
}
