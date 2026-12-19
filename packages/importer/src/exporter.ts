import { PassThrough } from 'node:stream';
import {
  add,
  DIM_MM_SCALE,
  IMPORT_SHEET_TYPES,
  type ImportSheetType,
  IRR_SCALE,
  QTY_SCALE,
  roundTo,
  WEIGHT_SCALE,
} from '@samaan/shared';
import ExcelJS from 'exceljs';
import {
  decimalToExcelNumber,
  isoToLegacyJalali,
  looksLikeDate,
  normalizeStatus,
  parseLegacyDecimal,
  parseMultiJalaliDates,
} from './normalizers.js';
import { type ColumnSpec, colToLetter, SHEET_DEFINITIONS } from './schema.js';

export interface InTransitExportRow {
  source_row_no?: number | null;
  release_no?: string | null;
  release_date?: string | null;
  supplier_name?: string | null;
  dispatch_origin?: string | null;
  packing_list_no?: string | null;
  package_no?: string | null;
  description?: string | null;
  system_name?: string | null;
  subsystem_name?: string | null;
  unit_code?: string | null;
  carrier_name?: string | null;
  waybill_no?: string | null;
  vehicle_plate?: string | null;
  freight_amount_irr?: string | null;
  status?: string | null;
  custom_fields?: Record<string, unknown> | null;
}

export interface GeneralExportRow {
  source_row_no?: number | null;
  arrival_date?: string | null;
  release_no?: string | null;
  arrival_notice_no?: string | null;
  is_hand_carry?: boolean | null;
  supplier_name?: string | null;
  packing_list_no?: string | null;
  package_count?: number | null;
  packaging_type?: string | null;
  shipment_gross_weight_kg?: string | null;
  shipment_net_weight_kg?: string | null;
  scale_weight_kg?: string | null;
  length_mm?: string | null;
  width_mm?: string | null;
  height_mm?: string | null;
  strategy_doc_no?: string | null;
  invoice_no?: string | null;
  remarks?: string | null;
  custom_fields?: Record<string, unknown> | null;
}

export interface DetailExportRow {
  source_row_no?: number | null;
  unit_code?: string | null;
  system_name?: string | null;
  subsystem_name?: string | null;
  supplier_name?: string | null;
  dispatch_origin?: string | null;
  release_no?: string | null;
  arrival_notice_no?: string | null;
  arrival_date?: string | null;
  packing_list_no?: string | null;
  package_no?: string | null;
  item_no?: string | null;
  description_en?: string | null;
  description_fa?: string | null;
  technical_info?: string | null;
  tag_kks?: string | null;
  material_code?: string | null;
  drawing_no?: string | null;
  is_spare_part?: boolean | null;
  location_code?: string | null;
  storage_class?: string | null;
  heat_batch_no?: string | null;
  expiry_date?: string | null;
  net_weight_kg?: string | null;
  gross_weight_kg?: string | null;
  uom?: string | null;
  qty_packing_list?: string | null;
  qty_received?: string | null;
  qty_damaged?: string | null;
  opi_status?: string | null;
  opi_no?: string | null;
  opi_date?: string | null;
  mer_status?: string | null;
  mer_no?: string | null;
  contractor_name?: string | null;
  gcv_no?: string | null;
  gcv_date?: string | null;
  qty_gcv?: string | null;
  miv_no_raw?: string | null;
  miv_date_raw?: string | null;
  qty_miv?: string | null;
  smr_no_raw?: string | null;
  qty_smr?: string | null;
  smr_contractor_status?: string | null;
  smr_org_status?: string | null;
  smr_condition_grade?: string | null;
  bmr_no?: string | null;
  balance_status?: string | null;
  remarks?: string | null;
  ledger_balances?: Record<string, string> | null;
  custom_fields?: Record<string, unknown> | null;
}

export interface FreightLiquidityExportRow {
  source_row_no?: number | null;
  request_no?: string | null;
  request_date?: string | null;
  shipment_no?: string | null;
  payee_name?: string | null;
  freight_amount_irr?: string | null;
  unloading_amount_irr?: string | null;
  total_amount_irr?: string | null;
  settlement_date?: string | null;
  remarks?: string | null;
  custom_fields?: Record<string, unknown> | null;
}

export interface LegacyWorkbookExportData {
  in_transit: readonly InTransitExportRow[];
  general: readonly GeneralExportRow[];
  detail: readonly DetailExportRow[];
  freight_liquidity: readonly FreightLiquidityExportRow[];
}

