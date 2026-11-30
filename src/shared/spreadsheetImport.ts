import * as XLSX from 'xlsx';
import { parseCsvMatrix } from './csvParser.ts';

export interface StructuredSheetPayload {
  sheetName: string;
  sectionHint?: string;
  records: Record<string, unknown>[];
}

export interface SpreadsheetParseProgress {
  phase: 'reading' | 'parsing_workbook' | 'extracting_sheet';
  sheetIndex: number;
  totalSheets: number;
  sheetName?: string;
}

export interface ParsedSpreadsheetFile {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, string[][]>;
  sheetFormulas?: Record<string, Record<string, string>>;
  structuredSheets?: Record<string, StructuredSheetPayload>;
  defaultSheet: string;
}

const KNOWN_JSON_SECTION_KEYS: Array<{ key: string; sheetLabel: string; hint: string }> = [
  { key: 'transit', sheetLabel: 'در راه', hint: 'transit' },
  { key: 'general', sheetLabel: 'ثبت کلی', hint: 'general' },
  { key: 'detailed', sheetLabel: 'ثبت جزئیات', hint: 'detailed' },
  { key: 'siteEntryMinutes', sheetLabel: 'صورتجلسه ورود کالا', hint: 'siteEntryMinutes' },
  { key: 'opiInvitations', sheetLabel: 'دعوتنامه بازرسی', hint: 'opiInvitations' },
  { key: 'opiMinutes', sheetLabel: 'صورتجلسه گشایش و بازرسی', hint: 'opiMinutes' },
  { key: 'osdrReports', sheetLabel: 'گزارش کسری و مغایرت', hint: 'osdrReports' },
  { key: 'gcvDocuments', sheetLabel: 'رسید مصرف مستقیم کالا', hint: 'gcvDocuments' },
  { key: 'mivDocuments', sheetLabel: 'حواله انبار و فرم ارجاع', hint: 'mivDocuments' },
  { key: 'substitutions', sheetLabel: 'فرم جایگزینی تجهیزات', hint: 'substitutions' },
  { key: 'materialEstimates', sheetLabel: 'برآورد تجهیزات', hint: 'materialEstimates' },
  { key: 'materialBalance', sheetLabel: 'گزارش موازنه و کنترل مصرف مواد', hint: 'materialBalance' },
  { key: 'periodicInspections', sheetLabel: 'بازدید ادواری انبار', hint: 'periodicInspections' },
  { key: 'stocktake', sheetLabel: 'انبارگردانی', hint: 'stocktake' },
  { key: 'customFormSubmissions', sheetLabel: 'فرم‌های اختصاصی کارفرما', hint: 'customFormSubmissions' },
];

function cellToString(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'string') return cell.trim();
  if (typeof cell === 'number' || typeof cell === 'boolean') return String(cell);
  if (cell instanceof Date) {
    return cell.toISOString().slice(0, 10);
  }
  if (Array.isArray(cell)) {
    return cell
      .map((item) => (item && typeof item === 'object' ? JSON.stringify(item) : String(item ?? '')))
      .filter(Boolean)
      .join(' | ');
  }
  if (typeof cell === 'object') {
    try {
      return JSON.stringify(cell);
    } catch {
      return String(cell);
    }
  }
  return String(cell).trim();
}

export function jsonRecordsToMatrix(records: Record<string, unknown>[]): string[][] {
  if (!Array.isArray(records) || records.length === 0) return [];
  const headerSet = new Set<string>();
  for (const row of records) {
    if (row && typeof row === 'object') {
      for (const k of Object.keys(row)) headerSet.add(k);
    }
  }
  const headers = Array.from(headerSet);
  const matrix: string[][] = [headers];
  for (const row of records) {
    matrix.push(headers.map((h) => cellToString(row?.[h])));
  }
  return matrix;
}

