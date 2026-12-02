import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  APP_BUILD_ID,
  APP_CHANGELOG,
  APP_VERSION,
  collectReleasesSince,
  evaluateAppUpdateState,
  filterAndSortChangelog,
  mergeChangelogs,
  resolveColdLaunchUpdatePolicy,
  type AppReleaseNote,
  type RemoteVersionPayload,
} from './appVersion.ts';

const SAMPLE_CHANGELOG: AppReleaseNote[] = [
  {
    version: '2.6.0',
    buildId: '2026.06.01-1',
    releasedAt: '2026-06-01',
    titleFa: 'نسخه ۲.۶',
    titleEn: 'Version 2.6',
    changesFa: ['تغییر جدید ۱', 'تغییر جدید ۲'],
    changesEn: ['New change 1', 'New change 2'],
  },
  {
    version: '2.5.0',
    buildId: '2026.05.20-1',
    releasedAt: '2026-05-20',
    titleFa: 'نسخه ۲.۵',
    titleEn: 'Version 2.5',
    changesFa: ['تصویر اقلام'],
    changesEn: ['Item photos'],
  },
  {
    version: '2.4.0',
    buildId: '2026.05.12-1',
    releasedAt: '2026-05-12',
    titleFa: 'نسخه ۲.۴',
    titleEn: 'Version 2.4',
    changesFa: ['بازگردانی سراسری'],
    changesEn: ['Universal undo'],
  },
];

test('evaluateAppUpdateState returns none on first visit when remote matches local', () => {
  const res = evaluateAppUpdateState({
    currentBuildId: APP_BUILD_ID,
    currentVersion: APP_VERSION,
    remotePayload: {
      version: APP_VERSION,
      buildId: APP_BUILD_ID,
      releasedAt: '2026-05-24',
      latestRelease: APP_CHANGELOG[0],
      changelog: APP_CHANGELOG,
    },
    swNeedRefresh: false,
    lastSeenBuildId: null,
    deferredBuildId: null,
  });
  assert.equal(res.mode, 'none');
  assert.equal(res.shouldShowFloatingToast, false);
  assert.equal(res.shouldShowQuietBadge, false);
});

test('evaluateAppUpdateState detects live remote update while app is open', () => {
  const remote: RemoteVersionPayload = {
    version: '2.6.0',
    buildId: '2026.06.01-1',
    releasedAt: '2026-06-01',
    latestRelease: SAMPLE_CHANGELOG[0],
    changelog: SAMPLE_CHANGELOG,
  };
  const res = evaluateAppUpdateState({
    currentBuildId: '2026.05.20-1',
    currentVersion: '2.5.0',
    remotePayload: remote,
    swNeedRefresh: false,
    lastSeenBuildId: '2026.05.20-1',
    deferredBuildId: null,
  });
  assert.equal(res.mode, 'live_update');
  assert.equal(res.targetVersion, '2.6.0');
  assert.equal(res.shouldShowFloatingToast, true);
  assert.equal(res.shouldShowQuietBadge, true);
  assert.equal(res.releases.length, 1);
  assert.equal(res.releases[0].version, '2.6.0');
});

test('evaluateAppUpdateState hides floating toast when user deferred current update', () => {
  const remote: RemoteVersionPayload = {
    version: '2.6.0',
    buildId: '2026.06.01-1',
    releasedAt: '2026-06-01',
    latestRelease: SAMPLE_CHANGELOG[0],
    changelog: SAMPLE_CHANGELOG,
  };
  const res = evaluateAppUpdateState({
    currentBuildId: '2026.05.20-1',
    currentVersion: '2.5.0',
    remotePayload: remote,
    deferredBuildId: '2026.06.01-1',
  });
  assert.equal(res.mode, 'live_update');
  assert.equal(res.isDeferred, true);
  assert.equal(res.shouldShowFloatingToast, false);
  assert.equal(res.shouldShowQuietBadge, true);
});

test('evaluateAppUpdateState detects update after closing and reopening app', () => {
  const res = evaluateAppUpdateState({
    currentBuildId: '2026.06.01-1',
    currentVersion: '2.6.0',
    remotePayload: null,
    swNeedRefresh: false,
    lastSeenBuildId: '2026.05.12-1',
    deferredBuildId: null,
    localChangelog: SAMPLE_CHANGELOG,
  });
  assert.equal(res.mode, 'reopen_whats_new');
  assert.equal(res.shouldShowFloatingToast, true);
  assert.equal(res.releases.length, 2);
  assert.deepEqual(
    res.releases.map((r) => r.version),
    ['2.6.0', '2.5.0'],
  );
});

test('evaluateAppUpdateState handles waiting service worker even without remote payload', () => {
  const res = evaluateAppUpdateState({
    currentBuildId: '2026.05.20-1',
    currentVersion: '2.5.0',
    remotePayload: null,
    swNeedRefresh: true,
    lastSeenBuildId: '2026.05.20-1',
  });
  assert.equal(res.mode, 'live_update');
  assert.equal(res.shouldShowFloatingToast, true);
  assert.equal(res.targetBuildId, '2026.05.20-1:sw');
});

