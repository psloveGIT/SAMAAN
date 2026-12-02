/**
 * Pure, cross-runtime (Browser + Node) utilities for SAMAAN's Step 3 offline engine:
 * - Deterministic sync queue coalescing (preserving baseVersion)
 * - Side-by-side record diff & per-field merge for conflict resolution
 * - Binary stripping & strict < 1.5MB Layer 3 localStorage capping
 * - Collection-level diff extraction across all 19 SAMAAN collections
 * - 15-minute dirty-checked automated backup scheduling
 * - Web Crypto AES-GCM + PBKDF2 authenticated encryption/decryption
 */

export const AUTO_BACKUP_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes (900,000 ms)
export const MAX_LOCAL_BACKUPS_PER_PROJECT = 5; // Strict rolling cap of max 5 local backups per project
export const MAX_AUTO_BACKUPS_PER_PROJECT = MAX_LOCAL_BACKUPS_PER_PROJECT;
export const LAYER3_MAX_BYTES = 1_500_000; // Strictly capped under 1.5 MB for localStorage
export const AUTO_SYNC_DEBOUNCE_MS = 1_800; // Batch rapid local edits (1.5–2s)
export const AUTO_SYNC_PERIODIC_MS = 60_000; // Silent background check every 60s
export const SYNC_RETRY_BACKOFF_MS = [5_000, 15_000, 30_000, 60_000] as const;

export const LEGACY_EDITOR_FALLBACK_FA = 'نسخه قبلی سامانه';
export const LEGACY_EDITOR_FALLBACK_EN = 'Previous system record';

export function getSyncRetryDelayMs(attemptIndex: number): number {
  const safeIdx = Math.max(0, Math.floor(attemptIndex));
  return SYNC_RETRY_BACKOFF_MS[Math.min(safeIdx, SYNC_RETRY_BACKOFF_MS.length - 1)];
}

export function formatEditorAttribution(
  displayName: string | null | undefined,
  username: string | null | undefined,
  isFa: boolean,
): string {
  const cleanName = String(displayName || '').trim();
  const cleanUser = String(username || '').trim();
  const isSystemPlaceholder =
    !cleanName &&
    (!cleanUser ||
      cleanUser.toLowerCase() === 'system' ||
      cleanUser.toLowerCase() === 'json_migration');

  if (isSystemPlaceholder) {
    return isFa ? LEGACY_EDITOR_FALLBACK_FA : LEGACY_EDITOR_FALLBACK_EN;
  }
  if (cleanName && cleanUser && cleanName.toLowerCase() !== cleanUser.toLowerCase()) {
    return `${cleanName} (${cleanUser})`;
  }
  return cleanName || cleanUser || (isFa ? LEGACY_EDITOR_FALLBACK_FA : LEGACY_EDITOR_FALLBACK_EN);
}

export const ALL_SYNC_COLLECTIONS = [
  'users',
  'general',
  'detailed',
  'transit',
  'packingMeta',
  'categories',
  'auditLogs',
  'trash',
  'opiInvitations',
  'siteEntryMinutes',
  'opiMinutes',
  'osdrReports',
  'substitutions',
  'gcvDocuments',
  'mivDocuments',
  'bmrDocuments',
  'materialEstimates',
  'periodicInspections',
  'customFormSubmissions',
] as const;

export type SyncCollectionName = (typeof ALL_SYNC_COLLECTIONS)[number];

export type SyncMutationAction = 'upsert' | 'delete';

export interface QueuedAttachmentRef {
  blobId: string;
  fieldPath: string;
}

export interface QueuedSyncMutation {
  id: string; // `${collection}::${recordId}`
  projectId: string;
  collection: SyncCollectionName;
  recordId: string;
  action: SyncMutationAction;
  baseVersion: number;
  baseData?: unknown;
  data?: unknown;
  queuedAt: string;
  updatedAt: string;
  updatedBy?: string;
  updatedByName?: string;
  attachmentRefs?: QueuedAttachmentRef[];
}

export interface QueuedAttachmentBlobMeta {
  id: string;
  projectId: string;
  collection: SyncCollectionName;
  recordId: string;
  fieldPath: string;
  mimeType: string;
  fileName: string;
  byteSize: number;
  createdAt: string;
  uploadedUrl?: string;
}

export interface SyncAppliedItem {
  collection: SyncCollectionName;
  recordId: string;
  action: SyncMutationAction;
  newVersion?: number;
  version?: number;
  data?: unknown;
  autoMerged?: boolean;
  autoMergedFields?: string[];
}

export interface SyncConflictItem {
  collection: SyncCollectionName;
  recordId: string;
  serverVersion: number;
  clientVersion: number;
  baseData?: unknown;
  serverData: unknown;
  clientData: unknown;
  serverDeleted?: boolean;
  conflictingFields?: string[];
  autoMergedFields?: string[];
  serverUpdatedBy?: string | null;
  serverUpdatedByName?: string | null;
  serverUpdatedAt?: string | null;
  clientUpdatedBy?: string | null;
  clientUpdatedByName?: string | null;
  clientUpdatedAt?: string | null;
}

export interface SyncResponsePayload {
  ok: boolean;
  projectId: string;
  applied: SyncAppliedItem[];
  conflicts: SyncConflictItem[];
  syncedAt: string;
}

export type SyncResolutionChoice = 'use_client' | 'use_server' | 'use_merged' | 'delete';

export interface SyncResolutionPayload {
  collection: SyncCollectionName;
  recordId: string;
  choice: SyncResolutionChoice;
  expectedServerVersion?: number;
  data?: unknown;
}

export interface SyncResolveResponsePayload {
  ok: boolean;
  projectId: string;
  resolved: Array<{
    collection: SyncCollectionName;
    recordId: string;
    choice: SyncResolutionChoice;
    newVersion?: number;
    version?: number;
    data?: unknown;
  }>;
  conflicts: SyncConflictItem[];
  auditEntryId?: string;
  resolvedAt: string;
}

