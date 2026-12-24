import {
  add,
  type CreateDaorInput,
  type CreateLiquidityInput,
  type CreateLocationMoveInput,
  type CreateMerInput,
  type CreateMnfInput,
  type CreateMrInput,
  type CreatePurchaseRequestInput,
  type CreateRepInput,
  type CreateResupplyObligationInput,
  type CreateStockCountInput,
  type CreateUnidentifiedInput,
  compareDec,
  computeLiquidityTotalIrr,
  computeMnfDifference,
  computeResupplyStatus,
  computeStockCountDiff,
  DEFAULT_PM_CEILING_IRR,
  dec,
  evaluateProcurementCeiling,
  isStorageClassMismatch,
  type MapnaStorageClass,
  normalizeCode,
  type OwnerBucket,
  QTY_SCALE,
  type QualityBucket,
  type RecordResupplyReceiptInput,
  type ResolveDaorInput,
  type ResolveMerInput,
  roundTo,
  sub,
  tehranToday,
  type UpdateLiquidityInput,
  uuidv7,
} from '@samaan/shared';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  daorLines,
  daorReports,
  freightLiquidityRecords,
  locationMoveLines,
  locationMoves,
  locations,
  merLines,
  merReports,
  mnfLines,
  mnfReports,
  mrRequests,
  opiRecords,
  purchaseRequestLines,
  purchaseRequests,
  repLines,
  repVouchers,
  resupplyObligations,
  resupplyReceipts,
  stockCountLines,
  stockCounts,
  stockLots,
  unidentifiedMaterials,
} from '../db/schema.js';
import {
  allocateDocumentNumber,
  appendSyncChange,
  appendValidatedMoves,
  getLotsBalances,
  OpsDomainError,
  type OrmLike,
  type ProposedStockMove,
  recordOpsAudit,
  reverseDocumentMoves,
} from './ledgerService.js';

export interface ControlActor {
  projectId: string;
  projectCode: string;
  procurementLimits?: Record<string, unknown>;
  userId: string;
  canApproveOverrides: boolean;
}

function resolvePmCeiling(procurementLimits?: Record<string, unknown>): string {
  const raw = procurementLimits?.pm_ceiling_irr;
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return String(Math.floor(raw));
  }
  return DEFAULT_PM_CEILING_IRR;
}

function isMapnaClass(val: string | null | undefined): val is MapnaStorageClass {
  return val === 'A' || val === 'B' || val === 'C' || val === 'D';
}

async function assertProjectLots(
  tx: OrmLike,
  projectId: string,
  lotIds: readonly string[],
): Promise<Map<string, typeof stockLots.$inferSelect>> {
  const uniqueIds = Array.from(new Set(lotIds));
  if (uniqueIds.length === 0) return new Map();
  const rows = await tx
    .select()
    .from(stockLots)
    .where(and(eq(stockLots.projectId, projectId), inArray(stockLots.id, uniqueIds)));
  const map = new Map<string, typeof stockLots.$inferSelect>();
  for (const r of rows) map.set(r.id, r);
  for (const id of uniqueIds) {
    if (!map.has(id)) {
      throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'لات مورد نظر در این پروژه یافت نشد.', {
        lot_id: id,
      });
    }
  }
  return map;
}

// ============================================================================
// 1. MER — Material Exception Report (Discrepancy during OPI)
// ============================================================================

