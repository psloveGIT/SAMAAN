import {
  formatNumber,
  type ImportBatchStatus,
  type ImportMappingProfile,
  type ImportStagingRowStatus,
  normalizeLetters,
  stripBidiControls,
  toLatinDigits,
  toPersianDigits,
} from '@samaan/shared';
import type { TFunction } from 'i18next';
import type { StatusTone } from '../../components/ui';

export const PURE_LATIN_CODE_RE = /^[A-Za-z0-9_.\-/\s:]+$/;
export const FINANCIAL_CUSTOM_KEY_RE =
  /مبلغ|کرایه|تخلیه|نقدینگی|ریال|freight|cost|price|amount|\birr\b/i;
export const IDENTIFIER_CUSTOM_KEY_RE =
  /شماره|کد|پلاک|بارنامه|تگ|ردیف|شناسه|آیتم|نگله|پکینگ|رلیز|فاکتور|قرارداد|سریال|\b(?:no|num|number|code|id|tag|kks|plate|waybill|bol|pl|pkg|item|serial|invoice|contract)\b/i;
export const DATE_CUSTOM_KEY_RE = /تاریخ|درخواست بازرسی|اعلام حمل به مپنا|\bdate\b/i;

export const GENERAL_PROMOTED_CUSTOM_KEYS: ReadonlySet<string> = new Set([
  'مبلغ کرایه حمل',
  'شرح کالا',
  'شماره نگله',
  'واحد',
  'جزیره',
  'سیستم',
  'ساب سیستم',
  'محل ارسال',
  'تاریخ رلیز',
  'شماره بارنامه',
  'شماره خودرو',
  'شماره دعوتنامه OPI',
  'تاریخ دعوتنامه OPI',
  'شماره صورتجلسه ورود کارفرما',
  'نام راننده',
  'مدارک صورت وضعیت',
]);

export const IN_TRANSIT_PROMOTED_CUSTOM_KEYS: ReadonlySet<string> = new Set([
  'تاریخ ورود',
  'درخواست بازرسی',
  'اعلام حمل به مپنا',
  'شماره علی الحساب',
  'تاریخ علی الحساب',
  'کد تامین تجهیزات',
]);

export const DETAIL_PROMOTED_CUSTOM_KEYS: ReadonlySet<string> = new Set([
  'جزیره',
  'شرح کلی',
  'سیستم',
  'ساب سیستم',
  'کد راهکاران',
  'شماره REP',
  'وضعیت REP',
  'توضیحات REP',
  'توضیحات SMR پیمانکار',
  'توضیحات SMR مپنا',
  'موجودی مپنا',
  'موجودی پیمانکار',
]);

export function isPureLatinCode(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 48 && PURE_LATIN_CODE_RE.test(trimmed);
}

export function batchStatusTone(status: ImportBatchStatus): StatusTone {
  switch (status) {
    case 'committed':
      return 'success';
    case 'reviewed':
      return 'info';
    case 'failed':
      return 'danger';
    case 'cancelled':
      return 'neutral';
    default:
      return 'pending';
  }
}

