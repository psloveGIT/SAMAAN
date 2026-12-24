import {
  ALL_DOC_DEFAULT_PREFIXES,
  type AllDocType,
  aggregateLotMovesToBuckets,
  type BmrFilterQuery,
  type BmrMetrics,
  type BmrMoveInput,
  computeBmrMetricsFromMoves,
  dec,
  EMPTY_LOT_BUCKET_BALANCES,
  type LotBucketBalances,
  type OwnerBucket,
  QTY_SCALE,
  type QualityBucket,
  roundTo,
  type StockMoveType,
  type SyncOp,
  uuidv7,
  validateBucketMoves,
} from '@samaan/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { SamaanOrm } from '../db/client.js';
import {
  auditLog,
  documentSequences,
  projects,
  stockLots,
  stockMoves,
  syncChangeLog,
} from '../db/schema.js';

export type OrmLike = SamaanOrm;

export class OpsDomainError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'OpsDomainError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function resolveSequencePrefix(
  docType: AllDocType,
  projectCode: string,
  customPrefix?: string,
): string {
  const trimmed = customPrefix?.trim();
  if (trimmed) {
    return (
      trimmed.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || ALL_DOC_DEFAULT_PREFIXES[docType]
    );
  }
  const cleanProj = projectCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return cleanProj
    ? `${ALL_DOC_DEFAULT_PREFIXES[docType]}-${cleanProj}`
    : ALL_DOC_DEFAULT_PREFIXES[docType];
}

