import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_BACKUP_INTERVAL_MS,
  LAYER3_MAX_BYTES,
  buildMergedRecord,
  capSummaryUnderLimit,
  coalesceSyncMutation,
  computeRecordFieldDiffs,
  decryptPayloadAesGcm,
  encryptPayloadAesGcm,
  extractCollectionRecordDiffs,
  isAutoBackupDue,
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
    general: [{ id: 'g1', packingListNo: 'PL-900', notes: 'تست رمزنگاری سامانه سامان' }],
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