/**
 * Extracts a sparse map of formula strings (e.g. "=2+3+5" or "=SUM(2,3,5)") indexed by
 * `${cleanedRowIdx}:${colIdx}` aligned with the non-empty cleaned matrix rows.
 *
 * Uses a sparse scan over actual worksheet cell keys (only decoding addresses for cells
 * that actually carry a formula `.f`), avoiding O(rows * cols) `encode_cell` calls on
 * 20,000+ row spreadsheets.
 */
export function extractSheetFormulas(
  ws: XLSX.WorkSheet,
  aoa: unknown[][],
): { cleaned: string[][]; formulas: Record<string, string> } {
  const cleaned: string[][] = [];
  const formulas: Record<string, string> = {};
  const ref = ws['!ref'];
  const range = ref ? XLSX.utils.decode_range(ref) : null;
  const startRow = range ? range.s.r : 0;
  const startCol = range ? range.s.c : 0;

  // Map absolute worksheet row index -> cleaned matrix row index for O(1) formula alignment
  const sheetRowToCleaned = new Map<number, number>();

  for (let rawRowIdx = 0; rawRowIdx < aoa.length; rawRowIdx += 1) {
    const rawRow = aoa[rawRowIdx];
    if (!Array.isArray(rawRow) || rawRow.length === 0) continue;

    let hasContent = false;
    const strRow = new Array<string>(rawRow.length);
    for (let c = 0; c < rawRow.length; c += 1) {
      const val = cellToString(rawRow[c]);
      strRow[c] = val;
      if (val !== '') hasContent = true;
    }
    if (!hasContent) continue;

    const cleanedRowIdx = cleaned.length;
    cleaned.push(strRow);
    sheetRowToCleaned.set(startRow + rawRowIdx, cleanedRowIdx);
  }

  if (range && cleaned.length > 0) {
    const keys = Object.keys(ws);
    for (let i = 0; i < keys.length; i += 1) {
      const addr = keys[i];
      if (!addr || addr.charCodeAt(0) === 33 /* '!' */) continue;
      const cell = ws[addr] as XLSX.CellObject | undefined;
      if (!cell || typeof cell.f !== 'string') continue;
      const fStr = cell.f.trim();
      if (!fStr) continue;
      if (!fStr.includes('+') && !/sum\s*\(/i.test(fStr)) continue;

      const decoded = XLSX.utils.decode_cell(addr);
      const cleanedRowIdx = sheetRowToCleaned.get(decoded.r);
      if (cleanedRowIdx === undefined) continue;
      const colIdx = decoded.c - startCol;
      if (colIdx < 0) continue;
      formulas[`${cleanedRowIdx}:${colIdx}`] = fStr.startsWith('=') ? fStr : `=${fStr}`;
    }
  }

  return { cleaned, formulas };
}

/**
 * Pure synchronous workbook parser suitable for running inside a Web Worker (zero UI blocking)
 * or Node.js unit tests.
 */
export function parseWorkbookArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  onProgress?: (progress: SpreadsheetParseProgress) => void,
): ParsedSpreadsheetFile {
  onProgress?.({ phase: 'parsing_workbook', sheetIndex: 0, totalSheets: 0 });
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: true,
    cellFormula: true,
    cellStyles: false,
    cellHTML: false,
    cellNF: false,
  });
  const sheets: Record<string, string[][]> = {};
  const sheetFormulas: Record<string, Record<string, string>> = {};
  const totalSheets = workbook.SheetNames.length;

  for (let i = 0; i < totalSheets; i += 1) {
    const sheetName = workbook.SheetNames[i];
    onProgress?.({
      phase: 'extracting_sheet',
      sheetIndex: i + 1,
      totalSheets,
      sheetName,
    });
    const ws = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: false,
      defval: '',
    });
    const { cleaned, formulas } = extractSheetFormulas(ws, aoa);
    sheets[sheetName] = cleaned;
    if (Object.keys(formulas).length > 0) {
      sheetFormulas[sheetName] = formulas;
    }
    // Release parsed worksheet object promptly to lower peak memory on large multi-sheet workbooks
    delete workbook.Sheets[sheetName];
  }

  const defaultSheet = workbook.SheetNames[0] || 'Sheet1';
  return {
    fileName,
    sheetNames: workbook.SheetNames,
    sheets,
    sheetFormulas: Object.keys(sheetFormulas).length > 0 ? sheetFormulas : undefined,
    defaultSheet,
  };
}

