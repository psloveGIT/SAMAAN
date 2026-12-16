import { PassThrough } from 'node:stream';
import {
  DIM_MM_SCALE,
  IMPORT_SHEET_TYPES,
  type ImportSheetType,
  IRR_SCALE,
  QTY_SCALE,
  WEIGHT_SCALE,
} from '@samaan/shared';
import ExcelJS from 'exceljs';
import { decimalToExcelNumber, isoToLegacyJalali } from './normalizers.js';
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

function formatExportCellValue(
  spec: ColumnSpec,
  record: Record<string, unknown>,
  rowIdx: number,
  includeFinancials: boolean,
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
  if (raw === null || raw === undefined || raw === '') return null;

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
    default:
      return String(raw);
  }
}

function numFmtForKind(kind: ColumnSpec['kind']): string | undefined {
  switch (kind) {
    case 'money_irr':
    case 'integer':
      return '#,##0';
    case 'qty':
    case 'weight':
      return '#,##0.###';
    case 'dim_mm':
      return '#,##0.#';
    default:
      return undefined;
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

  ws.columns = def.columns.map((c) => {
    const fmt = numFmtForKind(c.kind);
    return {
      key: c.field,
      width: c.width ?? 16,
      ...(fmt ? { style: { numFmt: fmt } } : {}),
    };
  });

  if (hasTwoRowHeader) {
    const groupRowValues = def.columns.map((c) => c.groupFa ?? c.labelFa);
    const subRowValues = def.columns.map((c) => (c.groupFa ? c.labelFa : ''));

    const r1 = ws.addRow(groupRowValues);
    const r2 = ws.addRow(subRowValues);
    r1.height = 24;
    r2.height = 28;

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
    headerRow.height = 28;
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
    const values = def.columns.map((c) => formatExportCellValue(c, record, idx, includeFinancials));
    const dataRow = ws.addRow(values);
    for (let i = 0; i < def.columns.length; i += 1) {
      const spec = def.columns[i];
      if (!spec) continue;
      if (spec.kind === 'multiline') {
        dataRow.getCell(i + 1).alignment = { wrapText: true, vertical: 'top' };
      } else {
        const fmt = numFmtForKind(spec.kind);
        if (fmt) {
          dataRow.getCell(i + 1).numFmt = fmt;
        }
      }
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
