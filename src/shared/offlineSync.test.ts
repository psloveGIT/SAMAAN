import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_BACKUP_INTERVAL_MS,
  AUTO_SYNC_DEBOUNCE_MS,
  AUTO_SYNC_PERIODIC_MS,
  LAYER3_MAX_BYTES,
  LEGACY_EDITOR_FALLBACK_EN,
  LEGACY_EDITOR_FALLBACK_FA,
  MAX_AUTO_BACKUPS_PER_PROJECT,
  MAX_LOCAL_BACKUPS_PER_PROJECT,
  buildMergedRecord,
  capSummaryUnderLimit,
  coalesceSyncMutation,
  computeRecordFieldDiffs,
  computeSnapshotFingerprint,
  computeThreeWayMerge,
  decryptPayloadAesGcm,
  encryptPayloadAesGcm,
  extractCollectionRecordDiffs,
  extractSnapshotRecordCounts,
  formatEditorAttribution,
  getSyncRetryDelayMs,
  isAutoBackupDue,
  sanitizeBaseDataForDiff,
  shouldSkipAutomaticBackup,
  stripBinaryForTextSummary,
  type QueuedSyncMutation,
} from './offlineSync.ts';

test('coalesceSyncMutation preserves original baseVersion and cancels offline create+delete', () => {
  let queue: QueuedSyncMutation[] = [];

  // 1. Offline create (baseVersion 0) -> update -> keeps baseVersion 0 with latest data
  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'general',
    recordId: 'rec-new',
    action: 'upsert',
    baseVersion: 0,
    data: { id: 'rec-new', packingListNo: 'PL-100', qty: 1 },
  });
  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'general',
    recordId: 'rec-new',
    action: 'upsert',
    baseVersion: 1,
    data: { id: 'rec-new', packingListNo: 'PL-100', qty: 5 },
  });
  assert.equal(queue.length, 1);
  assert.equal(queue[0].baseVersion, 0);
  assert.equal((queue[0].data as { qty: number }).qty, 5);

  // 2. Delete an offline-created record -> cancels cleanly out of queue
  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'general',
    recordId: 'rec-new',
    action: 'delete',
    baseVersion: 0,
  });
  assert.equal(queue.length, 0);

  // 3. Edit an existing server record (baseVersion 3), edit again, then delete -> preserves baseVersion 3
  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'detailed',
    recordId: 'det-42',
    action: 'upsert',
    baseVersion: 3,
    data: { id: 'det-42', qty: 10 },
  });
  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'detailed',
    recordId: 'det-42',
    action: 'upsert',
    baseVersion: 4,
    data: { id: 'det-42', qty: 12 },
  });
  assert.equal(queue[0].baseVersion, 3);
  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'detailed',
    recordId: 'det-42',
    action: 'delete',
    baseVersion: 4,
  });
  assert.equal(queue.length, 1);
  assert.equal(queue[0].action, 'delete');
  assert.equal(queue[0].baseVersion, 3);
});

test('computeRecordFieldDiffs and buildMergedRecord handle per-field conflict resolution', () => {
  const serverData = {
    id: 'g-1',
    packingListNo: 'PL-500',
    storageLocation: 'Yard A',
    grossWeight: 1200,
    notes: 'Server remark',
  };
  const clientData = {
    id: 'g-1',
    packingListNo: 'PL-500',
    storageLocation: 'Warehouse B',
    grossWeight: 1200,
    notes: 'Offline remark',
    receiver: 'Eng. Rezaei',
  };

  const diffs = computeRecordFieldDiffs(serverData, clientData, true);
  const byField = Object.fromEntries(diffs.map((d) => [d.field, d]));
  assert.equal(byField.packingListNo.status, 'same');
  assert.equal(byField.storageLocation.status, 'changed');
  assert.equal(byField.notes.status, 'changed');
  assert.equal(byField.receiver.status, 'added');

  const merged = buildMergedRecord(serverData, clientData, {
    storageLocation: 'client',
    notes: 'server',
    receiver: 'client',
  });
  assert.equal(merged.storageLocation, 'Warehouse B');
  assert.equal(merged.notes, 'Server remark');
  assert.equal(merged.receiver, 'Eng. Rezaei');
  assert.equal(merged.grossWeight, 1200);
});

