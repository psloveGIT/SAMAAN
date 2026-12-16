import {
  compareDec,
  dec,
  isNegative,
  type OwnerBucket,
  QTY_SCALE,
  type QualityBucket,
  roundTo,
  sub,
} from '@samaan/shared';

export interface LegacyLotQuantities {
  opi_status?: string | null;
  opi_no?: string | null;
  qty_packing_list?: string | null;
  qty_received?: string | null;
  qty_damaged?: string | null;
  qty_gcv?: string | null;
  qty_miv?: string | null;
  qty_smr?: string | null;
}

export interface LegacyBucketBalance {
  owner_bucket: OwnerBucket;
  quality_bucket: QualityBucket;
  qty: string;
}

export interface LegacyLedgerDelta {
  owner_bucket: OwnerBucket;
  quality_bucket: QualityBucket;
  qty_delta: string;
  move_type: 'legacy_baseline' | 'legacy_adjustment';
}

function toDecOrZero(value: string | null | undefined) {
  if (!value || value.trim() === '') return dec(0);
  try {
    return dec(value);
  } catch {
    return dec(0);
  }
}

function clampNonNegative(value: ReturnType<typeof dec>) {
  return value.isNegative() ? dec(0) : value;
}

function isOpiCompleted(lot: LegacyLotQuantities): boolean {
  const status = (lot.opi_status ?? '').trim().toUpperCase();
  if (status === 'CLOSED' || status === 'CLEAN' || status === 'COMPLETED') return true;
  if (status === 'OPEN' || status === 'PENDING') return false;
  return Boolean(lot.opi_no && lot.opi_no.trim().length > 0);
}

/**
 * Computes canonical target bucket balances (`org`/`contractor`/`site_installed` ×
 * `unopened`/`good`/`quarantine`) from a legacy Detail row snapshot using exact `decimal.js`.
 */
export function computeLegacyLotTargetBuckets(lot: LegacyLotQuantities): LegacyBucketBalance[] {
  const received = toDecOrZero(lot.qty_received ?? lot.qty_packing_list);
  const damaged = clampNonNegative(toDecOrZero(lot.qty_damaged));
  const gcv = clampNonNegative(toDecOrZero(lot.qty_gcv));
  const miv = clampNonNegative(toDecOrZero(lot.qty_miv));
  const smr = clampNonNegative(toDecOrZero(lot.qty_smr));
  const installed = clampNonNegative(miv.minus(smr));

  const map = new Map<string, LegacyBucketBalance>();
  const setBucket = (owner: OwnerBucket, quality: QualityBucket, qty: ReturnType<typeof dec>) => {
    const rounded = roundTo(qty, QTY_SCALE);
    if (compareDec(rounded, 0) > 0) {
      map.set(`${owner}|${quality}`, {
        owner_bucket: owner,
        quality_bucket: quality,
        qty: rounded,
      });
    }
  };

  if (isOpiCompleted(lot)) {
    const goodBase = clampNonNegative(received.minus(damaged));
    setBucket('org', 'quarantine', damaged);
    setBucket('site_installed', 'good', installed);

    if (gcv.gt(0)) {
      const contractorGood = clampNonNegative(gcv.minus(installed));
      const excessInstalled = clampNonNegative(installed.minus(gcv));
      const orgGood = clampNonNegative(goodBase.minus(gcv).minus(excessInstalled));
      setBucket('contractor', 'good', contractorGood);
      setBucket('org', 'good', orgGood);
    } else {
      const orgGood = clampNonNegative(goodBase.minus(installed));
      setBucket('org', 'good', orgGood);
    }
  } else {
    const unopened = clampNonNegative(received.minus(damaged).minus(installed));
    setBucket('org', 'unopened', unopened);
    setBucket('org', 'quarantine', damaged);
    setBucket('site_installed', 'good', installed);
  }

  return Array.from(map.values());
}

const ALL_BUCKET_PAIRS: ReadonlyArray<readonly [OwnerBucket, QualityBucket]> = [
  ['org', 'unopened'],
  ['org', 'good'],
  ['org', 'quarantine'],
  ['contractor', 'unopened'],
  ['contractor', 'good'],
  ['contractor', 'quarantine'],
  ['site_installed', 'unopened'],
  ['site_installed', 'good'],
  ['site_installed', 'quarantine'],
];

/**
 * Computes append-only non-zero `stock_moves` deltas between current ledger sums
 * and desired target bucket balances. Produces an empty array on unchanged re-imports.
 */
export function computeLegacyLotLedgerDeltas(
  currentSums: ReadonlyMap<string, string>,
  targets: readonly LegacyBucketBalance[],
): LegacyLedgerDelta[] {
  const targetMap = new Map<string, string>();
  for (const t of targets) {
    targetMap.set(`${t.owner_bucket}|${t.quality_bucket}`, t.qty);
  }

  const deltas: LegacyLedgerDelta[] = [];
  for (const [owner, quality] of ALL_BUCKET_PAIRS) {
    const key = `${owner}|${quality}`;
    const current = roundTo(currentSums.get(key) ?? '0', QTY_SCALE);
    const target = roundTo(targetMap.get(key) ?? '0', QTY_SCALE);
    const diff = roundTo(sub(target, current), QTY_SCALE);
    if (compareDec(diff, 0) !== 0) {
      const hasCurrent = compareDec(current, 0) !== 0 && !isNegative(current);
      deltas.push({
        owner_bucket: owner,
        quality_bucket: quality,
        qty_delta: diff,
        move_type: hasCurrent ? 'legacy_adjustment' : 'legacy_baseline',
      });
    }
  }

  return deltas;
}