export interface ExportLegacyWorkbookOptions {
  includeFinancials: boolean;
  sheets?: readonly ImportSheetType[];
  creator?: string;
}

const GROUP_HEADER_FILL: ExcelJS.FillPattern = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F2942' },
};

const SUB_HEADER_FILL: ExcelJS.FillPattern = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E3A5F' },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: 'Tahoma',
  size: 10,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF94A3B8' } },
  bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
  left: { style: 'thin', color: { argb: 'FF94A3B8' } },
  right: { style: 'thin', color: { argb: 'FF94A3B8' } },
};

const IN_TRANSIT_STATUS_FA: Readonly<Record<string, string>> = {
  IN_TRANSIT: 'در راه',
  ARRIVED: 'رسیده',
  PLANNED: 'برنامه‌ریزی‌شده',
  CANCELLED: 'لغوشده',
};

const NUMERIC_CUSTOM_QTY_FIELDS: ReadonlySet<string> = new Set([
  'cf_shortage_qty',
  'cf_overage_qty',
  'cf_smr_contractor_qty',
  'cf_miv_mapna_return_qty',
  'cf_mapna_stock',
  'cf_contractor_stock',
]);

function formatMultilineLegacyDates(raw: string): string {
  const out: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const res = parseMultiJalaliDates(trimmed);
    if (res.ok) {
      for (const d of res.dates) {
        out.push(d.jalali);
      }
    } else {
      out.push(trimmed);
    }
  }
  return out.join('\n');
}

function sumLedgerBuckets(
  balances: Record<string, string>,
  owner: 'org' | 'contractor',
): number | null {
  const keys = [`${owner}_unopened`, `${owner}_good`, `${owner}_quarantine`];
  let total = '0';
  for (const k of keys) {
    const v = balances[k];
    if (v !== undefined) total = add(total, v);
  }
  return decimalToExcelNumber(roundTo(total, QTY_SCALE), QTY_SCALE);
}

function formatExportCellValue(
  spec: ColumnSpec,
  record: Record<string, unknown>,
  rowIdx: number,
  includeFinancials: boolean,
  sheetType: ImportSheetType,
): ExcelJS.CellValue {
  if (spec.kind === 'row_no') {
    return rowIdx + 1;
  }
  if (spec.financial && !includeFinancials) {
    return null;
  }

  const customFields =
    record.custom_fields && typeof record.custom_fields === 'object'
      ? (record.custom_fields as Record<string, unknown>)
      : null;
  const raw = spec.customKey ? customFields?.[spec.customKey] : record[spec.field];

  if (spec.field === 'cf_mapna_stock' || spec.field === 'cf_contractor_stock') {
    if (raw !== null && raw !== undefined && raw !== '') {
      if (typeof raw === 'number') return decimalToExcelNumber(raw, QTY_SCALE);
      const parsed = parseLegacyDecimal(String(raw).trim(), QTY_SCALE);
      if (parsed.ok && parsed.value !== null) {
        return decimalToExcelNumber(parsed.value, QTY_SCALE);
      }
      return String(raw);
    }
    const balances = record.ledger_balances;
    if (balances && typeof balances === 'object') {
      return sumLedgerBuckets(
        balances as Record<string, string>,
        spec.field === 'cf_mapna_stock' ? 'org' : 'contractor',
      );
    }
    return null;
  }

  if (
    NUMERIC_CUSTOM_QTY_FIELDS.has(spec.field) &&
    raw !== null &&
    raw !== undefined &&
    raw !== ''
  ) {
    if (typeof raw === 'number') return decimalToExcelNumber(raw, QTY_SCALE);
    if (typeof raw === 'string' && !raw.includes('\n')) {
      const parsed = parseLegacyDecimal(raw.trim(), QTY_SCALE);
      if (parsed.ok && parsed.value !== null) {
        return decimalToExcelNumber(parsed.value, QTY_SCALE);
      }
    }
  }

  const multiDatesMap = customFields?._multi_dates as
    | Record<string, Array<{ iso?: string; jalali?: string }>>
    | undefined;
  const dateKey = spec.customKey ?? spec.field;
  const multiDates = multiDatesMap?.[dateKey];

  if (
    Array.isArray(multiDates) &&
    multiDates.length >= 2 &&
    (spec.kind === 'date' || spec.customKey?.includes('تاریخ'))
  ) {
    const formatted = multiDates
      .map((d) => d.jalali || (d.iso ? isoToLegacyJalali(d.iso) : null) || d.iso || '')
      .filter(Boolean);
    if (formatted.length > 0) {
      return formatted.join('\n');
    }
  }

  if (raw === null || raw === undefined || raw === '') return null;

  if (
    spec.kind === 'multiline' &&
    (spec.field === 'miv_date_raw' || spec.customKey?.includes('تاریخ'))
  ) {
    return formatMultilineLegacyDates(String(raw));
  }

  switch (spec.kind) {
    case 'date':
      return isoToLegacyJalali(String(raw));
    case 'qty':
      return decimalToExcelNumber(raw as string | number, QTY_SCALE);
    case 'weight':
      return decimalToExcelNumber(raw as string | number, WEIGHT_SCALE);
    case 'dim_mm':
      return decimalToExcelNumber(raw as string | number, DIM_MM_SCALE);
    case 'money_irr':
      return decimalToExcelNumber(raw as string | number, IRR_SCALE);
    case 'integer': {
      const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
      return Number.isFinite(n) ? Math.trunc(n) : null;
    }
    case 'boolean':
      return raw === true ? 'بله' : 'خیر';
    case 'status': {
      const text = String(raw);
      if (sheetType === 'in_transit') {
        const canonical = normalizeStatus(text).value;
        return IN_TRANSIT_STATUS_FA[canonical] ?? text;
      }
      return looksLikeDate(text) ? text : normalizeStatus(text).value;
    }
    default:
      return String(raw);
  }
}

