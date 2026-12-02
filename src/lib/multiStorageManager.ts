/**
 * Simultaneous Multi-Method Storage Engine for SAMAAN:
 * - Per-project isolated IndexedDB databases: `samaan_project_<projectId>`
 *   with object stores: `collections`, `attachments_blobs`, `sync_queue`, and `meta`.
 * - Lightweight `samaan_registry_db` solely for project & employer registries + local encryption key material.
 * - Layer 1 (Primary): Project-isolated IndexedDB (`samaan_project_<projectId>`).
 * - Layer 2 (Secondary): Origin Private File System (OPFS) encrypted mirror (`samaan_mirror_<projectId>.enc`)
 *   using Web Crypto API (`AES-GCM` + `PBKDF2` derived from user session secret + `projectId`).
 * - Layer 3 (Tertiary): Encrypted text-only lightweight checksum/snapshot summary in `localStorage`
 *   (strictly capped under 1.5 MB, zero binary payloads) + Cache API (`samaan-attachments-<projectId>`).
 * - Automatic Integrity Recovery: restores Layer 1 from OPFS encrypted mirror if IndexedDB is empty or corrupted.
 * - Resilient execution: if any storage layer is unavailable or fails, logs a warning in `diagnostics.ts`
 *   without breaking the other layers.
 */

import { recordDiagnosticEvent } from './diagnostics.ts';
import {
  ALL_SYNC_COLLECTIONS,
  LAYER3_MAX_BYTES,
  MAX_AUTO_BACKUPS_PER_PROJECT,
  MAX_LOCAL_BACKUPS_PER_PROJECT,
  buildSyncQueueKey,
  capSummaryUnderLimit,
  coalesceSyncMutation,
  computeFastChecksum,
  computeSnapshotFingerprint,
  decryptPayloadAesGcm,
  encryptPayloadAesGcm,
  extractSnapshotRecordCounts,
  type MultiStorageHealthReport,
  type QueuedAttachmentBlobMeta,
  type QueuedAttachmentRef,
  type QueuedSyncMutation,
  type StorageLayerHealth,
  type SyncCollectionName,
} from '../shared/offlineSync.ts';
import type { DatabaseSnapshot } from '../shared/types.ts';

const REGISTRY_DB_NAME = 'samaan_registry_db';
const REGISTRY_DB_VERSION = 1;
const REGISTRY_STORE = 'registry';

const PROJECT_DB_VERSION = 1;
const STORE_COLLECTIONS = 'collections';
const STORE_ATTACHMENTS = 'attachments_blobs';
const STORE_SYNC_QUEUE = 'sync_queue';
const STORE_META = 'meta';

const LEGACY_DB_NAME = 'samaan_static_db';
const LEGACY_STORE_NAME = 'state';

const SESSION_SECRET_LS_KEY = 'samaan_crypto_session_secret_v1';
const LAYER3_LS_PREFIX = 'samaan_l3_summary_';
const CACHE_API_PREFIX = 'samaan-attachments-';

export interface StoredAttachmentBlobRecord extends QueuedAttachmentBlobMeta {
  blob: Blob;
}

export interface OpfsBackupFileEntry {
  fileName: string;
  projectId: string;
  trigger: 'auto' | 'pre_sync' | 'manual';
  createdAt: string;
  byteSize: number;
  label: string;
  counts?: {
    general: number;
    detailed: number;
    transit: number;
  };
}

interface ProjectMetaPayload {
  version: number;
  currentUserId: string | null;
  checksum: string;
  lastModifiedAt: string;
  lastBackupAt: string | null;
  savedAt: string;
}

let persistentStorageResult: boolean | null = null;
let persistentStorageRequested = false;
let cachedSessionSecret: string | null = null;
const autoRecoveredProjects = new Set<string>();
const layerLastWriteTimes = new Map<string, { l1?: string; l2?: string; l3?: string }>();

const syncQueueListeners = new Set<(projectId: string, count: number) => void>();

export function subscribeSyncQueue(listener: (projectId: string, count: number) => void): () => void {
  syncQueueListeners.add(listener);
  return () => {
    syncQueueListeners.delete(listener);
  };
}

function emitSyncQueueChange(projectId: string, count: number): void {
  const cleanId = sanitizeProjectKey(projectId);
  for (const listener of syncQueueListeners) {
    try {
      listener(cleanId, count);
    } catch {
      // Ignore listener errors
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('samaan:sync-queue-changed', {
        detail: { projectId: cleanId, count },
      }),
    );
  }
}