test('collectReleasesSince returns latest entry if lastSeenBuildId is unknown', () => {
  const list = collectReleasesSince(SAMPLE_CHANGELOG, 'unknown-old-build');
  assert.equal(list.length, 3);
});

test('APP_CHANGELOG spans from v1.0.0 through current APP_VERSION and matches public/app-version.json', () => {
  assert.equal(APP_CHANGELOG[0].version, APP_VERSION);
  assert.equal(APP_CHANGELOG[0].buildId, APP_BUILD_ID);
  assert.equal(APP_CHANGELOG[APP_CHANGELOG.length - 1].version, '1.0.0');
  assert.ok(APP_CHANGELOG.length >= 10, 'Changelog should cover complete version milestones from 1.0.0');

  // Reopening from 2.7.0 must show all releases since 2.7.0 up to current APP_VERSION
  const reopen = evaluateAppUpdateState({
    currentBuildId: APP_BUILD_ID,
    currentVersion: APP_VERSION,
    lastSeenBuildId: '2026.05.22-1',
    localChangelog: APP_CHANGELOG,
  });
  assert.equal(reopen.mode, 'reopen_whats_new');
  assert.equal(reopen.shouldShowFloatingToast, true);
  const versionsSince270 = reopen.releases.map((r) => r.version);
  assert.equal(versionsSince270[0], APP_VERSION);
  assert.ok(versionsSince270.includes('2.9.0'));
  assert.ok(versionsSince270.includes('2.8.0'));
  assert.ok(!versionsSince270.includes('2.7.0'));

  // public/app-version.json and package.json must match APP_VERSION & APP_BUILD_ID identically
  const pubJson = JSON.parse(fs.readFileSync('public/app-version.json', 'utf8'));
  const pkgJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.equal(APP_VERSION, '2.27.0');
  assert.equal(pkgJson.version, APP_VERSION);
  assert.equal(pubJson.version, APP_VERSION);
  assert.equal(pubJson.buildId, APP_BUILD_ID);
  assert.equal(pubJson.changelog.length, APP_CHANGELOG.length);
  assert.equal(pubJson.changelog[pubJson.changelog.length - 1].version, '1.0.0');
});

test('mergeChangelogs and filterAndSortChangelog preserve v1.0.0 history and support search/sort/filter', () => {
  const merged = mergeChangelogs([APP_CHANGELOG[0]], APP_CHANGELOG);
  assert.equal(merged.length, APP_CHANGELOG.length);
  assert.equal(merged[merged.length - 1].version, '1.0.0');

  const oldestFirst = filterAndSortChangelog(merged, { sortOrder: 'oldest' });
  assert.equal(oldestFirst[0].version, '1.0.0');
  assert.equal(oldestFirst[oldestFirst.length - 1].version, APP_VERSION);

  const onlyV1 = filterAndSortChangelog(merged, { versionFilter: '1.0.0' });
  assert.equal(onlyV1.length, 1);
  assert.equal(onlyV1[0].version, '1.0.0');

  const searched = filterAndSortChangelog(merged, { query: 'انتشار اولیه' });
  assert.ok(searched.some((r) => r.version === '1.0.0'));
});

test('resolveColdLaunchUpdatePolicy keeps installed version open (never auto-reloads) and prompts user on cold reopen', () => {
  const remote: RemoteVersionPayload = {
    version: '2.16.2',
    buildId: '2026.06.04-1',
    releasedAt: '2026-06-04',
    latestRelease: APP_CHANGELOG[0],
    changelog: APP_CHANGELOG,
  };
  // Simulate app closed while 2.16.2 was published; user reopens installed 2.16.1
  // Cold launch clears prior deferredBuildId -> evaluation enters live_update with toast visible
  const evaluation = evaluateAppUpdateState({
    currentBuildId: '2026.06.03-1',
    currentVersion: '2.16.1',
    remotePayload: remote,
    swNeedRefresh: true,
    lastSeenBuildId: '2026.06.03-1',
    deferredBuildId: null,
  });
  const policy = resolveColdLaunchUpdatePolicy({
    isColdLaunch: true,
    evaluation,
  });
  assert.equal(policy.shouldAutoReload, false);
  assert.equal(policy.shouldClearDeferredOnBoot, true);
  assert.equal(policy.shouldPromptUserToUpdate, true);
  assert.equal(evaluation.mode, 'live_update');
  assert.equal(evaluation.shouldShowFloatingToast, true);
  assert.equal(evaluation.shouldShowQuietBadge, true);

  // When user clicks Later during the active session, prompt hides and still never auto-reloads
  const deferredEval = evaluateAppUpdateState({
    currentBuildId: '2026.06.03-1',
    currentVersion: '2.16.1',
    remotePayload: remote,
    swNeedRefresh: true,
    lastSeenBuildId: '2026.06.03-1',
    deferredBuildId: '2026.06.04-1',
  });
  const warmPolicy = resolveColdLaunchUpdatePolicy({
    isColdLaunch: false,
    evaluation: deferredEval,
  });
  assert.equal(warmPolicy.shouldAutoReload, false);
  assert.equal(warmPolicy.shouldClearDeferredOnBoot, false);
  assert.equal(warmPolicy.shouldPromptUserToUpdate, false);
});