export function rowStatusTone(status: ImportStagingRowStatus): StatusTone {
  switch (status) {
    case 'committed':
    case 'valid':
      return 'success';
    case 'warning':
      return 'warning';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

const KNOWN_CUSTOM_FIELD_LABELS_FA: Readonly<Record<string, string>> = {
  zone_note: 'یادداشت زون',
  freight_amount_irr: 'مبلغ کرایه حمل',
  unloading_amount_irr: 'مبلغ تخلیه',
  total_amount_irr: 'جمع کل',
};

const KNOWN_CUSTOM_FIELD_LABELS_EN: Readonly<Record<string, string>> = {
  'مبلغ کرایه حمل': 'Freight Amount (IRR)',
  'تاریخ ورود': 'Arrival Date',
  'درخواست بازرسی': 'Inspection Request',
  'اعلام حمل به مپنا': 'Dispatch Notice',
  'شماره علی الحساب': 'Provisional No',
  'تاریخ علی الحساب': 'Provisional Date',
  'کد تامین تجهیزات': 'Equipment Supply Code',
  'تاریخ رلیز': 'Release Date',
  'محل ارسال': 'Dispatch Origin',
  'شماره صورتجلسه ورود کارفرما': 'Client Arrival Notice No',
  'شماره نگله': 'Package No',
  'شرح کالا': 'Item Description',
  جزیره: 'Island',
  سیستم: 'System',
  'ساب سیستم': 'Subsystem',
  واحد: 'Unit',
  'شماره بارنامه': 'Waybill No',
  'شماره خودرو': 'Vehicle Plate',
  'شماره دعوتنامه OPI': 'OPI Invitation No',
  'تاریخ دعوتنامه OPI': 'OPI Invitation Date',
  'نام راننده': 'Driver Name',
  'مدارک صورت وضعیت': 'Statement Docs',
  'شرح کلی': 'General Description',
  'کد راهکاران': 'Rahkaran Code',
  کسری: 'Shortage',
  اضافی: 'Overage',
  'شماره REP': 'REP No',
  'وضعیت REP': 'REP Status',
  'توضیحات REP': 'REP Remarks',
  'موجودی مپنا': 'Org Stock',
  'موجودی پیمانکار': 'Contractor Stock',
  'شماره SMR پیمانکار': 'Contractor SMR No',
  'تاریخ SMR پیمانکار': 'Contractor SMR Date',
  'تعداد SMR پیمانکار': 'Contractor SMR Qty',
  'توضیحات SMR پیمانکار': 'Contractor SMR Remarks',
  'تاریخ SMR مپنا': 'Org SMR Date',
  'توضیحات SMR مپنا': 'Org SMR Remarks',
  'شماره MIV برگشتی به مپنا': 'Returned MIV No',
  'تاریخ MIV برگشتی به مپنا': 'Returned MIV Date',
  'تعداد MIV برگشتی به مپنا': 'Returned MIV Qty',
  zone_note: 'Site Zone Note',
};

export function formatCustomFieldKey(key: string, isFa: boolean): string {
  if (isFa) return KNOWN_CUSTOM_FIELD_LABELS_FA[key] ?? key;
  return KNOWN_CUSTOM_FIELD_LABELS_EN[key] ?? key;
}

const KNOWN_FIELD_LABELS_FA: Readonly<Record<string, string>> = {
  release_no: 'شماره رلیز',
  release_date: 'تاریخ رلیز',
  packing_list_no: 'شماره پکینگ لیست',
  package_no: 'شماره نگله',
  arrival_notice_no: 'شماره صورتجلسه ورود (AN)',
  arrival_date: 'تاریخ ورود',
  is_hand_carry: 'حمل دستی (HC)',
  waybill_no: 'شماره بارنامه',
  vehicle_plate: 'شماره پلاک',
  freight_amount_irr: 'مبلغ کرایه حمل (ریال)',
  unloading_amount_irr: 'مبلغ تخلیه (ریال)',
  total_amount_irr: 'جمع کل (ریال)',
  shipment_gross_weight_kg: 'وزن ناخالص محموله',
  shipment_net_weight_kg: 'وزن خالص محموله',
  scale_weight_kg: 'وزن باسکول',
  length_mm: 'طول (میلی‌متر)',
  width_mm: 'عرض (میلی‌متر)',
  height_mm: 'ارتفاع (میلی‌متر)',
  unit_code: 'کد واحد',
  uom: 'واحد شمارش',
  opi_status: 'وضعیت OPI',
  opi_no: 'شماره OPI',
  opi_date: 'تاریخ OPI',
  mer_status: 'وضعیت MER',
  mer_no: 'شماره MER',
  gcv_no: 'شماره GCV',
  qty_received: 'مقدار دریافتی',
  qty_miv: 'مقدار حواله (MIV)',
  qty_gcv: 'مقدار تحویلی (GCV)',
  miv_no_raw: 'شماره حواله (MIV)',
  miv_date_raw: 'تاریخ حواله (MIV)',
  storage_class: 'کلاس انبارش مپنا (MD1)',
  request_no: 'شماره درخواست نقدینگی',
  request_date: 'تاریخ درخواست',
  shipment_no: 'شماره محموله',
  settlement_date: 'تاریخ وصول',
};

const KNOWN_FIELD_LABELS_EN: Readonly<Record<string, string>> = {
  release_no: 'Release No',
  release_date: 'Release Date',
  packing_list_no: 'Packing List No',
  package_no: 'Package No',
  arrival_notice_no: 'Arrival Notice (AN)',
  arrival_date: 'Arrival Date',
  is_hand_carry: 'Hand-Carry (HC)',
  waybill_no: 'Waybill No',
  vehicle_plate: 'Vehicle Plate',
  freight_amount_irr: 'Freight Amount (IRR)',
  unloading_amount_irr: 'Unloading Amount (IRR)',
  total_amount_irr: 'Total Amount (IRR)',
  shipment_gross_weight_kg: 'Shipment Gross Weight',
  shipment_net_weight_kg: 'Shipment Net Weight',
  scale_weight_kg: 'Scale Weight',
  length_mm: 'Length (mm)',
  width_mm: 'Width (mm)',
  height_mm: 'Height (mm)',
  unit_code: 'Unit Code',
  uom: 'Unit of Measure',
  opi_status: 'OPI Status',
  opi_no: 'OPI No',
  opi_date: 'OPI Date',
  mer_status: 'MER Status',
  mer_no: 'MER No',
  gcv_no: 'GCV No',
  qty_received: 'Received Qty',
  qty_miv: 'MIV Qty',
  qty_gcv: 'GCV Qty',
  miv_no_raw: 'MIV No',
  miv_date_raw: 'MIV Date',
  storage_class: 'MAPNA Storage Class (MD1)',
  request_no: 'Liquidity Request No',
  request_date: 'Request Date',
  shipment_no: 'Shipment No',
  settlement_date: 'Settlement Date',
};

export function formatFieldLabel(fieldKey: string | null | undefined, isFa: boolean): string {
  if (!fieldKey) return '';
  if (isFa) {
    return KNOWN_FIELD_LABELS_FA[fieldKey] ?? KNOWN_CUSTOM_FIELD_LABELS_FA[fieldKey] ?? fieldKey;
  }
  return KNOWN_FIELD_LABELS_EN[fieldKey] ?? KNOWN_CUSTOM_FIELD_LABELS_EN[fieldKey] ?? fieldKey;
}

export interface IranPlateParts {
  d2: string;
  letter: string;
  d3: string;
  region: string;
}

const IRAN_PLATE_PARTS_RE =
  /^(\d{2})\s*[-/]?\s*(الف|[بپتثجدزسشصطعفقکگلمنوهیژ])\s*[-/]?\s*(\d{3})\s*[-–/]?\s*(?:ایران)?\s*(\d{2})$/;

export function parseIranPlateParts(raw: string | null | undefined): IranPlateParts | null {
  if (!raw) return null;
  const cleaned = toLatinDigits(normalizeLetters(stripBidiControls(raw)))
    .replace(/\s+/g, ' ')
    .trim();
  const m = IRAN_PLATE_PARTS_RE.exec(cleaned);
  if (!m?.[1] || !m[2] || !m[3] || !m[4]) return null;
  return { d2: m[1], letter: m[2], d3: m[3], region: m[4] };
}

export function formatIranPlateText(raw: string, digits: 'fa' | 'latin'): string {
  const parts = parseIranPlateParts(raw);
  if (!parts) return raw;
  const fmt = (s: string) => (digits === 'fa' ? toPersianDigits(s) : toLatinDigits(s));
  return `\u2067\u2066${fmt(parts.d2)}\u2069 ${parts.letter} \u2066${fmt(parts.d3)}\u2069 - ایران \u2066${fmt(parts.region)}\u2069\u2069`;
}

const KNOWN_CANONICAL_STATUSES = new Set([
  'IN_TRANSIT',
  'ARRIVED',
  'PLANNED',
  'CANCELLED',
  'OPEN',
  'CLOSED',
  'PENDING',
  'PARTIAL',
  'NA',
]);

const PERSIAN_LETTERS_RE = /[\u0600-\u065F\u0670-\u06EF\u06FA-\u06FF]/;
const DATE_LIKE_LINE_RE = /^\d{2,4}[./-]\d{1,2}[./-]\d{1,2}$/;
const JALALI_4_LINE_RE = /^(13|14)\d{2}[./-]\d{1,2}[./-]\d{1,2}$/;
const PIPE_DELIMITED_KEY_RULES = new Set([
  'REPLACEMENT_ROW_DETECTED',
  'PARTIAL_DUPLICATE_REVIEW',
  'EXACT_FULL_ROW_DUPLICATE',
]);

export function formatIssueValue(
  value: string,
  t: TFunction,
  isFa = false,
  digits: 'fa' | 'latin' = isFa ? 'fa' : 'latin',
  ruleCode?: string,
): { text: string; dir: 'ltr' | 'rtl' | 'auto' } {
  const trimmed = value.trim();
  if (trimmed === 'true') return { text: t('common.yesActive'), dir: isFa ? 'rtl' : 'ltr' };
  if (trimmed === 'false') return { text: t('common.no'), dir: isFa ? 'rtl' : 'ltr' };
  const upper = trimmed.toUpperCase();
  if (KNOWN_CANONICAL_STATUSES.has(upper)) {
    return {
      text: isFa ? formatRecordStatus(upper, t) : trimmed,
      dir: isFa ? 'rtl' : 'ltr',
    };
  }
  if (ruleCode && PIPE_DELIMITED_KEY_RULES.has(ruleCode) && trimmed.includes('|')) {
    const parts = trimmed
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return { text: parts.join(' · '), dir: 'ltr' };
    }
  }
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > 0 && lines.every((l) => DATE_LIKE_LINE_RE.test(toLatinDigits(l)))) {
    const converted = lines.map((l) => {
      const lat = toLatinDigits(l);
      if (JALALI_4_LINE_RE.test(lat)) {
        return isFa && digits === 'fa' ? toPersianDigits(lat) : lat;
      }
      return lat;
    });
    if (converted.length === 1) {
      return { text: converted[0] ?? trimmed, dir: 'ltr' };
    }
    if (isFa) {
      return {
        text: converted.map((d) => `\u2066${d}\u2069`).join('، '),
        dir: 'rtl',
      };
    }
    return { text: converted.join(', '), dir: 'ltr' };
  }
  if (/^\d{2,4}[./-]\d{1,2}[./-]\d{1,2}$/.test(trimmed)) {
    return { text: trimmed, dir: 'ltr' };
  }
  if (/[A-Za-z0-9\u06F0-\u06F9]/.test(trimmed) && !PERSIAN_LETTERS_RE.test(trimmed)) {
    return { text: trimmed, dir: 'ltr' };
  }
  return { text: trimmed, dir: 'auto' };
}

