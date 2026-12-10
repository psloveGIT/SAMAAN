import { defineConfig } from 'drizzle-kit';

try {
  process.loadEnvFile('.env');
} catch {
  // .env is optional for local PGlite development
}

const databaseUrl = process.env.DATABASE_URL?.trim();
const explicitDriver = process.env.DB_DRIVER?.trim().toLowerCase();
const usePostgres =
  explicitDriver === 'postgres' ||
  (!explicitDriver && Boolean(databaseUrl?.startsWith('postgres')));

export default defineConfig(
  usePostgres && databaseUrl
    ? {
        dialect: 'postgresql',
        schema: './src/db/schema.ts',
        out: './drizzle',
        dbCredentials: {
          url: databaseUrl,
        },
      }
    : {
        dialect: 'postgresql',
        driver: 'pglite',
        schema: './src/db/schema.ts',
        out: './drizzle',
        dbCredentials: {
          url: process.env.PGLITE_DATA_DIR?.trim() || './.pglite/samaan',
        },
      },
);
