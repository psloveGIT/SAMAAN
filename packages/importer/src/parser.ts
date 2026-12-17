import { createWriteStream, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  add,
  compareDec,
  DIM_MM_SCALE,
  dec,
  IMPORT_SHEET_TYPES,
  type ImportEntityAliasType,
  type ImportIssueSeverity,
  type ImportSheetSummary,
  type ImportSheetType,
  type ImportStageSummary,
  type ImportStagingRowStatus,
  IRR_SCALE,
  isNegative,
  normalizeCode,
  type ParsedLegacyMivEntry,
  QTY_SCALE,
  roundTo,
  WEIGHT_SCALE,
} from '@samaan/shared';
import ExcelJS from 'exceljs';
import {
  type AliasLookup,
  applyEntityAlias,
  applyTypoCleanup,
  computeLegacyRowHash,
  extractCellText,
  isEmptyPlaceholder,
  isFreeTextShipmentRef,
  isOutOfSeriesLiquidityNo,
  isQuestionPlaceholder,
  looksLikeDate,
  looksLikeIranPlate,
  looksLikeNonReleaseText,
  looksLikeWaybill,
  normalizeAliasKey,
  normalizeBooleanFlag,
  normalizeHeaderKey,
  normalizeIranPlateLoose,
  normalizeStatus,
  normalizeStorageClass,
  normalizeTrackingCode,
  normalizeUnitCode,
  normalizeUom,
  parseLegacyDate,
  parseLegacyDecimal,
  splitMultilineMivEntries,
} from './normalizers.js';
import { type ColumnSpec, colToLetter, SHEET_DEFINITIONS, type SheetDefinition } from './schema.js';
import { openXlsxEntryStream, readXlsxWorkbookMeta, type XlsxWorkbookMeta } from './zipMeta.js';

export interface ParseProfileConfig {
  sheet_aliases?: Partial<Record<ImportSheetType, string[]>>;
  column_mappings?: Partial<Record<ImportSheetType, Record<string, string>>>;
  header_row_hints?: Partial<Record<ImportSheetType, { header_rows?: number; start_row?: number }>>;
  options?: {
    date_pivot?: number;
    max_rows_per_sheet?: number;
  };
}

export interface AliasRecordInput {
  alias_type: ImportEntityAliasType;
  source_value: string;
  canonical_value: string;
}

export interface ParseWorkbookOptions {
  profile?: ParseProfileConfig;
  aliases?: readonly AliasRecordInput[];
  datePivot?: number;
  maxRowsPerSheet?: number;
}

export interface ParsedIssueDraft {
  sheet_type: ImportSheetType;
  source_row_no: number;
  column_key: string | null;
  column_letter: string | null;
  rule_code: string;
  severity: ImportIssueSeverity;
  message_fa: string;
  message_en: string;
  raw_value: string | null;
  suggested_value: string | null;
}

export interface ParsedStagingRowDraft {
  sheet_type: ImportSheetType;
  sheet_name: string;
  source_row_no: number;
  row_hash: string;
  status: ImportStagingRowStatus;
  raw_json: Record<string, unknown>;
  normalized_json: Record<string, unknown>;
  custom_fields: Record<string, unknown>;
  error_count: number;
  warning_count: number;
  info_count: number;
  issues: ParsedIssueDraft[];
}

export interface ParsedWorkbookResult {
  summary: ImportStageSummary;
  rows: ParsedStagingRowDraft[];
  ignored_sheets: string[];
  detected_sheets: ImportSheetType[];
}

interface RawRowSnapshot {
  rowNumber: number;
  cells: Map<number, unknown>;
  maxCol: number;
}

interface ResolvedColumnBinding {
  colIndex: number;
  letter: string;
  headerLabel: string;
  spec: Omit<ColumnSpec, 'index' | 'letter' | 'groupFa'> | null;
}

interface ResolvedHeaderLayout {
  headerRowNumbers: number[];
  headerRowCount: 1 | 2 | 3;
  dataStartAfterRow: number;
  bindings: Map<number, ResolvedColumnBinding>;
  mappedColumns: Record<string, string>;
  unmappedColumns: string[];
}

type RuntimeWorksheetReader = AsyncIterable<ExcelJS.Row> & {
  id?: number | string;
  name?: string;
  state?: string;
};

type RuntimeWorkbookReader = AsyncIterable<RuntimeWorksheetReader> & {
  workbookRels?: Array<{ Id?: string; Target?: string }>;
  model?: { sheets?: Array<{ id?: number; name?: string; rId?: string; state?: string }> };
  properties?: { model?: { date1904?: boolean } };
  sharedStrings?: unknown[];
  _parseWorkbook?: (entry: unknown) => Promise<void>;
  _parseRels?: (entry: unknown) => Promise<void>;
  _parseSharedStrings?: (entry: Readable) => AsyncIterable<unknown>;
  _parseWorksheet?: (
    iterator: Readable,
    sheetNo: number | string,
  ) => Iterable<{ eventType: string; value: RuntimeWorksheetReader }>;
};

const HEADER_PROBE_LIMIT = 8;
const DEFAULT_MAX_ROWS_PER_SHEET = 100_000;

export function buildAliasLookup(aliases?: readonly AliasRecordInput[]): AliasLookup {
  if (!aliases || aliases.length === 0) return {};
  const map: Partial<Record<ImportEntityAliasType, Map<string, string>>> = {};
  for (const item of aliases) {
    let bucket = map[item.alias_type];
    if (!bucket) {
      bucket = new Map<string, string>();
      map[item.alias_type] = bucket;
    }
    const key = normalizeAliasKey(item.source_value);
    if (key) {
      bucket.set(key, item.canonical_value.trim());
    }
  }
  return map;
}

function resolveWorksheetName(
  reader: RuntimeWorkbookReader,
  ws: RuntimeWorksheetReader,
  meta: XlsxWorkbookMeta | null,
): string {
  const numericId =
    typeof ws.id === 'number'
      ? ws.id
      : typeof ws.id === 'string'
        ? Number.parseInt(ws.id, 10)
        : Number.NaN;

  let name =
    typeof ws.name === 'string' && ws.name.trim().length > 0
      ? ws.name.trim()
      : `Sheet${ws.id ?? ''}`;

  if (meta && Number.isFinite(numericId) && /^Sheet\d+$/i.test(name)) {
    const mapped = meta.nameBySheetNo.get(numericId) ?? meta.sheets[numericId - 1]?.name;
    if (mapped) return mapped.trim();
  }

  const rels = Array.isArray(reader.workbookRels) ? reader.workbookRels : (meta?.rels ?? []);
  const sheets = Array.isArray(reader.model?.sheets) ? reader.model.sheets : (meta?.sheets ?? []);
  if (/^Sheet\d+$/i.test(name) && rels.length > 0 && sheets.length > 0 && ws.id !== undefined) {
    const suffix = `worksheets/sheet${ws.id}.xml`.toLowerCase();
    const rel = rels.find(
      (entry) =>
        typeof entry.Target === 'string' &&
        entry.Target.replace(/^\/?(xl\/)?/i, '').toLowerCase() === suffix,
    );
    const matched = rel ? sheets.find((s) => s.rId === rel.Id) : undefined;
    if (matched?.name?.trim()) {
      name = matched.name.trim();
    }
  }
  return name;
}

function normalizeSheetKey(sheetName: string): { spaced: string; compact: string } {
  const spaced = normalizeHeaderKey(sheetName);
  return { spaced, compact: spaced.replace(/\s+/g, '') };
}

