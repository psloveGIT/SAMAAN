import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createDb, type DbHandle } from './db/client.js';

describe('SAMAAN API (PGlite integration)', () => {
  let db: DbHandle;

  beforeAll(async () => {
    db = await createDb({ driver: 'pglite', pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await db.close();
  });

  it('serves /api/v1/health with live PGlite database status', async () => {
    const app = buildApp({ db, version: '0.1.0-test' });
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      status: string;
      service: string;
      timezone: string;
      db: { driver: string; ok: boolean; serverVersion: string | null };
    }>();

    expect(body.status).toBe('ok');
    expect(body.service).toBe('samaan-api');
    expect(body.timezone).toBe('Asia/Tehran');
    expect(body.db.driver).toBe('pglite');
    expect(body.db.ok).toBe(true);
    expect(body.db.serverVersion).toBeTruthy();

    await app.close();
  });

  it('serves /api/v1/meta/modules from @samaan/shared contract', async () => {
    const app = buildApp({ db, version: '0.1.0-test' });
    const res = await app.inject({ method: 'GET', url: '/api/v1/meta/modules' });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ presets: string[]; modules: Array<{ key: string }> }>();
    expect(body.presets).toEqual(['simple', 'standard', 'full']);
    expect(body.modules.some((m) => m.key === 'core.miv')).toBe(true);

    await app.close();
  });
});