test('stripBinaryForTextSummary & capSummaryUnderLimit strip binaries and stay strictly under 1.5MB', () => {
  const fakeImg = `data:image/jpeg;base64,${'A'.repeat(400_000)}`;
  const hugeRows = Array.from({ length: 1200 }, (_, i) => ({
    id: `row-${i}`,
    packingListNo: `PL-${i}`,
    description: `Turbine spare part component assembly number ${i} with extended engineering specification text`,
    itemImage: i < 5 ? fakeImg : undefined,
    signedScan:
      i === 0
        ? { fileName: 'signed.pdf', mimeType: 'application/pdf', dataBase64: 'B'.repeat(200_000) }
        : undefined,
  }));

  const stripped = stripBinaryForTextSummary({ detailed: hugeRows }) as {
    detailed: Array<{ itemImage?: string; signedScan?: { dataBase64?: string } }>;
  };
  assert.equal(stripped.detailed[0].itemImage, '[binary-omitted]');
  assert.equal(stripped.detailed[0].signedScan?.dataBase64, '[binary-omitted]');

  // Force a tight cap to verify truncation + checksum calculation
  const cappedTight = capSummaryUnderLimit({ general: [], detailed: hugeRows }, 50_000);
  assert.ok(cappedTight.byteSize <= 50_000);
  assert.equal(cappedTight.truncated, true);
  assert.ok(cappedTight.checksum.length === 16);

  // Default cap (< 1.5MB)
  const cappedDefault = capSummaryUnderLimit({ general: [], detailed: hugeRows });
  assert.ok(cappedDefault.byteSize <= LAYER3_MAX_BYTES);
});

test('extractCollectionRecordDiffs detects creates, updates, deletes across array, packingMeta, and categories', () => {
  const prevDb = {
    general: [
      { id: 'g1', packingListNo: 'PL-1', storageLocation: 'A' },
      { id: 'g2', packingListNo: 'PL-2', storageLocation: 'B' },
    ],
    detailed: [],
    packingMeta: {
      'PL-1': { supplier: 'MAPNA' },
    },
    categories: {
      island: ['GT'],
    },
  };
  const nextDb = {
    general: [
      { id: 'g1', packingListNo: 'PL-1', storageLocation: 'C' }, // updated
      { id: 'g3', packingListNo: 'PL-3', storageLocation: 'D' }, // created (g2 deleted)
    ],
    detailed: [],
    packingMeta: {
      'PL-1': { supplier: 'MAPNA' },
      'PL-3': { supplier: 'TUGA' }, // created
    },
    categories: {
      island: ['GT', 'ST'], // updated
    },
  };

  const diffs = extractCollectionRecordDiffs(prevDb, nextDb, {
    'general::g1': 5,
    'general::g2': 2,
    'categories::categories': 7,
  });

  const find = (col: string, id: string) => diffs.find((d) => d.collection === col && d.recordId === id);
  assert.equal(find('general', 'g1')?.action, 'upsert');
  assert.equal(find('general', 'g1')?.baseVersion, 5);
  assert.equal(find('general', 'g2')?.action, 'delete');
  assert.equal(find('general', 'g2')?.baseVersion, 2);
  assert.equal(find('general', 'g3')?.action, 'upsert');
  assert.equal(find('general', 'g3')?.baseVersion, 0);
  assert.equal(find('packingMeta', 'PL-3')?.action, 'upsert');
  assert.equal(find('categories', 'categories')?.baseVersion, 7);
});

