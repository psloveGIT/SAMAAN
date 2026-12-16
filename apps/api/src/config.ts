import { z } from 'zod';

const RawEnvSchema = z.object({
  DB_DRIVER: z.enum(['pglite', 'postgres']).optional(),
  PGLITE_DATA_DIR: z.string().trim().min(1).optional(),
  DATABASE_URL: z.string().trim().min(1).optional(),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_VERSION: z.string().trim().min(1).default('0.2.0-phase1'),
  AUTH_SECRET: z.string().trim().min(16).optional(),
  AUTH_VERIFICATION_MODE: z.enum(['none', 'email_otp', 'sms_otp']).default('none'),
  AUTH_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(12),
  AUTH_REMEMBER_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  AUTH_OFFLINE_PIN_DAYS: z.coerce.number().int().min(1).max(30).default(14),
  AUTH_CHECK_EMAIL_MX: z.enum(['true', 'false']).default('false'),
});

export interface ApiConfig {
  dbDriver: 'pglite' | 'postgres';
  pgliteDataDir: string;
  databaseUrl?: string;
  host: string;
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  appVersion: string;
  authSecret: string;
  authVerificationMode: 'none' | 'email_otp' | 'sms_otp';
  sessionTtlHours: number;
  rememberTtlDays: number;
  offlinePinDays: number;
  authCheckEmailMx: boolean;
}

const DEV_FALLBACK_AUTH_SECRET = 'samaan-dev-only-secret-change-in-production-64chars-min';

export function loadConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const parsed = RawEnvSchema.parse(env);

  const inferredDriver: 'pglite' | 'postgres' =
    parsed.DB_DRIVER ?? (parsed.DATABASE_URL?.startsWith('postgres') ? 'postgres' : 'pglite');

  if (inferredDriver === 'postgres' && !parsed.DATABASE_URL) {
    throw new Error('DATABASE_URL is required when DB_DRIVER is postgres');
  }

  if (parsed.NODE_ENV === 'production' && !parsed.AUTH_SECRET) {
    throw new Error('AUTH_SECRET (minimum 16 chars) is required in production');
  }

  return {
    dbDriver: inferredDriver,
    pgliteDataDir: parsed.PGLITE_DATA_DIR ?? './.pglite/samaan',
    databaseUrl: parsed.DATABASE_URL,
    host: parsed.HOST,
    port: parsed.PORT,
    nodeEnv: parsed.NODE_ENV,
    appVersion: parsed.APP_VERSION,
    authSecret: parsed.AUTH_SECRET ?? DEV_FALLBACK_AUTH_SECRET,
    authVerificationMode: parsed.AUTH_VERIFICATION_MODE,
    sessionTtlHours: parsed.AUTH_SESSION_TTL_HOURS,
    rememberTtlDays: parsed.AUTH_REMEMBER_TTL_DAYS,
    offlinePinDays: parsed.AUTH_OFFLINE_PIN_DAYS,
    authCheckEmailMx: parsed.AUTH_CHECK_EMAIL_MX === 'true',
  };
}