function matchSheetType(sheetName: string, profile?: ParseProfileConfig): ImportSheetType | null {
  const { spaced: norm, compact } = normalizeSheetKey(sheetName);
  if (!norm) return null;

  for (const sheetType of IMPORT_SHEET_TYPES) {
    const customAliases = profile?.sheet_aliases?.[sheetType] ?? [];
    for (const alias of customAliases) {
      const a = normalizeSheetKey(alias);
      if (a.spaced === norm || (a.compact.length > 0 && a.compact === compact)) return sheetType;
    }
  }

  for (const sheetType of IMPORT_SHEET_TYPES) {
    const def = SHEET_DEFINITIONS[sheetType];
    const canon = normalizeSheetKey(def.canonicalName);
    if (canon.spaced === norm || canon.compact === compact) return sheetType;
    for (const alias of def.sheetAliases) {
      const a = normalizeSheetKey(alias);
      if (a.spaced === norm || (a.compact.length > 0 && a.compact === compact)) return sheetType;
    }
  }

  // Fallback substring match for prefixed/suffixed sheet names (e.g. "01-دیتیل پکینگ", "نقدینگی حمل ")
  for (const sheetType of IMPORT_SHEET_TYPES) {
    const def = SHEET_DEFINITIONS[sheetType];
    const canon = normalizeSheetKey(def.canonicalName);
    if (canon.spaced && (norm.includes(canon.spaced) || compact.includes(canon.compact))) {
      return sheetType;
    }
  }

  return null;
}

function snapshotRow(row: ExcelJS.Row, fallbackNumber: number): RawRowSnapshot | null {
  const rowNumber = typeof row.number === 'number' && row.number > 0 ? row.number : fallbackNumber;
  const cells = new Map<number, unknown>();
  let maxCol = 0;

  row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const val = cell.value;
    if (val === null || val === undefined) return;
    if (typeof val === 'string' && val.trim().length === 0) return;
    cells.set(colNumber, val);
    if (colNumber > maxCol) maxCol = colNumber;
  });

  if (cells.size === 0) return null;
  return { rowNumber, cells, maxCol };
}

function buildColumnAliasIndex(
  def: SheetDefinition,
  customMappings?: Record<string, string>,
): {
  byAlias: Map<string, Omit<ColumnSpec, 'index' | 'letter' | 'groupFa'>>;
  byField: Map<string, Omit<ColumnSpec, 'index' | 'letter' | 'groupFa'>>;
} {
  const byAlias = new Map<string, Omit<ColumnSpec, 'index' | 'letter' | 'groupFa'>>();
  const byField = new Map<string, Omit<ColumnSpec, 'index' | 'letter' | 'groupFa'>>();

  for (const spec of def.columns) {
    byField.set(spec.field, spec);
    byAlias.set(normalizeHeaderKey(spec.field), spec);
    if (!spec.groupFa) {
      const lblKey = normalizeHeaderKey(spec.labelFa);
      if (lblKey && !byAlias.has(lblKey)) {
        byAlias.set(lblKey, spec);
      }
    }
    for (const alias of spec.aliases) {
      const key = normalizeHeaderKey(alias);
      if (key && !byAlias.has(key)) {
        byAlias.set(key, spec);
      }
    }
  }

  for (const spec of def.extraColumns ?? []) {
    byField.set(spec.field, spec);
    byAlias.set(normalizeHeaderKey(spec.field), spec);
    const lblKey = normalizeHeaderKey(spec.labelFa);
    if (lblKey && !byAlias.has(lblKey)) {
      byAlias.set(lblKey, spec);
    }
    for (const alias of spec.aliases) {
      const key = normalizeHeaderKey(alias);
      if (key && !byAlias.has(key)) {
        byAlias.set(key, spec);
      }
    }
  }

  // Register explicit group + label composite keys (e.g. "رلیزنت شماره", "وضعیت opi شماره opi")
  for (const spec of def.columns) {
    if (spec.groupFa) {
      const composite = normalizeHeaderKey(`${spec.groupFa} ${spec.labelFa}`);
      if (composite) {
        byAlias.set(composite, spec);
      }
    }
  }

  // Apply explicit profile column mappings (highest priority)
  if (customMappings) {
    for (const [headerText, targetField] of Object.entries(customMappings)) {
      const targetSpec = byField.get(targetField);
      if (targetSpec) {
        byAlias.set(normalizeHeaderKey(headerText), targetSpec);
        byAlias.set(`__col__:${headerText.trim().toUpperCase()}`, targetSpec);
      }
    }
  }

  return { byAlias, byField };
}

/**
 * Detects sequential column-index banner rows (e.g. `1, 2, 3, ..., 51` in real Neka sheets).
 */
function isColumnNumberRow(row: RawRowSnapshot): boolean {
  if (row.cells.size < 8) return false;
  let seqCount = 0;
  let prev = 0;
  const cols = Array.from(row.cells.keys()).sort((a, b) => a - b);
  for (const c of cols) {
    const txt = extractCellText(row.cells.get(c), false);
    if (/^\d{1,3}$/.test(txt)) {
      const n = Number.parseInt(txt, 10);
      if (n > prev && n <= 120) {
        seqCount += 1;
        prev = n;
      }
    }
  }
  return seqCount / row.cells.size >= 0.8;
}

/**
 * Heuristic rejecting obvious data rows from being absorbed as a 2nd/3rd header tier.
 */
function isDataLikeRow(row: RawRowSnapshot): boolean {
  if (row.cells.size === 0) return false;
  let dataCells = 0;
  let hasDateOrSerial = false;
  for (const val of row.cells.values()) {
    const txt = extractCellText(val, false);
    if (!txt) continue;
    if (val instanceof Date) {
      dataCells += 1;
      hasDateOrSerial = true;
      continue;
    }
    if (looksLikeDate(txt)) {
      dataCells += 1;
      hasDateOrSerial = true;
      continue;
    }
    if (/^[-–—?؟]$/.test(txt)) {
      dataCells += 1;
      continue;
    }
    if (typeof val === 'number' || /^\d+(?:\.\d+)?$/.test(txt)) {
      dataCells += 1;
      continue;
    }
    if (/^(?:ok|yes|no|true|false)$/i.test(txt)) {
      dataCells += 1;
      continue;
    }
    if (txt.includes('\n') || extractCellText(val, true).includes('\n')) {
      if (/\d/.test(txt)) dataCells += 1;
    }
  }
  if (hasDateOrSerial && dataCells >= 2) return true;
  if (row.cells.size >= 6 && dataCells / row.cells.size >= 0.35) return true;
  if (row.cells.size <= 3 && hasDateOrSerial) return true;
  return false;
}

/**
 * Builds a column binding layout across 1, 2, or 3 contiguous header rows with
 * streaming-safe horizontal merged-group inference and vertical merge handling.
 */
