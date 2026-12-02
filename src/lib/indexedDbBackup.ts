import {
  AUTO_BACKUP_INTERVAL_MS,
  MAX_LOCAL_BACKUPS_PER_PROJECT,
  computeSnapshotFingerprint,
  extractSnapshotRecordCounts,
  isAutoBackupDue,
  shouldSkipAutomaticBackup,
} from '../shared/offlineSync.ts';
import type { DatabaseSnapshot } from '../shared/types.ts';
import { recordDiagnosticEvent } from './diagnostics.ts';
import {
  deleteOpfsEncryptedBackup,
  getLastProjectBackupHash,
  getProjectTimestamps,
  listOpfsEncryptedBackups,
  markProjectBackupCompleted,
  readOpfsEncryptedBackup,
  sanitizeProjectKey,
  writeOpfsEncryptedBackup,
} from './multiStorageManager.ts';

const DB_NAME = 'samaan_offline_backups';
const DB_VERSION = 2;
const PAYLOAD_STORE = 'snapshots';
const META_STORE = 'snapshot_meta';

export type BackupSnapshotTrigger = 'auto' | 'manual' | 'pre_sync';

export interface LocalBackupSnapshotMeta {
  id: string;
  projectId?: string;
  createdAt: string;
  label: string;
  trigger: BackupSnapshotTrigger;
  byteSize: number;
  opfsFileName?: string;
  storageLayers?: Array<'idb' | 'opfs'>;
  counts: {
    general: number;
    detailed: number;
    transit: number;
  };
}

export interface LocalBackupSnapshotRecord extends LocalBackupSnapshotMeta {
  snapshot: DatabaseSnapshot;
}

interface StoredPayloadRecord {
  id: string;
  projectId?: string;
  snapshot: DatabaseSnapshot;
  // Legacy v1 fields may exist on records created before DB_VERSION 2
  createdAt?: string;
  label?: string;
  trigger?: BackupSnapshotTrigger;
  byteSize?: number;
  opfsFileName?: string;
  counts?: {
    general: number;
    detailed: number;
    transit: number;
  };
}

let migrationChecked = false;

function openBackupDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PAYLOAD_STORE)) {
        db.createObjectStore(PAYLOAD_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        const metaStore = db.createObjectStore(META_STORE, { keyPath: 'id' });
        metaStore.createIndex('by_project', 'projectId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function estimateSnapshotBytes(snapshot: DatabaseSnapshot): number {
  const totalRows =
    (snapshot.general?.length || 0) +
    (snapshot.detailed?.length || 0) +
    (snapshot.transit?.length || 0);
  if (totalRows <= 1500) {
    try {
      return new Blob([JSON.stringify(snapshot)]).size;
    } catch {
      // fall through to fast estimation
    }
  }
  let bytes = 4096;
  bytes += (snapshot.general?.length || 0) * 620;
  bytes += (snapshot.detailed?.length || 0) * 950;
  bytes += (snapshot.transit?.length || 0) * 480;
  bytes += (snapshot.trash?.length || 0) * 700;
  bytes += (snapshot.auditLogs?.length || 0) * 260;
  if (Array.isArray(snapshot.detailed)) {
    for (const d of snapshot.detailed) {
      if (d.itemImage) bytes += d.itemImage.length;
    }
  }
  return bytes;
}

async function ensureV1MetadataMigrated(db: IDBDatabase): Promise<void> {
  if (migrationChecked) return;
  migrationChecked = true;
  if (!db.objectStoreNames.contains(META_STORE) || !db.objectStoreNames.contains(PAYLOAD_STORE)) {
    return;
  }

  const [metaCount, payloadCount] = await new Promise<[number, number]>((resolve, reject) => {
    const tx = db.transaction([META_STORE, PAYLOAD_STORE], 'readonly');
    const r1 = tx.objectStore(META_STORE).count();
    const r2 = tx.objectStore(PAYLOAD_STORE).count();
    let c1 = 0;
    let c2 = 0;
    r1.onsuccess = () => {
      c1 = r1.result;
    };
    r2.onsuccess = () => {
      c2 = r2.result;
    };
    tx.oncomplete = () => resolve([c1, c2]);
    tx.onerror = () => reject(tx.error);
  });

  if (metaCount > 0 || payloadCount === 0) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE, PAYLOAD_STORE], 'readwrite');
    const metaStore = tx.objectStore(META_STORE);
    const payloadStore = tx.objectStore(PAYLOAD_STORE);
    const cursorReq = payloadStore.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const val = cursor.value as StoredPayloadRecord;
      const snap = val.snapshot;
      const meta: LocalBackupSnapshotMeta = {
        id: val.id,
        projectId: sanitizeProjectKey(val.projectId || 'default'),
        createdAt: val.createdAt || new Date().toISOString(),
        label: val.label || 'اسنپ‌شات ذخیره‌شده',
        trigger: val.trigger === 'manual' ? 'manual' : val.trigger === 'pre_sync' ? 'pre_sync' : 'auto',
        byteSize: typeof val.byteSize === 'number' ? val.byteSize : snap ? estimateSnapshotBytes(snap) : 0,
        storageLayers: ['idb'],
        counts: val.counts && (val.counts.transit > 0 || !snap?.transit?.length)
          ? val.counts
          : extractSnapshotRecordCounts(snap),
      };
      metaStore.put(meta);
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function listMetaFromOpenDb(
  db: IDBDatabase,
  projectId?: string,
): Promise<LocalBackupSnapshotMeta[]> {
  await ensureV1MetadataMigrated(db);
  const cleanProject = projectId ? sanitizeProjectKey(projectId) : undefined;
  const rows = await new Promise<LocalBackupSnapshotMeta[]>((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const st = tx.objectStore(META_STORE);
    let req: IDBRequest<LocalBackupSnapshotMeta[]>;
    if (cleanProject && st.indexNames.contains('by_project')) {
      req = st.index('by_project').getAll(cleanProject);
    } else {
      req = st.getAll();
    }
    req.onsuccess = () => resolve((req.result as LocalBackupSnapshotMeta[]) || []);
    req.onerror = () => reject(req.error);
  });

  const filtered = cleanProject
    ? rows.filter((r) => sanitizeProjectKey(r.projectId || 'default') === cleanProject)
    : rows;
  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Saves a timestamped snapshot into IndexedDB (`samaan_offline_backups`) and encrypted OPFS
 * (`backups/<projectId>/{auto|pre_sync|manual}_<timestamp>.enc`), enforcing:
 * - Minimum 15-minute cooldown + data hash dedupe for `auto` and `pre_sync` triggers
 * - Strict rolling cap of max 5 total local backups per project (auto-pruning older IDB + OPFS copies)
 * - Accurate `general`, `detailed`, and `transit` counts in metadata
 * - Non-blocking deferred OPFS encryption for automatic/pre-sync triggers to prevent UI freezes
 */
export async function saveSnapshotToIndexedDb(
  snapshot: DatabaseSnapshot,
  trigger: BackupSnapshotTrigger,
  label: string,
  projectId = 'default',
  options?: { force?: boolean },
): Promise<LocalBackupSnapshotMeta> {
  const cleanProjectId = sanitizeProjectKey(projectId);
  const currentHash = computeSnapshotFingerprint(snapshot);

  // Enforce 15-minute cooldown + content-hash dedupe for automatic and pre_sync backups
  if (!options?.force && trigger !== 'manual') {
    const [{ lastBackupAt }, lastBackupHash] = await Promise.all([
      getProjectTimestamps(cleanProjectId),
      getLastProjectBackupHash(cleanProjectId),
    ]);
    const decision = shouldSkipAutomaticBackup({
      trigger,
      lastBackupAt,
      lastBackupHash,
      currentHash,
      cooldownMs: AUTO_BACKUP_INTERVAL_MS,
    });
    if (decision.skip) {
      const existing = await listIndexedDbSnapshots(cleanProjectId);
      if (existing.length > 0) {
        return existing[0];
      }
    }
  }

  const nowIso = new Date().toISOString();
  const id = `${trigger}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const counts = extractSnapshotRecordCounts(snapshot);

  // For manual backups, write OPFS immediately; for auto/pre_sync, defer heavy AES-GCM OPFS write
  // off the main thread so large 20MB+ snapshots never cause UI_FREEZE.
  let opfsEntry: Awaited<ReturnType<typeof writeOpfsEncryptedBackup>> = null;
  if (trigger === 'manual') {
    opfsEntry = await writeOpfsEncryptedBackup(cleanProjectId, snapshot, trigger, label);
  }
  const storageLayers: Array<'idb' | 'opfs'> = [];
  if (opfsEntry) storageLayers.push('opfs');

  const meta: LocalBackupSnapshotMeta = {
    id,
    projectId: cleanProjectId,
    createdAt: opfsEntry?.createdAt || nowIso,
    label,
    trigger,
    byteSize: estimateSnapshotBytes(snapshot),
    opfsFileName: opfsEntry?.fileName,
    storageLayers: ['idb', ...storageLayers],
    counts,
  };

  try {
    const db = await openBackupDb();
    try {
      await ensureV1MetadataMigrated(db);
      const payload: StoredPayloadRecord = {
        id,
        projectId: cleanProjectId,
        snapshot,
        opfsFileName: opfsEntry?.fileName,
        counts,
      };

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([META_STORE, PAYLOAD_STORE], 'readwrite');
        tx.objectStore(META_STORE).put(meta);
        tx.objectStore(PAYLOAD_STORE).put(payload);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

      // Strict rolling cap: retain at most MAX_LOCAL_BACKUPS_PER_PROJECT (5) total backups per project
      const projectList = await listMetaFromOpenDb(db, cleanProjectId);
      if (projectList.length > MAX_LOCAL_BACKUPS_PER_PROJECT) {
        const toDelete = projectList.slice(MAX_LOCAL_BACKUPS_PER_PROJECT);
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([META_STORE, PAYLOAD_STORE], 'readwrite');
          const metaStore = tx.objectStore(META_STORE);
          const payloadStore = tx.objectStore(PAYLOAD_STORE);
          for (const old of toDelete) {
            metaStore.delete(old.id);
            payloadStore.delete(old.id);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        for (const old of toDelete) {
          if (old.opfsFileName) {
            void deleteOpfsEncryptedBackup(cleanProjectId, old.opfsFileName);
          }
        }
      }
    } finally {
      db.close();
    }
  } catch (err) {
    recordDiagnosticEvent({
      kind: 'runtime_error',
      severity: 'warning',
      section: 'backup',
      message: 'Failed saving snapshot to IndexedDB; OPFS encrypted copy preserved if available.',
      details: err instanceof Error ? err.message : String(err),
    });
    meta.storageLayers = storageLayers;
  }

  await markProjectBackupCompleted(cleanProjectId, meta.createdAt, currentHash);

  // Defer OPFS AES-GCM copy for auto/pre_sync backups to an idle callback so the UI never freezes
  if (trigger !== 'manual') {
    const runDeferredOpfs = () => {
      void writeOpfsEncryptedBackup(cleanProjectId, snapshot, trigger, label).then(async (savedOpfs) => {
        if (!savedOpfs) return;
        try {
          const db = await openBackupDb();
          try {
            await new Promise<void>((resolve) => {
              const tx = db.transaction([META_STORE, PAYLOAD_STORE], 'readwrite');
              const metaStore = tx.objectStore(META_STORE);
              const payloadStore = tx.objectStore(PAYLOAD_STORE);
              const req = metaStore.get(id);
              req.onsuccess = () => {
                const cur = req.result as LocalBackupSnapshotMeta | undefined;
                if (cur) {
                  cur.opfsFileName = savedOpfs.fileName;
                  cur.storageLayers = Array.from(new Set([...(cur.storageLayers || ['idb']), 'opfs']));
                  metaStore.put(cur);
                }
              };
              const pReq = payloadStore.get(id);
              pReq.onsuccess = () => {
                const curP = pReq.result as StoredPayloadRecord | undefined;
                if (curP) {
                  curP.opfsFileName = savedOpfs.fileName;
                  payloadStore.put(curP);
                }
              };
              tx.oncomplete = () => resolve();
              tx.onerror = () => resolve();
            });
          } finally {
            db.close();
          }
        } catch {
          // Non-fatal metadata update
        }
      });
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void })
        .requestIdleCallback(runDeferredOpfs, { timeout: 6000 });
    } else {
      setTimeout(runDeferredOpfs, 1500);
    }
  }

  return meta;
}

/**
 * Creates a Pre-Sync Safety Backup (`pre_sync`) subject to the 15-minute cooldown and hash-change gate
 * so rapid reconnects/retries never generate repeated 20MB+ backups.
 */
export async function createPreSyncBackup(
  projectId: string,
  snapshot: DatabaseSnapshot,
  isFa = true,
): Promise<LocalBackupSnapshotMeta> {
  const label = isFa
    ? 'پشتیبان امن خودکار پیش از همگام‌سازی'
    : 'Mandatory Pre-Sync Safety Backup';
  return saveSnapshotToIndexedDb(snapshot, 'pre_sync', label, projectId);
}

/**
 * Automated 15-minute client-side backup scheduler helper:
 * Checks whether the project was modified since the last backup and at least 15 minutes (`900000 ms`)
 * have elapsed. If due, captures a timestamped backup (capped at 5 rolling snapshots per project).
 */
export async function runAutomated15MinBackupIfDirty(
  projectId: string,
  snapshotProvider: () => Promise<DatabaseSnapshot | null>,
  label = 'پشتیبان خودکار ۱۵ دقیقه‌ای',
): Promise<LocalBackupSnapshotMeta | null> {
  const cleanId = sanitizeProjectKey(projectId);
  const { lastModifiedAt, lastBackupAt } = await getProjectTimestamps(cleanId);
  if (
    !isAutoBackupDue({
      lastModifiedAt,
      lastBackupAt,
      intervalMs: AUTO_BACKUP_INTERVAL_MS,
    })
  ) {
    return null;
  }
  const snapshot = await snapshotProvider();
  if (!snapshot) return null;
  return saveSnapshotToIndexedDb(snapshot, 'auto', label, cleanId);
}

/**
 * Instant metadata-only listing of saved snapshots from BOTH IndexedDB and encrypted OPFS directory.
 * Deduplicates entries linked by `opfsFileName` while surfacing any OPFS-only encrypted snapshots too.
 */
export async function listIndexedDbSnapshots(projectId?: string): Promise<LocalBackupSnapshotMeta[]> {
  const cleanProject = projectId ? sanitizeProjectKey(projectId) : undefined;
  let idbList: LocalBackupSnapshotMeta[] = [];

  try {
    const db = await openBackupDb();
    try {
      idbList = await listMetaFromOpenDb(db, cleanProject);
    } finally {
      db.close();
    }
  } catch {
    idbList = [];
  }

  if (!cleanProject) {
    return idbList;
  }

  // Merge with encrypted OPFS backup files under `backups/<projectId>/`
  const opfsList = await listOpfsEncryptedBackups(cleanProject);
  const knownOpfsNames = new Set(
    idbList.map((item) => item.opfsFileName).filter((name): name is string => Boolean(name)),
  );

  const merged: LocalBackupSnapshotMeta[] = idbList.map((item) => {
    const layers = new Set<'idb' | 'opfs'>(item.storageLayers || ['idb']);
    if (item.opfsFileName && opfsList.some((o) => o.fileName === item.opfsFileName)) {
      layers.add('opfs');
    }
    return {
      ...item,
      storageLayers: Array.from(layers),
    };
  });

  for (const opfs of opfsList) {
    if (knownOpfsNames.has(opfs.fileName)) continue;
    merged.push({
      id: `opfs::${opfs.projectId}::${opfs.fileName}`,
      projectId: opfs.projectId,
      createdAt: opfs.createdAt,
      label: opfs.label,
      trigger: opfs.trigger,
      byteSize: opfs.byteSize,
      opfsFileName: opfs.fileName,
      storageLayers: ['opfs'],
      counts: opfs.counts || { general: 0, detailed: 0, transit: 0 },
    });
  }

  // Heal any stale metadata counts (e.g. legacy `transit: 0`) lazily from stored payload headers
  try {
    const needsHeal = merged.filter(
      (item) =>
        !item.id.startsWith('opfs::') &&
        item.counts &&
        item.counts.transit === 0 &&
        (item.counts.general > 0 || item.counts.detailed > 0),
    );
    if (needsHeal.length > 0) {
      const db = await openBackupDb();
      try {
        for (const item of needsHeal.slice(0, MAX_LOCAL_BACKUPS_PER_PROJECT)) {
          const rec = await new Promise<StoredPayloadRecord | undefined>((resolve) => {
            const tx = db.transaction(PAYLOAD_STORE, 'readonly');
            const req = tx.objectStore(PAYLOAD_STORE).get(item.id);
            req.onsuccess = () => resolve(req.result as StoredPayloadRecord | undefined);
            req.onerror = () => resolve(undefined);
          });
          if (rec?.snapshot) {
            const actualCounts = extractSnapshotRecordCounts(rec.snapshot);
            if (actualCounts.transit !== item.counts.transit) {
              item.counts = actualCounts;
              await new Promise<void>((resolve) => {
                const tx = db.transaction(META_STORE, 'readwrite');
                tx.objectStore(META_STORE).put(item);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
              });
            }
          }
        }
      } finally {
        db.close();
      }
    }
  } catch {
    // Non-fatal count healing
  }

  // Keep listing tidy and auto-prune any legacy overflow beyond 5 snapshots
  const sorted = merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (cleanProject && sorted.length > MAX_LOCAL_BACKUPS_PER_PROJECT) {
    const excess = sorted.slice(MAX_LOCAL_BACKUPS_PER_PROJECT);
    for (const old of excess) {
      void deleteIndexedDbSnapshot(old.id, cleanProject, old.opfsFileName);
    }
    return sorted.slice(0, MAX_LOCAL_BACKUPS_PER_PROJECT);
  }
  return sorted;
}

/**
 * Lazily fetches the full DatabaseSnapshot payload by ID (checks IndexedDB first, falls back to decrypting OPFS).
 */
export async function getIndexedDbSnapshotPayload(
  id: string,
  projectId?: string,
): Promise<DatabaseSnapshot | null> {
  if (id.startsWith('opfs::')) {
    const parts = id.split('::');
    if (parts.length >= 3) {
      const pId = parts[1];
      const fileName = parts.slice(2).join('::');
      const res = await readOpfsEncryptedBackup(pId, fileName);
      return res?.snapshot ?? null;
    }
  }

  let opfsFileName: string | undefined;
  let storedProjectId = projectId;
  try {
    const db = await openBackupDb();
    try {
      const rec = await new Promise<StoredPayloadRecord | undefined>((resolve, reject) => {
        const tx = db.transaction(PAYLOAD_STORE, 'readonly');
        const req = tx.objectStore(PAYLOAD_STORE).get(id);
        req.onsuccess = () => resolve(req.result as StoredPayloadRecord | undefined);
        req.onerror = () => reject(req.error);
      });
      if (rec?.snapshot) {
        return rec.snapshot;
      }
      opfsFileName = rec?.opfsFileName;
      storedProjectId = rec?.projectId || storedProjectId;
    } finally {
      db.close();
    }
  } catch {
    // Fall through to OPFS attempt
  }

  if (opfsFileName && storedProjectId) {
    const res = await readOpfsEncryptedBackup(storedProjectId, opfsFileName);
    return res?.snapshot ?? null;
  }

  return null;
}

export async function deleteIndexedDbSnapshot(
  id: string,
  projectId?: string,
  opfsFileName?: string,
): Promise<void> {
  if (id.startsWith('opfs::')) {
    const parts = id.split('::');
    if (parts.length >= 3) {
      await deleteOpfsEncryptedBackup(parts[1], parts.slice(2).join('::'));
    }
    return;
  }

  let foundOpfsName = opfsFileName;
  let foundProject = projectId;
  try {
    const db = await openBackupDb();
    try {
      if (!foundOpfsName) {
        const meta = await new Promise<LocalBackupSnapshotMeta | undefined>((resolve) => {
          const tx = db.transaction(META_STORE, 'readonly');
          const req = tx.objectStore(META_STORE).get(id);
          req.onsuccess = () => resolve(req.result as LocalBackupSnapshotMeta | undefined);
          req.onerror = () => resolve(undefined);
        });
        foundOpfsName = meta?.opfsFileName;
        foundProject = meta?.projectId || foundProject;
      }
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([META_STORE, PAYLOAD_STORE], 'readwrite');
        tx.objectStore(META_STORE).delete(id);
        tx.objectStore(PAYLOAD_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }

  if (foundOpfsName && foundProject) {
    await deleteOpfsEncryptedBackup(foundProject, foundOpfsName);
  }
}

export function downloadJsonBackup(snapshot: DatabaseSnapshot, filenamePrefix = 'samaan-backup'): void {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
