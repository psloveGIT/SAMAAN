import {
  formatNumber,
  type ImportBatchStatus,
  type ImportMappingProfile,
  type ImportStagingRowStatus,
} from '@samaan/shared';
import type { TFunction } from 'i18next';
import type { StatusTone } from '../../components/ui';

export const PURE_LATIN_CODE_RE = /^[A-Za-z0-9_.\-/\s:]+$/;
export const FINANCIAL_CUSTOM_KEY_RE =
  /مبلغ|کرایه|تخلیه|نقدینگی|ریال|freight|cost|price|amount|\birr\b/i;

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

export function formatIssueValue(value: string, t: TFunction): string {
  const trimmed = value.trim();
  if (trimmed === 'true') return t('common.yesActive');
  if (trimmed === 'false') return t('common.no');
  return trimmed;
}

export function sanitizeIssueMessage(message: string, isFa: boolean): string {
  if (!isFa) {
    return message.replace(/\blegacy_aggregated\b/g, 'aggregated legacy');
  }
  return message
    .replace(/\(legacy_aggregated\)/g, '(تجمیع‌شده از فایل قدیمی)')
    .replace(/\blegacy_aggregated\b/g, 'تجمیع‌شده از فایل قدیمی');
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

export function formatProfileName(
  profile: Pick<ImportMappingProfile, 'name' | 'is_default'>,
  t: TFunction,
  isFa: boolean,
): string {
  if (isBuiltinDefaultProfile(profile)) {
    return t('imports.wizard.profileDefault');
  }
  if (isFa) {
    return profile.name.replace(/\((\d+\s*\/\s*\d+\s*\/\s*\d+\s*\/\s*\d+)\)/g, ' (\u2066$1\u2069)');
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

export function isPlainNumericString(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^0\d+/.test(trimmed)) return false; // preserve leading-zero identifiers
  return /^-?\d+(?:\.\d+)?$/.test(trimmed);
}
