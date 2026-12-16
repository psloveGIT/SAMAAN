import { createHash } from 'node:crypto';
import {
  dec,
  formatIranPlate,
  formatJalali,
  type ImportEntityAliasType,
  type ImportSheetType,
  isoToJalali,
  type LegacyMivEntryType,
  type MapnaStorageClass,
  normalizeCode,
  normalizeLetters,
  normalizeText,
  type ParsedLegacyMivEntry,
  parseDecimalInput,
  parseIranPlate,
  parseJalaliInput,
  roundTo,
  stripBidiControls,
  toLatinDigits,
} from '@samaan/shared';

export type AliasLookup = Partial<Record<ImportEntityAliasType, ReadonlyMap<string, string>>>;

export interface NormalizedValue<T> {
  value: T;
  changed: boolean;
}

const BUILTIN_UOM_ALIASES: Readonly<Record<string, string>> = {
  PC: 'PCS',
  PCS: 'PCS',
  'PCS.': 'PCS',
  PIECE: 'PCS',
  PIECES: 'PCS',
  EA: 'PCS',
  EACH: 'PCS',
  NO: 'PCS',
  'NO.': 'PCS',
  NOS: 'PCS',
  NUM: 'PCS',
  عدد: 'PCS',
  حلقه: 'PCS',
  شاخه: 'PCS',
  M: 'M',
  MTR: 'M',
  MTRS: 'M',
  METER: 'M',
  METERS: 'M',
  متر: 'M',
  KG: 'KG',
  KGS: 'KG',
  KILO: 'KG',
  کیلو: 'KG',
  کیلوگرم: 'KG',
  SET: 'SET',
  SETS: 'SET',
  ست: 'SET',
  دست: 'SET',
  مجموعه: 'SET',
  LOT: 'LOT',
  LOTS: 'LOT',
  لات: 'LOT',
  BOX: 'BOX',
  BOXES: 'BOX',
  جعبه: 'BOX',
  DRUM: 'DRUM',
  DRUMS: 'DRUM',
  قرقره: 'DRUM',
  بشکه: 'DRUM',
  L: 'L',
  LTR: 'L',
  LTRS: 'L',
  LITER: 'L',
  LITRE: 'L',
  لیتر: 'L',
  TON: 'TON',
  TONS: 'TON',
  MT: 'TON',
  تن: 'TON',
  PAIR: 'PAIR',
  PAIRS: 'PAIR',
  PR: 'PAIR',
  جفت: 'PAIR',
  ROLL: 'ROLL',
  ROLLS: 'ROLL',
  رول: 'ROLL',
  SHT: 'SHEET',
  SHEET: 'SHEET',
  SHEETS: 'SHEET',
  ورق: 'SHEET',
  M2: 'M2',
  SQM: 'M2',
  M3: 'M3',
  CBM: 'M3',
  BAG: 'BAG',
  کیسه: 'BAG',
  CAN: 'CAN',
  قوطی: 'CAN',
  گالن: 'CAN',
  PACK: 'PACK',
  PK: 'PACK',
  PKG: 'PACK',
  بسته: 'PACK',
  LENGTH: 'LEN',
  LEN: 'LEN',
};

const BUILTIN_STATUS_ALIASES: Readonly<Record<string, string>> = {
  CLOSE: 'CLOSED',
  CLOSED: 'CLOSED',
  DONE: 'CLOSED',
  COMPLETE: 'CLOSED',
  COMPLETED: 'CLOSED',
  OK: 'CLOSED',
  بسته: 'CLOSED',
  تکمیل: 'CLOSED',
  تکمیل‌شده: 'CLOSED',
  انجام: 'CLOSED',
  OPEN: 'OPEN',
  OPENED: 'OPEN',
  ACTIVE: 'OPEN',
  باز: 'OPEN',
  جاری: 'OPEN',
  PENDING: 'PENDING',
  WAIT: 'PENDING',
  WAITING: 'PENDING',
  HOLD: 'PENDING',
  درانتظار: 'PENDING',
  'در انتظار': 'PENDING',
  'IN TRANSIT': 'IN_TRANSIT',
  'IN-TRANSIT': 'IN_TRANSIT',
  IN_TRANSIT: 'IN_TRANSIT',
  TRANSIT: 'IN_TRANSIT',
  'در راه': 'IN_TRANSIT',
  ARRIVED: 'ARRIVED',
  RECEIVED: 'ARRIVED',
  رسیده: 'ARRIVED',
  'وارد شده': 'ARRIVED',
  PLANNED: 'PLANNED',
  PLAN: 'PLANNED',
  برنامه‌ریزی: 'PLANNED',
  CANCEL: 'CANCELLED',
  CANCELLED: 'CANCELLED',
  CANCELED: 'CANCELLED',
  لغو: 'CANCELLED',
  باطل: 'CANCELLED',
  'N/A': 'NA',
  NA: 'NA',
  NONE: 'NA',
  NO: 'NA',
  ندارد: 'NA',
  'WITHOUT MER': 'NA',
  CLEAN: 'CLOSED',
  PARTIAL: 'PARTIAL',
  ناقص: 'PARTIAL',
  جزیی: 'PARTIAL',
  جزئی: 'PARTIAL',
};

