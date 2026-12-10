import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import pg from 'pg';
import * as schema from './schema.js';

export type SamaanOrm = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbPingResult {
  ok: boolean;
  serverVersion: string | null;
}

export interface DbHandle {
  driver: 'pglite' | 'postgres';
  orm: SamaanOrm;
  execSql: (sql: string) => Promise<void>;
  ping: () => Promise<DbPingResult>;
  close: () => Promise<void>;
}

export interface CreateDbOptions {
  driver: 'pglite' | 'postgres';
  pgliteDataDir?: string;
  databaseUrl?: string;
}

export async function createDb(options: CreateDbOptions): Promise<DbHandle> {
  if (options.driver === 'postgres') {
    if (!options.databaseUrl) {
      throw new Error('databaseUrl is required for postgres driver');
    }
    const pool = new pg.Pool({ connectionString: options.databaseUrl });
    const orm = drizzlePg(pool, { schema }) as unknown as SamaanOrm;

    return {
      driver: 'postgres',
      orm,
      execSql: async (sql: string) => {
        await pool.query(sql);
      },
      ping: async () => {
        try {
          const res = await pool.query<{ v: string }>('select version() as v');
          return { ok: true, serverVersion: res.rows[0]?.v ?? 'postgresql' };
        } catch {
          return { ok: false, serverVersion: null };
        }
      },
      close: async () => {
        await pool.end();
      },
    };
  }

  const dataDir = options.pgliteDataDir;
  if (dataDir && dataDir !== ':memory:') {
    mkdirSync(dataDir, { recursive: true });
  }

  const client = dataDir && dataDir !== ':memory:' ? new PGlite(dataDir) : new PGlite();
  await client.waitReady;
  const orm = drizzlePglite(client, { schema }) as unknown as SamaanOrm;

  return {
    driver: 'pglite',
    orm,
    execSql: async (sql: string) => {
      await client.exec(sql);
    },
    ping: async () => {
      try {
        const res = await client.query<{ v: string }>('select version() as v');
        return { ok: true, serverVersion: res.rows[0]?.v ?? 'pglite' };
      } catch {
        return { ok: false, serverVersion: null };
      }
    },
    close: async () => {
      await client.close();
    },
  };
}