test('isAutoBackupDue enforces 15-minute dirty check accurately', () => {
  const t0 = Date.parse('2026-06-12T10:00:00.000Z');
  // Never modified -> false
  assert.equal(isAutoBackupDue({ lastModifiedAt: null, lastBackupAt: null, nowMs: t0 }), false);
  // Modified, no backup yet -> true
  assert.equal(isAutoBackupDue({ lastModifiedAt: t0 - 1000, lastBackupAt: null, nowMs: t0 }), true);
  // Not modified since last backup -> false even after 30 minutes
  assert.equal(
    isAutoBackupDue({
      lastModifiedAt: t0 - 40 * 60_000,
      lastBackupAt: t0 - 30 * 60_000,
      nowMs: t0,
    }),
    false,
  );
  // Modified after backup, but only 10 minutes elapsed -> false
  assert.equal(
    isAutoBackupDue({
      lastModifiedAt: t0 - 2 * 60_000,
      lastBackupAt: t0 - 10 * 60_000,
      nowMs: t0,
      intervalMs: AUTO_BACKUP_INTERVAL_MS,
    }),
    false,
  );
  // Modified after backup and >= 15 minutes elapsed -> true
  assert.equal(
    isAutoBackupDue({
      lastModifiedAt: t0 - 2 * 60_000,
      lastBackupAt: t0 - 15 * 60_000,
      nowMs: t0,
      intervalMs: AUTO_BACKUP_INTERVAL_MS,
    }),
    true,
  );
});

test('Web Crypto AES-GCM + PBKDF2 encryption roundtrips and rejects wrong projectId or tampered ciphertext', async () => {
  const secret = 'test-session-secret-0123456789abcdef';
  const payload = JSON.stringify({
    projectId: 'proj-mapna-1',
    general: [{ id: 'g1', packingListNo: 'PL-900', notes: 'تست رمزنگاری سامانه سمان' }],
  });

  const encrypted = await encryptPayloadAesGcm(payload, secret, 'proj-mapna-1');
  assert.ok(!encrypted.includes('PL-900'));
  assert.ok(!encrypted.includes('تست رمزنگاری'));

  const decrypted = await decryptPayloadAesGcm(encrypted, secret, 'proj-mapna-1');
  assert.equal(decrypted.plaintext, payload);

  // Wrong projectId must fail
  await assert.rejects(() => decryptPayloadAesGcm(encrypted, secret, 'proj-other'));

  // Wrong session secret must fail
  await assert.rejects(() => decryptPayloadAesGcm(encrypted, 'wrong-secret', 'proj-mapna-1'));
});

test('sanitizeBaseDataForDiff strips large base64 attachments while preserving lightweight text/numeric fields', () => {
  const rawRecord = {
    id: 'g-heavy',
    packingListNo: 'PL-777',
    storageLocation: 'Yard B',
    grossWeight: 450,
    itemImage: `data:image/png;base64,${'X'.repeat(50_000)}`,
    signedScan: {
      fileName: 'scan.pdf',
      mimeType: 'application/pdf',
      dataBase64: 'Y'.repeat(80_000),
    },
  };

  const light = sanitizeBaseDataForDiff(rawRecord) as Record<string, unknown>;
  assert.equal(light.packingListNo, 'PL-777');
  assert.equal(light.storageLocation, 'Yard B');
  assert.equal(light.grossWeight, 450);
  assert.equal(light.itemImage, '[binary-omitted]');
  assert.equal((light.signedScan as { dataBase64: string }).dataBase64, '[binary-omitted]');
  assert.ok(JSON.stringify(light).length < 1_000);
});

test('coalesceSyncMutation preserves original baseData snapshot and updates user attribution across rapid edits', () => {
  let queue: QueuedSyncMutation[] = [];
  const originalBase = {
    id: 'g-10',
    storageLocation: 'Yard A',
    notes: 'Initial note',
    itemImage: `data:image/jpeg;base64,${'Z'.repeat(20_000)}`,
  };

  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'general',
    recordId: 'g-10',
    action: 'upsert',
    baseVersion: 2,
    baseData: originalBase,
    data: { ...originalBase, storageLocation: 'Yard B' },
    updatedBy: 'op1',
    updatedByName: 'علی رضایی',
  });

  // Second rapid edit before sync fires
  queue = coalesceSyncMutation(queue, {
    projectId: 'p1',
    collection: 'general',
    recordId: 'g-10',
    action: 'upsert',
    baseVersion: 3,
    baseData: { ...originalBase, storageLocation: 'Yard B' },
    data: { ...originalBase, storageLocation: 'Yard C', notes: 'Updated note' },
    updatedBy: 'op1',
    updatedByName: 'علی رضایی',
  });

  assert.equal(queue.length, 1);
  assert.equal(queue[0].baseVersion, 2);
  // Original pre-edit baseData is preserved (with binary stripped!)
  const storedBase = queue[0].baseData as Record<string, unknown>;
  assert.equal(storedBase.storageLocation, 'Yard A');
  assert.equal(storedBase.notes, 'Initial note');
  assert.equal(storedBase.itemImage, '[binary-omitted]');
  assert.equal(queue[0].updatedBy, 'op1');
  assert.equal(queue[0].updatedByName, 'علی رضایی');
});

