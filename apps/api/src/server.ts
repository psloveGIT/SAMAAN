import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/client.js';
import { ensureSchema } from './db/migrate.js';
import { seedDevDatabase } from './db/seed.js';

try {
  process.loadEnvFile('.env');
} catch {
  // .env is optional; defaults run embedded PGlite cleanly
}

const config = loadConfig(process.env);
const db = await createDb({
  driver: config.dbDriver,
  pgliteDataDir: config.pgliteDataDir,
  databaseUrl: config.databaseUrl,
});

await ensureSchema(db);
if (config.nodeEnv === 'development' && config.dbDriver === 'pglite') {
  await seedDevDatabase(db);
}

const app = buildApp({
  db,
  version: config.appVersion,
  config,
  logger: config.nodeEnv !== 'test',
});

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};

process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});

await app.listen({ host: config.host, port: config.port });