export interface ConflictFieldDiff {
  field: string;
  labelFa: string;
  labelEn: string;
  baseValue?: unknown;
  serverValue: unknown;
  clientValue: unknown;
  status: 'changed' | 'added' | 'removed' | 'same';
  isConflicting: boolean;
  isAutoMerged: boolean;
  autoMergedSide?: 'server' | 'client';
}

export interface ThreeWayMergeResult {
  hasConflicts: boolean;
  mergedData: Record<string, unknown>;
  conflictingFields: string[];
  autoMergedFields: string[];
}

export interface StorageLayerHealth {
  available: boolean;
  ok: boolean;
  detailFa: string;
  detailEn: string;
  lastWriteAt?: string;
  byteSize?: number;
  fileName?: string;
}

export interface MultiStorageHealthReport {
  projectId: string;
  persistentStorageGranted: boolean | null;
  layer1Idb: StorageLayerHealth;
  layer2Opfs: StorageLayerHealth;
  layer3LocalStorage: StorageLayerHealth;
  layer3CacheApi: StorageLayerHealth;
  queuedMutationsCount: number;
  queuedAttachmentsCount: number;
  lastModifiedAt: string | null;
  lastBackupAt: string | null;
  autoRecoveryPerformed: boolean;
}

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM';
  kdf: 'PBKDF2-SHA256';
  iter: number;
  projectId: string;
  saltB64: string;
  ivB64: string;
  ctB64: string;
  checksum: string;
  savedAt: string;
}

const COLLECTION_LABELS: Record<SyncCollectionName, { fa: string; en: string }> = {
  users: { fa: 'کاربران پروژه', en: 'Project Users' },
  general: { fa: 'بسته‌بندی کلی (جنرال)', en: 'General Inventory' },
  detailed: { fa: 'ریزموجودی اقلام (دیتیل)', en: 'Detailed Items' },
  transit: { fa: 'محموله‌های در راه', en: 'Transit Shipments' },
  packingMeta: { fa: 'مشخصات پکینگ لیست', en: 'Packing List Metadata' },
  categories: { fa: 'دسته‌بندی‌ها و مقادیر ثابت', en: 'Categories & Lookups' },
  auditLogs: { fa: 'گزارش فعالیت‌ها', en: 'Audit Logs' },
  trash: { fa: 'سطل بازیافت', en: 'Trash' },
  opiInvitations: { fa: 'دعوتنامه بازرسی (OPI)', en: 'OPI Invitations' },
  siteEntryMinutes: { fa: 'صورتجلسه ورود به سایت', en: 'Site Entry Minutes' },
  opiMinutes: { fa: 'صورتجلسه بازرسی (OPI)', en: 'OPI Minutes' },
  osdrReports: { fa: 'گزارش مغایرت (OS&DR / SMR)', en: 'OS&DR / SMR Reports' },
  substitutions: { fa: 'جایگزینی اقلام (REP)', en: 'Substitutions (REP)' },
  gcvDocuments: { fa: 'گواهی تحویل کالا (GCV)', en: 'GCV Documents' },
  mivDocuments: { fa: 'حواله خروج کالا (MIV)', en: 'MIV Documents' },
  bmrDocuments: { fa: 'درخواست متریال (BMR)', en: 'BMR Documents' },
  materialEstimates: { fa: 'برآورد متریال (MER)', en: 'Material Estimates' },
  periodicInspections: { fa: 'بازرسی دوره‌ای', en: 'Periodic Inspections' },
  customFormSubmissions: { fa: 'فرم‌های سفارشی کارفرما', en: 'Custom Form Submissions' },
};