export function extractRecordIsoDates(
  primaryIso: string | null | undefined,
  customFields: Record<string, unknown> | null | undefined,
  fieldKey: string,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const multiMap = customFields?._multi_dates as
    | Record<string, Array<{ iso?: string; jalali?: string }>>
    | undefined;
  const list = multiMap?.[fieldKey];
  if (Array.isArray(list)) {
    for (const entry of list) {
      const iso = typeof entry?.iso === 'string' ? entry.iso.trim() : '';
      if (iso && !seen.has(iso)) {
        seen.add(iso);
        out.push(iso);
      }
    }
  }
  const primary = primaryIso?.trim() ?? '';
  if (primary && !seen.has(primary)) {
    out.unshift(primary);
  }
  return out;
}

export function sanitizeIssueMessage(
  message: string,
  isFa: boolean,
  t?: TFunction,
  digits: 'fa' | 'latin' = isFa ? 'fa' : 'latin',
): string {
  if (!isFa) {
    return message.replace(/\blegacy_aggregated\b/g, 'aggregated legacy');
  }

  let out = stripBidiControls(message)
    .replace(/\(legacy_aggregated\)/g, '(تجمیع‌شده از فایل قدیمی)')
    .replace(/\blegacy_aggregated\b/g, 'تجمیع‌شده از فایل قدیمی')
    .replace(/تعداد شماره‌های حواله MIV \(([\d۰-۹]+)\)/g, 'تعداد شماره‌های حواله ($1)');

  if (t) {
    out = out.replace(
      /«(IN_TRANSIT|ARRIVED|PLANNED|CANCELLED|OPEN|CLOSED|PENDING|PARTIAL|NA)»/g,
      (_, code: string) => `«${t(`imports.recordStatuses.${code}`)}»`,
    );
    out = out.replace(/\bIN_TRANSIT\b/g, t('imports.recordStatuses.IN_TRANSIT'));
  }

  const tokens: string[] = [];
  const hold = (val: string) => {
    const idx = tokens.push(val) - 1;
    return String.fromCharCode(0xe100 + idx);
  };

  // Isolate Iranian plates (e.g. "12 ع 345 - ایران 62") before date/code regexes
  out = out.replace(
    /([\d۰-۹]{2}\s*[-/]?\s*(?:الف|[بپتثجدزسشصطعفقکگلمنوهیژ])\s*[-/]?\s*[\d۰-۹]{3}\s*[-–/]?\s*(?:ایران)?\s*[\d۰-۹]{2})/g,
    (m) => hold(formatIranPlateText(m, digits)),
  );

  // Isolate guillemet-quoted non-Persian values (e.g. «SYN- PL - 024», «02.06.08 02.06.09», «1403/10/12»)
  // before individual date regexes so space-separated date pairs stay one atomic LTR run.
  out = out.replace(/«([^«»]+)»/g, (full, inner: string) => {
    if (/[A-Za-z0-9\u06F0-\u06F9]/.test(inner) && !PERSIAN_LETTERS_RE.test(inner)) {
      const innerClean = inner.trim();
      const lat = toLatinDigits(innerClean);
      const is4DigitJalali = /^(13|14)\d{2}\/\d{1,2}\/\d{1,2}$/.test(lat);
      const formattedInner = is4DigitJalali
        ? digits === 'fa'
          ? toPersianDigits(lat)
          : lat
        : innerClean;
      return hold(`«\u2066${formattedInner}\u2069»`);
    }
    return full;
  });

  // Isolate ISO Gregorian dates and comma-separated ISO lists (e.g. 2025-02-17, 2023-08-30, 2023-08-31)
  out = out.replace(
    /(?<![A-Za-z0-9\u06F0-\u06F9])(?:19|20|21|۱۹|۲۰|۲۱)[\d\u06F0-\u06F9]{2}-[\d\u06F0-\u06F9]{2}-[\d\u06F0-\u06F9]{2}(?:\s*[,،]\s*(?:19|20|21|۱۹|۲۰|۲۱)[\d\u06F0-\u06F9]{2}-[\d\u06F0-\u06F9]{2}-[\d\u06F0-\u06F9]{2})*(?![A-Za-z0-9\u06F0-\u06F9])/g,
    (m) => {
      const normalized = toLatinDigits(m).replace(/\s*[,،]\s*/g, ', ');
      return hold(`\u2066${digits === 'fa' ? toPersianDigits(normalized) : normalized}\u2069`);
    },
  );

  // Isolate 4-digit Jalali dates (Latin or Persian digits) with active digit script
  out = out.replace(
    /(?<![A-Za-z0-9\u06F0-\u06F9])(?:13|14|۱۳|۱۴)[\d\u06F0-\u06F9]{2}[./-][\d\u06F0-\u06F9]{1,2}[./-][\d\u06F0-\u06F9]{1,2}(?![A-Za-z0-9\u06F0-\u06F9])/g,
    (m) => {
      const lat = toLatinDigits(m);
      return hold(`\u2066${digits === 'fa' ? toPersianDigits(lat) : lat}\u2069`);
    },
  );

  // Isolate 2-digit Jalali dates (e.g. 03.10.12)
  out = out.replace(
    /(?<![\d\u06F0-\u06F9A-Za-z])[\d\u06F0-\u06F9]{2}\.[\d\u06F0-\u06F9]{1,2}\.[\d\u06F0-\u06F9]{1,2}(?![\d\u06F0-\u06F9A-Za-z])/g,
    (m) => hold(`\u2066${toLatinDigits(m)}\u2069`),
  );

  if (digits === 'fa') {
    out = toPersianDigits(out);
  }

  return out.replace(/[\uE100-\uE1FF]/g, (ch) => tokens[ch.charCodeAt(0) - 0xe100] ?? ch);
}

