import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APP_BUILD_ID, APP_CHANGELOG, APP_RELEASED_AT, APP_VERSION } from './appVersion.ts';

test('Version 2.29.0 parity across package.json, appVersion.ts, and public/app-version.json + Z.AI/Docker/Stage 5 guardrails', () => {
  const root = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    version: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const pub = JSON.parse(fs.readFileSync(path.join(root, 'public', 'app-version.json'), 'utf8')) as {
    version: string;
    buildId: string;
    releasedAt: string;
    latestRelease: {
      version: string;
      changesFa: string[];
      changesEn: string[];
    };
    changelog: Array<{ version: string }>;
  };

  assert.equal(APP_VERSION, '2.29.0');
  assert.equal(pkg.version, '2.29.0');
  assert.equal(pub.version, '2.29.0');
  assert.equal(pub.buildId, APP_BUILD_ID);
  assert.equal(pub.releasedAt, APP_RELEASED_AT);
  assert.equal(APP_CHANGELOG[0].version, '2.29.0');
  assert.equal(pub.latestRelease.version, '2.29.0');
  assert.equal(pub.changelog[0].version, '2.29.0');

  assert.ok(APP_CHANGELOG[0].changesFa.length >= 5);
  assert.ok(APP_CHANGELOG[0].changesEn.length >= 5);
  assert.ok(pub.latestRelease.changesFa.some((c) => c.includes('DEVELOPER_NOTIFY_EMAIL')));
  assert.ok(pub.latestRelease.changesEn.some((c) => c.includes('DEVELOPER_NOTIFY_EMAIL')));

  // Ensure unused @google/genai dependency is completely removed and pdfjs-dist is present
  assert.equal(pkg.dependencies?.['@google/genai'], undefined);
  assert.equal(pkg.devDependencies?.['@google/genai'], undefined);
  assert.ok(pkg.dependencies?.['pdfjs-dist']);

  // Verify env & docker hardening for Z.AI, DEVELOPER_NOTIFY_EMAIL, and zero Mistral/Voice leftovers
  const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  assert.ok(envExample.includes('ZAI_API_KEY'));
  assert.ok(envExample.includes('ZAI_BASE_URL'));
  assert.ok(envExample.includes('ZAI_CHAT_MODEL'));
  assert.ok(envExample.includes('ZAI_VISION_MODEL'));
  assert.ok(envExample.includes('ZAI_FALLBACK_CHAT_MODELS'));
  assert.ok(envExample.includes('DEVELOPER_NOTIFY_EMAIL'));
  assert.ok(envExample.includes('SMTP_FROM_EMAIL'));
  assert.ok(envExample.includes('SMTP_FROM_NAME'));
  assert.equal(envExample.includes('MISTRAL_'), false);

  const dockerCompose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
  assert.ok(
    dockerCompose.includes('--dns-result-order=ipv4first --no-network-family-autoselection'),
  );
  assert.ok(dockerCompose.includes('ZAI_API_KEY: ${ZAI_API_KEY:-}'));
  assert.ok(dockerCompose.includes('ZAI_BASE_URL: ${ZAI_BASE_URL:-https://api.z.ai/api/paas/v4}'));
  assert.ok(dockerCompose.includes('ZAI_CHAT_MODEL: ${ZAI_CHAT_MODEL:-glm-4.6v-flash}'));
  assert.ok(dockerCompose.includes('ZAI_VISION_MODEL: ${ZAI_VISION_MODEL:-glm-4.6v-flash}'));
  assert.ok(
    dockerCompose.includes('ZAI_FALLBACK_CHAT_MODELS: ${ZAI_FALLBACK_CHAT_MODELS:-glm-4.7-flash,glm-4.5-flash}'),
  );
  assert.ok(dockerCompose.includes('DEVELOPER_NOTIFY_EMAIL: ${DEVELOPER_NOTIFY_EMAIL:-}'));
  assert.equal(dockerCompose.includes('MISTRAL_'), false);

  // Verify scanned PDF renderer loads pdfjs-dist dynamically with locally Vite-bundled worker and zero CDN URLs
  const pdfRenderer = fs.readFileSync(path.join(root, 'src', 'lib', 'pdfToImages.ts'), 'utf8');
  assert.match(pdfRenderer, /import\(['"]pdfjs-dist['"]\)/);
  assert.match(pdfRenderer, /import\(['"]pdfjs-dist\/build\/pdf\.worker\.min\.mjs\?url['"]\)/);
  assert.doesNotMatch(pdfRenderer, /unpkg|jsdelivr|cdnjs|https?:\/\//i);
});
