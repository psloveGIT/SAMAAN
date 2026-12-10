import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('API config driver resolution', () => {
  it('defaults to pglite when neither DB_DRIVER nor DATABASE_URL is provided', () => {
    const cfg = loadConfig({});
    expect(cfg.dbDriver).toBe('pglite');
    expect(cfg.pgliteDataDir).toBe('./.pglite/samaan');
    expect(cfg.port).toBe(3000);
  });

  it('auto-detects postgres when DATABASE_URL starts with postgres', () => {
    const cfg = loadConfig({
      DATABASE_URL: 'postgres://samaan:pass@127.0.0.1:5432/samaan',
    });
    expect(cfg.dbDriver).toBe('postgres');
    expect(cfg.databaseUrl).toBe('postgres://samaan:pass@127.0.0.1:5432/samaan');
  });

  it('throws when DB_DRIVER=postgres without DATABASE_URL', () => {
    expect(() => loadConfig({ DB_DRIVER: 'postgres' })).toThrow('DATABASE_URL is required');
  });
});
