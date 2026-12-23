import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import {
  buildPdfTargetIndex,
  computeLegacyLotLedgerDeltas,
  computeLegacyLotTargetBuckets,
  exportLegacyWorkbook,
  matchPdfFiles,
  normalizeAliasKey,
  normalizeBooleanFlag,
  normalizeIranPlateLoose,
  normalizeStatus,
  normalizeStorageClass,
  normalizeTrackingCode,
  normalizeUnitCode,
  normalizeUom,
  type PdfTargetIndexEntry,
  parseLegacyDecimal,
  parseLegacyWorkbook,
  parseMultiJalaliDates,
  SHEET_DEFINITIONS,
  splitMultilineMivEntries,
} from '@samaan/importer';
import {
  add,
  CreateImportMappingProfileInputSchema,
  CreateLegacyPdfLinksInputSchema,
  canViewFinancials,
  compareDec,
  DIM_MM_SCALE,
  formatJalali,
  IMPORT_SHEET_TYPES,
  ImportBulkResolveInputSchema,
  type ImportCommitResult,
  type ImportEntityAliasType,
  type ImportReconciliationWarning,
  ImportResolutionInputSchema,
  type ImportSheetCommitCounts,
  type ImportSheetType,
  ImportSheetTypeSchema,
  ImportStageJsonInputSchema,
  type ImportStageSummary,
  IRR_SCALE,
  type LegacyPdfDocType,
  type LegacyPdfMatchCandidate,
  LegacyPdfMatchInputSchema,
  normalizeCode,
  normalizeLetters,
  type ParsedLegacyMivEntry,
  type PreservedLegacyDate,
  QTY_SCALE,
  roundTo,
  sub,
  tehranToday,
  toLatinDigits,
  UuidSchema,
  uuidv7,
  WEIGHT_SCALE,
} from '@samaan/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  getAuthContext,
  getProjectContext,
  type SecurityGuards,
  sendApiError,
} from '../auth/context.js';
import type { DbHandle } from '../db/client.js';
import {
  auditLog,
  entityAliases,
  freightLiquidityRecords,
  generalArrivals,
  importBatches,
  importIssues,
  importMappingProfiles,
  importStagingRows,
  inTransitRecords,
  legacyPdfAttachments,
  stockLotLegacyMivs,
  stockLots,
  stockMoves,
} from '../db/schema.js';
import { ensureDefaultImportConfig } from '../db/seed.js';

export interface ImportRoutesDeps {
  db: DbHandle;
  guards: SecurityGuards;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per decoded .xlsx file
const MAX_UPLOAD_FILES = 8;
const MAX_BODY_BYTES = 100 * 1024 * 1024; // supports multi-file upload (up to 4–8 .xlsx files)
const INSERT_CHUNK_SIZE = 300;
const DETAIL_INSERT_CHUNK = 250;
const OTHER_INSERT_CHUNK = 350;
const LOOKUP_HASH_CHUNK = 500;
const MOVE_INSERT_CHUNK = 400;
const ALLOWED_EXTENSIONS = new Set(['.xlsx', '.xlsm']);
const XLSX_ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FINANCIAL_KEY_RE = /مبلغ|کرایه|freight|cost|price|amount|نقدینگی|ریال|\birr\b/i;

function safeDecodeUri(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function sanitizeUploadFilename(raw: string | undefined): string {
  const cleaned = basename((raw ?? 'workbook.xlsx').replace(/\\/g, '/').trim());
  return cleaned.length > 0 && cleaned.length <= 255 ? cleaned : 'workbook.xlsx';
}

function hasAllowedExcelExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  for (const ext of ALLOWED_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

function isZipMagic(buf: Buffer): boolean {
  return buf.length >= 4 && buf.subarray(0, 4).equals(XLSX_ZIP_MAGIC);
}

function aggregateLedgerBalances(
  moveRows: ReadonlyArray<{
    lotId: string;
    ownerBucket: string;
    qualityBucket: string;
    qtyDelta: string;
  }>,
): Map<string, Record<string, string>> {
  const balancesByLot = new Map<string, Record<string, string>>();
  for (const mv of moveRows) {
    const map = balancesByLot.get(mv.lotId) ?? {};
    const key = `${mv.ownerBucket}_${mv.qualityBucket}`;
    map[key] = roundTo(add(map[key] ?? '0', mv.qtyDelta), QTY_SCALE);
    map.total = roundTo(add(map.total ?? '0', mv.qtyDelta), QTY_SCALE);
    balancesByLot.set(mv.lotId, map);
  }
  return balancesByLot;
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function buildLikePattern(rawSearch: string | undefined): string | null {
  const trimmed = (rawSearch ?? '').trim();
  if (!trimmed) return null;
  const normalized = toLatinDigits(normalizeLetters(trimmed));
  const escaped = normalized.replace(/[\\%_]/g, (m) => `\\${m}`);
  return `%${escaped}%`;
}

function buildColumnSearchClause(
  columns: ReadonlyArray<Parameters<typeof eq>[0]>,
  likePattern: string,
) {
  return sql`(${sql.join(
    columns.map((c) => sql`COALESCE(${c}, '') ILIKE ${likePattern} ESCAPE '\\'`),
    sql` OR `,
  )})`;
}

interface UploadedExcelFile {
  filename: string;
  buffer: Buffer;
}

interface ExtractedMultipartPayload {
  files: UploadedExcelFile[];
  profileId?: string;
}

function parseMultipartFormData(
  contentType: string,
  body: Buffer,
): ExtractedMultipartPayload | null {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2];
  if (!boundary) return null;

  const delimiter = Buffer.from(`--${boundary}`, 'latin1');
  const headerSep = Buffer.from('\r\n\r\n', 'latin1');

  const files: UploadedExcelFile[] = [];
  let overrideFilename: string | undefined;
  let profileId: string | undefined;

  let pos = body.indexOf(delimiter);
  while (pos !== -1) {
    const start = pos + delimiter.length;
    if (body.subarray(start, start + 2).equals(Buffer.from('--', 'latin1'))) {
      break;
    }
    const contentStart = body.subarray(start, start + 2).equals(Buffer.from('\r\n', 'latin1'))
      ? start + 2
      : start;
    const nextPos = body.indexOf(delimiter, contentStart);
    if (nextPos === -1) break;

    const part = body.subarray(contentStart, nextPos);
    const sepIdx = part.indexOf(headerSep);
    if (sepIdx !== -1) {
      const headerText = part.subarray(0, sepIdx).toString('utf8');
      let partBody = part.subarray(sepIdx + 4);
      if (
        partBody.length >= 2 &&
        partBody[partBody.length - 2] === 13 &&
        partBody[partBody.length - 1] === 10
      ) {
        partBody = partBody.subarray(0, partBody.length - 2);
      }

      const nameMatch = /name="([^"]+)"/i.exec(headerText);
      const fieldName = nameMatch?.[1] ?? '';
      const fnStarMatch = /filename\*=UTF-8''([^;\r\n]+)/i.exec(headerText);
      const fnMatch = /filename="([^"]+)"/i.exec(headerText);

      if (fnStarMatch?.[1] || fnMatch?.[1]) {
        const rawFn = fnStarMatch?.[1]
          ? safeDecodeUri(fnStarMatch[1].trim())
          : (fnMatch?.[1] ?? 'workbook.xlsx');
        files.push({
          filename: sanitizeUploadFilename(rawFn),
          buffer: Buffer.from(partBody),
        });
      } else if (fieldName === 'profile_id') {
        const val = partBody.toString('utf8').trim();
        if (val) profileId = val;
      } else if (fieldName === 'filename') {
        const val = partBody.toString('utf8').trim();
        if (val) overrideFilename = sanitizeUploadFilename(val);
      }
    }

    pos = nextPos;
  }

  if (files.length === 0) return null;
  if (files.length === 1 && overrideFilename && files[0]) {
    files[0].filename = overrideFilename;
  }
  return { files, profileId };
}

function redactCustomFields(
  custom: Record<string, unknown> | null | undefined,
  allowFinancials: boolean,
): Record<string, unknown> {
  if (!custom || typeof custom !== 'object') return {};
  if (allowFinancials) return custom;
  let mutated = false;
  const clone: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(custom)) {
    if (FINANCIAL_KEY_RE.test(key)) {
      clone[key] = null;
      mutated = true;
    } else {
      clone[key] = val;
    }
  }
  return mutated ? clone : custom;
}

function redactStagingPayload(
  sheetType: string,
  payload: Record<string, unknown>,
  allowFinancials: boolean,
): Record<string, unknown> {
  if (allowFinancials) return payload;
  const clone: Record<string, unknown> = { ...payload };
  for (const key of Object.keys(clone)) {
    if (FINANCIAL_KEY_RE.test(key)) {
      clone[key] = null;
    }
  }
  if (sheetType === 'in_transit' && 'freight_amount_irr' in clone) {
    clone.freight_amount_irr = null;
  }
  if (sheetType === 'freight_liquidity') {
    if ('freight_amount_irr' in clone) clone.freight_amount_irr = null;
    if ('unloading_amount_irr' in clone) clone.unloading_amount_irr = null;
    if ('total_amount_irr' in clone) clone.total_amount_irr = null;
    if ('remarks' in clone) clone.remarks = null;
  }
  return clone;
}

function strOrNull(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s.length > 0 ? s : null;
}

function normOrNull(v: unknown): string | null {
  const s = strOrNull(v);
  return s ? normalizeCode(s) : null;
}

function intOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function decOrNull(v: unknown): string | null {
  const s = strOrNull(v);
  if (!s) return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
}

function dateOrNull(v: unknown): string | null {
  const s = strOrNull(v);
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function boolOrFalse(v: unknown): boolean {
  return v === true || v === 'true';
}

function isJsonRecordEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const av = a[key] ?? null;
    const bv = b[key] ?? null;
    if (typeof av === 'object' || typeof bv === 'object') {
      if (JSON.stringify(av) !== JSON.stringify(bv)) return false;
    } else if (String(av) !== String(bv)) {
      return false;
    }
  }
  return true;
}

function emptyCommitCounts(): Record<ImportSheetType, ImportSheetCommitCounts> {
  return {
    in_transit: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
    general: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
    detail: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
    freight_liquidity: { inserted: 0, updated: 0, unchanged: 0, skipped: 0 },
  };
}