function numFmtForCellValue(spec: ColumnSpec, value: ExcelJS.CellValue): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (spec.kind === 'money_irr' || spec.kind === 'integer' || spec.kind === 'row_no') {
    return '#,##0';
  }
  if (
    spec.kind === 'qty' ||
    spec.kind === 'weight' ||
    spec.kind === 'dim_mm' ||
    NUMERIC_CUSTOM_QTY_FIELDS.has(spec.field)
  ) {
    if (Number.isInteger(value)) return '#,##0';
    return spec.kind === 'dim_mm' ? '#,##0.#' : '#,##0.###';
  }
  return undefined;
}

function alignmentForSpec(spec: ColumnSpec, value?: ExcelJS.CellValue): Partial<ExcelJS.Alignment> {
  const hasNewline = typeof value === 'string' && value.includes('\n');
  switch (spec.kind) {
    case 'multiline':
      return { vertical: 'middle', horizontal: 'center', wrapText: true };
    case 'row_no':
    case 'code':
    case 'date':
    case 'uom':
    case 'unit':
    case 'status':
    case 'storage_class':
    case 'boolean':
      return hasNewline
        ? { vertical: 'middle', horizontal: 'center', wrapText: true }
        : { vertical: 'middle', horizontal: 'center' };
    case 'money_irr':
    case 'integer':
    case 'qty':
    case 'weight':
    case 'dim_mm':
      return { vertical: 'middle', horizontal: 'right', indent: 1 };
    default:
      if (NUMERIC_CUSTOM_QTY_FIELDS.has(spec.field)) {
        return { vertical: 'middle', horizontal: 'right', indent: 1 };
      }
      return {
        vertical: 'middle',
        horizontal: 'right',
        indent: 1,
        wrapText: hasNewline || spec.field.includes('description') || spec.field === 'remarks',
      };
  }
}

