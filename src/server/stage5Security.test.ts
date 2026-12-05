import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Response } from 'express';
import {
  requireRole,
  requireSuperuser,
  type AuthedRequest,
} from './auth.ts';
import {
  getEmailServiceStatus,
  sendDeveloperNotificationEmail,
} from './emailService.ts';
import { redactServerSecrets } from './securityGuard.ts';
import { getZaiPublicStatus } from './zaiService.ts';

const ROOT = process.cwd();

function walkServerTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkServerTsFiles(full));
    else if (full.endsWith('.ts') && !full.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

function makeMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

test('Stage 5 Env Audit: every server env var (including DEVELOPER_NOTIFY_EMAIL) is forwarded in docker-compose.yml and documented in .env.example', () => {
  const serverFiles = [path.join(ROOT, 'server.ts'), ...walkServerTsFiles(path.join(ROOT, 'src', 'server'))];
  const referencedEnvKeys = new Set<string>();

  for (const file of serverFiles) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:process\.env|env)(?:\.([A-Z][A-Z0-9_]{2,})|\[['"]([A-Z][A-Z0-9_]{2,})['"]\])/g)) {
      const key = m[1] || m[2];
      if (key) referencedEnvKeys.add(key);
    }
  }

  // Dev-only Vite HMR toggle is intentionally excluded from production docker-compose & .env.example
  referencedEnvKeys.delete('DISABLE_HMR');

  const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  const dockerCompose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');

  // Extract `app:` service block from docker-compose.yml
  const appBlockMatch = dockerCompose.match(/\n  app:[\s\S]*?\n  nginx:/);
  assert.ok(appBlockMatch, 'docker-compose.yml must contain an app service block');
  const appBlock = appBlockMatch[0];

  assert.ok(referencedEnvKeys.has('DEVELOPER_NOTIFY_EMAIL'), 'server must read DEVELOPER_NOTIFY_EMAIL');

  for (const key of referencedEnvKeys) {
    assert.ok(
      new RegExp(`^${key}=`, 'm').test(envExample),
      `.env.example is missing required/optional documentation for ${key}`,
    );
    assert.ok(
      new RegExp(`\\b${key}:`, 'm').test(appBlock),
      `docker-compose.yml app.environment is missing explicit forwarding for ${key}`,
    );
  }

  // Optional operational keys must have safe empty/non-failing defaults so startup never fails when unset
  for (const optKey of [
    'DEVELOPER_NOTIFY_EMAIL',
    'RESEND_API_KEY',
    'MAIL_FROM',
    'SMTP_HOST',
    'SMTP_USER',
    'SMTP_PASS',
    'SMTP_FROM',
    'SMTP_FROM_EMAIL',
    'SMTP_FROM_NAME',
    'ZAI_API_KEY',
  ]) {
    assert.ok(
      appBlock.includes(`${optKey}: \${${optKey}:-}`),
      `Optional variable ${optKey} in docker-compose.yml must use safe empty default \${${optKey}:-}`,
    );
  }
});

test('Optional DEVELOPER_NOTIFY_EMAIL integrates cleanly with SMTP pipeline and never uses hardcoded fallback or exposes credentials', async () => {
  const serverSource = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  assert.doesNotMatch(
    serverSource,
    /DEVELOPER_NOTIFY_EMAIL\s*\|\|\s*['"][^'"]+@[^'"]+['"]/,
    'server.ts must not hardcode a personal fallback email for DEVELOPER_NOTIFY_EMAIL',
  );

  // 1. Empty / unset DEVELOPER_NOTIFY_EMAIL skips safely without error
  const skipped = await sendDeveloperNotificationEmail(
    { subject: 'Test Alert', text: 'Body' },
    { env: { SMTP_HOST: 'mail.example.com', SMTP_USER: 'u@example.com', SMTP_PASS: 'super-secret-smtp-pass' } },
  );
  assert.equal(skipped.sent, false);
  assert.equal(skipped.mode, 'skipped_no_recipient');
  assert.equal(skipped.recipientConfigured, false);

  // 2. Invalid DEVELOPER_NOTIFY_EMAIL is rejected safely
  const invalid = await sendDeveloperNotificationEmail(
    { subject: 'Test Alert', text: 'Body' },
    { env: { DEVELOPER_NOTIFY_EMAIL: 'not-an-email' } },
  );
  assert.equal(invalid.sent, false);
  assert.equal(invalid.mode, 'invalid_recipient');

  // 3. Valid DEVELOPER_NOTIFY_EMAIL with unconfigured SMTP defers safely
  const unconfigured = await sendDeveloperNotificationEmail(
    { subject: 'Test Alert', text: 'Body' },
    { env: { DEVELOPER_NOTIFY_EMAIL: 'ops@samaanapp.ir' } },
  );
  assert.equal(unconfigured.sent, false);
  assert.equal(unconfigured.mode, 'unconfigured');
  assert.equal(unconfigured.recipientConfigured, true);

  // 4. Valid DEVELOPER_NOTIFY_EMAIL + configured SMTP delivers via existing SMTP pipeline without exposing SMTP_PASS
  let capturedMail: Record<string, unknown> | null = null;
  const mockEnv: NodeJS.ProcessEnv = {
    DEVELOPER_NOTIFY_EMAIL: 'ops@samaanapp.ir',
    SMTP_HOST: 'mail.samaanapp.ir',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'admin@samaanapp.ir',
    SMTP_PASS: 'SUPER_SECRET_SMTP_PASS_999',
    SMTP_FROM: 'SAMAAN <admin@samaanapp.ir>',
  };
  const delivered = await sendDeveloperNotificationEmail(
    {
      subject: '[SAMAAN Error Report] Smoke Test',
      text: 'Diagnostic body with <script>alert(1)</script>',
      attachments: [{ fileName: '../bad/name.txt', dataBase64: Buffer.from('hello').toString('base64') }],
    },
    {
      env: mockEnv,
      transporterOverride: {
        async sendMail(opts: Record<string, unknown>) {
          capturedMail = opts;
          return { messageId: 'smtp-msg-123' } as never;
        },
      },
    },
  );
  assert.equal(delivered.sent, true);
  assert.equal(delivered.mode, 'smtp');
  assert.equal(delivered.messageId, 'smtp-msg-123');
  assert.ok(capturedMail);
  assert.equal(capturedMail['to'], 'ops@samaanapp.ir');
  assert.equal(capturedMail['from'], 'SAMAAN <admin@samaanapp.ir>');
  assert.ok(String(capturedMail['html']).includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.equal(JSON.stringify(delivered).includes('SUPER_SECRET_SMTP_PASS_999'), false);
});

test('Server status payloads and secret redaction never expose ZAI_API_KEY, SMTP_PASS, JWT_SECRET, or DATABASE_URL', () => {
  const secretEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    ZAI_API_KEY: 'zai_live_secret_token_ABC123456',
    SMTP_HOST: 'mail.samaanapp.ir',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'admin@samaanapp.ir',
    SMTP_PASS: 'smtp_secret_password_XYZ789',
    JWT_SECRET: 'jwt_signing_secret_987654321',
    DATABASE_URL: 'postgres://samaan:pg_secret_pass_555@postgres:5432/samaan',
    AUTH_ENCRYPTION_KEY: 'auth_aes_gcm_master_key_32bytes_long',
    DEVELOPER_NOTIFY_EMAIL: 'dev@samaanapp.ir',
  };

  const emailStatusJson = JSON.stringify(getEmailServiceStatus(secretEnv));
  const aiStatusJson = JSON.stringify(getZaiPublicStatus(secretEnv));

  for (const forbidden of [
    'zai_live_secret_token_ABC123456',
    'smtp_secret_password_XYZ789',
    'jwt_signing_secret_987654321',
    'pg_secret_pass_555',
    'postgres://samaan:',
    'auth_aes_gcm_master_key_32bytes_long',
  ]) {
    assert.equal(emailStatusJson.includes(forbidden), false, `email status leaked ${forbidden}`);
    assert.equal(aiStatusJson.includes(forbidden), false, `AI status leaked ${forbidden}`);
  }
  assert.equal(getEmailServiceStatus(secretEnv).developerNotifyConfigured, true);

  const rawError = new Error(
    'Failed connecting to postgres://samaan:pg_secret_pass_555@postgres:5432/samaan with Bearer zai_live_secret_token_ABC123456 and smtp_secret_password_XYZ789 and jwt_signing_secret_987654321',
  );
  const redacted = redactServerSecrets(rawError, secretEnv);
  assert.equal(redacted.includes('pg_secret_pass_555'), false);
  assert.equal(redacted.includes('zai_live_secret_token_ABC123456'), false);
  assert.equal(redacted.includes('smtp_secret_password_XYZ789'), false);
  assert.equal(redacted.includes('jwt_signing_secret_987654321'), false);
  assert.ok(redacted.includes('[REDACTED]'));
});

test('RBAC middleware (requireSuperuser & requireRole) enforces authentication, approval status, role checks, and project isolation', () => {
  // 1. requireSuperuser rejects unauthenticated -> 401
  {
    const req = { headers: {} } as AuthedRequest;
    const { res, getStatus } = makeMockRes();
    let calledNext = false;
    requireSuperuser(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, false);
    assert.equal(getStatus(), 401);
  }

  // 2. requireSuperuser rejects non-approved superuser -> 401
  {
    const req = {
      headers: {},
      user: { role: 'SUPERUSER', status: 'PENDING' },
      currentUser: { role: 'admin' },
    } as unknown as AuthedRequest;
    const { res, getStatus } = makeMockRes();
    let calledNext = false;
    requireSuperuser(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, false);
    assert.equal(getStatus(), 401);
  }

  // 3. requireSuperuser rejects regular approved user -> 403
  {
    const req = {
      headers: {},
      user: { role: 'USER', status: 'APPROVED' },
      currentUser: { role: 'operator' },
    } as unknown as AuthedRequest;
    const { res, getStatus } = makeMockRes();
    let calledNext = false;
    requireSuperuser(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, false);
    assert.equal(getStatus(), 403);
  }

  // 4. requireSuperuser allows approved SUPERUSER -> next()
  {
    const req = {
      headers: {},
      user: { role: 'SUPERUSER', status: 'APPROVED' },
      currentUser: { role: 'admin' },
    } as unknown as AuthedRequest;
    const { res } = makeMockRes();
    let calledNext = false;
    requireSuperuser(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, true);
  }

  // 5. requireRole blocks cross-project access (projectAccessDenied = true) -> 403
  {
    const mw = requireRole(['admin', 'operator', 'viewer']);
    const req = {
      headers: {},
      user: { role: 'USER', status: 'APPROVED' },
      currentUser: { role: 'operator' },
      projectAccessDenied: true,
    } as unknown as AuthedRequest;
    const { res, getStatus } = makeMockRes();
    let calledNext = false;
    mw(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, false);
    assert.equal(getStatus(), 403);
  }

  // 6. requireRole blocks viewer on operator-only mutation/AI route -> 403
  {
    const mw = requireRole(['admin', 'operator']);
    const req = {
      headers: {},
      user: { role: 'USER', status: 'APPROVED' },
      currentUser: { role: 'viewer' },
      projectAccessDenied: false,
    } as unknown as AuthedRequest;
    const { res, getStatus } = makeMockRes();
    let calledNext = false;
    mw(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, false);
    assert.equal(getStatus(), 403);
  }
});

test('server.ts protects every /api/admin/*, /api/ai/*, GET /api/error-reports, and POST /api/employer-requests route with RBAC & rate limiting', () => {
  const srv = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');

  const adminRoutes = [
    /app\.get\('\/api\/admin\/users',\s*requireSuperuser/,
    /app\.patch\('\/api\/admin\/users\/:id\/access',\s*requireSuperuser/,
    /app\.delete\('\/api\/admin\/users\/:id',\s*requireSuperuser/,
    /app\.get\('\/api\/admin\/email\/status',\s*requireSuperuser/,
    /app\.post\('\/api\/admin\/email\/test',\s*requireSuperuser,\s*otpIpLimiter/,
    /app\.get\('\/api\/admin\/ai\/status',\s*requireSuperuser/,
    /app\.post\('\/api\/admin\/ai\/test',\s*requireSuperuser,\s*otpIpLimiter/,
    /app\.get\('\/api\/error-reports',\s*requireSuperuser/,
  ];
  for (const pattern of adminRoutes) {
    assert.match(srv, pattern, `Expected RBAC Superuser guard matching ${pattern}`);
  }

  const aiRoutes = [
    /app\.post\('\/api\/ai\/text-to-fields',\s*requireRole\(\['admin',\s*'operator'\]\),\s*aiIpLimiter/,
    /app\.post\('\/api\/ai\/extract-equipment',\s*requireRole\(\['admin',\s*'operator'\]\),\s*aiIpLimiter/,
    /app\.post\('\/api\/ai\/assistant',\s*requireRole\(\['admin',\s*'operator',\s*'viewer'\]\),\s*aiIpLimiter/,
    /app\.post\('\/api\/ai\/analyze-warehouse',\s*requireRole\(\['admin',\s*'operator',\s*'viewer'\]\),\s*aiIpLimiter/,
    /app\.post\('\/api\/ai\/classify-item',\s*requireRole\(\['admin',\s*'operator'\]\),\s*aiIpLimiter/,
    /app\.post\(\s*'\/api\/ai\/visual-search',\s*requireRole\(\['admin',\s*'operator',\s*'viewer'\]\),\s*aiIpLimiter/,
  ];
  for (const pattern of aiRoutes) {
    assert.match(srv, pattern, `Expected RBAC + rate limiter on AI route matching ${pattern}`);
  }

  assert.match(
    srv,
    /app\.post\('\/api\/employer-requests',\s*requireRole\(\['admin',\s*'operator',\s*'viewer'\]\),\s*reportIpLimiter/,
  );
});