function serializeBatch(row: typeof importBatches.$inferSelect) {
  return {
    id: row.id,
    project_id: row.projectId,
    profile_id: row.profileId,
    filename: row.filename,
    file_sha256: row.fileSha256,
    file_size_bytes: row.fileSizeBytes,
    status: row.status,
    total_rows: row.totalRows,
    error_count: row.errorCount,
    warning_count: row.warningCount,
    info_count: row.infoCount,
    summary: row.summaryJson,
    commit_result: row.commitResultJson,
    created_by: row.createdBy,
    committed_by: row.committedBy,
    committed_at: row.committedAt ? row.committedAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function serializeIssue(row: typeof importIssues.$inferSelect, allowFinancials: boolean) {
  const isFinancialIssue =
    !allowFinancials &&
    (row.sheetType === 'freight_liquidity' ||
      row.columnKey === 'freight_amount_irr' ||
      row.columnKey === 'cf_freight_amount_irr' ||
      (row.columnKey ? FINANCIAL_KEY_RE.test(row.columnKey) : false));

  return {
    id: row.id,
    project_id: row.projectId,
    batch_id: row.batchId,
    staging_row_id: row.stagingRowId,
    sheet_type: row.sheetType,
    source_row_no: row.sourceRowNo,
    column_key: row.columnKey,
    column_letter: row.columnLetter,
    rule_code: row.ruleCode,
    severity: row.severity,
    message_fa: isFinancialIssue ? 'مقدار مالی محدود شده است.' : row.messageFa,
    message_en: isFinancialIssue ? 'Financial detail redacted.' : row.messageEn,
    raw_value: isFinancialIssue ? null : row.rawValue,
    suggested_value: isFinancialIssue ? null : row.suggestedValue,
    resolution: row.resolution,
    override_field: row.overrideField,
    override_value: isFinancialIssue ? null : row.overrideValue,
    resolution_note: row.resolutionNote,
    resolved_by: row.resolvedBy,
    resolved_at: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
  };
}

function findColumnSpec(sheetType: ImportSheetType, field: string) {
  const def = SHEET_DEFINITIONS[sheetType];
  return (
    def.columns.find((c) => c.field === field) ??
    def.extraColumns?.find((c) => c.field === field) ??
    null
  );
}

function applyOverrideValueToNormalized(
  sheetType: ImportSheetType,
  field: string,
  overrideValue: string | null,
  normalized: Record<string, unknown>,
  datePivot = 50,
):
  | {
      ok: true;
      updated: Record<string, unknown>;
      multiDatesField?: { field: string; dates: PreservedLegacyDate[] | null };
    }
  | { ok: false; message: string } {
  const next = { ...normalized };
  if (overrideValue === null || overrideValue.trim() === '') {
    next[field] = null;
    if (field.endsWith('_date')) next[`${field}_jalali`] = null;
    return {
      ok: true,
      updated: next,
      multiDatesField: field.endsWith('_date') ? { field, dates: null } : undefined,
    };
  }

  const trimmed = overrideValue.trim();
  const spec = findColumnSpec(sheetType, field);
  if (!spec) {
    next[field] = trimmed;
    return { ok: true, updated: next };
  }

  switch (spec.kind) {
    case 'date': {
      const parsed = parseMultiJalaliDates(trimmed, { pivot: datePivot });
      if (!parsed.ok) {
        return { ok: false, message: `مقدار تاریخ جایگزین «${trimmed}» نامعتبر است.` };
      }
      next[field] = parsed.primary.iso;
      next[`${field}_jalali`] = parsed.primary.jalali;
      return {
        ok: true,
        updated: next,
        multiDatesField: { field, dates: parsed.isMulti ? parsed.dates : null },
      };
    }
    case 'qty':
    case 'weight':
    case 'dim_mm':
    case 'money_irr': {
      const scale =
        spec.kind === 'qty'
          ? QTY_SCALE
          : spec.kind === 'weight'
            ? WEIGHT_SCALE
            : spec.kind === 'dim_mm'
              ? DIM_MM_SCALE
              : IRR_SCALE;
      const parsed = parseLegacyDecimal(trimmed, scale);
      if (!parsed.ok) {
        return { ok: false, message: `مقدار عددی جایگزین «${trimmed}» نامعتبر است.` };
      }
      next[field] = parsed.value;
      return { ok: true, updated: next };
    }
    case 'integer': {
      const parsed = parseLegacyDecimal(trimmed, 0);
      if (!parsed.ok || parsed.value === null) {
        return { ok: false, message: `عدد صحیح جایگزین «${trimmed}» نامعتبر است.` };
      }
      next[field] = Number.parseInt(parsed.value, 10);
      return { ok: true, updated: next };
    }
    case 'boolean':
      next[field] = normalizeBooleanFlag(trimmed);
      return { ok: true, updated: next };
    case 'code':
      next[field] = normalizeTrackingCode(trimmed).value;
      return { ok: true, updated: next };
    case 'uom':
      next[field] = normalizeUom(trimmed).value;
      return { ok: true, updated: next };
    case 'status':
      next[field] = normalizeStatus(trimmed).value;
      return { ok: true, updated: next };
    case 'unit':
      next[field] = normalizeUnitCode(trimmed).value;
      return { ok: true, updated: next };
    case 'storage_class': {
      const res = normalizeStorageClass(trimmed);
      if (res.invalid) {
        return {
          ok: false,
          message: 'فقط کلاس‌های انبارش مپنا MD1 (A، B، C، D) مجاز هستند.',
        };
      }
      next[field] = res.value;
      return { ok: true, updated: next };
    }
    case 'plate': {
      const res = normalizeIranPlateLoose(trimmed);
      next[field] = res.valid ? res.formatted : trimmed;
      return { ok: true, updated: next };
    }
    case 'multiline': {
      next[field] = overrideValue.replace(/\r\n/g, '\n').trim();
      if (sheetType === 'detail') {
        const issueSplit = splitMultilineMivEntries(
          strOrNull(next.miv_no_raw),
          strOrNull(next.miv_date_raw),
          strOrNull(next.qty_miv_raw),
          'issue',
          datePivot,
        );
        const returnSplit = splitMultilineMivEntries(
          strOrNull(next.smr_no_raw),
          null,
          strOrNull(next.qty_smr_raw),
          'return',
          datePivot,
        );
        next._legacy_mivs = [...issueSplit.entries, ...returnSplit.entries];
      }
      return { ok: true, updated: next };
    }
    default:
      next[field] = trimmed;
      return { ok: true, updated: next };
  }
}

async function buildSyntheticDemoWorkbookBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();

  // Sheet 1: در راه (2 rows: 1 clean, 1 swapped plate/waybill warning)
  const wsTransit = wb.addWorksheet('در راه', { views: [{ rightToLeft: true }] });
  wsTransit.addRow([
    'ردیف',
    'شماره مجوز ترخیص',
    'تاریخ مجوز ترخیص',
    'تأمین‌کننده',
    'مبدأ ارسال',
    'شماره پکینگ لیست',
    'شماره نگله',
    'شرح کالا',
    'سیستم',
    'زیرسیستم',
    'واحد',
    'شرکت حمل',
    'شماره بارنامه',
    'شماره پلاک',
    'کرایه حمل (ریال)',
    'وضعیت',
  ]);
  wsTransit.addRow([
    1,
    'RN-SYN-1001',
    '03.10.12',
    'Synthetic Vendor Alpha',
    'شهرک صنعتی نمونه',
    'SYN- PL - 024',
    'PKG-01',
    'Auxiliary Lube Pump',
    'Lube Oil',
    'Supply',
    '1',
    'حمل‌ونقل نمونه شمال',
    'WB-9000101',
    '14 ب 228 - ایران 62',
    45_000_000,
    'In Transit',
  ]);
  wsTransit.addRow([
    2,
    'RN-SYN-1002',
    '03.10.15',
    'Synthetic Vendor Beta',
    'کارخانه نمونه دو',
    'SYN- PL - 025',
    'PKG-02',
    'Control Valve Assembly',
    'Lube Oil',
    'Cooling',
    '2',
    'حمل‌ونقل نمونه شرق',
    '12 ع 345 - ایران 62',
    'WB-9000202',
    88_000_000,
    'In Transit',
  ]);

  // Sheet 2: جنرال (2 rows: 1 hand-carry + financial custom_field, 1 standard)
  const wsGeneral = wb.addWorksheet('جنرال', { views: [{ rightToLeft: true }] });
  wsGeneral.addRow([
    'ردیف',
    'تاریخ ورود',
    'شماره رلیز',
    'شماره صورتجلسه ورود',
    'تامین کننده',
    'شماره پکینگ لیست',
    'وزن پکینگ ناخالص',
    'وزن پکینگ خالص',
    'وزن باسکول سایت/بارنامه',
    'طول',
    'عرض',
    'ارتفاع',
    'مبلغ کرایه حمل',
    'کد استراتژی',
    'شماره فاکتور',
    'توضیحات',
  ]);
  wsGeneral.addRow([
    1,
    '02.12.20',
    '3270/2325',
    'HC-SYN-001',
    'Synthetic Vendor Alpha',
    'SYN-PL-024',
    1250.5,
    1100,
    1260,
    1800,
    1200,
    900,
    45_000_000,
    'SYN-STR-01',
    'INV-SYN-001',
    'ورود آزمایشی حمل دستی',
  ]);
  wsGeneral.addRow([
    2,
    '03.01.18',
    '3270/2390',
    'MAP-NK-003',
    'Synthetic Vendor Beta',
    'SYN-PL-025',
    2400,
    2150,
    2410,
    2200,
    1600,
    1100,
    88_000_000,
    'SYN-STR-02',
    'INV-SYN-002',
    'ورود آزمایشی استاندارد',
  ]);

  // Sheet 3: دیتیل (4 rows with stacked multi-date, 4 multi-line MIVs, PCs/PC normalization, unit 2->GAS2, date-in-MER anomaly, semantic replacement row)
  const wsDetail = wb.addWorksheet('دیتیل', { views: [{ rightToLeft: true }] });
  wsDetail.addRow([
    'اطلاعات پایه',
    '',
    '',
    'تأمین و ورود',
    '',
    '',
    '',
    'مشخصات کالا',
    '',
    'انبارش و لات',
    '',
    'مقادیر',
    '',
    '',
    '',
    'OPI',
    '',
    '',
    'MER',
    '',
    'GCV',
    '',
    'MIV',
    '',
    '',
    'SMR',
    '',
    'فیلد سفارشی کارگاه',
  ]);
  wsDetail.addRow([
    'ردیف',
    'تاریخ ورود',
    'واحد',
    'تأمین‌کننده',
    'شماره پکینگ لیست',
    'شماره نگله',
    'شماره آیتم',
    'شرح کالا (لاتین)',
    'تگ / KKS',
    'لوکیشن',
    'کلاس انبارش مپنا',
    'واحد شمارش',
    'مقدار پکینگ لیست',
    'مقدار دریافتی',
    'مقدار قرنطینه / آسیب',
    'وضعیت',
    'شماره',
    'تاریخ',
    'وضعیت',
    'شماره',
    'شماره',
    'مقدار',
    'شماره حواله',
    'تاریخ حواله',
    'مقدار حواله',
    'شماره برگشت',
    'مقدار برگشتی',
    '',
  ]);
  wsDetail.mergeCells('A1:C1');
  wsDetail.mergeCells('D1:G1');
  wsDetail.mergeCells('H1:I1');
  wsDetail.mergeCells('J1:K1');
  wsDetail.mergeCells('L1:O1');
  wsDetail.mergeCells('P1:R1');
  wsDetail.mergeCells('S1:T1');
  wsDetail.mergeCells('U1:V1');
  wsDetail.mergeCells('W1:Y1');
  wsDetail.mergeCells('Z1:AA1');
  wsDetail.mergeCells('AB1:AB2');

  wsDetail.addRow([
    1,
    '02.06.08\n02.06.09',
    '2',
    'Synthetic Vendor Beta',
    'SYN- PL - 025',
    'PKG-02',
    '001',
    'Globe Valve DN50',
    '10SYN10AA001',
    'W1-B4',
    'C',
    'PCs',
    10,
    10,
    1,
    'Close',
    'PS-NK-024',
    '02.12.25',
    '03.05.12',
    '',
    'GCV-SYN-001',
    8,
    'NK-NNC-0001-1\nNK-NNC-0002-1\nNK-NNC-0003-1\nNK-NNC-0004-1',
    '03.01.10\n03.01.15\n03.02.01\n03.02.12',
    6,
    'NNE-SMR-0005',
    1,
    'ZONE-A-SYN',
  ]);
  wsDetail.addRow([
    2,
    '02.12.20',
    '1',
    'Synthetic Vendor Alpha',
    'SYN-PL-024',
    'PKG-01',
    '001',
    'Check Valve DN80',
    '10SYN10AA002',
    'S/SS-01',
    'B',
    'PC',
    12,
    12,
    0,
    'Open',
    '',
    '',
    '',
    '',
    '',
    0,
    '',
    '',
    0,
    '',
    0,
    'ZONE-B-SYN',
  ]);
  wsDetail.addRow([
    3,
    '03.03.01',
    '3',
    'Synthetic Vendor Gamma',
    'SYN-PL-030',
    'PKG-03',
    '001',
    'Pressure Transmitter',
    '10SYN30CP003',
    'W1-A2',
    'D',
    'Pcs',
    8,
    8,
    0,
    'Closed',
    'PS-NK-030',
    '03.03.10',
    'NA',
    '',
    '',
    0,
    '',
    '',
    0,
    '',
    0,
    'ZONE-C-SYN',
  ]);
  wsDetail.addRow([
    4,
    '03.05.05',
    '3',
    'Synthetic Vendor Gamma',
    'SYN-PL-030',
    'PKG-03',
    '001',
    'Pressure Transmitter - Replacement for shortage',
    '10SYN30CP003',
    'W1-A2',
    'D',
    'Pcs',
    2,
    2,
    0,
    'Closed',
    '',
    '',
    '',
    '',
    '',
    0,
    '',
    '',
    0,
    '',
    0,
    'ZONE-C-SYN',
  ]);

  // Sheet 4: نقدینگی حمل (trailing space intentional to exercise real Neka normalization)
  const wsLiq = wb.addWorksheet('نقدینگی حمل ', { views: [{ rightToLeft: true }] });
  wsLiq.addRow([
    'شماره درخواست',
    'تاریخ درحواست',
    'شماره محموله',
    'مبلغ حمل',
    'مبلغ تخلیه',
    'جمع کل',
    'تاریخ وصول نقدینگی',
    'توضیحات',
  ]);
  wsLiq.addRow([
    'LIQ-SYN-001',
    '03.10.20',
    'WB-9000101',
    45_000_000,
    5_000_000,
    50_000_000,
    '03.10.28',
    'تسویه کامل نمونه اول',
  ]);
  wsLiq.addRow([
    'LIQ-SYN-002',
    '03.11.02',
    'WB-9000101\nWB-9000202',
    88_000_000,
    12_000_000,
    100_000_000,
    '03.11.10',
    'تسویه کامل نمونه دوم',
  ]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function registerImportRoutes(app: FastifyInstance, deps: ImportRoutesDeps): void {
  const { db, guards } = deps;

  type CachedIssueCodeSummary = {
    rule_code: string;
    severity: string;
    open_count: number;
    total_count: number;
  };
  const CACHE_TTL_MS = 60_000;
  const RECORD_COUNT_TTL_MS = 30_000;
  const batchIssueAggCache = new Map<
    string,
    { expiresAt: number; issueCodes: CachedIssueCodeSummary[] }
  >();
  const stagingCountCache = new Map<string, { expiresAt: number; count: number }>();
  const recordCountCache = new Map<string, { expiresAt: number; count: number }>();

  function putBoundedCache<V>(map: Map<string, V>, key: string, val: V, maxEntries: number): void {
    if (map.size >= maxEntries) {
      const firstKey = map.keys().next().value;
      if (firstKey !== undefined) map.delete(firstKey);
    }
    map.set(key, val);
  }

  function invalidateProjectRecordCounts(projectId: string): void {
    const prefix = `${projectId}|`;
    for (const k of recordCountCache.keys()) {
      if (k.startsWith(prefix)) recordCountCache.delete(k);
    }
  }

  function invalidateBatchCaches(batchId: string): void {
    const prefix = `${batchId}|`;
    for (const k of batchIssueAggCache.keys()) {
      if (k.startsWith(prefix)) batchIssueAggCache.delete(k);
    }
    for (const k of stagingCountCache.keys()) {
      if (k.startsWith(prefix)) stagingCountCache.delete(k);
    }
  }

  async function resolveRecordCount(
    projectId: string,
    sheet: ImportSheetType,
    searchKeyRaw: string | undefined,
    queryCountFn: () => Promise<number>,
  ): Promise<number> {
    const cacheKey = `${projectId}|${sheet}|${searchKeyRaw?.trim() ?? ''}`;
    const nowMs = Date.now();
    const cached = recordCountCache.get(cacheKey);
    if (cached && cached.expiresAt > nowMs) return cached.count;
    const count = await queryCountFn();
    putBoundedCache(
      recordCountCache,
      cacheKey,
      { expiresAt: nowMs + RECORD_COUNT_TTL_MS, count },
      200,
    );
    return count;
  }

  void app.register(async (scope) => {
    // Scoped binary & multipart parsers (zero effect on Phase 1 JSON routes)
    scope.addContentTypeParser(
      'multipart/form-data',
      { parseAs: 'buffer', bodyLimit: MAX_BODY_BYTES },
      (_req, body, done) => done(null, body),
    );
    scope.addContentTypeParser(
      XLSX_MIME,
      { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES + 1024 },
      (_req, body, done) => done(null, body),
    );
    scope.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES + 1024 },
      (_req, body, done) => done(null, body),
    );
    scope.addContentTypeParser(
      'application/json',
      { parseAs: 'string', bodyLimit: MAX_BODY_BYTES },
      (_req, body, done) => {
        try {
          const text = typeof body === 'string' ? body.trim() : body.toString('utf8').trim();
          done(null, text.length > 0 ? JSON.parse(text) : {});
        } catch (err) {
          done(err as Error, undefined);
        }
      },
    );

    const stageGuard = [guards.requireProjectAccess({ permission: 'legacy_import.stage' })];
    const commitGuard = [guards.requireProjectAccess({ permission: 'legacy_import.commit' })];
    const viewGuard = [guards.requireProjectAccess({ permission: 'operational.view' })];
    const exportGuard = [guards.requireProjectAccess({ permission: 'export.excel_and_forms' })];
    const ownerProjectGuard = [guards.requireOwner(), guards.requireProjectAccess()];

    // 1. List project mapping profiles & entity aliases
    scope.get('/api/v1/imports/profiles', { preHandler: stageGuard }, async (request, reply) => {
      const projCtx = getProjectContext(request);
      await ensureDefaultImportConfig(db.orm, projCtx.project.id, null);
      const [profiles, aliases] = await Promise.all([
        db.orm
          .select()
          .from(importMappingProfiles)
          .where(eq(importMappingProfiles.projectId, projCtx.project.id))
          .orderBy(desc(importMappingProfiles.isDefault), asc(importMappingProfiles.name)),
        db.orm
          .select()
          .from(entityAliases)
          .where(eq(entityAliases.projectId, projCtx.project.id))
          .orderBy(asc(entityAliases.aliasType), asc(entityAliases.sourceValue)),
      ]);

      return reply.status(200).send({
        profiles: profiles.map((p) => ({
          id: p.id,
          project_id: p.projectId,
          name: p.name,
          description: p.description,
          sheet_aliases: p.sheetAliases,
          column_mappings: p.columnMappings,
          header_row_hints: p.headerRowHints,
          options: p.options,
          is_default: p.isDefault,
          created_by: p.createdBy,
          created_at: p.createdAt.toISOString(),
          updated_at: p.updatedAt.toISOString(),
        })),
        aliases: aliases.map((a) => ({
          id: a.id,
          project_id: a.projectId,
          alias_type: a.aliasType,
          source_value: a.sourceValue,
          source_value_norm: a.sourceValueNorm,
          canonical_value: a.canonicalValue,
          created_by: a.createdBy,
          created_at: a.createdAt.toISOString(),
        })),
      });
    });

    // 2. Create/upsert mapping profile & optional entity aliases
    scope.post('/api/v1/imports/profiles', { preHandler: stageGuard }, async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateImportMappingProfileInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات پروفایل نگاشت نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const input = parsed.data;
      const now = new Date();
      const result = await db.orm.transaction(async (tx) => {
        if (input.is_default) {
          await tx
            .update(importMappingProfiles)
            .set({ isDefault: false, updatedAt: now })
            .where(eq(importMappingProfiles.projectId, projCtx.project.id));
        }

        const [existing] = await tx
          .select()
          .from(importMappingProfiles)
          .where(
            and(
              eq(importMappingProfiles.projectId, projCtx.project.id),
              eq(importMappingProfiles.name, input.name),
            ),
          )
          .limit(1);

        let profileRow: typeof importMappingProfiles.$inferSelect | undefined;
        if (existing) {
          [profileRow] = await tx
            .update(importMappingProfiles)
            .set({
              description: input.description ?? null,
              sheetAliases: input.sheet_aliases,
              columnMappings: input.column_mappings,
              headerRowHints: input.header_row_hints,
              options: input.options ?? existing.options,
              isDefault: input.is_default,
              updatedAt: now,
            })
            .where(eq(importMappingProfiles.id, existing.id))
            .returning();
        } else {
          [profileRow] = await tx
            .insert(importMappingProfiles)
            .values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              name: input.name,
              description: input.description ?? null,
              sheetAliases: input.sheet_aliases,
              columnMappings: input.column_mappings,
              headerRowHints: input.header_row_hints,
              options: input.options ?? { date_pivot: 50, max_rows_per_sheet: 100_000 },
              isDefault: input.is_default,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
        }

        let aliasesUpserted = 0;
        for (const alias of input.aliases) {
          const sourceNorm = normalizeAliasKey(alias.source_value);
          if (!sourceNorm) continue;
          const [existingAlias] = await tx
            .select()
            .from(entityAliases)
            .where(
              and(
                eq(entityAliases.projectId, projCtx.project.id),
                eq(entityAliases.aliasType, alias.alias_type),
                eq(entityAliases.sourceValueNorm, sourceNorm),
              ),
            )
            .limit(1);
          if (existingAlias) {
            await tx
              .update(entityAliases)
              .set({
                sourceValue: alias.source_value,
                canonicalValue: alias.canonical_value,
              })
              .where(eq(entityAliases.id, existingAlias.id));
          } else {
            await tx.insert(entityAliases).values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              aliasType: alias.alias_type,
              sourceValue: alias.source_value,
              sourceValueNorm: sourceNorm,
              canonicalValue: alias.canonical_value,
              createdBy: auth.user.id,
              createdAt: now,
            });
          }
          aliasesUpserted += 1;
        }

        return { profileRow, aliasesUpserted };
      });

      if (!result.profileRow) {
        return sendApiError(reply, 500, 'PROFILE_SAVE_FAILED', 'ذخیره پروفایل انجام نشد.');
      }

      return reply.status(201).send({
        profile: {
          id: result.profileRow.id,
          project_id: result.profileRow.projectId,
          name: result.profileRow.name,
          description: result.profileRow.description,
          sheet_aliases: result.profileRow.sheetAliases,
          column_mappings: result.profileRow.columnMappings,
          header_row_hints: result.profileRow.headerRowHints,
          options: result.profileRow.options,
          is_default: result.profileRow.isDefault,
          created_by: result.profileRow.createdBy,
          created_at: result.profileRow.createdAt.toISOString(),
          updated_at: result.profileRow.updatedAt.toISOString(),
        },
        aliases_upserted: result.aliasesUpserted,
      });
    });

    async function loadProfileAndAliases(
      projectId: string,
      profileId: string | undefined,
    ): Promise<
      | {
          ok: true;
          profileRow: typeof importMappingProfiles.$inferSelect | undefined;
          aliasRows: Array<typeof entityAliases.$inferSelect>;
        }
      | { ok: false; status: number; code: string; message: string }
    > {
      let profileRow: typeof importMappingProfiles.$inferSelect | undefined;
      if (profileId) {
        if (!UuidSchema.safeParse(profileId).success) {
          return {
            ok: false,
            status: 400,
            code: 'INVALID_PROFILE_ID',
            message: 'شناسه پروفایل نامعتبر است.',
          };
        }
        [profileRow] = await db.orm
          .select()
          .from(importMappingProfiles)
          .where(
            and(
              eq(importMappingProfiles.id, profileId),
              eq(importMappingProfiles.projectId, projectId),
            ),
          )
          .limit(1);
        if (!profileRow) {
          return {
            ok: false,
            status: 404,
            code: 'PROFILE_NOT_FOUND',
            message: 'پروفایل نگاشت یافت نشد.',
          };
        }
      } else {
        [profileRow] = await db.orm
          .select()
          .from(importMappingProfiles)
          .where(
            and(
              eq(importMappingProfiles.projectId, projectId),
              eq(importMappingProfiles.isDefault, true),
            ),
          )
          .limit(1);
      }

      const aliasRows = await db.orm
        .select()
        .from(entityAliases)
        .where(eq(entityAliases.projectId, projectId));

      return { ok: true, profileRow, aliasRows };
    }

    async function persistStagedFiles(params: {
      auth: ReturnType<typeof getAuthContext>;
      projCtx: ReturnType<typeof getProjectContext>;
      files: UploadedExcelFile[];
      profileRow: typeof importMappingProfiles.$inferSelect | undefined;
      aliasRows: Array<typeof entityAliases.$inferSelect>;
      log: { warn: (obj: unknown, msg: string) => void };
    }) {
      const { auth, projCtx, files, profileRow, aliasRows, log } = params;
      const seenSheetTypes = new Set<ImportSheetType>();
      const mergedSheets: ImportStageSummary['sheets'] = [];
      const mergedIgnored: string[] = [];
      const mergedDetected: ImportSheetType[] = [];
      const mergedRows: Awaited<ReturnType<typeof parseLegacyWorkbook>>['rows'] = [];
      let totalRows = 0;
      let totalErrors = 0;
      let totalWarnings = 0;
      let totalInfo = 0;

      const parseOpts = {
        profile: profileRow
          ? {
              sheet_aliases: profileRow.sheetAliases as Partial<Record<ImportSheetType, string[]>>,
              column_mappings: profileRow.columnMappings as Partial<
                Record<ImportSheetType, Record<string, string>>
              >,
              header_row_hints: profileRow.headerRowHints as Partial<
                Record<ImportSheetType, { header_rows?: number; start_row?: number }>
              >,
              options: profileRow.options,
            }
          : undefined,
        aliases: aliasRows.map((a) => ({
          alias_type: a.aliasType as ImportEntityAliasType,
          source_value: a.sourceValue,
          canonical_value: a.canonicalValue,
        })),
      };

      const hasher = createHash('sha256');
      let totalBytes = 0;

      for (const file of files) {
        hasher.update(file.filename);
        hasher.update(file.buffer);
        totalBytes += file.buffer.length;

        const parsedWorkbook = await parseLegacyWorkbook(file.buffer, parseOpts).catch(
          (err: unknown) => {
            log.warn({ err, filename: file.filename }, 'Failed streaming legacy workbook');
            return null;
          },
        );
        if (!parsedWorkbook) {
          return {
            ok: false as const,
            status: 400,
            code: 'WORKBOOK_PARSE_FAILED',
            message: `خواندن فایل اکسل «${file.filename}» با خطا مواجه شد. لطفاً از سالم بودن فایل اطمینان حاصل کنید.`,
          };
        }

        for (const ign of parsedWorkbook.ignored_sheets) {
          mergedIgnored.push(files.length > 1 ? `${file.filename}: ${ign}` : ign);
        }

        const acceptedInFile = new Set<ImportSheetType>();
        for (const sh of parsedWorkbook.summary.sheets) {
          if (seenSheetTypes.has(sh.sheet_type)) {
            mergedIgnored.push(`${file.filename}: ${sh.sheet_name} (duplicate)`);
            continue;
          }
          seenSheetTypes.add(sh.sheet_type);
          acceptedInFile.add(sh.sheet_type);
          mergedDetected.push(sh.sheet_type);
          mergedSheets.push(sh);
          totalRows += sh.total_rows;
          totalErrors += sh.error_count;
          totalWarnings += sh.warning_count;
          totalInfo += sh.info_count;
        }

        for (const row of parsedWorkbook.rows) {
          if (acceptedInFile.has(row.sheet_type)) {
            mergedRows.push(row);
          }
        }
      }

      if (mergedDetected.length === 0) {
        return {
          ok: false as const,
          status: 400,
          code: 'NO_SUPPORTED_SHEETS',
          message: 'هیچ‌یک از ۴ شیت اصلی (در راه، جنرال، دیتیل، نقدینگی حمل) در فایل‌ها یافت نشد.',
          details: { ignored_sheets: mergedIgnored },
        };
      }

      const missingSheets = IMPORT_SHEET_TYPES.filter((t) => !seenSheetTypes.has(t));
      const mergedSummary: ImportStageSummary = {
        total_rows: totalRows,
        error_count: totalErrors,
        warning_count: totalWarnings,
        info_count: totalInfo,
        sheets: mergedSheets,
        ignored_sheets: mergedIgnored,
        missing_sheets: missingSheets,
      };

      const displayFilename =
        files.length === 1
          ? (files[0]?.filename ?? 'workbook.xlsx')
          : `${files.length} files: ${files.map((f) => f.filename).join(', ')}`.slice(0, 255);
      const fileSha256 = hasher.digest('hex');
      const batchId = uuidv7();
      const now = new Date();
      const initialStatus = totalErrors === 0 && totalWarnings === 0 ? 'reviewed' : 'staged';

      const createdBatch = await db.orm.transaction(async (tx) => {
        const [batch] = await tx
          .insert(importBatches)
          .values({
            id: batchId,
            projectId: projCtx.project.id,
            profileId: profileRow?.id ?? null,
            filename: displayFilename,
            fileSha256,
            fileSizeBytes: totalBytes,
            status: initialStatus,
            totalRows,
            errorCount: totalErrors,
            warningCount: totalWarnings,
            infoCount: totalInfo,
            summaryJson: mergedSummary,
            commitResultJson: null,
            createdBy: auth.user.id,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        const rowValues: Array<typeof importStagingRows.$inferInsert> = [];
        const issueValues: Array<typeof importIssues.$inferInsert> = [];

        for (const draft of mergedRows) {
          const stagingRowId = uuidv7();
          rowValues.push({
            id: stagingRowId,
            projectId: projCtx.project.id,
            batchId,
            sheetType: draft.sheet_type,
            sheetName: draft.sheet_name,
            sourceRowNo: draft.source_row_no,
            rowHash: draft.row_hash,
            status: draft.status,
            rawJson: draft.raw_json,
            normalizedJson: draft.normalized_json,
            customFields: draft.custom_fields,
            errorCount: draft.error_count,
            warningCount: draft.warning_count,
            openErrorCount: draft.error_count,
            openWarningCount: draft.warning_count,
            infoCount: draft.info_count,
            createdAt: now,
            updatedAt: now,
          });
          for (const issue of draft.issues) {
            issueValues.push({
              id: uuidv7(),
              projectId: projCtx.project.id,
              batchId,
              stagingRowId,
              sheetType: issue.sheet_type,
              sourceRowNo: issue.source_row_no,
              columnKey: issue.column_key,
              columnLetter: issue.column_letter,
              ruleCode: issue.rule_code,
              severity: issue.severity,
              messageFa: issue.message_fa,
              messageEn: issue.message_en,
              rawValue: issue.raw_value,
              suggestedValue: issue.suggested_value,
              resolution: 'open',
              createdAt: now,
            });
          }
        }

        for (let i = 0; i < rowValues.length; i += INSERT_CHUNK_SIZE) {
          await tx.insert(importStagingRows).values(rowValues.slice(i, i + INSERT_CHUNK_SIZE));
        }
        for (let i = 0; i < issueValues.length; i += INSERT_CHUNK_SIZE) {
          await tx.insert(importIssues).values(issueValues.slice(i, i + INSERT_CHUNK_SIZE));
        }

        await tx.insert(auditLog).values({
          id: uuidv7(),
          actorId: auth.user.id,
          deviceId: auth.session.deviceId,
          projectId: projCtx.project.id,
          entityType: 'import_batch',
          entityId: batchId,
          action: 'legacy_import_staged',
          beforeJson: null,
          afterJson: {
            filename: displayFilename,
            file_count: files.length,
            total_rows: totalRows,
            error_count: totalErrors,
            warning_count: totalWarnings,
            info_count: totalInfo,
            detected_sheets: mergedDetected,
          },
          createdAt: now,
        });

        return batch;
      });

      if (!createdBatch) {
        return {
          ok: false as const,
          status: 500,
          code: 'STAGE_FAILED',
          message: 'ثبت دسته واردسازی انجام نشد.',
        };
      }

      return { ok: true as const, batch: createdBatch, summary: mergedSummary };
    }

    // 3. Stage one or multiple uploaded `.xlsx` workbooks (multipart, raw binary, or base64 JSON)
    scope.post(
      '/api/v1/imports/stage',
      { preHandler: stageGuard, bodyLimit: MAX_BODY_BYTES },
      async (request, reply) => {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const contentType = String(request.headers['content-type'] ?? '').toLowerCase();
        const query = request.query as { filename?: string; profile_id?: string };

        const uploadedFiles: UploadedExcelFile[] = [];
        let profileId: string | undefined = query.profile_id;

        if (contentType.startsWith('multipart/form-data')) {
          if (!Buffer.isBuffer(request.body)) {
            return sendApiError(reply, 400, 'INVALID_MULTIPART', 'بدنه multipart نامعتبر است.');
          }
          const extracted = parseMultipartFormData(
            String(request.headers['content-type'] ?? ''),
            request.body,
          );
          if (!extracted) {
            return sendApiError(
              reply,
              400,
              'FILE_REQUIRED',
              'فایل اکسل (.xlsx) در درخواست multipart یافت نشد.',
            );
          }
          uploadedFiles.push(...extracted.files);
          profileId = extracted.profileId ?? profileId;
        } else if (
          contentType.startsWith(XLSX_MIME) ||
          contentType.startsWith('application/octet-stream')
        ) {
          if (!Buffer.isBuffer(request.body)) {
            return sendApiError(reply, 400, 'INVALID_BINARY', 'بدنه باینری فایل نامعتبر است.');
          }
          const headerFn =
            typeof request.headers['x-filename'] === 'string'
              ? safeDecodeUri(request.headers['x-filename'])
              : undefined;
          uploadedFiles.push({
            filename: sanitizeUploadFilename(headerFn ?? query.filename),
            buffer: request.body,
          });
        } else {
          const parsedBody = ImportStageJsonInputSchema.safeParse(request.body);
          if (!parsedBody.success) {
            return sendApiError(
              reply,
              400,
              'VALIDATION_ERROR',
              'فایل اکسل باید با نام و محتوای base64 معتبر ارسال شود.',
              parsedBody.error.flatten(),
            );
          }
          profileId = parsedBody.data.profile_id ?? profileId;
          const items = 'files' in parsedBody.data ? parsedBody.data.files : [parsedBody.data];
          for (const item of items) {
            const b64 = item.content_base64.replace(/^data:[^;]+;base64,/, '').trim();
            if (!/^[A-Za-z0-9+/=\s]+$/.test(b64)) {
              return sendApiError(reply, 400, 'INVALID_BASE64', 'کدگذاری base64 فایل نامعتبر است.');
            }
            uploadedFiles.push({
              filename: sanitizeUploadFilename(item.filename),
              buffer: Buffer.from(b64, 'base64'),
            });
          }
        }

        if (uploadedFiles.length === 0 || uploadedFiles.length > MAX_UPLOAD_FILES) {
          return sendApiError(
            reply,
            400,
            'INVALID_FILE_COUNT',
            `تعداد فایل‌های ارسالی باید بین ۱ تا ${MAX_UPLOAD_FILES} عدد باشد.`,
          );
        }

        for (const file of uploadedFiles) {
          if (!hasAllowedExcelExtension(file.filename)) {
            return sendApiError(
              reply,
              400,
              'UNSUPPORTED_FILE_TYPE',
              'فقط فایل‌های اکسل با پسوند .xlsx یا .xlsm مجاز هستند.',
            );
          }
          if (file.buffer.length === 0) {
            return sendApiError(reply, 400, 'EMPTY_FILE', 'فایل ارسال‌شده خالی است.');
          }
          if (file.buffer.length > MAX_UPLOAD_BYTES) {
            return sendApiError(
              reply,
              413,
              'FILE_TOO_LARGE',
              'حجم هر فایل اکسل نباید بیشتر از ۲۵ مگابایت باشد.',
            );
          }
          if (!isZipMagic(file.buffer)) {
            return sendApiError(
              reply,
              400,
              'INVALID_WORKBOOK_FILE',
              'ساختار فایل ارسال‌شده یک فایل .xlsx معتبر نیست.',
            );
          }
        }

        const loaded = await loadProfileAndAliases(projCtx.project.id, profileId);
        if (!loaded.ok) {
          return sendApiError(reply, loaded.status, loaded.code, loaded.message);
        }

        const staged = await persistStagedFiles({
          auth,
          projCtx,
          files: uploadedFiles,
          profileRow: loaded.profileRow,
          aliasRows: loaded.aliasRows,
          log: request.log,
        });
        if (!staged.ok) {
          return sendApiError(reply, staged.status, staged.code, staged.message, staged.details);
        }

        return reply.status(201).send({
          batch: serializeBatch(staged.batch),
          summary: staged.summary,
        });
      },
    );

    // 3b. 1-click synthetic 4-sheet demo workbook staging (100% synthetic data)
    scope.post(
      '/api/v1/imports/stage-synthetic',
      { preHandler: stageGuard },
      async (request, reply) => {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const body = (request.body ?? {}) as { profile_id?: string };

        const loaded = await loadProfileAndAliases(projCtx.project.id, body.profile_id);
        if (!loaded.ok) {
          return sendApiError(reply, loaded.status, loaded.code, loaded.message);
        }

        const buf = await buildSyntheticDemoWorkbookBuffer();
        const staged = await persistStagedFiles({
          auth,
          projCtx,
          files: [{ filename: 'samaan-synthetic-4sheet-demo.xlsx', buffer: buf }],
          profileRow: loaded.profileRow,
          aliasRows: loaded.aliasRows,
          log: request.log,
        });
        if (!staged.ok) {
          return sendApiError(reply, staged.status, staged.code, staged.message, staged.details);
        }

        return reply.status(201).send({
          batch: serializeBatch(staged.batch),
          summary: staged.summary,
        });
      },
    );

    // 4. List project import batches
    scope.get('/api/v1/imports/batches', { preHandler: stageGuard }, async (request, reply) => {
      const projCtx = getProjectContext(request);
      const rows = await db.orm
        .select()
        .from(importBatches)
        .where(eq(importBatches.projectId, projCtx.project.id))
        .orderBy(desc(importBatches.createdAt))
        .limit(100);

      return reply.status(200).send({
        batches: rows.map(serializeBatch),
      });
    });

    // 5. Get single batch details
    scope.get(
      '/api/v1/imports/batches/:batchId',
      { preHandler: stageGuard },
      async (request, reply) => {
        const projCtx = getProjectContext(request);
        const { batchId } = request.params as { batchId: string };
        if (!UuidSchema.safeParse(batchId).success) {
          return sendApiError(reply, 400, 'INVALID_BATCH_ID', 'شناسه دسته نامعتبر است.');
        }

        const [batch] = await db.orm
          .select()
          .from(importBatches)
          .where(
            and(eq(importBatches.id, batchId), eq(importBatches.projectId, projCtx.project.id)),
          )
          .limit(1);

        if (!batch) {
          return sendApiError(reply, 404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
        }

        return reply.status(200).send({
          batch: serializeBatch(batch),
        });
      },
    );

    // 6. Paginated & filterable staging rows + attached issues
    scope.get(
      '/api/v1/imports/batches/:batchId/rows',
      { preHandler: stageGuard },
      async (request, reply) => {
        const projCtx = getProjectContext(request);
        const { batchId } = request.params as { batchId: string };
        if (!UuidSchema.safeParse(batchId).success) {
          return sendApiError(reply, 400, 'INVALID_BATCH_ID', 'شناسه دسته نامعتبر است.');
        }

        const [batch] = await db.orm
          .select({
            id: importBatches.id,
            totalRows: importBatches.totalRows,
            summaryJson: importBatches.summaryJson,
            updatedAt: importBatches.updatedAt,
          })
          .from(importBatches)
          .where(
            and(eq(importBatches.id, batchId), eq(importBatches.projectId, projCtx.project.id)),
          )
          .limit(1);
        if (!batch) {
          return sendApiError(reply, 404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
        }

        const query = request.query as {
          sheet?: string;
          severity?: string;
          issueCode?: string;
          status?: string;
          search?: string;
          page?: string;
          page_size?: string;
        };

        const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);
        const pageSize = Math.min(
          200,
          Math.max(1, Number.parseInt(query.page_size ?? '50', 10) || 50),
        );
        const offset = (page - 1) * pageSize;
        const allowFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);

        const conditions = [
          eq(importStagingRows.batchId, batchId),
          eq(importStagingRows.projectId, projCtx.project.id),
        ];
        const issueCodeConditions = [
          eq(importIssues.batchId, batchId),
          eq(importIssues.projectId, projCtx.project.id),
        ];

        const validSheet =
          query.sheet && ImportSheetTypeSchema.safeParse(query.sheet).success
            ? (query.sheet as ImportSheetType)
            : undefined;
        if (validSheet) {
          conditions.push(eq(importStagingRows.sheetType, validSheet));
          issueCodeConditions.push(eq(importIssues.sheetType, validSheet));
        }
        if (query.status) {
          conditions.push(eq(importStagingRows.status, query.status));
        }
        if (query.severity === 'error') {
          conditions.push(sql`${importStagingRows.openErrorCount} > 0`);
        } else if (query.severity === 'warning') {
          conditions.push(sql`${importStagingRows.openWarningCount} > 0`);
        } else if (query.severity === 'info_normalized') {
          conditions.push(sql`${importStagingRows.infoCount} > 0`);
        }
        const trimmedIssueCode = query.issueCode?.trim();
        if (trimmedIssueCode) {
          conditions.push(
            sql`EXISTS (SELECT 1 FROM import_issues ii WHERE ii.staging_row_id = ${importStagingRows.id} AND ii.batch_id = ${batchId} AND ii.rule_code = ${trimmedIssueCode})`,
          );
        }
        const trimmedSearch = query.search?.trim();
        if (trimmedSearch) {
          const normalizedSearch = toLatinDigits(normalizeLetters(trimmedSearch));
          const escapedSearch = normalizedSearch.replace(/[\\%_]/g, (m) => `\\${m}`);
          const likePattern = `%${escapedSearch}%`;
          const n = importStagingRows.normalizedJson;
          conditions.push(
            sql`(
              CAST(${importStagingRows.sourceRowNo} AS text) ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'packing_list_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'package_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'item_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'tag_kks', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'release_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'arrival_notice_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'waybill_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'description', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'description_en', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'description_fa', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'supplier_name', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'request_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'shipment_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'opi_no', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'miv_no_raw', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${n}->>'smr_no_raw', '') ILIKE ${likePattern} ESCAPE '\\'
              OR COALESCE(${importStagingRows.customFields}->>'شماره REP', '') ILIKE ${likePattern} ESCAPE '\\'
              ${
                allowFinancials
                  ? sql`OR COALESCE(${n}->>'remarks', '') ILIKE ${likePattern} ESCAPE '\\'`
                  : sql`OR (${importStagingRows.sheetType} <> 'freight_liquidity' AND COALESCE(${n}->>'remarks', '') ILIKE ${likePattern} ESCAPE '\\')`
              }
            )`,
          );
        }

        const batchUpdatedMs = batch.updatedAt.getTime();
        const nowMs = Date.now();
        const aggCacheKey = `${batchId}|${batchUpdatedMs}|${validSheet ?? 'all'}`;
        const cachedAgg = batchIssueAggCache.get(aggCacheKey);
        const issueCodesPromise: Promise<CachedIssueCodeSummary[]> =
          cachedAgg && cachedAgg.expiresAt > nowMs
            ? Promise.resolve(cachedAgg.issueCodes)
            : db.orm
                .select({
                  rule_code: importIssues.ruleCode,
                  severity: importIssues.severity,
                  open_count: sql<number>`COALESCE(SUM(CASE WHEN ${importIssues.resolution} = 'open' THEN 1 ELSE 0 END), 0)::int`,
                  total_count: sql<number>`COUNT(*)::int`,
                })
                .from(importIssues)
                .where(and(...issueCodeConditions))
                .groupBy(importIssues.ruleCode, importIssues.severity)
                .orderBy(
                  sql`COALESCE(SUM(CASE WHEN ${importIssues.resolution} = 'open' THEN 1 ELSE 0 END), 0) DESC`,
                  sql`COUNT(*) DESC`,
                  asc(importIssues.ruleCode),
                )
                .then((aggRows) => {
                  putBoundedCache(
                    batchIssueAggCache,
                    aggCacheKey,
                    { expiresAt: nowMs + CACHE_TTL_MS, issueCodes: aggRows },
                    200,
                  );
                  return aggRows;
                });

        const hasExtraRowFilters = Boolean(
          query.status || query.severity || trimmedIssueCode || trimmedSearch,
        );
        const countCacheKey = `${batchId}|${batchUpdatedMs}|${validSheet ?? 'all'}|${query.status ?? ''}|${query.severity ?? ''}|${trimmedIssueCode ?? ''}|${trimmedSearch ?? ''}`;
        let countPromise: Promise<number>;
        if (!validSheet && !hasExtraRowFilters) {
          countPromise = Promise.resolve(batch.totalRows);
        } else if (validSheet && !hasExtraRowFilters) {
          const sheetSum = batch.summaryJson?.sheets?.find((s) => s.sheet_type === validSheet);
          countPromise =
            sheetSum !== undefined
              ? Promise.resolve(sheetSum.total_rows)
              : db.orm
                  .select({ count: sql<number>`count(*)::int` })
                  .from(importStagingRows)
                  .where(and(...conditions))
                  .then((r) => r[0]?.count ?? 0);
        } else {
          const cachedCount = stagingCountCache.get(countCacheKey);
          countPromise =
            cachedCount && cachedCount.expiresAt > nowMs
              ? Promise.resolve(cachedCount.count)
              : db.orm
                  .select({ count: sql<number>`count(*)::int` })
                  .from(importStagingRows)
                  .where(and(...conditions))
                  .then((r) => {
                    const c = r[0]?.count ?? 0;
                    putBoundedCache(
                      stagingCountCache,
                      countCacheKey,
                      { expiresAt: nowMs + CACHE_TTL_MS, count: c },
                      500,
                    );
                    return c;
                  });
        }

        const [totalRowsCount, rows, issueCodeAggRows] = await Promise.all([
          countPromise,
          db.orm
            .select()
            .from(importStagingRows)
            .where(and(...conditions))
            .orderBy(asc(importStagingRows.id))
            .limit(pageSize)
            .offset(offset),
          issueCodesPromise,
        ]);

        let matchingOpenWarnings = 0;
        let matchingOpenErrors = 0;
        const sevFilter =
          query.severity && ['error', 'warning', 'info_normalized'].includes(query.severity)
            ? query.severity
            : null;
        for (const ic of issueCodeAggRows) {
          if (trimmedIssueCode && ic.rule_code !== trimmedIssueCode) continue;
          if (sevFilter && ic.severity !== sevFilter) continue;
          if (ic.severity === 'warning') matchingOpenWarnings += ic.open_count;
          else if (ic.severity === 'error') matchingOpenErrors += ic.open_count;
        }

        const rowIds = rows.map((r) => r.id);
        const issueRows =
          rowIds.length > 0
            ? await db.orm
                .select()
                .from(importIssues)
                .where(inArray(importIssues.stagingRowId, rowIds))
                .orderBy(asc(importIssues.createdAt))
            : [];

        const issuesByRow = new Map<string, ReturnType<typeof serializeIssue>[]>();
        for (const iss of issueRows) {
          const list = issuesByRow.get(iss.stagingRowId);
          const serialized = serializeIssue(iss, allowFinancials);
          if (list) list.push(serialized);
          else issuesByRow.set(iss.stagingRowId, [serialized]);
        }

        return reply.status(200).send({
          page,
          page_size: pageSize,
          total: totalRowsCount,
          financials_redacted: !allowFinancials,
          issue_codes: issueCodeAggRows,
          matching_open_warnings: matchingOpenWarnings,
          matching_open_errors: matchingOpenErrors,
          rows: rows.map((r) => ({
            id: r.id,
            project_id: r.projectId,
            batch_id: r.batchId,
            sheet_type: r.sheetType,
            sheet_name: r.sheetName,
            source_row_no: r.sourceRowNo,
            row_hash: r.rowHash,
            status: r.status,
            raw_json: redactStagingPayload(r.sheetType, r.rawJson, allowFinancials),
            normalized_json: redactStagingPayload(r.sheetType, r.normalizedJson, allowFinancials),
            custom_fields: redactCustomFields(r.customFields, allowFinancials),
            error_count: r.errorCount,
            warning_count: r.warningCount,
            info_count: r.infoCount,
            issues: issuesByRow.get(r.id) ?? [],
            created_at: r.createdAt.toISOString(),
            updated_at: r.updatedAt.toISOString(),
          })),
        });
      },
    );

    // 7. Resolve / override / skip an issue prior to commit
    scope.patch(
      '/api/v1/imports/batches/:batchId/issues/:issueId',
      { preHandler: stageGuard },
      async (request, reply) => {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const { batchId, issueId } = request.params as { batchId: string; issueId: string };
        if (!UuidSchema.safeParse(batchId).success || !UuidSchema.safeParse(issueId).success) {
          return sendApiError(reply, 400, 'INVALID_ID', 'شناسه دسته یا خطا نامعتبر است.');
        }

        const parsed = ImportResolutionInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'ورودی بررسی خطا نامعتبر است.',
            parsed.error.flatten(),
          );
        }

        const [batch] = await db.orm
          .select()
          .from(importBatches)
          .where(
            and(eq(importBatches.id, batchId), eq(importBatches.projectId, projCtx.project.id)),
          )
          .limit(1);
        if (!batch) {
          return sendApiError(reply, 404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
        }
        if (batch.status === 'committed') {
          return sendApiError(
            reply,
            409,
            'BATCH_ALREADY_COMMITTED',
            'این دسته قبلاً ثبت نهایی شده و قابل ویرایش نیست.',
          );
        }

        const [issue] = await db.orm
          .select()
          .from(importIssues)
          .where(
            and(
              eq(importIssues.id, issueId),
              eq(importIssues.batchId, batchId),
              eq(importIssues.projectId, projCtx.project.id),
            ),
          )
          .limit(1);
        if (!issue) {
          return sendApiError(reply, 404, 'ISSUE_NOT_FOUND', 'مورد خطا/هشدار یافت نشد.');
        }

        const [stagingRow] = await db.orm
          .select()
          .from(importStagingRows)
          .where(eq(importStagingRows.id, issue.stagingRowId))
          .limit(1);
        if (!stagingRow) {
          return sendApiError(reply, 404, 'STAGING_ROW_NOT_FOUND', 'ردیف میانی یافت نشد.');
        }

        const input = parsed.data;
        const sheetType = stagingRow.sheetType as ImportSheetType;
        let nextNormalized = { ...stagingRow.normalizedJson };
        const nextCustomFields = { ...stagingRow.customFields };
        let nextResolution: 'open' | 'accepted' | 'overridden' | 'skipped' = 'open';
        let overrideField: string | null = issue.overrideField;
        let overrideValue: string | null = issue.overrideValue;

        if (input.action === 'accept') {
          nextResolution = 'accepted';
          if (
            issue.ruleCode === 'DATE_IN_STATUS_COLUMN' &&
            issue.suggestedValue &&
            issue.columnKey
          ) {
            nextNormalized[issue.columnKey] = normalizeStatus(issue.suggestedValue).value;
          }
          // 1-click swap for swapped Iranian plate & waybill
          if (issue.ruleCode === 'SWAPPED_PLATE_WAYBILL' && issue.suggestedValue) {
            try {
              const pair = JSON.parse(issue.suggestedValue) as {
                waybill_no?: string | null;
                vehicle_plate?: string | null;
              };
              nextNormalized.waybill_no = pair.waybill_no ?? null;
              nextNormalized.vehicle_plate = pair.vehicle_plate ?? null;
            } catch {
              // ignore malformed suggestion
            }
          }
        } else if (input.action === 'skip') {
          nextResolution = 'skipped';
        } else if (input.action === 'reopen') {
          nextResolution = 'open';
          overrideField = null;
          overrideValue = null;
        } else if (input.action === 'override') {
          const targetField = input.override_field ?? issue.columnKey;
          if (!targetField) {
            return sendApiError(
              reply,
              400,
              'OVERRIDE_FIELD_REQUIRED',
              'نام ستون برای اعمال مقدار جایگزین مشخص نشده است.',
            );
          }
          if (
            issue.ruleCode === 'SWAPPED_PLATE_WAYBILL' &&
            typeof input.override_value === 'string' &&
            input.override_value.trim().startsWith('{')
          ) {
            try {
              const pair = JSON.parse(input.override_value) as {
                waybill_no?: string | null;
                vehicle_plate?: string | null;
              };
              nextNormalized.waybill_no = pair.waybill_no ?? null;
              nextNormalized.vehicle_plate = pair.vehicle_plate ?? null;
            } catch {
              return sendApiError(
                reply,
                400,
                'INVALID_OVERRIDE_JSON',
                'قالب JSON جابه‌جایی نامعتبر است.',
              );
            }
          } else {
            const applied = applyOverrideValueToNormalized(
              sheetType,
              targetField,
              input.override_value ?? null,
              nextNormalized,
            );
            if (!applied.ok) {
              return sendApiError(reply, 400, 'INVALID_OVERRIDE_VALUE', applied.message);
            }
            nextNormalized = applied.updated;
            if (applied.multiDatesField) {
              const existingMulti =
                nextCustomFields._multi_dates && typeof nextCustomFields._multi_dates === 'object'
                  ? { ...(nextCustomFields._multi_dates as Record<string, PreservedLegacyDate[]>) }
                  : {};
              if (applied.multiDatesField.dates && applied.multiDatesField.dates.length >= 2) {
                existingMulti[applied.multiDatesField.field] = applied.multiDatesField.dates;
              } else {
                delete existingMulti[applied.multiDatesField.field];
              }
              if (Object.keys(existingMulti).length > 0) {
                nextCustomFields._multi_dates = existingMulti;
              } else {
                delete nextCustomFields._multi_dates;
              }
            }
          }
          nextResolution = 'overridden';
          overrideField = targetField;
          overrideValue = input.override_value ?? null;
        }

        const now = new Date();
        const updated = await db.orm.transaction(async (tx) => {
          const [updatedIssue] = await tx
            .update(importIssues)
            .set({
              resolution: nextResolution,
              overrideField,
              overrideValue,
              resolutionNote: input.note ?? null,
              resolvedBy: nextResolution === 'open' ? null : auth.user.id,
              resolvedAt: nextResolution === 'open' ? null : now,
            })
            .where(eq(importIssues.id, issue.id))
            .returning();

          const rowIssues = await tx
            .select()
            .from(importIssues)
            .where(eq(importIssues.stagingRowId, stagingRow.id));

          let openErrors = 0;
          let openWarnings = 0;
          let openInfo = 0;
          let hasSkipped = false;
          for (const ri of rowIssues) {
            if (ri.resolution === 'skipped') hasSkipped = true;
            if (ri.resolution !== 'open') continue;
            if (ri.severity === 'error') openErrors += 1;
            else if (ri.severity === 'warning') openWarnings += 1;
            else openInfo += 1;
          }

          const nextRowStatus =
            input.action === 'skip' || hasSkipped
              ? 'skipped'
              : openErrors > 0
                ? 'error'
                : openWarnings > 0
                  ? 'warning'
                  : 'valid';

          const [updatedRow] = await tx
            .update(importStagingRows)
            .set({
              normalizedJson: nextNormalized,
              customFields: nextCustomFields,
              status: nextRowStatus,
              errorCount: openErrors,
              warningCount: openWarnings,
              openErrorCount: openErrors,
              openWarningCount: openWarnings,
              infoCount: openInfo,
              updatedAt: now,
            })
            .where(eq(importStagingRows.id, stagingRow.id))
            .returning();

          const [batchTotals] = await tx
            .select({
              err: sql<number>`COALESCE(SUM(CASE WHEN ${importStagingRows.status} <> 'skipped' THEN ${importStagingRows.errorCount} ELSE 0 END), 0)::int`,
              warn: sql<number>`COALESCE(SUM(CASE WHEN ${importStagingRows.status} <> 'skipped' THEN ${importStagingRows.warningCount} ELSE 0 END), 0)::int`,
              info: sql<number>`COALESCE(SUM(CASE WHEN ${importStagingRows.status} <> 'skipped' THEN ${importStagingRows.infoCount} ELSE 0 END), 0)::int`,
            })
            .from(importStagingRows)
            .where(eq(importStagingRows.batchId, batchId));

          const batchErrors = batchTotals?.err ?? 0;
          const batchWarnings = batchTotals?.warn ?? 0;
          const batchInfo = batchTotals?.info ?? 0;
          const nextBatchStatus = batchErrors === 0 && batchWarnings === 0 ? 'reviewed' : 'staged';

          const [updatedBatch] = await tx
            .update(importBatches)
            .set({
              errorCount: batchErrors,
              warningCount: batchWarnings,
              infoCount: batchInfo,
              status: nextBatchStatus,
              updatedAt: now,
            })
            .where(eq(importBatches.id, batchId))
            .returning();

          return { updatedIssue, updatedRow, updatedBatch };
        });

        invalidateBatchCaches(batchId);
        const allowFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);
        return reply.status(200).send({
          issue: updated.updatedIssue
            ? serializeIssue(updated.updatedIssue, allowFinancials)
            : null,
          row_status: updated.updatedRow?.status ?? null,
          batch: updated.updatedBatch ? serializeBatch(updated.updatedBatch) : null,
        });
      },
    );

    // 7b. Set-based bulk resolve for filtered open issues (safe & fast on 25K+ row batches)
    scope.post(
      '/api/v1/imports/batches/:batchId/issues/bulk-resolve',
      { preHandler: stageGuard },
      async (request, reply) => {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const { batchId } = request.params as { batchId: string };
        if (!UuidSchema.safeParse(batchId).success) {
          return sendApiError(reply, 400, 'INVALID_BATCH_ID', 'شناسه دسته نامعتبر است.');
        }

        const parsed = ImportBulkResolveInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'ورودی بررسی گروهی نامعتبر است.',
            parsed.error.flatten(),
          );
        }

        const input = parsed.data;
        if (input.action === 'accept' && input.severity === 'error') {
          return sendApiError(
            reply,
            400,
            'CANNOT_BULK_ACCEPT_ERRORS',
            'خطاهای مسدودکننده را نمی‌توان گروهی تأیید کرد؛ آن‌ها را اصلاح کنید یا ردیف‌ها را رد نمایید.',
          );
        }

        const [batch] = await db.orm
          .select()
          .from(importBatches)
          .where(
            and(eq(importBatches.id, batchId), eq(importBatches.projectId, projCtx.project.id)),
          )
          .limit(1);
        if (!batch) {
          return sendApiError(reply, 404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
        }
        if (batch.status === 'committed') {
          return sendApiError(
            reply,
            409,
            'BATCH_ALREADY_COMMITTED',
            'این دسته قبلاً ثبت نهایی شده و قابل ویرایش نیست.',
          );
        }

        const issueConds = [
          eq(importIssues.projectId, projCtx.project.id),
          eq(importIssues.batchId, batchId),
          eq(importIssues.resolution, 'open'),
        ];
        if (input.sheet) {
          issueConds.push(eq(importIssues.sheetType, input.sheet));
        }
        if (input.issueCode) {
          issueConds.push(eq(importIssues.ruleCode, input.issueCode));
        }
        if (input.action === 'accept') {
          issueConds.push(eq(importIssues.severity, input.severity ?? 'warning'));
        } else {
          issueConds.push(
            input.severity
              ? eq(importIssues.severity, input.severity)
              : inArray(importIssues.severity, ['warning', 'error']),
          );
        }

        const now = new Date();
        const nextResolution = input.action === 'accept' ? 'accepted' : 'skipped';

        const result = await db.orm.transaction(async (tx) => {
          if (input.action === 'accept') {
            const autoFixIssues = await tx
              .select({
                stagingRowId: importIssues.stagingRowId,
                ruleCode: importIssues.ruleCode,
                columnKey: importIssues.columnKey,
                suggestedValue: importIssues.suggestedValue,
              })
              .from(importIssues)
              .where(
                and(
                  ...issueConds,
                  inArray(importIssues.ruleCode, [
                    'SWAPPED_PLATE_WAYBILL',
                    'DATE_IN_STATUS_COLUMN',
                  ]),
                  sql`${importIssues.suggestedValue} IS NOT NULL`,
                ),
              );

            if (autoFixIssues.length > 0) {
              const fixesByRow = new Map<string, typeof autoFixIssues>();
              for (const iss of autoFixIssues) {
                const list = fixesByRow.get(iss.stagingRowId) ?? [];
                list.push(iss);
                fixesByRow.set(iss.stagingRowId, list);
              }
              const rowIdsToFix = Array.from(fixesByRow.keys());
              for (let i = 0; i < rowIdsToFix.length; i += INSERT_CHUNK_SIZE) {
                const chunkIds = rowIdsToFix.slice(i, i + INSERT_CHUNK_SIZE);
                const targetRows = await tx
                  .select({
                    id: importStagingRows.id,
                    normalizedJson: importStagingRows.normalizedJson,
                  })
                  .from(importStagingRows)
                  .where(inArray(importStagingRows.id, chunkIds));

                for (const sr of targetRows) {
                  const rowFixes = fixesByRow.get(sr.id) ?? [];
                  const nextNormalized = { ...sr.normalizedJson };
                  let mutated = false;
                  for (const iss of rowFixes) {
                    if (
                      iss.ruleCode === 'DATE_IN_STATUS_COLUMN' &&
                      iss.suggestedValue &&
                      iss.columnKey
                    ) {
                      nextNormalized[iss.columnKey] = normalizeStatus(iss.suggestedValue).value;
                      mutated = true;
                    } else if (iss.ruleCode === 'SWAPPED_PLATE_WAYBILL' && iss.suggestedValue) {
                      try {
                        const pair = JSON.parse(iss.suggestedValue) as {
                          waybill_no?: string | null;
                          vehicle_plate?: string | null;
                        };
                        nextNormalized.waybill_no = pair.waybill_no ?? null;
                        nextNormalized.vehicle_plate = pair.vehicle_plate ?? null;
                        mutated = true;
                      } catch {
                        // ignore malformed suggestion
                      }
                    }
                  }
                  if (mutated) {
                    await tx
                      .update(importStagingRows)
                      .set({ normalizedJson: nextNormalized, updatedAt: now })
                      .where(eq(importStagingRows.id, sr.id));
                  }
                }
              }
            }
          }

          const updatedIssues = await tx
            .update(importIssues)
            .set({
              resolution: nextResolution,
              resolutionNote: input.note ?? null,
              resolvedBy: auth.user.id,
              resolvedAt: now,
            })
            .where(and(...issueConds))
            .returning({ id: importIssues.id, stagingRowId: importIssues.stagingRowId });

          const affectedRowIds = Array.from(new Set(updatedIssues.map((u) => u.stagingRowId)));
          for (let i = 0; i < affectedRowIds.length; i += 200) {
            const chunkIds = affectedRowIds.slice(i, i + 200);
            const idList = sql.join(
              chunkIds.map((id) => sql`${id}`),
              sql`, `,
            );
            await tx.execute(sql`
              UPDATE import_staging_rows
              SET
                error_count = agg.err_cnt,
                warning_count = agg.warn_cnt,
                open_error_count = agg.err_cnt,
                open_warning_count = agg.warn_cnt,
                info_count = agg.info_cnt,
                status = CASE
                  WHEN agg.skip_cnt > 0 THEN 'skipped'
                  WHEN agg.err_cnt > 0 THEN 'error'
                  WHEN agg.warn_cnt > 0 THEN 'warning'
                  ELSE 'valid'
                END,
                updated_at = ${now.toISOString()}::timestamptz
              FROM (
                SELECT
                  staging_row_id,
                  COALESCE(SUM(CASE WHEN resolution = 'skipped' THEN 1 ELSE 0 END), 0)::int AS skip_cnt,
                  COALESCE(SUM(CASE WHEN resolution = 'open' AND severity = 'error' THEN 1 ELSE 0 END), 0)::int AS err_cnt,
                  COALESCE(SUM(CASE WHEN resolution = 'open' AND severity = 'warning' THEN 1 ELSE 0 END), 0)::int AS warn_cnt,
                  COALESCE(SUM(CASE WHEN resolution = 'open' AND severity = 'info_normalized' THEN 1 ELSE 0 END), 0)::int AS info_cnt
                FROM import_issues
                WHERE staging_row_id IN (${idList})
                GROUP BY staging_row_id
              ) AS agg
              WHERE import_staging_rows.id = agg.staging_row_id
            `);
          }

          const [batchTotals] = await tx
            .select({
              err: sql<number>`COALESCE(SUM(CASE WHEN ${importStagingRows.status} <> 'skipped' THEN ${importStagingRows.errorCount} ELSE 0 END), 0)::int`,
              warn: sql<number>`COALESCE(SUM(CASE WHEN ${importStagingRows.status} <> 'skipped' THEN ${importStagingRows.warningCount} ELSE 0 END), 0)::int`,
              info: sql<number>`COALESCE(SUM(CASE WHEN ${importStagingRows.status} <> 'skipped' THEN ${importStagingRows.infoCount} ELSE 0 END), 0)::int`,
            })
            .from(importStagingRows)
            .where(eq(importStagingRows.batchId, batchId));

          const batchErrors = batchTotals?.err ?? 0;
          const batchWarnings = batchTotals?.warn ?? 0;
          const batchInfo = batchTotals?.info ?? 0;
          const nextBatchStatus = batchErrors === 0 && batchWarnings === 0 ? 'reviewed' : 'staged';

          const [updatedBatch] = await tx
            .update(importBatches)
            .set({
              errorCount: batchErrors,
              warningCount: batchWarnings,
              infoCount: batchInfo,
              status: nextBatchStatus,
              updatedAt: now,
            })
            .where(eq(importBatches.id, batchId))
            .returning();

          if (updatedIssues.length > 0) {
            await tx.insert(auditLog).values({
              id: uuidv7(),
              actorId: auth.user.id,
              deviceId: auth.session.deviceId,
              projectId: projCtx.project.id,
              entityType: 'import_batch',
              entityId: batchId,
              action: 'legacy_import_issues_bulk_resolved',
              beforeJson: {
                error_count: batch.errorCount,
                warning_count: batch.warningCount,
              },
              afterJson: {
                action: input.action,
                sheet: input.sheet ?? null,
                severity: input.severity ?? null,
                issue_code: input.issueCode ?? null,
                resolved_count: updatedIssues.length,
                affected_rows: affectedRowIds.length,
                error_count: batchErrors,
                warning_count: batchWarnings,
              },
              createdAt: now,
            });
          }

          return {
            resolvedCount: updatedIssues.length,
            affectedRows: affectedRowIds.length,
            updatedBatch,
          };
        });

        invalidateBatchCaches(batchId);
        return reply.status(200).send({
          resolved_count: result.resolvedCount,
          affected_rows: result.affectedRows,
          batch: result.updatedBatch ? serializeBatch(result.updatedBatch) : null,
        });
      },
    );

    // 8. Transactional, idempotent commit -> core tables + append-only stock_moves
    scope.post(
      '/api/v1/imports/batches/:batchId/commit',
      { preHandler: commitGuard },
      async (request, reply) => {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const { batchId } = request.params as { batchId: string };
        if (!UuidSchema.safeParse(batchId).success) {
          return sendApiError(reply, 400, 'INVALID_BATCH_ID', 'شناسه دسته نامعتبر است.');
        }

        const [batch] = await db.orm
          .select()
          .from(importBatches)
          .where(
            and(eq(importBatches.id, batchId), eq(importBatches.projectId, projCtx.project.id)),
          )
          .limit(1);
        if (!batch) {
          return sendApiError(reply, 404, 'BATCH_NOT_FOUND', 'دسته واردسازی یافت نشد.');
        }

        if (batch.status === 'committed' && batch.commitResultJson) {
          return reply.status(200).send({
            ...batch.commitResultJson,
            already_committed: true,
          });
        }
        if (batch.status === 'cancelled' || batch.status === 'failed') {
          return sendApiError(
            reply,
            409,
            'BATCH_NOT_COMMITTABLE',
            `دسته در وضعیت «${batch.status}» قابل ثبت نهایی نیست.`,
          );
        }

        const stagingRows = await db.orm
          .select()
          .from(importStagingRows)
          .where(eq(importStagingRows.batchId, batchId))
          .orderBy(asc(importStagingRows.sheetType), asc(importStagingRows.sourceRowNo));

        const unresolvedErrors = await db.orm
          .select({
            id: importIssues.id,
            stagingRowId: importIssues.stagingRowId,
            sheetType: importIssues.sheetType,
            sourceRowNo: importIssues.sourceRowNo,
            ruleCode: importIssues.ruleCode,
          })
          .from(importIssues)
          .where(
            and(
              eq(importIssues.batchId, batchId),
              eq(importIssues.severity, 'error'),
              eq(importIssues.resolution, 'open'),
            ),
          );

        const skippedRowIds = new Set(
          stagingRows.filter((r) => r.status === 'skipped').map((r) => r.id),
        );
        const blockingErrors = unresolvedErrors.filter((e) => !skippedRowIds.has(e.stagingRowId));

        if (blockingErrors.length > 0) {
          return sendApiError(
            reply,
            409,
            'UNRESOLVED_IMPORT_ERRORS',
            `${blockingErrors.length} خطای باز حل‌نشده در این دسته وجود دارد. پیش از ثبت نهایی، آن‌ها را اصلاح یا ردیف مربوطه را رد کنید.`,
            {
              unresolved_count: blockingErrors.length,
              sample_issues: blockingErrors.slice(0, 20),
            },
          );
        }

        const now = new Date();
        const counts = emptyCommitCounts();
        const reconciliationWarnings: ImportReconciliationWarning[] = [];
        let stockMovesCreated = 0;
        let legacyMivsCreated = 0;
        let skippedCount = 0;

        await db.orm.transaction(async (tx) => {
          const projectId = projCtx.project.id;
          const rowsBySheet: Record<ImportSheetType, typeof stagingRows> = {
            in_transit: [],
            general: [],
            detail: [],
            freight_liquidity: [],
          };

          for (const row of stagingRows) {
            const sheetType = row.sheetType as ImportSheetType;
            if (row.status === 'skipped') {
              counts[sheetType].skipped += 1;
              skippedCount += 1;
            } else {
              rowsBySheet[sheetType].push(row);
            }
          }

          // 1. In-Transit batch upsert
          if (rowsBySheet.in_transit.length > 0) {
            const hashes = Array.from(new Set(rowsBySheet.in_transit.map((r) => r.rowHash)));
            const existingByHash = new Map<string, typeof inTransitRecords.$inferSelect>();
            for (const hashChunk of chunkArray(hashes, LOOKUP_HASH_CHUNK)) {
              const found = await tx
                .select()
                .from(inTransitRecords)
                .where(
                  and(
                    eq(inTransitRecords.projectId, projectId),
                    inArray(inTransitRecords.legacyRowHash, hashChunk),
                  ),
                );
              for (const rec of found) {
                existingByHash.set(rec.legacyRowHash, rec);
              }
            }

            const toInsert: Array<typeof inTransitRecords.$inferInsert> = [];
            const pendingByHash = new Map<string, typeof inTransitRecords.$inferInsert>();
            const toUpdate: Array<{ id: string; set: Record<string, unknown> }> = [];

            for (const row of rowsBySheet.in_transit) {
              const n = row.normalizedJson;
              const custom = row.customFields;
              const payload = {
                sourceRowNo: row.sourceRowNo,
                releaseNo: strOrNull(n.release_no),
                releaseNoNorm: normOrNull(n.release_no),
                releaseDate: dateOrNull(n.release_date),
                supplierName: strOrNull(n.supplier_name),
                dispatchOrigin: strOrNull(n.dispatch_origin),
                packingListNo: strOrNull(n.packing_list_no),
                packingListNoNorm: normOrNull(n.packing_list_no),
                packageNo: strOrNull(n.package_no),
                packageNoNorm: normOrNull(n.package_no),
                description: strOrNull(n.description),
                systemName: strOrNull(n.system_name),
                subsystemName: strOrNull(n.subsystem_name),
                unitCode: strOrNull(n.unit_code),
                carrierName: strOrNull(n.carrier_name),
                waybillNo: strOrNull(n.waybill_no),
                waybillNoNorm: normOrNull(n.waybill_no),
                vehiclePlate: strOrNull(n.vehicle_plate),
                freightAmountIrr: decOrNull(n.freight_amount_irr),
                status: strOrNull(n.status) ?? 'IN_TRANSIT',
                customFields: custom,
              };

              const pending = pendingByHash.get(row.rowHash);
              if (pending) {
                Object.assign(pending, payload);
                counts.in_transit.updated += 1;
                continue;
              }

              const existing = existingByHash.get(row.rowHash);
              if (!existing) {
                const insertRec: typeof inTransitRecords.$inferInsert = {
                  id: uuidv7(),
                  projectId,
                  ...payload,
                  legacyRowHash: row.rowHash,
                  lastImportBatchId: batchId,
                  createdBy: auth.user.id,
                  createdAt: now,
                  updatedAt: now,
                };
                toInsert.push(insertRec);
                pendingByHash.set(row.rowHash, insertRec);
                counts.in_transit.inserted += 1;
              } else {
                const currentComparable = {
                  releaseNo: existing.releaseNo,
                  releaseDate: existing.releaseDate,
                  supplierName: existing.supplierName,
                  dispatchOrigin: existing.dispatchOrigin,
                  packingListNo: existing.packingListNo,
                  packageNo: existing.packageNo,
                  description: existing.description,
                  systemName: existing.systemName,
                  subsystemName: existing.subsystemName,
                  unitCode: existing.unitCode,
                  carrierName: existing.carrierName,
                  waybillNo: existing.waybillNo,
                  vehiclePlate: existing.vehiclePlate,
                  freightAmountIrr: existing.freightAmountIrr,
                  status: existing.status,
                  customFields: existing.customFields,
                };
                const nextComparable = {
                  releaseNo: payload.releaseNo,
                  releaseDate: payload.releaseDate,
                  supplierName: payload.supplierName,
                  dispatchOrigin: payload.dispatchOrigin,
                  packingListNo: payload.packingListNo,
                  packageNo: payload.packageNo,
                  description: payload.description,
                  systemName: payload.systemName,
                  subsystemName: payload.subsystemName,
                  unitCode: payload.unitCode,
                  carrierName: payload.carrierName,
                  waybillNo: payload.waybillNo,
                  vehiclePlate: payload.vehiclePlate,
                  freightAmountIrr: payload.freightAmountIrr,
                  status: payload.status,
                  customFields: payload.customFields,
                };
                if (isJsonRecordEqual(currentComparable, nextComparable)) {
                  counts.in_transit.unchanged += 1;
                } else {
                  toUpdate.push({
                    id: existing.id,
                    set: { ...payload, lastImportBatchId: batchId, updatedAt: now },
                  });
                  Object.assign(existing, payload);
                  counts.in_transit.updated += 1;
                }
              }
            }

            for (const chunk of chunkArray(toInsert, OTHER_INSERT_CHUNK)) {
              await tx.insert(inTransitRecords).values(chunk);
            }
            for (const upd of toUpdate) {
              await tx.update(inTransitRecords).set(upd.set).where(eq(inTransitRecords.id, upd.id));
            }
          }

          // 2. General Arrivals batch upsert
          if (rowsBySheet.general.length > 0) {
            const hashes = Array.from(new Set(rowsBySheet.general.map((r) => r.rowHash)));
            const existingByHash = new Map<string, typeof generalArrivals.$inferSelect>();
            for (const hashChunk of chunkArray(hashes, LOOKUP_HASH_CHUNK)) {
              const found = await tx
                .select()
                .from(generalArrivals)
                .where(
                  and(
                    eq(generalArrivals.projectId, projectId),
                    inArray(generalArrivals.legacyRowHash, hashChunk),
                  ),
                );
              for (const rec of found) {
                existingByHash.set(rec.legacyRowHash, rec);
              }
            }

            const toInsert: Array<typeof generalArrivals.$inferInsert> = [];
            const pendingByHash = new Map<string, typeof generalArrivals.$inferInsert>();
            const toUpdate: Array<{ id: string; set: Record<string, unknown> }> = [];

            for (const row of rowsBySheet.general) {
              const n = row.normalizedJson;
              const custom = row.customFields;
              const payload = {
                sourceRowNo: row.sourceRowNo,
                arrivalDate: dateOrNull(n.arrival_date),
                releaseNo: strOrNull(n.release_no),
                releaseNoNorm: normOrNull(n.release_no),
                arrivalNoticeNo: strOrNull(n.arrival_notice_no),
                arrivalNoticeNoNorm: normOrNull(n.arrival_notice_no),
                isHandCarry: boolOrFalse(n.is_hand_carry),
                supplierName: strOrNull(n.supplier_name),
                packingListNo: strOrNull(n.packing_list_no),
                packingListNoNorm: normOrNull(n.packing_list_no),
                packageCount: intOrNull(n.package_count),
                packagingType: strOrNull(n.packaging_type),
                shipmentGrossWeightKg: decOrNull(n.shipment_gross_weight_kg),
                shipmentNetWeightKg: decOrNull(n.shipment_net_weight_kg),
                scaleWeightKg: decOrNull(n.scale_weight_kg),
                lengthMm: decOrNull(n.length_mm),
                widthMm: decOrNull(n.width_mm),
                heightMm: decOrNull(n.height_mm),
                strategyDocNo: strOrNull(n.strategy_doc_no),
                invoiceNo: strOrNull(n.invoice_no),
                remarks: strOrNull(n.remarks),
                customFields: custom,
              };

              const pending = pendingByHash.get(row.rowHash);
              if (pending) {
                Object.assign(pending, payload);
                counts.general.updated += 1;
                continue;
              }

              const existing = existingByHash.get(row.rowHash);
              if (!existing) {
                const insertRec: typeof generalArrivals.$inferInsert = {
                  id: uuidv7(),
                  projectId,
                  ...payload,
                  legacyRowHash: row.rowHash,
                  lastImportBatchId: batchId,
                  createdBy: auth.user.id,
                  createdAt: now,
                  updatedAt: now,
                };
                toInsert.push(insertRec);
                pendingByHash.set(row.rowHash, insertRec);
                counts.general.inserted += 1;
              } else {
                const { sourceRowNo: _s, ...nextComparable } = payload;
                const currentComparable = {
                  arrivalDate: existing.arrivalDate,
                  releaseNo: existing.releaseNo,
                  releaseNoNorm: existing.releaseNoNorm,
                  arrivalNoticeNo: existing.arrivalNoticeNo,
                  arrivalNoticeNoNorm: existing.arrivalNoticeNoNorm,
                  isHandCarry: existing.isHandCarry,
                  supplierName: existing.supplierName,
                  packingListNo: existing.packingListNo,
                  packingListNoNorm: existing.packingListNoNorm,
                  packageCount: existing.packageCount,
                  packagingType: existing.packagingType,
                  shipmentGrossWeightKg: existing.shipmentGrossWeightKg,
                  shipmentNetWeightKg: existing.shipmentNetWeightKg,
                  scaleWeightKg: existing.scaleWeightKg,
                  lengthMm: existing.lengthMm,
                  widthMm: existing.widthMm,
                  heightMm: existing.heightMm,
                  strategyDocNo: existing.strategyDocNo,
                  invoiceNo: existing.invoiceNo,
                  remarks: existing.remarks,
                  customFields: existing.customFields,
                };
                if (isJsonRecordEqual(currentComparable, nextComparable)) {
                  counts.general.unchanged += 1;
                } else {
                  toUpdate.push({
                    id: existing.id,
                    set: { ...payload, lastImportBatchId: batchId, updatedAt: now },
                  });
                  Object.assign(existing, payload);
                  counts.general.updated += 1;
                }
              }
            }

            for (const chunk of chunkArray(toInsert, OTHER_INSERT_CHUNK)) {
              await tx.insert(generalArrivals).values(chunk);
            }
            for (const upd of toUpdate) {
              await tx.update(generalArrivals).set(upd.set).where(eq(generalArrivals.id, upd.id));
            }
          }

          // 3. Freight Liquidity batch upsert
          if (rowsBySheet.freight_liquidity.length > 0) {
            const hashes = Array.from(new Set(rowsBySheet.freight_liquidity.map((r) => r.rowHash)));
            const existingByHash = new Map<string, typeof freightLiquidityRecords.$inferSelect>();
            for (const hashChunk of chunkArray(hashes, LOOKUP_HASH_CHUNK)) {
              const found = await tx
                .select()
                .from(freightLiquidityRecords)
                .where(
                  and(
                    eq(freightLiquidityRecords.projectId, projectId),
                    inArray(freightLiquidityRecords.legacyRowHash, hashChunk),
                  ),
                );
              for (const rec of found) {
                existingByHash.set(rec.legacyRowHash, rec);
              }
            }

            const toInsert: Array<typeof freightLiquidityRecords.$inferInsert> = [];
            const pendingByHash = new Map<string, typeof freightLiquidityRecords.$inferInsert>();
            const toUpdate: Array<{ id: string; set: Record<string, unknown> }> = [];

            for (const row of rowsBySheet.freight_liquidity) {
              const n = row.normalizedJson;
              const custom = row.customFields;
              const payload = {
                sourceRowNo: row.sourceRowNo,
                requestNo: strOrNull(n.request_no),
                requestNoNorm: normOrNull(n.request_no),
                requestDate: dateOrNull(n.request_date),
                shipmentNo: strOrNull(n.shipment_no),
                shipmentNoNorm: normOrNull(n.shipment_no),
                payeeName: strOrNull(n.payee_name),
                freightAmountIrr: decOrNull(n.freight_amount_irr),
                unloadingAmountIrr: decOrNull(n.unloading_amount_irr),
                totalAmountIrr: decOrNull(n.total_amount_irr),
                settlementDate: dateOrNull(n.settlement_date),
                remarks: strOrNull(n.remarks),
                customFields: custom,
              };

              const pending = pendingByHash.get(row.rowHash);
              if (pending) {
                Object.assign(pending, payload);
                counts.freight_liquidity.updated += 1;
                continue;
              }

              const existing = existingByHash.get(row.rowHash);
              if (!existing) {
                const insertRec: typeof freightLiquidityRecords.$inferInsert = {
                  id: uuidv7(),
                  projectId,
                  ...payload,
                  legacyRowHash: row.rowHash,
                  lastImportBatchId: batchId,
                  createdBy: auth.user.id,
                  createdAt: now,
                  updatedAt: now,
                };
                toInsert.push(insertRec);
                pendingByHash.set(row.rowHash, insertRec);
                counts.freight_liquidity.inserted += 1;
              } else {
                const { sourceRowNo: _s, ...nextComparable } = payload;
                const currentComparable = {
                  requestNo: existing.requestNo,
                  requestNoNorm: existing.requestNoNorm,
                  requestDate: existing.requestDate,
                  shipmentNo: existing.shipmentNo,
                  shipmentNoNorm: existing.shipmentNoNorm,
                  payeeName: existing.payeeName,
                  freightAmountIrr: existing.freightAmountIrr,
                  unloadingAmountIrr: existing.unloadingAmountIrr,
                  totalAmountIrr: existing.totalAmountIrr,
                  settlementDate: existing.settlementDate,
                  remarks: existing.remarks,
                  customFields: existing.customFields,
                };
                if (isJsonRecordEqual(currentComparable, nextComparable)) {
                  counts.freight_liquidity.unchanged += 1;
                } else {
                  toUpdate.push({
                    id: existing.id,
                    set: { ...payload, lastImportBatchId: batchId, updatedAt: now },
                  });
                  Object.assign(existing, payload);
                  counts.freight_liquidity.updated += 1;
                }
              }
            }

            for (const chunk of chunkArray(toInsert, OTHER_INSERT_CHUNK)) {
              await tx.insert(freightLiquidityRecords).values(chunk);
            }
            for (const upd of toUpdate) {
              await tx
                .update(freightLiquidityRecords)
                .set(upd.set)
                .where(eq(freightLiquidityRecords.id, upd.id));
            }
          }

          // 4. Detail Packing -> stock_lots batch upsert + stock_lot_legacy_mivs + append-only stock_moves
          if (rowsBySheet.detail.length > 0) {
            const hashes = Array.from(new Set(rowsBySheet.detail.map((r) => r.rowHash)));
            const existingLotByHash = new Map<string, typeof stockLots.$inferSelect>();
            for (const hashChunk of chunkArray(hashes, LOOKUP_HASH_CHUNK)) {
              const found = await tx
                .select()
                .from(stockLots)
                .where(
                  and(
                    eq(stockLots.projectId, projectId),
                    inArray(stockLots.legacyRowHash, hashChunk),
                  ),
                );
              for (const rec of found) {
                existingLotByHash.set(rec.legacyRowHash, rec);
              }
            }

            const lotsToInsert: Array<typeof stockLots.$inferInsert> = [];
            const pendingLotByHash = new Map<string, typeof stockLots.$inferInsert>();
            const lotsToUpdate: Array<{ id: string; set: Record<string, unknown> }> = [];
            const existingLotIdSet = new Set<string>();
            const detailPlans: Array<{
              lotId: string;
              sourceRowNo: number;
              payload: {
                arrivalNoticeNo: string | null;
                packingListNo: string | null;
                packageNo: string | null;
                opiNo: string | null;
                opiStatus: string | null;
                qtyPackingList: string | null;
                qtyReceived: string | null;
                qtyDamaged: string | null;
                qtyGcv: string | null;
                qtyMiv: string | null;
                qtySmr: string | null;
                qtyBalance: string | null;
              };
              legacyMivs: ParsedLegacyMivEntry[];
            }> = [];

            for (const row of rowsBySheet.detail) {
              const n = row.normalizedJson;
              const custom = row.customFields;
              const rawStorageClass = strOrNull(n.storage_class);
              const validStorageClass =
                rawStorageClass && ['A', 'B', 'C', 'D'].includes(rawStorageClass.toUpperCase())
                  ? rawStorageClass.toUpperCase()
                  : null;

              const payload = {
                sourceRowNo: row.sourceRowNo,
                unitCode: strOrNull(n.unit_code),
                systemName: strOrNull(n.system_name),
                subsystemName: strOrNull(n.subsystem_name),
                locationCode: strOrNull(n.location_code),
                storageClass: validStorageClass,
                supplierName: strOrNull(n.supplier_name),
                dispatchOrigin: strOrNull(n.dispatch_origin),
                contractNo: strOrNull(n.contract_no),
                releaseNo: strOrNull(n.release_no),
                arrivalNoticeNo: strOrNull(n.arrival_notice_no),
                arrivalDate: dateOrNull(n.arrival_date),
                packingListNo: strOrNull(n.packing_list_no),
                packingListNoNorm: normOrNull(n.packing_list_no),
                packageNo: strOrNull(n.package_no),
                packageNoNorm: normOrNull(n.package_no),
                itemNo: strOrNull(n.item_no),
                itemNoNorm: normOrNull(n.item_no),
                tagKks: strOrNull(n.tag_kks),
                tagKksNorm: normOrNull(n.tag_kks),
                materialCode: strOrNull(n.material_code),
                drawingNo: strOrNull(n.drawing_no),
                descriptionEn: strOrNull(n.description_en),
                descriptionFa: strOrNull(n.description_fa),
                technicalInfo: strOrNull(n.technical_info),
                uom: strOrNull(n.uom),
                qtyPackingList: decOrNull(n.qty_packing_list),
                qtyReceived: decOrNull(n.qty_received),
                qtyDamaged: decOrNull(n.qty_damaged),
                qtyGcv: decOrNull(n.qty_gcv),
                qtyMiv: decOrNull(n.qty_miv),
                qtySmr: decOrNull(n.qty_smr),
                qtyBalance: decOrNull(n.qty_balance),
                netWeightKg: decOrNull(n.net_weight_kg),
                grossWeightKg: decOrNull(n.gross_weight_kg),
                heatBatchNo: strOrNull(n.heat_batch_no),
                expiryDate: dateOrNull(n.expiry_date),
                isSparePart: boolOrFalse(n.is_spare_part),
                opiStatus: strOrNull(n.opi_status),
                opiNo: strOrNull(n.opi_no),
                opiDate: dateOrNull(n.opi_date),
                merStatus: strOrNull(n.mer_status),
                merNo: strOrNull(n.mer_no),
                contractorName: strOrNull(n.contractor_name),
                gcvNo: strOrNull(n.gcv_no),
                gcvDate: dateOrNull(n.gcv_date),
                mivNoRaw: strOrNull(n.miv_no_raw),
                mivDateRaw: strOrNull(n.miv_date_raw),
                smrNoRaw: strOrNull(n.smr_no_raw),
                bmrNo: strOrNull(n.bmr_no),
                balanceStatus: strOrNull(n.balance_status),
                smrContractorStatus: strOrNull(n.smr_contractor_status),
                smrOrgStatus: strOrNull(n.smr_org_status),
                smrConditionGrade: strOrNull(n.smr_condition_grade),
                remarks: strOrNull(n.remarks),
                customFields: custom,
              };

              const legacyMivs = Array.isArray(n._legacy_mivs)
                ? (n._legacy_mivs as ParsedLegacyMivEntry[])
                : [];

              let lotId: string;
              const pending = pendingLotByHash.get(row.rowHash);
              if (pending) {
                lotId = pending.id;
                Object.assign(pending, payload);
                counts.detail.updated += 1;
              } else {
                const existing = existingLotByHash.get(row.rowHash);
                if (!existing) {
                  lotId = uuidv7();
                  const insertRec: typeof stockLots.$inferInsert = {
                    id: lotId,
                    projectId,
                    ...payload,
                    legacyRowHash: row.rowHash,
                    lastImportBatchId: batchId,
                    createdBy: auth.user.id,
                    createdAt: now,
                    updatedAt: now,
                  };
                  lotsToInsert.push(insertRec);
                  pendingLotByHash.set(row.rowHash, insertRec);
                  counts.detail.inserted += 1;
                } else {
                  lotId = existing.id;
                  existingLotIdSet.add(lotId);
                  const { sourceRowNo: _s, ...nextComparable } = payload;
                  const currentComparable: Record<string, unknown> = {
                    unitCode: existing.unitCode,
                    systemName: existing.systemName,
                    subsystemName: existing.subsystemName,
                    locationCode: existing.locationCode,
                    storageClass: existing.storageClass,
                    supplierName: existing.supplierName,
                    dispatchOrigin: existing.dispatchOrigin,
                    contractNo: existing.contractNo,
                    releaseNo: existing.releaseNo,
                    arrivalNoticeNo: existing.arrivalNoticeNo,
                    arrivalDate: existing.arrivalDate,
                    packingListNo: existing.packingListNo,
                    packingListNoNorm: existing.packingListNoNorm,
                    packageNo: existing.packageNo,
                    packageNoNorm: existing.packageNoNorm,
                    itemNo: existing.itemNo,
                    itemNoNorm: existing.itemNoNorm,
                    tagKks: existing.tagKks,
                    tagKksNorm: existing.tagKksNorm,
                    materialCode: existing.materialCode,
                    drawingNo: existing.drawingNo,
                    descriptionEn: existing.descriptionEn,
                    descriptionFa: existing.descriptionFa,
                    technicalInfo: existing.technicalInfo,
                    uom: existing.uom,
                    qtyPackingList: existing.qtyPackingList,
                    qtyReceived: existing.qtyReceived,
                    qtyDamaged: existing.qtyDamaged,
                    qtyGcv: existing.qtyGcv,
                    qtyMiv: existing.qtyMiv,
                    qtySmr: existing.qtySmr,
                    qtyBalance: existing.qtyBalance,
                    netWeightKg: existing.netWeightKg,
                    grossWeightKg: existing.grossWeightKg,
                    heatBatchNo: existing.heatBatchNo,
                    expiryDate: existing.expiryDate,
                    isSparePart: existing.isSparePart,
                    opiStatus: existing.opiStatus,
                    opiNo: existing.opiNo,
                    opiDate: existing.opiDate,
                    merStatus: existing.merStatus,
                    merNo: existing.merNo,
                    contractorName: existing.contractorName,
                    gcvNo: existing.gcvNo,
                    gcvDate: existing.gcvDate,
                    mivNoRaw: existing.mivNoRaw,
                    mivDateRaw: existing.mivDateRaw,
                    smrNoRaw: existing.smrNoRaw,
                    bmrNo: existing.bmrNo,
                    balanceStatus: existing.balanceStatus,
                    smrContractorStatus: existing.smrContractorStatus,
                    smrOrgStatus: existing.smrOrgStatus,
                    smrConditionGrade: existing.smrConditionGrade,
                    remarks: existing.remarks,
                    customFields: existing.customFields,
                  };
                  if (isJsonRecordEqual(currentComparable, nextComparable)) {
                    counts.detail.unchanged += 1;
                  } else {
                    lotsToUpdate.push({
                      id: existing.id,
                      set: { ...payload, lastImportBatchId: batchId, updatedAt: now },
                    });
                    Object.assign(existing, payload);
                    counts.detail.updated += 1;
                  }
                }
              }

              detailPlans.push({ lotId, sourceRowNo: row.sourceRowNo, payload, legacyMivs });
            }

            // Parent stock_lots MUST exist before inserting stock_lot_legacy_mivs or stock_moves (FK)
            for (const chunk of chunkArray(lotsToInsert, DETAIL_INSERT_CHUNK)) {
              await tx.insert(stockLots).values(chunk);
            }
            for (const upd of lotsToUpdate) {
              await tx.update(stockLots).set(upd.set).where(eq(stockLots.id, upd.id));
            }

            const existingMivByKey = new Map<string, string>();
            const moveSumsByLot = new Map<string, Map<string, string>>();
            const existingLotIds = Array.from(existingLotIdSet);
            if (existingLotIds.length > 0) {
              for (const lotChunk of chunkArray(existingLotIds, LOOKUP_HASH_CHUNK)) {
                const [priorMivs, priorMoves] = await Promise.all([
                  tx
                    .select({
                      id: stockLotLegacyMivs.id,
                      lotId: stockLotLegacyMivs.lotId,
                      entryType: stockLotLegacyMivs.entryType,
                      seqNo: stockLotLegacyMivs.seqNo,
                    })
                    .from(stockLotLegacyMivs)
                    .where(
                      and(
                        eq(stockLotLegacyMivs.projectId, projectId),
                        inArray(stockLotLegacyMivs.lotId, lotChunk),
                      ),
                    ),
                  tx
                    .select({
                      lotId: stockMoves.lotId,
                      ownerBucket: stockMoves.ownerBucket,
                      qualityBucket: stockMoves.qualityBucket,
                      qtyDelta: sql<string>`SUM(${stockMoves.qtyDelta})::text`,
                    })
                    .from(stockMoves)
                    .where(
                      and(eq(stockMoves.projectId, projectId), inArray(stockMoves.lotId, lotChunk)),
                    )
                    .groupBy(stockMoves.lotId, stockMoves.ownerBucket, stockMoves.qualityBucket),
                ]);

                for (const em of priorMivs) {
                  existingMivByKey.set(`${em.lotId}|${em.entryType}|${em.seqNo}`, em.id);
                }
                for (const pm of priorMoves) {
                  let lotSums = moveSumsByLot.get(pm.lotId);
                  if (!lotSums) {
                    lotSums = new Map<string, string>();
                    moveSumsByLot.set(pm.lotId, lotSums);
                  }
                  const bKey = `${pm.ownerBucket}|${pm.qualityBucket}`;
                  lotSums.set(bKey, add(lotSums.get(bKey) ?? '0', pm.qtyDelta));
                }
              }
            }

            const mivsToInsert: Array<typeof stockLotLegacyMivs.$inferInsert> = [];
            const pendingMivByKey = new Map<string, typeof stockLotLegacyMivs.$inferInsert>();
            const mivsToUpdate: Array<{ id: string; set: Record<string, unknown> }> = [];
            const movesToInsert: Array<typeof stockMoves.$inferInsert> = [];

            for (const plan of detailPlans) {
              const { lotId, sourceRowNo, payload, legacyMivs } = plan;

              for (const entry of legacyMivs) {
                const mKey = `${lotId}|${entry.entry_type}|${entry.seq_no}`;
                const pendingMiv = pendingMivByKey.get(mKey);
                if (pendingMiv) {
                  pendingMiv.docNo = entry.doc_no;
                  pendingMiv.docNoNorm = entry.doc_no_norm;
                  pendingMiv.docDate = entry.doc_date;
                  pendingMiv.docDateRaw = entry.doc_date_raw;
                  pendingMiv.qty = entry.qty;
                  pendingMiv.isLegacyAggregated = entry.is_legacy_aggregated;
                  pendingMiv.pairingWarning = entry.pairing_warning;
                  continue;
                }

                const existingMivId = existingMivByKey.get(mKey);
                if (!existingMivId) {
                  const mivInsert: typeof stockLotLegacyMivs.$inferInsert = {
                    id: uuidv7(),
                    projectId,
                    lotId,
                    entryType: entry.entry_type,
                    seqNo: entry.seq_no,
                    docNo: entry.doc_no,
                    docNoNorm: entry.doc_no_norm,
                    docDate: entry.doc_date,
                    docDateRaw: entry.doc_date_raw,
                    qty: entry.qty,
                    isLegacyAggregated: entry.is_legacy_aggregated,
                    pairingWarning: entry.pairing_warning,
                    importBatchId: batchId,
                    createdAt: now,
                  };
                  mivsToInsert.push(mivInsert);
                  pendingMivByKey.set(mKey, mivInsert);
                  legacyMivsCreated += 1;
                } else {
                  mivsToUpdate.push({
                    id: existingMivId,
                    set: {
                      docNo: entry.doc_no,
                      docNoNorm: entry.doc_no_norm,
                      docDate: entry.doc_date,
                      docDateRaw: entry.doc_date_raw,
                      qty: entry.qty,
                      isLegacyAggregated: entry.is_legacy_aggregated,
                      pairingWarning: entry.pairing_warning,
                      importBatchId: batchId,
                    },
                  });
                }
              }

              let currentSums = moveSumsByLot.get(lotId);
              if (!currentSums) {
                currentSums = new Map<string, string>();
                moveSumsByLot.set(lotId, currentSums);
              }

              const targetBuckets = computeLegacyLotTargetBuckets({
                opi_status: payload.opiStatus,
                opi_no: payload.opiNo,
                qty_packing_list: payload.qtyPackingList,
                qty_received: payload.qtyReceived,
                qty_damaged: payload.qtyDamaged,
                qty_gcv: payload.qtyGcv,
                qty_miv: payload.qtyMiv,
                qty_smr: payload.qtySmr,
              });

              const deltas = computeLegacyLotLedgerDeltas(currentSums, targetBuckets);
              if (deltas.length > 0) {
                const refDocNo = payload.arrivalNoticeNo ?? payload.packingListNo ?? payload.opiNo;
                for (const d of deltas) {
                  const bKey = `${d.owner_bucket}|${d.quality_bucket}`;
                  currentSums.set(bKey, add(currentSums.get(bKey) ?? '0', d.qty_delta));
                  movesToInsert.push({
                    id: uuidv7(),
                    projectId,
                    lotId,
                    moveType: d.move_type,
                    ownerBucket: d.owner_bucket,
                    qualityBucket: d.quality_bucket,
                    qtyDelta: d.qty_delta,
                    refDocType: 'legacy_detail_import',
                    refDocNo,
                    isLegacyBaseline: true,
                    importBatchId: batchId,
                    createdBy: auth.user.id,
                    createdAt: now,
                  });
                }
                stockMovesCreated += deltas.length;
              }

              if (payload.qtyBalance !== null) {
                const baseRecv = payload.qtyReceived ?? payload.qtyPackingList ?? '0';
                const computed = roundTo(
                  add(sub(baseRecv, payload.qtyMiv ?? '0'), payload.qtySmr ?? '0'),
                  QTY_SCALE,
                );
                const expected = roundTo(payload.qtyBalance, QTY_SCALE);
                if (compareDec(computed, expected) !== 0) {
                  reconciliationWarnings.push({
                    source_row_no: sourceRowNo,
                    packing_list_no: payload.packingListNo,
                    package_no: payload.packageNo,
                    expected_balance: expected,
                    computed_balance: computed,
                    difference: roundTo(sub(computed, expected), QTY_SCALE),
                  });
                }
              }
            }

            for (const chunk of chunkArray(mivsToInsert, MOVE_INSERT_CHUNK)) {
              await tx.insert(stockLotLegacyMivs).values(chunk);
            }
            for (const upd of mivsToUpdate) {
              await tx
                .update(stockLotLegacyMivs)
                .set(upd.set)
                .where(eq(stockLotLegacyMivs.id, upd.id));
            }
            for (const chunk of chunkArray(movesToInsert, MOVE_INSERT_CHUNK)) {
              await tx.insert(stockMoves).values(chunk);
            }
          }

          await tx
            .update(importStagingRows)
            .set({ status: 'committed', updatedAt: now })
            .where(
              and(
                eq(importStagingRows.batchId, batchId),
                sql`${importStagingRows.status} <> 'skipped'`,
              ),
            );

          const commitResult: ImportCommitResult = {
            batch_id: batchId,
            status: 'committed',
            already_committed: false,
            counts_by_sheet: counts,
            stock_moves_created: stockMovesCreated,
            legacy_mivs_created: legacyMivsCreated,
            skipped_rows: skippedCount,
            reconciliation_warnings: reconciliationWarnings,
            committed_at: now.toISOString(),
          };

          await tx
            .update(importBatches)
            .set({
              status: 'committed',
              commitResultJson: commitResult,
              committedBy: auth.user.id,
              committedAt: now,
              updatedAt: now,
            })
            .where(eq(importBatches.id, batchId));

          await tx.insert(auditLog).values({
            id: uuidv7(),
            actorId: auth.user.id,
            deviceId: auth.session.deviceId,
            projectId: projCtx.project.id,
            entityType: 'import_batch',
            entityId: batchId,
            action: 'legacy_import_committed',
            beforeJson: { status: batch.status },
            afterJson: commitResult as unknown as Record<string, unknown>,
            createdAt: now,
          });
        });

        const finalResult: ImportCommitResult = {
          batch_id: batchId,
          status: 'committed',
          already_committed: false,
          counts_by_sheet: counts,
          stock_moves_created: stockMovesCreated,
          legacy_mivs_created: legacyMivsCreated,
          skipped_rows: skippedCount,
          reconciliation_warnings: reconciliationWarnings,
          committed_at: now.toISOString(),
        };

        invalidateProjectRecordCounts(projCtx.project.id);
        return reply.status(200).send(finalResult);
      },
    );

    // 9. Paginated read endpoint for committed records (with strict RBAC financial redaction)
    scope.get('/api/v1/imports/records', { preHandler: viewGuard }, async (request, reply) => {
      const projCtx = getProjectContext(request);
      const query = request.query as {
        sheet?: string;
        page?: string;
        page_size?: string;
        search?: string;
      };
      const sheetParsed = ImportSheetTypeSchema.safeParse(query.sheet ?? 'detail');
      if (!sheetParsed.success) {
        return sendApiError(reply, 400, 'INVALID_SHEET', 'نام شیت درخواستی نامعتبر است.');
      }
      const sheet = sheetParsed.data;
      const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);
      const pageSize = Math.min(
        200,
        Math.max(1, Number.parseInt(query.page_size ?? '50', 10) || 50),
      );
      const offset = (page - 1) * pageSize;
      const likePattern = buildLikePattern(query.search);
      const allowFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);
      const projectId = projCtx.project.id;

      if (sheet === 'in_transit') {
        const whereExpr = likePattern
          ? and(
              eq(inTransitRecords.projectId, projectId),
              buildColumnSearchClause(
                [
                  inTransitRecords.releaseNo,
                  inTransitRecords.packingListNo,
                  inTransitRecords.packageNo,
                  inTransitRecords.supplierName,
                  inTransitRecords.waybillNo,
                  inTransitRecords.description,
                ],
                likePattern,
              ),
            )
          : eq(inTransitRecords.projectId, projectId);

        const [totalCount, pageRows] = await Promise.all([
          resolveRecordCount(projectId, 'in_transit', query.search, () =>
            db.orm
              .select({ count: sql<number>`count(*)::int` })
              .from(inTransitRecords)
              .where(whereExpr)
              .then((r) => r[0]?.count ?? 0),
          ),
          db.orm
            .select()
            .from(inTransitRecords)
            .where(whereExpr)
            .orderBy(asc(inTransitRecords.id))
            .limit(pageSize)
            .offset(offset),
        ]);

        const slice = pageRows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          source_row_no: r.sourceRowNo,
          release_no: r.releaseNo,
          release_date: r.releaseDate,
          supplier_name: r.supplierName,
          dispatch_origin: r.dispatchOrigin,
          packing_list_no: r.packingListNo,
          package_no: r.packageNo,
          description: r.description,
          system_name: r.systemName,
          subsystem_name: r.subsystemName,
          unit_code: r.unitCode,
          carrier_name: r.carrierName,
          waybill_no: r.waybillNo,
          vehicle_plate: r.vehiclePlate,
          freight_amount_irr: allowFinancials ? r.freightAmountIrr : null,
          status: r.status,
          custom_fields: redactCustomFields(r.customFields, allowFinancials),
          created_at: r.createdAt.toISOString(),
        }));

        return reply.status(200).send({
          sheet,
          page,
          page_size: pageSize,
          total: totalCount,
          financials_redacted: !allowFinancials,
          records: slice,
        });
      }

      if (sheet === 'general') {
        const whereExpr = likePattern
          ? and(
              eq(generalArrivals.projectId, projectId),
              buildColumnSearchClause(
                [
                  generalArrivals.arrivalNoticeNo,
                  generalArrivals.releaseNo,
                  generalArrivals.packingListNo,
                  generalArrivals.supplierName,
                  generalArrivals.invoiceNo,
                ],
                likePattern,
              ),
            )
          : eq(generalArrivals.projectId, projectId);

        const [totalCount, pageRows] = await Promise.all([
          resolveRecordCount(projectId, 'general', query.search, () =>
            db.orm
              .select({ count: sql<number>`count(*)::int` })
              .from(generalArrivals)
              .where(whereExpr)
              .then((r) => r[0]?.count ?? 0),
          ),
          db.orm
            .select()
            .from(generalArrivals)
            .where(whereExpr)
            .orderBy(asc(generalArrivals.id))
            .limit(pageSize)
            .offset(offset),
        ]);

        const slice = pageRows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          source_row_no: r.sourceRowNo,
          arrival_date: r.arrivalDate,
          release_no: r.releaseNo,
          arrival_notice_no: r.arrivalNoticeNo,
          is_hand_carry: r.isHandCarry,
          supplier_name: r.supplierName,
          packing_list_no: r.packingListNo,
          package_count: r.packageCount,
          packaging_type: r.packagingType,
          shipment_gross_weight_kg: r.shipmentGrossWeightKg,
          shipment_net_weight_kg: r.shipmentNetWeightKg,
          scale_weight_kg: r.scaleWeightKg,
          length_mm: r.lengthMm,
          width_mm: r.widthMm,
          height_mm: r.heightMm,
          strategy_doc_no: r.strategyDocNo,
          invoice_no: r.invoiceNo,
          remarks: r.remarks,
          custom_fields: redactCustomFields(r.customFields, allowFinancials),
          created_at: r.createdAt.toISOString(),
        }));

        return reply.status(200).send({
          sheet,
          page,
          page_size: pageSize,
          total: totalCount,
          financials_redacted: !allowFinancials,
          records: slice,
        });
      }

      if (sheet === 'freight_liquidity') {
        const whereExpr = likePattern
          ? and(
              eq(freightLiquidityRecords.projectId, projectId),
              buildColumnSearchClause(
                [
                  freightLiquidityRecords.requestNo,
                  freightLiquidityRecords.shipmentNo,
                  freightLiquidityRecords.payeeName,
                ],
                likePattern,
              ),
            )
          : eq(freightLiquidityRecords.projectId, projectId);

        const [totalCount, pageRows] = await Promise.all([
          resolveRecordCount(projectId, 'freight_liquidity', query.search, () =>
            db.orm
              .select({ count: sql<number>`count(*)::int` })
              .from(freightLiquidityRecords)
              .where(whereExpr)
              .then((r) => r[0]?.count ?? 0),
          ),
          db.orm
            .select()
            .from(freightLiquidityRecords)
            .where(whereExpr)
            .orderBy(asc(freightLiquidityRecords.id))
            .limit(pageSize)
            .offset(offset),
        ]);

        const slice = pageRows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          source_row_no: r.sourceRowNo,
          request_no: r.requestNo,
          request_date: r.requestDate,
          shipment_no: r.shipmentNo,
          payee_name: r.payeeName,
          freight_amount_irr: allowFinancials ? r.freightAmountIrr : null,
          unloading_amount_irr: allowFinancials ? r.unloadingAmountIrr : null,
          total_amount_irr: allowFinancials ? r.totalAmountIrr : null,
          settlement_date: r.settlementDate,
          remarks: allowFinancials ? r.remarks : null,
          custom_fields: redactCustomFields(r.customFields, allowFinancials),
          created_at: r.createdAt.toISOString(),
        }));

        return reply.status(200).send({
          sheet,
          page,
          page_size: pageSize,
          total: totalCount,
          financials_redacted: !allowFinancials,
          records: slice,
        });
      }

      // detail (stock_lots + indexed LIMIT/OFFSET + current-page stock_moves & legacy_mivs ONLY)
      const detailWhereExpr = likePattern
        ? and(
            eq(stockLots.projectId, projectId),
            buildColumnSearchClause(
              [
                stockLots.packingListNo,
                stockLots.packageNo,
                stockLots.itemNo,
                stockLots.tagKks,
                stockLots.materialCode,
                stockLots.descriptionEn,
                stockLots.descriptionFa,
                stockLots.supplierName,
              ],
              likePattern,
            ),
          )
        : eq(stockLots.projectId, projectId);

      const [totalCount, pageRows] = await Promise.all([
        resolveRecordCount(projectId, 'detail', query.search, () =>
          db.orm
            .select({ count: sql<number>`count(*)::int` })
            .from(stockLots)
            .where(detailWhereExpr)
            .then((r) => r[0]?.count ?? 0),
        ),
        db.orm
          .select()
          .from(stockLots)
          .where(detailWhereExpr)
          .orderBy(asc(stockLots.id))
          .limit(pageSize)
          .offset(offset),
      ]);

      const lotIds = pageRows.map((r) => r.id);

      const [mivRows, moveRows] =
        lotIds.length > 0
          ? await Promise.all([
              db.orm
                .select()
                .from(stockLotLegacyMivs)
                .where(
                  and(
                    eq(stockLotLegacyMivs.projectId, projectId),
                    inArray(stockLotLegacyMivs.lotId, lotIds),
                  ),
                )
                .orderBy(asc(stockLotLegacyMivs.entryType), asc(stockLotLegacyMivs.seqNo)),
              db.orm
                .select({
                  lotId: stockMoves.lotId,
                  ownerBucket: stockMoves.ownerBucket,
                  qualityBucket: stockMoves.qualityBucket,
                  qtyDelta: sql<string>`SUM(${stockMoves.qtyDelta})::text`,
                })
                .from(stockMoves)
                .where(and(eq(stockMoves.projectId, projectId), inArray(stockMoves.lotId, lotIds)))
                .groupBy(stockMoves.lotId, stockMoves.ownerBucket, stockMoves.qualityBucket),
            ])
          : [[], []];

      const mivsByLot = new Map<string, Array<Record<string, unknown>>>();
      for (const m of mivRows) {
        const list = mivsByLot.get(m.lotId) ?? [];
        list.push({
          id: m.id,
          entry_type: m.entryType,
          seq_no: m.seqNo,
          doc_no: m.docNo,
          doc_date: m.docDate,
          doc_date_raw: m.docDateRaw,
          qty: m.qty,
          is_legacy_aggregated: m.isLegacyAggregated,
          pairing_warning: m.pairingWarning,
        });
        mivsByLot.set(m.lotId, list);
      }

      const balancesByLot = aggregateLedgerBalances(moveRows);

      return reply.status(200).send({
        sheet,
        page,
        page_size: pageSize,
        total: totalCount,
        financials_redacted: !allowFinancials,
        records: pageRows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          source_row_no: r.sourceRowNo,
          unit_code: r.unitCode,
          system_name: r.systemName,
          subsystem_name: r.subsystemName,
          location_code: r.locationCode,
          storage_class: r.storageClass,
          supplier_name: r.supplierName,
          dispatch_origin: r.dispatchOrigin,
          contract_no: r.contractNo,
          release_no: r.releaseNo,
          arrival_notice_no: r.arrivalNoticeNo,
          arrival_date: r.arrivalDate,
          packing_list_no: r.packingListNo,
          package_no: r.packageNo,
          item_no: r.itemNo,
          tag_kks: r.tagKks,
          material_code: r.materialCode,
          drawing_no: r.drawingNo,
          description_en: r.descriptionEn,
          description_fa: r.descriptionFa,
          technical_info: r.technicalInfo,
          uom: r.uom,
          qty_packing_list: r.qtyPackingList,
          qty_received: r.qtyReceived,
          qty_damaged: r.qtyDamaged,
          qty_gcv: r.qtyGcv,
          qty_miv: r.qtyMiv,
          qty_smr: r.qtySmr,
          qty_balance: r.qtyBalance,
          net_weight_kg: r.netWeightKg,
          gross_weight_kg: r.grossWeightKg,
          heat_batch_no: r.heatBatchNo,
          expiry_date: r.expiryDate,
          is_spare_part: r.isSparePart,
          opi_status: r.opiStatus,
          opi_no: r.opiNo,
          opi_date: r.opiDate,
          mer_status: r.merStatus,
          mer_no: r.merNo,
          contractor_name: r.contractorName,
          gcv_no: r.gcvNo,
          gcv_date: r.gcvDate,
          miv_no_raw: r.mivNoRaw,
          miv_date_raw: r.mivDateRaw,
          smr_no_raw: r.smrNoRaw,
          bmr_no: r.bmrNo,
          balance_status: r.balanceStatus,
          smr_contractor_status: r.smrContractorStatus,
          smr_org_status: r.smrOrgStatus,
          smr_condition_grade: r.smrConditionGrade,
          remarks: r.remarks,
          custom_fields: redactCustomFields(r.customFields, allowFinancials),
          legacy_mivs: mivsByLot.get(r.id) ?? [],
          ledger_balances: balancesByLot.get(r.id) ?? { total: '0.000' },
          created_at: r.createdAt.toISOString(),
        })),
      });
    });

    // 10. Exact 4-sheet RTL `.xlsx` legacy export (strict server-side canViewFinancials gate)
    scope.get(
      '/api/v1/exports/legacy-workbook',
      { preHandler: exportGuard },
      async (request, reply) => {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const query = request.query as { sheets?: string; include_financials?: string };

        const canSeeFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);
        // Never allow client to escalate financial visibility beyond RBAC
        const includeFinancials = canSeeFinancials && query.include_financials !== 'false';

        let selectedSheets: ImportSheetType[] = [...IMPORT_SHEET_TYPES];
        if (query.sheets) {
          const parsedSheets = query.sheets
            .split(',')
            .map((s) => s.trim())
            .filter((s) => ImportSheetTypeSchema.safeParse(s).success) as ImportSheetType[];
          if (parsedSheets.length === 0) {
            return sendApiError(reply, 400, 'INVALID_SHEETS', 'لیست شیت‌های انتخابی نامعتبر است.');
          }
          selectedSheets = parsedSheets;
        }

        const [transitRows, generalRows, lotRows, liqRows] = await Promise.all([
          selectedSheets.includes('in_transit')
            ? db.orm
                .select()
                .from(inTransitRecords)
                .where(eq(inTransitRecords.projectId, projCtx.project.id))
                .orderBy(asc(inTransitRecords.sourceRowNo), asc(inTransitRecords.createdAt))
            : Promise.resolve([]),
          selectedSheets.includes('general')
            ? db.orm
                .select()
                .from(generalArrivals)
                .where(eq(generalArrivals.projectId, projCtx.project.id))
                .orderBy(asc(generalArrivals.sourceRowNo), asc(generalArrivals.createdAt))
            : Promise.resolve([]),
          selectedSheets.includes('detail')
            ? db.orm
                .select()
                .from(stockLots)
                .where(eq(stockLots.projectId, projCtx.project.id))
                .orderBy(asc(stockLots.sourceRowNo), asc(stockLots.createdAt))
            : Promise.resolve([]),
          selectedSheets.includes('freight_liquidity')
            ? db.orm
                .select()
                .from(freightLiquidityRecords)
                .where(eq(freightLiquidityRecords.projectId, projCtx.project.id))
                .orderBy(
                  asc(freightLiquidityRecords.sourceRowNo),
                  asc(freightLiquidityRecords.createdAt),
                )
            : Promise.resolve([]),
        ]);

        const exportMoveRows =
          lotRows.length > 0
            ? await db.orm
                .select({
                  lotId: stockMoves.lotId,
                  ownerBucket: stockMoves.ownerBucket,
                  qualityBucket: stockMoves.qualityBucket,
                  qtyDelta: sql<string>`SUM(${stockMoves.qtyDelta})::text`,
                })
                .from(stockMoves)
                .where(eq(stockMoves.projectId, projCtx.project.id))
                .groupBy(stockMoves.lotId, stockMoves.ownerBucket, stockMoves.qualityBucket)
            : [];
        const liveMoveLotRows =
          lotRows.length > 0
            ? await db.orm
                .selectDistinct({ lotId: stockMoves.lotId })
                .from(stockMoves)
                .where(
                  and(
                    eq(stockMoves.projectId, projCtx.project.id),
                    eq(stockMoves.isLegacyBaseline, false),
                  ),
                )
            : [];
        const liveMoveLotIds = new Set(liveMoveLotRows.map((r) => r.lotId));
        const exportBalancesByLot = aggregateLedgerBalances(exportMoveRows);

        const workbookBuffer = await exportLegacyWorkbook(
          {
            in_transit: transitRows.map((r) => ({
              source_row_no: r.sourceRowNo,
              release_no: r.releaseNo,
              release_date: r.releaseDate,
              supplier_name: r.supplierName,
              dispatch_origin: r.dispatchOrigin,
              packing_list_no: r.packingListNo,
              package_no: r.packageNo,
              description: r.description,
              system_name: r.systemName,
              subsystem_name: r.subsystemName,
              unit_code: r.unitCode,
              carrier_name: r.carrierName,
              waybill_no: r.waybillNo,
              vehicle_plate: r.vehiclePlate,
              freight_amount_irr: includeFinancials ? r.freightAmountIrr : null,
              status: r.status,
              custom_fields: redactCustomFields(r.customFields, includeFinancials),
            })),
            general: generalRows.map((r) => ({
              source_row_no: r.sourceRowNo,
              arrival_date: r.arrivalDate,
              release_no: r.releaseNo,
              arrival_notice_no: r.arrivalNoticeNo,
              is_hand_carry: r.isHandCarry,
              supplier_name: r.supplierName,
              packing_list_no: r.packingListNo,
              package_count: r.packageCount,
              packaging_type: r.packagingType,
              shipment_gross_weight_kg: r.shipmentGrossWeightKg,
              shipment_net_weight_kg: r.shipmentNetWeightKg,
              scale_weight_kg: r.scaleWeightKg,
              length_mm: r.lengthMm,
              width_mm: r.widthMm,
              height_mm: r.heightMm,
              strategy_doc_no: r.strategyDocNo,
              invoice_no: r.invoiceNo,
              remarks: r.remarks,
              custom_fields: redactCustomFields(r.customFields, includeFinancials),
            })),
            detail: lotRows.map((r) => ({
              source_row_no: r.sourceRowNo,
              unit_code: r.unitCode,
              system_name: r.systemName,
              subsystem_name: r.subsystemName,
              supplier_name: r.supplierName,
              dispatch_origin: r.dispatchOrigin,
              release_no: r.releaseNo,
              arrival_notice_no: r.arrivalNoticeNo,
              arrival_date: r.arrivalDate,
              packing_list_no: r.packingListNo,
              package_no: r.packageNo,
              item_no: r.itemNo,
              description_en: r.descriptionEn,
              description_fa: r.descriptionFa,
              technical_info: r.technicalInfo,
              tag_kks: r.tagKks,
              material_code: r.materialCode,
              drawing_no: r.drawingNo,
              is_spare_part: r.isSparePart,
              location_code: r.locationCode,
              storage_class: r.storageClass,
              heat_batch_no: r.heatBatchNo,
              expiry_date: r.expiryDate,
              net_weight_kg: r.netWeightKg,
              gross_weight_kg: r.grossWeightKg,
              uom: r.uom,
              qty_packing_list: r.qtyPackingList,
              qty_received: r.qtyReceived,
              qty_damaged: r.qtyDamaged,
              opi_status: r.opiStatus,
              opi_no: r.opiNo,
              opi_date: r.opiDate,
              mer_status: r.merStatus,
              mer_no: r.merNo,
              contractor_name: r.contractorName,
              gcv_no: r.gcvNo,
              gcv_date: r.gcvDate,
              qty_gcv: r.qtyGcv,
              miv_no_raw: r.mivNoRaw,
              miv_date_raw: r.mivDateRaw,
              qty_miv: r.qtyMiv,
              smr_no_raw: r.smrNoRaw,
              qty_smr: r.qtySmr,
              smr_contractor_status: r.smrContractorStatus,
              smr_org_status: r.smrOrgStatus,
              smr_condition_grade: r.smrConditionGrade,
              bmr_no: r.bmrNo,
              balance_status: r.balanceStatus,
              remarks: r.remarks,
              ledger_balances: exportBalancesByLot.get(r.id) ?? null,
              custom_fields: (() => {
                const redacted = redactCustomFields(r.customFields, includeFinancials);
                if (!liveMoveLotIds.has(r.id)) return redacted;
                const copy = { ...redacted };
                delete copy['موجودی مپنا'];
                delete copy['موجودی پیمانکار'];
                return copy;
              })(),
            })),
            freight_liquidity: liqRows.map((r) => ({
              source_row_no: r.sourceRowNo,
              request_no: r.requestNo,
              request_date: r.requestDate,
              shipment_no: r.shipmentNo,
              payee_name: r.payeeName,
              freight_amount_irr: includeFinancials ? r.freightAmountIrr : null,
              unloading_amount_irr: includeFinancials ? r.unloadingAmountIrr : null,
              total_amount_irr: includeFinancials ? r.totalAmountIrr : null,
              settlement_date: r.settlementDate,
              remarks: includeFinancials ? r.remarks : null,
              custom_fields: redactCustomFields(r.customFields, includeFinancials),
            })),
          },
          {
            includeFinancials,
            sheets: selectedSheets,
            creator: `SAMAAN v6.2 (${projCtx.project.code})`,
          },
        );

        await db.orm.insert(auditLog).values({
          id: uuidv7(),
          actorId: auth.user.id,
          deviceId: auth.session.deviceId,
          projectId: projCtx.project.id,
          entityType: 'legacy_export',
          entityId: projCtx.project.id,
          action: 'legacy_export_downloaded',
          beforeJson: null,
          afterJson: {
            sheets: selectedSheets,
            include_financials: includeFinancials,
            counts: {
              in_transit: transitRows.length,
              general: generalRows.length,
              detail: lotRows.length,
              freight_liquidity: liqRows.length,
            },
          },
          createdAt: new Date(),
        });

        const jalaliStamp = formatJalali(tehranToday(), { digits: 'latin' }).replace(/\//g, '-');
        const safeCode = projCtx.project.code.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || 'PRJ';
        const suffix = includeFinancials ? '' : '-redacted';
        const downloadName = `SAMAAN-${safeCode}-legacy-${jalaliStamp}${suffix}.xlsx`;

        return reply
          .status(200)
          .header('content-type', XLSX_MIME)
          .header(
            'content-disposition',
            `attachment; filename="${downloadName}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
          )
          .header('x-samaan-financials-included', includeFinancials ? 'true' : 'false')
          .send(workbookBuffer);
      },
    );

    // 11. List persisted legacy PDF attachment links
    scope.get('/api/v1/imports/pdf-links', { preHandler: viewGuard }, async (request, reply) => {
      const projCtx = getProjectContext(request);
      const rows = await db.orm
        .select()
        .from(legacyPdfAttachments)
        .where(eq(legacyPdfAttachments.projectId, projCtx.project.id))
        .orderBy(desc(legacyPdfAttachments.createdAt))
        .limit(500);

      return reply.status(200).send({
        links: rows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          filename: r.filename,
          file_size_bytes: r.fileSizeBytes,
          matched_doc_type: r.matchedDocType,
          matched_doc_no: r.matchedDocNo,
          matched_record_id: r.matchedRecordId,
          matched_sheet_type: r.matchedSheetType,
          matched_label: r.matchedLabel,
          confidence: r.confidence,
          status: r.status,
          match_source: r.matchSource,
          is_image_scan: r.isImageScan,
          created_by: r.createdBy,
          created_at: r.createdAt.toISOString(),
        })),
      });
    });

    // 12. 3-layer deterministic PDF matching across all 12+ plant document types
    const handlePdfMatch = async (request: FastifyRequest, reply: FastifyReply) => {
      const projCtx = getProjectContext(request);
      const parsed = LegacyPdfMatchInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'لیست فایل‌های PDF برای تطبیق نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [genRows, lotRows, mivRows, trRows] = await Promise.all([
        db.orm
          .select({
            id: generalArrivals.id,
            arrivalNoticeNo: generalArrivals.arrivalNoticeNo,
            packingListNo: generalArrivals.packingListNo,
            customFields: generalArrivals.customFields,
          })
          .from(generalArrivals)
          .where(eq(generalArrivals.projectId, projCtx.project.id)),
        db.orm
          .select({
            id: stockLots.id,
            opiNo: stockLots.opiNo,
            merNo: stockLots.merNo,
            gcvNo: stockLots.gcvNo,
            bmrNo: stockLots.bmrNo,
            arrivalNoticeNo: stockLots.arrivalNoticeNo,
            packingListNo: stockLots.packingListNo,
            smrNoRaw: stockLots.smrNoRaw,
            mivNoRaw: stockLots.mivNoRaw,
            descriptionEn: stockLots.descriptionEn,
            customFields: stockLots.customFields,
          })
          .from(stockLots)
          .where(eq(stockLots.projectId, projCtx.project.id)),
        db.orm
          .select({
            lotId: stockLotLegacyMivs.lotId,
            entryType: stockLotLegacyMivs.entryType,
            docNo: stockLotLegacyMivs.docNo,
          })
          .from(stockLotLegacyMivs)
          .where(eq(stockLotLegacyMivs.projectId, projCtx.project.id)),
        db.orm
          .select({
            id: inTransitRecords.id,
            packingListNo: inTransitRecords.packingListNo,
          })
          .from(inTransitRecords)
          .where(eq(inTransitRecords.projectId, projCtx.project.id)),
      ]);

      const rawEntries: Array<Omit<PdfTargetIndexEntry, 'docNoNorm'>> = [];
      const addEntry = (
        docType: LegacyPdfDocType,
        docNoVal: unknown,
        recordId: string,
        sheetType: ImportSheetType,
        labelPrefix: string,
        labelSuffix = '',
      ) => {
        if (typeof docNoVal !== 'string' && typeof docNoVal !== 'number') return;
        for (const part of String(docNoVal).split(/\r?\n/)) {
          const docNo = part.trim();
          if (!docNo) continue;
          rawEntries.push({
            docType,
            docNo,
            recordId,
            sheetType,
            label: `${labelPrefix} ${docNo}${labelSuffix}`.trim(),
          });
        }
      };

      for (const g of genRows) {
        addEntry('an', g.arrivalNoticeNo, g.id, 'general', 'AN');
        addEntry('an', g.customFields?.['شماره صورتجلسه ورود کارفرما'], g.id, 'general', 'AN');
        addEntry('opi_invite', g.customFields?.['شماره دعوتنامه OPI'], g.id, 'general', 'OPI-INV');
        addEntry('packing', g.packingListNo, g.id, 'general', 'PL');
      }
      for (const l of lotRows) {
        const suf = l.descriptionEn ? ` — ${l.descriptionEn.slice(0, 40)}` : '';
        addEntry('mer', l.merNo, l.id, 'detail', 'MER', suf);
        addEntry('rep', l.customFields?.['شماره REP'], l.id, 'detail', 'REP', suf);
        addEntry('bmr', l.bmrNo, l.id, 'detail', 'BMR', suf);
        addEntry('gcv', l.gcvNo, l.id, 'detail', 'GCV', suf);
        addEntry('opi', l.opiNo, l.id, 'detail', 'OPI', suf);
        addEntry('an', l.arrivalNoticeNo, l.id, 'detail', 'AN', suf);
        addEntry('packing', l.packingListNo, l.id, 'detail', 'PL', suf);
        addEntry('smr', l.smrNoRaw, l.id, 'detail', 'SMR', suf);
        addEntry('smr', l.customFields?.['شماره SMR پیمانکار'], l.id, 'detail', 'SMR', suf);
        addEntry('miv', l.mivNoRaw, l.id, 'detail', 'MIV', suf);
        addEntry('miv', l.customFields?.['شماره MIV برگشتی به مپنا'], l.id, 'detail', 'MIV', suf);
        addEntry('daor', l.customFields?.['شماره DAOR'], l.id, 'detail', 'DAOR', suf);
        addEntry('mnf', l.customFields?.['شماره MNF'], l.id, 'detail', 'MNF', suf);
      }
      for (const m of mivRows) {
        addEntry(
          m.entryType === 'return' ? 'smr' : 'miv',
          m.docNo,
          m.lotId,
          'detail',
          m.entryType === 'return' ? 'SMR' : 'MIV',
        );
      }
      for (const t of trRows) {
        addEntry('packing', t.packingListNo, t.id, 'in_transit', 'PL');
      }

      const builtIndex = buildPdfTargetIndex(rawEntries);
      const candidates: LegacyPdfMatchCandidate[] = matchPdfFiles(parsed.data.files, builtIndex);
      return reply.status(200).send({ candidates });
    };

    scope.post('/api/v1/imports/pdf-links/match', { preHandler: stageGuard }, handlePdfMatch);
    scope.post('/api/v1/imports/pdf-match', { preHandler: stageGuard }, handlePdfMatch);

    // 13. Persist matched PDF attachment metadata links (supports multi-doc packets per filename)
    scope.post('/api/v1/imports/pdf-links', { preHandler: stageGuard }, async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateLegacyPdfLinksInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'داده‌های اتصال PDF نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const now = new Date();
      let savedCount = 0;
      await db.orm.transaction(async (tx) => {
        for (const item of parsed.data.links) {
          const safeName = basename(item.filename.replace(/\\/g, '/').trim());
          if (!safeName) continue;
          const status = item.matched_doc_no ? 'linked' : 'unmatched';
          const docNoKey = item.matched_doc_no ?? '';
          const [existing] = await tx
            .select({ id: legacyPdfAttachments.id })
            .from(legacyPdfAttachments)
            .where(
              and(
                eq(legacyPdfAttachments.projectId, projCtx.project.id),
                eq(legacyPdfAttachments.filename, safeName),
                eq(legacyPdfAttachments.matchedDocType, item.matched_doc_type),
                sql`COALESCE(${legacyPdfAttachments.matchedDocNo}, '') = ${docNoKey}`,
              ),
            )
            .limit(1);

          if (existing) {
            await tx
              .update(legacyPdfAttachments)
              .set({
                fileSizeBytes: item.file_size_bytes,
                matchedDocType: item.matched_doc_type,
                matchedDocNo: item.matched_doc_no,
                matchedRecordId: item.matched_record_id,
                matchedSheetType: item.matched_sheet_type,
                matchedLabel: item.matched_label,
                confidence: item.confidence,
                status,
                matchSource: item.match_source ?? 'filename',
                isImageScan: Boolean(item.is_image_scan),
              })
              .where(eq(legacyPdfAttachments.id, existing.id));
          } else {
            await tx.insert(legacyPdfAttachments).values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              filename: safeName,
              fileSizeBytes: item.file_size_bytes,
              matchedDocType: item.matched_doc_type,
              matchedDocNo: item.matched_doc_no,
              matchedRecordId: item.matched_record_id,
              matchedSheetType: item.matched_sheet_type,
              matchedLabel: item.matched_label,
              confidence: item.confidence,
              status,
              matchSource: item.match_source ?? 'filename',
              isImageScan: Boolean(item.is_image_scan),
              createdBy: auth.user.id,
              createdAt: now,
            });
          }
          savedCount += 1;
        }
      });

      const all = await db.orm
        .select()
        .from(legacyPdfAttachments)
        .where(eq(legacyPdfAttachments.projectId, projCtx.project.id))
        .orderBy(desc(legacyPdfAttachments.createdAt))
        .limit(500);

      return reply.status(201).send({
        saved_count: savedCount,
        links: all.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          filename: r.filename,
          file_size_bytes: r.fileSizeBytes,
          matched_doc_type: r.matchedDocType,
          matched_doc_no: r.matchedDocNo,
          matched_record_id: r.matchedRecordId,
          matched_sheet_type: r.matchedSheetType,
          matched_label: r.matchedLabel,
          confidence: r.confidence,
          status: r.status,
          match_source: r.matchSource,
          is_image_scan: r.isImageScan,
          created_by: r.createdBy,
          created_at: r.createdAt.toISOString(),
        })),
      });
    });

    // 14. Remove a linked PDF attachment (project-scoped)
    scope.delete(
      '/api/v1/imports/pdf-links/:linkId',
      { preHandler: stageGuard },
      async (request, reply) => {
        const projCtx = getProjectContext(request);
        const { linkId } = request.params as { linkId: string };
        if (!UuidSchema.safeParse(linkId).success) {
          return sendApiError(reply, 400, 'INVALID_LINK_ID', 'شناسه پیوست نامعتبر است.');
        }
        const removed = await db.orm
          .delete(legacyPdfAttachments)
          .where(
            and(
              eq(legacyPdfAttachments.id, linkId),
              eq(legacyPdfAttachments.projectId, projCtx.project.id),
            ),
          )
          .returning({ id: legacyPdfAttachments.id });
        if (removed.length === 0) {
          return sendApiError(reply, 404, 'PDF_LINK_NOT_FOUND', 'پیوست مورد نظر یافت نشد.');
        }
        const all = await db.orm
          .select()
          .from(legacyPdfAttachments)
          .where(eq(legacyPdfAttachments.projectId, projCtx.project.id))
          .orderBy(desc(legacyPdfAttachments.createdAt))
          .limit(500);
        return reply.status(200).send({
          deleted_id: linkId,
          links: all.map((r) => ({
            id: r.id,
            project_id: r.projectId,
            filename: r.filename,
            file_size_bytes: r.fileSizeBytes,
            matched_doc_type: r.matchedDocType,
            matched_doc_no: r.matchedDocNo,
            matched_record_id: r.matchedRecordId,
            matched_sheet_type: r.matchedSheetType,
            matched_label: r.matchedLabel,
            confidence: r.confidence,
            status: r.status,
            match_source: r.matchSource,
            is_image_scan: r.isImageScan,
            created_by: r.createdBy,
            created_at: r.createdAt.toISOString(),
          })),
        });
      },
    );

    // 15. Owner-only safe Phase 2 import data reset for active project (keeps users/orgs/projects/profiles/aliases)
    scope.delete(
      '/api/v1/imports/project-data',
      { preHandler: ownerProjectGuard },
      async (request, reply) => {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const projectId = projCtx.project.id;
        const now = new Date();

        const deletedCounts = await db.orm.transaction(async (tx) => {
          const [
            [batchCnt],
            [rowCnt],
            [issueCnt],
            [transitCnt],
            [genCnt],
            [lotCnt],
            [mivCnt],
            [moveCnt],
            [liqCnt],
            [pdfCnt],
          ] = await Promise.all([
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(importBatches)
              .where(eq(importBatches.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(importStagingRows)
              .where(eq(importStagingRows.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(importIssues)
              .where(eq(importIssues.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(inTransitRecords)
              .where(eq(inTransitRecords.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(generalArrivals)
              .where(eq(generalArrivals.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(stockLots)
              .where(eq(stockLots.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(stockLotLegacyMivs)
              .where(eq(stockLotLegacyMivs.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(stockMoves)
              .where(eq(stockMoves.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(freightLiquidityRecords)
              .where(eq(freightLiquidityRecords.projectId, projectId)),
            tx
              .select({ count: sql<number>`count(*)::int` })
              .from(legacyPdfAttachments)
              .where(eq(legacyPdfAttachments.projectId, projectId)),
          ]);

          const countsSummary = {
            batches: batchCnt?.count ?? 0,
            staging_rows: rowCnt?.count ?? 0,
            issues: issueCnt?.count ?? 0,
            in_transit: transitCnt?.count ?? 0,
            general: genCnt?.count ?? 0,
            detail: lotCnt?.count ?? 0,
            legacy_mivs: mivCnt?.count ?? 0,
            stock_moves: moveCnt?.count ?? 0,
            freight_liquidity: liqCnt?.count ?? 0,
            pdf_links: pdfCnt?.count ?? 0,
          };

          // Strict FK-safe deletion order for project-scoped Phase 2 data ONLY
          await tx.delete(stockMoves).where(eq(stockMoves.projectId, projectId));
          await tx.delete(stockLotLegacyMivs).where(eq(stockLotLegacyMivs.projectId, projectId));
          await tx.delete(stockLots).where(eq(stockLots.projectId, projectId));
          await tx.delete(inTransitRecords).where(eq(inTransitRecords.projectId, projectId));
          await tx.delete(generalArrivals).where(eq(generalArrivals.projectId, projectId));
          await tx
            .delete(freightLiquidityRecords)
            .where(eq(freightLiquidityRecords.projectId, projectId));
          await tx
            .delete(legacyPdfAttachments)
            .where(eq(legacyPdfAttachments.projectId, projectId));
          await tx.delete(importBatches).where(eq(importBatches.projectId, projectId));

          await tx.insert(auditLog).values({
            id: uuidv7(),
            actorId: auth.user.id,
            deviceId: auth.session.deviceId,
            projectId,
            entityType: 'project',
            entityId: projectId,
            action: 'legacy_import_project_data_cleared',
            beforeJson: countsSummary,
            afterJson: { cleared: true },
            createdAt: now,
          });

          return countsSummary;
        });

        invalidateProjectRecordCounts(projectId);
        batchIssueAggCache.clear();
        stagingCountCache.clear();

        return reply.status(200).send({
          cleared: true,
          project_id: projectId,
          deleted_counts: deletedCounts,
        });
      },
    );
  });
}
