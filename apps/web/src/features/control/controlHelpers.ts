import type { TFunction } from 'i18next';
import type { StatusTone } from '../../components/ui';
import { ApiClientError } from '../../lib/apiTypes';

export const SELECT_CLS =
  'surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent [&>option]:bg-[var(--bg-surface)] [&>option]:text-fg';

export function controlStatusTone(status: string): StatusTone {
  switch (status) {
    case 'posted':
    case 'closed':
    case 'approved':
    case 'settled':
    case 'received':
    case 'fulfilled':
    case 'identified':
    case 'disposed':
    case 'repaired':
    case 'release_to_good':
    case 'applied':
      return 'success';
    case 'open':
    case 'in_progress':
    case 'submitted':
    case 'partial':
    case 'purchased':
      return 'info';
    case 'draft':
    case 'pending':
    case 'waived':
      return 'neutral';
    case 'cancelled':
    case 'rejected':
    case 'not_approved':
    case 'scrap':
      return 'danger';
    case 'duplicate':
      return 'warning';
    default:
      return 'pending';
  }
}

export function formatControlError(
  err: unknown,
  t: TFunction,
  formatQty: (val: string | number) => string,
): string {
  if (err instanceof ApiClientError) {
    const details =
      err.details && typeof err.details === 'object'
        ? (err.details as Record<string, unknown>)
        : {};
    if (err.code === 'STORAGE_CLASS_MISMATCH') {
      return t('control.errors.STORAGE_CLASS_MISMATCH', {
        required: String(details.required_class ?? '?'),
        target: String(details.target_class ?? '?'),
      });
    }
    if (err.code === 'INSUFFICIENT_STOCK') {
      const avail = details.available ? formatQty(String(details.available)) : formatQty(0);
      const req = details.requested ? formatQty(String(details.requested)) : formatQty(0);
      return t('control.errors.INSUFFICIENT_STOCK', { available: avail, requested: req });
    }
    const key = `control.errors.${err.code}`;
    const translated = t(key, { defaultValue: '' });
    if (translated) return translated;
  }
  return t('control.errors.GENERIC');
}

export function formatIrrAmount(
  value: string | number | null | undefined,
  formatNum: (val: string | number) => string,
  t: TFunction,
): string {
  if (value === null || value === undefined || value === '') return '-';
  return `${formatNum(value)} ${t('control.currencyIrr')}`;
}