const FIELD_LABELS: Record<string, { fa: string; en: string }> = {
  id: { fa: 'شناسه', en: 'ID' },
  rowNo: { fa: 'ردیف', en: 'Row No.' },
  packingListNo: { fa: 'شماره پکینگ لیست', en: 'Packing List No.' },
  shipmentNo: { fa: 'شماره محموله', en: 'Shipment No.' },
  packageNo: { fa: 'شماره بسته', en: 'Package No.' },
  itemNo: { fa: 'شماره قلم', en: 'Item No.' },
  tagNo: { fa: 'شماره تگ', en: 'Tag No.' },
  partNo: { fa: 'شماره قطعه (Part No)', en: 'Part No.' },
  materialCode: { fa: 'کد متریال', en: 'Material Code' },
  description: { fa: 'شرح کالا', en: 'Description' },
  generalDescription: { fa: 'شرح کلی بسته', en: 'General Description' },
  qty: { fa: 'تعداد / مقدار', en: 'Quantity' },
  quantity: { fa: 'تعداد', en: 'Quantity' },
  receivedQty: { fa: 'تعداد تحویلی', en: 'Received Qty' },
  issuedQty: { fa: 'تعداد خروجی', en: 'Issued Qty' },
  balanceQty: { fa: 'مانده موجودی', en: 'Balance Qty' },
  countingUnit: { fa: 'واحد شمارش', en: 'Unit' },
  packageType: { fa: 'نوع بسته‌بندی', en: 'Package Type' },
  grossWeight: { fa: 'وزن ناخالص', en: 'Gross Weight' },
  netWeight: { fa: 'وزن خالص', en: 'Net Weight' },
  dimensions: { fa: 'ابعاد', en: 'Dimensions' },
  storageLocation: { fa: 'محل نگهداری / انبار', en: 'Storage Location' },
  supplier: { fa: 'تأمین‌کننده', en: 'Supplier' },
  origin: { fa: 'مبدأ', en: 'Origin' },
  dispatchLocation: { fa: 'محل ارسال', en: 'Dispatch Location' },
  carrierContractor: { fa: 'پیمانکار حمل', en: 'Carrier Contractor' },
  island: { fa: 'آیلند', en: 'Island' },
  system: { fa: 'سیستم', en: 'System' },
  subSystem: { fa: 'زیرسیستم', en: 'Sub-System' },
  unit: { fa: 'واحد نیروگاهی', en: 'Plant Unit' },
  arrivalDate: { fa: 'تاریخ ورود', en: 'Arrival Date' },
  dispatchDate: { fa: 'تاریخ ارسال', en: 'Dispatch Date' },
  date: { fa: 'تاریخ', en: 'Date' },
  status: { fa: 'وضعیت', en: 'Status' },
  overallStatus: { fa: 'وضعیت کلی محموله', en: 'Overall Status' },
  stocktakeStatus: { fa: 'وضعیت انبارگردانی', en: 'Stocktake Status' },
  receiver: { fa: 'تحویل‌گیرنده', en: 'Receiver' },
  notes: { fa: 'توضیحات', en: 'Notes' },
  remarks: { fa: 'ملاحظات', en: 'Remarks' },
  itemImage: { fa: 'تصویر قلم', en: 'Item Image' },
  signedScan: { fa: 'اسکن امضاشده', en: 'Signed Scan' },
  docNo: { fa: 'شماره سند', en: 'Document No.' },
  mivNo: { fa: 'شماره حواله MIV', en: 'MIV No.' },
  gcvNo: { fa: 'شماره سند GCV', en: 'GCV No.' },
  bmrNo: { fa: 'شماره سند BMR', en: 'BMR No.' },
  minutesNo: { fa: 'شماره صورتجلسه', en: 'Minutes No.' },
  reportNo: { fa: 'شماره گزارش', en: 'Report No.' },
  invitationNo: { fa: 'شماره دعوتنامه', en: 'Invitation No.' },
  updatedAt: { fa: 'زمان آخرین ویرایش', en: 'Updated At' },
  createdAt: { fa: 'زمان ایجاد', en: 'Created At' },
};

const IGNORED_DIFF_KEYS = new Set(['updatedAt', 'createdAt', 'updatedBy', 'version']);

export function getCollectionLabel(collection: string, isFa: boolean): string {
  const meta = COLLECTION_LABELS[collection as SyncCollectionName];
  if (!meta) return collection;
  return isFa ? meta.fa : meta.en;
}

export function getFieldLabel(field: string, isFa: boolean): string {
  const meta = FIELD_LABELS[field];
  if (meta) return isFa ? meta.fa : meta.en;
  return field;
}

export function buildSyncQueueKey(collection: SyncCollectionName, recordId: string): string {
  return `${collection}::${recordId}`;
}

/**
 * Produces a lightweight base snapshot suitable for 3-way field diffing in IndexedDB/HTTP
 * by stripping heavy inline base64 binary payloads while keeping every text, numeric,
 * and structured metadata field intact.
 */
export function sanitizeBaseDataForDiff(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  return stripBinaryForTextSummary(value);
}

/**
 * Smartly merges an incoming offline mutation into an existing queue for a project:
 * - Preserves the original `baseVersion` AND lightweight `baseData` captured before the first edit.
 * - Create (`baseVersion === 0`) followed by Delete cancels out and removes the item from the queue.
 * - Upsert followed by Upsert keeps the latest payload and merges attachment refs.
 * - Existing record (`baseVersion > 0`) Upsert followed by Delete becomes a Delete with the original `baseVersion` and `baseData`.
 */
export function coalesceSyncMutation(
  queue: QueuedSyncMutation[],
  incoming: Omit<QueuedSyncMutation, 'id' | 'queuedAt' | 'updatedAt'> & {
    queuedAt?: string;
    updatedAt?: string;
  },
): QueuedSyncMutation[] {
  const id = buildSyncQueueKey(incoming.collection, incoming.recordId);
  const nowIso = incoming.updatedAt || new Date().toISOString();
  const next = queue.map((item) => ({ ...item }));
  const existingIdx = next.findIndex((item) => item.id === id);
  const cleanIncomingBase =
    incoming.baseData !== undefined ? sanitizeBaseDataForDiff(incoming.baseData) : undefined;

  if (existingIdx < 0) {
    next.push({
      id,
      projectId: incoming.projectId,
      collection: incoming.collection,
      recordId: incoming.recordId,
      action: incoming.action,
      baseVersion: Math.max(0, Math.floor(Number(incoming.baseVersion) || 0)),
      baseData: cleanIncomingBase,
      data: incoming.action === 'upsert' ? incoming.data : undefined,
      queuedAt: incoming.queuedAt || nowIso,
      updatedAt: nowIso,
      updatedBy: incoming.updatedBy,
      updatedByName: incoming.updatedByName,
      attachmentRefs: incoming.attachmentRefs?.length ? [...incoming.attachmentRefs] : undefined,
    });
    return next;
  }

  const prev = next[existingIdx];
  const preservedBaseData = prev.baseData !== undefined ? prev.baseData : cleanIncomingBase;

  // If record was newly created offline (baseVersion === 0) and then deleted offline, drop it cleanly
  if (prev.action === 'upsert' && prev.baseVersion === 0 && incoming.action === 'delete') {
    next.splice(existingIdx, 1);
    return next;
  }

  if (incoming.action === 'delete') {
    next[existingIdx] = {
      ...prev,
      action: 'delete',
      baseData: preservedBaseData,
      data: undefined,
      attachmentRefs: undefined,
      updatedAt: nowIso,
      updatedBy: incoming.updatedBy || prev.updatedBy,
      updatedByName: incoming.updatedByName || prev.updatedByName,
    };
    return next;
  }

  // Incoming is 'upsert'
  const mergedRefsMap = new Map<string, QueuedAttachmentRef>();
  for (const ref of prev.attachmentRefs || []) {
    mergedRefsMap.set(`${ref.fieldPath}::${ref.blobId}`, ref);
  }
  for (const ref of incoming.attachmentRefs || []) {
    mergedRefsMap.set(`${ref.fieldPath}::${ref.blobId}`, ref);
  }
  const mergedRefs = Array.from(mergedRefsMap.values());

  next[existingIdx] = {
    ...prev,
    action: 'upsert',
    // Preserve original baseVersion and baseData from server before local edits started
    baseVersion: prev.baseVersion,
    baseData: preservedBaseData,
    data: incoming.data,
    updatedAt: nowIso,
    updatedBy: incoming.updatedBy || prev.updatedBy,
    updatedByName: incoming.updatedByName || prev.updatedByName,
    attachmentRefs: mergedRefs.length > 0 ? mergedRefs : undefined,
  };
  return next;
}