export async function createMerTx(tx: OrmLike, actor: ControlActor, input: CreateMerInput) {
  const lotMap = await assertProjectLots(
    tx,
    actor.projectId,
    input.lines.map((l) => l.lot_id),
  );

  if (input.opi_record_id) {
    const [opi] = await tx
      .select({ id: opiRecords.id })
      .from(opiRecords)
      .where(and(eq(opiRecords.id, input.opi_record_id), eq(opiRecords.projectId, actor.projectId)))
      .limit(1);
    if (!opi) {
      throw new OpsDomainError(404, 'OPI_NOT_FOUND', 'صورتجلسه بازرسی OPI مرتبط یافت نشد.');
    }
  }

  const merNo =
    input.mer_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'mer'));
  const merId = uuidv7();
  const now = new Date();

  const [header] = await tx
    .insert(merReports)
    .values({
      id: merId,
      projectId: actor.projectId,
      merNo,
      merNoNorm: normalizeCode(merNo),
      merDate: input.mer_date,
      opiRecordId: input.opi_record_id ?? null,
      supplierName: input.supplier_name ?? null,
      contractorName: input.contractor_name ?? null,
      status: input.status,
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const lines = await tx
    .insert(merLines)
    .values(
      input.lines.map((l, idx) => ({
        id: uuidv7(),
        projectId: actor.projectId,
        merReportId: merId,
        lineNo: idx + 1,
        lotId: l.lot_id,
        opiLineId: l.opi_line_id ?? null,
        ownerBucket: l.owner_bucket,
        discrepancyType: l.discrepancy_type,
        packingListQty: l.packing_list_qty,
        receivedQty: l.received_qty,
        discrepantQty: l.discrepant_qty,
        resolvedQty: '0.000',
        disposition: 'pending',
        notes: l.notes ?? null,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .returning();

  // Stamp linked lots with MER reference & OPEN status
  for (const lotId of lotMap.keys()) {
    await tx
      .update(stockLots)
      .set({
        merNo,
        merStatus: 'OPEN',
        hasDiscrepancy: true,
        qcStatus: 'quarantine',
        updatedAt: now,
      })
      .where(and(eq(stockLots.id, lotId), eq(stockLots.projectId, actor.projectId)));
  }

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'mer',
    entityId: merId,
    action: 'mer_created',
    afterJson: { mer_no: merNo, status: input.status, line_count: lines.length },
  });

  const changeSeq = await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'mer_reports',
    entityId: merId,
    data: { id: merId, mer_no: merNo, status: input.status, mer_date: input.mer_date },
  });

  return { header, lines, change_seq: changeSeq };
}

export async function resolveMerTx(
  tx: OrmLike,
  actor: ControlActor,
  merId: string,
  input: ResolveMerInput,
) {
  const [header] = await tx
    .select()
    .from(merReports)
    .where(and(eq(merReports.id, merId), eq(merReports.projectId, actor.projectId)))
    .limit(1);

  if (!header) {
    throw new OpsDomainError(404, 'MER_NOT_FOUND', 'گزارش مغایرت MER یافت نشد.');
  }
  if (header.status === 'cancelled') {
    throw new OpsDomainError(409, 'DOCUMENT_CANCELLED', 'این گزارش MER قبلاً ابطال شده است.');
  }
  if (header.status === 'closed') {
    const existingLines = await tx
      .select()
      .from(merLines)
      .where(eq(merLines.merReportId, merId))
      .orderBy(asc(merLines.lineNo));
    return {
      idempotent: true,
      header,
      lines: existingLines,
      stock_moves_created: 0,
      obligations_created: 0,
    };
  }

  const allLines = await tx
    .select()
    .from(merLines)
    .where(eq(merLines.merReportId, merId))
    .orderBy(asc(merLines.lineNo));
  const lineById = new Map(allLines.map((l) => [l.id, l]));
  const lotMap = await assertProjectLots(
    tx,
    actor.projectId,
    allLines.map((l) => l.lotId),
  );

  const proposedMoves: ProposedStockMove[] = [];
  const obligationsToCreate: Array<typeof resupplyObligations.$inferInsert> = [];
  const now = new Date();

  for (const rLine of input.lines) {
    const existing = lineById.get(rLine.line_id);
    if (!existing) {
      throw new OpsDomainError(404, 'MER_LINE_NOT_FOUND', 'ردیف گزارش MER یافت نشد.');
    }
    const targetQty = rLine.resolved_qty ?? existing.discrepantQty;
    const owner = existing.ownerBucket as OwnerBucket;
    const lot = lotMap.get(existing.lotId);

    const remaining = roundTo(sub(existing.discrepantQty, existing.resolvedQty), QTY_SCALE);
    if (compareDec(targetQty, remaining) > 0) {
      throw new OpsDomainError(
        409,
        'MER_EXCEEDS_DISCREPANT_QTY',
        'مقدار تعیین‌تکلیف‌شده از مانده مغایرت ردیف بیشتر است.',
        { remaining, requested: targetQty },
      );
    }

    if (rLine.disposition === 'release_to_good' || rLine.disposition === 'repaired') {
      proposedMoves.push(
        {
          lotId: existing.lotId,
          moveType: 'quarantine_release',
          ownerBucket: owner,
          qualityBucket: 'quarantine',
          qtyDelta: roundTo(dec(targetQty).negated(), QTY_SCALE),
          refDocType: 'mer',
          refDocNo: header.merNo,
          refDocId: header.id,
          refLineId: existing.id,
          partyName: header.supplierName ?? header.contractorName,
          locationCode: lot?.locationCode ?? null,
          note: rLine.notes ?? `MER ${rLine.disposition}`,
        },
        {
          lotId: existing.lotId,
          moveType: 'quarantine_release',
          ownerBucket: owner,
          qualityBucket: 'good',
          qtyDelta: targetQty,
          refDocType: 'mer',
          refDocNo: header.merNo,
          refDocId: header.id,
          refLineId: existing.id,
          partyName: header.supplierName ?? header.contractorName,
          locationCode: lot?.locationCode ?? null,
          note: rLine.notes ?? `MER ${rLine.disposition}`,
        },
      );
    } else if (rLine.disposition === 'scrap' || rLine.disposition === 'return_to_supplier') {
      proposedMoves.push({
        lotId: existing.lotId,
        moveType: 'quarantine_writeoff',
        ownerBucket: owner,
        qualityBucket: 'quarantine',
        qtyDelta: roundTo(dec(targetQty).negated(), QTY_SCALE),
        refDocType: 'mer',
        refDocNo: header.merNo,
        refDocId: header.id,
        refLineId: existing.id,
        partyName: header.supplierName ?? header.contractorName,
        locationCode: lot?.locationCode ?? null,
        note: rLine.notes ?? `MER ${rLine.disposition}`,
      });
    }

    const nextResolved = roundTo(add(existing.resolvedQty, targetQty), QTY_SCALE);
    await tx
      .update(merLines)
      .set({
        resolvedQty: nextResolved,
        disposition: rLine.disposition,
        notes: rLine.notes ?? existing.notes,
        updatedAt: now,
      })
      .where(eq(merLines.id, existing.id));

    if (rLine.create_resupply_obligation) {
      obligationsToCreate.push({
        id: uuidv7(),
        projectId: actor.projectId,
        sourceType: 'mer',
        sourceDocId: header.id,
        sourceDocNo: header.merNo,
        lotId: existing.lotId,
        description: lot?.descriptionEn ?? `MER ${header.merNo} line #${existing.lineNo}`,
        obligatedPartyName:
          rLine.obligated_party_name?.trim() ||
          header.supplierName ||
          header.contractorName ||
          'Supplier',
        qtyOwed: targetQty,
        qtyReceivedBack: '0.000',
        uom: lot?.uom ?? 'PCS',
        dueDate: rLine.resupply_due_date ?? null,
        status: 'open',
        remarks: rLine.notes ?? null,
        createdBy: actor.userId,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const insertedMoves = await appendValidatedMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    moves: proposedMoves,
  });

  if (obligationsToCreate.length > 0) {
    await tx.insert(resupplyObligations).values(obligationsToCreate);
  }

  const updatedLines = await tx
    .select()
    .from(merLines)
    .where(eq(merLines.merReportId, merId))
    .orderBy(asc(merLines.lineNo));

  const allResolved = updatedLines.every((l) => compareDec(l.resolvedQty, l.discrepantQty) >= 0);
  const nextStatus = allResolved ? 'closed' : 'in_progress';

  const [updatedHeader] = await tx
    .update(merReports)
    .set({
      status: nextStatus,
      resolutionNotes: input.resolution_notes ?? header.resolutionNotes,
      resolvedAt: allResolved ? now : header.resolvedAt,
      resolvedBy: allResolved ? actor.userId : header.resolvedBy,
      updatedAt: now,
    })
    .where(eq(merReports.id, merId))
    .returning();

  // Refresh lot quarantine/MER statuses from live balances
  const lotBalances = await getLotsBalances(tx, actor.projectId, Array.from(lotMap.keys()));
  for (const [lotId, bal] of lotBalances.entries()) {
    const hasQuar =
      compareDec(bal.quarantine_org, 0) > 0 || compareDec(bal.quarantine_contractor, 0) > 0;
    await tx
      .update(stockLots)
      .set({
        merStatus: allResolved ? 'CLOSED' : 'OPEN',
        qcStatus: hasQuar ? 'quarantine' : 'ok',
        hasDiscrepancy: hasQuar,
        updatedAt: now,
      })
      .where(and(eq(stockLots.id, lotId), eq(stockLots.projectId, actor.projectId)));
  }

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'mer',
    entityId: merId,
    action: 'mer_resolved',
    afterJson: {
      mer_no: header.merNo,
      status: nextStatus,
      stock_moves_created: insertedMoves.length,
      obligations_created: obligationsToCreate.length,
    },
  });

  await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'mer_reports',
    entityId: merId,
    data: { id: merId, mer_no: header.merNo, status: nextStatus },
  });

  return {
    idempotent: false,
    header: updatedHeader,
    lines: updatedLines,
    stock_moves_created: insertedMoves.length,
    obligations_created: obligationsToCreate.length,
  };
}

export async function reverseMerTx(
  tx: OrmLike,
  actor: ControlActor,
  merId: string,
  reason?: string,
) {
  const [header] = await tx
    .select()
    .from(merReports)
    .where(and(eq(merReports.id, merId), eq(merReports.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'MER_NOT_FOUND', 'گزارش MER یافت نشد.');
  if (header.status === 'cancelled') {
    return { idempotent: true, header, reversals_created: 0 };
  }

  const rev = await reverseDocumentMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    refDocType: 'mer',
    refDocId: header.id,
    refDocNo: header.merNo,
    reason,
  });

  const now = new Date();
  const [updated] = await tx
    .update(merReports)
    .set({
      status: 'cancelled',
      reversedAt: now,
      reversedBy: actor.userId,
      reversalReason: reason ?? null,
      updatedAt: now,
    })
    .where(eq(merReports.id, merId))
    .returning();

  await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'mer_reports',
    entityId: merId,
    data: { id: merId, mer_no: header.merNo, status: 'cancelled' },
  });

  return { idempotent: false, header: updated, reversals_created: rev.reversalMoves.length };
}

// ============================================================================
// 2. DAOR — Damage / Discrepancy After OPI (15-day Insurance Alert)
// ============================================================================

