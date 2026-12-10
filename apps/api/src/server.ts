import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/client.js';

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

const app = buildApp({
  db,
  version: config.appVersion,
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