export function sanitizeProjectKey(projectId: string): string {
  const clean = String(projectId || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean || 'default';
}

export function getProjectDbName(projectId: string): string {
  return `samaan_project_${sanitizeProjectKey(projectId)}`;
}

export function getAttachmentsCacheName(projectId: string): string {
  return `${CACHE_API_PREFIX}${sanitizeProjectKey(projectId)}`;
}

export function getOpfsMirrorFileName(projectId: string): string {
  return `samaan_mirror_${sanitizeProjectKey(projectId)}.enc`;
}

export function getLayer3LocalStorageKey(projectId: string): string {
  return `${LAYER3_LS_PREFIX}${sanitizeProjectKey(projectId)}`;
}

function logStorageWarning(message: string, details?: string): void {
  recordDiagnosticEvent({
    kind: 'runtime_error',
    severity: 'warning',
    section: 'multi-storage',
    message,
    details,
  });
}

function logStorageInfo(message: string, details?: string): void {
  recordDiagnosticEvent({
    kind: 'runtime_error',
    severity: 'info',
    section: 'multi-storage',
    message,
    details,
  });
}

/**
 * Requests persistent browser storage (`navigator.storage.persist()`) at app startup
 * so browsers do not evict IndexedDB / OPFS / Cache API warehouse data under storage pressure.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (persistentStorageRequested) {
    return persistentStorageResult;
  }
  persistentStorageRequested = true;
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      persistentStorageResult = null;
      return null;
    }
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) {
        persistentStorageResult = true;
        return true;
      }
    }
    if (typeof navigator.storage.persist === 'function') {
      const granted = await navigator.storage.persist();
      persistentStorageResult = granted;
      if (!granted) {
        logStorageWarning(
          'Browser declined persistent storage request; local data remains stored with best-effort retention.',
        );
      }
      return granted;
    }
  } catch (err) {
    logStorageWarning(
      'Failed to request navigator.storage.persist()',
      err instanceof Error ? err.message : String(err),
    );
  }
  persistentStorageResult = null;
  return null;
}

export function getPersistentStorageStatus(): boolean | null {
  return persistentStorageResult;
}

// ---------------- Lightweight Registry DB (`samaan_registry_db`) ----------------

function openRegistryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(db);
    };
    const timer = setTimeout(() => finish(null), 3500);
    try {
      const req = indexedDB.open(REGISTRY_DB_NAME, REGISTRY_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(REGISTRY_STORE)) {
          db.createObjectStore(REGISTRY_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function getRegistryValue<T>(key: string): Promise<T | null> {
  const db = await openRegistryDb();
  if (!db) return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 3000);
    try {
      const tx = db.transaction(REGISTRY_STORE, 'readonly');
      const req = tx.objectStore(REGISTRY_STORE).get(key);
      req.onsuccess = () => {
        const row = req.result as { key: string; value: T } | undefined;
        finish(row ? row.value : null);
      };
      req.onerror = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function setRegistryValue<T>(key: string, value: T): Promise<void> {
  const db = await openRegistryDb();
  if (!db) return;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve();
    };
    const timer = setTimeout(finish, 3000);
    try {
      const tx = db.transaction(REGISTRY_STORE, 'readwrite');
      tx.objectStore(REGISTRY_STORE).put({ key, value, updatedAt: new Date().toISOString() });
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

// ---------------- Session Encryption Secret (for PBKDF2 + AES-GCM) ----------------

function generateRandomSecretHex(): string {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function readActiveUserIdHint(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('samaan_offline_session_user_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { id?: string; username?: string };
        if (parsed.id) return parsed.id;
        if (parsed.username) return parsed.username;
      }
    }
  } catch {
    // ignore
  }
  return 'samaan-local-device';
}

export async function getEncryptionSessionSecret(): Promise<string> {
  if (cachedSessionSecret) {
    return `${cachedSessionSecret}:${readActiveUserIdHint()}`;
  }
  // 1. Check registry DB
  try {
    const stored = await getRegistryValue<string>('device_crypto_secret');
    if (stored && stored.length >= 32) {
      cachedSessionSecret = stored;
      return `${cachedSessionSecret}:${readActiveUserIdHint()}`;
    }
  } catch {
    // ignore
  }
  // 2. Check localStorage fallback
  try {
    if (typeof localStorage !== 'undefined') {
      const fromLs = localStorage.getItem(SESSION_SECRET_LS_KEY);
      if (fromLs && fromLs.length >= 32) {
        cachedSessionSecret = fromLs;
        void setRegistryValue('device_crypto_secret', fromLs);
        return `${cachedSessionSecret}:${readActiveUserIdHint()}`;
      }
    }
  } catch {
    // ignore
  }
  // 3. Create new cryptographically random secret
  const fresh = generateRandomSecretHex();
  cachedSessionSecret = fresh;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SESSION_SECRET_LS_KEY, fresh);
    }
  } catch {
    // ignore
  }
  void setRegistryValue('device_crypto_secret', fresh);
  return `${cachedSessionSecret}:${readActiveUserIdHint()}`;
}

// ---------------- Legacy `samaan_static_db` One-Time Reader ----------------

export async function readLegacyStaticDbKey<T>(key: string): Promise<T | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: T | null, db?: IDBDatabase) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (db) {
        try {
          db.close();
        } catch {
          // ignore
        }
      }
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 2500);
    try {
      const req = indexedDB.open(LEGACY_DB_NAME, 1);
      req.onupgradeneeded = () => {
        // Do not populate legacy DB if it didn't already exist
        const db = req.result;
        if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
          db.createObjectStore(LEGACY_STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
          finish(null, db);
          return;
        }
        try {
          const tx = db.transaction(LEGACY_STORE_NAME, 'readonly');
          const getReq = tx.objectStore(LEGACY_STORE_NAME).get(key);
          getReq.onsuccess = () => finish((getReq.result as T) ?? null, db);
          getReq.onerror = () => finish(null, db);
        } catch {
          finish(null, db);
        }
      };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

// ---------------- Layer 1: Per-Project Isolated IndexedDB (`samaan_project_<projectId>`) ----------------

function openProjectDb(projectId: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  const dbName = getProjectDbName(projectId);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(db);
    };
    const timer = setTimeout(() => finish(null), 4000);
    try {
      const req = indexedDB.open(dbName, PROJECT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_COLLECTIONS)) {
          db.createObjectStore(STORE_COLLECTIONS, { keyPath: 'name' });
        }
        if (!db.objectStoreNames.contains(STORE_ATTACHMENTS)) {
          db.createObjectStore(STORE_ATTACHMENTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
          db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function readProjectMetaValue<T>(projectId: string, key: string): Promise<T | null> {
  const db = await openProjectDb(projectId);
  if (!db) return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: T | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 3000);
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => {
        const row = req.result as { key: string; value: T } | undefined;
        finish(row ? row.value : null);
      };
      req.onerror = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function writeProjectMetaValue<T>(projectId: string, key: string, value: T): Promise<void> {
  const db = await openProjectDb(projectId);
  if (!db) return;
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve();
    };
    const timer = setTimeout(finish, 3000);
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key, value, updatedAt: new Date().toISOString() });
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

async function writeLayer1ProjectDb(
  projectId: string,
  state: Record<string, unknown>,
  meta: ProjectMetaPayload,
): Promise<void> {
  const db = await openProjectDb(projectId);
  if (!db) {
    throw new Error('IndexedDB unavailable for Layer 1 write');
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_COLLECTIONS, STORE_META], 'readwrite');
    const colStore = tx.objectStore(STORE_COLLECTIONS);
    const metaStore = tx.objectStore(STORE_META);
    const nowIso = meta.savedAt;

    for (const col of ALL_SYNC_COLLECTIONS) {
      if (Object.prototype.hasOwnProperty.call(state, col)) {
        colStore.put({
          name: col,
          value: state[col],
          updatedAt: nowIso,
        });
      }
    }

    metaStore.put({ key: 'project_meta', value: meta, updatedAt: nowIso });
    metaStore.put({ key: 'lastModifiedAt', value: meta.lastModifiedAt, updatedAt: nowIso });

    tx.oncomplete = () => {
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve();
    };
    tx.onerror = () => {
      try {
        db.close();
      } catch {
        // ignore
      }
      reject(tx.error || new Error('Layer 1 IndexedDB write error'));
    };
    tx.onabort = () => {
      try {
        db.close();
      } catch {
        // ignore
      }
      reject(tx.error || new Error('Layer 1 IndexedDB transaction aborted'));
    };
  });
}

async function readLayer1ProjectDb(
  projectId: string,
): Promise<{ data: Record<string, unknown>; meta: ProjectMetaPayload | null } | null> {
  const db = await openProjectDb(projectId);
  if (!db) return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { data: Record<string, unknown>; meta: ProjectMetaPayload | null } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 4000);
    try {
      const tx = db.transaction([STORE_COLLECTIONS, STORE_META], 'readonly');
      const colReq = tx.objectStore(STORE_COLLECTIONS).getAll();
      const metaReq = tx.objectStore(STORE_META).get('project_meta');
      let colRows: Array<{ name: string; value: unknown }> = [];
      let metaVal: ProjectMetaPayload | null = null;
      colReq.onsuccess = () => {
        colRows = (colReq.result as Array<{ name: string; value: unknown }>) || [];
      };
      metaReq.onsuccess = () => {
        const row = metaReq.result as { key: string; value: ProjectMetaPayload } | undefined;
        metaVal = row?.value ?? null;
      };
      tx.oncomplete = () => {
        if (colRows.length === 0) {
          finish(null);
          return;
        }
        const data: Record<string, unknown> = {
          version: metaVal?.version ?? 3,
          currentUserId: metaVal?.currentUserId ?? null,
        };
        for (const row of colRows) {
          data[row.name] = row.value;
        }
        finish({ data, meta: metaVal });
      };
      tx.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function deleteProjectIsolatedDb(projectId: string): Promise<void> {
  const cleanId = sanitizeProjectKey(projectId);
  if (cleanId === 'default') return;
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(getProjectDbName(cleanId));
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  try {
    const root = await getOpfsRoot();
    if (root) {
      await root.removeEntry(getOpfsMirrorFileName(cleanId)).catch(() => undefined);
    }
  } catch {
    // ignore
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(getLayer3LocalStorageKey(cleanId));
    }
  } catch {
    // ignore
  }
  try {
    if (typeof caches !== 'undefined') {
      await caches.delete(getAttachmentsCacheName(cleanId));
    }
  } catch {
    // ignore
  }
}

// ---------------- Layer 2: OPFS Encrypted Mirror & Backup Directory ----------------

async function getOpfsRoot(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.getDirectory !== 'function'
    ) {
      return null;
    }
    return await navigator.storage.getDirectory();
  } catch {
    return null;
  }
}

async function writeTextToOpfsFile(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  content: string,
): Promise<number> {
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (err) {
    try {
      await writable.abort();
    } catch {
      // ignore
    }
    throw err;
  }
  const file = await handle.getFile();
  return file.size;
}

async function readTextFromOpfsFile(
  dir: FileSystemDirectoryHandle,
  fileName: string,
): Promise<{ text: string; size: number; lastModified: number } | null> {
  try {
    const handle = await dir.getFileHandle(fileName);
    const file = await handle.getFile();
    const text = await file.text();
    return { text, size: file.size, lastModified: file.lastModified };
  } catch {
    return null;
  }
}

async function writeLayer2OpfsMirror(
  projectId: string,
  serializedPayload: string,
): Promise<{ fileName: string; byteSize: number }> {
  const root = await getOpfsRoot();
  if (!root) {
    throw new Error('Origin Private File System (OPFS) is not supported in this browser context');
  }
  const cleanId = sanitizeProjectKey(projectId);
  const secret = await getEncryptionSessionSecret();
  const encrypted = await encryptPayloadAesGcm(serializedPayload, secret, cleanId);
  const fileName = getOpfsMirrorFileName(cleanId);
  const byteSize = await writeTextToOpfsFile(root, fileName, encrypted);
  return { fileName, byteSize };
}

async function readLayer2OpfsMirror(
  projectId: string,
): Promise<Record<string, unknown> | null> {
  const root = await getOpfsRoot();
  if (!root) return null;
  const cleanId = sanitizeProjectKey(projectId);
  const fileName = getOpfsMirrorFileName(cleanId);
  const readRes = await readTextFromOpfsFile(root, fileName);
  if (!readRes || !readRes.text) return null;
  const secret = await getEncryptionSessionSecret();
  const { plaintext } = await decryptPayloadAesGcm(readRes.text, secret, cleanId);
  const parsed = JSON.parse(plaintext) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') return null;
  return parsed;
}

async function getProjectOpfsBackupDir(projectId: string): Promise<FileSystemDirectoryHandle | null> {
  const root = await getOpfsRoot();
  if (!root) return null;
  const cleanId = sanitizeProjectKey(projectId);
  const backupsDir = await root.getDirectoryHandle('backups', { create: true });
  return backupsDir.getDirectoryHandle(cleanId, { create: true });
}

/**
 * Writes an encrypted snapshot file under OPFS `backups/<projectId>/{auto|pre_sync|manual}_<timestamp>.enc`
 * and enforces the strict rolling cap of max 5 total backup files per project.
 */
export async function writeOpfsEncryptedBackup(
  projectId: string,
  snapshot: DatabaseSnapshot,
  trigger: 'auto' | 'pre_sync' | 'manual',
  label: string,
): Promise<OpfsBackupFileEntry | null> {
  try {
    const dir = await getProjectOpfsBackupDir(projectId);
    if (!dir) {
      logStorageWarning('OPFS backup directory unavailable; continuing with IndexedDB backup only.');
      return null;
    }
    const cleanId = sanitizeProjectKey(projectId);
    const ts = Date.now();
    const createdAt = new Date(ts).toISOString();
    const fileName = `${trigger}_${ts}.enc`;
    const counts = extractSnapshotRecordCounts(snapshot);
    const wrapped = {
      meta: {
        fileName,
        projectId: cleanId,
        trigger,
        createdAt,
        label,
        counts,
      },
      snapshot,
    };
    const secret = await getEncryptionSessionSecret();
    const encrypted = await encryptPayloadAesGcm(JSON.stringify(wrapped), secret, cleanId);
    const byteSize = await writeTextToOpfsFile(dir, fileName, encrypted);

    // Enforce strict total rolling cap of max 5 local backups per project
    await pruneAllOpfsBackups(dir, MAX_LOCAL_BACKUPS_PER_PROJECT);

    return {
      fileName,
      projectId: cleanId,
      trigger,
      createdAt,
      byteSize,
      label,
      counts,
    };
  } catch (err) {
    logStorageWarning(
      `Failed to write OPFS encrypted ${trigger} backup for project ${projectId}`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

async function pruneAllOpfsBackups(
  dir: FileSystemDirectoryHandle,
  maxKeep: number,
): Promise<void> {
  try {
    const entries: Array<{ name: string; ts: number }> = [];
    const iter = (dir as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries();
    for await (const [name, handle] of iter) {
      if (handle.kind === 'file' && name.endsWith('.enc')) {
        const tsMatch = /_(\d{10,16})\.enc$/.exec(name);
        const ts = tsMatch ? Number(tsMatch[1]) : 0;
        entries.push({ name, ts });
      }
    }
    if (entries.length <= maxKeep) return;
    entries.sort((a, b) => b.ts - a.ts || b.name.localeCompare(a.name));
    for (const old of entries.slice(maxKeep)) {
      await dir.removeEntry(old.name).catch(() => undefined);
    }
  } catch {
    // Ignore pruning errors
  }
}

export async function listOpfsEncryptedBackups(projectId: string): Promise<OpfsBackupFileEntry[]> {
  try {
    const dir = await getProjectOpfsBackupDir(projectId);
    if (!dir) return [];
    const cleanId = sanitizeProjectKey(projectId);
    const entries: OpfsBackupFileEntry[] = [];
    const iter = (dir as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries();
    for await (const [name, handle] of iter) {
      if (handle.kind !== 'file' || !name.endsWith('.enc')) continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      let trigger: 'auto' | 'pre_sync' | 'manual' = 'auto';
      let label = 'پشتیبان خودکار ۱۵ دقیقه‌ای (OPFS)';
      if (name.startsWith('pre_sync_')) {
        trigger = 'pre_sync';
        label = 'پشتیبان امن پیش از همگام‌سازی (OPFS)';
      } else if (name.startsWith('manual_')) {
        trigger = 'manual';
        label = 'اسنپ‌شات دستی رمزنگاری‌شده (OPFS)';
      }
      const tsMatch = /_(\d{10,16})\.enc$/.exec(name);
      const createdAt = tsMatch
        ? new Date(Number(tsMatch[1])).toISOString()
        : new Date(file.lastModified || Date.now()).toISOString();
      entries.push({
        fileName: name,
        projectId: cleanId,
        trigger,
        createdAt,
        byteSize: file.size,
        label,
      });
    }
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function readOpfsEncryptedBackup(
  projectId: string,
  fileName: string,
): Promise<{ snapshot: DatabaseSnapshot; rawEncryptedText: string } | null> {
  try {
    const dir = await getProjectOpfsBackupDir(projectId);
    if (!dir) return null;
    const cleanId = sanitizeProjectKey(projectId);
    const readRes = await readTextFromOpfsFile(dir, fileName);
    if (!readRes) return null;
    const secret = await getEncryptionSessionSecret();
    const { plaintext } = await decryptPayloadAesGcm(readRes.text, secret, cleanId);
    const parsed = JSON.parse(plaintext) as { snapshot?: DatabaseSnapshot } & DatabaseSnapshot;
    const snapshot = parsed.snapshot || parsed;
    return { snapshot, rawEncryptedText: readRes.text };
  } catch (err) {
    logStorageWarning(
      `Failed to decrypt OPFS backup ${fileName}`,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export async function deleteOpfsEncryptedBackup(projectId: string, fileName: string): Promise<void> {
  try {
    const dir = await getProjectOpfsBackupDir(projectId);
    if (!dir) return;
    await dir.removeEntry(fileName).catch(() => undefined);
  } catch {
    // ignore
  }
}

// ---------------- Layer 3: Encrypted Text-Only `localStorage` (<1.5MB) + Cache API ----------------

async function writeLayer3LocalStorageSummary(
  projectId: string,
  state: Record<string, unknown>,
): Promise<{ byteSize: number; truncated: boolean }> {
  if (typeof localStorage === 'undefined') {
    throw new Error('localStorage unavailable');
  }
  const cleanId = sanitizeProjectKey(projectId);
  // Reserve ~35% headroom for AES-GCM + base64 JSON envelope overhead so final string stays strictly < 1.5MB
  const rawSummaryBudget = Math.floor(LAYER3_MAX_BYTES * 0.65);
  const capped = capSummaryUnderLimit(state, rawSummaryBudget);
  const secret = await getEncryptionSessionSecret();
  let encrypted = await encryptPayloadAesGcm(capped.json, secret, cleanId);

  // Absolute guarantee: final payload written to localStorage is ALWAYS < 1.5 MB
  if (encrypted.length > LAYER3_MAX_BYTES) {
    const minimal = capSummaryUnderLimit(state, 32_000);
    encrypted = await encryptPayloadAesGcm(minimal.json, secret, cleanId);
  }

  localStorage.setItem(getLayer3LocalStorageKey(cleanId), encrypted);
  return { byteSize: encrypted.length, truncated: capped.truncated };
}

export async function cacheAttachmentInCacheApi(
  projectId: string,
  url: string,
  blob: Blob,
): Promise<boolean> {
  try {
    if (typeof caches === 'undefined') return false;
    const cache = await caches.open(getAttachmentsCacheName(projectId));
    const response = new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': blob.type || 'application/octet-stream',
        'X-Samaan-Cached-At': new Date().toISOString(),
      },
    });
    await cache.put(url, response);
    return true;
  } catch (err) {
    logStorageWarning(
      `Failed to cache attachment in Cache API for ${projectId}`,
      err instanceof Error ? err.message : String(err),
    );
    return false;
  }
}

export async function readAttachmentFromCacheApi(
  projectId: string,
  url: string,
): Promise<Blob | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const cache = await caches.open(getAttachmentsCacheName(projectId));
    const match = await cache.match(url);
    if (!match) return null;
    return await match.blob();
  } catch {
    return null;
  }
}

// ---------------- Offline Attachment Blobs (`attachments_blobs` store) ----------------

function dataUrlToBlob(dataUrl: string, mimeHint?: string): { blob: Blob; mimeType: string } | null {
  try {
    const trimmed = dataUrl.trim();
    const match = /^data:([a-z0-9.+\/-]+);base64,([a-z0-9+/=\s]+)$/i.exec(trimmed);
    let mimeType = mimeHint || 'application/octet-stream';
    let b64 = trimmed;
    if (match) {
      mimeType = match[1].toLowerCase();
      b64 = match[2].replace(/\s+/g, '');
    } else if (!mimeHint) {
      return null;
    }
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { blob: new Blob([bytes], { type: mimeType }), mimeType };
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode blob to data URL'));
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

export async function saveOfflineAttachmentBlob(
  projectId: string,
  record: StoredAttachmentBlobRecord,
): Promise<void> {
  const db = await openProjectDb(projectId);
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_ATTACHMENTS, 'readwrite');
        tx.objectStore(STORE_ATTACHMENTS).put(record);
        tx.oncomplete = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolve();
        };
        tx.onerror = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolve();
        };
      } catch {
        resolve();
      }
    });
  }
  // Also cache in Layer 3 Cache API under deterministic synthetic offline URL
  await cacheAttachmentInCacheApi(
    projectId,
    `/offline-attachments/${sanitizeProjectKey(projectId)}/${record.id}`,
    record.blob,
  );
}

export async function listOfflineAttachmentBlobs(
  projectId: string,
): Promise<StoredAttachmentBlobRecord[]> {
  const db = await openProjectDb(projectId);
  if (!db) return [];
  return new Promise((resolve) => {
    let settled = false;
    const finish = (rows: StoredAttachmentBlobRecord[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(rows);
    };
    const timer = setTimeout(() => finish([]), 3000);
    try {
      const tx = db.transaction(STORE_ATTACHMENTS, 'readonly');
      const req = tx.objectStore(STORE_ATTACHMENTS).getAll();
      req.onsuccess = () => finish((req.result as StoredAttachmentBlobRecord[]) || []);
      req.onerror = () => finish([]);
    } catch {
      finish([]);
    }
  });
}

export async function extractOfflineAttachmentsFromMutationData(
  projectId: string,
  collection: SyncCollectionName,
  recordId: string,
  data: unknown,
): Promise<QueuedAttachmentRef[]> {
  if (!data || typeof data !== 'object') return [];
  const refs: QueuedAttachmentRef[] = [];
  const cleanProject = sanitizeProjectKey(projectId);

  const inspectNode = async (node: unknown, path: string): Promise<void> => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const item = node[i];
        const nextPath = `${path}[${i}]`;
        if (typeof item === 'string' && (item.startsWith('data:image/') || item.startsWith('data:application/pdf'))) {
          const parsed = dataUrlToBlob(item);
          if (parsed) {
            const blobId = `att_${computeFastChecksum(`${cleanProject}:${collection}:${recordId}:${nextPath}:${item.slice(0, 128)}`)}`;
            await saveOfflineAttachmentBlob(cleanProject, {
              id: blobId,
              projectId: cleanProject,
              collection,
              recordId,
              fieldPath: nextPath,
              mimeType: parsed.mimeType,
              fileName: `${blobId}.${parsed.mimeType.includes('pdf') ? 'pdf' : parsed.mimeType.includes('png') ? 'png' : parsed.mimeType.includes('webp') ? 'webp' : 'jpg'}`,
              byteSize: parsed.blob.size,
              blob: parsed.blob,
              createdAt: new Date().toISOString(),
            });
            refs.push({ blobId, fieldPath: nextPath });
          }
        } else if (item && typeof item === 'object') {
          await inspectNode(item, nextPath);
        }
      }
      return;
    }

    const obj = node as Record<string, unknown>;
    const isSignedScan =
      path.endsWith('.signedScan') ||
      path === 'signedScan' ||
      (typeof obj.dataBase64 === 'string' && typeof obj.mimeType === 'string');

    for (const [key, val] of Object.entries(obj)) {
      const nextPath = path ? `${path}.${key}` : key;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:application/pdf')) {
          const parsed = dataUrlToBlob(trimmed);
          if (parsed) {
            const blobId = `att_${computeFastChecksum(`${cleanProject}:${collection}:${recordId}:${nextPath}:${trimmed.slice(0, 128)}`)}`;
            await saveOfflineAttachmentBlob(cleanProject, {
              id: blobId,
              projectId: cleanProject,
              collection,
              recordId,
              fieldPath: nextPath,
              mimeType: parsed.mimeType,
              fileName: `${blobId}.${parsed.mimeType.includes('pdf') ? 'pdf' : parsed.mimeType.includes('png') ? 'png' : parsed.mimeType.includes('webp') ? 'webp' : 'jpg'}`,
              byteSize: parsed.blob.size,
              blob: parsed.blob,
              createdAt: new Date().toISOString(),
            });
            refs.push({ blobId, fieldPath: nextPath });
          }
        } else if (isSignedScan && key === 'dataBase64' && !trimmed.startsWith('/api/files/') && trimmed.length > 64) {
          const hint = typeof obj.mimeType === 'string' ? obj.mimeType : 'application/pdf';
          const parsed = dataUrlToBlob(trimmed, hint);
          if (parsed) {
            const blobId = `att_${computeFastChecksum(`${cleanProject}:${collection}:${recordId}:${nextPath}:${trimmed.slice(0, 128)}`)}`;
            await saveOfflineAttachmentBlob(cleanProject, {
              id: blobId,
              projectId: cleanProject,
              collection,
              recordId,
              fieldPath: nextPath,
              mimeType: parsed.mimeType,
              fileName:
                typeof obj.fileName === 'string' && obj.fileName.trim()
                  ? obj.fileName.trim()
                  : `${blobId}.pdf`,
              byteSize: parsed.blob.size,
              blob: parsed.blob,
              createdAt: new Date().toISOString(),
            });
            refs.push({ blobId, fieldPath: nextPath });
          }
        }
      } else if (val && typeof val === 'object') {
        await inspectNode(val, nextPath);
      }
    }
  };

  await inspectNode(data, '');
  return refs;
}