const BUILTIN_UNIT_ALIASES: Readonly<Record<string, string>> = {
  '1': 'GAS1',
  U1: 'GAS1',
  GT1: 'GAS1',
  GTG1: 'GAS1',
  G1: 'GAS1',
  GAS1: 'GAS1',
  'GAS 1': 'GAS1',
  'واحد 1': 'GAS1',
  'گاز 1': 'GAS1',
  '2': 'GAS2',
  U2: 'GAS2',
  GT2: 'GAS2',
  GTG2: 'GAS2',
  G2: 'GAS2',
  GAS2: 'GAS2',
  'GAS 2': 'GAS2',
  'واحد 2': 'GAS2',
  'گاز 2': 'GAS2',
  '3': 'STEAM1',
  U3: 'STEAM1',
  ST: 'STEAM1',
  ST1: 'STEAM1',
  STEAM: 'STEAM1',
  STEAM1: 'STEAM1',
  'STEAM 1': 'STEAM1',
  بخار: 'STEAM1',
  'بخار 1': 'STEAM1',
  '4': 'STEAM2',
  ST2: 'STEAM2',
  STEAM2: 'STEAM2',
  'STEAM 2': 'STEAM2',
  'بخار 2': 'STEAM2',
  STG: 'STG',
  HRSG: 'HRSG',
  HRSG1: 'HRSG',
  HRSG2: 'HRSG',
  بویلر: 'HRSG',
  C: 'COMMON',
  COM: 'COMMON',
  COMMON: 'COMMON',
  BOP: 'COMMON',
  مشترک: 'COMMON',
  عمومی: 'COMMON',
  SUB: 'SUBSTATION',
  SUBSTATION: 'SUBSTATION',
  'پست برق': 'SUBSTATION',
  پست: 'SUBSTATION',
};

const BUILTIN_TYPO_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bAuxilary\b/gi, 'Auxiliary'],
  [/\bLatteral\b/gi, 'Lateral'],
  [/\bExpantion\b/gi, 'Expansion'],
  [/\bMd1\b/g, 'MD1'],
  [/\bmd1\b/g, 'MD1'],
  [/\bBusduct\b/gi, 'Bus Duct'],
];

const PLACEHOLDER_QUESTION_REGEX = /^[?؟]+$/;
const PLACEHOLDER_EMPTY_REGEX = /^(-|–|—|_)$/;

export function normalizeHeaderKey(raw: string): string {
  return toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\u200C/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[()[\]{}:،,;؛/\\._\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeAliasKey(raw: string): string {
  return toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\u200C/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function extractCellText(value: unknown, preserveNewlines = false): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const normalized = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    return preserveNewlines ? normalized.trim() : normalized.replace(/\s+/g, ' ').trim();
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      const joined = obj.richText
        .map((part) =>
          part && typeof part === 'object' ? String((part as { text?: unknown }).text ?? '') : '',
        )
        .join('');
      return extractCellText(joined, preserveNewlines);
    }
    if ('result' in obj && obj.result !== undefined) {
      return extractCellText(obj.result, preserveNewlines);
    }
    if (typeof obj.text === 'string') {
      return extractCellText(obj.text, preserveNewlines);
    }
  }
  return '';
}

export function isQuestionPlaceholder(text: string): boolean {
  return PLACEHOLDER_QUESTION_REGEX.test(text.trim());
}

export function isEmptyPlaceholder(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length === 0 || PLACEHOLDER_EMPTY_REGEX.test(trimmed);
}

