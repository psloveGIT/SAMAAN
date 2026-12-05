import { inferGeneralDescription } from './generalDescription.ts';
import { getTodayIso, normalizeDigits, parseFlexibleDateToIso } from './jalali.ts';
import { inferItemClassification, normalizeCountingUnitToFa } from './normalizers.ts';
import { parseCsvMatrix, parseDetailedCsv, parseGeneralCsv } from './csvParser.ts';
import type { CalendarMode, DetailedEntry } from './types.ts';

export type CellConfidenceLevel = 'high' | 'medium' | 'low';
export type ExtractionEngine = 'zai' | 'local';
export type ExtractionRoute =
  | 'spreadsheet_hybrid'
  | 'spreadsheet_standard'
  | 'pdf_text'
  | 'pdf_vision'
  | 'vision'
  | 'text'
  | 'local';

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024; // 15 MB
export const SCANNED_PDF_MAX_PAGES = 5;
export const SCANNED_PDF_MAX_DIMENSION = 1400; // px longest side
export const SCANNED_PDF_JPEG_QUALITY = 0.78;
export const SCANNED_PDF_MAX_TOTAL_BYTES = 8 * 1024 * 1024; // 8 MB combined across up to 5 pages

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/tab-separated-values',
  'application/csv',
]);

export interface FieldSchemaDescriptor {
  key: string;
  labelFa: string;
  labelEn?: string;
  type?: 'string' | 'number' | 'integer' | 'date' | 'plate';
  options?: readonly string[];
  required?: boolean;
}

export interface SpreadsheetColumnMapping {
  headerRowIndex: number;
  columnMap: Record<string, number>;
  generalMetadata?: Record<string, string>;
  confidenceByField?: Record<string, CellConfidenceLevel>;
  warnings?: string[];
}

export interface TextToFieldsResult {
  transcript: string;
  fields: Record<string, string | number>;
  fieldConfidence: Record<string, CellConfidenceLevel>;
  updatedKeys: string[];
  warnings: string[];
  engine: ExtractionEngine;
  route: 'text' | 'local';
}

export interface SmartGeneralPackageLine {
  packageNo?: string;
  packageType?: string;
  itemCount?: number | null;
  itemDescription?: string;
  island?: string;
  system?: string;
  subSystem?: string;
  unit?: string;
  grossWeight?: number | null;
  netWeight?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  confidence?: Record<string, CellConfidenceLevel>;
  warnings?: string[];
}

export interface SmartGeneralHeaderFields {
  packingListNo?: string;
  arrivalDate?: string;
  releaseNo?: string;
  releaseDate?: string;
  supplier?: string;
  requester?: string;
  dispatchLocation?: string;
  employerEntryMinutesNo?: string;
  mapnaEntryMinutesNo?: string;
  billOfLadingNo?: string;
  vehicleModel?: string;
  vehicleNo?: string;
  weighbridgeWeight?: number | null;
  freightCost?: number | null;
  opiInvitationNo?: string;
  opiInvitationDate?: string;
  driverName?: string;
  island?: string;
  system?: string;
  subSystem?: string;
  unit?: string;
}

export interface GeneralAiExtractionResult extends SmartGeneralHeaderFields {
  summary?: string;
  transcript?: string;
  header?: SmartGeneralHeaderFields;
  packages?: SmartGeneralPackageLine[];
  offlineFallback?: boolean;
  missingFields?: string[];
  engine?: ExtractionEngine;
  route?: ExtractionRoute;
  warnings?: string[];
  confidenceByField?: Record<string, CellConfidenceLevel>;
  columnMapping?: SpreadsheetColumnMapping;
}

export interface SmartDetailedItemLine {
  itemNo?: string;
  description?: string;
  generalDescription?: string;
  itemCode?: string;
  mtoRef?: string;
  size?: string;
  packingQty?: number | null;
  actualQty?: number | null;
  damagedQty?: number | null;
  countingUnit?: string;
  itemCategory?: DetailedEntry['itemCategory'];
  chemicalType?: string;
  productionDate?: string;
  expirationDate?: string;
  notes?: string;
  confidence?: Record<string, CellConfidenceLevel>;
  warnings?: string[];
}

export interface DetailedAiExtractionResult {
  summary?: string;
  transcript?: string;
  shipmentNo?: string;
  packageNo?: string;
  arrivalDate?: string;
  supplier?: string;
  origin?: string;
  island?: string;
  system?: string;
  subSystem?: string;
  unit?: string;
  storageLocation?: string;
  receiver?: string;
  items?: SmartDetailedItemLine[];
  offlineFallback?: boolean;
  missingFields?: string[];
  engine?: ExtractionEngine;
  route?: ExtractionRoute;
  warnings?: string[];
  confidenceByField?: Record<string, CellConfidenceLevel>;
  columnMapping?: SpreadsheetColumnMapping;
}

export interface VisionImageInput {
  mimeType: string;
  base64Data: string;
}

export type DocumentRouteDecision =
  | {
      ok: true;
      route: 'vision' | 'pdf_vision' | 'pdf_text' | 'text';
      normalizedMime: string;
      extractedText?: string;
      images?: VisionImageInput[];
      byteSize: number;
    }
  | {
      ok: false;
      status: number;
      code: string;
      errorFa: string;
      errorEn: string;
    };