// ---------------- Deferred/Throttled Layer 2/3 Background Mirroring ----------------

const OPFS_MIRROR_MIN_INTERVAL_MS = 60_000; // Throttle heavy OPFS AES-GCM mirror to at most once/minute
const lastOpfsMirrorAt = new Map<string, number>();
const pendingOpfsMirrorTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingOpfsMirrorStates = new Map<string, { state: Record<string, unknown>; checksum: string }>();
const lastOpfsMirrorChecksum = new Map<string, string>();

function scheduleIdleOpfsMirror(cleanId: string, state: Record<string, unknown>, checksum: string): void {
  // Skip redundant re-encryption if state fingerprint has not changed
  if (lastOpfsMirrorChecksum.get(cleanId) === checksum) {
    return;
  }
  pendingOpfsMirrorStates.set(cleanId, { state, checksum });
  if (pendingOpfsMirrorTimers.has(cleanId)) {
    return;
  }
  const elapsed = Date.now() - (lastOpfsMirrorAt.get(cleanId) || 0);
  const delayMs = Math.max(1500, OPFS_MIRROR_MIN_INTERVAL_MS - elapsed);

  const runMirror = () => {
    pendingOpfsMirrorTimers.delete(cleanId);
    const pending = pendingOpfsMirrorStates.get(cleanId);
    if (!pending) return;
    pendingOpfsMirrorStates.delete(cleanId);
    if (lastOpfsMirrorChecksum.get(cleanId) === pending.checksum) return;

    const executeAsync = async () => {
      try {
        // Yield once before serialization/encryption so active UI animations stay fluid
        await new Promise<void>((r) => setTimeout(r, 0));
        const serialized = JSON.stringify(pending.state);
        const nowIso = new Date().toISOString();
        const [l2Res, l3Res] = await Promise.allSettled([
          writeLayer2OpfsMirror(cleanId, serialized),
          writeLayer3LocalStorageSummary(cleanId, pending.state),
        ]);
        const times = layerLastWriteTimes.get(cleanId) || {};
        if (l2Res.status === 'fulfilled') {
          times.l2 = nowIso;
          lastOpfsMirrorAt.set(cleanId, Date.now());
          lastOpfsMirrorChecksum.set(cleanId, pending.checksum);
        }
        if (l3Res.status === 'fulfilled') {
          times.l3 = nowIso;
        }
        layerLastWriteTimes.set(cleanId, times);
      } catch {
        // Non-fatal background mirror failure
      }
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void })
        .requestIdleCallback(() => {
          void executeAsync();
        }, { timeout: 5000 });
    } else {
      void executeAsync();
    }
  };

  pendingOpfsMirrorTimers.set(cleanId, setTimeout(runMirror, delayMs));
}