export function normalizeTrackingCode(raw: string): NormalizedValue<string> {
  const base = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s*-\s*/g, '-')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return {
    value: base,
    changed: base !== raw.trim(),
  };
}

export function applyTypoCleanup(raw: string): NormalizedValue<string> {
  let out = normalizeText(raw);
  for (const [pattern, replacement] of BUILTIN_TYPO_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  out = out.trim();
  return { value: out, changed: out !== raw.trim() };
}

export function applyEntityAlias(
  raw: string,
  aliasType: ImportEntityAliasType | undefined,
  aliasLookup?: AliasLookup,
): NormalizedValue<string> {
  const cleaned = applyTypoCleanup(raw);
  if (!aliasType || !aliasLookup) return cleaned;
  const table = aliasLookup[aliasType];
  if (!table) return cleaned;
  const key = normalizeAliasKey(cleaned.value);
  const mapped = table.get(key);
  if (mapped !== undefined) {
    return { value: mapped, changed: mapped !== raw.trim() };
  }
  return cleaned;
}

export function normalizeUom(raw: string, aliasLookup?: AliasLookup): NormalizedValue<string> {
  const trimmed = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, ' ')
    .trim();
  const key = trimmed.toUpperCase();
  const custom = aliasLookup?.uom?.get(normalizeAliasKey(trimmed));
  if (custom) {
    return { value: custom, changed: custom !== raw.trim() };
  }
  const canonical = BUILTIN_UOM_ALIASES[key] ?? BUILTIN_UOM_ALIASES[trimmed] ?? key;
  return { value: canonical, changed: canonical !== raw.trim() };
}

export function normalizeStatus(raw: string, aliasLookup?: AliasLookup): NormalizedValue<string> {
  const trimmed = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, ' ')
    .trim();
  const key = trimmed.toUpperCase();
  const custom = aliasLookup?.status?.get(normalizeAliasKey(trimmed));
  if (custom) {
    return { value: custom, changed: custom !== raw.trim() };
  }
  const canonical = BUILTIN_STATUS_ALIASES[key] ?? BUILTIN_STATUS_ALIASES[trimmed] ?? key;
  return { value: canonical, changed: canonical !== raw.trim() };
}

export function normalizeUnitCode(raw: string, aliasLookup?: AliasLookup): NormalizedValue<string> {
  const trimmed = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, ' ')
    .trim();
  const custom = aliasLookup?.unit?.get(normalizeAliasKey(trimmed));
  if (custom) {
    return { value: custom, changed: custom !== raw.trim() };
  }
  const key = trimmed.toUpperCase();
  const canonical = BUILTIN_UNIT_ALIASES[key] ?? BUILTIN_UNIT_ALIASES[trimmed] ?? key;
  return { value: canonical, changed: canonical !== raw.trim() };
}

export interface StorageClassResult {
  value: MapnaStorageClass | null;
  changed: boolean;
  invalid: boolean;
}

const VALID_MD1_CLASSES = new Set<MapnaStorageClass>(['A', 'B', 'C', 'D']);

/**
 * Normalizes official MAPNA MD1 storage classes (A, B, C, D ONLY).
 * Rejects any legacy non-MD1 class label cleanly with `invalid: true`.
 */
export function normalizeStorageClass(raw: string, aliasLookup?: AliasLookup): StorageClassResult {
  const trimmed = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed) return { value: null, changed: false, invalid: false };

  const custom = aliasLookup?.storage_class?.get(normalizeAliasKey(trimmed));
  const candidate = (custom ?? trimmed).toUpperCase();

  const direct = candidate as MapnaStorageClass;
  if (VALID_MD1_CLASSES.has(direct)) {
    return { value: direct, changed: direct !== raw.trim(), invalid: false };
  }

  const match =
    /^(?:MAPNA|MD1|CLASS|کلاس)(?:\s*[-:]?\s*(?:MAPNA|MD1|CLASS|کلاس))*\s*[-:]?\s*([ABCD])$/.exec(
      candidate,
    );
  if (match?.[1] && VALID_MD1_CLASSES.has(match[1] as MapnaStorageClass)) {
    const cls = match[1] as MapnaStorageClass;
    return { value: cls, changed: true, invalid: false };
  }

  return { value: null, changed: false, invalid: true };
}

export function normalizeBooleanFlag(raw: string | boolean | number): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  const cleaned = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return [
    '1',
    'true',
    'yes',
    'y',
    'بله',
    'آری',
    'دارد',
    'x',
    '✓',
    '✔',
    'hc',
    '5yr',
    'spare',
  ].includes(cleaned);
}