function buildLayoutFromMultiRows(
  rows: readonly RawRowSnapshot[],
  aliasIndex: ReturnType<typeof buildColumnAliasIndex>,
): { score: number; matchedCount: number; layout: ResolvedHeaderLayout } {
  const depth = rows.length;
  const maxCol = Math.max(...rows.map((r) => r.maxCol));
  const bindings = new Map<number, ResolvedColumnBinding>();
  const mappedColumns: Record<string, string> = {};
  const unmappedColumns: string[] = [];
  const usedFields = new Set<string>();
  let score = 0;
  let matchedCount = 0;

  const activeGroups = new Array<string>(depth).fill('');

  for (let c = 1; c <= maxCol; c += 1) {
    const texts = rows.map((r) => extractCellText(r.cells.get(c), false));
    let leafDepth = -1;
    for (let k = depth - 1; k >= 0; k -= 1) {
      if (texts[k]) {
        leafDepth = k;
        break;
      }
    }
    if (leafDepth === -1) continue;

    for (let k = 0; k < leafDepth; k += 1) {
      const txt = texts[k];
      if (txt) {
        activeGroups[k] = txt;
        for (let j = k + 1; j < depth; j += 1) {
          activeGroups[j] = '';
        }
      }
    }
    // A leaf cell at `leafDepth` closes any prior horizontal span at or below `leafDepth`
    for (let j = leafDepth; j < depth; j += 1) {
      activeGroups[j] = '';
    }

    const leaf = texts[leafDepth] ?? '';
    const ancestors: string[] = [];
    for (let k = 0; k < leafDepth; k += 1) {
      const grp = activeGroups[k];
      if (grp) ancestors.push(grp);
    }

    const displayLabel = ancestors.length > 0 ? `${ancestors.join(' - ')} - ${leaf}` : leaf;
    const letter = colToLetter(c);

    const byLetter = aliasIndex.byAlias.get(`__col__:${letter}`);
    const byFullComposite =
      ancestors.length > 0
        ? aliasIndex.byAlias.get(normalizeHeaderKey(`${ancestors.join(' ')} ${leaf}`))
        : undefined;
    const byNearestComposite =
      ancestors.length > 1
        ? aliasIndex.byAlias.get(normalizeHeaderKey(`${ancestors[ancestors.length - 1]} ${leaf}`))
        : undefined;
    const byLeaf = aliasIndex.byAlias.get(normalizeHeaderKey(leaf));

    const candidate = byLetter ?? byFullComposite ?? byNearestComposite ?? byLeaf ?? null;
    const spec = candidate && !usedFields.has(candidate.field) ? candidate : null;
    if (spec) {
      usedFields.add(spec.field);
      mappedColumns[letter] = spec.customKey ? `custom:${spec.customKey}` : spec.field;
      matchedCount += 1;
      score += byLetter || byFullComposite || byNearestComposite ? 3 : 2;
    } else {
      unmappedColumns.push(displayLabel);
    }

    bindings.set(c, { colIndex: c, letter, headerLabel: displayLabel, spec });
  }

  const lastRow = rows[rows.length - 1];
  const headerRowCount = Math.min(3, Math.max(1, depth)) as 1 | 2 | 3;

  return {
    score,
    matchedCount,
    layout: {
      headerRowNumbers: rows.map((r) => r.rowNumber),
      headerRowCount,
      dataStartAfterRow: lastRow?.rowNumber ?? 1,
      bindings,
      mappedColumns,
      unmappedColumns,
    },
  };
}

function detectHeaderLayout(
  probeRows: readonly RawRowSnapshot[],
  def: SheetDefinition,
  profile?: ParseProfileConfig,
): ResolvedHeaderLayout | null {
  const candidates = probeRows.filter((r) => !isColumnNumberRow(r));
  if (candidates.length === 0) return null;
  const customMappings = profile?.column_mappings?.[def.sheetType];
  const aliasIndex = buildColumnAliasIndex(def, customMappings);
  const hint = profile?.header_row_hints?.[def.sheetType];

  if (hint?.header_rows && hint.header_rows >= 1 && hint.header_rows <= 3) {
    const startIdx = hint.start_row
      ? Math.max(
          0,
          candidates.findIndex((r) => r.rowNumber >= (hint.start_row ?? 1)),
        )
      : 0;
    const slice = candidates.slice(startIdx, startIdx + hint.header_rows);
    if (slice.length > 0) {
      return buildLayoutFromMultiRows(slice, aliasIndex).layout;
    }
  }

  let bestScore = -1;
  let bestLayout: ResolvedHeaderLayout | null = null;

  for (let i = 0; i < Math.min(candidates.length, 5); i += 1) {
    const r1 = candidates[i];
    if (!r1 || isDataLikeRow(r1)) continue;

    const one = buildLayoutFromMultiRows([r1], aliasIndex);
    if (one.score > bestScore) {
      bestScore = one.score;
      bestLayout = one.layout;
    }

    const r2 = candidates[i + 1];
    if (r2 && r2.rowNumber === r1.rowNumber + 1 && !isDataLikeRow(r2)) {
      const two = buildLayoutFromMultiRows([r1, r2], aliasIndex);
      const bonus2 = two.matchedCount > one.matchedCount || def.defaultHeaderRows >= 2 ? 2 : 0;
      if (two.score + bonus2 > bestScore) {
        bestScore = two.score + bonus2;
        bestLayout = two.layout;
      }

      const r3 = candidates[i + 2];
      if (r3 && r3.rowNumber === r2.rowNumber + 1 && !isDataLikeRow(r3)) {
        const three = buildLayoutFromMultiRows([r1, r2, r3], aliasIndex);
        if (three.matchedCount > two.matchedCount && three.score + 3 > bestScore) {
          bestScore = three.score + 3;
          bestLayout = three.layout;
        }
      }
    }
  }

  if (!bestLayout && candidates[0]) {
    bestLayout = buildLayoutFromMultiRows([candidates[0]], aliasIndex).layout;
  }

  return bestLayout;
}

function makeIssue(
  sheetType: ImportSheetType,
  sourceRowNo: number,
  columnKey: string | null,
  columnLetter: string | null,
  ruleCode: string,
  severity: ImportIssueSeverity,
  messageFa: string,
  messageEn: string,
  rawValue: string | null = null,
  suggestedValue: string | null = null,
): ParsedIssueDraft {
  return {
    sheet_type: sheetType,
    source_row_no: sourceRowNo,
    column_key: columnKey,
    column_letter: columnLetter,
    rule_code: ruleCode,
    severity,
    message_fa: messageFa,
    message_en: messageEn,
    raw_value: rawValue,
    suggested_value: suggestedValue,
  };
}

function safeDecimalScale(kind: ColumnSpec['kind']): number {
  switch (kind) {
    case 'qty':
      return QTY_SCALE;
    case 'weight':
      return WEIGHT_SCALE;
    case 'dim_mm':
      return DIM_MM_SCALE;
    case 'money_irr':
      return IRR_SCALE;
    default:
      return QTY_SCALE;
  }
}

function stringifyRawForJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  return extractCellText(value, true);
}

function computeRowKeyParts(
  sheetType: ImportSheetType,
  normalized: Record<string, unknown>,
  raw: Record<string, unknown>,
  sourceRowNo: number,
): string[] {
  const s = (k: string) => String(normalized[k] ?? '').trim();
  let parts: string[];
  switch (sheetType) {
    case 'in_transit':
      parts = [
        s('release_no'),
        s('packing_list_no'),
        s('package_no'),
        s('waybill_no'),
        s('description'),
      ];
      break;
    case 'general':
      parts = [s('arrival_notice_no'), s('release_no'), s('packing_list_no'), s('arrival_date')];
      break;
    case 'detail':
      parts = [
        s('packing_list_no'),
        s('package_no'),
        s('item_no'),
        s('tag_kks'),
        s('material_code'),
        s('arrival_notice_no'),
        s('description_en'),
      ];
      break;
    case 'freight_liquidity':
      parts = [s('request_no'), s('shipment_no'), s('request_date')];
      break;
  }
  if (parts.every((p) => p.length === 0)) {
    return [`ROW:${sourceRowNo}`, JSON.stringify(raw)];
  }
  return parts;
}