async function parseWorkbookInWorker(
  buffer: ArrayBuffer,
  fileName: string,
  onProgress?: (progress: SpreadsheetParseProgress) => void,
): Promise<ParsedSpreadsheetFile | null> {
  if (typeof Worker === 'undefined') return null;

  return new Promise<ParsedSpreadsheetFile | null>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../lib/spreadsheetWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(null);
      return;
    }

    let settled = false;
    const cleanup = () => {
      try {
        worker.terminate();
      } catch {
        // Ignore termination errors
      }
    };

    worker.onmessage = (
      event: MessageEvent<
        | { type: 'progress'; progress: SpreadsheetParseProgress }
        | { type: 'done'; result: ParsedSpreadsheetFile }
        | { type: 'error'; message: string }
      >,
    ) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'progress') {
        onProgress?.(msg.progress);
      } else if (msg.type === 'done') {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(msg.result);
      } else if (msg.type === 'error') {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(msg.message || 'Failed to parse workbook'));
      }
    };

    worker.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      // Fall back gracefully to main-thread chunked parsing if worker fails to boot
      resolve(null);
    };

    try {
      // Pass a copy/transferable buffer so fallback can still use original if worker fails to start
      const copy = buffer.slice(0);
      worker.postMessage({ type: 'parse_workbook', fileName, buffer: copy }, [copy]);
    } catch {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(null);
      }
    }
  });
}

/**
 * Parses Excel (.xlsx, .xls, .ods), CSV, TSV, or JSON (single array or multi-section object) files
 * into clean string[][] matrices plus structured JSON records and cell formulas when available.
 * Offloads heavy Excel workbook parsing to a Web Worker when available to keep the UI responsive.
 */