export async function createDaorTx(tx: OrmLike, actor: ControlActor, input: CreateDaorInput) {
  const lotMap = await assertProjectLots(
    tx,
    actor.projectId,
    input.lines.map((l) => l.lot_id),
  );
  const daorNo =
    input.daor_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'daor'));
  const daorId = uuidv7();
  const now = new Date();

  const [header] = await tx
    .insert(daorReports)
    .values({
      id: daorId,
      projectId: actor.projectId,
      daorNo,
      daorNoNorm: normalizeCode(daorNo),
      kind: input.kind,
      discoveredOn: input.discovered_on,
      unitCode: input.unit_code ?? null,
      partyName: input.party_name ?? null,
      damageCategory: input.damage_category ?? null,
      remedialAction: input.remedial_action ?? null,
      actionBy: input.action_by ?? null,
      insuranceClaimed: input.insurance_claimed,
      insuranceNotifiedAt: input.insurance_notified_at ?? null,
      insuranceRefNo: input.insurance_ref_no ?? null,
      status: 'open',
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const linesToInsert: Array<typeof daorLines.$inferInsert> = [];
  const proposedMoves: ProposedStockMove[] = [];

  for (const [i, l] of input.lines.entries()) {
    const lineId = uuidv7();
    const lot = lotMap.get(l.lot_id);
    const quarQty = l.quarantine_immediately ? l.affected_qty : '0.000';

    linesToInsert.push({
      id: lineId,
      projectId: actor.projectId,
      daorReportId: daorId,
      lineNo: i + 1,
      lotId: l.lot_id,
      ownerBucket: l.owner_bucket,
      affectedQty: l.affected_qty,
      quarantinedQty: quarQty,
      resolvedQty: '0.000',
      disposition: 'pending',
      damageCategory: l.damage_category ?? input.damage_category ?? null,
      notes: l.notes ?? null,
      createdAt: now,
      updatedAt: now,
    });

    if (l.quarantine_immediately) {
      proposedMoves.push(
        {
          lotId: l.lot_id,
          moveType: 'daor_quarantine',
          ownerBucket: l.owner_bucket,
          qualityBucket: 'good',
          qtyDelta: roundTo(dec(l.affected_qty).negated(), QTY_SCALE),
          refDocType: 'daor',
          refDocNo: daorNo,
          refDocId: daorId,
          refLineId: lineId,
          partyName: input.party_name ?? null,
          locationCode: lot?.locationCode ?? null,
          note: l.notes ?? `DAOR quarantine ${daorNo}`,
        },
        {
          lotId: l.lot_id,
          moveType: 'daor_quarantine',
          ownerBucket: l.owner_bucket,
          qualityBucket: 'quarantine',
          qtyDelta: l.affected_qty,
          refDocType: 'daor',
          refDocNo: daorNo,
          refDocId: daorId,
          refLineId: lineId,
          partyName: input.party_name ?? null,
          locationCode: lot?.locationCode ?? null,
          note: l.notes ?? `DAOR quarantine ${daorNo}`,
        },
      );
    }
  }

  const lines = await tx.insert(daorLines).values(linesToInsert).returning();
  const insertedMoves = await appendValidatedMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    moves: proposedMoves,
  });

  if (proposedMoves.length > 0) {
    for (const lotId of lotMap.keys()) {
      await tx
        .update(stockLots)
        .set({ qcStatus: 'quarantine', hasDiscrepancy: true, updatedAt: now })
        .where(and(eq(stockLots.id, lotId), eq(stockLots.projectId, actor.projectId)));
    }
  }

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'daor',
    entityId: daorId,
    action: 'daor_created',
    afterJson: { daor_no: daorNo, kind: input.kind, stock_moves_created: insertedMoves.length },
  });

  const changeSeq = await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'daor_reports',
    entityId: daorId,
    data: { id: daorId, daor_no: daorNo, status: 'open', discovered_on: input.discovered_on },
  });

  return { header, lines, stock_moves_created: insertedMoves.length, change_seq: changeSeq };
}

export async function resolveDaorTx(
  tx: OrmLike,
  actor: ControlActor,
  daorId: string,
  input: ResolveDaorInput,
) {
  const [header] = await tx
    .select()
    .from(daorReports)
    .where(and(eq(daorReports.id, daorId), eq(daorReports.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'DAOR_NOT_FOUND', 'گزارش DAOR یافت نشد.');
  if (header.status === 'cancelled') {
    throw new OpsDomainError(409, 'DOCUMENT_CANCELLED', 'این گزارش DAOR ابطال شده است.');
  }
  if (header.status === 'closed') {
    const existingLines = await tx
      .select()
      .from(daorLines)
      .where(eq(daorLines.daorReportId, daorId))
      .orderBy(asc(daorLines.lineNo));
    return {
      idempotent: true,
      header,
      lines: existingLines,
      stock_moves_created: 0,
      obligations_created: 0,
    };
  }

  const allLines = await tx
    .select()
    .from(daorLines)
    .where(eq(daorLines.daorReportId, daorId))
    .orderBy(asc(daorLines.lineNo));
  const lineById = new Map(allLines.map((l) => [l.id, l]));
  const lotMap = await assertProjectLots(
    tx,
    actor.projectId,
    allLines.map((l) => l.lotId),
  );

  const proposedMoves: ProposedStockMove[] = [];
  const obligationsToCreate: Array<typeof resupplyObligations.$inferInsert> = [];
  const now = new Date();

  for (const rLine of input.lines) {
    const existing = lineById.get(rLine.line_id);
    if (!existing) throw new OpsDomainError(404, 'DAOR_LINE_NOT_FOUND', 'ردیف DAOR یافت نشد.');

    const targetQty = rLine.resolved_qty ?? existing.affectedQty;
    const owner = existing.ownerBucket as OwnerBucket;
    const lot = lotMap.get(existing.lotId);
    const remaining = roundTo(sub(existing.affectedQty, existing.resolvedQty), QTY_SCALE);
    if (compareDec(targetQty, remaining) > 0) {
      throw new OpsDomainError(409, 'DAOR_EXCEEDS_AFFECTED_QTY', 'مقدار بیشتر از مانده خسارت است.');
    }

    if (compareDec(existing.quarantinedQty, 0) > 0) {
      const moveQty =
        compareDec(targetQty, existing.quarantinedQty) > 0 ? existing.quarantinedQty : targetQty;
      if (rLine.disposition === 'release_to_good' || rLine.disposition === 'repaired') {
        proposedMoves.push(
          {
            lotId: existing.lotId,
            moveType: 'quarantine_release',
            ownerBucket: owner,
            qualityBucket: 'quarantine',
            qtyDelta: roundTo(dec(moveQty).negated(), QTY_SCALE),
            refDocType: 'daor',
            refDocNo: header.daorNo,
            refDocId: header.id,
            refLineId: existing.id,
            note: rLine.notes ?? `DAOR ${rLine.disposition}`,
          },
          {
            lotId: existing.lotId,
            moveType: 'quarantine_release',
            ownerBucket: owner,
            qualityBucket: 'good',
            qtyDelta: moveQty,
            refDocType: 'daor',
            refDocNo: header.daorNo,
            refDocId: header.id,
            refLineId: existing.id,
            note: rLine.notes ?? `DAOR ${rLine.disposition}`,
          },
        );
      } else {
        proposedMoves.push({
          lotId: existing.lotId,
          moveType: 'quarantine_writeoff',
          ownerBucket: owner,
          qualityBucket: 'quarantine',
          qtyDelta: roundTo(dec(moveQty).negated(), QTY_SCALE),
          refDocType: 'daor',
          refDocNo: header.daorNo,
          refDocId: header.id,
          refLineId: existing.id,
          note: rLine.notes ?? `DAOR ${rLine.disposition}`,
        });
      }
    }

    const nextResolved = roundTo(add(existing.resolvedQty, targetQty), QTY_SCALE);
    await tx
      .update(daorLines)
      .set({
        resolvedQty: nextResolved,
        disposition: rLine.disposition,
        notes: rLine.notes ?? existing.notes,
        updatedAt: now,
      })
      .where(eq(daorLines.id, existing.id));

    if (rLine.create_resupply_obligation) {
      obligationsToCreate.push({
        id: uuidv7(),
        projectId: actor.projectId,
        sourceType: 'daor',
        sourceDocId: header.id,
        sourceDocNo: header.daorNo,
        lotId: existing.lotId,
        description: lot?.descriptionEn ?? `DAOR ${header.daorNo}`,
        obligatedPartyName:
          rLine.obligated_party_name?.trim() || header.partyName || 'Responsible Party',
        qtyOwed: targetQty,
        qtyReceivedBack: '0.000',
        uom: lot?.uom ?? 'PCS',
        dueDate: rLine.resupply_due_date ?? null,
        status: 'open',
        remarks: rLine.notes ?? null,
        createdBy: actor.userId,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const insertedMoves = await appendValidatedMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    moves: proposedMoves,
  });
  if (obligationsToCreate.length > 0) {
    await tx.insert(resupplyObligations).values(obligationsToCreate);
  }

  const updatedLines = await tx
    .select()
    .from(daorLines)
    .where(eq(daorLines.daorReportId, daorId))
    .orderBy(asc(daorLines.lineNo));
  const allResolved = updatedLines.every((l) => compareDec(l.resolvedQty, l.affectedQty) >= 0);
  const nextStatus = allResolved ? 'closed' : 'in_progress';

  const [updatedHeader] = await tx
    .update(daorReports)
    .set({
      status: nextStatus,
      resolutionNotes: input.resolution_notes ?? header.resolutionNotes,
      resolvedAt: allResolved ? now : header.resolvedAt,
      resolvedBy: allResolved ? actor.userId : header.resolvedBy,
      updatedAt: now,
    })
    .where(eq(daorReports.id, daorId))
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'daor',
    entityId: daorId,
    action: 'daor_resolved',
    afterJson: {
      daor_no: header.daorNo,
      status: nextStatus,
      stock_moves_created: insertedMoves.length,
    },
  });

  await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'daor_reports',
    entityId: daorId,
    data: { id: daorId, daor_no: header.daorNo, status: nextStatus },
  });

  return {
    idempotent: false,
    header: updatedHeader,
    lines: updatedLines,
    stock_moves_created: insertedMoves.length,
    obligations_created: obligationsToCreate.length,
  };
}

