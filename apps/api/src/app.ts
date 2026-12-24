import { FEATURE_MODULES, FEATURE_PRESETS, TEHRAN_TZ, tehranToday } from '@samaan/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { createSecurityGuards } from './auth/context.js';
import { type PasswordHasher, scryptHasher } from './auth/password.js';
import { SlidingWindowRateLimiter } from './auth/rateLimit.js';
import { type ApiConfig, loadConfig } from './config.js';
import type { DbHandle } from './db/client.js';
import { registerAdminRoutes } from './routes/admin.js';
import { type OtpDispatcher, registerAuthRoutes } from './routes/auth.js';
import { registerControlRoutes } from './routes/control.js';
import { registerImportRoutes } from './routes/imports.js';
import { registerOperationRoutes } from './routes/operations.js';
import { registerSyncRoutes } from './routes/sync.js';
import { registerTenancyRoutes } from './routes/tenancy.js';

export interface BuildAppOptions {
  db: DbHandle;
  version: string;
  logger?: boolean;
  config?: Partial<ApiConfig>;
  hasher?: PasswordHasher;
  otpDispatcher?: OtpDispatcher;
  rateLimitEnabled?: boolean;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const baseConfig = loadConfig({});
  const config: ApiConfig = {
    ...baseConfig,
    ...options.config,
    appVersion: options.version,
  };

  const app = Fastify({
    logger: options.logger ?? false,
  });

  // Security headers (strict zero-external-origin CSP + anti-sniff + frame protection)
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    reply.header(
      'content-security-policy',
      "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    );
    return payload;
  });

  const guards = createSecurityGuards(options.db, config);
  const hasher = options.hasher ?? scryptHasher;
  const rateLimiter = new SlidingWindowRateLimiter();

  // Silence default browser /favicon.ico probes when hitting API origin directly
  app.get('/favicon.ico', async (_request, reply) => reply.status(204).send());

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

  registerAuthRoutes(app, {
    db: options.db,
    config,
    guards,
    hasher,
    rateLimiter,
    rateLimitEnabled: options.rateLimitEnabled ?? true,
    otpDispatcher: options.otpDispatcher,
  });

  registerTenancyRoutes(app, {
    db: options.db,
    guards,
  });

  registerAdminRoutes(app, {
    db: options.db,
    config,
    guards,
  });

  registerImportRoutes(app, {
    db: options.db,
    guards,
  });

  registerOperationRoutes(app, {
    db: options.db,
    guards,
  });

  registerControlRoutes(app, {
    db: options.db,
    guards,
  });

  registerSyncRoutes(app, {
    db: options.db,
    guards,
  });

  return app;
}