function parseSingleDataRow(
  sheetType: ImportSheetType,
  sheetName: string,
  row: RawRowSnapshot,
  layout: ResolvedHeaderLayout,
  aliasLookup: AliasLookup,
  datePivot: number,
  hashCounters: Map<string, number>,
): ParsedStagingRowDraft | null {
  const rawJson: Record<string, unknown> = {};
  const normalized: Record<string, unknown> = {};
  const customFields: Record<string, unknown> = {};
  const issues: ParsedIssueDraft[] = [];

  let hasMeaningfulValue = false;

  for (const [colIdx, binding] of layout.bindings) {
    const cellVal = row.cells.get(colIdx);
    const hasVal = cellVal !== undefined && cellVal !== null;
    if (!hasVal) continue;

    const rawTextPreserved = extractCellText(cellVal, true);
    const rawTextSingle = extractCellText(cellVal, false);
    if (!rawTextPreserved && !rawTextSingle) continue;

    if (!binding.spec) {
      rawJson[binding.headerLabel] = stringifyRawForJson(cellVal);
      if (isQuestionPlaceholder(rawTextSingle)) {
        customFields[binding.headerLabel] = null;
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            binding.headerLabel,
            binding.letter,
            'QUESTION_MARK_PLACEHOLDER',
            'warning',
            `مقدار علامت سؤال «${rawTextSingle}» در ستون «${binding.headerLabel}» به خالی تبدیل شد.`,
            `Question-mark placeholder "${rawTextSingle}" converted to null.`,
            rawTextSingle,
            null,
          ),
        );
      } else {
        customFields[binding.headerLabel] =
          typeof cellVal === 'number' || typeof cellVal === 'boolean' ? cellVal : rawTextPreserved;
        hasMeaningfulValue = true;
      }
      continue;
    }

    const spec = binding.spec;
    rawJson[spec.field] = stringifyRawForJson(cellVal);

    if (spec.kind === 'row_no') {
      const parsedInt = Number.parseInt(rawTextSingle, 10);
      normalized[spec.field] = Number.isFinite(parsedInt) ? parsedInt : row.rowNumber;
      continue;
    }

    hasMeaningfulValue = true;

    if (isQuestionPlaceholder(rawTextSingle)) {
      normalized[spec.field] = null;
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          spec.field,
          binding.letter,
          'QUESTION_MARK_PLACEHOLDER',
          'warning',
          `مقدار «${rawTextSingle}» در فیلد «${spec.labelFa}» به خالی تبدیل شد.`,
          `Placeholder "${rawTextSingle}" converted to null.`,
          rawTextSingle,
          null,
        ),
      );
      continue;
    }

    if (isEmptyPlaceholder(rawTextSingle)) {
      normalized[spec.field] = null;
      continue;
    }

    switch (spec.kind) {
      case 'date': {
        const res = parseLegacyDate(
          cellVal instanceof Date || typeof cellVal === 'number' ? cellVal : rawTextSingle,
          { pivot: datePivot },
        );
        if (!res.ok) {
          normalized[spec.field] = null;
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'IMPOSSIBLE_DATE',
              'error',
              `تاریخ نامعتبر «${rawTextSingle}» در ستون «${spec.labelFa}». لطفاً اصلاح یا ردیف را رد کنید.`,
              `Invalid or impossible date "${rawTextSingle}" in "${spec.field}".`,
              rawTextSingle,
              null,
            ),
          );
        } else {
          normalized[spec.field] = res.iso;
          normalized[`${spec.field}_jalali`] = res.jalali;
          if (res.normalized && res.ruleCode) {
            issues.push(
              makeIssue(
                sheetType,
                row.rowNumber,
                spec.field,
                binding.letter,
                res.ruleCode,
                'info_normalized',
                `تاریخ «${rawTextSingle}» به «${res.jalali}» (میلادی ${res.iso}) یکسان‌سازی شد.`,
                `Date "${rawTextSingle}" normalized to ${res.jalali} (${res.iso}).`,
                rawTextSingle,
                res.jalali,
              ),
            );
          }
        }
        break;
      }

      case 'qty':
      case 'weight':
      case 'dim_mm':
      case 'money_irr': {
        // Multi-line qty cells (e.g. per-MIV issue qty) are summed in the Detail post-step below
        if (
          spec.kind === 'qty' &&
          (spec.field === 'qty_miv' || spec.field === 'qty_smr') &&
          rawTextPreserved.includes('\n')
        ) {
          normalized[`${spec.field}_raw`] = rawTextPreserved;
          normalized[spec.field] = null;
          break;
        }
        const scale = safeDecimalScale(spec.kind);
        const res = parseLegacyDecimal(cellVal, scale);
        if (!res.ok) {
          normalized[spec.field] = null;
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'INVALID_NUMBER',
              'error',
              `مقدار عددی نامعتبر «${rawTextSingle}» در ستون «${spec.labelFa}».`,
              `Invalid numeric value "${rawTextSingle}" in "${spec.field}".`,
              rawTextSingle,
              null,
            ),
          );
        } else {
          normalized[spec.field] = res.value;
          if (res.floatArtifact && res.value !== null) {
            issues.push(
              makeIssue(
                sheetType,
                row.rowNumber,
                spec.field,
                binding.letter,
                'FLOAT_ARTIFACT_ROUNDED',
                'info_normalized',
                `خطای اعشار اکسل (${rawTextSingle}) با دقت دقیق به ${res.value} گرد شد.`,
                `Excel float artifact "${rawTextSingle}" cleaned to ${res.value}.`,
                rawTextSingle,
                res.value,
              ),
            );
          }
        }
        break;
      }

      case 'integer': {
        const res = parseLegacyDecimal(cellVal, 0);
        if (!res.ok || res.value === null) {
          normalized[spec.field] = null;
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'INVALID_NUMBER',
              'error',
              `عدد صحیح نامعتبر «${rawTextSingle}» در ستون «${spec.labelFa}».`,
              `Invalid integer "${rawTextSingle}" in "${spec.field}".`,
              rawTextSingle,
              null,
            ),
          );
        } else {
          normalized[spec.field] = Number.parseInt(res.value, 10);
        }
        break;
      }

      case 'boolean': {
        normalized[spec.field] = normalizeBooleanFlag(
          typeof cellVal === 'boolean' || typeof cellVal === 'number' ? cellVal : rawTextSingle,
        );
        break;
      }

      case 'code': {
        if (spec.field === 'release_no' && looksLikeNonReleaseText(rawTextSingle)) {
          normalized[spec.field] = null;
          const prevRemarks = typeof normalized.remarks === 'string' ? normalized.remarks : '';
          normalized.remarks = prevRemarks ? `${prevRemarks} | ${rawTextSingle}` : rawTextSingle;
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'NON_RELEASE_TEXT',
              'warning',
              `متن غیرشماره‌ترخیص «${rawTextSingle}» در ستون ترخیص به ملاحظات منتقل شد.`,
              `Non-release text "${rawTextSingle}" moved to remarks.`,
              rawTextSingle,
              null,
            ),
          );
          break;
        }
        const cleaned = normalizeTrackingCode(rawTextSingle);
        normalized[spec.field] = cleaned.value;
        if (cleaned.changed) {
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'TRACKING_CODE_NORMALIZED',
              'info_normalized',
              `کد پیگیری «${rawTextSingle}» به «${cleaned.value}» یکسان‌سازی شد.`,
              `Tracking code "${rawTextSingle}" normalized to "${cleaned.value}".`,
              rawTextSingle,
              cleaned.value,
            ),
          );
        }
        break;
      }

      case 'uom': {
        const cleaned = normalizeUom(rawTextSingle, aliasLookup);
        normalized[spec.field] = cleaned.value;
        if (cleaned.changed) {
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'UOM_NORMALIZED',
              'info_normalized',
              `واحد شمارش «${rawTextSingle}» به «${cleaned.value}» یکسان‌سازی شد.`,
              `UOM "${rawTextSingle}" normalized to "${cleaned.value}".`,
              rawTextSingle,
              cleaned.value,
            ),
          );
        }
        break;
      }

      case 'status': {
        if (looksLikeDate(rawTextSingle)) {
          normalized[spec.field] = rawTextSingle;
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'DATE_IN_STATUS_COLUMN',
              'warning',
              `به جای وضعیت، مقدار شبه‌تاریخ «${rawTextSingle}» در ستون «${spec.labelFa}» وارد شده است.`,
              `Date-like value "${rawTextSingle}" found inside status column "${spec.field}".`,
              rawTextSingle,
              'OPEN',
            ),
          );
          break;
        }
        const cleaned = normalizeStatus(rawTextSingle, aliasLookup);
        normalized[spec.field] = cleaned.value;
        if (cleaned.changed) {
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'STATUS_NORMALIZED',
              'info_normalized',
              `وضعیت «${rawTextSingle}» به «${cleaned.value}» یکسان‌سازی شد.`,
              `Status "${rawTextSingle}" normalized to "${cleaned.value}".`,
              rawTextSingle,
              cleaned.value,
            ),
          );
        }
        break;
      }

      case 'unit': {
        const cleaned = normalizeUnitCode(rawTextSingle, aliasLookup);
        normalized[spec.field] = cleaned.value;
        if (cleaned.changed) {
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'UNIT_ALIAS_APPLIED',
              'info_normalized',
              `کد واحد «${rawTextSingle}» به «${cleaned.value}» نگاشت شد.`,
              `Unit "${rawTextSingle}" mapped to "${cleaned.value}".`,
              rawTextSingle,
              cleaned.value,
            ),
          );
        }
        break;
      }

      case 'storage_class': {
        const res = normalizeStorageClass(rawTextSingle, aliasLookup);
        normalized[spec.field] = res.value;
        if (res.invalid) {
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'INVALID_STORAGE_CLASS',
              'warning',
              `کلاس انبارش «${rawTextSingle}» معتبر نیست؛ فقط کلاس‌های مپنا MD1 (A، B، C، D) مجاز هستند.`,
              `Invalid storage class "${rawTextSingle}". Only MAPNA MD1 classes (A–D) are permitted.`,
              rawTextSingle,
              null,
            ),
          );
        } else if (res.changed && res.value) {
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'ENTITY_ALIAS_APPLIED',
              'info_normalized',
              `کلاس انبارش «${rawTextSingle}» به کلاس مپنا «${res.value}» یکسان‌سازی شد.`,
              `Storage class "${rawTextSingle}" normalized to MAPNA class "${res.value}".`,
              rawTextSingle,
              res.value,
            ),
          );
        }
        break;
      }

      case 'plate': {
        const res = normalizeIranPlateLoose(rawTextSingle);
        normalized[spec.field] = res.valid ? res.formatted : applyTypoCleanup(rawTextSingle).value;
        break;
      }

      case 'multiline': {
        if (sheetType === 'freight_liquidity' && spec.field === 'shipment_no') {
          normalized[spec.field] = rawTextPreserved
            .split(/\r?\n/)
            .map((line) => normalizeTrackingCode(line).value)
            .filter((line) => line.length > 0)
            .join('\n');
        } else {
          normalized[spec.field] = rawTextPreserved;
        }
        break;
      }

      case 'text': {
        const cleaned = applyEntityAlias(rawTextSingle, spec.aliasType, aliasLookup);
        normalized[spec.field] = cleaned.value;
        if (cleaned.changed) {
          issues.push(
            makeIssue(
              sheetType,
              row.rowNumber,
              spec.field,
              binding.letter,
              'ENTITY_ALIAS_APPLIED',
              'info_normalized',
              `مقدار «${rawTextSingle}» در ستون «${spec.labelFa}» به «${cleaned.value}» اصلاح شد.`,
              `Value "${rawTextSingle}" normalized to "${cleaned.value}".`,
              rawTextSingle,
              cleaned.value,
            ),
          );
        }
        break;
      }
    }
  }

  if (!hasMeaningfulValue) return null;

  // Move columns marked with `customKey` out of `normalized` into `customFields` (JSONB)
  for (const binding of layout.bindings.values()) {
    const spec = binding.spec;
    if (spec?.customKey && spec.field in normalized) {
      customFields[spec.customKey] = normalized[spec.field];
      delete normalized[spec.field];
    }
  }

  // Sheet-specific row-level validations & enrichments
  if (sheetType === 'in_transit') {
    const waybill = String(normalized.waybill_no ?? '');
    const plate = String(normalized.vehicle_plate ?? '');
    if (waybill && looksLikeIranPlate(waybill) && (!plate || looksLikeWaybill(plate))) {
      const suggested = JSON.stringify({
        waybill_no: plate ? normalizeTrackingCode(plate).value : null,
        vehicle_plate: normalizeIranPlateLoose(waybill).formatted,
      });
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          'waybill_no',
          null,
          'SWAPPED_PLATE_WAYBILL',
          'warning',
          `به نظر می‌رسد شماره پلاک («${waybill}») و شماره بارنامه («${plate || 'خالی'}») جابه‌جا ثبت شده‌اند.`,
          `Possible swapped Iranian plate ("${waybill}") and waybill ("${plate || 'empty'}").`,
          `${waybill} | ${plate}`,
          suggested,
        ),
      );
    }
    if (!normalized.status) {
      normalized.status = 'IN_TRANSIT';
    }
  }

  if (sheetType === 'general') {
    if (!normalized.arrival_notice_no && customFields['شماره صورتجلسه ورود کارفرما']) {
      normalized.arrival_notice_no = customFields['شماره صورتجلسه ورود کارفرما'];
    }
    const an = String(normalized.arrival_notice_no ?? '');
    if (an && /^HC[-/\s]/i.test(an) && normalized.is_hand_carry !== true) {
      normalized.is_hand_carry = true;
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          'is_hand_carry',
          null,
          'HAND_CARRY_DETECTED',
          'info_normalized',
          `بر اساس پیشوند «${an}»، پرچم حمل دستی (HC) فعال شد.`,
          `Hand-carry flag enabled automatically from AN prefix "${an}".`,
          an,
          'true',
        ),
      );
    }

    const gross = normalized.shipment_gross_weight_kg as string | undefined | null;
    const net = normalized.shipment_net_weight_kg as string | undefined | null;
    const scaleW = normalized.scale_weight_kg as string | undefined | null;
    const length = normalized.length_mm as string | undefined | null;
    const width = normalized.width_mm as string | undefined | null;
    const height = normalized.height_mm as string | undefined | null;

    if (gross && net && compareDec(gross, net) < 0) {
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          'shipment_gross_weight_kg',
          null,
          'GROSS_LESS_THAN_NET',
          'warning',
          `وزن ناخالص (${gross} kg) کمتر از وزن خالص (${net} kg) است.`,
          `Gross weight (${gross} kg) is less than net weight (${net} kg).`,
          gross,
          null,
        ),
      );
    }

    if (gross && scaleW && compareDec(gross, 0) > 0) {
      const ratio = dec(scaleW).dividedBy(dec(gross));
      if (ratio.gt(5) || ratio.lt(0.2)) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'scale_weight_kg',
            null,
            'SCALE_WEIGHT_OUTLIER',
            'warning',
            `وزن باسکول (${scaleW} kg) نسبت غیرعادی با وزن ناخالص (${gross} kg) دارد.`,
            `Scale weight (${scaleW} kg) is an outlier compared to gross weight (${gross} kg).`,
            scaleW,
            null,
          ),
        );
      }
    }

    if (
      height &&
      ((gross && compareDec(height, gross) === 0) || (net && compareDec(height, net) === 0)) &&
      compareDec(height, 500) > 0
    ) {
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          'height_mm',
          null,
          'WEIGHT_IN_HEIGHT_COLUMN',
          'warning',
          `مقدار ارتفاع (${height}) دقیقاً برابر وزن محموله است؛ احتمال ثبت اشتباه وزن در ستون ارتفاع وجود دارد.`,
          `Height value (${height}) matches shipment weight; check for misplaced weight.`,
          height,
          null,
        ),
      );
    }

    if (length && width && height) {
      const allTiny =
        compareDec(length, 30) < 0 && compareDec(width, 30) < 0 && compareDec(height, 30) < 0;
      const anyHuge =
        compareDec(length, 50_000) > 0 ||
        compareDec(width, 50_000) > 0 ||
        compareDec(height, 50_000) > 0;
      if (allTiny || anyHuge) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'length_mm',
            null,
            'DIMENSION_UNIT_CHECK',
            'warning',
            `ابعاد (${length}×${width}×${height}) مشکوک به ثبت با واحد غیر از میلی‌متر (مثلاً cm یا m) است.`,
            `Dimensions (${length}x${width}x${height}) may not be in mm.`,
            `${length}x${width}x${height}`,
            null,
          ),
        );
      }
    }
  }

  if (sheetType === 'detail') {
    const gross = normalized.gross_weight_kg as string | undefined | null;
    const net = normalized.net_weight_kg as string | undefined | null;
    if (gross && net && compareDec(gross, net) < 0) {
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          'gross_weight_kg',
          null,
          'GROSS_LESS_THAN_NET',
          'warning',
          `وزن ناخالص ردیف (${gross} kg) کمتر از وزن خالص (${net} kg) است.`,
          `Line gross weight (${gross} kg) is less than net weight (${net} kg).`,
          gross,
          null,
        ),
      );
    }

    // Split multi-line MIV (issue) and SMR (return) entries
    const legacyMivs: ParsedLegacyMivEntry[] = [];
    const mivNoRaw = typeof normalized.miv_no_raw === 'string' ? normalized.miv_no_raw : null;
    const mivDateRaw = typeof normalized.miv_date_raw === 'string' ? normalized.miv_date_raw : null;
    const mivQtyRaw = typeof normalized.qty_miv_raw === 'string' ? normalized.qty_miv_raw : null;

    if (mivNoRaw) {
      const split = splitMultilineMivEntries(mivNoRaw, mivDateRaw, mivQtyRaw, 'issue', datePivot);
      legacyMivs.push(...split.entries);
      if (split.totalQtyFromLines !== null && !normalized.qty_miv) {
        normalized.qty_miv = split.totalQtyFromLines;
      }
      if (split.unequalDateCounts) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'miv_no_raw',
            null,
            'MULTILINE_MIV_UNEQUAL_COUNTS',
            'warning',
            `تعداد شماره‌های حواله MIV (${split.entries.length}) با تعداد تاریخ‌های ثبت‌شده برابر نیست.`,
            `Multi-line MIV count (${split.entries.length}) does not match date line count.`,
            mivNoRaw,
            null,
          ),
        );
      } else if (split.isAggregated) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'miv_no_raw',
            null,
            'MULTILINE_MIV_SPLIT',
            'info_normalized',
            `سلول چندخطی MIV به ${split.entries.length} رکورد مستقل (تجمیع‌شده از فایل قدیمی) تفکیک شد.`,
            `Multi-line MIV cell split into ${split.entries.length} aggregated legacy entries.`,
            mivNoRaw,
            null,
          ),
        );
      }
      for (const err of split.dateErrors) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'miv_date_raw',
            null,
            'IMPOSSIBLE_DATE',
            'error',
            `تاریخ نامعتبر «${err.raw}» در خط ${err.lineIndex} ستون تاریخ MIV.`,
            `Invalid MIV date "${err.raw}" on line ${err.lineIndex}.`,
            err.raw,
            null,
          ),
        );
      }
    }

    const smrNoRaw = typeof normalized.smr_no_raw === 'string' ? normalized.smr_no_raw : null;
    const smrQtyRaw = typeof normalized.qty_smr_raw === 'string' ? normalized.qty_smr_raw : null;
    if (smrNoRaw) {
      const splitSmr = splitMultilineMivEntries(smrNoRaw, null, smrQtyRaw, 'return', datePivot);
      legacyMivs.push(...splitSmr.entries);
      if (splitSmr.totalQtyFromLines !== null && !normalized.qty_smr) {
        normalized.qty_smr = splitSmr.totalQtyFromLines;
      }
    }

    normalized._legacy_mivs = legacyMivs;

    const qtyRecv = normalized.qty_received as string | undefined | null;
    const qtyMiv = normalized.qty_miv as string | undefined | null;
    const qtyGcv = normalized.qty_gcv as string | undefined | null;

    if (qtyRecv && compareDec(qtyRecv, 0) > 0) {
      if (qtyMiv && compareDec(qtyMiv, qtyRecv) > 0) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'qty_miv',
            null,
            'DELIVERED_EXCEEDS_RECEIVED',
            'error',
            `مقدار حواله MIV (${qtyMiv}) از مقدار دریافتی (${qtyRecv}) بیشتر است. برای ثبت به عنوان مورد اختلاف، تأیید یا اصلاح لازم است.`,
            `Issued MIV qty (${qtyMiv}) exceeds received qty (${qtyRecv}).`,
            qtyMiv,
            qtyRecv,
          ),
        );
      }
      if (qtyGcv && compareDec(qtyGcv, qtyRecv) > 0) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'qty_gcv',
            null,
            'DELIVERED_EXCEEDS_RECEIVED',
            'error',
            `مقدار تحویلی GCV (${qtyGcv}) از مقدار دریافتی (${qtyRecv}) بیشتر است.`,
            `Delivered GCV qty (${qtyGcv}) exceeds received qty (${qtyRecv}).`,
            qtyGcv,
            qtyRecv,
          ),
        );
      }
    }

    if (normalized.is_spare_part === undefined) {
      normalized.is_spare_part = false;
    }
  }

  if (sheetType === 'freight_liquidity') {
    const reqNo = typeof normalized.request_no === 'string' ? normalized.request_no : '';
    if (reqNo && isOutOfSeriesLiquidityNo(reqNo)) {
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          'request_no',
          null,
          'OUT_OF_SERIES_LIQUIDITY_NO',
          'warning',
          `شماره نقدینگی «${reqNo}» خارج از الگوی استاندارد (LIQ-CODE-NNN) است.`,
          `Liquidity number "${reqNo}" is outside standard series (LIQ-CODE-NNN).`,
          reqNo,
          null,
        ),
      );
    }

    const shipRef = typeof normalized.shipment_no === 'string' ? normalized.shipment_no : '';
    if (shipRef && isFreeTextShipmentRef(shipRef)) {
      issues.push(
        makeIssue(
          sheetType,
          row.rowNumber,
          'shipment_no',
          null,
          'FREE_TEXT_SHIPMENT_REF',
          'info_normalized',
          `عطف محموله «${shipRef}» به صورت عدد کوتاه متنی ثبت شده است.`,
          `Short free-text shipment reference "${shipRef}" detected.`,
          shipRef,
          null,
        ),
      );
    }

    const freight = normalized.freight_amount_irr as string | undefined | null;
    const unloading = normalized.unloading_amount_irr as string | undefined | null;
    const total = normalized.total_amount_irr as string | undefined | null;
    if (freight && unloading && total) {
      const expected = roundTo(add(freight, unloading), IRR_SCALE);
      if (compareDec(expected, total) !== 0) {
        issues.push(
          makeIssue(
            sheetType,
            row.rowNumber,
            'total_amount_irr',
            null,
            'LIQUIDITY_TOTAL_MISMATCH',
            'warning',
            `جمع کل ثبت‌شده (${total}) با مجموع کرایه (${freight}) و تخلیه (${unloading}) برابر ${expected} نیست.`,
            `Total (${total}) does not equal freight (${freight}) + unloading (${unloading}) = ${expected}.`,
            total,
            expected,
          ),
        );
      }
    }
  }

  const keyParts = computeRowKeyParts(sheetType, normalized, rawJson, row.rowNumber);
  const baseKey = `${sheetType}|${keyParts.map((p) => normalizeCode(p)).join('|')}`;
  const occ = (hashCounters.get(baseKey) ?? 0) + 1;
  hashCounters.set(baseKey, occ);
  const rowHash = computeLegacyRowHash(sheetType, keyParts, occ);

  return finalizeRowDraft({
    sheet_type: sheetType,
    sheet_name: sheetName,
    source_row_no: row.rowNumber,
    row_hash: rowHash,
    status: 'valid',
    raw_json: rawJson,
    normalized_json: normalized,
    custom_fields: customFields,
    error_count: 0,
    warning_count: 0,
    info_count: 0,
    issues,
  });
}