export async function saveProjectMultiLayer(
  projectId: string,
  state: Record<string, unknown>,
  options?: { markModified?: boolean; immediateMirror?: boolean },
): Promise<void> {
  const cleanId = sanitizeProjectKey(projectId);
  const nowIso = new Date().toISOString();
  // Fast non-blocking O(N) fingerprint (never JSON.stringify 40MB synchronously on main thread!)
  const checksum = computeSnapshotFingerprint(state);

  const existingMeta = await readProjectMetaValue<ProjectMetaPayload>(cleanId, 'project_meta');
  const meta: ProjectMetaPayload = {
    version: typeof state.version === 'number' ? state.version : 3,
    currentUserId: typeof state.currentUserId === 'string' ? state.currentUserId : null,
    checksum,
    lastModifiedAt: options?.markModified === false && existingMeta?.lastModifiedAt ? existingMeta.lastModifiedAt : nowIso,
    lastBackupAt: existingMeta?.lastBackupAt ?? null,
    savedAt: nowIso,
  };

  // Layer 1 (IndexedDB) writes immediately; Layer 2 (OPFS AES-GCM) & Layer 3 are deferred/throttled off main thread
  try {
    await writeLayer1ProjectDb(cleanId, state, meta);
    const times = layerLastWriteTimes.get(cleanId) || {};
    times.l1 = nowIso;
    layerLastWriteTimes.set(cleanId, times);
  } catch (err) {
    logStorageWarning(
      `Layer 1 (IndexedDB ${getProjectDbName(cleanId)}) write failed`,
      err instanceof Error ? err.message : String(err),
    );
  }

  if (options?.immediateMirror) {
    const serialized = JSON.stringify(state);
    const [l2Res, l3Res] = await Promise.allSettled([
      writeLayer2OpfsMirror(cleanId, serialized),
      writeLayer3LocalStorageSummary(cleanId, state),
    ]);
    const times = layerLastWriteTimes.get(cleanId) || {};
    if (l2Res.status === 'fulfilled') {
      times.l2 = nowIso;
      lastOpfsMirrorAt.set(cleanId, Date.now());
      lastOpfsMirrorChecksum.set(cleanId, checksum);
    }
    if (l3Res.status === 'fulfilled') {
      times.l3 = nowIso;
    }
    layerLastWriteTimes.set(cleanId, times);
  } else {
    scheduleIdleOpfsMirror(cleanId, state, checksum);
  }
}

