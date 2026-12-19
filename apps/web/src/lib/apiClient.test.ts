import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from './apiTypes';
import { type DemoImportContext, demoImports } from './demoImports';

describe('apiClient localhost boot retry & Demo Mode real-file guard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('retries health check on localhost before succeeding in api mode', async () => {
    vi.resetModules();
    vi.doMock('./demoMode', () => ({ DEMO_MODE: false }));
    vi.stubGlobal('window', { location: { hostname: '127.0.0.1' } });

    let attempts = 0;
    const fetchMock = vi.fn(async () => {
      attempts += 1;
      if (attempts < 3) {
        return new Response('booting', {
          status: 500,
          headers: { 'content-type': 'text/plain' },
        });
      }
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getActiveBackendMode, samaanApi } = await import('./apiClient');
    const mode = await samaanApi.checkMode({ retries: 3, retryDelayMs: 0 });
    expect(mode).toBe('api');
    expect(getActiveBackendMode()).toBe('api');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('falls back to demo mode only after all localhost retries are exhausted', async () => {
    vi.resetModules();
    vi.doMock('./demoMode', () => ({ DEMO_MODE: false }));
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });

    const fetchMock = vi.fn(async () => {
      throw new TypeError('connect ECONNREFUSED');
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getActiveBackendMode, samaanApi } = await import('./apiClient');
    const mode = await samaanApi.checkMode({ retries: 3, retryDelayMs: 0 });
    expect(mode).toBe('demo');
    expect(getActiveBackendMode()).toBe('demo');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('rejects real Excel file uploads in Demo Mode instead of silently fabricating synthetic rows', () => {
    const ctx: DemoImportContext = {
      userId: 'demo-owner',
      projectId: 'proj-nk',
      projectCode: 'NK',
      permissions: ['legacy_import.stage'],
      canViewFinancials: true,
    };
    const file = new File(['PK'], 'real-workbook.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    expect(() => demoImports.stageFiles(ctx, [file])).toThrow(ApiClientError);
    try {
      demoImports.stageFiles(ctx, [file]);
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      expect((err as ApiClientError).code).toBe('DEMO_MODE_REAL_FILE_UNSUPPORTED');
    }
  });

  it('keeps an established live API session locked on transient failures and recovers or resets cleanly on logout', async () => {
    vi.resetModules();
    vi.doMock('./demoMode', () => ({ DEMO_MODE: false }));
    vi.stubGlobal('window', { location: { hostname: '127.0.0.1' } });
    vi.stubGlobal('document', { cookie: '' });

    let phase: 'ok' | 'fail' | 'recover' | 'logout' = 'ok';
    const fetchMock = vi.fn(async () => {
      if (phase === 'fail') {
        return new Response('temporary overload', {
          status: 503,
          headers: { 'content-type': 'text/plain' },
        });
      }
      return new Response(JSON.stringify({ status: 'ok', logged_out: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const {
      getActiveBackendMode,
      isLiveConnectionDegraded,
      isLiveSessionEstablished,
      samaanApi,
      setLiveSessionEstablished,
      subscribeLiveConnectionDegraded,
    } = await import('./apiClient');

    try {
      const degradedEvents: boolean[] = [];
      const unsub = subscribeLiveConnectionDegraded((flag) => degradedEvents.push(flag));

      await expect(samaanApi.checkMode({ retries: 0 })).resolves.toBe('api');
      setLiveSessionEstablished(true);
      expect(isLiveSessionEstablished()).toBe(true);

      phase = 'fail';
      await expect(samaanApi.importListProfiles()).rejects.toMatchObject({
        code: 'LIVE_API_TEMPORARILY_UNREACHABLE',
      });
      expect(getActiveBackendMode()).toBe('api');
      expect(isLiveConnectionDegraded()).toBe(true);

      await expect(samaanApi.checkMode({ retries: 0 })).resolves.toBe('api');
      expect(getActiveBackendMode()).toBe('api');
      expect(isLiveConnectionDegraded()).toBe(true);

      phase = 'recover';
      await expect(samaanApi.checkMode({ retries: 0 })).resolves.toBe('api');
      expect(isLiveConnectionDegraded()).toBe(false);
      expect(degradedEvents).toEqual([true, false]);

      phase = 'logout';
      await samaanApi.logout();
      expect(isLiveSessionEstablished()).toBe(false);
      expect(isLiveConnectionDegraded()).toBe(false);
      unsub();
    } finally {
      setLiveSessionEstablished(false);
    }
  });
});