function finalizeRowDraft(draft: ParsedStagingRowDraft): ParsedStagingRowDraft {
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const issue of draft.issues) {
    if (issue.severity === 'error') errorCount += 1;
    else if (issue.severity === 'warning') warningCount += 1;
    else infoCount += 1;
  }
  draft.error_count = errorCount;
  draft.warning_count = warningCount;
  draft.info_count = infoCount;
  draft.status = errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'valid';
  return draft;
}

function runCrossRowChecks(rows: ParsedStagingRowDraft[]): void {
  // 1. Detail duplicate packing/package/item/tag warning
  const seenDetailKeys = new Map<string, number>();
  // 2. General repeated identical shipment gross weight across multiple rows of same release/PL
  const generalWeightGroups = new Map<string, ParsedStagingRowDraft[]>();

  for (const row of rows) {
    if (row.sheet_type === 'detail') {
      const pl = normalizeCode(String(row.normalized_json.packing_list_no ?? ''));
      const pkg = normalizeCode(String(row.normalized_json.package_no ?? ''));
      const item = normalizeCode(String(row.normalized_json.item_no ?? ''));
      const tag = normalizeCode(String(row.normalized_json.tag_kks ?? ''));
      if (pl || pkg || tag) {
        const dupKey = `${pl}|${pkg}|${item}|${tag}`;
        const firstRowNo = seenDetailKeys.get(dupKey);
        if (firstRowNo !== undefined) {
          row.issues.push(
            makeIssue(
              'detail',
              row.source_row_no,
              'package_no',
              null,
              'DUPLICATE_PACKING_ITEM',
              'warning',
              `ترکیب پکینگ/نگله/آیتم/تگ با ردیف ${firstRowNo} تکراری است.`,
              `Duplicate packing/package/item/tag combination matching row ${firstRowNo}.`,
              dupKey,
              null,
            ),
          );
          finalizeRowDraft(row);
        } else {
          seenDetailKeys.set(dupKey, row.source_row_no);
        }
      }
    } else if (row.sheet_type === 'general') {
      const rel = normalizeCode(String(row.normalized_json.release_no ?? ''));
      const pl = normalizeCode(String(row.normalized_json.packing_list_no ?? ''));
      const gross = row.normalized_json.shipment_gross_weight_kg as string | null | undefined;
      if ((rel || pl) && gross && !isNegative(gross) && compareDec(gross, 0) > 0) {
        const grpKey = `${rel}|${pl}|${gross}`;
        const list = generalWeightGroups.get(grpKey);
        if (list) list.push(row);
        else generalWeightGroups.set(grpKey, [row]);
      }
    }
  }

  for (const group of generalWeightGroups.values()) {
    if (group.length < 2) continue;
    const gross = String(group[0]?.normalized_json.shipment_gross_weight_kg ?? '');
    for (let i = 1; i < group.length; i += 1) {
      const row = group[i];
      if (!row) continue;
      row.custom_fields._shipment_weight_shared = true;
      row.issues.push(
        makeIssue(
          'general',
          row.source_row_no,
          'shipment_gross_weight_kg',
          null,
          'REPEATED_SHIPMENT_WEIGHT',
          'warning',
          `وزن ناخالص محموله (${gross} kg) در ${group.length} ردیف همین ارسال تکرار شده است؛ برای جلوگیری از دوباره‌شماری فقط در سطح محموله محاسبه می‌شود.`,
          `Shipment gross weight (${gross} kg) repeated across ${group.length} rows of the same dispatch.`,
          gross,
          null,
        ),
      );
      finalizeRowDraft(row);
    }
  }
}