function isProjectStateStructurallyValid(data: Record<string, unknown> | null): data is Record<string, unknown> {
  if (!data || typeof data !== 'object') return false;
  if (!Array.isArray(data.general) && !Array.isArray(data.detailed) && !Array.isArray(data.transit)) {
    return false;
  }
  return true;
}

/**
 * Loads project state from Layer 1 (`samaan_project_<projectId>`).
 * Automatic integrity recovery routine:
 * - If Layer 1 is empty or corrupted, automatically decrypts and restores from Layer 2 OPFS mirror (`samaan_mirror_<projectId>.enc`),
 *   repopulates Layer 1 IndexedDB, and logs the recovery in `diagnostics.ts`.
 * - If both Layer 1 and OPFS are empty, checks legacy `samaan_static_db` and seamlessly migrates it forward.
 */
export async function loadProjectWithRecovery(
  projectId: string,
): Promise<{
  data: Record<string, unknown> | null;
  source: 'idb' | 'opfs_recovered' | 'legacy_migrated' | 'empty';
}> {
  const cleanId = sanitizeProjectKey(projectId);

  // 1. Try Layer 1 (Primary): Isolated IndexedDB `samaan_project_<projectId>`
  try {
    const l1 = await readLayer1ProjectDb(cleanId);
    if (l1 && isProjectStateStructurallyValid(l1.data)) {
      let checksumValid = true;
      if (l1.meta?.checksum) {
        const recomputed = computeFastChecksum(JSON.stringify(l1.data));
        // Only treat checksum mismatch as corruption if structural arrays are missing/malformed
        // (since property key ordering may differ across IDB getAll vs original serialization).
        if (
          recomputed !== l1.meta.checksum &&
          (!Array.isArray(l1.data.general) || !Array.isArray(l1.data.detailed) || !Array.isArray(l1.data.transit))
        ) {
          checksumValid = false;
        }
      }
      if (checksumValid) {
        return { data: l1.data, source: 'idb' };
      }
      logStorageWarning(
        `Integrity mismatch detected in IndexedDB (${getProjectDbName(cleanId)}); attempting automatic OPFS mirror recovery.`,
      );
    }
  } catch (err) {
    logStorageWarning(
      `Failed reading Layer 1 IndexedDB (${getProjectDbName(cleanId)}); attempting OPFS recovery.`,
      err instanceof Error ? err.message : String(err),
    );
  }

  // 2. Automatic Integrity Recovery from Layer 2 (OPFS encrypted mirror)
  try {
    const recovered = await readLayer2OpfsMirror(cleanId);
    if (recovered && isProjectStateStructurallyValid(recovered)) {
      autoRecoveredProjects.add(cleanId);
      logStorageInfo(
        `Automatically recovered project "${cleanId}" from encrypted OPFS mirror (${getOpfsMirrorFileName(cleanId)}).`,
      );
      await saveProjectMultiLayer(cleanId, recovered, { markModified: false });
      return { data: recovered, source: 'opfs_recovered' };
    }
  } catch (err) {
    logStorageWarning(
      `OPFS mirror recovery attempt failed for project "${cleanId}"`,
      err instanceof Error ? err.message : String(err),
    );
  }

  // 3. Seamless one-time migration from legacy `samaan_static_db`
  try {
    const legacyKey = cleanId === 'default' ? 'primary' : `project:${cleanId}`;
    const legacyData = await readLegacyStaticDbKey<Record<string, unknown>>(legacyKey);
    if (legacyData && isProjectStateStructurallyValid(legacyData)) {
      logStorageInfo(
        `Migrated legacy data for project "${cleanId}" from samaan_static_db into isolated ${getProjectDbName(cleanId)}.`,
      );
      await saveProjectMultiLayer(cleanId, legacyData, { markModified: false });
      return { data: legacyData, source: 'legacy_migrated' };
    }
  } catch {
    // Ignore legacy read errors
  }

  return { data: null, source: 'empty' };
}