export async function reverseDaorTx(
  tx: OrmLike,
  actor: ControlActor,
  daorId: string,
  reason?: string,
) {
  const [header] = await tx
    .select()
    .from(daorReports)
    .where(and(eq(daorReports.id, daorId), eq(daorReports.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'DAOR_NOT_FOUND', 'گزارش DAOR یافت نشد.');
  if (header.status === 'cancelled') {
    return { idempotent: true, header, reversals_created: 0 };
  }

  const rev = await reverseDocumentMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    refDocType: 'daor',
    refDocId: header.id,
    refDocNo: header.daorNo,
    reason,
  });

  const now = new Date();
  const [updated] = await tx
    .update(daorReports)
    .set({
      status: 'cancelled',
      reversedAt: now,
      reversedBy: actor.userId,
      reversalReason: reason ?? null,
      updatedAt: now,
    })
    .where(eq(daorReports.id, daorId))
    .returning();

  return { idempotent: false, header: updated, reversals_created: rev.reversalMoves.length };
}

// ============================================================================
// 3. MNF & Unidentified Materials (FQP02/03-03)
// ============================================================================

export async function createMnfTx(tx: OrmLike, actor: ControlActor, input: CreateMnfInput) {
  const lotIds = input.lines.map((l) => l.lot_id).filter((id): id is string => Boolean(id));
  await assertProjectLots(tx, actor.projectId, lotIds);

  const mnfNo =
    input.mnf_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'mnf'));
  const mnfId = uuidv7();
  const now = new Date();

  const [header] = await tx
    .insert(mnfReports)
    .values({
      id: mnfId,
      projectId: actor.projectId,
      mnfNo,
      mnfNoNorm: normalizeCode(mnfNo),
      reportDate: input.report_date,
      ncrNo: input.ncr_no ?? null,
      unitCode: input.unit_code ?? null,
      reason: input.reason ?? null,
      costBearer: input.cost_bearer,
      status: input.status,
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const lines = await tx
    .insert(mnfLines)
    .values(
      input.lines.map((l, idx) => ({
        id: uuidv7(),
        projectId: actor.projectId,
        mnfReportId: mnfId,
        lineNo: idx + 1,
        lotId: l.lot_id ?? null,
        drawingNo: l.drawing_no ?? null,
        tagKks: l.tag_kks ?? null,
        description: l.description,
        uom: l.uom,
        drawingQty: l.drawing_qty,
        rasQty: l.ras_qty,
        diffQty: computeMnfDifference(l.drawing_qty, l.ras_qty),
        notes: l.notes ?? null,
        createdAt: now,
      })),
    )
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'mnf',
    entityId: mnfId,
    action: 'mnf_created',
    afterJson: { mnf_no: mnfNo, line_count: lines.length },
  });

  return { header, lines };
}

export async function createUnidentifiedTx(
  tx: OrmLike,
  actor: ControlActor,
  input: CreateUnidentifiedInput,
) {
  const recordNo =
    input.record_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'unidentified'));
  const id = uuidv7();
  const now = new Date();

  const [row] = await tx
    .insert(unidentifiedMaterials)
    .values({
      id,
      projectId: actor.projectId,
      recordNo,
      recordNoNorm: normalizeCode(recordNo),
      foundDate: input.found_date,
      locationCode: input.location_code ?? null,
      description: input.description,
      suspectedParty: input.suspected_party ?? null,
      qtyText: input.qty_text ?? null,
      dispositionNotes: input.disposition_notes ?? null,
      status: 'open',
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'unidentified_material',
    entityId: id,
    action: 'unidentified_created',
    afterJson: { record_no: recordNo },
  });

  const changeSeq = await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'unidentified_materials',
    entityId: id,
    data: { id, record_no: recordNo, status: 'open' },
  });

  return { row, change_seq: changeSeq };
}

// ============================================================================
// 4. REP — Replacement Voucher (Attach-18 / 20-17-F)
// ============================================================================

export async function createRepTx(tx: OrmLike, actor: ControlActor, input: CreateRepInput) {
  await assertProjectLots(
    tx,
    actor.projectId,
    input.lines.map((l) => l.lot_id),
  );
  const repNo =
    input.rep_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'rep'));
  const repId = uuidv7();
  const now = new Date();

  const [header] = await tx
    .insert(repVouchers)
    .values({
      id: repId,
      projectId: actor.projectId,
      repNo,
      repNoNorm: normalizeCode(repNo),
      repDate: input.rep_date,
      urgency: input.urgency,
      reason: input.reason ?? null,
      resupplyByParty: input.resupply_by_party ?? null,
      resupplyDueDate: input.resupply_due_date ?? null,
      costBearer: input.cost_bearer,
      status: 'draft',
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const lines = await tx
    .insert(repLines)
    .values(
      input.lines.map((l, idx) => ({
        id: uuidv7(),
        projectId: actor.projectId,
        repVoucherId: repId,
        lineNo: idx + 1,
        direction: l.direction,
        lotId: l.lot_id,
        qty: l.qty,
        ownerBucket: l.owner_bucket,
        qualityBucket: l.quality_bucket,
        notes: l.notes ?? null,
        createdAt: now,
      })),
    )
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'rep',
    entityId: repId,
    action: 'rep_created',
    afterJson: { rep_no: repNo, line_count: lines.length },
  });

  return { header, lines };
}

