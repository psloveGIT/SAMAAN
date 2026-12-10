import { FEATURE_MODULES, FEATURE_PRESETS, TEHRAN_TZ, tehranToday } from '@samaan/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { DbHandle } from './db/client.js';

export interface BuildAppOptions {
  db: DbHandle;
  version: string;
  logger?: boolean;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  app.get('/api/v1/health', async (_request, reply) => {
    const dbPing = await options.db.ping();
    const status = dbPing.ok ? 'ok' : 'degraded';

    return reply.status(dbPing.ok ? 200 : 503).send({
      status,
      service: 'samaan-api',
      version: options.version,
      time: new Date().toISOString(),
      timezone: TEHRAN_TZ,
      tehranDate: tehranToday(),
      db: {
        driver: options.db.driver,
        ok: dbPing.ok,
        serverVersion: dbPing.serverVersion,
      },
    });
  });

  app.get('/api/v1/meta/modules', async () => {
    return {
      presets: Object.keys(FEATURE_PRESETS),
      modules: FEATURE_MODULES,
    };
  });

  return app;
}