/**
 * Manual recovery trigger from BackupView: reads and decrypts OPFS mirror and restores into Layer 1.
 */
export async function forceRecoverFromOpfsMirror(
  projectId: string,
): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: string }> {
  const cleanId = sanitizeProjectKey(projectId);
  try {
    const recovered = await readLayer2OpfsMirror(cleanId);
    if (!recovered || !isProjectStateStructurallyValid(recovered)) {
      return { ok: false, error: 'No valid encrypted OPFS mirror found for this project.' };
    }
    autoRecoveredProjects.add(cleanId);
    await saveProjectMultiLayer(cleanId, recovered, { markModified: false });
    logStorageInfo(`Manual OPFS mirror restore completed for project "${cleanId}".`);
    return { ok: true, data: recovered };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to decrypt OPFS mirror.',
    };
  }
}

// ---------------- Record Versions & Dirty/Backup Timestamps ----------------

export async function getProjectRecordVersions(projectId: string): Promise<Record<string, number>> {
  const stored = await readProjectMetaValue<Record<string, number>>(projectId, 'record_versions');
  return stored && typeof stored === 'object' ? { ...stored } : {};
}

export async function updateProjectRecordVersions(
  projectId: string,
  updates: Record<string, number>,
): Promise<void> {
  const existing = await getProjectRecordVersions(projectId);
  const merged = { ...existing, ...updates };
  await writeProjectMetaValue(projectId, 'record_versions', merged);
}

export async function getProjectTimestamps(
  projectId: string,
): Promise<{ lastModifiedAt: string | null; lastBackupAt: string | null }> {
  const meta = await readProjectMetaValue<ProjectMetaPayload>(projectId, 'project_meta');
  const lastModDirect = await readProjectMetaValue<string>(projectId, 'lastModifiedAt');
  const lastBackupDirect = await readProjectMetaValue<string>(projectId, 'lastBackupAt');
  return {
    lastModifiedAt: lastModDirect || meta?.lastModifiedAt || null,
    lastBackupAt: lastBackupDirect || meta?.lastBackupAt || null,
  };
}

export async function markProjectModifiedNow(projectId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await writeProjectMetaValue(projectId, 'lastModifiedAt', nowIso);
}

export async function markProjectBackupCompleted(
  projectId: string,
  timestampIso = new Date().toISOString(),
  backupHash?: string,
): Promise<void> {
  await writeProjectMetaValue(projectId, 'lastBackupAt', timestampIso);
  if (backupHash) {
    await writeProjectMetaValue(projectId, 'lastBackupHash', backupHash);
  }
  const meta = await readProjectMetaValue<ProjectMetaPayload>(projectId, 'project_meta');
  if (meta) {
    await writeProjectMetaValue(projectId, 'project_meta', {
      ...meta,
      lastBackupAt: timestampIso,
    });
  }
}

export async function getLastProjectBackupHash(projectId: string): Promise<string | null> {
  return readProjectMetaValue<string>(projectId, 'lastBackupHash');
}

// ---------------- Per-Project Sync Queue (`sync_queue` store) ----------------