function writeSheet(
  workbook: ExcelJS.stream.xlsx.WorkbookWriter,
  sheetType: ImportSheetType,
  rows: readonly Record<string, unknown>[],
  includeFinancials: boolean,
): void {
  const def = SHEET_DEFINITIONS[sheetType];
  const hasTwoRowHeader = def.columns.some((c) => Boolean(c.groupFa));

  const ws = workbook.addWorksheet(def.canonicalName, {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: hasTwoRowHeader ? 2 : 1 }],
    properties: { defaultRowHeight: 20 },
  });

  ws.columns = def.columns.map((c) => ({
    key: c.field,
    width: c.width ?? 16,
  }));

  if (hasTwoRowHeader) {
    const groupRowValues = def.columns.map((c) => c.groupFa ?? c.labelFa);
    const subRowValues = def.columns.map((c) => (c.groupFa ? c.labelFa : ''));

    const r1 = ws.addRow(groupRowValues);
    const r2 = ws.addRow(subRowValues);
    r1.height = 26;
    r2.height = 30;

    for (let i = 1; i <= def.columns.length; i += 1) {
      const c1 = r1.getCell(i);
      c1.fill = GROUP_HEADER_FILL;
      c1.font = HEADER_FONT;
      c1.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c1.border = HEADER_BORDER;

      const c2 = r2.getCell(i);
      c2.fill = SUB_HEADER_FILL;
      c2.font = HEADER_FONT;
      c2.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c2.border = HEADER_BORDER;
    }

    // Merge contiguous group header spans horizontally and ungrouped standalone headers vertically
    let spanStart = 1;
    for (let i = 2; i <= def.columns.length + 1; i += 1) {
      const prevGroup = def.columns[spanStart - 1]?.groupFa ?? '';
      const currGroup = i <= def.columns.length ? (def.columns[i - 1]?.groupFa ?? '') : '';
      if (currGroup !== prevGroup || !prevGroup) {
        const spanEnd = i - 1;
        if (prevGroup && spanEnd > spanStart) {
          ws.mergeCells(`${colToLetter(spanStart)}1:${colToLetter(spanEnd)}1`);
        } else if (!prevGroup) {
          ws.mergeCells(`${colToLetter(spanStart)}1:${colToLetter(spanStart)}2`);
        }
        spanStart = i;
      }
    }

    r1.commit();
    r2.commit();
  } else {
    const headerRow = ws.addRow(def.columns.map((c) => c.labelFa));
    headerRow.height = 30;
    for (let i = 1; i <= def.columns.length; i += 1) {
      const cell = headerRow.getCell(i);
      cell.fill = SUB_HEADER_FILL;
      cell.font = HEADER_FONT;
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = HEADER_BORDER;
    }
    headerRow.commit();
  }

  for (let idx = 0; idx < rows.length; idx += 1) {
    const record = rows[idx];
    if (!record) continue;
    const values = def.columns.map((c) =>
      formatExportCellValue(c, record, idx, includeFinancials, sheetType),
    );
    const dataRow = ws.addRow(values);
    const maxLines = values.reduce<number>(
      (m, v) => (typeof v === 'string' && v.includes('\n') ? Math.max(m, v.split('\n').length) : m),
      1,
    );
    dataRow.height = maxLines > 1 ? Math.max(24, maxLines * 17 + 8) : 22;
    for (let i = 0; i < def.columns.length; i += 1) {
      const spec = def.columns[i];
      const val = values[i];
      if (!spec || val === null || val === undefined) continue;
      const cell = dataRow.getCell(i + 1);
      cell.font = { name: 'Tahoma', size: 10 };
      cell.alignment = alignmentForSpec(spec, val);
      const fmt = numFmtForCellValue(spec, val);
      if (fmt) cell.numFmt = fmt;
    }
    dataRow.commit();
  }

  ws.commit();
}

/**
 * Streams a downloadable `.xlsx` workbook matching the exact 4 legacy sheets
 * (`در راه`, `جنرال`, `دیتیل`, `نقدینگی حمل`) with RTL sheet views, real Excel-summable
 * numeric cells, Jalali dates, and strict server-side financial redaction when
 * `includeFinancials === false`.
 */
export async function exportLegacyWorkbook(
  data: LegacyWorkbookExportData,
  options: ExportLegacyWorkbookOptions,
): Promise<Buffer> {
  const selectedSheets: readonly ImportSheetType[] =
    options.sheets && options.sheets.length > 0 ? options.sheets : IMPORT_SHEET_TYPES;

  const passThrough = new PassThrough();
  const chunks: Buffer[] = [];
  const collectPromise = new Promise<Buffer>((resolve, reject) => {
    passThrough.on('data', (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    passThrough.on('end', () => resolve(Buffer.concat(chunks)));
    passThrough.on('error', reject);
  });

  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: passThrough,
    useStyles: true,
    useSharedStrings: false,
  });
  workbook.creator = options.creator ?? 'SAMAAN v6.2';
  workbook.created = new Date();
  workbook.modified = new Date();

  for (const sheetType of selectedSheets) {
    const rows = data[sheetType] as readonly Record<string, unknown>[];
    writeSheet(workbook, sheetType, rows, options.includeFinancials);
  }

  await workbook.commit();
  return collectPromise;
}
