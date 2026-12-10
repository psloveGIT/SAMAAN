import { z } from 'zod';

const RawEnvSchema = z.object({
  DB_DRIVER: z.enum(['pglite', 'postgres']).optional(),
  PGLITE_DATA_DIR: z.string().trim().min(1).optional(),
  DATABASE_URL: z.string().trim().min(1).optional(),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_VERSION: z.string().trim().min(1).default('0.1.0-phase0'),
});

export interface ApiConfig {
  dbDriver: 'pglite' | 'postgres';
  pgliteDataDir: string;
  databaseUrl?: string;
  host: string;
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  appVersion: string;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  const parsed = RawEnvSchema.parse(env);

  const inferredDriver: 'pglite' | 'postgres' =
    parsed.DB_DRIVER ?? (parsed.DATABASE_URL?.startsWith('postgres') ? 'postgres' : 'pglite');

  if (inferredDriver === 'postgres' && !parsed.DATABASE_URL) {
    throw new Error('DATABASE_URL is required when DB_DRIVER is postgres');
  }

  return {
    dbDriver: inferredDriver,
    pgliteDataDir: parsed.PGLITE_DATA_DIR ?? './.pglite/samaan',
    databaseUrl: parsed.DATABASE_URL,
    host: parsed.HOST,
    port: parsed.PORT,
    nodeEnv: parsed.NODE_ENV,
    appVersion: parsed.APP_VERSION,
  };
}