function stableStringify(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return `[${val.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function valuesAreDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) {
    return (a ?? '') === (b ?? '');
  }
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  return stableStringify(a) === stableStringify(b);
}

function isBinaryPlaceholderValue(val: unknown): boolean {
  return val === '[binary-omitted]';
}

function compareFieldWithStrippedBase(baseVal: unknown, targetVal: unknown): boolean {
  if (isBinaryPlaceholderValue(baseVal)) {
    const strippedTarget = stripBinaryForTextSummary(targetVal);
    return valuesAreDeepEqual(baseVal, strippedTarget);
  }
  return valuesAreDeepEqual(baseVal, targetVal);
}

/**
 * Performs a deterministic 3-way field-level merge (`baseData` vs `serverData` vs `clientData`):
 * - Non-overlapping field edits (only server changed OR only client changed) are merged cleanly.
 * - Identical edits on both sides converge without conflict.
 * - Overlapping edits where both sides modified the same field to different values are flagged in `conflictingFields`.
 * - If `baseData` is missing/invalid, any field differing between server and client is flagged as conflicting
 *   so no field is ever silently overwritten.
 */
export function computeThreeWayMerge(
  baseData: unknown,
  serverData: unknown,
  clientData: unknown,
): ThreeWayMergeResult {
  const hasBase = Boolean(baseData && typeof baseData === 'object' && !Array.isArray(baseData));
  const baseObj = hasBase ? (baseData as Record<string, unknown>) : {};
  const srvObj =
    serverData && typeof serverData === 'object' && !Array.isArray(serverData)
      ? (serverData as Record<string, unknown>)
      : {};
  const cliObj =
    clientData && typeof clientData === 'object' && !Array.isArray(clientData)
      ? (clientData as Record<string, unknown>)
      : {};

  const mergedData: Record<string, unknown> = { ...srvObj };
  const conflictingFields: string[] = [];
  const autoMergedFields: string[] = [];

  const allKeys = new Set<string>([
    ...Object.keys(baseObj),
    ...Object.keys(srvObj),
    ...Object.keys(cliObj),
  ]);

  for (const field of allKeys) {
    if (IGNORED_DIFF_KEYS.has(field)) continue;

    const srvVal = srvObj[field];
    const cliVal = cliObj[field];

    // Already identical on both sides -> converged cleanly
    if (valuesAreDeepEqual(srvVal, cliVal)) {
      continue;
    }

    if (!hasBase) {
      // Without a common ancestor snapshot, never guess — require user confirmation on differing fields
      conflictingFields.push(field);
      continue;
    }

    const baseVal = baseObj[field];
    const serverChanged = !compareFieldWithStrippedBase(baseVal, srvVal);
    const clientChanged = !compareFieldWithStrippedBase(baseVal, cliVal);

    if (clientChanged && !serverChanged) {
      // Only client edited this field -> safely apply client change onto merged record
      if (Object.prototype.hasOwnProperty.call(cliObj, field)) {
        mergedData[field] = cliVal;
      } else {
        delete mergedData[field];
      }
      autoMergedFields.push(field);
    } else if (serverChanged && !clientChanged) {
      // Only server edited this field -> safely keep server change
      autoMergedFields.push(field);
    } else {
      // Both sides modified the same field to different values -> true conflict!
      conflictingFields.push(field);
    }
  }

  return {
    hasConflicts: conflictingFields.length > 0,
    mergedData,
    conflictingFields,
    autoMergedFields,
  };
}

/**
 * Computes field-by-field diff entries between server and local versions of a record,
 * tagging true overlapping conflicts vs non-overlapping auto-merged fields and sorting
 * overlapping conflicts first for immediate user attention.
 */
export function computeRecordFieldDiffs(
  serverData: unknown,
  clientData: unknown,
  isFa = true,
  options?: {
    baseData?: unknown;
    conflictingFields?: string[];
    autoMergedFields?: string[];
  },
): ConflictFieldDiff[] {
  const srvObj =
    serverData && typeof serverData === 'object' && !Array.isArray(serverData)
      ? (serverData as Record<string, unknown>)
      : {};
  const cliObj =
    clientData && typeof clientData === 'object' && !Array.isArray(clientData)
      ? (clientData as Record<string, unknown>)
      : {};
  const hasBase = Boolean(
    options?.baseData && typeof options.baseData === 'object' && !Array.isArray(options.baseData),
  );
  const baseObj = hasBase ? (options?.baseData as Record<string, unknown>) : {};

  const explicitConflicts = new Set<string>(options?.conflictingFields || []);
  const explicitAutoMerged = new Set<string>(options?.autoMergedFields || []);

  const keySet = new Set<string>([...Object.keys(srvObj), ...Object.keys(cliObj)]);
  const diffs: ConflictFieldDiff[] = [];

  for (const field of keySet) {
    if (IGNORED_DIFF_KEYS.has(field)) continue;
    const hasSrv =
      Object.prototype.hasOwnProperty.call(srvObj, field) &&
      srvObj[field] !== undefined &&
      srvObj[field] !== '';
    const hasCli =
      Object.prototype.hasOwnProperty.call(cliObj, field) &&
      cliObj[field] !== undefined &&
      cliObj[field] !== '';
    const srvVal = srvObj[field];
    const cliVal = cliObj[field];
    const baseVal = hasBase ? baseObj[field] : undefined;

    let status: ConflictFieldDiff['status'] = 'same';
    if (!valuesAreDeepEqual(srvVal, cliVal)) {
      if (!hasSrv && hasCli) status = 'added';
      else if (hasSrv && !hasCli) status = 'removed';
      else status = 'changed';
    }

    let isConflicting = false;
    let isAutoMerged = false;
    let autoMergedSide: 'server' | 'client' | undefined;

    if (status !== 'same') {
      if (explicitConflicts.size > 0 || explicitAutoMerged.size > 0) {
        isConflicting = explicitConflicts.has(field) || !explicitAutoMerged.has(field);
        isAutoMerged = !isConflicting && explicitAutoMerged.has(field);
      } else if (hasBase) {
        const serverChanged = !compareFieldWithStrippedBase(baseVal, srvVal);
        const clientChanged = !compareFieldWithStrippedBase(baseVal, cliVal);
        if (serverChanged && clientChanged) {
          isConflicting = true;
        } else {
          isAutoMerged = true;
        }
      } else {
        isConflicting = true;
      }

      if (isAutoMerged && hasBase) {
        const clientChanged = !compareFieldWithStrippedBase(baseVal, cliVal);
        autoMergedSide = clientChanged ? 'client' : 'server';
      } else if (isAutoMerged) {
        autoMergedSide = 'server';
      }
    }

    diffs.push({
      field,
      labelFa: getFieldLabel(field, true),
      labelEn: getFieldLabel(field, false),
      baseValue: baseVal,
      serverValue: srvVal,
      clientValue: cliVal,
      status,
      isConflicting,
      isAutoMerged,
      autoMergedSide,
    });
  }

  // Sort order: 1) True overlapping conflicts, 2) Auto-merged differing fields, 3) Identical fields
  return diffs.sort((a, b) => {
    const rank = (d: ConflictFieldDiff) =>
      d.isConflicting ? 0 : d.status !== 'same' ? 1 : 2;
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return (isFa ? a.labelFa : a.labelEn).localeCompare(isFa ? b.labelFa : b.labelEn);
  });
}

/**
 * Builds a merged record object by applying per-field picks (`'server' | 'client'`)
 * on top of the server base object (or client base if server is null).
 */
export function buildMergedRecord(
  serverData: unknown,
  clientData: unknown,
  fieldPicks: Record<string, 'server' | 'client'>,
): Record<string, unknown> {
  const srvObj =
    serverData && typeof serverData === 'object' && !Array.isArray(serverData)
      ? (serverData as Record<string, unknown>)
      : {};
  const cliObj =
    clientData && typeof clientData === 'object' && !Array.isArray(clientData)
      ? (clientData as Record<string, unknown>)
      : {};

  const merged: Record<string, unknown> = { ...srvObj };
  const allKeys = new Set<string>([...Object.keys(srvObj), ...Object.keys(cliObj), ...Object.keys(fieldPicks)]);

  for (const key of allKeys) {
    const pick = fieldPicks[key];
    if (pick === 'client') {
      if (Object.prototype.hasOwnProperty.call(cliObj, key)) {
        merged[key] = cliObj[key];
      } else {
        delete merged[key];
      }
    } else if (pick === 'server') {
      if (Object.prototype.hasOwnProperty.call(srvObj, key)) {
        merged[key] = srvObj[key];
      } else {
        delete merged[key];
      }
    }
  }
  return merged;
}

export function formatDiffValue(val: unknown, isFa: boolean): string {
  if (val === undefined || val === null || val === '') {
    return isFa ? '— (خالی)' : '— (empty)';
  }
  if (typeof val === 'boolean') {
    return val ? (isFa ? 'بله' : 'Yes') : (isFa ? 'خیر' : 'No');
  }
  if (typeof val === 'number') {
    return isFa ? val.toLocaleString('fa-IR') : val.toLocaleString('en-US');
  }
  if (typeof val === 'string') {
    if (val.startsWith('data:image/') || val.startsWith('data:application/pdf')) {
      return isFa ? '[فایل پیوست باینری]' : '[Binary Attachment]';
    }
    if (val.startsWith('/api/files/')) {
      return isFa ? `[فایل پیوست: ${val.split('/').pop()}]` : `[Attachment: ${val.split('/').pop()}]`;
    }
    return val.length > 220 ? `${val.slice(0, 220)}…` : val;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return isFa ? '[] (۰ مورد)' : '[] (0 items)';
    if (val.every((item) => typeof item === 'string' || typeof item === 'number')) {
      return val.join('، ');
    }
    return isFa ? `${val.length.toLocaleString('fa-IR')} مورد` : `${val.length} item(s)`;
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.fileName === 'string' && (typeof obj.dataBase64 === 'string' || typeof obj.mimeType === 'string')) {
      return isFa ? `[اسکن: ${obj.fileName}]` : `[Scan: ${obj.fileName}]`;
    }
    try {
      const json = JSON.stringify(val);
      return json.length > 200 ? `${json.slice(0, 200)}…` : json;
    } catch {
      return '[Object]';
    }
  }
  return String(val);
}

/**
 * Deterministic fast 64-bit hex checksum (dual FNV-1a) for data integrity verification.
 */
export function computeFastChecksum(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Recursively strips all inline Base64 binary payloads (images, PDFs, signed scans)
 * so text-only summaries never bloat localStorage.
 */
export function stripBinaryForTextSummary(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      trimmed.startsWith('data:image/') ||
      trimmed.startsWith('data:application/pdf') ||
      trimmed.startsWith('data:application/octet-stream') ||
      (trimmed.length > 4096 && /^[A-Za-z0-9+/=\s]+$/.test(trimmed.slice(0, 256)))
    ) {
      return '[binary-omitted]';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripBinaryForTextSummary(item));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      if (key === 'dataBase64' || key === 'itemImage' || key === 'imageBase64' || key === 'pdfBase64') {
        if (typeof val === 'string' && (val.startsWith('data:') || val.length > 256)) {
          out[key] = val.startsWith('/api/files/') ? val : '[binary-omitted]';
          continue;
        }
      }
      out[key] = stripBinaryForTextSummary(val);
    }
    return out;
  }
  return value;
}

export interface CappedSummaryResult {
  json: string;
  byteSize: number;
  truncated: boolean;
  checksum: string;
}

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

/**
 * Produces a text-only snapshot/checksum summary strictly guaranteed to stay <= maxBytes (default 1.5 MB)
 * so Layer 3 `localStorage` writes NEVER throw QuotaExceededError.
 */
export function capSummaryUnderLimit(
  snapshot: Record<string, unknown>,
  maxBytes = LAYER3_MAX_BYTES,
): CappedSummaryResult {
  const safeLimit = Math.max(4096, maxBytes);
  const stripped = stripBinaryForTextSummary(snapshot) as Record<string, unknown>;

  const counts: Record<string, number> = {};
  for (const col of ALL_SYNC_COLLECTIONS) {
    const val = stripped[col];
    if (Array.isArray(val)) counts[col] = val.length;
    else if (val && typeof val === 'object') counts[col] = Object.keys(val as Record<string, unknown>).length;
    else counts[col] = 0;
  }

  const fullSummary = {
    version: stripped.version ?? 3,
    savedAt: new Date().toISOString(),
    counts,
    truncated: false,
    data: stripped,
  };
  const fullJson = JSON.stringify(fullSummary);
  const fullBytes = utf8ByteLength(fullJson);
  const checksum = computeFastChecksum(fullJson);

  if (fullBytes <= safeLimit) {
    return {
      json: fullJson,
      byteSize: fullBytes,
      truncated: false,
      checksum,
    };
  }

  // Progressive trimming: keep recent items across collections and metadata so it fits comfortably under safeLimit
  const compactData: Record<string, unknown> = {
    packingMeta: stripped.packingMeta || {},
    categories: stripped.categories || {},
  };

  for (const maxItemsPerCol of [250, 100, 30, 10, 0]) {
    const candidateData: Record<string, unknown> = { ...compactData };
    for (const col of ALL_SYNC_COLLECTIONS) {
      if (col === 'packingMeta' || col === 'categories') continue;
      const val = stripped[col];
      if (Array.isArray(val)) {
        candidateData[col] = maxItemsPerCol > 0 ? val.slice(-maxItemsPerCol) : [];
      }
    }
    const candidate = {
      version: stripped.version ?? 3,
      savedAt: new Date().toISOString(),
      counts,
      truncated: true,
      fullChecksum: checksum,
      data: candidateData,
    };
    const json = JSON.stringify(candidate);
    const bytes = utf8ByteLength(json);
    if (bytes <= safeLimit) {
      return {
        json,
        byteSize: bytes,
        truncated: true,
        checksum,
      };
    }
  }

  // Ultimate minimal checksum-only fallback (always < 4KB)
  const minimalJson = JSON.stringify({
    version: stripped.version ?? 3,
    savedAt: new Date().toISOString(),
    counts,
    truncated: true,
    fullChecksum: checksum,
  });
  return {
    json: minimalJson,
    byteSize: utf8ByteLength(minimalJson),
    truncated: true,
    checksum,
  };
}

/**
 * Extracts record-level create/update/delete diffs between a previous and next database state
 * across all 19 SAMAAN collections so every mutation can be queued accurately with `baseVersion`
 * and a lightweight binary-stripped `baseData` snapshot for 3-way conflict merging.
 */
export function extractCollectionRecordDiffs(
  prevDb: Record<string, unknown>,
  nextDb: Record<string, unknown>,
  recordVersions: Record<string, number> = {},
): Array<{
  collection: SyncCollectionName;
  recordId: string;
  action: SyncMutationAction;
  baseVersion: number;
  baseData?: unknown;
  data?: unknown;
}> {
  const diffs: Array<{
    collection: SyncCollectionName;
    recordId: string;
    action: SyncMutationAction;
    baseVersion: number;
    baseData?: unknown;
    data?: unknown;
  }> = [];

  for (const col of ALL_SYNC_COLLECTIONS) {
    // Skip client-only auditLogs/users auto-updates unless explicitly changed on server collections
    if (col === 'auditLogs' || col === 'users') continue;

    const prevVal = prevDb[col];
    const nextVal = nextDb[col];

    if (col === 'categories') {
      if (!valuesAreDeepEqual(prevVal, nextVal)) {
        const vKey = buildSyncQueueKey('categories', 'categories');
        diffs.push({
          collection: 'categories',
          recordId: 'categories',
          action: 'upsert',
          baseVersion: recordVersions[vKey] ?? 0,
          baseData: prevVal ? sanitizeBaseDataForDiff(prevVal) : undefined,
          data: nextVal,
        });
      }
      continue;
    }

    if (col === 'packingMeta') {
      const prevMap = (prevVal && typeof prevVal === 'object' ? prevVal : {}) as Record<string, unknown>;
      const nextMap = (nextVal && typeof nextVal === 'object' ? nextVal : {}) as Record<string, unknown>;
      const allKeys = new Set([...Object.keys(prevMap), ...Object.keys(nextMap)]);
      for (const pk of allKeys) {
        const hadPrev = Object.prototype.hasOwnProperty.call(prevMap, pk);
        const hasNext = Object.prototype.hasOwnProperty.call(nextMap, pk);
        const vKey = buildSyncQueueKey('packingMeta', pk);
        if (hasNext && !hadPrev) {
          diffs.push({
            collection: 'packingMeta',
            recordId: pk,
            action: 'upsert',
            baseVersion: recordVersions[vKey] ?? 0,
            data: nextMap[pk],
          });
        } else if (!hasNext && hadPrev) {
          diffs.push({
            collection: 'packingMeta',
            recordId: pk,
            action: 'delete',
            baseVersion: recordVersions[vKey] ?? 1,
            baseData: sanitizeBaseDataForDiff(prevMap[pk]),
          });
        } else if (hasNext && hadPrev && !valuesAreDeepEqual(prevMap[pk], nextMap[pk])) {
          diffs.push({
            collection: 'packingMeta',
            recordId: pk,
            action: 'upsert',
            baseVersion: recordVersions[vKey] ?? 1,
            baseData: sanitizeBaseDataForDiff(prevMap[pk]),
            data: nextMap[pk],
          });
        }
      }
      continue;
    }

    // Array collections keyed by `.id`
    const prevArr = Array.isArray(prevVal) ? prevVal : [];
    const nextArr = Array.isArray(nextVal) ? nextVal : [];
    const prevById = new Map<string, unknown>();
    const nextById = new Map<string, unknown>();

    for (const item of prevArr) {
      if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
        prevById.set((item as { id: string }).id, item);
      }
    }
    for (const item of nextArr) {
      if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
        nextById.set((item as { id: string }).id, item);
      }
    }

    for (const [id, nextItem] of nextById.entries()) {
      const prevItem = prevById.get(id);
      const vKey = buildSyncQueueKey(col, id);
      if (!prevItem) {
        diffs.push({
          collection: col,
          recordId: id,
          action: 'upsert',
          baseVersion: recordVersions[vKey] ?? 0,
          data: nextItem,
        });
      } else if (!valuesAreDeepEqual(prevItem, nextItem)) {
        diffs.push({
          collection: col,
          recordId: id,
          action: 'upsert',
          baseVersion: recordVersions[vKey] ?? 1,
          baseData: sanitizeBaseDataForDiff(prevItem),
          data: nextItem,
        });
      }
    }

    for (const id of prevById.keys()) {
      if (!nextById.has(id)) {
        const vKey = buildSyncQueueKey(col, id);
        diffs.push({
          collection: col,
          recordId: id,
          action: 'delete',
          baseVersion: recordVersions[vKey] ?? 1,
          baseData: sanitizeBaseDataForDiff(prevById.get(id)),
        });
      }
    }
  }

  return diffs;
}

/**
 * Returns true if an automated 15-minute backup should run:
 * - Project must have been modified since the last backup (`lastModifiedAt > lastBackupAt`), AND
 * - Either no backup exists yet OR at least `intervalMs` (default 900,000 ms = 15 minutes) have passed.
 */
export function isAutoBackupDue(params: {
  lastModifiedAt: string | number | null | undefined;
  lastBackupAt: string | number | null | undefined;
  nowMs?: number;
  intervalMs?: number;
}): boolean {
  const interval = params.intervalMs ?? AUTO_BACKUP_INTERVAL_MS;
  const now = params.nowMs ?? Date.now();
  const modMs =
    typeof params.lastModifiedAt === 'number'
      ? params.lastModifiedAt
      : params.lastModifiedAt
        ? Date.parse(params.lastModifiedAt)
        : NaN;

  if (!Number.isFinite(modMs)) {
    return false;
  }

  const backupMs =
    typeof params.lastBackupAt === 'number'
      ? params.lastBackupAt
      : params.lastBackupAt
        ? Date.parse(params.lastBackupAt)
        : NaN;

  if (!Number.isFinite(backupMs)) {
    return now - modMs >= 0;
  }

  // Must have been modified since the last backup
  if (modMs <= backupMs) {
    return false;
  }

  return now - backupMs >= interval;
}

/**
 * Extracts accurate General, Detailed, and Transit record counts from any snapshot shape
 * (direct top-level arrays or nested `collections` / `data` envelopes), preventing `transit: 0` bugs.
 */
export function extractSnapshotRecordCounts(snapshot: unknown): {
  general: number;
  detailed: number;
  transit: number;
} {
  if (!snapshot || typeof snapshot !== 'object') {
    return { general: 0, detailed: 0, transit: 0 };
  }
  const obj = snapshot as Record<string, unknown>;
  const nested =
    (obj.collections && typeof obj.collections === 'object'
      ? (obj.collections as Record<string, unknown>)
      : null) ||
    (obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : null);

  const countField = (key: string): number => {
    const direct = obj[key];
    if (Array.isArray(direct)) return direct.length;
    if (nested && Array.isArray(nested[key])) return (nested[key] as unknown[]).length;
    return 0;
  };

  return {
    general: countField('general'),
    detailed: countField('detailed'),
    transit: countField('transit'),
  };
}

/**
 * Computes a fast, non-blocking O(N) content fingerprint for a project snapshot without
 * calling `JSON.stringify` over 25,000+ rows on the main thread.
 */
export function computeSnapshotFingerprint(snapshot: unknown): string {
  if (!snapshot || typeof snapshot !== 'object') return 'empty';
  const obj = snapshot as Record<string, unknown>;
  const parts: string[] = [];

  for (const col of ALL_SYNC_COLLECTIONS) {
    const val = obj[col];
    if (Array.isArray(val)) {
      let maxUpdated = '';
      let firstId = '';
      let lastId = '';
      let checksumAcc = val.length;
      if (val.length > 0) {
        const first = val[0] as Record<string, unknown> | undefined;
        const last = val[val.length - 1] as Record<string, unknown> | undefined;
        firstId = String(first?.id || '');
        lastId = String(last?.id || '');
        const step = val.length > 2000 ? Math.floor(val.length / 500) : 1;
        for (let i = 0; i < val.length; i += step) {
          const rec = val[i] as Record<string, unknown> | undefined;
          if (!rec) continue;
          const ts = String(rec.updatedAt || rec.timestamp || rec.createdAt || '');
          if (ts > maxUpdated) maxUpdated = ts;
          const idStr = String(rec.id || '');
          for (let j = 0; j < Math.min(idStr.length, 8); j += 1) {
            checksumAcc = (checksumAcc * 31 + idStr.charCodeAt(j)) >>> 0;
          }
        }
        const lastRec = val[val.length - 1] as Record<string, unknown> | undefined;
        const lastTs = String(lastRec?.updatedAt || lastRec?.timestamp || lastRec?.createdAt || '');
        if (lastTs > maxUpdated) maxUpdated = lastTs;
      }
      parts.push(`${col}:${val.length}:${firstId}:${lastId}:${maxUpdated}:${checksumAcc.toString(16)}`);
    } else if (val && typeof val === 'object') {
      const keys = Object.keys(val as Record<string, unknown>);
      let innerCount = 0;
      for (const k of keys) {
        const v = (val as Record<string, unknown>)[k];
        if (Array.isArray(v)) innerCount += v.length;
        else innerCount += 1;
      }
      parts.push(`${col}:obj:${keys.length}:${innerCount}`);
    }
  }

  return computeFastChecksum(parts.join('|'));
}

/**
 * Determines whether an automatic or pre-sync local backup should be skipped due to either:
 * 1) Identical data hash (no real data changes since last backup), OR
 * 2) Active 15-minute cooldown window since the previous local backup.
 * Manual user-triggered backups are never skipped.
 */
export function shouldSkipAutomaticBackup(params: {
  trigger: 'auto' | 'pre_sync' | 'manual';
  lastBackupAt: string | number | null | undefined;
  lastBackupHash?: string | null;
  currentHash?: string | null;
  nowMs?: number;
  cooldownMs?: number;
}): { skip: boolean; reason?: 'unchanged_hash' | 'cooldown' } {
  if (params.trigger === 'manual') {
    return { skip: false };
  }

  if (
    params.lastBackupHash &&
    params.currentHash &&
    params.lastBackupHash === params.currentHash
  ) {
    return { skip: true, reason: 'unchanged_hash' };
  }

  const cooldown = params.cooldownMs ?? AUTO_BACKUP_INTERVAL_MS;
  const now = params.nowMs ?? Date.now();
  const prevMs =
    typeof params.lastBackupAt === 'number'
      ? params.lastBackupAt
      : params.lastBackupAt
        ? Date.parse(params.lastBackupAt)
        : NaN;

  if (Number.isFinite(prevMs) && now - prevMs < cooldown) {
    return { skip: true, reason: 'cooldown' };
  }

  return { skip: false };
}

// ---------------- Web Crypto AES-GCM + PBKDF2 Encryption ----------------

const PBKDF2_ITERATIONS = 100_000;

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveProjectAesKey(
  sessionSecret: string,
  projectId: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable in this environment');
  }
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    enc.encode(`${sessionSecret}::samaan::${projectId}`),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Encrypts a UTF-8 JSON string using AES-256-GCM with a PBKDF2-SHA256 key derived from
 * `(sessionSecret, projectId)` and returns a self-describing JSON envelope string.
 */
export async function encryptPayloadAesGcm(
  plaintext: string,
  sessionSecret: string,
  projectId: string,
): Promise<string> {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto API is unavailable');
  }
  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const key = await deriveProjectAesKey(sessionSecret, projectId, salt, PBKDF2_ITERATIONS);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoded,
  );

  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iter: PBKDF2_ITERATIONS,
    projectId,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ctB64: bytesToBase64(new Uint8Array(cipherBuf)),
    checksum: computeFastChecksum(plaintext),
    savedAt: new Date().toISOString(),
  };
  return JSON.stringify(envelope);
}

/**
 * Decrypts and verifies checksum integrity of an AES-GCM envelope created by `encryptPayloadAesGcm`.
 */
export async function decryptPayloadAesGcm(
  envelopeText: string,
  sessionSecret: string,
  projectId: string,
): Promise<{ plaintext: string; envelope: EncryptedEnvelope }> {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('Web Crypto API is unavailable');
  }
  const envelope = JSON.parse(envelopeText) as EncryptedEnvelope;
  if (
    !envelope ||
    envelope.v !== 1 ||
    envelope.alg !== 'AES-GCM' ||
    typeof envelope.saltB64 !== 'string' ||
    typeof envelope.ivB64 !== 'string' ||
    typeof envelope.ctB64 !== 'string'
  ) {
    throw new Error('Invalid encrypted envelope format');
  }
  if (envelope.projectId && envelope.projectId !== projectId) {
    throw new Error('Encrypted payload projectId mismatch');
  }

  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ctB64);
  const key = await deriveProjectAesKey(
    sessionSecret,
    projectId,
    salt,
    envelope.iter || PBKDF2_ITERATIONS,
  );
  const plainBuf = await cryptoApi.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource,
  );
  const plaintext = new TextDecoder().decode(plainBuf);
  if (envelope.checksum && computeFastChecksum(plaintext) !== envelope.checksum) {
    throw new Error('Decrypted payload checksum verification failed');
  }
  return { plaintext, envelope };
}