export async function postRepTx(tx: OrmLike, actor: ControlActor, repId: string) {
  const [header] = await tx
    .select()
    .from(repVouchers)
    .where(and(eq(repVouchers.id, repId), eq(repVouchers.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'REP_NOT_FOUND', 'سند جایگزینی REP یافت نشد.');
  if (header.status === 'posted') {
    return { idempotent: true, header, stock_moves_created: 0, obligations_created: 0 };
  }
  if (header.status === 'cancelled') {
    throw new OpsDomainError(409, 'DOCUMENT_CANCELLED', 'این سند REP ابطال شده است.');
  }

  const lines = await tx
    .select()
    .from(repLines)
    .where(eq(repLines.repVoucherId, repId))
    .orderBy(asc(repLines.lineNo));
  const lotMap = await assertProjectLots(
    tx,
    actor.projectId,
    lines.map((l) => l.lotId),
  );

  const moves: ProposedStockMove[] = lines.map((l) => ({
    lotId: l.lotId,
    moveType: l.direction === 'out' ? 'rep_out' : 'rep_in',
    ownerBucket: l.ownerBucket as OwnerBucket,
    qualityBucket: l.qualityBucket as QualityBucket,
    qtyDelta: l.direction === 'out' ? roundTo(dec(l.qty).negated(), QTY_SCALE) : l.qty,
    refDocType: 'rep',
    refDocNo: header.repNo,
    refDocId: header.id,
    refLineId: l.id,
    partyName: header.resupplyByParty,
    note: l.notes ?? header.reason ?? `REP ${header.repNo}`,
  }));

  const insertedMoves = await appendValidatedMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    moves,
  });

  const now = new Date();
  const [updated] = await tx
    .update(repVouchers)
    .set({ status: 'posted', postedAt: now, postedBy: actor.userId, updatedAt: now })
    .where(eq(repVouchers.id, repId))
    .returning();

  // Stamp REP metadata into stock_lots.custom_fields (preserves legacy Excel export columns!)
  for (const [lotId, lot] of lotMap.entries()) {
    const nextCustom = {
      ...(lot.customFields ?? {}),
      rep_no: header.repNo,
      rep_status: 'OPEN',
    };
    await tx
      .update(stockLots)
      .set({ customFields: nextCustom, updatedAt: now })
      .where(eq(stockLots.id, lotId));
  }

  let obligationsCreated = 0;
  const resupplyParty = header.resupplyByParty?.trim();
  if (resupplyParty) {
    const outLines = lines.filter((l) => l.direction === 'out');
    if (outLines.length > 0) {
      await tx.insert(resupplyObligations).values(
        outLines.map((l) => {
          const lot = lotMap.get(l.lotId);
          return {
            id: uuidv7(),
            projectId: actor.projectId,
            sourceType: 'rep',
            sourceDocId: header.id,
            sourceDocNo: header.repNo,
            lotId: l.lotId,
            description: lot?.descriptionEn ?? `REP ${header.repNo} line #${l.lineNo}`,
            obligatedPartyName: resupplyParty,
            qtyOwed: l.qty,
            qtyReceivedBack: '0.000',
            uom: lot?.uom ?? 'PCS',
            dueDate: header.resupplyDueDate ?? null,
            status: 'open',
            remarks: header.reason ?? null,
            createdBy: actor.userId,
            createdAt: now,
            updatedAt: now,
          };
        }),
      );
      obligationsCreated = outLines.length;
    }
  }

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'rep',
    entityId: repId,
    action: 'rep_posted',
    afterJson: {
      rep_no: header.repNo,
      stock_moves_created: insertedMoves.length,
      obligations_created: obligationsCreated,
    },
  });

  return {
    idempotent: false,
    header: updated,
    stock_moves_created: insertedMoves.length,
    obligations_created: obligationsCreated,
  };
}

export async function reverseRepTx(
  tx: OrmLike,
  actor: ControlActor,
  repId: string,
  reason?: string,
) {
  const [header] = await tx
    .select()
    .from(repVouchers)
    .where(and(eq(repVouchers.id, repId), eq(repVouchers.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'REP_NOT_FOUND', 'سند REP یافت نشد.');
  if (header.status === 'cancelled') {
    return { idempotent: true, header, reversals_created: 0 };
  }

  const rev = await reverseDocumentMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    refDocType: 'rep',
    refDocId: header.id,
    refDocNo: header.repNo,
    reason,
  });

  const now = new Date();
  const [updated] = await tx
    .update(repVouchers)
    .set({
      status: 'cancelled',
      reversedAt: now,
      reversedBy: actor.userId,
      reversalReason: reason ?? null,
      updatedAt: now,
    })
    .where(eq(repVouchers.id, repId))
    .returning();

  return { idempotent: false, header: updated, reversals_created: rev.reversalMoves.length };
}

// ============================================================================
// 5. Re-Supply Obligations
// ============================================================================

export async function createResupplyObligationTx(
  tx: OrmLike,
  actor: ControlActor,
  input: CreateResupplyObligationInput,
) {
  if (input.lot_id) {
    await assertProjectLots(tx, actor.projectId, [input.lot_id]);
  }
  const id = uuidv7();
  const now = new Date();
  const [row] = await tx
    .insert(resupplyObligations)
    .values({
      id,
      projectId: actor.projectId,
      sourceType: input.source_type,
      sourceDocId: input.source_doc_id ?? null,
      sourceDocNo: input.source_doc_no ?? null,
      lotId: input.lot_id ?? null,
      description: input.description,
      obligatedPartyName: input.obligated_party_name,
      qtyOwed: input.qty_owed,
      qtyReceivedBack: '0.000',
      uom: input.uom,
      dueDate: input.due_date ?? null,
      status: 'open',
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'resupply_obligation',
    entityId: id,
    action: 'resupply_obligation_created',
    afterJson: { party: input.obligated_party_name, qty_owed: input.qty_owed },
  });

  return row;
}

