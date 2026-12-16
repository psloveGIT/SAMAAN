import type { ImportBatchStatus, ImportStagingRowStatus } from '@samaan/shared';
import type { StatusTone } from '../../components/ui';

export const PURE_LATIN_CODE_RE = /^[A-Za-z0-9_.\-/\s:]+$/;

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
  if (isFa) return key;
  return KNOWN_CUSTOM_FIELD_LABELS_EN[key] ?? key;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
