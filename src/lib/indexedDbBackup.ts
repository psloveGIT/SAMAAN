import {
  AUTO_BACKUP_INTERVAL_MS,
  MAX_AUTO_BACKUPS_PER_PROJECT,
  isAutoBackupDue,
} from '../shared/offlineSync.ts';
import type { DatabaseSnapshot } from '../shared/types.ts';
import { recordDiagnosticEvent } from './diagnostics.ts';
import {
  deleteOpfsEncryptedBackup,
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
        counts: val.counts || {
          general: snap?.general?.length || 0,
          detailed: snap?.detailed?.length || 0,
          transit: snap?.transit?.length || 0,
        },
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
 * Saves a timestamped snapshot into BOTH:
 * 1) IndexedDB (`samaan_offline_backups`, retaining up to 24 rolling automatic snapshots per project), AND
 * 2) Encrypted OPFS directory (`backups/<projectId>/{auto|pre_sync|manual}_<timestamp>.enc`).
 */
export async function saveSnapshotToIndexedDb(
  snapshot: DatabaseSnapshot,
  trigger: BackupSnapshotTrigger,
  label: string,
  projectId = 'default',
): Promise<LocalBackupSnapshotMeta> {
  const cleanProjectId = sanitizeProjectKey(projectId);
  const nowIso = new Date().toISOString();
  const id = `${trigger}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  // Write encrypted copy to OPFS (`backups/<projectId>/<trigger>_<timestamp>.enc`) resiliently
  const opfsEntry = await writeOpfsEncryptedBackup(cleanProjectId, snapshot, trigger, label);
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
    counts: {
      general: snapshot.general?.length || 0,
      detailed: snapshot.detailed?.length || 0,
      transit: snapshot.transit?.length || 0,
    },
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
      };

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([META_STORE, PAYLOAD_STORE], 'readwrite');
        tx.objectStore(META_STORE).put(meta);
        tx.objectStore(PAYLOAD_STORE).put(payload);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

      // Retain up to 24 rolling automatic snapshots (6 hours) per project, plus up to 24 pre_sync and 24 manual
      const projectList = await listMetaFromOpenDb(db, cleanProjectId);
      const sameTrigger = projectList.filter((item) => item.trigger === trigger);
      const maxKeep = trigger === 'auto' ? MAX_AUTO_BACKUPS_PER_PROJECT : 24;
      if (sameTrigger.length > maxKeep) {
        const toDelete = sameTrigger.slice(maxKeep);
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

  await markProjectBackupCompleted(cleanProjectId, meta.createdAt);
  return meta;
}

/**
 * Creates a mandatory Pre-Sync Backup (`pre_sync_<timestamp>.enc`) in BOTH OPFS and IndexedDB
 * before attempting to sync queued offline changes with the server.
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
 * have elapsed. If due, captures a timestamped encrypted backup in BOTH OPFS and IndexedDB.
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

  return merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