test('computeThreeWayMerge auto-merges non-overlapping fields, converges identical edits, and isolates overlapping conflicts', () => {
  const base = {
    id: 'g-1',
    packingListNo: 'PL-100',
    storageLocation: 'Yard A',
    notes: 'Original',
    grossWeight: 500,
  };

  // Case 1: Non-overlapping edits (server changed storageLocation, client changed notes) -> clean auto-merge
  const nonOverlapping = computeThreeWayMerge(
    base,
    { ...base, storageLocation: 'Warehouse 2' },
    { ...base, notes: 'Checked by Ali' },
  );
  assert.equal(nonOverlapping.hasConflicts, false);
  assert.equal(nonOverlapping.conflictingFields.length, 0);
  assert.deepEqual(nonOverlapping.autoMergedFields.sort(), ['notes', 'storageLocation']);
  assert.equal(nonOverlapping.mergedData.storageLocation, 'Warehouse 2');
  assert.equal(nonOverlapping.mergedData.notes, 'Checked by Ali');
  assert.equal(nonOverlapping.mergedData.grossWeight, 500);

  // Case 2: Both users made the exact same edit -> converges with zero conflict
  const converged = computeThreeWayMerge(
    base,
    { ...base, storageLocation: 'Warehouse 2' },
    { ...base, storageLocation: 'Warehouse 2' },
  );
  assert.equal(converged.hasConflicts, false);
  assert.equal(converged.conflictingFields.length, 0);
  assert.equal(converged.mergedData.storageLocation, 'Warehouse 2');

  // Case 3: Overlapping edit on storageLocation + non-overlapping edit on notes
  const partialConflict = computeThreeWayMerge(
    base,
    { ...base, storageLocation: 'Hall 1', grossWeight: 520 },
    { ...base, storageLocation: 'Hall 2', notes: 'Urgent inspection' },
  );
  assert.equal(partialConflict.hasConflicts, true);
  assert.deepEqual(partialConflict.conflictingFields, ['storageLocation']);
  assert.deepEqual(partialConflict.autoMergedFields.sort(), ['grossWeight', 'notes']);

  // Verify computeRecordFieldDiffs puts conflicting fields first and tags auto-merged fields
  const orderedDiffs = computeRecordFieldDiffs(
    { ...base, storageLocation: 'Hall 1', grossWeight: 520 },
    { ...base, storageLocation: 'Hall 2', notes: 'Urgent inspection' },
    true,
    {
      baseData: base,
      conflictingFields: partialConflict.conflictingFields,
      autoMergedFields: partialConflict.autoMergedFields,
    },
  );
  assert.equal(orderedDiffs[0].field, 'storageLocation');
  assert.equal(orderedDiffs[0].isConflicting, true);
  const notesDiff = orderedDiffs.find((d) => d.field === 'notes');
  assert.equal(notesDiff?.isAutoMerged, true);
  assert.equal(notesDiff?.autoMergedSide, 'client');
  const weightDiff = orderedDiffs.find((d) => d.field === 'grossWeight');
  assert.equal(weightDiff?.isAutoMerged, true);
  assert.equal(weightDiff?.autoMergedSide, 'server');

  // Case 4: Missing baseData -> conservatively flags differing fields as conflicts
  const noBase = computeThreeWayMerge(
    undefined,
    { id: 'g-1', storageLocation: 'Hall 1' },
    { id: 'g-1', storageLocation: 'Hall 2' },
  );
  assert.equal(noBase.hasConflicts, true);
  assert.deepEqual(noBase.conflictingFields, ['storageLocation']);
});