export function normalizeMimeType(raw?: string): string {
  return String(raw || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

export function stripBase64DataUrl(raw: string): string {
  const s = String(raw || '').trim();
  const idx = s.indexOf(',');
  if (s.startsWith('data:') && idx >= 0) {
    return s.slice(idx + 1).trim();
  }
  return s;
}

export function estimateBase64ByteSize(base64Data: string): number {
  const clean = stripBase64DataUrl(base64Data).replace(/\s+/g, '');
  if (!clean) return 0;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/**
 * Computes capped canvas render dimensions for client-side scanned PDF page rasterization
 * so longest side never exceeds maxDimension (default 1400px).
 */
export function computePdfPageRenderDimensions(
  pageWidth: number,
  pageHeight: number,
  maxDimension = SCANNED_PDF_MAX_DIMENSION,
): { width: number; height: number; scale: number } {
  const safeW = Math.max(1, Number(pageWidth) || 1);
  const safeH = Math.max(1, Number(pageHeight) || 1);
  const safeMax = Math.max(200, Number(maxDimension) || SCANNED_PDF_MAX_DIMENSION);
  const longest = Math.max(safeW, safeH);
  const baseScale = Math.min(2.0, safeMax / longest);
  const scale = Number(Math.max(0.2, baseScale).toFixed(4));
  return {
    width: Math.max(1, Math.min(safeMax, Math.round(safeW * scale))),
    height: Math.max(1, Math.min(safeMax, Math.round(safeH * scale))),
    scale,
  };
}

/**
 * Validates a batch of raster images (single photo or up to 5 scanned PDF JPEG pages)
 * against MIME allowlist, max page count (5), and combined decoded payload cap (8 MB).
 */
export function validateVisionImageBatch(
  rawImages: Array<{ mimeType?: string; base64Data?: string }>,
  options?: { maxPages?: number; maxTotalBytes?: number },
):
  | { ok: true; images: VisionImageInput[]; totalBytes: number }
  | { ok: false; status: number; code: string; errorFa: string; errorEn: string } {
  const maxPages = options?.maxPages ?? SCANNED_PDF_MAX_PAGES;
  const maxTotalBytes = options?.maxTotalBytes ?? SCANNED_PDF_MAX_TOTAL_BYTES;

  if (!Array.isArray(rawImages) || rawImages.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'IMAGES_EMPTY',
      errorFa: 'هیچ تصویری برای تحلیل ارسال نشده است.',
      errorEn: 'No images were provided for Vision extraction.',
    };
  }
  if (rawImages.length > maxPages) {
    return {
      ok: false,
      status: 413,
      code: 'TOO_MANY_PAGES',
      errorFa: `حداکثر ${maxPages} صفحه تصویر در هر درخواست قابل پردازش است.`,
      errorEn: `A maximum of ${maxPages} pages/images can be processed per request.`,
    };
  }

  const normalized: VisionImageInput[] = [];
  let totalBytes = 0;

  for (let i = 0; i < rawImages.length; i += 1) {
    const item = rawImages[i];
    const cleanB64 = stripBase64DataUrl(item?.base64Data || '');
    if (!cleanB64) {
      return {
        ok: false,
        status: 400,
        code: 'EMPTY_IMAGE_ITEM',
        errorFa: `داده تصویر صفحه ${i + 1} خالی است.`,
        errorEn: `Image payload for page ${i + 1} is empty.`,
      };
    }
    const normMime = normalizeMimeType(item?.mimeType);
    if (!normMime || !ALLOWED_IMAGE_MIME_TYPES.has(normMime)) {
      return {
        ok: false,
        status: 415,
        code: 'UNSUPPORTED_IMAGE_MIME',
        errorFa: `فرمت تصویر «${normMime || 'نامشخص'}» مجاز نیست. فرمت‌های مجاز: JPEG، PNG و WEBP.`,
        errorEn: `Unsupported image MIME type "${normMime || 'unknown'}". Allowed: JPEG, PNG, WEBP.`,
      };
    }
    const bytes = estimateBase64ByteSize(cleanB64);
    totalBytes += bytes;
    if (totalBytes > maxTotalBytes) {
      const mb = Math.round(maxTotalBytes / (1024 * 1024));
      return {
        ok: false,
        status: 413,
        code: 'VISION_PAYLOAD_TOO_LARGE',
        errorFa: `مجموع حجم تصاویر ارسالی بیش از سقف مجاز (${mb} مگابایت) است. لطفاً تعداد صفحات یا کیفیت تصویر را کاهش دهید.`,
        errorEn: `Total image payload exceeds the ${mb} MB maximum limit. Please reduce page count or image size.`,
      };
    }
    normalized.push({
      mimeType: normMime === 'image/jpg' ? 'image/jpeg' : normMime,
      base64Data: cleanB64,
    });
  }

  return { ok: true, images: normalized, totalBytes };
}

function decodeBase64ToBytes(base64Data: string): Uint8Array {
  const clean = stripBase64DataUrl(base64Data);
  if (!clean) return new Uint8Array(0);
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(clean, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const PDF_SYNTAX_NOISE_RE =
  /\b(?:obj|endobj|stream|endstream|xref|trailer|startxref|BT|ET|Tf|Td|TD|Tm|Tj|TJ|cm|re|rg|RG|gs|Do|q|Q)\b|\/(?:Type|Page|Pages|Font|Subtype|BaseFont|Filter|FlateDecode|DCTDecode|Length|Resources|ProcSet|MediaBox|Contents|Catalog|XObject|Image|Width|Height|ColorSpace|BitsPerComponent)\b/g;

/**
 * Inspects a PDF payload heuristically to distinguish selectable-text PDFs from scanned/image-only PDFs.
 * Note: Scanned PDFs must be converted client-side to compressed JPEG pages (max 5) and routed to Z.AI Vision, never passed as raw PDF bytes.
 */
export function extractPdfTextHeuristically(base64Data: string): {
  text: string;
  meaningfulCharCount: number;
  wordCount: number;
  isScanned: boolean;
} {
  try {
    const bytes = decodeBase64ToBytes(base64Data);
    if (bytes.length === 0) {
      return { text: '', meaningfulCharCount: 0, wordCount: 0, isScanned: true };
    }
    const latin = new TextDecoder('latin1').decode(bytes);
    const hasCompressedStreams = /\/FlateDecode\b/i.test(latin);
    const hasImageXObjects = /\/Subtype\s*\/Image\b|\/DCTDecode\b|\/JPXDecode\b/i.test(latin);

    // Collect literal PDF text strings `( ... )` that appear outside obviously compressed streams
    const chunks: string[] = [];
    const parenRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let match: RegExpExecArray | null = parenRe.exec(latin);
    let safetyCounter = 0;
    while (match && safetyCounter < 4000) {
      safetyCounter += 1;
      const rawInner = match[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, ' ')
        .replace(/\\t/g, ' ')
        .replace(/\\([()\\])/g, '$1')
        .trim();
      if (rawInner.length >= 2 && rawInner.length <= 300) {
        const printableRatio =
          (rawInner.match(/[A-Za-z0-9\u0600-\u06FF\s.,:/_-]/g)?.length || 0) / rawInner.length;
        if (printableRatio >= 0.8 && /[A-Za-z0-9\u0600-\u06FF]{2,}/.test(rawInner)) {
          chunks.push(rawInner);
        }
      }
      match = parenRe.exec(latin);
    }

    const combined = chunks
      .join('\n')
      .replace(PDF_SYNTAX_NOISE_RE, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const meaningfulChars = (combined.match(/[A-Za-z0-9\u0600-\u06FF]/g) || []).length;
    const words = combined
      .split(/\s+/)
      .filter((w) => /[A-Za-z0-9\u0600-\u06FF]{2,}/.test(w));

    // If the PDF uses compressed streams or embedded images and yields little literal text, treat as scanned
    const isScanned =
      meaningfulChars < 80 ||
      words.length < 8 ||
      (hasImageXObjects && meaningfulChars < 180) ||
      (hasCompressedStreams && meaningfulChars < 120);

    return {
      text: combined,
      meaningfulCharCount: meaningfulChars,
      wordCount: words.length,
      isScanned,
    };
  } catch {
    return { text: '', meaningfulCharCount: 0, wordCount: 0, isScanned: true };
  }
}

/**
 * Enforces strict MIME allowlist, payload size limits, and Scanned-PDF vs. Image routing:
 * - Multi-image batch (`images`, e.g. client-rendered scanned PDF JPEGs max 5 pages) -> 'pdf_vision' or 'vision'
 * - Single raster image (png/jpeg/webp) -> 'vision' (Z.AI Vision glm-4.6v-flash)
 * - Text-based PDF -> 'pdf_text' (local extracted text -> Z.AI Chat JSON structuring)
 * - Scanned PDF without rendered images -> 422 guidance instructing client-side JPEG rendering
 * - Plain/CSV text -> 'text'
 */
export function decideDocumentExtractionRoute(params: {
  mimeType?: string;
  base64Data?: string;
  textData?: string;
  mode?: string;
  images?: Array<{ mimeType?: string; base64Data?: string }>;
  sourceType?: 'scanned_pdf' | 'image';
}): DocumentRouteDecision {
  const normalizedMime = normalizeMimeType(params.mimeType);
  const hasImageBatch = Array.isArray(params.images) && params.images.length > 0;
  const hasBase64 = Boolean(params.base64Data && stripBase64DataUrl(params.base64Data).length > 0);
  const trimmedText = String(params.textData || '').trim();

  if (hasImageBatch) {
    const batchCheck = validateVisionImageBatch(params.images!);
    if (!batchCheck.ok) return batchCheck;
    return {
      ok: true,
      route: params.sourceType === 'scanned_pdf' ? 'pdf_vision' : 'vision',
      normalizedMime: batchCheck.images[0].mimeType,
      images: batchCheck.images,
      byteSize: batchCheck.totalBytes,
    };
  }

  if (!hasBase64 && !trimmedText) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_INPUT',
      errorFa: 'داده‌ای برای تحلیل ارسال نشده است.',
      errorEn: 'No input data provided for extraction.',
    };
  }

  if (hasBase64) {
    const byteSize = estimateBase64ByteSize(params.base64Data!);
    if (byteSize > MAX_DOCUMENT_BYTES) {
      return {
        ok: false,
        status: 413,
        code: 'DOCUMENT_TOO_LARGE',
        errorFa: 'حجم فایل ارسالی بیش از سقف مجاز (۱۵ مگابایت) است.',
        errorEn: 'Uploaded file payload exceeds the 15 MB limit.',
      };
    }

    if (!normalizedMime || !ALLOWED_DOCUMENT_MIME_TYPES.has(normalizedMime)) {
      return {
        ok: false,
        status: 415,
        code: 'UNSUPPORTED_MIME_TYPE',
        errorFa: `فرمت فایل «${normalizedMime || 'نامشخص'}» مجاز نیست. فرمت‌های پشتیبانی‌شده: PNG، JPG، WEBP، PDF، CSV و متن.`,
        errorEn: `Unsupported file MIME type "${normalizedMime || 'unknown'}". Allowed: PNG, JPG, WEBP, PDF, CSV, and plain text.`,
      };
    }

    if (ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
      const cleanMime = normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime;
      const batchCheck = validateVisionImageBatch([
        { mimeType: cleanMime, base64Data: params.base64Data! },
      ]);
      if (!batchCheck.ok) return batchCheck;
      return {
        ok: true,
        route: 'vision',
        normalizedMime: cleanMime,
        images: batchCheck.images,
        byteSize: batchCheck.totalBytes,
      };
    }

    if (normalizedMime === 'application/pdf') {
      if (trimmedText.length >= 80) {
        return {
          ok: true,
          route: 'pdf_text',
          normalizedMime,
          extractedText: trimmedText,
          byteSize,
        };
      }
      const pdfInspect = extractPdfTextHeuristically(params.base64Data!);
      if (!pdfInspect.isScanned && pdfInspect.text) {
        return {
          ok: true,
          route: 'pdf_text',
          normalizedMime,
          extractedText: pdfInspect.text,
          byteSize,
        };
      }
      return {
        ok: false,
        status: 422,
        code: 'SCANNED_PDF_REQUIRES_IMAGE_RENDER',
        errorFa:
          'این فایل PDF اسکن‌شده (تصویری) است و باید پیش از ارسال به تصاویر JPEG تبدیل شود (حداکثر ۵ صفحه).',
        errorEn:
          'This PDF appears to be scanned/image-only and must be converted client-side to compressed JPEG pages (max 5 pages) for Z.AI Vision.',
      };
    }

    // Text / CSV base64 upload
    const decodedText =
      trimmedText || new TextDecoder('utf-8', { fatal: false }).decode(decodeBase64ToBytes(params.base64Data!));
    return {
      ok: true,
      route: 'text',
      normalizedMime,
      extractedText: decodedText,
      byteSize,
    };
  }

  return {
    ok: true,
    route: normalizedMime === 'application/pdf' ? 'pdf_text' : 'text',
    normalizedMime: normalizedMime || 'text/plain',
    extractedText: trimmedText,
    byteSize: trimmedText.length,
  };
}

function cleanText(raw: string): string {
  return normalizeDigits(raw || '')
    .replace(/\u200c/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function normalizeHeaderToken(raw: string): string {
  return normalizeDigits(String(raw || ''))
    .replace(/[\u200c\u200f\u00a0]/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .toLowerCase()
    .replace(/[()[\]{}:：_./\\|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLooseNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = normalizeDigits(String(raw ?? '')).trim();
  if (!s) return null;
  // Match first numeric value including thousands separators and optional decimals
  const m = s.match(/-?\d[\d,،٬\s]*(?:\.\d+)?/);
  if (!m) return null;
  const clean = m[0].replace(/[,،٬\s]/g, '');
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function extractRegexGroup(text: string, patterns: RegExp[]): string {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const val = m[1].trim().replace(/[،,.;:]+$/, '').trim();
      if (val) return val;
    }
  }
  return '';
}

function extractNumberGroup(text: string, patterns: RegExp[]): number | null {
  const s = extractRegexGroup(text, patterns);
  if (!s) return null;
  return parseLooseNumber(s);
}

export function extractVehiclePlate(text: string): string {
  const norm = cleanText(text);
  const m = norm.match(
    /(\d{1,2})\s*(?:ایران|iran|ir)?\s*(\d{3})\s*([\u0600-\u06FF])\s*(\d{2})/i,
  );
  if (m) {
    return `${m[1]} ایران ${m[2]} ${m[3]} ${m[4]}`;
  }
  // Alternative spoken order: "14 ع 985 ایران 60"
  const rev = norm.match(
    /(\d{2})\s*([\u0600-\u06FF])\s*(\d{3})\s*(?:ایران|iran|ir)\s*(\d{1,2})/i,
  );
  if (rev) {
    return `${rev[4]} ایران ${rev[3]} ${rev[2]} ${rev[1]}`;
  }
  return extractRegexGroup(norm, [
    /(?:پلاک|شماره خودرو|خودرو|vehicle(?:\s*no)?|plate)\s*[:：=]?\s*([^\n،,]+)/i,
  ]);
}

function decodeBase64ToText(base64Data: string, mimeType = ''): string {
  try {
    const bytes = decodeBase64ToBytes(base64Data);
    if (bytes.length === 0) return '';
    if (mimeType.includes('pdf')) {
      return extractPdfTextHeuristically(base64Data).text;
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function detectDateInText(text: string, calendar: CalendarMode = 'jalali'): string {
  const m = text.match(
    /(?:تاریخ(?:\s+ورود)?|arrival\s*date|date)\s*[:：=]?\s*([0-9\u06F0-\u06F9]{2,4}[./-][0-9\u06F0-\u06F9]{1,2}[./-][0-9\u06F0-\u06F9]{1,2}|امروز|today)/i,
  );
  if (m && m[1]) {
    const raw = m[1].trim();
    if (raw === 'امروز' || raw.toLowerCase() === 'today') return getTodayIso();
    const parsed = parseFlexibleDateToIso(raw, calendar);
    if (parsed) return parsed;
  }
  const bare = text.match(/\b(\d{4}[./-]\d{1,2}[./-]\d{1,2})\b/);
  if (bare) {
    return parseFlexibleDateToIso(bare[1], calendar);
  }
  if (/امروز|\btoday\b/i.test(text)) {
    return getTodayIso();
  }
  return '';
}

// ---------------- HYBRID SPREADSHEET MAPPING ----------------

export function prepareSpreadsheetSample(
  matrix: string[][],
  maxRows = 16,
  maxCols = 30,
): string[][] {
  const out: string[][] = [];
  for (let r = 0; r < matrix.length && out.length < maxRows; r += 1) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const trimmed = row.slice(0, maxCols).map((cell) => String(cell ?? '').trim().slice(0, 120));
    if (trimmed.some((c) => c.length > 0)) {
      out.push(trimmed);
    }
  }
  return out;
}

const GENERAL_COLUMN_SYNONYMS: Record<string, RegExp[]> = {
  packingListNo: [
    /packing\s*list/i,
    /\bpl\s*(?:no|num|#)?\b/i,
    /shipment\s*(?:no|num|#)?/i,
    /شماره\s*پکینگ/,
    /پکینگ\s*لیست/,
    /شماره\s*محموله/,
  ],
  packageNo: [
    /\bpkg\b/i,
    /package\s*(?:no|num|#|id)/i,
    /case\s*(?:no|num|#)/i,
    /crate\s*(?:no|num|#)/i,
    /box\s*(?:no|num|#)/i,
    /marks?\s*(?:and|&)?\s*no/i,
    /شماره\s*نگله/,
    /شماره\s*بسته/,
    /^نگله$/,
  ],
  packageType: [
    /package\s*type/i,
    /packing\s*type/i,
    /crate\s*type/i,
    /kind\s*of\s*pkg/i,
    /type\s*of\s*pack/i,
    /نوع\s*بسته/,
    /بسته\s*بندی/,
  ],
  itemCount: [
    /item\s*count/i,
    /no\.?\s*of\s*items?/i,
    /\bpcs\b/i,
    /\bqty\b/i,
    /quantity/i,
    /تعداد\s*اقلام/,
    /تعداد\s*قطعات/,
    /^تعداد$/,
  ],
  itemDescription: [
    /item\s*desc/i,
    /material\s*spec/i,
    /commodity/i,
    /contents?/i,
    /description/i,
    /goods\s*desc/i,
    /شرح\s*کالا/,
    /شرح\s*تجهیز/,
    /توضیح\s*کالا/,
    /^شرح$/,
  ],
  grossWeight: [
    /gross\s*(?:wt|weight)/i,
    /\bgross\b/i,
    /\bg\.?\s*w\.?\b/i,
    /وزن\s*(?:پکینگ\s*)?ناخالص/,
    /وزن\s*کل/,
  ],
  netWeight: [
    /net\s*(?:wt|weight)/i,
    /\bnet\b/i,
    /\bn\.?\s*w\.?\b/i,
    /وزن\s*(?:پکینگ\s*)?خالص/,
  ],
  lengthCm: [/\blength\b/i, /\bl\s*\(?(?:cm|mm|m)\)?/i, /^l$/i, /طول/],
  widthCm: [/\bwidth\b/i, /\bw\s*\(?(?:cm|mm|m)\)?/i, /^w$/i, /عرض/],
  heightCm: [/\bheight\b/i, /\bh\s*\(?(?:cm|mm|m)\)?/i, /^h$/i, /ارتفاع/],
  dimensionsCombined: [/dim(?:ension)?s?/i, /l\s*[x×*]\s*w\s*[x×*]\s*h/i, /ابعاد/],
  supplier: [/supplier/i, /vendor/i, /manufacturer/i, /shipper/i, /تامین\s*کننده/, /تأمین\s*کننده/, /فروشنده/],
  dispatchLocation: [/dispatch/i, /origin/i, /port\s*of\s*loading/i, /محل\s*ارسال/, /مبدا/, /مبدأ/],
  arrivalDate: [/arrival\s*date/i, /received?\s*date/i, /تاریخ\s*ورود/],
  releaseNo: [/release\s*(?:note|no|#)/i, /شماره\s*ریلیز/, /ریلیز/],
  billOfLadingNo: [/bill\s*of\s*lading/i, /waybill/i, /\bb\/?l\s*(?:no|#)?\b/i, /بارنامه/],
  vehicleNo: [/vehicle\s*(?:no|plate)/i, /truck\s*(?:no|plate)/i, /پلاک/, /شماره\s*خودرو/],
  driverName: [/driver/i, /راننده/],
  island: [/island/i, /جزیره/],
  subSystem: [/sub\s*-?\s*system/i, /ساب\s*سیستم/],
  system: [/^system$/i, /\bsystem\b/i, /سیستم/],
  unit: [/^unit$/i, /power\s*unit/i, /واحد\s*نیروگاهی/, /^واحد$/],
};

const DETAILED_COLUMN_SYNONYMS: Record<string, RegExp[]> = {
  shipmentNo: [/packing\s*list/i, /shipment\s*(?:no|#)?/i, /\bpl\s*(?:no|#)?\b/i, /شماره\s*پکینگ/, /شماره\s*محموله/],
  packageNo: [/\bpkg\b/i, /package\s*(?:no|#)/i, /case\s*(?:no|#)/i, /box\s*(?:no|#)/i, /شماره\s*نگله/, /نگله/],
  itemNo: [
    /item\s*(?:no|num|#)/i,
    /line\s*(?:no|#)/i,
    /\bpos\.?\b/i,
    /\bsr\.?\s*no\b/i,
    /^no\.?$/i,
    /ردیف/,
    /شماره\s*آیتم/,
  ],
  description: [
    /material\s*spec/i,
    /item\s*desc/i,
    /detailed\s*desc/i,
    /description/i,
    /part\s*name/i,
    /شرح\s*کالا/,
    /شرح\s*دقیق/,
    /^شرح$/,
  ],
  generalDescription: [/general\s*desc/i, /category\s*desc/i, /شرح\s*کلی/],
  itemCode: [
    /item\s*code/i,
    /part\s*(?:no|num|code|#)/i,
    /material\s*code/i,
    /tag\s*(?:no|#)/i,
    /\bsku\b/i,
    /کد\s*کالا/,
    /پارت\s*نامبر/,
  ],
  mtoRef: [/mto/i, /bom\s*ref/i, /drawing/i, /مرجع\s*mto/i],
  size: [/\bsize\b/i, /spec(?:ification)?/i, /dimension/i, /rating/i, /سایز/, /ابعاد/],
  packingQty: [
    /packing\s*qty/i,
    /\bqty\b/i,
    /quantity/i,
    /\bpcs\b/i,
    /count/i,
    /مقدار\s*پکینگ/,
    /تعداد/,
    /مقدار/,
  ],
  actualQty: [/actual\s*qty/i, /received\s*qty/i, /مقدار\s*واقعی/, /شمارش\s*شده/],
  damagedQty: [/damaged/i, /broken/i, /آسیب\s*دیده/],
  countingUnit: [/\buom\b/i, /counting\s*unit/i, /unit\s*of\s*measure/i, /^unit$/i, /واحد\s*شمارش/],
  notes: [/remark/i, /note/i, /comment/i, /توضیحات/, /یادداشت/],
  productionDate: [/prod(?:uction)?\s*date/i, /mfg\s*date/i, /تاریخ\s*تولید/],
  expirationDate: [/exp(?:ir(?:y|ation))?\s*date/i, /shelf\s*life/i, /تاریخ\s*انقضا/],
};

const PACKAGE_TYPE_EN_TO_FA: Array<[RegExp, string]> = [
  [/wood(?:en)?\s*(?:box|case)/i, 'صندوق چوبی'],
  [/crate/i, 'جعبه مشبک'],
  [/pallet/i, 'پالت'],
  [/bundle/i, 'باندل'],
  [/carton|corrugated/i, 'کارتن'],
  [/drum|barrel/i, 'بشکه'],
  [/bag|sack/i, 'کیسه'],
  [/reel|spool/i, 'قرقره'],
  [/loose|bare/i, 'فله'],
  [/steel\s*(?:box|frame|skid)|skid/i, 'اسکید فلزی'],
  [/container/i, 'کانتینر'],
];

export function normalizePackageTypeLabel(raw: string, lang: 'fa' | 'en' = 'fa'): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (lang === 'fa') {
    for (const [re, fa] of PACKAGE_TYPE_EN_TO_FA) {
      if (re.test(trimmed)) return fa;
    }
    return trimmed;
  }
  return trimmed;
}

function extractMetadataFromPreHeaderRows(rows: string[][]): Record<string, string> {
  const meta: Record<string, string> = {};
  const joinedLines: string[] = [];
  for (const row of rows) {
    const nonEmpty = row.map((c) => String(c || '').trim()).filter(Boolean);
    if (nonEmpty.length === 0) continue;
    joinedLines.push(nonEmpty.join(' : '));
    // Check adjacent key-value cell pairs
    for (let c = 0; c < row.length - 1; c += 1) {
      const k = normalizeHeaderToken(row[c]);
      const v = String(row[c + 1] || '').trim();
      if (!k || !v) continue;
      if (!meta.packingListNo && /(?:packing\s*list|shipment|pl\s*no|شماره\s*پکینگ)/.test(k)) {
        meta.packingListNo = v;
      } else if (!meta.supplier && /(?:supplier|vendor|shipper|تامین|تأمین)/.test(k)) {
        meta.supplier = v;
      } else if (!meta.dispatchLocation && /(?:origin|dispatch|from|port|محل\s*ارسال|مبدا|مبدأ)/.test(k)) {
        meta.dispatchLocation = v;
      } else if (!meta.billOfLadingNo && /(?:bill\s*of\s*lading|waybill|b\s*l|بارنامه)/.test(k)) {
        meta.billOfLadingNo = v;
      } else if (!meta.arrivalDate && /(?:arrival\s*date|date|تاریخ)/.test(k)) {
        meta.arrivalDate = v;
      } else if (!meta.island && /(?:island|جزیره)/.test(k)) {
        meta.island = v;
      } else if (!meta.system && /(?:^system$|سیستم)/.test(k)) {
        meta.system = v;
      } else if (!meta.subSystem && /(?:sub\s*system|ساب\s*سیستم)/.test(k)) {
        meta.subSystem = v;
      } else if (!meta.unit && /(?:^unit$|واحد)/.test(k)) {
        meta.unit = v;
      }
    }
  }
  const text = joinedLines.join('\n');
  if (!meta.packingListNo) {
    meta.packingListNo = extractRegexGroup(text, [
      /(?:packing\s*list(?:\s*no)?|pl\s*(?:no|#)|شماره\s*پکینگ)\s*[:：=#]?\s*([A-Za-z0-9_/-]+)/i,
    ]);
  }
  if (!meta.supplier) {
    meta.supplier = extractRegexGroup(text, [
      /(?:supplier|vendor|shipper|تامین\s*کننده|تأمین\s*کننده)\s*[:：=]\s*([^\n:]+)/i,
    ]);
  }
  if (!meta.dispatchLocation) {
    meta.dispatchLocation = extractRegexGroup(text, [
      /(?:origin|dispatch\s*location|port\s*of\s*loading|محل\s*ارسال|مبدا|مبدأ)\s*[:：=]\s*([^\n:]+)/i,
    ]);
  }
  return meta;
}

/**
 * Deterministically infers column mapping for arbitrary supplier Excel/CSV spreadsheets
 * when Z.AI is unavailable or offline.
 */
export function inferSpreadsheetColumnMappingLocally(
  matrix: string[][],
  target: 'general' | 'detailed',
): SpreadsheetColumnMapping {
  const synonyms = target === 'general' ? GENERAL_COLUMN_SYNONYMS : DETAILED_COLUMN_SYNONYMS;
  const maxScanRows = Math.min(matrix.length, 15);
  let bestRowIdx = 0;
  let bestScore = -1;
  let bestMap: Record<string, number> = {};
  let bestConf: Record<string, CellConfidenceLevel> = {};

  for (let r = 0; r < maxScanRows; r += 1) {
    const row = matrix[r] || [];
    const colMap: Record<string, number> = {};
    const conf: Record<string, CellConfidenceLevel> = {};
    const usedCols = new Set<number>();
    let score = 0;

    // Match more specific fields first (e.g., subSystem before system, grossWeight before netWeight)
    const fieldOrder = Object.keys(synonyms);
    for (const field of fieldOrder) {
      const patterns = synonyms[field];
      for (let c = 0; c < row.length; c += 1) {
        if (usedCols.has(c)) continue;
        const normCell = normalizeHeaderToken(row[c]);
        if (!normCell || normCell.length > 70) continue;
        let matchedIdx = -1;
        for (let p = 0; p < patterns.length; p += 1) {
          if (patterns[p].test(normCell)) {
            matchedIdx = p;
            break;
          }
        }
        if (matchedIdx >= 0) {
          colMap[field] = c;
          usedCols.add(c);
          conf[field] = matchedIdx <= 2 ? 'high' : 'medium';
          score += matchedIdx <= 2 ? 2 : 1;
          break;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
      bestMap = colMap;
      bestConf = conf;
    }
  }

  const preHeaderRows = bestRowIdx > 0 ? matrix.slice(0, bestRowIdx) : [];
  const generalMetadata = extractMetadataFromPreHeaderRows(preHeaderRows);
  const warnings: string[] = [];
  if (bestScore <= 0) {
    warnings.push('ساختار سرستون فایل به‌طور قطعی شناسایی نشد؛ لطفاً نگاشت ستون‌ها و مقادیر پیش‌نمایش را بررسی و ویرایش کنید.');
  } else if (target === 'general' && bestMap.itemDescription === undefined) {
    warnings.push('ستون «شرح کالا» در فایل شناسایی نشد؛ لطفاً پیش از ثبت تکمیل نمایید.');
  } else if (target === 'detailed' && bestMap.description === undefined) {
    warnings.push('ستون «شرح کالا» در فایل شناسایی نشد؛ لطفاً پیش از ثبت تکمیل نمایید.');
  }

  return {
    headerRowIndex: bestRowIdx,
    columnMap: bestMap,
    generalMetadata,
    confidenceByField: bestConf,
    warnings,
  };
}

function parseCombinedDimensions(raw: string): { l: number | null; w: number | null; h: number | null; assumedCm: boolean } {
  const norm = normalizeDigits(String(raw || ''));
  const m = norm.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
  if (!m) return { l: null, w: null, h: null, assumedCm: false };
  let l = Number(m[1]);
  let w = Number(m[2]);
  let h = Number(m[3]);
  const explicitlyCm = /\bcm\b|سانتی/i.test(norm);
  const explicitlyMm = /\bmm\b|میلی/i.test(norm);
  let assumedCm = false;
  if (explicitlyMm || Math.max(l, w, h) > 300) {
    l = Number((l / 1000).toFixed(3));
    w = Number((w / 1000).toFixed(3));
    h = Number((h / 1000).toFixed(3));
    assumedCm = true;
  } else if (explicitlyCm || Math.max(l, w, h) > 25) {
    l = Number((l / 100).toFixed(3));
    w = Number((w / 100).toFixed(3));
    h = Number((h / 100).toFixed(3));
    assumedCm = true;
  }
  return { l, w, h, assumedCm };
}

function isSummaryFooterRow(cells: string[]): boolean {
  const joined = normalizeHeaderToken(cells.filter(Boolean).slice(0, 4).join(' '));
  return /^(?:total|grand\s*total|sub\s*total|sum|جمع\s*کل|مجموع)\b/.test(joined);
}

/**
 * Applies a confirmed (Z.AI-inferred or locally-inferred) column mapping deterministically
 * across 100% of rows in a spreadsheet matrix (zero AI token-limit truncation even on 500+ rows).
 */
export function applyColumnMappingToMatrix(
  matrix: string[][],
  mapping: SpreadsheetColumnMapping,
  target: 'general' | 'detailed',
  options?: {
    calendar?: CalendarMode;
    lang?: 'fa' | 'en';
    engine?: ExtractionEngine;
    route?: ExtractionRoute;
  },
): GeneralAiExtractionResult | DetailedAiExtractionResult {
  const calendar = options?.calendar || 'jalali';
  const lang = options?.lang || 'fa';
  const engine = options?.engine || 'local';
  const route = options?.route || 'spreadsheet_hybrid';

  const headerIdx = Math.max(0, Math.min(matrix.length - 1, Number(mapping.headerRowIndex) || 0));
  const headerRow = matrix[headerIdx] || [];
  const colMap = mapping.columnMap || {};
  const meta = mapping.generalMetadata || {};
  const baseConf = mapping.confidenceByField || {};

  const getCell = (row: string[], field: string): string => {
    const idx = colMap[field];
    if (typeof idx !== 'number' || idx < 0 || idx >= row.length) return '';
    return String(row[idx] ?? '').trim();
  };

  const dimHeaderIsCm = (field: string): boolean => {
    const idx = colMap[field];
    if (typeof idx !== 'number') return false;
    const h = normalizeHeaderToken(headerRow[idx] || '');
    return /\bcm\b|سانتی/.test(h);
  };
  const dimHeaderIsMm = (field: string): boolean => {
    const idx = colMap[field];
    if (typeof idx !== 'number') return false;
    const h = normalizeHeaderToken(headerRow[idx] || '');
    return /\bmm\b|میلی/.test(h);
  };

  const convertDimToMeters = (raw: string, field: string): { val: number | null; converted: boolean } => {
    const n = parseLooseNumber(raw);
    if (n === null) return { val: null, converted: false };
    if (dimHeaderIsMm(field) || /\bmm\b/i.test(raw)) {
      return { val: Number((n / 1000).toFixed(3)), converted: true };
    }
    if (dimHeaderIsCm(field) || /\bcm\b/i.test(raw) || n > 25) {
      return { val: Number((n / 100).toFixed(3)), converted: true };
    }
    return { val: n, converted: false };
  };

  const topWarnings = [...(mapping.warnings || [])];

  if (target === 'general') {
    const packages: SmartGeneralPackageLine[] = [];
    const header: SmartGeneralHeaderFields = {
      packingListNo: meta.packingListNo || '',
      arrivalDate: meta.arrivalDate ? parseFlexibleDateToIso(meta.arrivalDate, calendar) : '',
      releaseNo: meta.releaseNo || '',
      releaseDate: meta.releaseDate ? parseFlexibleDateToIso(meta.releaseDate, calendar) : '',
      supplier: meta.supplier || '',
      dispatchLocation: meta.dispatchLocation || '',
      billOfLadingNo: meta.billOfLadingNo || '',
      vehicleNo: meta.vehicleNo ? extractVehiclePlate(meta.vehicleNo) : '',
      driverName: meta.driverName || '',
      island: meta.island || '',
      system: meta.system || '',
      subSystem: meta.subSystem || '',
      unit: meta.unit || '',
    };

    for (let r = headerIdx + 1; r < matrix.length; r += 1) {
      const row = matrix[r];
      if (!Array.isArray(row) || row.every((c) => !String(c || '').trim())) continue;
      if (isSummaryFooterRow(row)) continue;

      const pkCell = getCell(row, 'packingListNo');
      if (pkCell && !header.packingListNo) header.packingListNo = pkCell;
      const supCell = getCell(row, 'supplier');
      if (supCell && !header.supplier) header.supplier = supCell;
      const dispCell = getCell(row, 'dispatchLocation');
      if (dispCell && !header.dispatchLocation) header.dispatchLocation = dispCell;
      const arrCell = getCell(row, 'arrivalDate');
      if (arrCell && !header.arrivalDate) header.arrivalDate = parseFlexibleDateToIso(arrCell, calendar);
      const relCell = getCell(row, 'releaseNo');
      if (relCell && !header.releaseNo) header.releaseNo = relCell;
      const blCell = getCell(row, 'billOfLadingNo');
      if (blCell && !header.billOfLadingNo) header.billOfLadingNo = blCell;
      const vehCell = getCell(row, 'vehicleNo');
      if (vehCell && !header.vehicleNo) header.vehicleNo = extractVehiclePlate(vehCell);
      const drvCell = getCell(row, 'driverName');
      if (drvCell && !header.driverName) header.driverName = drvCell;

      const rawPkgNo = getCell(row, 'packageNo');
      const rawDesc = getCell(row, 'itemDescription');
      const rawPkgType = getCell(row, 'packageType');
      const rawCount = getCell(row, 'itemCount');
      const rawGross = getCell(row, 'grossWeight');
      const rawNet = getCell(row, 'netWeight');

      // Skip rows that have neither package number nor description nor weight
      if (!rawPkgNo && !rawDesc && !rawGross && !rawPkgType) continue;

      const rowConf: Record<string, CellConfidenceLevel> = {};
      const rowWarns: string[] = [];

      const packageNo = rawPkgNo || String(packages.length + 1);
      rowConf.packageNo = rawPkgNo ? baseConf.packageNo || 'high' : 'low';
      if (!rawPkgNo) rowWarns.push('شماره نگله در ردیف خالی بود و به‌صورت ترتیبی پیشنهاد شد.');

      const packageType = normalizePackageTypeLabel(rawPkgType, lang);
      rowConf.packageType = packageType ? baseConf.packageType || 'high' : 'low';
      if (!packageType) rowWarns.push('نوع بسته‌بندی مشخص نیست.');

      const parsedCount = parseLooseNumber(rawCount);
      const itemCount = parsedCount !== null && parsedCount > 0 ? Math.round(parsedCount) : null;
      rowConf.itemCount = itemCount !== null ? baseConf.itemCount || 'high' : 'medium';

      const itemDescription = rawDesc;
      rowConf.itemDescription = itemDescription ? baseConf.itemDescription || 'high' : 'low';
      if (!itemDescription) rowWarns.push('شرح کالا خالی است.');

      const grossWeight = parseLooseNumber(rawGross);
      const netWeight = parseLooseNumber(rawNet);
      rowConf.grossWeight = grossWeight !== null ? baseConf.grossWeight || 'high' : 'medium';
      rowConf.netWeight = netWeight !== null ? baseConf.netWeight || 'high' : 'medium';
      if (grossWeight !== null && netWeight !== null && netWeight > grossWeight) {
        rowWarns.push('وزن خالص از وزن ناخالص بیشتر است؛ لطفاً بررسی شود.');
        rowConf.netWeight = 'low';
      }

      let lDim = convertDimToMeters(getCell(row, 'lengthCm'), 'lengthCm');
      let wDim = convertDimToMeters(getCell(row, 'widthCm'), 'widthCm');
      let hDim = convertDimToMeters(getCell(row, 'heightCm'), 'heightCm');
      if (lDim.val === null && wDim.val === null && hDim.val === null) {
        const comb = parseCombinedDimensions(getCell(row, 'dimensionsCombined'));
        if (comb.l !== null) {
          lDim = { val: comb.l, converted: comb.assumedCm };
          wDim = { val: comb.w, converted: comb.assumedCm };
          hDim = { val: comb.h, converted: comb.assumedCm };
        }
      }
      if (lDim.converted || wDim.converted || hDim.converted) {
        rowConf.lengthCm = 'medium';
      }

      const island = getCell(row, 'island') || header.island || '';
      const system = getCell(row, 'system') || header.system || '';
      const subSystem = getCell(row, 'subSystem') || header.subSystem || '';
      const unit = getCell(row, 'unit') || header.unit || '';
      if (island && !header.island) header.island = island;
      if (system && !header.system) header.system = system;
      if (subSystem && !header.subSystem) header.subSystem = subSystem;
      if (unit && !header.unit) header.unit = unit;

      packages.push({
        packageNo,
        packageType,
        itemCount,
        itemDescription,
        island,
        system,
        subSystem,
        unit,
        grossWeight,
        netWeight,
        lengthCm: lDim.val,
        widthCm: wDim.val,
        heightCm: hDim.val,
        confidence: rowConf,
        warnings: rowWarns.length > 0 ? rowWarns : undefined,
      });
    }

    const headerConfidence: Record<string, CellConfidenceLevel> = {
      packingListNo: header.packingListNo ? 'high' : 'low',
      supplier: header.supplier ? 'high' : 'low',
      dispatchLocation: header.dispatchLocation ? 'high' : 'medium',
      arrivalDate: header.arrivalDate ? 'high' : 'medium',
    };

    return {
      summary:
        lang === 'en'
          ? `Extracted ${packages.length} package rows deterministically across full sheet`
          : `${packages.length.toLocaleString('fa-IR')} ردیف نگله از کل شیت با نگاشت هوشمند استخراج شد`,
      ...header,
      header,
      packages,
      engine,
      route,
      offlineFallback: engine === 'local',
      warnings: topWarnings.length > 0 ? topWarnings : undefined,
      confidenceByField: headerConfidence,
      columnMapping: mapping,
    };
  }

  // Detailed target
  const items: SmartDetailedItemLine[] = [];
  let shipmentNo = meta.packingListNo || meta.shipmentNo || '';
  let packageNo = meta.packageNo || '';

  for (let r = headerIdx + 1; r < matrix.length; r += 1) {
    const row = matrix[r];
    if (!Array.isArray(row) || row.every((c) => !String(c || '').trim())) continue;
    if (isSummaryFooterRow(row)) continue;

    const sCell = getCell(row, 'shipmentNo');
    if (sCell && !shipmentNo) shipmentNo = sCell;
    const pCell = getCell(row, 'packageNo');
    if (pCell && !packageNo) packageNo = pCell;

    const rawDesc = getCell(row, 'description');
    const rawCode = getCell(row, 'itemCode');
    const rawQty = getCell(row, 'packingQty');
    if (!rawDesc && !rawCode && !rawQty) continue;

    const rowConf: Record<string, CellConfidenceLevel> = {};
    const rowWarns: string[] = [];

    const itemNo = getCell(row, 'itemNo') || String(items.length + 1);
    const description = rawDesc || rawCode;
    rowConf.description = rawDesc ? baseConf.description || 'high' : 'low';
    if (!rawDesc) rowWarns.push('شرح کالا در ردیف خالی است.');

    const generalDescription =
      getCell(row, 'generalDescription') || inferGeneralDescription(description);
    const packingQty = parseLooseNumber(rawQty);
    rowConf.packingQty = packingQty !== null ? baseConf.packingQty || 'high' : 'low';
    if (packingQty === null) rowWarns.push('مقدار پکینگ مشخص نیست.');

    const actualQty = parseLooseNumber(getCell(row, 'actualQty'));
    const damagedQty = parseLooseNumber(getCell(row, 'damagedQty'));
    const rawUnit = getCell(row, 'countingUnit');
    const countingUnit = normalizeCountingUnitToFa(rawUnit) || 'عدد';
    rowConf.countingUnit = rawUnit ? 'high' : 'medium';

    const notes = getCell(row, 'notes');
    const inferred = inferItemClassification(description, notes, generalDescription);
    const prodRaw = getCell(row, 'productionDate');
    const expRaw = getCell(row, 'expirationDate');

    items.push({
      itemNo,
      description,
      generalDescription,
      itemCode: rawCode,
      mtoRef: getCell(row, 'mtoRef'),
      size: getCell(row, 'size'),
      packingQty,
      actualQty,
      damagedQty,
      countingUnit,
      itemCategory: inferred.itemCategory,
      chemicalType: inferred.itemCategory === 'chemicals' ? inferred.chemicalType : '',
      productionDate: prodRaw ? parseFlexibleDateToIso(prodRaw, calendar) : '',
      expirationDate: expRaw ? parseFlexibleDateToIso(expRaw, calendar) : '',
      notes,
      confidence: rowConf,
      warnings: rowWarns.length > 0 ? rowWarns : undefined,
    });
  }

  return {
    summary:
      lang === 'en'
        ? `Extracted ${items.length} detailed equipment rows across full sheet`
        : `${items.length.toLocaleString('fa-IR')} قلم تجهیز از کل شیت با نگاشت هوشمند استخراج شد`,
    shipmentNo,
    packageNo,
    arrivalDate: meta.arrivalDate ? parseFlexibleDateToIso(meta.arrivalDate, calendar) : '',
    supplier: meta.supplier || '',
    origin: meta.dispatchLocation || '',
    island: meta.island || '',
    system: meta.system || '',
    subSystem: meta.subSystem || '',
    unit: meta.unit || '',
    items,
    engine,
    route,
    offlineFallback: engine === 'local',
    warnings: topWarnings.length > 0 ? topWarnings : undefined,
    confidenceByField: {
      shipmentNo: shipmentNo ? 'high' : 'medium',
      packageNo: packageNo ? 'high' : 'medium',
    },
    columnMapping: mapping,
  };
}

// ---------------- PERSIAN / ENGLISH TEXT TO FORM FIELDS ----------------

function matchCanonicalOption(rawValue: string, options: readonly string[]): { value: string; exact: boolean } {
  const clean = normalizeHeaderToken(rawValue);
  if (!clean) return { value: '', exact: false };
  for (const opt of options) {
    if (normalizeHeaderToken(opt) === clean) {
      return { value: opt, exact: true };
    }
  }
  // Check Persian/English package type alias
  const faPkg = normalizePackageTypeLabel(rawValue, 'fa');
  for (const opt of options) {
    if (normalizeHeaderToken(opt) === normalizeHeaderToken(faPkg)) {
      return { value: opt, exact: true };
    }
  }
  for (const opt of options) {
    const nOpt = normalizeHeaderToken(opt);
    if (nOpt && (nOpt.includes(clean) || clean.includes(nOpt))) {
      return { value: opt, exact: false };
    }
  }
  return { value: rawValue.trim(), exact: false };
}

/**
 * Strictly validates and normalizes extracted text-to-fields values against the active form's fieldSchema.
 * Strips any hallucinated/undeclared keys, enforces types, and snaps options where matched.
 */
export function validateAndNormalizeTextFieldValues(
  rawFields: Record<string, unknown>,
  fieldSchema: FieldSchemaDescriptor[],
  calendar: CalendarMode = 'jalali',
): {
  fields: Record<string, string | number>;
  fieldConfidence: Record<string, CellConfidenceLevel>;
  updatedKeys: string[];
  warnings: string[];
} {
  const schemaMap = new Map<string, FieldSchemaDescriptor>();
  for (const f of fieldSchema) {
    if (f && typeof f.key === 'string' && f.key.trim()) {
      schemaMap.set(f.key.trim(), f);
    }
  }

  const fields: Record<string, string | number> = {};
  const fieldConfidence: Record<string, CellConfidenceLevel> = {};
  const updatedKeys: string[] = [];
  const warnings: string[] = [];

  for (const [key, rawVal] of Object.entries(rawFields || {})) {
    const def = schemaMap.get(key);
    if (!def) continue;
    if (rawVal === null || rawVal === undefined) continue;
    const strVal = String(rawVal).trim();
    if (!strVal) continue;

    if (def.type === 'integer') {
      const n = parseLooseNumber(strVal);
      if (n === null || !Number.isFinite(n)) {
        warnings.push(`مقدار فیلد «${def.labelFa}» عددی نبود و نادیده گرفته شد.`);
        continue;
      }
      fields[key] = Math.max(0, Math.round(n));
      fieldConfidence[key] = 'high';
      updatedKeys.push(key);
    } else if (def.type === 'number') {
      const n = parseLooseNumber(strVal);
      if (n === null || !Number.isFinite(n)) {
        warnings.push(`مقدار فیلد «${def.labelFa}» عددی نبود و نادیده گرفته شد.`);
        continue;
      }
      fields[key] = n;
      fieldConfidence[key] = 'high';
      updatedKeys.push(key);
    } else if (def.type === 'date') {
      const iso =
        strVal === 'امروز' || strVal.toLowerCase() === 'today'
          ? getTodayIso()
          : parseFlexibleDateToIso(strVal, calendar);
      if (!iso) {
        warnings.push(`تاریخ تشخیص‌داده‌شده برای «${def.labelFa}» معتبر نبود.`);
        continue;
      }
      fields[key] = iso;
      fieldConfidence[key] = 'high';
      updatedKeys.push(key);
    } else if (def.type === 'plate') {
      const plate = extractVehiclePlate(strVal) || strVal;
      fields[key] = plate;
      fieldConfidence[key] = /\d{1,2}\s*ایران\s*\d{3}\s*[\u0600-\u06FF]\s*\d{2}/.test(plate)
        ? 'high'
        : 'medium';
      updatedKeys.push(key);
    } else {
      if (Array.isArray(def.options) && def.options.length > 0) {
        const matched = matchCanonicalOption(strVal, def.options);
        if (matched.value) {
          fields[key] = matched.value;
          fieldConfidence[key] = matched.exact ? 'high' : 'medium';
          if (!matched.exact && !def.options.includes(matched.value)) {
            warnings.push(`مقدار «${matched.value}» برای فیلد «${def.labelFa}» در فهرست پیشنهادی نبود؛ لطفاً بررسی کنید.`);
          }
          updatedKeys.push(key);
        }
      } else {
        fields[key] = strVal;
        fieldConfidence[key] = 'high';
        updatedKeys.push(key);
      }
    }
  }

  return { fields, fieldConfidence, updatedKeys, warnings };
}

/**
 * Deterministic local Persian & English natural-language command mapper for text-to-fields.
 */
export function mapTextToFormFieldsLocally(
  rawText: string,
  fieldSchema: FieldSchemaDescriptor[],
  target: 'general' | 'detailed' = 'general',
  calendar: CalendarMode = 'jalali',
): TextToFieldsResult {
  const transcript = cleanText(rawText);
  if (!transcript) {
    return {
      transcript: '',
      fields: {},
      fieldConfidence: {},
      updatedKeys: [],
      warnings: ['متنی برای نگاشت به فیلدهای فرم وارد نشده است.'],
      engine: 'local',
      route: 'local',
    };
  }

  const stopLookahead =
    '(?=\\s*(?:شماره\\s*پکینگ|پکینگ\\s*لیست|پکینگ|تامین|تأمین|درخواست\\s*کننده|محل\\s*ارسال|مبدا|مبدأ|تاریخ|ریلیز|نگله|پکیج|نوع\\s*بسته|تعداد\\s*بسته|تعداد\\s*اقلام|تعداد|مقدار|شرح\\s*کلی|شرح\\s*کالا|شرح|جزیره|سیستم|ساب\\s*سیستم|واحد|بارنامه|مدل\\s*خودرو|نوع\\s*خودرو|پلاک|شماره\\s*خودرو|خودرو|راننده|کرایه|باسکول|وزن|طول|عرض|ارتفاع|کد\\s*کالا|سایز|صورتجلسه|مواد|انقضا|تولید|supplier|origin|dispatch|package|packing|item|qty|quantity|island|system|unit|weight|driver|plate|vehicle|freight|$|\\n|،|,))';

  const extracted: Record<string, unknown> = {};

  // Use general/detailed offline extractor first for canonical warehouse patterns
  const base = extractEquipmentOffline({
    target,
    mode: 'text',
    textData: transcript,
    calendar,
  });

  if (target === 'general') {
    const g = base as GeneralAiExtractionResult;
    if (g.packingListNo) extracted.packingListNo = g.packingListNo;
    if (g.arrivalDate) extracted.arrivalDate = g.arrivalDate;
    if (g.supplier) extracted.supplier = g.supplier;
    if (g.dispatchLocation) extracted.dispatchLocation = g.dispatchLocation;
    if (g.employerEntryMinutesNo) extracted.employerEntryMinutesNo = g.employerEntryMinutesNo;
    if (g.billOfLadingNo) extracted.billOfLadingNo = g.billOfLadingNo;
    if (g.vehicleNo) extracted.vehicleNo = g.vehicleNo;
    if (g.freightCost !== null && g.freightCost !== undefined) extracted.freightCost = g.freightCost;
    if (g.driverName) extracted.driverName = g.driverName;

    const requester = extractRegexGroup(transcript, [
      new RegExp(`(?:درخواست\\s*کننده|پیمانکار|requester|contractor)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
    ]);
    if (requester) extracted.requester = requester;

    const releaseNo = extractRegexGroup(transcript, [
      /(?:شماره\s*ریلیز|ریلیز\s*نوت|ریلیز|release\s*(?:note|no|#)?)\s*[:：=#]?\s*([A-Za-z0-9_/-]+)/i,
    ]);
    if (releaseNo) extracted.releaseNo = releaseNo;

    const vehicleModel = extractRegexGroup(transcript, [
      new RegExp(`(?:مدل\\s*خودرو|نوع\\s*خودرو|وسیله\\s*نقلیه|vehicle\\s*model)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
    ]);
    if (vehicleModel) extracted.vehicleModel = vehicleModel;

    const weighbridgeWeight = extractNumberGroup(transcript, [
      /(?:وزن\s*باسکول(?:\s*سایت)?|باسکول|weighbridge(?:\s*weight)?)\s*[:：=]?\s*([\d,،.]+)/i,
    ]);
    if (weighbridgeWeight !== null) extracted.weighbridgeWeight = weighbridgeWeight;

    const pkg0 = g.packages?.[0];
    if (pkg0) {
      if (pkg0.packageNo) extracted.packageNo = pkg0.packageNo;
      if (pkg0.packageType) extracted.packageType = normalizePackageTypeLabel(pkg0.packageType, 'fa');
      if (pkg0.itemCount !== null && pkg0.itemCount !== undefined) extracted.itemCount = pkg0.itemCount;
      if (pkg0.itemDescription) extracted.itemDescription = pkg0.itemDescription;
      if (pkg0.island) extracted.island = pkg0.island;
      if (pkg0.system) extracted.system = pkg0.system;
      if (pkg0.subSystem) extracted.subSystem = pkg0.subSystem;
      if (pkg0.unit) extracted.unit = pkg0.unit;
      if (pkg0.grossWeight !== null && pkg0.grossWeight !== undefined) extracted.grossWeight = pkg0.grossWeight;
      if (pkg0.netWeight !== null && pkg0.netWeight !== undefined) extracted.netWeight = pkg0.netWeight;
      if (pkg0.lengthCm !== null && pkg0.lengthCm !== undefined) extracted.lengthCm = pkg0.lengthCm;
      if (pkg0.widthCm !== null && pkg0.widthCm !== undefined) extracted.widthCm = pkg0.widthCm;
      if (pkg0.heightCm !== null && pkg0.heightCm !== undefined) extracted.heightCm = pkg0.heightCm;
    }
  } else {
    const d = base as DetailedAiExtractionResult;
    if (d.shipmentNo) extracted.shipmentNo = d.shipmentNo;
    if (d.packageNo) extracted.packageNo = d.packageNo;
    if (d.arrivalDate) extracted.arrivalDate = d.arrivalDate;
    if (d.supplier) extracted.supplier = d.supplier;
    if (d.origin) extracted.origin = d.origin;
    if (d.island) extracted.island = d.island;
    if (d.system) extracted.system = d.system;
    if (d.subSystem) extracted.subSystem = d.subSystem;
    if (d.unit) extracted.unit = d.unit;
    const it0 = d.items?.[0];
    if (it0) {
      if (it0.itemNo) extracted.itemNo = it0.itemNo;
      if (it0.description) extracted.description = it0.description;
      if (it0.generalDescription) extracted.generalDescription = it0.generalDescription;
      if (it0.itemCode) extracted.itemCode = it0.itemCode;
      if (it0.size) extracted.size = it0.size;
      if (it0.packingQty !== null && it0.packingQty !== undefined) extracted.packingQty = it0.packingQty;
      if (it0.countingUnit) extracted.countingUnit = it0.countingUnit;
      if (it0.itemCategory) extracted.itemCategory = it0.itemCategory;
      if (it0.chemicalType) extracted.chemicalType = it0.chemicalType;
    }
  }

  // Also check any custom fieldSchema labels directly (e.g., "labelFa : value")
  for (const field of fieldSchema) {
    if (extracted[field.key] !== undefined) continue;
    const escapedFa = field.labelFa.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const patterns: RegExp[] = [
      new RegExp(`${escapedFa}\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
    ];
    if (field.labelEn) {
      const escapedEn = field.labelEn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      patterns.push(new RegExp(`${escapedEn}\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'));
    }
    const found = extractRegexGroup(transcript, patterns);
    if (found) extracted[field.key] = found;
  }

  const normalized = validateAndNormalizeTextFieldValues(extracted, fieldSchema, calendar);
  if (normalized.updatedKeys.length === 0) {
    normalized.warnings.push(
      'فیلد مشخصی از متن دستور تشخیص داده نشد. نمونه: «شماره پکینگ PL-4020 تامین‌کننده زیمنس محل ارسال تهران».',
    );
  }

  return {
    transcript,
    fields: normalized.fields,
    fieldConfidence: normalized.fieldConfidence,
    updatedKeys: normalized.updatedKeys,
    warnings: normalized.warnings,
    engine: 'local',
    route: 'local',
  };
}

// ---------------- LEGACY TABULAR & OFFLINE FALLBACK ----------------

function tryTabularParse(
  text: string,
  target: 'general' | 'detailed',
  calendar: CalendarMode,
): GeneralAiExtractionResult | DetailedAiExtractionResult | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const isTsv = lines[0].includes('\t') && lines[1].includes('\t');
  const isCsv = lines[0].includes(',') && lines[1].includes(',');
  if (!isTsv && !isCsv) return null;

  const matrix = isTsv
    ? lines.map((l) => l.split('\t').map((c) => c.trim()))
    : parseCsvMatrix(text);

  if (matrix.length < 2) return null;

  if (target === 'general') {
    const parsed = parseGeneralCsv(matrix, calendar, 'smart-offline');
    if (parsed.rows.length > 0) {
      const first = parsed.rows[0];
      const header: SmartGeneralHeaderFields = {
        packingListNo: first.packingListNo,
        arrivalDate: first.arrivalDate,
        releaseNo: first.releaseNo,
        releaseDate: first.releaseDate,
        supplier: first.supplier,
        dispatchLocation: first.dispatchLocation,
        employerEntryMinutesNo: first.employerEntryMinutesNo,
        mapnaEntryMinutesNo: first.mapnaEntryMinutesNo,
        billOfLadingNo: first.billOfLadingNo,
        vehicleNo: first.vehicleNo,
        weighbridgeWeight: first.weighbridgeWeight,
        freightCost: first.freightCost,
        opiInvitationNo: first.opiInvitationNo,
        opiInvitationDate: first.opiInvitationDate,
        driverName: first.driverName,
        island: first.island,
        system: first.system,
        subSystem: first.subSystem,
        unit: first.unit,
      };
      return {
        summary: `استخراج ${parsed.rows.length} نگله از فایل جدولی`,
        ...header,
        header,
        packages: parsed.rows.map((r) => ({
          packageNo: r.packageNo,
          packageType: r.packageType,
          itemCount: r.itemCount,
          itemDescription: r.itemDescription,
          island: r.island,
          system: r.system,
          subSystem: r.subSystem,
          unit: r.unit,
          grossWeight: r.grossWeight,
          netWeight: r.netWeight,
          lengthCm: r.lengthCm,
          widthCm: r.widthCm,
          heightCm: r.heightCm,
        })),
        engine: 'local',
        route: 'spreadsheet_standard',
        offlineFallback: true,
      };
    }
    // Arbitrary headers fallback!
    const localMap = inferSpreadsheetColumnMappingLocally(matrix, 'general');
    if (Object.keys(localMap.columnMap).length >= 2) {
      return applyColumnMappingToMatrix(matrix, localMap, 'general', {
        calendar,
        engine: 'local',
        route: 'spreadsheet_hybrid',
      });
    }
    return null;
  }

  const parsed = parseDetailedCsv(matrix, calendar, 'smart-offline');
  if (parsed.rows.length > 0) {
    const first = parsed.rows[0];
    return {
      summary: `استخراج ${parsed.rows.length} قلم از فایل جدولی`,
      shipmentNo: first.shipmentNo,
      packageNo: first.packageNo,
      arrivalDate: first.arrivalDate,
      supplier: first.supplier,
      origin: first.origin,
      island: first.island,
      system: first.system,
      subSystem: first.subSystem,
      unit: first.unit,
      storageLocation: first.storageLocation,
      receiver: first.receiver,
      items: parsed.rows.map((r) => {
        const inferred = !r.itemCategory
          ? inferItemClassification(r.description, r.notes, r.generalDescription)
          : { itemCategory: r.itemCategory, chemicalType: '' };
        const finalCategory = r.itemCategory || inferred.itemCategory;
        return {
          itemNo: r.itemNo,
          description: r.description,
          generalDescription: r.generalDescription || inferGeneralDescription(r.description),
          itemCode: r.itemCode,
          size: r.size,
          packingQty: r.packingQty,
          countingUnit: normalizeCountingUnitToFa(r.countingUnit) || 'عدد',
          itemCategory: finalCategory,
          chemicalType: r.chemicalType || (finalCategory === 'chemicals' ? inferred.chemicalType : ''),
          productionDate: r.productionDate || '',
          expirationDate: r.expirationDate || '',
          notes: r.notes,
        };
      }),
      engine: 'local',
      route: 'spreadsheet_standard',
      offlineFallback: true,
    };
  }

  const localMap = inferSpreadsheetColumnMappingLocally(matrix, 'detailed');
  if (Object.keys(localMap.columnMap).length >= 2) {
    return applyColumnMappingToMatrix(matrix, localMap, 'detailed', {
      calendar,
      engine: 'local',
      route: 'spreadsheet_hybrid',
    });
  }
  return null;
}

/**
 * Fully offline deterministic extractor supporting text commands, pasted/uploaded text,
 * arbitrary-header CSV/TSV files, and basic PDF text extraction — works without any network or API key.
 */
export function extractEquipmentOffline(params: {
  target: 'general' | 'detailed';
  mode?: 'file' | 'scan' | 'text' | 'spreadsheet_map';
  textData?: string;
  base64Data?: string;
  mimeType?: string;
  calendar?: CalendarMode;
}): GeneralAiExtractionResult | DetailedAiExtractionResult {
  const calendar = params.calendar || 'jalali';
  const combinedRaw = [
    params.textData || '',
    params.base64Data ? decodeBase64ToText(params.base64Data, params.mimeType) : '',
  ]
    .filter(Boolean)
    .join('\n');

  const tabular = tryTabularParse(combinedRaw, params.target, calendar);
  if (tabular) return tabular;

  const text = cleanText(combinedRaw);
  const stopLookahead =
    '(?=\\s*(?:تامین|تأمین|محل ارسال|مبدا|مبدأ|تاریخ|نگله|پکیج|نوع بسته|تعداد اقلام|تعداد|مقدار|شرح کلی|شرح|جزیره|سیستم|ساب سیستم|واحد|بارنامه|پلاک|خودرو|راننده|کرایه|وزن|طول|عرض|ارتفاع|کد کالا|سایز|صورتجلسه|مواد|انقضا|تولید|supplier|origin|dispatch|package|packing|item|qty|quantity|island|system|unit|weight|$|\\n|،|,))';

  const packingListNo = extractRegexGroup(text, [
    new RegExp(
      `(?:شماره\\s*)?(?:پکینگ\\s*لیست|پکینگ|محموله|packing\\s*list(?:\\s*no)?|shipment(?:\\s*no)?|pl)\\s*[:：=#]?\\s*([A-Za-z0-9_/-]+)`,
      'i',
    ),
  ]);
  const packageNo = extractRegexGroup(text, [
    new RegExp(`(?:شماره\\s*)?(?:نگله|بسته|package\\s*(?:no|#)?|pkg)\\s*[:：=#]?\\s*([A-Za-z0-9_/-]+)`, 'i'),
  ]);
  const supplier = extractRegexGroup(text, [
    new RegExp(`(?:تامین\\s*کننده|تأمین\\s*کننده|فروشنده|supplier|vendor)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const dispatchLocation = extractRegexGroup(text, [
    new RegExp(`(?:محل\\s*ارسال|مبدا|مبدأ|شهر\\s*ارسال|dispatch(?:\\s*location)?|origin|from)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const arrivalDate = detectDateInText(text, calendar);
  const island = extractRegexGroup(text, [
    new RegExp(`(?:جزیره|island)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const subSystem = extractRegexGroup(text, [
    new RegExp(`(?:ساب\\s*سیستم|sub\\s*-?\\s*system)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const system = extractRegexGroup(text, [
    new RegExp(`(?:سیستم|system)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const unit = extractRegexGroup(text, [
    new RegExp(`(?:واحد\\s*نیروگاهی|واحد|unit)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);

  if (params.target === 'general') {
    const packageType = extractRegexGroup(text, [
      new RegExp(`(?:نوع\\s*بسته\\s*بندی|بسته\\s*بندی|package\\s*type)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
    ]);
    const itemCount = extractNumberGroup(text, [
      /(?:تعداد\s*اقلام\s*نگله|تعداد\s*اقلام|item\s*count)\s*[:：=]?\s*([\d,،.]+)/i,
    ]);
    const itemDescription = extractRegexGroup(text, [
      new RegExp(`(?:شرح\\s*کالا|توضیح\\s*کالا|کالا|description)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
    ]);
    const grossWeight = extractNumberGroup(text, [
      /(?:وزن\s*(?:پکینگ\s*)?ناخالص|gross(?:\s*weight)?)\s*[:：=]?\s*([\d,،.]+)/i,
    ]);
    const netWeight = extractNumberGroup(text, [
      /(?:وزن\s*(?:پکینگ\s*)?خالص|net(?:\s*weight)?)\s*[:：=]?\s*([\d,،.]+)/i,
    ]);
    const lengthCm = extractNumberGroup(text, [/(?:طول|length)\s*[:：=]?\s*([\d.]+)/i]);
    const widthCm = extractNumberGroup(text, [/(?:عرض|width)\s*[:：=]?\s*([\d.]+)/i]);
    const heightCm = extractNumberGroup(text, [/(?:ارتفاع|height)\s*[:：=]?\s*([\d.]+)/i]);
    const employerEntryMinutesNo = extractRegexGroup(text, [
      /(?:صورتجلسه(?:\s*ورود)?\s*کارفرما|employer\s*minutes(?:\s*no)?)\s*[:：=]?\s*(\d+)/i,
    ]);
    const mapnaEntryMinutesNo = extractRegexGroup(text, [
      /(?:صورتجلسه(?:\s*ورود)?\s*مپنا|mapna\s*minutes(?:\s*no)?)\s*[:：=]?\s*(\d+)/i,
    ]);
    const billOfLadingNo = extractRegexGroup(text, [
      /(?:شماره\s*بارنامه|بارنامه|waybill|bl)\s*[:：=#]?\s*([A-Za-z0-9_/-]+)/i,
    ]);
    const vehicleNo = extractVehiclePlate(text);
    const freightCost = extractNumberGroup(text, [
      /(?:مبلغ\s*کرایه\s*حمل|کرایه\s*حمل|freight(?:\s*cost)?)\s*[:：=]?\s*([\d,،٬]+)/i,
    ]);
    const driverName = extractRegexGroup(text, [
      new RegExp(`(?:نام\\s*راننده|راننده|driver)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
    ]);

    const header: SmartGeneralHeaderFields = {
      packingListNo,
      arrivalDate,
      supplier,
      dispatchLocation,
      employerEntryMinutesNo,
      mapnaEntryMinutesNo,
      billOfLadingNo,
      vehicleNo,
      freightCost,
      driverName,
      island,
      system,
      subSystem,
      unit,
    };

    const pkgLine: SmartGeneralPackageLine = {
      packageNo: packageNo || (packingListNo ? '1' : ''),
      packageType,
      itemCount,
      itemDescription: itemDescription || (!packingListNo && text.length < 180 ? text : ''),
      island,
      system,
      subSystem,
      unit,
      grossWeight,
      netWeight,
      lengthCm,
      widthCm,
      heightCm,
      confidence: {
        packageNo: packageNo ? 'high' : 'medium',
        itemDescription: itemDescription ? 'high' : 'low',
        packageType: packageType ? 'high' : 'low',
      },
    };

    return {
      summary: 'استخراج آفلاین مشخصات پکینگ لیست (پیش از ثبت می‌توانید فیلدها را بررسی و تکمیل کنید)',
      transcript: params.mode === 'text' ? text : undefined,
      ...header,
      header,
      packages: [pkgLine],
      engine: 'local',
      route: 'local',
      offlineFallback: true,
    };
  }

  // Detailed target extraction
  const itemNo =
    extractRegexGroup(text, [
      /(?:شماره\s*آیتم|آیتم|ردیف\s*آیتم|item\s*(?:no|#))\s*[:：=#]?\s*([A-Za-z0-9_/-]+)/i,
    ]) || '1';
  const description = extractRegexGroup(text, [
    new RegExp(`(?:شرح\\s*کالا|شرح\\s*دقیق|شرح|description)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const generalDescription =
    extractRegexGroup(text, [
      new RegExp(`(?:شرح\\s*کلی|general\\s*description)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
    ]) || inferGeneralDescription(description);
  const itemCode = extractRegexGroup(text, [
    /(?:کد\s*کالا|item\s*code|tag(?:\s*no)?)\s*[:：=#]?\s*([A-Za-z0-9_./-]+)/i,
  ]);
  const size = extractRegexGroup(text, [
    new RegExp(`(?:سایز|ابعاد|size)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const packingQty = extractNumberGroup(text, [
    /(?:مقدار\s*پکینگ|تعداد|مقدار|qty|quantity)\s*[:：=]?\s*([\d,،.]+)/i,
  ]);
  const countingUnit =
    normalizeCountingUnitToFa(
      extractRegexGroup(text, [
        /(?:واحد\s*شمارش|uom|counting\s*unit)\s*[:：=]?\s*([A-Za-z\u0600-\u06FF]+)/i,
      ]),
    ) || 'عدد';

  let itemCategory: DetailedEntry['itemCategory'] = '';
  if (/ماده\s*شیمیایی|مواد\s*شیمیایی|chemical/i.test(text)) itemCategory = 'chemicals';
  else if (/ابزار\s*(?:های\s*)?مخصوص|special\s*tool/i.test(text)) itemCategory = 'special_tools';
  else if (/لوازم\s*یدکی|قطعه\s*یدکی|spare\s*part/i.test(text)) itemCategory = 'spare_parts';

  const rawChemicalType = extractRegexGroup(text, [
    new RegExp(`(?:نوع\\s*ماده\\s*شیمیایی|ماده\\s*شیمیایی|chemical\\s*type)\\s*[:：=]?\\s*([^\\n]+?)${stopLookahead}`, 'i'),
  ]);
  const inferredCls = !itemCategory
    ? inferItemClassification(description || text, '', generalDescription)
    : { itemCategory, chemicalType: '' };
  itemCategory = itemCategory || (rawChemicalType ? 'chemicals' : inferredCls.itemCategory);
  const chemicalType = rawChemicalType || (itemCategory === 'chemicals' ? inferredCls.chemicalType : '');
  const prodRaw = extractRegexGroup(text, [
    /(?:تاریخ\s*تولید|production\s*date|mfg)\s*[:：=]?\s*([0-9\u06F0-\u06F9]{2,4}[./-][0-9\u06F0-\u06F9]{1,2}[./-][0-9\u06F0-\u06F9]{1,2})/i,
  ]);
  const expRaw = extractRegexGroup(text, [
    /(?:تاریخ\s*انقضا(?:ء)?|انقضا(?:ء)?|exp(?:iration)?(?:\s*date)?)\s*[:：=]?\s*([0-9\u06F0-\u06F9]{2,4}[./-][0-9\u06F0-\u06F9]{1,2}[./-][0-9\u06F0-\u06F9]{1,2})/i,
  ]);

  return {
    summary: 'استخراج آفلاین اقلام تجهیز (پیش از ثبت می‌توانید فیلدهای ناقص را تکمیل کنید)',
    transcript: params.mode === 'text' ? text : undefined,
    shipmentNo: packingListNo,
    packageNo,
    arrivalDate,
    supplier,
    origin: dispatchLocation,
    island,
    system,
    subSystem,
    unit,
    items: [
      {
        itemNo,
        description: description || (!packingListNo && text.length < 180 ? text : ''),
        generalDescription,
        itemCode,
        size,
        packingQty,
        countingUnit,
        itemCategory,
        chemicalType,
        productionDate: prodRaw ? parseFlexibleDateToIso(prodRaw, calendar) : '',
        expirationDate: expRaw ? parseFlexibleDateToIso(expRaw, calendar) : '',
        confidence: {
          description: description ? 'high' : 'low',
          packingQty: packingQty !== null ? 'high' : 'low',
        },
      },
    ],
    engine: 'local',
    route: 'local',
    offlineFallback: true,
  };
}