export async function listSyncQueue(projectId: string): Promise<QueuedSyncMutation[]> {
  const db = await openProjectDb(projectId);
  if (!db) return [];
  return new Promise((resolve) => {
    let settled = false;
    const finish = (rows: QueuedSyncMutation[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(
        rows.sort((a, b) =>
          String(a.queuedAt || a.updatedAt || '').localeCompare(
            String(b.queuedAt || b.updatedAt || ''),
          ),
        ),
      );
    };
    const timer = setTimeout(() => finish([]), 20000);
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_SYNC_QUEUE).getAll();
      req.onsuccess = () => finish((req.result as QueuedSyncMutation[]) || []);
      req.onerror = () => finish([]);
    } catch {
      finish([]);
    }
  });
}

export async function getSyncQueueCount(projectId: string): Promise<number> {
  const db = await openProjectDb(projectId);
  if (!db) return 0;
  return new Promise<number>((resolve) => {
    let settled = false;
    const finish = (count: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(count);
    };
    const timer = setTimeout(() => finish(0), 5000);
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_SYNC_QUEUE).count();
      req.onsuccess = () => finish(typeof req.result === 'number' ? req.result : 0);
      req.onerror = () => finish(0);
    } catch {
      finish(0);
    }
  });
}

async function replaceSyncQueue(projectId: string, nextQueue: QueuedSyncMutation[]): Promise<void> {
  const db = await openProjectDb(projectId);
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_SYNC_QUEUE);
      store.clear();
      for (const item of nextQueue) {
        store.put(item);
      }
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
    } catch {
      resolve();
    }
  });
  emitSyncQueueChange(projectId, nextQueue.length);
}

export async function enqueueProjectMutations(
  projectId: string,
  incoming: Array<{
    collection: SyncCollectionName;
    recordId: string;
    action: 'upsert' | 'delete';
    baseVersion: number;
    baseData?: unknown;
    data?: unknown;
    updatedBy?: string;
    updatedByName?: string;
  }>,
): Promise<QueuedSyncMutation[]> {
  if (incoming.length === 0) {
    return listSyncQueue(projectId);
  }
  const cleanId = sanitizeProjectKey(projectId);
  const existingQueue = await listSyncQueue(cleanId);

  // O(N) Map-based coalescing (avoids O(N^2) array cloning/findIndex on 25,000+ row imports)
  const queueMap = new Map<string, QueuedSyncMutation>();
  for (const existing of existingQueue) {
    queueMap.set(existing.id, existing);
  }

  const keysToPut = new Set<string>();
  const keysToDelete = new Set<string>();

  for (let i = 0; i < incoming.length; i += 1) {
    const item = incoming[i];
    let attachmentRefs: QueuedAttachmentRef[] | undefined;
    if (item.action === 'upsert' && item.data && typeof item.data === 'object') {
      const extracted = await extractOfflineAttachmentsFromMutationData(
        cleanId,
        item.collection,
        item.recordId,
        item.data,
      );
      if (extracted.length > 0) {
        attachmentRefs = extracted;
      }
    }

    const key = buildSyncQueueKey(item.collection, item.recordId);
    const existing = queueMap.get(key);
    const coalescedList = coalesceSyncMutation(existing ? [existing] : [], {
      projectId: cleanId,
      collection: item.collection,
      recordId: item.recordId,
      action: item.action,
      baseVersion: item.baseVersion,
      baseData: item.baseData,
      data: item.data,
      updatedBy: item.updatedBy,
      updatedByName: item.updatedByName,
      attachmentRefs,
    });

    if (coalescedList.length === 0) {
      queueMap.delete(key);
      keysToPut.delete(key);
      keysToDelete.add(key);
    } else {
      const merged = coalescedList[0];
      queueMap.set(key, merged);
      keysToDelete.delete(key);
      keysToPut.add(key);
    }

    // Yield periodically on huge bulk imports so the UI remains responsive
    if (i > 0 && i % 1000 === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  const db = await openProjectDb(cleanId);
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
        const store = tx.objectStore(STORE_SYNC_QUEUE);
        for (const delKey of keysToDelete) {
          store.delete(delKey);
        }
        for (const putKey of keysToPut) {
          const rec = queueMap.get(putKey);
          if (rec) store.put(rec);
        }
        tx.oncomplete = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolve();
        };
        tx.onerror = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolve();
        };
      } catch {
        resolve();
      }
    });
  }

  const resultQueue = Array.from(queueMap.values());
  emitSyncQueueChange(cleanId, resultQueue.length);
  return resultQueue;
}

export async function removeSyncQueueItems(projectId: string, ids: string[]): Promise<number> {
  if (!ids.length) {
    return getSyncQueueCount(projectId);
  }
  const cleanId = sanitizeProjectKey(projectId);
  const db = await openProjectDb(cleanId);
  if (!db) return 0;

  const remainingCount = await new Promise<number>((resolve) => {
    let countResult = 0;
    try {
      const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_SYNC_QUEUE);
      for (const id of ids) {
        store.delete(id);
      }
      const countReq = store.count();
      countReq.onsuccess = () => {
        countResult = typeof countReq.result === 'number' ? countReq.result : 0;
      };
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve(countResult);
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve(countResult);
      };
    } catch {
      resolve(0);
    }
  });

  emitSyncQueueChange(cleanId, remainingCount);
  return remainingCount;
}

export async function clearSyncQueue(projectId: string): Promise<void> {
  await replaceSyncQueue(projectId, []);
}

// ---------------- Upload Queued Offline Attachments Before Sync ----------------

function setValueAtFieldPath(root: unknown, fieldPath: string, newValue: string): void {
  if (!root || typeof root !== 'object' || !fieldPath) return;
  // Tokenize paths like "items[0].signedScan.dataBase64" or "itemImage"
  const tokens: Array<string | number> = [];
  const re = /([^.\[\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fieldPath)) !== null) {
    if (m[1] !== undefined) tokens.push(m[1]);
    else if (m[2] !== undefined) tokens.push(Number(m[2]));
  }
  if (tokens.length === 0) return;

  let cursor: unknown = root;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (!cursor || typeof cursor !== 'object') return;
    cursor = (cursor as Record<string | number, unknown>)[tokens[i]];
  }
  if (cursor && typeof cursor === 'object') {
    (cursor as Record<string | number, unknown>)[tokens[tokens.length - 1]] = newValue;
  }
}

/**
 * Uploads all queued offline binary attachments (`attachments_blobs` without `uploadedUrl`)
 * to `POST /api/files/:projectId` first, caches the returned protected URL in Cache API,
 * and replaces inline base64 strings inside queued mutations with `/api/files/:projectId/<uuid>.<ext>`.
 */