export async function parseSpreadsheetFile(
  file: File,
  onProgress?: (progress: SpreadsheetParseProgress) => void,
): Promise<ParsedSpreadsheetFile> {
  const name = file.name || 'data';
  const lower = name.toLowerCase();

  onProgress?.({ phase: 'reading', sheetIndex: 0, totalSheets: 0 });

  if (lower.endsWith('.json')) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const sheets: Record<string, string[][]> = {};
    const structuredSheets: Record<string, StructuredSheetPayload> = {};
    const sheetNames: string[] = [];

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      // Multi-section JSON object (e.g., SAMAAN export or custom multi-form JSON)
      for (const sec of KNOWN_JSON_SECTION_KEYS) {
        const val = (parsed as Record<string, unknown>)[sec.key];
        if (Array.isArray(val) && val.length > 0) {
          const objRows = val.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
          if (objRows.length > 0) {
            sheetNames.push(sec.sheetLabel);
            sheets[sec.sheetLabel] = jsonRecordsToMatrix(objRows);
            structuredSheets[sec.sheetLabel] = {
              sheetName: sec.sheetLabel,
              sectionHint: sec.hint,
              records: objRows,
            };
          }
        }
      }

      if (sheetNames.length > 0) {
        return {
          fileName: name,
          sheetNames,
          sheets,
          structuredSheets,
          defaultSheet: sheetNames[0],
        };
      }

      // Single-section envelope like { scope/type, records/rows/items/data: [...] }
      const rawArr =
        (Array.isArray(parsed.records) && parsed.records) ||
        (Array.isArray(parsed.rows) && parsed.rows) ||
        (Array.isArray(parsed.documents) && parsed.documents) ||
        (Array.isArray(parsed.submissions) && parsed.submissions) ||
        (Array.isArray(parsed.invitations) && parsed.invitations) ||
        (Array.isArray(parsed.minutes) && parsed.minutes) ||
        (Array.isArray(parsed.items) && parsed.items) ||
        (Array.isArray(parsed.data) && parsed.data) ||
        [parsed];
      const objRows = (rawArr as unknown[]).filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'),
      );
      const hint =
        typeof parsed.scope === 'string'
          ? parsed.scope
          : typeof parsed.type === 'string'
            ? parsed.type
            : undefined;
      return {
        fileName: name,
        sheetNames: ['JSON'],
        sheets: { JSON: jsonRecordsToMatrix(objRows) },
        structuredSheets: {
          JSON: {
            sheetName: 'JSON',
            sectionHint: hint,
            records: objRows,
          },
        },
        defaultSheet: 'JSON',
      };
    }

    const arr = Array.isArray(parsed)
      ? parsed.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      : [];
    const matrix = jsonRecordsToMatrix(arr);
    return {
      fileName: name,
      sheetNames: ['JSON'],
      sheets: { JSON: matrix },
      structuredSheets: {
        JSON: {
          sheetName: 'JSON',
          records: arr,
        },
      },
      defaultSheet: 'JSON',
    };
  }

  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const text = await file.text();
    const normalized = lower.endsWith('.tsv')
      ? text.replace(/\t/g, ',')
      : text;
    const matrix = parseCsvMatrix(normalized);
    return {
      fileName: name,
      sheetNames: ['Sheet1'],
      sheets: { Sheet1: matrix },
      defaultSheet: 'Sheet1',
    };
  }

  const buffer = await file.arrayBuffer();

  // Primary path: parse workbook inside a dedicated Web Worker (0ms main-thread freeze)
  const workerResult = await parseWorkbookInWorker(buffer, name, onProgress);
  if (workerResult) {
    return workerResult;
  }

  // Fallback path (older browsers / test runners without Worker): yield between sheets
  onProgress?.({ phase: 'parsing_workbook', sheetIndex: 0, totalSheets: 0 });
  await new Promise((r) => setTimeout(r, 0));
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: true,
    cellFormula: true,
    cellStyles: false,
    cellHTML: false,
    cellNF: false,
  });
  const sheets: Record<string, string[][]> = {};
  const sheetFormulas: Record<string, Record<string, string>> = {};
  const totalSheets = workbook.SheetNames.length;

  for (let i = 0; i < totalSheets; i += 1) {
    const sheetName = workbook.SheetNames[i];
    onProgress?.({
      phase: 'extracting_sheet',
      sheetIndex: i + 1,
      totalSheets,
      sheetName,
    });
    const ws = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: false,
      defval: '',
    });
    const { cleaned, formulas } = extractSheetFormulas(ws, aoa);
    sheets[sheetName] = cleaned;
    if (Object.keys(formulas).length > 0) {
      sheetFormulas[sheetName] = formulas;
    }
    delete workbook.Sheets[sheetName];
    if (i < totalSheets - 1) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const defaultSheet = workbook.SheetNames[0] || 'Sheet1';
  return {
    fileName: name,
    sheetNames: workbook.SheetNames,
    sheets,
    sheetFormulas: Object.keys(sheetFormulas).length > 0 ? sheetFormulas : undefined,
    defaultSheet,
  };
}

/**
 * Converts a string[][] matrix into compact CSV text for sending to /api/import/* or AI extractor.
 */
export function matrixToCsvText(matrix: string[][], maxRows?: number): string {
  const slice = maxRows ? matrix.slice(0, maxRows) : matrix;
  return slice
    .map((row) =>
      row
        .map((cell) => {
          const s = String(cell ?? '');
          if (s.includes(',') || s.includes('"') || s.includes('\n')) {
            return `"${s.replace(/"/g, '""')}"`;
          }
          return s;
        })
        .join(','),
    )
    .join('\n');
}