export async function recordResupplyReceiptTx(
  tx: OrmLike,
  actor: ControlActor,
  obligationId: string,
  input: RecordResupplyReceiptInput,
) {
  const [ob] = await tx
    .select()
    .from(resupplyObligations)
    .where(
      and(
        eq(resupplyObligations.id, obligationId),
        eq(resupplyObligations.projectId, actor.projectId),
      ),
    )
    .limit(1);
  if (!ob) {
    throw new OpsDomainError(404, 'OBLIGATION_NOT_FOUND', 'تعهد تأمین مجدد یافت نشد.');
  }
  if (ob.status === 'waived') {
    throw new OpsDomainError(409, 'OBLIGATION_WAIVED', 'این تعهد قبلاً بخشوده/بسته شده است.');
  }

  const targetLotId = input.lot_id ?? ob.lotId;
  let stockMovesCreated = 0;
  const now = new Date();
  const receiptId = uuidv7();

  if (input.post_to_lot) {
    if (!targetLotId) {
      throw new OpsDomainError(
        400,
        'LOT_REQUIRED',
        'برای ثبت در دفتر کل موجودی، انتخاب لات الزامی است.',
      );
    }
    const lotMap = await assertProjectLots(tx, actor.projectId, [targetLotId]);
    const lot = lotMap.get(targetLotId);
    const moves = await appendValidatedMoves(tx, {
      projectId: actor.projectId,
      actorUserId: actor.userId,
      moves: [
        {
          lotId: targetLotId,
          moveType: 'resupply_in',
          ownerBucket: input.owner_bucket,
          qualityBucket: 'good',
          qtyDelta: input.qty_received,
          refDocType: 'resupply',
          refDocNo: input.ref_doc_no ?? ob.sourceDocNo ?? 'RESUPPLY',
          refDocId: receiptId,
          partyName: ob.obligatedPartyName,
          locationCode: lot?.locationCode ?? null,
          note: input.notes ?? `Resupply receipt for ${ob.sourceDocNo ?? ob.id}`,
        },
      ],
    });
    stockMovesCreated = moves.length;
  }

  const [receipt] = await tx
    .insert(resupplyReceipts)
    .values({
      id: receiptId,
      projectId: actor.projectId,
      obligationId: ob.id,
      receiptDate: input.receipt_date,
      qtyReceived: input.qty_received,
      refDocNo: input.ref_doc_no ?? null,
      lotId: targetLotId ?? null,
      ownerBucket: input.owner_bucket,
      postedToLedger: input.post_to_lot,
      notes: input.notes ?? null,
      createdBy: actor.userId,
      createdAt: now,
    })
    .returning();

  const nextReceived = roundTo(add(ob.qtyReceivedBack, input.qty_received), QTY_SCALE);
  const nextStatus = computeResupplyStatus(ob.qtyOwed, nextReceived, false);
  const [updated] = await tx
    .update(resupplyObligations)
    .set({ qtyReceivedBack: nextReceived, status: nextStatus, updatedAt: now })
    .where(eq(resupplyObligations.id, ob.id))
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'resupply_obligation',
    entityId: ob.id,
    action: 'resupply_receipt_recorded',
    afterJson: {
      qty_received: input.qty_received,
      qty_received_back: nextReceived,
      status: nextStatus,
      stock_moves_created: stockMovesCreated,
    },
  });

  return { obligation: updated, receipt, stock_moves_created: stockMovesCreated };
}

// ============================================================================
// 6. Location Move (MD1 A–D Storage Class Mismatch Guard)
// ============================================================================

export async function createLocationMoveTx(
  tx: OrmLike,
  actor: ControlActor,
  input: CreateLocationMoveInput,
) {
  const lotMap = await assertProjectLots(
    tx,
    actor.projectId,
    input.lines.map((l) => l.lot_id),
  );

  // Look up target location storage classes in master data when present
  const targetCodes = Array.from(
    new Set(input.lines.map((l) => normalizeCode(l.to_location_code))),
  );
  const locRows =
    targetCodes.length > 0
      ? await tx
          .select()
          .from(locations)
          .where(
            and(
              eq(locations.projectId, actor.projectId),
              inArray(locations.codeNorm, targetCodes),
              isNull(locations.deletedAt),
            ),
          )
      : [];
  const locByCode = new Map(locRows.map((l) => [l.codeNorm, l]));

  let hasClassMismatch = false;
  const resolvedLines: Array<typeof locationMoveLines.$inferInsert> = [];
  const moveId = uuidv7();
  const now = new Date();

  for (const [i, l] of input.lines.entries()) {
    const lot = lotMap.get(l.lot_id);
    if (!lot) {
      throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'لات مورد نظر در این پروژه یافت نشد.');
    }
    const loc = locByCode.get(normalizeCode(l.to_location_code));
    const reqClass = isMapnaClass(lot.storageClass) ? lot.storageClass : null;
    const targetClass =
      l.to_storage_class ?? (isMapnaClass(loc?.storageClassMapna) ? loc.storageClassMapna : null);

    if (reqClass && targetClass && isStorageClassMismatch(reqClass, targetClass)) {
      hasClassMismatch = true;
      const reason = input.class_mismatch_override_reason?.trim() ?? '';
      if (!actor.canApproveOverrides || reason.length < 3) {
        throw new OpsDomainError(
          409,
          'STORAGE_CLASS_MISMATCH',
          `مغایرت کلاس انبارش مپنا: کالا نیازمند کلاس ${reqClass} است اما لوکیشن مقصد کلاس ${targetClass} دارد.`,
          {
            lot_id: lot.id,
            required_class: reqClass,
            target_class: targetClass,
            to_location_code: l.to_location_code,
          },
        );
      }
    }

    resolvedLines.push({
      id: uuidv7(),
      projectId: actor.projectId,
      locationMoveId: moveId,
      lineNo: i + 1,
      lotId: l.lot_id,
      qty: l.qty,
      ownerBucket: l.owner_bucket,
      qualityBucket: l.quality_bucket,
      fromLocationCode: l.from_location_code ?? lot.locationCode ?? null,
      toLocationCode: l.to_location_code,
      fromStorageClass: reqClass,
      toStorageClass: targetClass,
      notes: l.notes ?? null,
      createdAt: now,
    });
  }

  const moveNo =
    input.move_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'location_move'));

  const [header] = await tx
    .insert(locationMoves)
    .values({
      id: moveId,
      projectId: actor.projectId,
      moveNo,
      moveNoNorm: normalizeCode(moveNo),
      moveDate: input.move_date,
      reason: input.reason ?? null,
      classMismatchOverrideReason: hasClassMismatch
        ? (input.class_mismatch_override_reason ?? null)
        : null,
      classMismatchOverrideBy: hasClassMismatch ? actor.userId : null,
      status: 'draft',
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const lines = await tx.insert(locationMoveLines).values(resolvedLines).returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'location_move',
    entityId: moveId,
    action: 'location_move_created',
    afterJson: { move_no: moveNo, class_mismatch_overridden: hasClassMismatch },
  });

  const changeSeq = await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'location_moves',
    entityId: moveId,
    data: { id: moveId, move_no: moveNo, status: 'draft' },
  });

  return { header, lines, change_seq: changeSeq };
}

export async function postLocationMoveTx(tx: OrmLike, actor: ControlActor, moveId: string) {
  const [header] = await tx
    .select()
    .from(locationMoves)
    .where(and(eq(locationMoves.id, moveId), eq(locationMoves.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'LOCATION_MOVE_NOT_FOUND', 'سند جابه‌جایی یافت نشد.');
  if (header.status === 'posted') {
    return { idempotent: true, header, stock_moves_created: 0 };
  }
  if (header.status === 'cancelled') {
    throw new OpsDomainError(409, 'DOCUMENT_CANCELLED', 'این سند جابه‌جایی ابطال شده است.');
  }

  const lines = await tx
    .select()
    .from(locationMoveLines)
    .where(eq(locationMoveLines.locationMoveId, moveId))
    .orderBy(asc(locationMoveLines.lineNo));

  const moves: ProposedStockMove[] = [];
  for (const l of lines) {
    moves.push(
      {
        lotId: l.lotId,
        moveType: 'location_move',
        ownerBucket: l.ownerBucket as OwnerBucket,
        qualityBucket: l.qualityBucket as QualityBucket,
        qtyDelta: roundTo(dec(l.qty).negated(), QTY_SCALE),
        refDocType: 'location_move',
        refDocNo: header.moveNo,
        refDocId: header.id,
        refLineId: l.id,
        locationCode: l.fromLocationCode,
        note: `Out of ${l.fromLocationCode ?? '-'}`,
      },
      {
        lotId: l.lotId,
        moveType: 'location_move',
        ownerBucket: l.ownerBucket as OwnerBucket,
        qualityBucket: l.qualityBucket as QualityBucket,
        qtyDelta: l.qty,
        refDocType: 'location_move',
        refDocNo: header.moveNo,
        refDocId: header.id,
        refLineId: l.id,
        locationCode: l.toLocationCode,
        note: `Into ${l.toLocationCode}`,
      },
    );
  }

  const inserted = await appendValidatedMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    moves,
  });

  const now = new Date();
  for (const l of lines) {
    await tx
      .update(stockLots)
      .set({ locationCode: l.toLocationCode, updatedAt: now })
      .where(and(eq(stockLots.id, l.lotId), eq(stockLots.projectId, actor.projectId)));
  }

  const [updated] = await tx
    .update(locationMoves)
    .set({ status: 'posted', postedAt: now, postedBy: actor.userId, updatedAt: now })
    .where(eq(locationMoves.id, moveId))
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'location_move',
    entityId: moveId,
    action: 'location_move_posted',
    afterJson: { move_no: header.moveNo, stock_moves_created: inserted.length },
  });

  return { idempotent: false, header: updated, stock_moves_created: inserted.length };
}