export interface BidiRun {
  dir: 'ltr' | 'rtl' | null;
  text: string;
}

/**
 * Splits a string strictly along balanced top-level Unicode LRI (`\u2066`) and
 * RLI (`\u2067`) / PDI (`\u2069`) isolates, preserving any nested isolates
 * (such as digits inside an RTL Iranian plate run) intact.
 */
export function splitTopLevelBidiRuns(text: string): BidiRun[] {
  const runs: BidiRun[] = [];
  let buf = '';
  let depth = 0;
  let currentDir: 'ltr' | 'rtl' | null = null;

  for (const ch of text) {
    if (ch === '\u2066' || ch === '\u2067') {
      if (depth === 0) {
        if (buf) {
          runs.push({ dir: null, text: buf });
          buf = '';
        }
        currentDir = ch === '\u2066' ? 'ltr' : 'rtl';
        depth = 1;
      } else {
        depth += 1;
        buf += ch;
      }
    } else if (ch === '\u2069' && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        if (buf) {
          runs.push({ dir: currentDir, text: buf });
          buf = '';
        }
        currentDir = null;
      } else {
        buf += ch;
      }
    } else {
      buf += ch;
    }
  }

  if (buf) {
    runs.push({ dir: depth > 0 ? currentDir : null, text: buf });
  }
  return runs;
}