export type ParseLegacyDateResult =
  | {
      ok: true;
      iso: string;
      jalali: string;
      normalized: boolean;
      ruleCode?: 'TWO_DIGIT_JALALI' | 'EXCEL_SERIAL_DATE' | 'GREGORIAN_CONVERTED';
    }
  | { ok: false; error: 'impossible_date' | 'invalid_format' };

function formatJalaliParts(jy: number, jm: number, jd: number): string {
  return `${String(jy).padStart(4, '0')}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
}

function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20_000 || serial > 80_000) return null;
  const epochMs = Date.UTC(1899, 11, 30);
  const wholeDays = Math.floor(serial);
  const dt = new Date(epochMs + wholeDays * 86_400_000);
  if (Number.isNaN(dt.getTime())) return null;
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${String(y).padStart(4, '0')}-${m}-${d}`;
}

function isValidGregorian(gy: number, gm: number, gd: number): boolean {
  if (gm < 1 || gm > 12 || gd < 1 || gd > 31) return false;
  const dt = new Date(Date.UTC(gy, gm - 1, gd));
  return dt.getUTCFullYear() === gy && dt.getUTCMonth() === gm - 1 && dt.getUTCDate() === gd;
}

export function parseLegacyDate(
  raw: unknown,
  options: { pivot?: number } = {},
): ParseLegacyDateResult {
  const pivot = options.pivot ?? 50;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { ok: false, error: 'invalid_format' };
    const iso = `${String(raw.getUTCFullYear()).padStart(4, '0')}-${String(raw.getUTCMonth() + 1).padStart(2, '0')}-${String(raw.getUTCDate()).padStart(2, '0')}`;
    const j = isoToJalali(iso);
    return {
      ok: true,
      iso,
      jalali: formatJalaliParts(j.jy, j.jm, j.jd),
      normalized: true,
      ruleCode: 'GREGORIAN_CONVERTED',
    };
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const iso = excelSerialToIso(raw);
    if (!iso) return { ok: false, error: 'impossible_date' };
    const j = isoToJalali(iso);
    return {
      ok: true,
      iso,
      jalali: formatJalaliParts(j.jy, j.jm, j.jd),
      normalized: true,
      ruleCode: 'EXCEL_SERIAL_DATE',
    };
  }

  const text = toLatinDigits(normalizeLetters(stripBidiControls(String(raw ?? ''))))
    .trim()
    .replace(/[./\-\\]+$/g, '');

  if (!text) return { ok: false, error: 'invalid_format' };

  // Check ISO/Gregorian YYYY-MM-DD or YYYY/MM/DD (1900..2100)
  const gregMatch = /^(19\d{2}|20\d{2}|2100)[./-](\d{1,2})[./-](\d{1,2})(?:[T\s].*)?$/.exec(text);
  if (gregMatch) {
    const gy = Number(gregMatch[1]);
    const gm = Number(gregMatch[2]);
    const gd = Number(gregMatch[3]);
    if (!isValidGregorian(gy, gm, gd)) return { ok: false, error: 'impossible_date' };
    const iso = `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
    const j = isoToJalali(iso);
    return {
      ok: true,
      iso,
      jalali: formatJalaliParts(j.jy, j.jm, j.jd),
      normalized: false,
    };
  }

  // Handle backslash separators as well
  const slashNormalized = text.replace(/\\/g, '/');
  const twoDigitMatch = /^(\d{2})[./-](\d{1,2})[./-](\d{1,2})$/.exec(slashNormalized);
  const parsed = parseJalaliInput(slashNormalized, { pivot });
  if (parsed.ok) {
    const jalali = formatJalaliParts(parsed.jalali.jy, parsed.jalali.jm, parsed.jalali.jd);
    const hadTrailingSep = /[./\-\\]$/.test(String(raw ?? '').trim());
    const wasTwoDigit = twoDigitMatch !== null;
    if (wasTwoDigit || hadTrailingSep) {
      return {
        ok: true,
        iso: parsed.iso,
        jalali,
        normalized: true,
        ruleCode: 'TWO_DIGIT_JALALI',
      };
    }
    return {
      ok: true,
      iso: parsed.iso,
      jalali,
      normalized: jalali !== String(raw ?? '').trim(),
      ruleCode: jalali !== String(raw ?? '').trim() ? 'TWO_DIGIT_JALALI' : undefined,
    };
  }

  if (parsed.error === 'invalid_date') {
    return { ok: false, error: 'impossible_date' };
  }

  return { ok: false, error: 'invalid_format' };
}

export function isoToLegacyJalali(iso: string | null | undefined): string | null {
  if (!iso) return null;
  try {
    return formatJalali(iso, { digits: 'latin' });
  } catch {
    return iso;
  }
}

export type ParseLegacyDecimalResult =
  | { ok: true; value: string | null; floatArtifact: boolean; placeholder: boolean }
  | { ok: false };

const FLOAT_ARTIFACT_REGEX = /\.\d*(?:000000|999999)\d*$/;

export function parseLegacyDecimal(raw: unknown, scale: number): ParseLegacyDecimalResult {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null, floatArtifact: false, placeholder: false };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false };
    const asStr = String(raw);
    const floatArtifact = !Number.isInteger(raw) && FLOAT_ARTIFACT_REGEX.test(asStr);
    const cleaned = floatArtifact ? dec(raw).toSignificantDigits(15) : dec(raw);
    return {
      ok: true,
      value: roundTo(cleaned, scale),
      floatArtifact,
      placeholder: false,
    };
  }
  const text = extractCellText(raw);
  if (isQuestionPlaceholder(text)) {
    return { ok: true, value: null, floatArtifact: false, placeholder: true };
  }
  if (isEmptyPlaceholder(text)) {
    return { ok: true, value: null, floatArtifact: false, placeholder: false };
  }
  const parsed = parseDecimalInput(text);
  if (parsed === null) {
    return { ok: false };
  }
  const floatArtifact = FLOAT_ARTIFACT_REGEX.test(parsed);
  const cleaned = floatArtifact ? dec(parsed).toSignificantDigits(15) : dec(parsed);
  return {
    ok: true,
    value: roundTo(cleaned, scale),
    floatArtifact,
    placeholder: false,
  };
}

export function looksLikeDate(raw: string): boolean {
  const text = toLatinDigits(stripBidiControls(raw))
    .trim()
    .replace(/[./\-\\]+$/g, '');
  return /^(\d{2}|13\d{2}|14\d{2}|19\d{2}|20\d{2})[./\-\\](\d{1,2})[./\-\\](\d{1,2})$/.test(text);
}

const LOOSE_IRAN_PLATE_REGEX =
  /^(\d{2})\s*[-/]?\s*(الف|[بپتثجدزسشصطعفقکگلمنوهیژ])\s*[-/]?\s*(\d{3})\s*[-–/]?\s*(?:ایران)?\s*(\d{2})$/;

export function normalizeIranPlateLoose(raw: string): { formatted: string; valid: boolean } {
  const strict = parseIranPlate(raw);
  if (strict) {
    return { formatted: formatIranPlate(strict), valid: true };
  }
  const cleaned = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, ' ')
    .trim();
  const loose = LOOSE_IRAN_PLATE_REGEX.exec(cleaned);
  if (loose?.[1] && loose[2] && loose[3] && loose[4]) {
    return {
      formatted: `${loose[1]} ${loose[2]} ${loose[3]} - ایران ${loose[4]}`,
      valid: true,
    };
  }
  return { formatted: cleaned, valid: false };
}

export function looksLikeIranPlate(raw: string): boolean {
  if (!raw.trim()) return false;
  return normalizeIranPlateLoose(raw).valid;
}

export function looksLikeWaybill(raw: string): boolean {
  const cleaned = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, '')
    .trim()
    .toUpperCase();
  if (!cleaned || looksLikeIranPlate(raw)) return false;
  if (/^\d{5,16}$/.test(cleaned)) return true;
  if (/^(?:WB|BOL|BL|WAYBILL|بارنامه)[-/:]?\d{3,}$/.test(cleaned)) return true;
  return false;
}

export function looksLikeNonReleaseText(raw: string): boolean {
  const cleaned = normalizeText(raw);
  if (!cleaned) return false;
  // Multi-word Persian narrative text (e.g. "تأیید صورت جلسه ورود") rather than a release code
  const persianWords = cleaned.match(/[\u0600-\u06FF]{2,}/g) ?? [];
  const hasDigits = /\d/.test(toLatinDigits(cleaned));
  if (persianWords.length >= 2 && !hasDigits) return true;
  if (persianWords.length >= 3 && !/^\d+\/\d+/.test(toLatinDigits(cleaned))) return true;
  return false;
}

export function isOutOfSeriesLiquidityNo(raw: string): boolean {
  const cleaned = normalizeTrackingCode(raw).value;
  if (!cleaned) return false;
  return !/^LIQ-[A-Z0-9]{2,8}-\d{2,6}$/.test(cleaned);
}

export function isFreeTextShipmentRef(raw: string): boolean {
  const cleaned = normalizeTrackingCode(raw).value;
  if (!cleaned) return false;
  return /^\d{3,5}$/.test(cleaned);
}

export interface SplitMultilineMivResult {
  entries: ParsedLegacyMivEntry[];
  isAggregated: boolean;
  unequalDateCounts: boolean;
  unequalQtyCounts: boolean;
  dateErrors: Array<{ lineIndex: number; raw: string }>;
  totalQtyFromLines: string | null;
}

function splitCellLines(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split(/[\n;؛]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !PLACEHOLDER_EMPTY_REGEX.test(part));
}

export function splitMultilineMivEntries(
  docNoRaw: string | null | undefined,
  dateRaw: string | null | undefined,
  qtyRaw: string | null | undefined,
  entryType: LegacyMivEntryType,
  pivot = 50,
): SplitMultilineMivResult {
  const docs = splitCellLines(docNoRaw);
  const dates = splitCellLines(dateRaw);
  const qtys = splitCellLines(qtyRaw);

  if (docs.length === 0) {
    return {
      entries: [],
      isAggregated: false,
      unequalDateCounts: false,
      unequalQtyCounts: false,
      dateErrors: [],
      totalQtyFromLines: null,
    };
  }

  const isAggregated = docs.length > 1;
  const unequalDateCounts = dates.length > 0 && dates.length !== docs.length;
  const unequalQtyCounts = qtys.length > 1 && qtys.length !== docs.length;
  const dateErrors: Array<{ lineIndex: number; raw: string }> = [];

  let qtySum = dec(0);
  let hasLineQtys = qtys.length === docs.length && qtys.length > 0;
  const parsedQtys: Array<string | null> = [];
  if (hasLineQtys) {
    for (const q of qtys) {
      const pq = parseLegacyDecimal(q, 3);
      if (pq.ok && pq.value !== null) {
        parsedQtys.push(pq.value);
        qtySum = qtySum.plus(dec(pq.value));
      } else {
        hasLineQtys = false;
        break;
      }
    }
  }

  const entries: ParsedLegacyMivEntry[] = docs.map((doc, idx) => {
    const normDoc = normalizeTrackingCode(doc).value;
    const rawDate = dates[idx] ?? null;
    let isoDate: string | null = null;
    if (rawDate && !isQuestionPlaceholder(rawDate)) {
      const parsedDate = parseLegacyDate(rawDate, { pivot });
      if (parsedDate.ok) {
        isoDate = parsedDate.iso;
      } else {
        dateErrors.push({ lineIndex: idx + 1, raw: rawDate });
      }
    }
    return {
      entry_type: entryType,
      seq_no: idx + 1,
      doc_no: normDoc,
      doc_no_norm: normalizeCode(normDoc),
      doc_date: isoDate,
      doc_date_raw: rawDate,
      qty: hasLineQtys ? (parsedQtys[idx] ?? null) : null,
      is_legacy_aggregated: isAggregated,
      pairing_warning: unequalDateCounts || unequalQtyCounts,
    };
  });

  return {
    entries,
    isAggregated,
    unequalDateCounts,
    unequalQtyCounts,
    dateErrors,
    totalQtyFromLines: hasLineQtys && qtys.length > 1 ? roundTo(qtySum, 3) : null,
  };
}

export function computeLegacyRowHash(
  sheetType: ImportSheetType,
  keyParts: readonly (string | null | undefined)[],
  occurrence = 1,
): string {
  const normalized = keyParts.map((part) => normalizeCode(String(part ?? '')));
  const payload = `${sheetType}|${normalized.join('|')}|#${occurrence}`;
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

export function decimalToExcelNumber(
  value: string | number | null | undefined,
  scale: number,
): number | null {
  if (value === null || value === undefined || value === '') return null;
  try {
    const rounded = roundTo(value, scale);
    const num = Number(rounded);
    return Number.isFinite(num) ? num : null;
  } catch {
    return null;
  }
}