export async function reverseLocationMoveTx(
  tx: OrmLike,
  actor: ControlActor,
  moveId: string,
  reason?: string,
) {
  const [header] = await tx
    .select()
    .from(locationMoves)
    .where(and(eq(locationMoves.id, moveId), eq(locationMoves.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'LOCATION_MOVE_NOT_FOUND', 'سند جابه‌جایی یافت نشد.');
  if (header.status === 'cancelled') {
    return { idempotent: true, header, reversals_created: 0 };
  }

  const rev = await reverseDocumentMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    refDocType: 'location_move',
    refDocId: header.id,
    refDocNo: header.moveNo,
    reason,
  });

  const now = new Date();
  const [updated] = await tx
    .update(locationMoves)
    .set({
      status: 'cancelled',
      reversedAt: now,
      reversedBy: actor.userId,
      reversalReason: reason ?? null,
      updatedAt: now,
    })
    .where(eq(locationMoves.id, moveId))
    .returning();

  return { idempotent: false, header: updated, reversals_created: rev.reversalMoves.length };
}

// ============================================================================
// 7. Stock Count (Supervisor+ Approval Required)
// ============================================================================

export async function createStockCountTx(
  tx: OrmLike,
  actor: ControlActor,
  input: CreateStockCountInput,
) {
  await assertProjectLots(
    tx,
    actor.projectId,
    input.lines.map((l) => l.lot_id),
  );
  const balances = await getLotsBalances(
    tx,
    actor.projectId,
    input.lines.map((l) => l.lot_id),
  );

  const countNo =
    input.count_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'stock_count'));
  const countId = uuidv7();
  const now = new Date();

  const [header] = await tx
    .insert(stockCounts)
    .values({
      id: countId,
      projectId: actor.projectId,
      countNo,
      countNoNorm: normalizeCode(countNo),
      countDate: input.count_date,
      warehouseCode: input.warehouse_code ?? null,
      title: input.title ?? null,
      status: input.status,
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const lines = await tx
    .insert(stockCountLines)
    .values(
      input.lines.map((l, idx) => {
        const bal = balances.get(l.lot_id);
        const key = `${l.quality_bucket}_${l.owner_bucket}` as keyof typeof bal;
        const bookQty = bal ? String(bal[key] ?? '0.000') : '0.000';
        const diffQty = computeStockCountDiff(bookQty, l.counted_qty);
        return {
          id: uuidv7(),
          projectId: actor.projectId,
          stockCountId: countId,
          lineNo: idx + 1,
          lotId: l.lot_id,
          ownerBucket: l.owner_bucket,
          qualityBucket: l.quality_bucket,
          bookQty,
          countedQty: l.counted_qty,
          diffQty,
          notes: l.notes ?? null,
          createdAt: now,
        };
      }),
    )
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'stock_count',
    entityId: countId,
    action: 'stock_count_created',
    afterJson: { count_no: countNo, status: input.status, line_count: lines.length },
  });

  const changeSeq = await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'stock_counts',
    entityId: countId,
    data: { id: countId, count_no: countNo, status: input.status },
  });

  return { header, lines, change_seq: changeSeq };
}

export async function approveStockCountTx(
  tx: OrmLike,
  actor: ControlActor,
  countId: string,
  approvalNotes?: string | null,
) {
  const [header] = await tx
    .select()
    .from(stockCounts)
    .where(and(eq(stockCounts.id, countId), eq(stockCounts.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'STOCK_COUNT_NOT_FOUND', 'سند انبارگردانی یافت نشد.');
  if (header.status === 'approved') {
    return { idempotent: true, header, stock_moves_created: 0 };
  }
  if (header.status === 'rejected' || header.status === 'cancelled') {
    throw new OpsDomainError(
      409,
      'STOCK_COUNT_NOT_APPROVABLE',
      'امکان تأیید این شمارش وجود ندارد.',
    );
  }

  const lines = await tx
    .select()
    .from(stockCountLines)
    .where(eq(stockCountLines.stockCountId, countId))
    .orderBy(asc(stockCountLines.lineNo));

  const moves: ProposedStockMove[] = lines
    .filter((l) => !dec(l.diffQty).isZero())
    .map((l) => ({
      lotId: l.lotId,
      moveType: 'stock_count_adjust',
      ownerBucket: l.ownerBucket as OwnerBucket,
      qualityBucket: l.qualityBucket as QualityBucket,
      qtyDelta: l.diffQty,
      refDocType: 'stock_count',
      refDocNo: header.countNo,
      refDocId: header.id,
      refLineId: l.id,
      note: approvalNotes ?? l.notes ?? `Stock count adjustment ${header.countNo}`,
    }));

  const inserted = await appendValidatedMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    moves,
  });

  const now = new Date();
  const [updated] = await tx
    .update(stockCounts)
    .set({
      status: 'approved',
      approvedAt: now,
      approvedBy: actor.userId,
      approvalNotes: approvalNotes ?? null,
      updatedAt: now,
    })
    .where(eq(stockCounts.id, countId))
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'stock_count',
    entityId: countId,
    action: 'stock_count_approved',
    afterJson: { count_no: header.countNo, stock_moves_created: inserted.length },
  });

  return { idempotent: false, header: updated, stock_moves_created: inserted.length };
}

export async function reverseStockCountTx(
  tx: OrmLike,
  actor: ControlActor,
  countId: string,
  reason?: string,
) {
  const [header] = await tx
    .select()
    .from(stockCounts)
    .where(and(eq(stockCounts.id, countId), eq(stockCounts.projectId, actor.projectId)))
    .limit(1);
  if (!header) throw new OpsDomainError(404, 'STOCK_COUNT_NOT_FOUND', 'سند انبارگردانی یافت نشد.');
  if (header.status === 'cancelled') {
    return { idempotent: true, header, reversals_created: 0 };
  }

  const rev = await reverseDocumentMoves(tx, {
    projectId: actor.projectId,
    actorUserId: actor.userId,
    refDocType: 'stock_count',
    refDocId: header.id,
    refDocNo: header.countNo,
    reason,
  });

  const now = new Date();
  const [updated] = await tx
    .update(stockCounts)
    .set({
      status: 'cancelled',
      reversedAt: now,
      reversedBy: actor.userId,
      reversalReason: reason ?? null,
      updatedAt: now,
    })
    .where(eq(stockCounts.id, countId))
    .returning();

  return { idempotent: false, header: updated, reversals_created: rev.reversalMoves.length };
}

// ============================================================================
// 8. Purchase Request (MD1EX-FQW15/01-05) & Local MR
// ============================================================================

