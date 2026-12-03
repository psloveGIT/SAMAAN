import { classifyTransitStatusBucket } from './formulas.ts';
import type {
  DetailedComputed,
  GeneralEntry,
  ReconciledTransitMetrics,
  ReconciledTransitStatusMetric,
  StocktakeSummary,
  TransitEntry,
} from './types.ts';

const STOCKTAKE_EQUIVALENCE_GROUPS: readonly (readonly string[])[] = [
  ['شمارش شده (تطابق)', 'Counted (Matched)'],
  ['شمارش شده (مغایرت)', 'Counted (Discrepancy)'],
  ['نیاز به بازشماری', 'Recount Needed'],
  ['آسیب دیده در انبار', 'Damaged in Warehouse'],
  ['مفقود / کسری انبارگردانی', 'Missing / Stocktake Shortage'],
];

function normText(v?: string | null): string {
  return String(v || '')
    .replace(/\u200c/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function normLower(v?: string | null): string {
  return normText(v).toLowerCase();
}

/**
 * Computes reconciled In-Transit metrics using a single O(N) pass.
 * Guarantees 100% parity between DashboardView (/api/analytics) and TransitView (/api/transit):
 *  - rowCount: total rows in that status
 *  - uniquePackingsCount: strictly unique NON-EMPTY packingListNo values
 *  - missingPackingNoCount: rows in that status with blank packingListNo
 */
export function computeReconciledTransitMetrics(
  entries: readonly Pick<TransitEntry, 'overallStatus' | 'packingListNo'>[],
): ReconciledTransitMetrics {
  const statusMap = new Map<
    string,
    {
      status: string;
      bucket: 'arrived' | 'shipping' | 'inspection' | 'other';
      rowCount: number;
      packings: Set<string>;
      missingPackingNoCount: number;
    }
  >();

  const bucketStats: Record<
    'arrived' | 'shipping' | 'inspection' | 'other',
    { rowCount: number; packings: Set<string>; missingPackingNoCount: number }
  > = {
    arrived: { rowCount: 0, packings: new Set<string>(), missingPackingNoCount: 0 },
    shipping: { rowCount: 0, packings: new Set<string>(), missingPackingNoCount: 0 },
    inspection: { rowCount: 0, packings: new Set<string>(), missingPackingNoCount: 0 },
    other: { rowCount: 0, packings: new Set<string>(), missingPackingNoCount: 0 },
  };

  const allPackings = new Set<string>();
  let totalMissingPackingNoCount = 0;

  for (let i = 0; i < entries.length; i += 1) {
    const t = entries[i];
    const statusLabel = normText(t.overallStatus) || 'نامشخص';
    const bucket = classifyTransitStatusBucket(statusLabel);
    const pkNorm = normLower(t.packingListNo);

    let entry = statusMap.get(statusLabel);
    if (!entry) {
      entry = {
        status: statusLabel,
        bucket,
        rowCount: 0,
        packings: new Set<string>(),
        missingPackingNoCount: 0,
      };
      statusMap.set(statusLabel, entry);
    }

    entry.rowCount += 1;
    bucketStats[bucket].rowCount += 1;

    if (pkNorm) {
      entry.packings.add(pkNorm);
      bucketStats[bucket].packings.add(pkNorm);
      allPackings.add(pkNorm);
    } else {
      entry.missingPackingNoCount += 1;
      bucketStats[bucket].missingPackingNoCount += 1;
      totalMissingPackingNoCount += 1;
    }
  }

  const byStatus: ReconciledTransitStatusMetric[] = Array.from(statusMap.values()).map((s) => ({
    status: s.status,
    bucket: s.bucket,
    rowCount: s.rowCount,
    uniquePackingsCount: s.packings.size,
    missingPackingNoCount: s.missingPackingNoCount,
  }));

  return {
    totalRows: entries.length,
    totalUniquePackings: allPackings.size,
    totalMissingPackingNoCount,
    arrived: {
      rowCount: bucketStats.arrived.rowCount,
      uniquePackingsCount: bucketStats.arrived.packings.size,
      missingPackingNoCount: bucketStats.arrived.missingPackingNoCount,
    },
    shipping: {
      rowCount: bucketStats.shipping.rowCount,
      uniquePackingsCount: bucketStats.shipping.packings.size,
      missingPackingNoCount: bucketStats.shipping.missingPackingNoCount,
    },
    inspection: {
      rowCount: bucketStats.inspection.rowCount,
      uniquePackingsCount: bucketStats.inspection.packings.size,
      missingPackingNoCount: bucketStats.inspection.missingPackingNoCount,
    },
    other: {
      rowCount: bucketStats.other.rowCount,
      uniquePackingsCount: bucketStats.other.packings.size,
      missingPackingNoCount: bucketStats.other.missingPackingNoCount,
    },
    byStatus,
  };
}

/**
 * Server/client shared stocktake status filter matcher.
 * Supports:
 *  - '' / 'all' => all rows
 *  - 'counted' => non-empty stocktakeStatus
 *  - 'uncounted' / '__EMPTY__' => empty stocktakeStatus
 *  - exact status value (with bilingual preset equivalence)
 */
export function matchesStocktakeStatusFilter(
  rawStatus: string | undefined | null,
  filterValue: string | undefined | null,
): boolean {
  const filter = normText(filterValue);
  if (!filter || filter === 'all') return true;
  const st = normText(rawStatus);
  if (filter === 'counted') return Boolean(st);
  if (filter === 'uncounted' || filter === '__EMPTY__') return !st;
  if (!st) return false;
  const stLow = st.toLowerCase();
  const filterLow = filter.toLowerCase();
  if (stLow === filterLow) return true;
  for (const grp of STOCKTAKE_EQUIVALENCE_GROUPS) {
    const lowGrp = grp.map((v) => normLower(v));
    if (lowGrp.includes(filterLow) && lowGrp.includes(stLow)) {
      return true;
    }
  }
  return false;
}

/**
 * Single-pass O(N) summary of stocktake progress across the full uncapped dataset
 * plus optional currently-filtered subset count.
 */
export function computeStocktakeSummary(
  allDetailed: readonly Pick<DetailedComputed, 'stocktakeStatus'>[],
  matchingDetailed?: readonly Pick<DetailedComputed, 'stocktakeStatus'>[],
  categoryStatuses?: readonly string[],
): StocktakeSummary {
  let countedTotal = 0;
  const statusSet = new Set<string>();
  for (const s of categoryStatuses || []) {
    const clean = normText(s);
    if (clean) statusSet.add(clean);
  }
  for (let i = 0; i < allDetailed.length; i += 1) {
    const clean = normText(allDetailed[i].stocktakeStatus);
    if (clean) {
      countedTotal += 1;
      statusSet.add(clean);
    }
  }

  let matchingCountedTotal = countedTotal;
  const matchingTotal = matchingDetailed ? matchingDetailed.length : allDetailed.length;
  if (matchingDetailed) {
    matchingCountedTotal = 0;
    for (let i = 0; i < matchingDetailed.length; i += 1) {
      if (normText(matchingDetailed[i].stocktakeStatus)) {
        matchingCountedTotal += 1;
      }
    }
  }

  return {
    totalItems: allDetailed.length,
    countedTotal,
    uncountedTotal: Math.max(0, allDetailed.length - countedTotal),
    matchingTotal,
    matchingCountedTotal,
    knownStatuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b, 'fa')),
  };
}