export function formatRecordStatus(status: string | null | undefined, t: TFunction): string {
  if (!status) return '-';
  const key = status.trim().toUpperCase();
  return t(`imports.recordStatuses.${key}`, { defaultValue: status });
}

export function isBuiltinDefaultProfile(
  profile: Pick<ImportMappingProfile, 'name' | 'is_default'>,
): boolean {
  return profile.is_default && /MAPNA MD1 Standard/i.test(profile.name);
}

export function applyDigitScript(text: string, digits: 'fa' | 'latin'): string {
  return digits === 'fa' ? toPersianDigits(text) : toLatinDigits(text);
}

export function formatProfileName(
  profile: Pick<ImportMappingProfile, 'name' | 'is_default'>,
  t: TFunction,
  isFa: boolean,
  digits: 'fa' | 'latin' = isFa ? 'fa' : 'latin',
): string {
  if (isBuiltinDefaultProfile(profile)) {
    const label = t('imports.wizard.profileDefault');
    return isFa ? applyDigitScript(label, digits) : label;
  }
  if (isFa) {
    return profile.name.replace(
      /\s*\((\d+\s*\/\s*\d+\s*\/\s*\d+\s*\/\s*\d+)\)/g,
      (_, nums: string) => ` (\u2066${applyDigitScript(nums, digits)}\u2069)`,
    );
  }
  return profile.name;
}