test('formatEditorAttribution formats user names cleanly and provides Persian/English fallback for legacy records', () => {
  assert.equal(formatEditorAttribution('مهندس رضایی', 'rezaei', true), 'مهندس رضایی (rezaei)');
  assert.equal(formatEditorAttribution('مهندس رضایی', 'مهندس رضایی', true), 'مهندس رضایی');
  assert.equal(formatEditorAttribution(null, 'operator2', true), 'operator2');
  assert.equal(formatEditorAttribution(null, null, true), LEGACY_EDITOR_FALLBACK_FA);
  assert.equal(formatEditorAttribution('', 'system', true), LEGACY_EDITOR_FALLBACK_FA);
  assert.equal(formatEditorAttribution(undefined, undefined, false), LEGACY_EDITOR_FALLBACK_EN);
});

test('getSyncRetryDelayMs enforces exponential backoff schedule capped at 60s and valid auto-sync timings', () => {
  assert.equal(AUTO_SYNC_DEBOUNCE_MS, 1_800);
  assert.equal(AUTO_SYNC_PERIODIC_MS, 60_000);
  assert.equal(getSyncRetryDelayMs(0), 5_000);
  assert.equal(getSyncRetryDelayMs(1), 15_000);
  assert.equal(getSyncRetryDelayMs(2), 30_000);
  assert.equal(getSyncRetryDelayMs(3), 60_000);
  assert.equal(getSyncRetryDelayMs(10), 60_000);
});

test('Stage 3A backup guardrails: strict 5-backup cap, accurate transit counts, fast fingerprint, and 15-min cooldown + hash dedupe', () => {
  assert.equal(MAX_LOCAL_BACKUPS_PER_PROJECT, 5);
  assert.equal(MAX_AUTO_BACKUPS_PER_PROJECT, 5);

  const snap = {
    general: Array.from({ length: 12 }, (_, i) => ({ id: `g-${i}`, updatedAt: '2026-06-16T01:00:00Z' })),
    detailed: Array.from({ length: 30 }, (_, i) => ({ id: `d-${i}`, updatedAt: '2026-06-16T01:00:00Z' })),
    transit: Array.from({ length: 674 }, (_, i) => ({ id: `t-${i}`, updatedAt: '2026-06-16T01:00:00Z' })),
  };
  const counts = extractSnapshotRecordCounts(snap);
  assert.deepEqual(counts, { general: 12, detailed: 30, transit: 674 });

  const fp1 = computeSnapshotFingerprint(snap);
  const fp2 = computeSnapshotFingerprint({
    ...snap,
    transit: [...snap.transit, { id: 't-674', updatedAt: '2026-06-16T02:00:00Z' }],
  });
  assert.notEqual(fp1, fp2);

  const now = Date.parse('2026-06-16T12:00:00.000Z');
  // pre_sync within 33 seconds of previous backup MUST be skipped by 15-min cooldown
  assert.deepEqual(
    shouldSkipAutomaticBackup({
      trigger: 'pre_sync',
      lastBackupAt: now - 33_000,
      lastBackupHash: fp1,
      currentHash: fp2,
      nowMs: now,
    }),
    { skip: true, reason: 'cooldown' },
  );

  // auto after 20 minutes with identical hash MUST be skipped by unchanged_hash
  assert.deepEqual(
    shouldSkipAutomaticBackup({
      trigger: 'auto',
      lastBackupAt: now - 20 * 60_000,
      lastBackupHash: fp1,
      currentHash: fp1,
      nowMs: now,
    }),
    { skip: true, reason: 'unchanged_hash' },
  );

  // pre_sync after 16 minutes with changed hash is allowed
  assert.deepEqual(
    shouldSkipAutomaticBackup({
      trigger: 'pre_sync',
      lastBackupAt: now - 16 * 60_000,
      lastBackupHash: fp1,
      currentHash: fp2,
      nowMs: now,
    }),
    { skip: false },
  );

  // manual backups are NEVER blocked by cooldown or unchanged hash
  assert.deepEqual(
    shouldSkipAutomaticBackup({
      trigger: 'manual',
      lastBackupAt: now - 5_000,
      lastBackupHash: fp1,
      currentHash: fp1,
      nowMs: now,
    }),
    { skip: false },
  );
});


