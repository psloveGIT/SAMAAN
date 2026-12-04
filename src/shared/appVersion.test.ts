import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { APP_BUILD_ID, APP_CHANGELOG, APP_RELEASED_AT, APP_VERSION } from './appVersion.ts';

test('Version 2.28.0 parity across package.json, appVersion.ts, and public/app-version.json + zero @google/genai dependency', () => {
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

  assert.equal(APP_VERSION, '2.28.0');
  assert.equal(pkg.version, '2.28.0');
  assert.equal(pub.version, '2.28.0');
  assert.equal(pub.buildId, APP_BUILD_ID);
  assert.equal(pub.releasedAt, APP_RELEASED_AT);
  assert.equal(APP_CHANGELOG[0].version, '2.28.0');
  assert.equal(pub.latestRelease.version, '2.28.0');
  assert.equal(pub.changelog[0].version, '2.28.0');

  assert.ok(APP_CHANGELOG[0].changesFa.length >= 5);
  assert.ok(APP_CHANGELOG[0].changesEn.length >= 5);
  assert.ok(pub.latestRelease.changesFa.some((c) => c.includes('Mistral AI')));
  assert.ok(pub.latestRelease.changesEn.some((c) => c.includes('Mistral AI')));

  // Ensure unused @google/genai dependency is completely removed
  assert.equal(pkg.dependencies?.['@google/genai'], undefined);
  assert.equal(pkg.devDependencies?.['@google/genai'], undefined);
});