export function formatProfileDescription(
  profile: Pick<ImportMappingProfile, 'name' | 'description' | 'is_default'>,
  t: TFunction,
): string | null {
  if (!profile.description) return null;
  if (
    isBuiltinDefaultProfile(profile) &&
    /Default Neka combined-cycle 4-sheet mapping profile/i.test(profile.description)
  ) {
    return t('imports.wizard.profileDefaultDesc');
  }
  return profile.description;
}

export function formatBytes(
  bytes: number,
  isFa = false,
  digits: 'fa' | 'latin' = isFa ? 'fa' : 'latin',
): string {
  const fmt = (val: number, scale: number) =>
    formatNumber(val.toFixed(scale), {
      digits,
      separator: isFa ? '٬' : ',',
      scale,
    });

  if (bytes < 1024) {
    return isFa ? `${fmt(bytes, 0)} بایت` : `${fmt(bytes, 0)} B`;
  }
  if (bytes < 1024 * 1024) {
    return isFa ? `${fmt(bytes / 1024, 1)} کیلوبایت` : `${fmt(bytes / 1024, 1)} KB`;
  }
  return isFa ? `${fmt(bytes / (1024 * 1024), 2)} مگابایت` : `${fmt(bytes / (1024 * 1024), 2)} MB`;
}

export function formatBatchOptionLabel(
  filename: string,
  stamp: string,
  formattedRowCount: string,
  rowUnit: string,
  isFa: boolean,
): string {
  const cleanName = stripBidiControls(filename).trim();
  const shortName =
    cleanName.length > 26 ? `${cleanName.slice(0, 13)}…${cleanName.slice(-10)}` : cleanName;
  const cleanStamp = stripBidiControls(stamp).trim();
  const rowLabel = `${formattedRowCount} ${rowUnit}`;
  if (isFa) {
    return `\u2066${shortName}\u2069 \u200F·\u200F \u2066${cleanStamp}\u2069 \u200F(${rowLabel})`;
  }
  return `${shortName} · ${cleanStamp} (${rowLabel})`;
}

export function isPlainNumericString(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^0\d+/.test(trimmed)) return false; // preserve leading-zero identifiers
  return /^-?\d+(?:\.\d+)?$/.test(trimmed);
}