export function formatSequenceNumber(prefix: string, seq: number): string {
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

export async function allocateDocumentNumber(
  tx: OrmLike,
  projectId: string,
  projectCode: string,
  docType: AllDocType,
  customPrefix?: string,
): Promise<string> {
  const prefix = resolveSequencePrefix(docType, projectCode, customPrefix);
  const now = new Date();
  const [row] = await tx
    .insert(documentSequences)
    .values({
      id: uuidv7(),
      projectId,
      docType,
      prefix,
      lastSeq: 1,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [documentSequences.projectId, documentSequences.docType, documentSequences.prefix],
      set: {
        lastSeq: sql`${documentSequences.lastSeq} + 1`,
        updatedAt: now,
      },
    })
    .returning({ lastSeq: documentSequences.lastSeq });

  const seq = row?.lastSeq ?? 1;
  return formatSequenceNumber(prefix, seq);
}

export async function peekNextDocumentNumber(
  orm: OrmLike,
  projectId: string,
  projectCode: string,
  docType: AllDocType,
  customPrefix?: string,
): Promise<{ doc_type: AllDocType; prefix: string; next_no: string }> {
  const prefix = resolveSequencePrefix(docType, projectCode, customPrefix);
  const [existing] = await orm
    .select({ lastSeq: documentSequences.lastSeq })
    .from(documentSequences)
    .where(
      and(
        eq(documentSequences.projectId, projectId),
        eq(documentSequences.docType, docType),
        eq(documentSequences.prefix, prefix),
      ),
    )
    .limit(1);

  const nextSeq = (existing?.lastSeq ?? 0) + 1;
  return {
    doc_type: docType,
    prefix,
    next_no: formatSequenceNumber(prefix, nextSeq),
  };
}

export async function appendSyncChange(
  tx: OrmLike,
  params: {
    projectId: string;
    entity: string;
    entityId: string;
    op?: SyncOp;
    data: Record<string, unknown>;
  },
): Promise<number> {
  const [updated] = await tx
    .update(projects)
    .set({ changeSeq: sql`${projects.changeSeq} + 1`, updatedAt: new Date() })
    .where(eq(projects.id, params.projectId))
    .returning({ changeSeq: projects.changeSeq });

  const nextSeq = Number(updated?.changeSeq ?? 1);
  await tx.insert(syncChangeLog).values({
    id: uuidv7(),
    projectId: params.projectId,
    changeSeq: nextSeq,
    entity: params.entity,
    entityId: params.entityId,
    op: params.op ?? 'upsert',
    dataJson: params.data,
    createdAt: new Date(),
  });
  return nextSeq;
}

export async function getLotsBalances(
  tx: OrmLike,
  projectId: string,
  lotIds: readonly string[],
): Promise<Map<string, LotBucketBalances>> {
  const result = new Map<string, LotBucketBalances>();
  const uniqueLotIds = Array.from(new Set(lotIds));
  if (uniqueLotIds.length === 0) return result;

  for (const id of uniqueLotIds) {
    result.set(id, { ...EMPTY_LOT_BUCKET_BALANCES });
  }

  const rows = await tx
    .select({
      lotId: stockMoves.lotId,
      ownerBucket: stockMoves.ownerBucket,
      qualityBucket: stockMoves.qualityBucket,
      qtyDelta: sql<string>`SUM(${stockMoves.qtyDelta})::text`,
    })
    .from(stockMoves)
    .where(and(eq(stockMoves.projectId, projectId), inArray(stockMoves.lotId, uniqueLotIds)))
    .groupBy(stockMoves.lotId, stockMoves.ownerBucket, stockMoves.qualityBucket);

  const grouped = new Map<
    string,
    Array<{ owner_bucket: OwnerBucket; quality_bucket: QualityBucket; qty_delta: string }>
  >();

  for (const r of rows) {
    const list = grouped.get(r.lotId) ?? [];
    list.push({
      owner_bucket: r.ownerBucket as OwnerBucket,
      quality_bucket: r.qualityBucket as QualityBucket,
      qty_delta: r.qtyDelta,
    });
    grouped.set(r.lotId, list);
  }

  for (const [lotId, entries] of grouped.entries()) {
    result.set(lotId, aggregateLotMovesToBuckets(entries));
  }

  return result;
}

export async function getLotBalances(
  tx: OrmLike,
  projectId: string,
  lotId: string,
): Promise<LotBucketBalances> {
  const map = await getLotsBalances(tx, projectId, [lotId]);
  return map.get(lotId) ?? { ...EMPTY_LOT_BUCKET_BALANCES };
}

export interface ProposedStockMove {
  lotId: string;
  moveType: StockMoveType;
  ownerBucket: OwnerBucket;
  qualityBucket: QualityBucket;
  qtyDelta: string;
  refDocType: string;
  refDocNo: string;
  refDocId: string;
  refLineId?: string | null;
  reversalOfMoveId?: string | null;
  partyName?: string | null;
  locationCode?: string | null;
  note?: string | null;
}

export async function appendValidatedMoves(
  tx: OrmLike,
  params: {
    projectId: string;
    actorUserId: string;
    moves: readonly ProposedStockMove[];
  },
): Promise<Array<typeof stockMoves.$inferSelect>> {
  const nonZeroMoves = params.moves
    .map((m) => ({ ...m, qtyDelta: roundTo(m.qtyDelta, QTY_SCALE) }))
    .filter((m) => !dec(m.qtyDelta).isZero());

  if (nonZeroMoves.length === 0) return [];

  const lotIds = Array.from(new Set(nonZeroMoves.map((m) => m.lotId)));
  const currentBalances = await getLotsBalances(tx, params.projectId, lotIds);

  const byLot = new Map<string, ProposedStockMove[]>();
  for (const mv of nonZeroMoves) {
    const arr = byLot.get(mv.lotId) ?? [];
    arr.push(mv);
    byLot.set(mv.lotId, arr);
  }

  for (const [lotId, lotMoves] of byLot.entries()) {
    const current = currentBalances.get(lotId) ?? { ...EMPTY_LOT_BUCKET_BALANCES };
    const validation = validateBucketMoves(
      current,
      lotMoves.map((m) => ({
        owner_bucket: m.ownerBucket,
        quality_bucket: m.qualityBucket,
        qty_delta: m.qtyDelta,
      })),
    );
    if (!validation.ok) {
      throw new OpsDomainError(
        409,
        'INSUFFICIENT_STOCK',
        `موجودی کافی در سبد ${validation.violation.owner_bucket}/${validation.violation.quality_bucket} وجود ندارد (موجود: ${validation.violation.available}، درخواستی: ${validation.violation.requested}).`,
        {
          lot_id: lotId,
          ...validation.violation,
        },
      );
    }
  }

  const now = new Date();
  const rowsToInsert = nonZeroMoves.map((m) => ({
    id: uuidv7(),
    projectId: params.projectId,
    lotId: m.lotId,
    moveType: m.moveType,
    ownerBucket: m.ownerBucket,
    qualityBucket: m.qualityBucket,
    qtyDelta: m.qtyDelta,
    refDocType: m.refDocType,
    refDocNo: m.refDocNo,
    refDocId: m.refDocId,
    refLineId: m.refLineId ?? null,
    reversalOfMoveId: m.reversalOfMoveId ?? null,
    partyName: m.partyName ?? null,
    locationCode: m.locationCode ?? null,
    note: m.note ?? null,
    isLegacyBaseline: false,
    importBatchId: null,
    createdBy: params.actorUserId,
    createdAt: now,
  }));

  return tx.insert(stockMoves).values(rowsToInsert).returning();
}

export async function recordOpsAudit(
  tx: OrmLike,
  params: {
    actorId: string;
    projectId: string;
    entityType: string;
    entityId: string;
    action: string;
    beforeJson?: Record<string, unknown> | null;
    afterJson?: Record<string, unknown> | null;
  },
): Promise<void> {
  await tx.insert(auditLog).values({
    id: uuidv7(),
    actorId: params.actorId,
    projectId: params.projectId,
    entityType: params.entityType,
    entityId: params.entityId,
    action: params.action,
    beforeJson: params.beforeJson ?? null,
    afterJson: params.afterJson ?? null,
    createdAt: new Date(),
  });
}

export async function reverseDocumentMoves(
  tx: OrmLike,
  params: {
    projectId: string;
    actorUserId: string;
    refDocType: string;
    refDocId: string;
    refDocNo: string;
    reason?: string | null;
  },
): Promise<{ alreadyReversed: boolean; reversalMoves: Array<typeof stockMoves.$inferSelect> }> {
  const originalMoves = await tx
    .select()
    .from(stockMoves)
    .where(
      and(
        eq(stockMoves.projectId, params.projectId),
        eq(stockMoves.refDocType, params.refDocType),
        eq(stockMoves.refDocId, params.refDocId),
      ),
    )
    .orderBy(asc(stockMoves.createdAt), asc(stockMoves.id));

  const nonReversals = originalMoves.filter((m) => m.moveType !== 'reversal');
  if (nonReversals.length === 0) {
    return { alreadyReversed: false, reversalMoves: [] };
  }

  const existingReversedIds = new Set(
    originalMoves
      .filter((m) => m.moveType === 'reversal' && m.reversalOfMoveId)
      .map((m) => m.reversalOfMoveId as string),
  );

  const pendingOriginals = nonReversals.filter((m) => !existingReversedIds.has(m.id));
  if (pendingOriginals.length === 0) {
    return { alreadyReversed: true, reversalMoves: [] };
  }

  const reversalProposed: ProposedStockMove[] = pendingOriginals.map((orig) => ({
    lotId: orig.lotId,
    moveType: 'reversal',
    ownerBucket: orig.ownerBucket as OwnerBucket,
    qualityBucket: orig.qualityBucket as QualityBucket,
    qtyDelta: roundTo(dec(orig.qtyDelta).negated(), QTY_SCALE),
    refDocType: params.refDocType,
    refDocNo: params.refDocNo,
    refDocId: params.refDocId,
    refLineId: orig.refLineId,
    reversalOfMoveId: orig.id,
    partyName: orig.partyName,
    locationCode: orig.locationCode,
    note: params.reason?.trim() || `Reversal of ${params.refDocType} ${params.refDocNo}`,
  }));

  // Validate against current balances so downstream-consumed moves cannot be reversed
  const lotIds = Array.from(new Set(reversalProposed.map((m) => m.lotId)));
  const currentBalances = await getLotsBalances(tx, params.projectId, lotIds);

  const byLot = new Map<string, ProposedStockMove[]>();
  for (const mv of reversalProposed) {
    const arr = byLot.get(mv.lotId) ?? [];
    arr.push(mv);
    byLot.set(mv.lotId, arr);
  }

  for (const [lotId, lotMoves] of byLot.entries()) {
    const current = currentBalances.get(lotId) ?? { ...EMPTY_LOT_BUCKET_BALANCES };
    const validation = validateBucketMoves(
      current,
      lotMoves.map((m) => ({
        owner_bucket: m.ownerBucket,
        quality_bucket: m.qualityBucket,
        qty_delta: m.qtyDelta,
      })),
    );
    if (!validation.ok) {
      throw new OpsDomainError(
        409,
        'CANNOT_REVERSE_CONSUMED_DOWNSTREAM',
        `امکان ابطال سند وجود ندارد زیرا بخشی از موجودی در مراحل بعدی مصرف یا جابه‌جا شده است.`,
        {
          lot_id: lotId,
          ...validation.violation,
        },
      );
    }
  }

  const now = new Date();
  const inserted = await tx
    .insert(stockMoves)
    .values(
      reversalProposed.map((m) => ({
        id: uuidv7(),
        projectId: params.projectId,
        lotId: m.lotId,
        moveType: m.moveType,
        ownerBucket: m.ownerBucket,
        qualityBucket: m.qualityBucket,
        qtyDelta: m.qtyDelta,
        refDocType: m.refDocType,
        refDocNo: m.refDocNo,
        refDocId: m.refDocId,
        refLineId: m.refLineId ?? null,
        reversalOfMoveId: m.reversalOfMoveId ?? null,
        partyName: m.partyName ?? null,
        locationCode: m.locationCode ?? null,
        note: m.note ?? null,
        isLegacyBaseline: false,
        importBatchId: null,
        createdBy: params.actorUserId,
        createdAt: now,
      })),
    )
    .returning();

  await recordOpsAudit(tx, {
    actorId: params.actorUserId,
    projectId: params.projectId,
    entityType: params.refDocType,
    entityId: params.refDocId,
    action: `${params.refDocType}_reversed`,
    afterJson: {
      ref_doc_no: params.refDocNo,
      reversal_count: inserted.length,
      reason: params.reason ?? null,
    },
  });

  return { alreadyReversed: false, reversalMoves: inserted };
}

export interface BmrLineResult extends BmrMetrics {
  lot_id: string;
  unit_code: string | null;
  supplier_name: string | null;
  contractor_name: string | null;
  packing_list_no: string | null;
  package_no: string | null;
  item_no: string | null;
  tag_kks: string | null;
  description_en: string | null;
  uom: string | null;
  storage_class: string | null;
  location_code: string | null;
  is_spare_part: boolean;
}

export interface BmrCalculationResult {
  filters: BmrFilterQuery;
  summary: BmrMetrics;
  lines: BmrLineResult[];
  lot_count: number;
}

export async function calculateBmrData(
  orm: OrmLike,
  projectId: string,
  filters: BmrFilterQuery,
): Promise<BmrCalculationResult> {
  const lotConditions = [eq(stockLots.projectId, projectId)];
  if (filters.lot_id) {
    lotConditions.push(eq(stockLots.id, filters.lot_id));
  }
  if (filters.unit_code?.trim()) {
    lotConditions.push(
      sql`UPPER(COALESCE(${stockLots.unitCode}, '')) = ${filters.unit_code.trim().toUpperCase()}`,
    );
  }
  if (filters.supplier_name?.trim()) {
    const pattern = `%${filters.supplier_name.trim()}%`;
    lotConditions.push(sql`COALESCE(${stockLots.supplierName}, '') ILIKE ${pattern}`);
  }
  if (filters.contractor_name?.trim()) {
    const pattern = `%${filters.contractor_name.trim()}%`;
    lotConditions.push(sql`COALESCE(${stockLots.contractorName}, '') ILIKE ${pattern}`);
  }

  const matchedLots = await orm
    .select({
      id: stockLots.id,
      unitCode: stockLots.unitCode,
      supplierName: stockLots.supplierName,
      contractorName: stockLots.contractorName,
      packingListNo: stockLots.packingListNo,
      packageNo: stockLots.packageNo,
      itemNo: stockLots.itemNo,
      tagKks: stockLots.tagKks,
      descriptionEn: stockLots.descriptionEn,
      uom: stockLots.uom,
      storageClass: stockLots.storageClass,
      locationCode: stockLots.locationCode,
      isSparePart: stockLots.isSparePart,
    })
    .from(stockLots)
    .where(and(...lotConditions))
    .orderBy(asc(stockLots.id));

  if (matchedLots.length === 0) {
    return {
      filters,
      summary: computeBmrMetricsFromMoves([]),
      lines: [],
      lot_count: 0,
    };
  }

  const lotIds = matchedLots.map((l) => l.id);
  const allMoves: Array<{
    id: string;
    lotId: string;
    moveType: string;
    ownerBucket: string;
    qualityBucket: string;
    qtyDelta: string;
    reversalOfMoveId: string | null;
  }> = [];

  // Chunk IN clauses for PostgreSQL parameter safety on large legacy projects
  for (let i = 0; i < lotIds.length; i += 500) {
    const chunk = lotIds.slice(i, i + 500);
    const chunkMoves = await orm
      .select({
        id: stockMoves.id,
        lotId: stockMoves.lotId,
        moveType: stockMoves.moveType,
        ownerBucket: stockMoves.ownerBucket,
        qualityBucket: stockMoves.qualityBucket,
        qtyDelta: stockMoves.qtyDelta,
        reversalOfMoveId: stockMoves.reversalOfMoveId,
      })
      .from(stockMoves)
      .where(and(eq(stockMoves.projectId, projectId), inArray(stockMoves.lotId, chunk)))
      .orderBy(asc(stockMoves.createdAt), asc(stockMoves.id));
    allMoves.push(...chunkMoves);
  }

  const moveTypeById = new Map<string, string>();
  for (const m of allMoves) {
    moveTypeById.set(m.id, m.moveType);
  }

  const movesByLot = new Map<string, BmrMoveInput[]>();
  const flatMoves: BmrMoveInput[] = [];

  for (const m of allMoves) {
    const bmrMove: BmrMoveInput = {
      move_type: m.moveType,
      owner_bucket: m.ownerBucket as OwnerBucket,
      quality_bucket: m.qualityBucket as QualityBucket,
      qty_delta: m.qtyDelta,
      reversal_of_move_type: m.reversalOfMoveId
        ? (moveTypeById.get(m.reversalOfMoveId) ?? null)
        : null,
    };
    const arr = movesByLot.get(m.lotId) ?? [];
    arr.push(bmrMove);
    movesByLot.set(m.lotId, arr);
    flatMoves.push(bmrMove);
  }

  const lines: BmrLineResult[] = [];
  for (const lot of matchedLots) {
    const lotMoves = movesByLot.get(lot.id) ?? [];
    if (lotMoves.length === 0) continue;
    const metrics = computeBmrMetricsFromMoves(lotMoves);
    lines.push({
      lot_id: lot.id,
      unit_code: lot.unitCode,
      supplier_name: lot.supplierName,
      contractor_name: lot.contractorName,
      packing_list_no: lot.packingListNo,
      package_no: lot.packageNo,
      item_no: lot.itemNo,
      tag_kks: lot.tagKks,
      description_en: lot.descriptionEn,
      uom: lot.uom,
      storage_class: lot.storageClass,
      location_code: lot.locationCode,
      is_spare_part: lot.isSparePart,
      ...metrics,
    });
  }

  // Sum per-lot metrics accurately so mixed live + legacy lots always match line totals
  const summary: BmrMetrics =
    lines.length === 0
      ? computeBmrMetricsFromMoves([])
      : lines.reduce<BmrMetrics>(
          (acc, line) => ({
            received: roundTo(dec(acc.received).plus(line.received), QTY_SCALE),
            org_unopened: roundTo(dec(acc.org_unopened).plus(line.org_unopened), QTY_SCALE),
            org_good: roundTo(dec(acc.org_good).plus(line.org_good), QTY_SCALE),
            org_quarantine: roundTo(dec(acc.org_quarantine).plus(line.org_quarantine), QTY_SCALE),
            org_balance: roundTo(dec(acc.org_balance).plus(line.org_balance), QTY_SCALE),
            contractor_unopened: roundTo(
              dec(acc.contractor_unopened).plus(line.contractor_unopened),
              QTY_SCALE,
            ),
            contractor_good: roundTo(
              dec(acc.contractor_good).plus(line.contractor_good),
              QTY_SCALE,
            ),
            contractor_quarantine: roundTo(
              dec(acc.contractor_quarantine).plus(line.contractor_quarantine),
              QTY_SCALE,
            ),
            contractor_balance: roundTo(
              dec(acc.contractor_balance).plus(line.contractor_balance),
              QTY_SCALE,
            ),
            quarantine_balance: roundTo(
              dec(acc.quarantine_balance).plus(line.quarantine_balance),
              QTY_SCALE,
            ),
            site_issued: roundTo(dec(acc.site_issued).plus(line.site_issued), QTY_SCALE),
            smr_returned: roundTo(dec(acc.smr_returned).plus(line.smr_returned), QTY_SCALE),
            net_consumed: roundTo(dec(acc.net_consumed).plus(line.net_consumed), QTY_SCALE),
          }),
          computeBmrMetricsFromMoves([]),
        );

  return {
    filters,
    summary,
    lines,
    lot_count: lines.length,
  };
}