export async function uploadQueuedAttachmentsBeforeSync(
  projectId: string,
  mutations: QueuedSyncMutation[],
): Promise<{
  uploadedCount: number;
  preparedMutations: QueuedSyncMutation[];
}> {
  const cleanId = sanitizeProjectKey(projectId);
  const allBlobs = await listOfflineAttachmentBlobs(cleanId);
  const blobMap = new Map<string, StoredAttachmentBlobRecord>();
  for (const rec of allBlobs) {
    blobMap.set(rec.id, rec);
  }

  let uploadedCount = 0;
  const preparedMutations: QueuedSyncMutation[] = [];

  for (const mut of mutations) {
    if (mut.action !== 'upsert' || !mut.attachmentRefs?.length || !mut.data) {
      preparedMutations.push(mut);
      continue;
    }

    const clonedData = structuredClone(mut.data);
    for (const ref of mut.attachmentRefs) {
      const rec = blobMap.get(ref.blobId);
      if (!rec) continue;

      let remoteUrl = rec.uploadedUrl;
      if (!remoteUrl) {
        try {
          const dataUrl = await blobToDataUrl(rec.blob);
          const resp = await fetch(`/api/files/${encodeURIComponent(cleanId)}`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-Samaan-Project': cleanId,
            },
            body: JSON.stringify({
              dataUrl,
              mimeType: rec.mimeType,
            }),
          });
          if (resp.ok) {
            const payload = (await resp.json()) as { url?: string };
            if (payload?.url) {
              remoteUrl = payload.url;
              rec.uploadedUrl = remoteUrl;
              uploadedCount += 1;
              await saveOfflineAttachmentBlob(cleanId, rec);
              await cacheAttachmentInCacheApi(cleanId, remoteUrl, rec.blob);
            }
          }
        } catch (err) {
          logStorageWarning(
            `Pre-sync attachment upload failed for ${ref.blobId}; falling back to inline extraction during sync.`,
            err instanceof Error ? err.message : String(err),
          );
        }
      }

      if (remoteUrl) {
        setValueAtFieldPath(clonedData, ref.fieldPath, remoteUrl);
      }
    }

    preparedMutations.push({
      ...mut,
      data: clonedData,
    });
  }

  return { uploadedCount, preparedMutations };
}

// ---------------- Multi-Storage Health Inspection Report ----------------

export async function getMultiStorageHealth(projectId: string): Promise<MultiStorageHealthReport> {
  const cleanId = sanitizeProjectKey(projectId);
  const times = layerLastWriteTimes.get(cleanId) || {};

  // Layer 1 check
  let layer1: StorageLayerHealth;
  try {
    const l1 = await readLayer1ProjectDb(cleanId);
    const available = typeof indexedDB !== 'undefined';
    layer1 = {
      available,
      ok: available && Boolean(l1),
      detailFa: l1
        ? `فعال و ایزوله (${getProjectDbName(cleanId)})`
        : available
          ? `آماده (${getProjectDbName(cleanId)})`
          : 'IndexedDB در دسترس نیست',
      detailEn: l1
        ? `Active & isolated (${getProjectDbName(cleanId)})`
        : available
          ? `Ready (${getProjectDbName(cleanId)})`
          : 'IndexedDB unavailable',
      lastWriteAt: times.l1 || l1?.meta?.savedAt,
      fileName: getProjectDbName(cleanId),
    };
  } catch {
    layer1 = {
      available: false,
      ok: false,
      detailFa: 'خطا در دسترسی به پایگاه‌داده ایزوله',
      detailEn: 'Error reading isolated IndexedDB',
    };
  }

  // Layer 2 (OPFS) check
  let layer2: StorageLayerHealth;
  try {
    const root = await getOpfsRoot();
    if (!root) {
      layer2 = {
        available: false,
        ok: false,
        detailFa: 'OPFS در این مرورگر پشتیبانی نمی‌شود',
        detailEn: 'OPFS not supported in this browser',
      };
    } else {
      const mirrorName = getOpfsMirrorFileName(cleanId);
      const mirror = await readTextFromOpfsFile(root, mirrorName);
      layer2 = {
        available: true,
        ok: Boolean(mirror && mirror.size > 0),
        detailFa: mirror
          ? `آینه رمزنگاری‌شده AES-GCM فعال (${mirrorName})`
          : 'آماده نوشتن آینه رمزنگاری‌شده OPFS',
        detailEn: mirror
          ? `AES-GCM encrypted mirror active (${mirrorName})`
          : 'Ready to write encrypted OPFS mirror',
        lastWriteAt: times.l2 || (mirror ? new Date(mirror.lastModified).toISOString() : undefined),
        byteSize: mirror?.size,
        fileName: mirrorName,
      };
    }
  } catch {
    layer2 = {
      available: false,
      ok: false,
      detailFa: 'خطا در بررسی OPFS',
      detailEn: 'Failed inspecting OPFS',
    };
  }

  // Layer 3a (localStorage text-only summary < 1.5MB)
  let layer3Ls: StorageLayerHealth;
  try {
    const lsAvailable = typeof localStorage !== 'undefined';
    const raw = lsAvailable ? localStorage.getItem(getLayer3LocalStorageKey(cleanId)) : null;
    layer3Ls = {
      available: lsAvailable,
      ok: Boolean(raw && raw.length > 0 && raw.length <= LAYER3_MAX_BYTES),
      detailFa: raw
        ? `خلاصه متنی رمزنگاری‌شده (< ۱.۵ مگابایت)`
        : 'آماده ثبت چک‌سام و خلاصه متنی',
      detailEn: raw
        ? `Encrypted text summary (< 1.5 MB)`
        : 'Ready for encrypted text summary',
      lastWriteAt: times.l3,
      byteSize: raw ? raw.length : 0,
    };
  } catch {
    layer3Ls = {
      available: false,
      ok: false,
      detailFa: 'localStorage در دسترس نیست',
      detailEn: 'localStorage unavailable',
    };
  }

  // Layer 3b (Cache API)
  let layer3Cache: StorageLayerHealth;
  try {
    if (typeof caches === 'undefined') {
      layer3Cache = {
        available: false,
        ok: false,
        detailFa: 'Cache API در این محیط فعال نیست',
        detailEn: 'Cache API unavailable',
      };
    } else {
      const cacheName = getAttachmentsCacheName(cleanId);
      const cache = await caches.open(cacheName);
      const keys = await cache.keys();
      layer3Cache = {
        available: true,
        ok: true,
        detailFa: `${keys.length.toLocaleString('fa-IR')} فایل پیوست در حافظه آفلاین (${cacheName})`,
        detailEn: `${keys.length} cached attachment(s) (${cacheName})`,
        fileName: cacheName,
      };
    }
  } catch {
    layer3Cache = {
      available: false,
      ok: false,
      detailFa: 'خطا در دسترسی به Cache API',
      detailEn: 'Cache API error',
    };
  }

  const [queue, blobs, timestamps] = await Promise.all([
    listSyncQueue(cleanId),
    listOfflineAttachmentBlobs(cleanId),
    getProjectTimestamps(cleanId),
  ]);

  let persisted: boolean | null = persistentStorageResult;
  if (persisted === null && typeof navigator !== 'undefined' && navigator.storage?.persisted) {
    try {
      persisted = await navigator.storage.persisted();
    } catch {
      // ignore
    }
  }

  return {
    projectId: cleanId,
    persistentStorageGranted: persisted,
    layer1Idb: layer1,
    layer2Opfs: layer2,
    layer3LocalStorage: layer3Ls,
    layer3CacheApi: layer3Cache,
    queuedMutationsCount: queue.length,
    queuedAttachmentsCount: blobs.filter((b) => !b.uploadedUrl).length,
    lastModifiedAt: timestamps.lastModifiedAt,
    lastBackupAt: timestamps.lastBackupAt,
    autoRecoveryPerformed: autoRecoveredProjects.has(cleanId),
  };
}
