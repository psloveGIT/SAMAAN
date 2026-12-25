import type { TFunction } from 'i18next';
import type { StatusTone } from '../../components/ui';
import { ApiClientError } from '../../lib/apiTypes';

export function formatQtyInputValue(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val).trim();
  if (!s) return '';
  return s.replace(/^(-?\d+\.\d*?[1-9])0+$/, '$1').replace(/^(-?\d+)\.0+$/, '$1');
}

export function opsStatusTone(status: string): StatusTone {
  switch (status) {
    case 'posted':
    case 'fully_issued':
    case 'closed':
    case 'finalized':
    case 'verified':
    case 'converted_to_arrival':
      return 'success';
    case 'partially_issued':
    case 'partially_returned':
    case 'approved':
    case 'open':
      return 'info';
    case 'draft':
      return 'neutral';
    case 'cancelled':
    case 'reversed':
      return 'danger';
    default:
      return 'pending';
  }
}

export function opsMoveTone(moveType: string): StatusTone {
  switch (moveType) {
    case 'arrival_in':
    case 'opi_pass':
    case 'smr_return_good':
    case 'quarantine_release':
    case 'rep_in':
    case 'resupply_in':
      return 'success';
    case 'opi_quarantine':
    case 'smr_return_quarantine':
    case 'daor_quarantine':
    case 'stock_count_adjust':
      return 'warning';
    case 'gcv_to_contractor':
    case 'miv_issue':
    case 'rep_out':
    case 'location_move':
      return 'info';
    case 'reversal':
    case 'quarantine_writeoff':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function daysSinceIso(dateIso: string | null | undefined, todayIso: string): number {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return 0;
  const a = Date.parse(`${dateIso}T00:00:00Z`);
  const b = Date.parse(`${todayIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
}

export function formatOpsError(
  err: unknown,
  t: TFunction,
  formatQty: (val: string | number) => string,
): string {
  if (err instanceof ApiClientError) {
    const details =
      err.details && typeof err.details === 'object'
        ? (err.details as Record<string, unknown>)
        : {};
    if (err.code === 'INSUFFICIENT_STOCK') {
      const avail = details.available ? formatQty(String(details.available)) : formatQty(0);
      const req = details.requested ? formatQty(String(details.requested)) : formatQty(0);
      return t('ops.errors.INSUFFICIENT_STOCK', { available: avail, requested: req });
    }
    if (err.code === 'SPARE_PART_RINGFENCED') {
      if (details.reason === 'role_unauthorized') {
        return t('ops.errors.SPARE_PART_RINGFENCED_ROLE');
      }
      if (details.reason === 'reason_required') {
        return t('ops.errors.SPARE_PART_RINGFENCED_REASON');
      }
      return t('ops.errors.SPARE_PART_RINGFENCED');
    }
    const key = `ops.errors.${err.code}`;
    const translated = t(key, { defaultValue: '' });
    if (translated) return translated;
  }
  return t('ops.errors.GENERIC');
}
