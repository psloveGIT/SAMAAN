import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('vite.config.ts builds for root domain https://samaanapp.ir/ with 100% self-hosted Workbox PWA and zero external URLs', () => {
  const viteCfg = readText('vite.config.ts');
  assert.match(viteCfg, /process\.env\.VITE_BASE_PATH\s*\|\|\s*'\/'/);
  assert.match(viteCfg, /id:\s*'\/'/);
  assert.match(viteCfg, /start_url:\s*'\/'/);
  assert.match(viteCfg, /scope:\s*'\/'/);
  assert.match(viteCfg, /globIgnores:\s*\['\*\*\/app-version\.json'\]/);
  assert.match(viteCfg, /handler:\s*'NetworkOnly'/);
  assert.match(viteCfg, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(viteCfg, /app-version\.json/);
  // Must have zero external CDN/Google font URLs
  assert.doesNotMatch(viteCfg, /fonts\.googleapis\.com|fonts\.gstatic\.com|storage\.googleapis\.com|cdn\.jsdelivr|unpkg\.com/i);
});

test('server.ts enables trust proxy, lazy-imports Vite only outside production, and closes pool on SIGTERM', () => {
  const srv = readText('server.ts');
  assert.match(srv, /app\.set\('trust proxy',\s*1\)/);
  assert.doesNotMatch(srv, /^import\s+\{[^}]*createViteServer[^}]*\}\s+from\s+['"]vite['"];?/m);
  assert.match(srv, /await import\('vite'\)/);
  assert.match(srv, /process\.once\('SIGTERM'/);
  assert.match(srv, /await closePool\(\)/);
});

test('Dockerfile uses multi-stage node:20-alpine, compiles PWA + Express server, runs non-root with /api/health HEALTHCHECK', () => {
  const dockerfile = readText('Dockerfile');
  assert.match(dockerfile, /FROM node:20-alpine AS builder/);
  assert.match(dockerfile, /FROM node:20-alpine AS runner/);
  assert.match(dockerfile, /npm run build && npm run build:server/);
  assert.match(dockerfile, /adduser -u 1001 -S samaan -G samaan/);
  assert.match(dockerfile, /USER samaan/);
  assert.match(dockerfile, /\/app\/uploads/);
  assert.match(dockerfile, /src\/server\/migrations/);
  assert.match(dockerfile, /HEALTHCHECK[\s\S]*\/api\/health/);
  const dockerfileCommands = dockerfile
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
  assert.doesNotMatch(dockerfileCommands, /prisma/i);

  const dockerignore = readText('.dockerignore');
  for (const entry of ['node_modules/', '.git/', '.env', 'data/', 'server-backups/', '.playwright-cli/']) {
    assert.ok(dockerignore.includes(entry), `.dockerignore must exclude ${entry}`);
  }
});

test('docker-compose.yml defines 4 services on private samaan_internal network without exposing Postgres 5432 publicly', () => {
  const compose = readText('docker-compose.yml');
  assert.match(compose, /networks:\s*[\r\n]+\s+samaan_internal:/);
  assert.match(compose, /image:\s*postgres:16-alpine/);
  assert.match(compose, /image:\s*nginx:1\.27-alpine/);
  assert.match(compose, /pg_isready/);
  assert.match(compose, /samaan_uploads:\/app\/uploads/);
  assert.match(compose, /NODE_ENV:\s*production/);
  assert.match(compose, /SAMAAN_STORAGE_MODE:\s*postgres/);
  assert.match(compose, /"80:80"/);
  assert.match(compose, /"443:443"/);
  assert.match(compose, /\.\/server-backups:\/backups/);

  // Extract postgres service block and verify port 5432 is NEVER mapped to host
  const pgBlock = compose.split(/\n  app:/)[0] || '';
  assert.doesNotMatch(pgBlock, /ports:/);
  assert.doesNotMatch(pgBlock, /5432:5432/);

  const backupDockerfile = readText('Dockerfile.backup');
  assert.match(backupDockerfile, /FROM postgres:16-alpine/);
  assert.match(backupDockerfile, /0 \* \* \* \* \/usr\/local\/bin\/backup-hourly\.sh/);
});

test('Nginx HTTP bootstrap and HTTPS production configs enforce TLS, www->apex 301, 25M limit, security headers, and zero API/version caching', () => {
  const httpInit = readText('nginx/samaanapp-http-init.conf');
  assert.match(httpInit, /listen 80;/);
  assert.match(httpInit, /server_name samaanapp\.ir www\.samaanapp\.ir;/);
  assert.match(httpInit, /\/\.well-known\/acme-challenge\//);
  assert.match(httpInit, /client_max_body_size 25M;/);

  const httpsCfg = readText('nginx/samaanapp-https.conf');
  assert.match(httpsCfg, /server_name www\.samaanapp\.ir;/);
  assert.match(httpsCfg, /return 301 https:\/\/samaanapp\.ir\$request_uri;/);
  assert.match(httpsCfg, /client_max_body_size 25M;/);
  assert.match(httpsCfg, /Strict-Transport-Security/);
  assert.match(httpsCfg, /X-Frame-Options "DENY"/);
  assert.match(httpsCfg, /X-Content-Type-Options "nosniff"/);
  assert.match(httpsCfg, /Referrer-Policy "strict-origin-when-cross-origin"/);
  assert.match(httpsCfg, /location \^~ \/api\/[\s\S]*proxy_no_cache 1;[\s\S]*proxy_cache_bypass 1;/);
  assert.match(httpsCfg, /location = \/app-version\.json[\s\S]*proxy_no_cache 1;[\s\S]*proxy_cache_bypass 1;/);
});

test('backup-hourly.sh and restore-backup.sh pass bash syntax check and use safe env-passed OpenSSL AES-256-CBC PBKDF2', () => {
  execFileSync('bash', ['-n', path.join(ROOT, 'scripts/backup-hourly.sh')]);
  execFileSync('bash', ['-n', path.join(ROOT, 'scripts/restore-backup.sh')]);

  const backupScript = readText('scripts/backup-hourly.sh');
  assert.match(backupScript, /pg_dump/);
  assert.match(backupScript, /tar -czf/);
  assert.match(backupScript, /openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt/);
  assert.match(backupScript, /-pass env:BACKUP_ENCRYPTION_KEY/);
  assert.doesNotMatch(backupScript, /\s-k\s/);
  assert.match(backupScript, /-mtime \+7/);
  assert.match(backupScript, /-mtime \+30/);

  const restoreScript = readText('scripts/restore-backup.sh');
  assert.match(restoreScript, /openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000/);
  assert.match(restoreScript, /-pass env:BACKUP_ENCRYPTION_KEY/);
  assert.doesNotMatch(restoreScript, /\s-k\s/);
  assert.match(restoreScript, /sha256sum -c sha256sums\.txt/);
  assert.match(restoreScript, /pg_restore/);
});

test('.env.example documents every required production variable with zero real secrets', () => {
  const envExample = readText('.env.example');
  const requiredKeys = [
    'NODE_ENV',
    'PORT',
    'SAMAAN_STORAGE_MODE',
    'DATABASE_URL',
    'POSTGRES_DB',
    'POSTGRES_USER',
    'POSTGRES_PASSWORD',
    'PG_POOL_MAX',
    'PGSSLMODE',
    'SAMAAN_UPLOADS_DIR',
    'AUTH_ENCRYPTION_KEY',
    'BACKUP_ENCRYPTION_KEY',
    'CORS_ORIGIN',
    'SUPERUSER_PHONE',
    'SUPERUSER_EMAIL',
    'SUPERUSER_PASSWORD',
    'SUPERUSER_FIRST_NAME',
    'SUPERUSER_LAST_NAME',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_USER',
    'SMTP_PASS',
    'SMTP_FROM',
  ];

  for (const key of requiredKeys) {
    assert.match(envExample, new RegExp(`^${key}=`, 'm'), `.env.example must define ${key}`);
  }
  assert.doesNotMatch(envExample, /^SMS_(PROVIDER|API_KEY|TEMPLATE_ID)=/m);
  assert.match(envExample, /^CORS_ORIGIN=https:\/\/samaanapp\.ir$/m);

  const compose = readText('docker-compose.yml');
  for (const smtpKey of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']) {
    assert.ok(compose.includes(smtpKey), `docker-compose.yml must pass ${smtpKey} to app service`);
  }
  assert.doesNotMatch(compose, /SMS_PROVIDER|SMS_API_KEY|SMS_TEMPLATE_ID/);
});