export async function createPurchaseRequestTx(
  tx: OrmLike,
  actor: ControlActor,
  input: CreatePurchaseRequestInput,
) {
  const ceilingIrr = resolvePmCeiling(actor.procurementLimits);
  const evalResult = evaluateProcurementCeiling(input.lines, ceilingIrr);

  const requestNo =
    input.request_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'purchase_request'));
  const prId = uuidv7();
  const now = new Date();

  const [header] = await tx
    .insert(purchaseRequests)
    .values({
      id: prId,
      projectId: actor.projectId,
      requestNo,
      requestNoNorm: normalizeCode(requestNo),
      requestDate: input.request_date,
      strategyCode: input.strategy_code ?? null,
      hasAttachment: input.has_attachment,
      urgency: input.urgency,
      unitCode: input.unit_code ?? null,
      island: input.island ?? null,
      systemName: input.system_name ?? null,
      basisOfSupply: input.basis_of_supply,
      basisPartyName: input.basis_party_name ?? null,
      basisArticleNo: input.basis_article_no ?? null,
      basisContractSection: input.basis_contract_section ?? null,
      basisContractNo: input.basis_contract_no ?? null,
      basisResponsibility: input.basis_responsibility ?? null,
      basisOtherText: input.basis_other_text ?? null,
      totalEstimatedIrr: evalResult.total_estimated_irr,
      pmCeilingIrrSnapshot: evalResult.pm_ceiling_irr,
      requiresDeputyPmApproval: evalResult.requires_deputy_pm_approval,
      costCenter: input.cost_center ?? null,
      status: input.status,
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  const lines = await tx
    .insert(purchaseRequestLines)
    .values(
      input.lines.map((l, idx) => ({
        id: uuidv7(),
        projectId: actor.projectId,
        purchaseRequestId: prId,
        lineNo: idx + 1,
        materialCode: l.material_code ?? null,
        description: l.description,
        technicalSpecs: l.technical_specs ?? null,
        qty: l.qty,
        uom: l.uom,
        estimatedBudgetIrr: l.estimated_budget_irr,
        usage: l.usage ?? null,
        deliveredQty: l.delivered_qty,
        qcHseConfirmed: l.qc_hse_confirmed,
        createdAt: now,
      })),
    )
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'purchase_request',
    entityId: prId,
    action: 'purchase_request_created',
    afterJson: {
      request_no: requestNo,
      requires_deputy_pm_approval: evalResult.requires_deputy_pm_approval,
    },
  });

  const changeSeq = await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'purchase_requests',
    entityId: prId,
    data: { id: prId, request_no: requestNo, status: input.status },
  });

  return { header, lines, ceiling: evalResult, change_seq: changeSeq };
}

export async function createMrTx(tx: OrmLike, actor: ControlActor, input: CreateMrInput) {
  const mrNo =
    input.mr_no?.trim() ||
    (await allocateDocumentNumber(tx, actor.projectId, actor.projectCode, 'mr'));
  const mrId = uuidv7();
  const now = new Date();

  const [row] = await tx
    .insert(mrRequests)
    .values({
      id: mrId,
      projectId: actor.projectId,
      mrNo,
      mrNoNorm: normalizeCode(mrNo),
      requestDate: input.request_date,
      requesterName: input.requester_name,
      unitCode: input.unit_code ?? null,
      sourceWarehouseNote: input.source_warehouse_note ?? null,
      description: input.description,
      qty: input.qty,
      uom: input.uom,
      status: input.status,
      remarks: input.remarks ?? null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'mr',
    entityId: mrId,
    action: 'mr_created',
    afterJson: { mr_no: mrNo, status: input.status },
  });

  const changeSeq = await appendSyncChange(tx, {
    projectId: actor.projectId,
    entity: 'mr_requests',
    entityId: mrId,
    data: { id: mrId, mr_no: mrNo, status: input.status },
  });

  return { row, change_seq: changeSeq };
}

// ============================================================================
// 9. Freight & Unloading Liquidity CRUD (Option 2 RBAC)
// ============================================================================

export async function createLiquidityTx(
  tx: OrmLike,
  actor: ControlActor,
  input: CreateLiquidityInput,
) {
  const requestNo =
    input.request_no?.trim() ||
    `LIQ-${actor.projectCode}-${tehranToday().replace(/-/g, '')}-${uuidv7().slice(-4).toUpperCase()}`;
  const totalIrr = computeLiquidityTotalIrr(input.freight_amount_irr, input.unloading_amount_irr);
  const id = uuidv7();
  const now = new Date();

  const [row] = await tx
    .insert(freightLiquidityRecords)
    .values({
      id,
      projectId: actor.projectId,
      requestNo,
      requestNoNorm: normalizeCode(requestNo),
      requestDate: input.request_date,
      shipmentNo: input.shipment_no ?? null,
      shipmentNoNorm: input.shipment_no ? normalizeCode(input.shipment_no) : null,
      payeeName: input.payee_name,
      costType: input.cost_type,
      freightAmountIrr: input.freight_amount_irr,
      unloadingAmountIrr: input.unloading_amount_irr,
      totalAmountIrr: totalIrr,
      settlementDate: input.settlement_date ?? null,
      status: input.status,
      arrivalNoticeId: input.arrival_notice_id ?? null,
      inTransitRecordId: input.in_transit_record_id ?? null,
      remarks: input.remarks ?? null,
      legacyRowHash: `live-${id}`,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'liquidity',
    entityId: id,
    action: 'liquidity_created',
    afterJson: { request_no: requestNo, cost_type: input.cost_type, status: input.status },
  });

  return row;
}

export async function updateLiquidityTx(
  tx: OrmLike,
  actor: ControlActor,
  id: string,
  input: UpdateLiquidityInput,
) {
  const [existing] = await tx
    .select()
    .from(freightLiquidityRecords)
    .where(
      and(
        eq(freightLiquidityRecords.id, id),
        eq(freightLiquidityRecords.projectId, actor.projectId),
      ),
    )
    .limit(1);
  if (!existing) {
    throw new OpsDomainError(404, 'LIQUIDITY_NOT_FOUND', 'رکورد نقدینگی حمل یافت نشد.');
  }

  const freight = input.freight_amount_irr ?? existing.freightAmountIrr ?? '0';
  const unloading = input.unloading_amount_irr ?? existing.unloadingAmountIrr ?? '0';
  const total = computeLiquidityTotalIrr(freight, unloading);
  const [updated] = await tx
    .update(freightLiquidityRecords)
    .set({
      payeeName: input.payee_name ?? existing.payeeName,
      costType: input.cost_type ?? existing.costType,
      freightAmountIrr: freight,
      unloadingAmountIrr: unloading,
      totalAmountIrr: total,
      settlementDate:
        input.settlement_date === undefined ? existing.settlementDate : input.settlement_date,
      status: input.status ?? existing.status,
      remarks: input.remarks === undefined ? existing.remarks : input.remarks,
      updatedAt: new Date(),
    })
    .where(eq(freightLiquidityRecords.id, id))
    .returning();

  await recordOpsAudit(tx, {
    actorId: actor.userId,
    projectId: actor.projectId,
    entityType: 'liquidity',
    entityId: id,
    action: 'liquidity_updated',
    afterJson: { status: updated?.status, cost_type: updated?.costType },
  });

  return updated;
}

export async function countOpenOverdueResupply(orm: OrmLike, projectId: string): Promise<number> {
  const today = tehranToday();
  const [row] = await orm
    .select({ count: sql<number>`count(*)::int` })
    .from(resupplyObligations)
    .where(
      and(
        eq(resupplyObligations.projectId, projectId),
        inArray(resupplyObligations.status, ['open', 'partial']),
        sql`${resupplyObligations.dueDate} IS NOT NULL AND ${resupplyObligations.dueDate} < ${today}`,
      ),
    );
  return row?.count ?? 0;
}