/**
 * Streams an `.xlsx` / `.xlsm` workbook using `ExcelJS.stream.xlsx.WorkbookReader`
 * with `sharedStrings: 'cache'`, `hyperlinks: 'ignore'`, `styles: 'ignore'`, `worksheets: 'emit'`.
 * Safe for 21K+ row workbooks on 4 GB RAM servers (never loads styles or full DOM into RAM).
 */
export async function parseLegacyWorkbook(
  input: Buffer | Readable | string,
  options: ParseWorkbookOptions = {},
): Promise<ParsedWorkbookResult> {
  const aliasLookup = buildAliasLookup(options.aliases);
  const datePivot = options.datePivot ?? options.profile?.options?.date_pivot ?? 50;
  const maxRowsPerSheet =
    options.maxRowsPerSheet ??
    options.profile?.options?.max_rows_per_sheet ??
    DEFAULT_MAX_ROWS_PER_SHEET;

  let tempPath: string | null = null;
  let streamInput: string | Readable;
  let meta: XlsxWorkbookMeta | null = null;

  try {
    if (typeof input === 'string') {
      meta = readXlsxWorkbookMeta(input);
      streamInput = input;
    } else if (Buffer.isBuffer(input)) {
      meta = readXlsxWorkbookMeta(input);
      tempPath = join(
        tmpdir(),
        `samaan-xlsx-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`,
      );
      writeFileSync(tempPath, input);
      streamInput = tempPath;
    } else {
      tempPath = join(
        tmpdir(),
        `samaan-xlsx-${Date.now()}-${Math.random().toString(36).slice(2)}.xlsx`,
      );
      await pipeline(input, createWriteStream(tempPath));
      meta = readXlsxWorkbookMeta(tempPath);
      streamInput = tempPath;
    }

    const reader = new ExcelJS.stream.xlsx.WorkbookReader(streamInput, {
      sharedStrings: 'cache',
      hyperlinks: 'ignore',
      styles: 'ignore',
      worksheets: 'emit',
      entries: 'ignore',
    }) as unknown as RuntimeWorkbookReader;

    // Guard against ExcelJS 4.4.0 WorkbookReader + unzipper races on Node v26:
    // - Always initialize `model`, `workbookRels`, and `properties` from the ZIP Central Directory.
    // - When exact ZIP entry spans are available, feed `sharedStrings.xml` and each worksheet XML
    //   into `WorkbookReader._parseSharedStrings` / `_parseWorksheet` via deterministic pull-based
    //   `fs.createReadStream` + `zlib.createInflateRaw` (O(1) RAM, zero unzipper dropped chunks,
    //   supports STORE & DEFLATE). Falls back to `for await (const ws of reader)` otherwise.
    reader.model = { sheets: meta?.sheets ?? [] };
    if (meta && meta.rels.length > 0) {
      reader.workbookRels = [...meta.rels];
    }
    if (!reader.properties) {
      reader.properties = { model: { date1904: false } };
    }
    const origParseWorkbook = reader._parseWorkbook?.bind(reader);
    if (origParseWorkbook) {
      reader._parseWorkbook = async (entry: unknown) => {
        await origParseWorkbook(entry);
        if (
          !reader.model ||
          !Array.isArray(reader.model.sheets) ||
          reader.model.sheets.length === 0
        ) {
          reader.model = { sheets: meta?.sheets ?? [] };
        }
      };
    }

    const allRows: ParsedStagingRowDraft[] = [];
    const ignoredSheets: string[] = [];
    const detectedSheets: ImportSheetType[] = [];
    const sheetLayouts = new Map<
      ImportSheetType,
      { sheetName: string; layout: ResolvedHeaderLayout }
    >();
    const hashCounters = new Map<string, number>();

    const consumeWorksheet = async (ws: RuntimeWorksheetReader, explicitName?: string) => {
      const sheetName = explicitName?.trim() || resolveWorksheetName(reader, ws, meta);
      const sheetType = matchSheetType(sheetName, options.profile);

      if (!sheetType || sheetLayouts.has(sheetType)) {
        ignoredSheets.push(sheetName);
        for await (const _ignoredRow of ws) {
          // intentionally drained
        }
        return;
      }

      const def = SHEET_DEFINITIONS[sheetType];
      const probeBuffer: RawRowSnapshot[] = [];
      let resolvedLayout: ResolvedHeaderLayout | null = null;
      let seenRowCounter = 0;
      let parsedCount = 0;

      const flushProbeBuffer = () => {
        if (resolvedLayout || probeBuffer.length === 0) return;
        resolvedLayout = detectHeaderLayout(probeBuffer, def, options.profile);
        if (!resolvedLayout) return;
        sheetLayouts.set(sheetType, { sheetName, layout: resolvedLayout });
        detectedSheets.push(sheetType);
        for (const buffered of probeBuffer) {
          if (buffered.rowNumber <= resolvedLayout.dataStartAfterRow) continue;
          if (parsedCount >= maxRowsPerSheet) break;
          const parsed = parseSingleDataRow(
            sheetType,
            sheetName,
            buffered,
            resolvedLayout,
            aliasLookup,
            datePivot,
            hashCounters,
          );
          if (parsed) {
            allRows.push(parsed);
            parsedCount += 1;
          }
        }
        probeBuffer.length = 0;
      };

      for await (const row of ws) {
        seenRowCounter += 1;
        const snap = snapshotRow(row, seenRowCounter);
        if (!snap) continue;

        if (!resolvedLayout) {
          probeBuffer.push(snap);
          if (probeBuffer.length >= HEADER_PROBE_LIMIT) {
            flushProbeBuffer();
          }
          continue;
        }

        if (parsedCount >= maxRowsPerSheet) {
          continue;
        }

        const parsed = parseSingleDataRow(
          sheetType,
          sheetName,
          snap,
          resolvedLayout,
          aliasLookup,
          datePivot,
          hashCounters,
        );
        if (parsed) {
          allRows.push(parsed);
          parsedCount += 1;
        }
      }

      if (!resolvedLayout && probeBuffer.length > 0) {
        flushProbeBuffer();
      }
    };

    const filePath = typeof streamInput === 'string' ? streamInput : null;
    if (
      filePath &&
      meta &&
      meta.sheets.length > 0 &&
      typeof reader._parseWorksheet === 'function' &&
      typeof reader._parseSharedStrings === 'function'
    ) {
      const ssSpan = meta.entriesByLowerName.get('xl/sharedstrings.xml');
      if (ssSpan) {
        const ssStream = openXlsxEntryStream(filePath, ssSpan);
        if (ssStream) {
          for await (const _entry of reader._parseSharedStrings(ssStream)) {
            // sharedStrings cached inside reader.sharedStrings
          }
        }
      }

      for (const sheetMeta of meta.sheets) {
        const trimmedName = sheetMeta.name.trim();
        const sheetType = matchSheetType(trimmedName, options.profile);
        if (!sheetType || sheetLayouts.has(sheetType)) {
          ignoredSheets.push(trimmedName);
          continue;
        }
        const span = sheetMeta.zipPath ? meta.entriesByLowerName.get(sheetMeta.zipPath) : undefined;
        if (!span) continue;
        const wsStream = openXlsxEntryStream(filePath, span);
        if (!wsStream) continue;
        for (const evt of reader._parseWorksheet(wsStream, sheetMeta.sheetNo ?? sheetMeta.id)) {
          if (evt.eventType === 'worksheet') {
            await consumeWorksheet(evt.value, trimmedName);
          }
        }
      }
    } else {
      for await (const ws of reader) {
        await consumeWorksheet(ws);
      }
    }

    runCrossRowChecks(allRows);

    const sheetSummaries: ImportSheetSummary[] = [];
    for (const sheetType of detectedSheets) {
      const meta = sheetLayouts.get(sheetType);
      if (!meta) continue;
      const sheetRows = allRows.filter((r) => r.sheet_type === sheetType);
      let validRows = 0;
      let warningRows = 0;
      let errorRows = 0;
      let errorCount = 0;
      let warningCount = 0;
      let infoCount = 0;
      for (const r of sheetRows) {
        if (r.status === 'error') errorRows += 1;
        else if (r.status === 'warning') warningRows += 1;
        else validRows += 1;
        errorCount += r.error_count;
        warningCount += r.warning_count;
        infoCount += r.info_count;
      }
      sheetSummaries.push({
        sheet_type: sheetType,
        sheet_name: meta.sheetName,
        header_rows: meta.layout.headerRowCount,
        total_rows: sheetRows.length,
        valid_rows: validRows,
        warning_rows: warningRows,
        error_rows: errorRows,
        skipped_rows: 0,
        error_count: errorCount,
        warning_count: warningCount,
        info_count: infoCount,
        unmapped_columns: meta.layout.unmappedColumns,
        mapped_columns: meta.layout.mappedColumns,
      });
    }

    let totalErrors = 0;
    let totalWarnings = 0;
    let totalInfo = 0;
    for (const s of sheetSummaries) {
      totalErrors += s.error_count;
      totalWarnings += s.warning_count;
      totalInfo += s.info_count;
    }

    const detectedSet = new Set(detectedSheets);
    const missingSheets = IMPORT_SHEET_TYPES.filter((t) => !detectedSet.has(t));

    return {
      summary: {
        total_rows: allRows.length,
        error_count: totalErrors,
        warning_count: totalWarnings,
        info_count: totalInfo,
        sheets: sheetSummaries,
        ignored_sheets: ignoredSheets,
        missing_sheets: missingSheets,
      },
      rows: allRows,
      ignored_sheets: ignoredSheets,
      detected_sheets: detectedSheets,
    };
  } finally {
    if (tempPath) {
      try {
        unlinkSync(tempPath);
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
}