export type GlobalSearchScope = 'all' | 'general' | 'detailed' | 'transit';

export interface GlobalSearchScopePagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function paginateArraySlice<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): { items: T[]; pagination: GlobalSearchScopePagination } {
  const safePageSize = Math.min(200, Math.max(10, Math.floor(Number(pageSize) || 25)));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(totalPages, Math.max(1, Math.floor(Number(page) || 1)));
  const start = (safePage - 1) * safePageSize;
  return {
    items: rows.slice(start, start + safePageSize),
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      total,
      totalPages,
    },
  };
}

/** Strips base64 images from a GeneralEntry for lightweight list/search/hydration payloads. */
export function stripGeneralEntryImages<T extends Partial<GeneralEntry>>(
  g: T,
  keepThumbPreview = false,
): Omit<T, 'itemImages' | 'itemImageThumbs'> & {
  itemImageThumbs?: string[];
  hasImages: boolean;
} {
  const { itemImages, itemImageThumbs, ...rest } = g;
  const thumbs = keepThumbPreview && Array.isArray(itemImageThumbs) ? itemImageThumbs.slice(0, 2) : [];
  const hasImages = Boolean(
    (Array.isArray(itemImages) && itemImages.length > 0) ||
      (Array.isArray(itemImageThumbs) && itemImageThumbs.length > 0),
  );
  return {
    ...rest,
    ...(keepThumbPreview ? { itemImageThumbs: thumbs } : {}),
    hasImages,
  };
}

/** Strips base64 images from a DetailedComputed for lightweight list/search/hydration payloads. */
export function stripDetailedEntryImages<T extends Partial<DetailedComputed>>(
  d: T,
): Omit<T, 'itemImage' | 'itemImageThumb'> {
  const { itemImage: _img, itemImageThumb: _thumb, ...rest } = d;
  return rest;
}
