import { roundQty } from './formulas.ts';
import type { DetailedComputed, MaterialEstimateRecord } from './types.ts';

export type SupplyStatus = 'fulfilled' | 'partial' | 'not_supplied';

export interface EnrichedEstimate extends MaterialEstimateRecord {
  matchedCount: number;
  packingQtySum: number;
  actualReceivedQty: number;
  mapnaStockSum: number;
  issuedSum: number;
  remainingNeed: number;
  surplusOverEstimate: number;
  coveragePct: number;
  supplyStatus: SupplyStatus;
}

export interface EstimationKpis {
  total: number;
  fulfilled: number;
  partial: number;
  notSupplied: number;
}

export interface EstimationTemplateItem {
  id: string;
  description: string;
  generalDescription: string;
  itemCode: string;
  mtoRef: string;
  size: string;
  countingUnit: string;
  island: string;
  system: string;
  subSystem: string;
  unit: string;
  packingQty: number | null;
}

export interface EstimationListResponse {
  records: MaterialEstimateRecord[];
  items: EnrichedEstimate[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  kpis: EstimationKpis;
}

export interface EstimationTemplatesResponse {
  items: EstimationTemplateItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface AggBucket {
  count: number;
  packingQtySum: number;
  actualReceivedQty: number;
  mapnaStockSum: number;
  issuedSum: number;
}

interface DescAggEntry {
  total: AggBucket;
  bySize: Map<string, AggBucket>;
}

function normMatch(val: string | undefined | null): string {
  return String(val || '').trim().toLowerCase();
}

function createEmptyBucket(): AggBucket {
  return {
    count: 0,
    packingQtySum: 0,
    actualReceivedQty: 0,
    mapnaStockSum: 0,
    issuedSum: 0,
  };
}

function addDetailedToBucket(bucket: AggBucket, d: DetailedComputed): void {
  bucket.count += 1;
  bucket.packingQtySum += d.packingQty ?? 0;
  if (!d.opiPending) {
    bucket.actualReceivedQty += d.effectiveActualQty;
  }
  bucket.mapnaStockSum += d.mapnaInventory;
  bucket.issuedSum += (d.gcvDeliveredQty ?? 0) + (d.mivMapnaQty ?? 0) + (d.mivContractorQty ?? 0);
}

function addBucketInto(target: AggBucket, source: AggBucket | undefined): void {
  if (!source) return;
  target.count += source.count;
  target.packingQtySum += source.packingQtySum;
  target.actualReceivedQty += source.actualReceivedQty;
  target.mapnaStockSum += source.mapnaStockSum;
  target.issuedSum += source.issuedSum;
}

/**
 * Single-pass O(N + M) enrichment of MTO MaterialEstimateRecord rows against all DetailedComputed items.
 * Mathematically identical to per-record scanning by itemCode -> mtoCode -> (description + optional size).
 */
export function enrichMaterialEstimates(
  records: ReadonlyArray<MaterialEstimateRecord>,
  detailedItems: ReadonlyArray<DetailedComputed>,
): EnrichedEstimate[] {
  if (records.length === 0) return [];

  const byItemCode = new Map<string, AggBucket>();
  const byMtoRef = new Map<string, AggBucket>();
  const byDesc = new Map<string, DescAggEntry>();

  // Only build index maps that are actually needed by the current MTO records
  let needItemCode = false;
  let needMtoRef = false;
  let needDesc = false;
  for (const rec of records) {
    if (normMatch(rec.itemCode)) needItemCode = true;
    else if (normMatch(rec.mtoCode)) needMtoRef = true;
    else if (normMatch(rec.description)) needDesc = true;
  }

  for (let i = 0; i < detailedItems.length; i += 1) {
    const d = detailedItems[i];
    if (needItemCode) {
      const codeKey = normMatch(d.itemCode);
      if (codeKey) {
        let b = byItemCode.get(codeKey);
        if (!b) {
          b = createEmptyBucket();
          byItemCode.set(codeKey, b);
        }
        addDetailedToBucket(b, d);
      }
    }
    if (needMtoRef) {
      const mtoKey = normMatch(d.mtoRef);
      if (mtoKey) {
        let b = byMtoRef.get(mtoKey);
        if (!b) {
          b = createEmptyBucket();
          byMtoRef.set(mtoKey, b);
        }
        addDetailedToBucket(b, d);
      }
    }
    if (needDesc) {
      const descKey = normMatch(d.description);
      if (descKey) {
        let entry = byDesc.get(descKey);
        if (!entry) {
          entry = { total: createEmptyBucket(), bySize: new Map<string, AggBucket>() };
          byDesc.set(descKey, entry);
        }
        addDetailedToBucket(entry.total, d);
        const sizeKey = normMatch(d.size);
        let sizeBucket = entry.bySize.get(sizeKey);
        if (!sizeBucket) {
          sizeBucket = createEmptyBucket();
          entry.bySize.set(sizeKey, sizeBucket);
        }
        addDetailedToBucket(sizeBucket, d);
      }
    }
  }

  return records.map((rec) => {
    const recItemCode = normMatch(rec.itemCode);
    const recMtoCode = normMatch(rec.mtoCode);
    const recDesc = normMatch(rec.description);
    const recSize = normMatch(rec.size);

    let bucket: AggBucket | undefined;
    if (recItemCode) {
      bucket = byItemCode.get(recItemCode);
    } else if (recMtoCode) {
      bucket = byMtoRef.get(recMtoCode);
    } else if (recDesc) {
      const descEntry = byDesc.get(recDesc);
      if (descEntry) {
        if (!recSize) {
          bucket = descEntry.total;
        } else {
          const combined = createEmptyBucket();
          addBucketInto(combined, descEntry.bySize.get(recSize));
          addBucketInto(combined, descEntry.bySize.get(''));
          bucket = combined;
        }
      }
    }

    const packingQtySum = roundQty(bucket?.packingQtySum ?? 0);
    const actualReceivedQty = roundQty(bucket?.actualReceivedQty ?? 0);
    const mapnaStockSum = roundQty(bucket?.mapnaStockSum ?? 0);
    const issuedSum = roundQty(bucket?.issuedSum ?? 0);
    const matchedCount = bucket?.count ?? 0;

    const remainingNeed = Math.max(0, roundQty(rec.estimatedQty - actualReceivedQty));
    const surplusOverEstimate = Math.max(0, roundQty(actualReceivedQty - rec.estimatedQty));
    const coveragePct =
      rec.estimatedQty > 0
        ? Math.min(100, Math.round((actualReceivedQty / rec.estimatedQty) * 100))
        : 0;

    let supplyStatus: SupplyStatus = 'not_supplied';
    if (actualReceivedQty >= rec.estimatedQty && rec.estimatedQty > 0) {
      supplyStatus = 'fulfilled';
    } else if (actualReceivedQty > 0 || packingQtySum > 0) {
      supplyStatus = 'partial';
    }

    return {
      ...rec,
      matchedCount,
      packingQtySum,
      actualReceivedQty,
      mapnaStockSum,
      issuedSum,
      remainingNeed,
      surplusOverEstimate,
      coveragePct,
      supplyStatus,
    };
  });
}

export function queryMaterialEstimates(
  records: ReadonlyArray<MaterialEstimateRecord>,
  detailedItems: ReadonlyArray<DetailedComputed>,
  params: {
    q?: string;
    status?: string;
    priority?: string;
    island?: string;
    page?: number;
    pageSize?: number;
    all?: boolean;
  } = {},
): EstimationListResponse {
  const enriched = enrichMaterialEstimates(records, detailedItems);

  let fulfilled = 0;
  let partial = 0;
  let notSupplied = 0;
  for (const r of enriched) {
    if (r.supplyStatus === 'fulfilled') fulfilled += 1;
    else if (r.supplyStatus === 'partial') partial += 1;
    else notSupplied += 1;
  }
  const kpis: EstimationKpis = {
    total: enriched.length,
    fulfilled,
    partial,
    notSupplied,
  };

  const cleanQ = normMatch(params.q);
  const statusFilter = (params.status || 'all').trim();
  const priorityFilter = (params.priority || 'all').trim();
  const islandFilter = (params.island || '').trim();

  const filtered = enriched.filter((r) => {
    if (statusFilter && statusFilter !== 'all' && r.supplyStatus !== statusFilter) return false;
    if (priorityFilter && priorityFilter !== 'all' && r.priority !== priorityFilter) return false;
    if (islandFilter && r.island !== islandFilter) return false;
    if (!cleanQ) return true;
    const haystack = [
      r.mtoCode,
      r.generalDescription,
      r.description,
      r.itemCode,
      r.size,
      r.island,
      r.system,
      r.subSystem,
      r.unit,
      r.notes,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(cleanQ);
  });

  const total = filtered.length;
  const fetchAll = Boolean(params.all);
  const pageSize = Math.min(200, Math.max(10, Number(params.pageSize || 50)));
  const totalPages = fetchAll ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const page = fetchAll ? 1 : Math.min(Math.max(1, Number(params.page || 1)), totalPages);
  const start = (page - 1) * pageSize;
  const items = fetchAll ? filtered : filtered.slice(start, start + pageSize);

  return {
    records: [...records],
    items,
    total,
    page,
    pageSize: fetchAll ? Math.max(1, total) : pageSize,
    totalPages,
    kpis,
  };
}

/**
 * Deduplicated, lightweight, server-paginated Detailed template lookup for the MTO form modal.
 * Never returns base64 images or full 21k-row arrays.
 */
export function queryEstimationTemplates(
  detailedItems: ReadonlyArray<DetailedComputed>,
  params: { q?: string; page?: number; pageSize?: number } = {},
): EstimationTemplatesResponse {
  const cleanQ = normMatch(params.q);
  const seen = new Set<string>();
  const matched: EstimationTemplateItem[] = [];

  for (let i = detailedItems.length - 1; i >= 0; i -= 1) {
    const d = detailedItems[i];
    const key = `${normMatch(d.itemCode)}::${normMatch(d.description)}::${normMatch(d.size)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (cleanQ) {
      const hay = [
        d.itemCode,
        d.mtoRef,
        d.description,
        d.generalDescription,
        d.size,
        d.shipmentNo,
        d.system,
        d.island,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(cleanQ)) continue;
    }

    matched.push({
      id: d.id,
      description: d.description || '',
      generalDescription: d.generalDescription || '',
      itemCode: d.itemCode || '',
      mtoRef: d.mtoRef || '',
      size: d.size || '',
      countingUnit: d.countingUnit || '',
      island: d.island || '',
      system: d.system || '',
      subSystem: d.subSystem || '',
      unit: d.unit || '',
      packingQty: d.packingQty ?? null,
    });
  }

  const total = matched.length;
  const pageSize = Math.min(100, Math.max(10, Number(params.pageSize || 25)));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Number(params.page || 1)), totalPages);
  const start = (page - 1) * pageSize;

  return {
    items: matched.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
  };
}
