import {
  add,
  BmrFilterQuerySchema,
  CancelMivInputSchema,
  ConvertGuardPreEntryToAnInputSchema,
  CreateArrivalInputSchema,
  CreateBmrReportInputSchema,
  CreateGcvInputSchema,
  CreateGuardPreEntryInputSchema,
  CreateMivIssueInputSchema,
  CreateMivRequestInputSchema,
  CreateOpiInputSchema,
  CreateSmrInputSchema,
  CreateTemporaryEntryInputSchema,
  canApproveSpareOverride,
  canReverseDocument,
  checkSparePartRingFence,
  compareDec,
  computeMivRequestStatus,
  computeTemporaryEntryStatus,
  dec,
  hasPermission,
  normalizeCode,
  OpsDocTypeSchema,
  OpsReverseInputSchema,
  type OwnerBucket,
  QTY_SCALE,
  type QualityBucket,
  RecordTempExitInputSchema,
  roundTo,
  smrConditionToQualityBucket,
  tehranToday,
  UpdateGuardPreEntryInputSchema,
  UuidSchema,
  uuidv7,
} from '@samaan/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  getAuthContext,
  getProjectContext,
  type ProjectAccessContext,
  type SecurityGuards,
  sendApiError,
} from '../auth/context.js';
import type { DbHandle } from '../db/client.js';
import {
  arrivalNoticeLines,
  arrivalNotices,
  bmrReports,
  gcvLines,
  gcvVouchers,
  guardPreEntries,
  inTransitRecords,
  mivIssueLines,
  mivIssues,
  mivRequestLines,
  mivRequests,
  opiLines,
  opiRecords,
  smrReturnLines,
  smrReturns,
  stockLots,
  stockMoves,
  temporaryEntries,
  temporaryEntryExits,
  temporaryEntryLines,
} from '../db/schema.js';
import {
  allocateDocumentNumber,
  appendValidatedMoves,
  calculateBmrData,
  getLotBalances,
  getLotsBalances,
  OpsDomainError,
  type OrmLike,
  type ProposedStockMove,
  peekNextDocumentNumber,
  recordOpsAudit,
  reverseDocumentMoves,
} from '../services/ledgerService.js';

export interface OperationRoutesDeps {
  db: DbHandle;
  guards: SecurityGuards;
}

function handleOpsError(reply: FastifyReply, err: unknown): FastifyReply {
  if (err instanceof OpsDomainError) {
    return sendApiError(reply, err.statusCode, err.code, err.message, err.details);
  }
  const pgCode =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  if (pgCode === '23505') {
    return sendApiError(reply, 409, 'DUPLICATE_DOCUMENT_NO', 'شماره سند در این پروژه تکراری است.');
  }
  throw err;
}

function assertGuardPreEntryModuleEnabled(projCtx: ProjectAccessContext): void {
  const flags = projCtx.project.featureFlags ?? {};
  if (flags['plugins.guard_pre_entry'] === false) {
    throw new OpsDomainError(
      403,
      'MODULE_DISABLED',
      'ماژول پیش‌سند دوبرگی حراست برای این پروژه غیرفعال است.',
    );
  }
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

function parseUuidParam(raw: unknown, reply: FastifyReply, label = 'شناسه'): string | null {
  const parsed = UuidSchema.safeParse(raw);
  if (!parsed.success) {
    sendApiError(reply, 400, 'INVALID_ID', `${label} نامعتبر است.`);
    return null;
  }
  return parsed.data;
}

interface InternalMivIssueParams {
  tx: OrmLike;
  projectId: string;
  actorUserId: string;
  projCtx: ProjectAccessContext;
  mivRequest: typeof mivRequests.$inferSelect;
  issueDate: string;
  receiverName: string;
  remarks?: string | null;
  spareOverrideReason?: string | null;
  allowQuarantineOverride?: boolean;
  quarantineOverrideReason?: string | null;
  overRequestOverrideReason?: string | null;
  lines: ReadonlyArray<{
    miv_request_line_id: string;
    issued_qty: string;
    source_owner_bucket?: 'org' | 'contractor';
    source_quality_bucket?: 'good' | 'quarantine';
  }>;
}

async function postMivIssueTx(params: InternalMivIssueParams) {
  const { tx, projectId, actorUserId, projCtx, mivRequest } = params;

  if (mivRequest.status === 'cancelled') {
    throw new OpsDomainError(409, 'MIV_CANCELLED', 'این حواله لغو شده است و امکان خروج ندارد.');
  }
  if (mivRequest.status === 'fully_issued') {
    throw new OpsDomainError(
      409,
      'MIV_ALREADY_FULLY_ISSUED',
      'تمام اقلام این درخواست حواله قبلاً صادر شده‌اند.',
    );
  }

  const reqLines = await tx
    .select()
    .from(mivRequestLines)
    .where(
      and(
        eq(mivRequestLines.projectId, projectId),
        eq(mivRequestLines.mivRequestId, mivRequest.id),
      ),
    )
    .orderBy(asc(mivRequestLines.lineNo));

  const reqLineById = new Map(reqLines.map((l) => [l.id, l]));
  const lotIds = Array.from(new Set(reqLines.map((l) => l.lotId)));
  const lots =
    lotIds.length > 0
      ? await tx
          .select()
          .from(stockLots)
          .where(and(eq(stockLots.projectId, projectId), inArray(stockLots.id, lotIds)))
      : [];
  const lotById = new Map(lots.map((l) => [l.id, l]));

  const existingIssues = await tx
    .select({ issueSeq: mivIssues.issueSeq })
    .from(mivIssues)
    .where(and(eq(mivIssues.projectId, projectId), eq(mivIssues.mivRequestId, mivRequest.id)));
  const nextSeq = existingIssues.reduce((max, row) => Math.max(max, row.issueSeq), 0) + 1;
  const issueNo = `${mivRequest.mivNo}-#${nextSeq}`;
  const issueId = uuidv7();
  const canOverride = canApproveSpareOverride(projCtx.role, projCtx.permissionOverrides);
  const now = new Date();

  let spareOverrideUsed = false;
  let quarantineOverrideUsed = false;

  const issueLinesToInsert: Array<typeof mivIssueLines.$inferInsert> = [];
  const proposedMoves: ProposedStockMove[] = [];
  const lineIssuedUpdates = new Map<string, string>();
  const runningIssuedByLine = new Map(reqLines.map((l) => [l.id, l.issuedQty]));

  for (const inputLine of params.lines) {
    const reqLine = reqLineById.get(inputLine.miv_request_line_id);
    if (!reqLine) {
      throw new OpsDomainError(404, 'MIV_REQUEST_LINE_NOT_FOUND', 'ردیف درخواستی حواله یافت نشد.', {
        miv_request_line_id: inputLine.miv_request_line_id,
      });
    }

    const lot = lotById.get(reqLine.lotId);
    if (!lot) {
      throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'لات کالای انتخابی یافت نشد.', {
        lot_id: reqLine.lotId,
      });
    }

    const sourceOwner = (inputLine.source_owner_bucket ?? reqLine.sourceOwnerBucket) as
      | 'org'
      | 'contractor';
    const sourceQuality = (inputLine.source_quality_bucket ?? reqLine.sourceQualityBucket) as
      | 'good'
      | 'quarantine';

    // Spare-part ring-fence check
    const spareCheck = checkSparePartRingFence({
      isSparePart: lot.isSparePart,
      canOverride,
      reason: params.spareOverrideReason,
    });
    if (!spareCheck.allowed) {
      throw new OpsDomainError(
        409,
        'SPARE_PART_RINGFENCED',
        spareCheck.reason === 'role_unauthorized'
          ? 'خروج قطعات یدکی رزروشده نیاز به تأیید سرپرست، مدیر تأمین یا مالک سامانه دارد.'
          : 'برای خروج قطعه یدکی رزروشده، ثبت دلیل مجوز خروج الزامی است.',
        {
          lot_id: lot.id,
          reason: spareCheck.reason,
        },
      );
    }
    if (spareCheck.overridden) spareOverrideUsed = true;

    // Quarantine issue block
    if (sourceQuality === 'quarantine') {
      const qReason = params.quarantineOverrideReason?.trim() ?? '';
      if (!params.allowQuarantineOverride || !canOverride || qReason.length < 3) {
        throw new OpsDomainError(
          409,
          'QUARANTINE_ISSUE_BLOCKED',
          'خروج موجودی قرنطینه در حواله عادی مجاز نیست و نیاز به مجوز سرپرست و دلیل کتبی دارد.',
          { lot_id: lot.id },
        );
      }
      quarantineOverrideUsed = true;
    }

    // Over-request check
    const currentLineIssued = runningIssuedByLine.get(reqLine.id) ?? '0.000';
    const nextLineIssued = roundTo(add(currentLineIssued, inputLine.issued_qty), QTY_SCALE);
    if (compareDec(nextLineIssued, reqLine.requestedQty) > 0) {
      const overReason = params.overRequestOverrideReason?.trim() ?? '';
      if (!canOverride || overReason.length < 3) {
        throw new OpsDomainError(
          409,
          'MIV_EXCEEDS_REQUESTED',
          `مقدار تجمعی خروجی (${nextLineIssued}) از مقدار درخواست‌شده (${reqLine.requestedQty}) بیشتر است.`,
          {
            miv_request_line_id: reqLine.id,
            requested_qty: reqLine.requestedQty,
            issued_so_far: currentLineIssued,
            attempted_qty: inputLine.issued_qty,
          },
        );
      }
    }

    runningIssuedByLine.set(reqLine.id, nextLineIssued);
    lineIssuedUpdates.set(reqLine.id, nextLineIssued);

    const issueLineId = uuidv7();
    issueLinesToInsert.push({
      id: issueLineId,
      projectId,
      mivIssueId: issueId,
      mivRequestLineId: reqLine.id,
      lotId: lot.id,
      issuedQty: inputLine.issued_qty,
      sourceOwnerBucket: sourceOwner,
      sourceQualityBucket: sourceQuality,
      createdAt: now,
    });

    proposedMoves.push(
      {
        lotId: lot.id,
        moveType: 'miv_issue',
        ownerBucket: sourceOwner,
        qualityBucket: sourceQuality,
        qtyDelta: roundTo(dec(inputLine.issued_qty).negated(), QTY_SCALE),
        refDocType: 'miv_issue',
        refDocNo: issueNo,
        refDocId: issueId,
        refLineId: issueLineId,
        partyName: mivRequest.contractorName ?? mivRequest.requesterName,
        locationCode: lot.locationCode,
        note: params.remarks ?? null,
      },
      {
        lotId: lot.id,
        moveType: 'miv_issue',
        ownerBucket: 'site_installed',
        qualityBucket: sourceQuality,
        qtyDelta: inputLine.issued_qty,
        refDocType: 'miv_issue',
        refDocNo: issueNo,
        refDocId: issueId,
        refLineId: issueLineId,
        partyName: mivRequest.contractorName ?? mivRequest.requesterName,
        locationCode: lot.locationCode,
        note: params.remarks ?? null,
      },
    );
  }

  // Enforce non-negative stock across all touched lots before inserting issue records
  const createdMoves = await appendValidatedMoves(tx, {
    projectId,
    actorUserId,
    moves: proposedMoves,
  });

  const [createdIssue] = await tx
    .insert(mivIssues)
    .values({
      id: issueId,
      projectId,
      mivRequestId: mivRequest.id,
      issueSeq: nextSeq,
      issueNo,
      issueDate: params.issueDate,
      receiverName: params.receiverName,
      status: 'posted',
      spareOverrideReason: spareOverrideUsed ? (params.spareOverrideReason?.trim() ?? null) : null,
      spareOverrideBy: spareOverrideUsed ? actorUserId : null,
      quarantineOverrideReason: quarantineOverrideUsed
        ? (params.quarantineOverrideReason?.trim() ?? null)
        : null,
      remarks: params.remarks ?? null,
      postedAt: now,
      postedBy: actorUserId,
      createdAt: now,
    })
    .returning();

  await tx.insert(mivIssueLines).values(issueLinesToInsert);

  for (const [lineId, nextIssued] of lineIssuedUpdates.entries()) {
    await tx
      .update(mivRequestLines)
      .set({ issuedQty: nextIssued, updatedAt: now })
      .where(eq(mivRequestLines.id, lineId));
  }

  const nextStatusLines = reqLines.map((l) => ({
    requested_qty: l.requestedQty,
    issued_qty: runningIssuedByLine.get(l.id) ?? l.issuedQty,
  }));
  const nextStatus = computeMivRequestStatus(nextStatusLines, mivRequest.status as 'approved');

  const [updatedRequest] = await tx
    .update(mivRequests)
    .set({ status: nextStatus, updatedAt: now })
    .where(eq(mivRequests.id, mivRequest.id))
    .returning();

  await recordOpsAudit(tx, {
    actorId: actorUserId,
    projectId,
    entityType: 'miv_issue',
    entityId: issueId,
    action: 'miv_issue_posted',
    afterJson: {
      miv_no: mivRequest.mivNo,
      issue_no: issueNo,
      issue_seq: nextSeq,
      receiver_name: params.receiverName,
      request_status_after: nextStatus,
      moves_count: createdMoves.length,
    },
  });

  if (spareOverrideUsed) {
    await recordOpsAudit(tx, {
      actorId: actorUserId,
      projectId,
      entityType: 'miv_issue',
      entityId: issueId,
      action: 'miv_spare_part_override',
      afterJson: {
        miv_no: mivRequest.mivNo,
        issue_no: issueNo,
        reason: params.spareOverrideReason?.trim() ?? null,
      },
    });
  }

  return {
    issue: createdIssue,
    issue_lines: issueLinesToInsert,
    miv_request: updatedRequest,
    stock_moves_created: createdMoves.length,
  };
}

export function registerOperationRoutes(app: FastifyInstance, deps: OperationRoutesDeps): void {
  const { db, guards } = deps;

  // ==========================================================================
  // 0. Operational Summary & Next Document Number
  // ==========================================================================

  app.get(
    '/api/v1/ops/summary',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const projectId = projCtx.project.id;
        const today = tehranToday();

        const [
          preEntries,
          tempEntries,
          pendingOpis,
          partialMivs,
          openMivs,
          lotBalancesRaw,
          recentAn,
          recentOpi,
          recentGcv,
          recentMiv,
          recentSmr,
        ] = await Promise.all([
          db.orm
            .select({ id: guardPreEntries.id, status: guardPreEntries.status })
            .from(guardPreEntries)
            .where(
              and(
                eq(guardPreEntries.projectId, projectId),
                inArray(guardPreEntries.status, ['draft', 'verified']),
              ),
            ),
          db.orm
            .select({
              id: temporaryEntries.id,
              status: temporaryEntries.status,
              returnDueDate: temporaryEntries.returnDueDate,
            })
            .from(temporaryEntries)
            .where(
              and(
                eq(temporaryEntries.projectId, projectId),
                inArray(temporaryEntries.status, ['open', 'partially_returned']),
              ),
            ),
          db.orm
            .select({ id: opiRecords.id })
            .from(opiRecords)
            .where(and(eq(opiRecords.projectId, projectId), eq(opiRecords.status, 'draft'))),
          db.orm
            .select({ id: mivRequests.id })
            .from(mivRequests)
            .where(
              and(eq(mivRequests.projectId, projectId), eq(mivRequests.status, 'partially_issued')),
            ),
          db.orm
            .select({ id: mivRequests.id })
            .from(mivRequests)
            .where(
              and(
                eq(mivRequests.projectId, projectId),
                inArray(mivRequests.status, ['draft', 'approved', 'partially_issued']),
              ),
            ),
          db.orm
            .select({
              lotId: stockMoves.lotId,
              ownerBucket: stockMoves.ownerBucket,
              qualityBucket: stockMoves.qualityBucket,
              qty: sql<string>`SUM(${stockMoves.qtyDelta})::text`,
              arrivalDate: stockLots.arrivalDate,
            })
            .from(stockMoves)
            .innerJoin(stockLots, eq(stockLots.id, stockMoves.lotId))
            .where(
              and(
                eq(stockMoves.projectId, projectId),
                inArray(stockMoves.qualityBucket, ['unopened', 'quarantine']),
              ),
            )
            .groupBy(
              stockMoves.lotId,
              stockMoves.ownerBucket,
              stockMoves.qualityBucket,
              stockLots.arrivalDate,
            ),
          db.orm
            .select({
              id: arrivalNotices.id,
              docNo: arrivalNotices.anNo,
              status: arrivalNotices.status,
              docDate: arrivalNotices.arrivalDate,
              createdAt: arrivalNotices.createdAt,
            })
            .from(arrivalNotices)
            .where(eq(arrivalNotices.projectId, projectId))
            .orderBy(desc(arrivalNotices.createdAt))
            .limit(5),
          db.orm
            .select({
              id: opiRecords.id,
              docNo: opiRecords.opiNo,
              status: opiRecords.status,
              docDate: opiRecords.opiDate,
              createdAt: opiRecords.createdAt,
            })
            .from(opiRecords)
            .where(eq(opiRecords.projectId, projectId))
            .orderBy(desc(opiRecords.createdAt))
            .limit(5),
          db.orm
            .select({
              id: gcvVouchers.id,
              docNo: gcvVouchers.gcvNo,
              status: gcvVouchers.status,
              docDate: gcvVouchers.gcvDate,
              createdAt: gcvVouchers.createdAt,
            })
            .from(gcvVouchers)
            .where(eq(gcvVouchers.projectId, projectId))
            .orderBy(desc(gcvVouchers.createdAt))
            .limit(5),
          db.orm
            .select({
              id: mivRequests.id,
              docNo: mivRequests.mivNo,
              status: mivRequests.status,
              docDate: mivRequests.requestDate,
              createdAt: mivRequests.createdAt,
            })
            .from(mivRequests)
            .where(eq(mivRequests.projectId, projectId))
            .orderBy(desc(mivRequests.createdAt))
            .limit(5),
          db.orm
            .select({
              id: smrReturns.id,
              docNo: smrReturns.smrNo,
              status: smrReturns.status,
              docDate: smrReturns.returnDate,
              createdAt: smrReturns.createdAt,
            })
            .from(smrReturns)
            .where(eq(smrReturns.projectId, projectId))
            .orderBy(desc(smrReturns.createdAt))
            .limit(5),
        ]);

        const awaitingOpiLots = new Map<string, string | null>();
        const quarantineLots = new Set<string>();
        for (const r of lotBalancesRaw) {
          if (compareDec(r.qty, 0) <= 0) continue;
          if (r.qualityBucket === 'unopened') {
            awaitingOpiLots.set(r.lotId, r.arrivalDate);
          } else if (r.qualityBucket === 'quarantine') {
            quarantineLots.add(r.lotId);
          }
        }

        let aging15d = 0;
        let aging30d = 0;
        for (const arrivalDate of awaitingOpiLots.values()) {
          if (!arrivalDate) continue;
          const age = daysBetweenIso(arrivalDate, today);
          if (age >= 30) aging30d += 1;
          else if (age >= 15) aging15d += 1;
        }

        const overdueTempEntries = tempEntries.filter(
          (t) => t.returnDueDate !== null && t.returnDueDate < today,
        ).length;

        const recentDocuments = [
          ...recentAn.map((d) => ({ ...d, doc_type: 'arrival' as const })),
          ...recentOpi.map((d) => ({ ...d, doc_type: 'opi' as const })),
          ...recentGcv.map((d) => ({ ...d, doc_type: 'gcv' as const })),
          ...recentMiv.map((d) => ({ ...d, doc_type: 'miv' as const })),
          ...recentSmr.map((d) => ({ ...d, doc_type: 'smr' as const })),
        ]
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, 15)
          .map((d) => ({
            id: d.id,
            doc_type: d.doc_type,
            doc_no: d.docNo,
            status: d.status,
            doc_date: d.docDate,
            created_at: d.createdAt.toISOString(),
          }));

        return reply.send({
          as_of_date: today,
          guard_pre_entry_enabled:
            projCtx.project.featureFlags?.['plugins.guard_pre_entry'] !== false,
          pending_pre_entries: preEntries.length,
          open_temp_entries: tempEntries.length,
          overdue_temp_entries: overdueTempEntries,
          awaiting_opi_lots: awaitingOpiLots.size,
          awaiting_opi_15d: aging15d,
          awaiting_opi_30d: aging30d,
          draft_opi_docs: pendingOpis.length,
          active_partial_mivs: partialMivs.length,
          open_miv_requests: openMivs.length,
          open_quarantine_lots: quarantineLots.size,
          recent_documents: recentDocuments,
        });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.get(
    '/api/v1/ops/next-number',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const query = request.query as { docType?: string; prefix?: string };
        const parsedType = OpsDocTypeSchema.safeParse(query.docType);
        if (!parsedType.success) {
          return sendApiError(reply, 400, 'INVALID_DOC_TYPE', 'نوع سند نامعتبر است.');
        }
        const suggestion = await peekNextDocumentNumber(
          db.orm,
          projCtx.project.id,
          projCtx.project.code,
          parsedType.data,
          query.prefix,
        );
        return reply.send(suggestion);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 1. Guard Pre-Entry (feature-flagged optional 2-page security form)
  // ==========================================================================

  app.get(
    '/api/v1/ops/guard-pre-entries',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        assertGuardPreEntryModuleEnabled(projCtx);
        const rows = await db.orm
          .select()
          .from(guardPreEntries)
          .where(eq(guardPreEntries.projectId, projCtx.project.id))
          .orderBy(desc(guardPreEntries.createdAt));
        return reply.send({ items: rows });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/guard-pre-entries',
    { preHandler: guards.requireProjectAccess({ permission: 'field_draft.create' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        assertGuardPreEntryModuleEnabled(projCtx);

        const parsed = CreateGuardPreEntryInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات پیش‌سند حراست معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const created = await db.orm.transaction(async (tx) => {
          if (input.in_transit_record_id) {
            const [transit] = await tx
              .select({ id: inTransitRecords.id })
              .from(inTransitRecords)
              .where(
                and(
                  eq(inTransitRecords.id, input.in_transit_record_id),
                  eq(inTransitRecords.projectId, projCtx.project.id),
                ),
              )
              .limit(1);
            if (!transit) {
              throw new OpsDomainError(
                404,
                'IN_TRANSIT_NOT_FOUND',
                'رکورد در راه مرتبط در این پروژه یافت نشد.',
              );
            }
          }

          const permitNo =
            input.permit_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'guard_pre_entry',
            ));
          const now = new Date();
          const [row] = await tx
            .insert(guardPreEntries)
            .values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              permitNo,
              permitNoNorm: normalizeCode(permitNo),
              permitDate: input.permit_date,
              inTransitRecordId: input.in_transit_record_id ?? null,
              supplierName: input.supplier_name ?? null,
              carrierName: input.carrier_name ?? null,
              vehiclePlate: input.vehicle_plate ?? null,
              driverName: input.driver_name ?? null,
              billOfLadingNo: input.bill_of_lading_no ?? null,
              packageCountDeclared: input.package_count_declared ?? null,
              grossWeightDeclaredKg: input.gross_weight_declared_kg ?? null,
              securityOfficerName: input.security_officer_name ?? null,
              remarks: input.remarks ?? null,
              status: input.status,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'guard_pre_entry',
            entityId: row?.id ?? '',
            action: 'guard_pre_entry_created',
            afterJson: { permit_no: permitNo, status: input.status },
          });

          return row;
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.patch(
    '/api/v1/ops/guard-pre-entries/:id',
    { preHandler: guards.requireProjectAccess({ permission: 'field_draft.create' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        assertGuardPreEntryModuleEnabled(projCtx);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه پیش‌سند');
        if (!id) return;

        const parsed = UpdateGuardPreEntryInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات ویرایش پیش‌سند معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const updated = await db.orm.transaction(async (tx) => {
          const [existing] = await tx
            .select()
            .from(guardPreEntries)
            .where(
              and(eq(guardPreEntries.id, id), eq(guardPreEntries.projectId, projCtx.project.id)),
            )
            .limit(1);
          if (!existing) {
            throw new OpsDomainError(404, 'NOT_FOUND', 'پیش‌سند حراست یافت نشد.');
          }
          if (existing.status === 'converted_to_arrival') {
            throw new OpsDomainError(
              409,
              'ALREADY_CONVERTED',
              'این پیش‌سند به صورتجلسه ورود تبدیل شده و قابل ویرایش نیست.',
            );
          }

          const [row] = await tx
            .update(guardPreEntries)
            .set({
              ...(input.permit_date !== undefined ? { permitDate: input.permit_date } : {}),
              ...(input.in_transit_record_id !== undefined
                ? { inTransitRecordId: input.in_transit_record_id }
                : {}),
              ...(input.supplier_name !== undefined ? { supplierName: input.supplier_name } : {}),
              ...(input.carrier_name !== undefined ? { carrierName: input.carrier_name } : {}),
              ...(input.vehicle_plate !== undefined ? { vehiclePlate: input.vehicle_plate } : {}),
              ...(input.driver_name !== undefined ? { driverName: input.driver_name } : {}),
              ...(input.bill_of_lading_no !== undefined
                ? { billOfLadingNo: input.bill_of_lading_no }
                : {}),
              ...(input.package_count_declared !== undefined
                ? { packageCountDeclared: input.package_count_declared }
                : {}),
              ...(input.gross_weight_declared_kg !== undefined
                ? { grossWeightDeclaredKg: input.gross_weight_declared_kg }
                : {}),
              ...(input.security_officer_name !== undefined
                ? { securityOfficerName: input.security_officer_name }
                : {}),
              ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
              ...(input.status !== undefined ? { status: input.status } : {}),
              updatedAt: new Date(),
            })
            .where(eq(guardPreEntries.id, id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'guard_pre_entry',
            entityId: id,
            action: 'guard_pre_entry_updated',
            beforeJson: { status: existing.status },
            afterJson: { status: row?.status },
          });

          return row;
        });

        return reply.send(updated);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/guard-pre-entries/:id/convert-to-an',
    { preHandler: guards.requireProjectAccess({ permission: 'document.draft' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        assertGuardPreEntryModuleEnabled(projCtx);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه پیش‌سند');
        if (!id) return;

        const parsed = ConvertGuardPreEntryToAnInputSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات تبدیل پیش‌سند به صورتجلسه ورود معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const result = await db.orm.transaction(async (tx) => {
          const [pre] = await tx
            .select()
            .from(guardPreEntries)
            .where(
              and(eq(guardPreEntries.id, id), eq(guardPreEntries.projectId, projCtx.project.id)),
            )
            .limit(1);
          if (!pre) {
            throw new OpsDomainError(404, 'NOT_FOUND', 'پیش‌سند حراست یافت نشد.');
          }

          if (pre.status === 'converted_to_arrival' && pre.linkedArrivalId) {
            const [existingAn] = await tx
              .select()
              .from(arrivalNotices)
              .where(eq(arrivalNotices.id, pre.linkedArrivalId))
              .limit(1);
            return { idempotent: true, guard_pre_entry: pre, arrival: existingAn ?? null };
          }
          if (pre.status === 'cancelled') {
            throw new OpsDomainError(
              409,
              'DOCUMENT_CANCELLED',
              'پیش‌سند لغوشده قابل تبدیل به صورتجلسه ورود نیست.',
            );
          }

          const anNo =
            input.an_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'arrival',
            ));
          const now = new Date();
          const anId = uuidv7();

          const [createdAn] = await tx
            .insert(arrivalNotices)
            .values({
              id: anId,
              projectId: projCtx.project.id,
              anNo,
              anNoNorm: normalizeCode(anNo),
              arrivalDate: input.arrival_date ?? pre.permitDate,
              sourceType: 'guard_pre_entry',
              inTransitRecordId: pre.inTransitRecordId,
              guardPreEntryId: pre.id,
              isHandCarry: false,
              supplierName: pre.supplierName,
              releaseNo: input.release_no ?? null,
              packingListNo: input.packing_list_no ?? null,
              waybillNo: pre.billOfLadingNo,
              vehiclePlate: pre.vehiclePlate,
              driverName: pre.driverName,
              carrierName: pre.carrierName,
              unitCode: input.unit_code ?? null,
              unloadingPlace: input.unloading_place ?? null,
              packageCount: pre.packageCountDeclared,
              grossWeightKg: pre.grossWeightDeclaredKg,
              status: 'draft',
              remarks: input.remarks ?? pre.remarks,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          if (input.lines.length > 0) {
            await tx.insert(arrivalNoticeLines).values(
              input.lines.map((line, idx) => ({
                id: uuidv7(),
                projectId: projCtx.project.id,
                arrivalNoticeId: anId,
                lineNo: idx + 1,
                lotId: line.lot_id ?? null,
                packageNo: line.package_no ?? null,
                itemNo: line.item_no ?? null,
                tagKks: line.tag_kks ?? null,
                materialCode: line.material_code ?? null,
                descriptionEn: line.description_en,
                descriptionFa: line.description_fa ?? null,
                technicalInfo: line.technical_info ?? null,
                uom: line.uom,
                qtyPackingList: line.qty_packing_list ?? line.qty_arrived,
                qtyArrived: line.qty_arrived,
                grossWeightKg: line.gross_weight_kg ?? null,
                netWeightKg: line.net_weight_kg ?? null,
                unitCode: line.unit_code ?? input.unit_code ?? null,
                systemName: line.system_name ?? null,
                subsystemName: line.subsystem_name ?? null,
                locationCode: line.location_code ?? null,
                storageClass: line.storage_class ?? null,
                isSparePart: line.is_spare_part,
                remarks: line.remarks ?? null,
                createdAt: now,
              })),
            );
          }

          const [updatedPre] = await tx
            .update(guardPreEntries)
            .set({
              status: 'converted_to_arrival',
              linkedArrivalId: anId,
              updatedAt: now,
            })
            .where(eq(guardPreEntries.id, pre.id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'guard_pre_entry',
            entityId: pre.id,
            action: 'guard_pre_entry_converted_to_an',
            afterJson: { permit_no: pre.permitNo, an_no: anNo, arrival_id: anId },
          });

          return { idempotent: false, guard_pre_entry: updatedPre, arrival: createdAn };
        });

        return reply.status(result.idempotent ? 200 : 201).send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 2. Temporary Entries & Re-Exit (standalone register with temp_exit)
  // ==========================================================================

  app.get(
    '/api/v1/ops/temporary-entries',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const today = tehranToday();
        const headers = await db.orm
          .select()
          .from(temporaryEntries)
          .where(eq(temporaryEntries.projectId, projCtx.project.id))
          .orderBy(desc(temporaryEntries.createdAt));

        if (headers.length === 0) {
          return reply.send({ items: [] });
        }

        const ids = headers.map((h) => h.id);
        const [lines, exits] = await Promise.all([
          db.orm
            .select()
            .from(temporaryEntryLines)
            .where(inArray(temporaryEntryLines.temporaryEntryId, ids))
            .orderBy(asc(temporaryEntryLines.lineNo)),
          db.orm
            .select()
            .from(temporaryEntryExits)
            .where(inArray(temporaryEntryExits.temporaryEntryId, ids))
            .orderBy(asc(temporaryEntryExits.createdAt)),
        ]);

        const linesByEntry = new Map<string, typeof lines>();
        for (const l of lines) {
          const arr = linesByEntry.get(l.temporaryEntryId) ?? [];
          arr.push(l);
          linesByEntry.set(l.temporaryEntryId, arr);
        }
        const exitsByEntry = new Map<string, typeof exits>();
        for (const e of exits) {
          const arr = exitsByEntry.get(e.temporaryEntryId) ?? [];
          arr.push(e);
          exitsByEntry.set(e.temporaryEntryId, arr);
        }

        return reply.send({
          items: headers.map((h) => ({
            ...h,
            is_overdue:
              h.status !== 'closed' && h.returnDueDate !== null && h.returnDueDate < today,
            lines: linesByEntry.get(h.id) ?? [],
            exits: exitsByEntry.get(h.id) ?? [],
          })),
        });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/temporary-entries',
    { preHandler: guards.requireProjectAccess({ permission: 'field_draft.create' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const parsed = CreateTemporaryEntryInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات ورود موقت معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const created = await db.orm.transaction(async (tx) => {
          const entryNo =
            input.entry_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'temporary_entry',
            ));
          const now = new Date();
          const entryId = uuidv7();
          const [header] = await tx
            .insert(temporaryEntries)
            .values({
              id: entryId,
              projectId: projCtx.project.id,
              entryNo,
              entryNoNorm: normalizeCode(entryNo),
              guardPermitNo: input.guard_permit_no ?? null,
              entryDate: input.entry_date,
              partyId: input.party_id ?? null,
              partyName: input.party_name,
              vehiclePlate: input.vehicle_plate ?? null,
              driverName: input.driver_name ?? null,
              returnDueDate: input.return_due_date ?? null,
              status: 'open',
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          const insertedLines = await tx
            .insert(temporaryEntryLines)
            .values(
              input.lines.map((line, idx) => ({
                id: uuidv7(),
                projectId: projCtx.project.id,
                temporaryEntryId: entryId,
                lineNo: idx + 1,
                description: line.description,
                serialOrPlate: line.serial_or_plate ?? null,
                uom: line.uom,
                qtyIn: line.qty_in,
                qtyReturned: '0.000',
                remarks: line.remarks ?? null,
                createdAt: now,
                updatedAt: now,
              })),
            )
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'temporary_entry',
            entityId: entryId,
            action: 'temp_in_recorded',
            afterJson: {
              entry_no: entryNo,
              party_name: input.party_name,
              line_count: insertedLines.length,
            },
          });

          return { ...header, lines: insertedLines, exits: [] };
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/temporary-entries/:id/exit',
    { preHandler: guards.requireProjectAccess({ permission: 'field_draft.create' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه ورود موقت');
        if (!id) return;

        const parsed = RecordTempExitInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات خروج موقت معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const result = await db.orm.transaction(async (tx) => {
          const [entry] = await tx
            .select()
            .from(temporaryEntries)
            .where(
              and(eq(temporaryEntries.id, id), eq(temporaryEntries.projectId, projCtx.project.id)),
            )
            .limit(1);
          if (!entry) {
            throw new OpsDomainError(404, 'NOT_FOUND', 'سند ورود موقت یافت نشد.');
          }
          if (entry.status === 'closed') {
            throw new OpsDomainError(409, 'ALREADY_CLOSED', 'این ورود موقت قبلاً بسته شده است.');
          }

          const lines = await tx
            .select()
            .from(temporaryEntryLines)
            .where(eq(temporaryEntryLines.temporaryEntryId, id))
            .orderBy(asc(temporaryEntryLines.lineNo));
          const lineById = new Map(lines.map((l) => [l.id, l]));
          const runningReturned = new Map(lines.map((l) => [l.id, l.qtyReturned]));
          const exitLinesSummary: Array<{
            line_id: string;
            description: string;
            qty_exit: string;
          }> = [];

          for (const reqLine of input.lines) {
            const line = lineById.get(reqLine.line_id);
            if (!line) {
              throw new OpsDomainError(404, 'LINE_NOT_FOUND', 'ردیف ورود موقت یافت نشد.', {
                line_id: reqLine.line_id,
              });
            }
            const curReturned = runningReturned.get(line.id) ?? '0.000';
            const nextReturned = roundTo(add(curReturned, reqLine.qty_exit), QTY_SCALE);
            if (compareDec(nextReturned, line.qtyIn) > 0) {
              throw new OpsDomainError(
                409,
                'TEMP_EXIT_EXCEEDS_OPEN_QTY',
                `مقدار خروجی از مانده باز ردیف بیشتر است (واردشده: ${line.qtyIn}، برگشتی تاکنون: ${curReturned}).`,
                {
                  line_id: line.id,
                  qty_in: line.qtyIn,
                  qty_returned: curReturned,
                  qty_exit: reqLine.qty_exit,
                },
              );
            }
            runningReturned.set(line.id, nextReturned);
            exitLinesSummary.push({
              line_id: line.id,
              description: line.description,
              qty_exit: reqLine.qty_exit,
            });
          }

          const now = new Date();
          for (const [lineId, nextReturned] of runningReturned.entries()) {
            await tx
              .update(temporaryEntryLines)
              .set({ qtyReturned: nextReturned, updatedAt: now })
              .where(eq(temporaryEntryLines.id, lineId));
          }

          const [exitEvent] = await tx
            .insert(temporaryEntryExits)
            .values({
              id: uuidv7(),
              projectId: projCtx.project.id,
              temporaryEntryId: id,
              exitDate: input.exit_date,
              exitPermitNo: input.exit_permit_no ?? null,
              receiverName: input.receiver_name ?? null,
              linesJson: exitLinesSummary,
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
            })
            .returning();

          const nextStatus = computeTemporaryEntryStatus(
            lines.map((l) => ({
              qty_in: l.qtyIn,
              qty_returned: runningReturned.get(l.id) ?? l.qtyReturned,
            })),
          );

          const [updatedHeader] = await tx
            .update(temporaryEntries)
            .set({
              status: nextStatus,
              closedAt: nextStatus === 'closed' ? now : null,
              updatedAt: now,
            })
            .where(eq(temporaryEntries.id, id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'temporary_entry',
            entityId: id,
            action: 'temp_exit_recorded',
            afterJson: {
              entry_no: entry.entryNo,
              status: nextStatus,
              exit_lines: exitLinesSummary,
            },
          });

          const updatedLines = await tx
            .select()
            .from(temporaryEntryLines)
            .where(eq(temporaryEntryLines.temporaryEntryId, id))
            .orderBy(asc(temporaryEntryLines.lineNo));

          return {
            ...updatedHeader,
            lines: updatedLines,
            latest_exit: exitEvent,
          };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 3. Arrival Notices (AN)
  // ==========================================================================

  app.get(
    '/api/v1/ops/arrivals',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const items = await db.orm
          .select()
          .from(arrivalNotices)
          .where(eq(arrivalNotices.projectId, projCtx.project.id))
          .orderBy(desc(arrivalNotices.createdAt));
        return reply.send({ items });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.get(
    '/api/v1/ops/arrivals/:id',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const id = parseUuidParam(
          (request.params as { id?: string }).id,
          reply,
          'شناسه صورتجلسه ورود',
        );
        if (!id) return;

        const [header] = await db.orm
          .select()
          .from(arrivalNotices)
          .where(and(eq(arrivalNotices.id, id), eq(arrivalNotices.projectId, projCtx.project.id)))
          .limit(1);
        if (!header) {
          return sendApiError(reply, 404, 'NOT_FOUND', 'صورتجلسه ورود یافت نشد.');
        }

        const lines = await db.orm
          .select()
          .from(arrivalNoticeLines)
          .where(eq(arrivalNoticeLines.arrivalNoticeId, id))
          .orderBy(asc(arrivalNoticeLines.lineNo));

        const lotIds = lines.map((l) => l.lotId).filter((v): v is string => Boolean(v));
        const balances = await getLotsBalances(db.orm, projCtx.project.id, lotIds);

        return reply.send({
          ...header,
          lines: lines.map((l) => ({
            ...l,
            lot_balances: l.lotId ? (balances.get(l.lotId) ?? null) : null,
          })),
        });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/arrivals',
    { preHandler: guards.requireProjectAccess({ permission: 'field_draft.create' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const parsed = CreateArrivalInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات صورتجلسه ورود معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const created = await db.orm.transaction(async (tx) => {
          if (input.in_transit_record_id) {
            const [transit] = await tx
              .select({ id: inTransitRecords.id })
              .from(inTransitRecords)
              .where(
                and(
                  eq(inTransitRecords.id, input.in_transit_record_id),
                  eq(inTransitRecords.projectId, projCtx.project.id),
                ),
              )
              .limit(1);
            if (!transit) {
              throw new OpsDomainError(
                404,
                'IN_TRANSIT_NOT_FOUND',
                'رکورد در راه مرتبط در این پروژه یافت نشد.',
              );
            }
          }
          if (input.guard_pre_entry_id) {
            const [pre] = await tx
              .select({ id: guardPreEntries.id })
              .from(guardPreEntries)
              .where(
                and(
                  eq(guardPreEntries.id, input.guard_pre_entry_id),
                  eq(guardPreEntries.projectId, projCtx.project.id),
                ),
              )
              .limit(1);
            if (!pre) {
              throw new OpsDomainError(404, 'GUARD_PRE_ENTRY_NOT_FOUND', 'پیش‌سند حراست یافت نشد.');
            }
          }

          const linkedLotIds = input.lines
            .map((l) => l.lot_id)
            .filter((v): v is string => Boolean(v));
          if (linkedLotIds.length > 0) {
            const found = await tx
              .select({ id: stockLots.id })
              .from(stockLots)
              .where(
                and(
                  eq(stockLots.projectId, projCtx.project.id),
                  inArray(stockLots.id, linkedLotIds),
                ),
              );
            if (found.length !== new Set(linkedLotIds).size) {
              throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'یکی از لات‌های انتخابی یافت نشد.');
            }
          }

          const customPrefix = input.is_hand_carry ? `HC-${projCtx.project.code}` : undefined;
          const anNo =
            input.an_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'arrival',
              customPrefix,
            ));
          const now = new Date();
          const anId = uuidv7();

          const [header] = await tx
            .insert(arrivalNotices)
            .values({
              id: anId,
              projectId: projCtx.project.id,
              anNo,
              anNoNorm: normalizeCode(anNo),
              arrivalDate: input.arrival_date,
              sourceType: input.source_type,
              inTransitRecordId: input.in_transit_record_id ?? null,
              guardPreEntryId: input.guard_pre_entry_id ?? null,
              isHandCarry: input.is_hand_carry,
              supplierName: input.supplier_name ?? null,
              releaseNo: input.release_no ?? null,
              packingListNo: input.packing_list_no ?? null,
              waybillNo: input.waybill_no ?? null,
              vehiclePlate: input.vehicle_plate ?? null,
              driverName: input.driver_name ?? null,
              carrierName: input.carrier_name ?? null,
              unitCode: input.unit_code ?? null,
              unloadingPlace: input.unloading_place ?? null,
              packageCount: input.package_count ?? null,
              packagingType: input.packaging_type ?? null,
              grossWeightKg: input.gross_weight_kg ?? null,
              netWeightKg: input.net_weight_kg ?? null,
              scaleWeightKg: input.scale_weight_kg ?? null,
              lengthMm: input.length_mm ?? null,
              widthMm: input.width_mm ?? null,
              heightMm: input.height_mm ?? null,
              status: 'draft',
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          const insertedLines = await tx
            .insert(arrivalNoticeLines)
            .values(
              input.lines.map((line, idx) => ({
                id: uuidv7(),
                projectId: projCtx.project.id,
                arrivalNoticeId: anId,
                lineNo: idx + 1,
                lotId: line.lot_id ?? null,
                packageNo: line.package_no ?? null,
                itemNo: line.item_no ?? null,
                tagKks: line.tag_kks ?? null,
                materialCode: line.material_code ?? null,
                descriptionEn: line.description_en,
                descriptionFa: line.description_fa ?? null,
                technicalInfo: line.technical_info ?? null,
                uom: line.uom,
                qtyPackingList: line.qty_packing_list ?? line.qty_arrived,
                qtyArrived: line.qty_arrived,
                grossWeightKg: line.gross_weight_kg ?? null,
                netWeightKg: line.net_weight_kg ?? null,
                unitCode: line.unit_code ?? input.unit_code ?? null,
                systemName: line.system_name ?? null,
                subsystemName: line.subsystem_name ?? null,
                locationCode: line.location_code ?? null,
                storageClass: line.storage_class ?? null,
                isSparePart: line.is_spare_part,
                remarks: line.remarks ?? null,
                createdAt: now,
              })),
            )
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'arrival',
            entityId: anId,
            action: 'arrival_created',
            afterJson: {
              an_no: anNo,
              source_type: input.source_type,
              line_count: insertedLines.length,
            },
          });

          return { ...header, lines: insertedLines };
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/arrivals/:id/post',
    { preHandler: guards.requireProjectAccess({ permission: 'document.post' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam(
          (request.params as { id?: string }).id,
          reply,
          'شناسه صورتجلسه ورود',
        );
        if (!id) return;

        const result = await db.orm.transaction(async (tx) => {
          const [an] = await tx
            .select()
            .from(arrivalNotices)
            .where(and(eq(arrivalNotices.id, id), eq(arrivalNotices.projectId, projCtx.project.id)))
            .limit(1);
          if (!an) {
            throw new OpsDomainError(404, 'NOT_FOUND', 'صورتجلسه ورود یافت نشد.');
          }
          if (an.status === 'posted') {
            const existingLines = await tx
              .select()
              .from(arrivalNoticeLines)
              .where(eq(arrivalNoticeLines.arrivalNoticeId, id))
              .orderBy(asc(arrivalNoticeLines.lineNo));
            return {
              idempotent: true,
              arrival: an,
              lines: existingLines,
              stock_moves_created: 0,
            };
          }
          if (an.status === 'cancelled') {
            throw new OpsDomainError(
              409,
              'DOCUMENT_CANCELLED',
              'صورتجلسه ورود لغوشده قابل ثبت نهایی نیست.',
            );
          }

          const lines = await tx
            .select()
            .from(arrivalNoticeLines)
            .where(eq(arrivalNoticeLines.arrivalNoticeId, id))
            .orderBy(asc(arrivalNoticeLines.lineNo));
          if (lines.length === 0) {
            throw new OpsDomainError(
              409,
              'EMPTY_DOCUMENT',
              'صورتجلسه ورود بدون ردیف کالا قابل ثبت در دفترکل نیست.',
            );
          }

          const now = new Date();
          const proposedMoves: ProposedStockMove[] = [];
          const updatedLines: Array<typeof arrivalNoticeLines.$inferSelect> = [];

          for (const line of lines) {
            let lotId = line.lotId;
            if (!lotId) {
              lotId = uuidv7();
              await tx.insert(stockLots).values({
                id: lotId,
                projectId: projCtx.project.id,
                unitCode: line.unitCode ?? an.unitCode ?? null,
                systemName: line.systemName ?? null,
                subsystemName: line.subsystemName ?? null,
                locationCode: line.locationCode ?? null,
                storageClass: line.storageClass ?? null,
                supplierName: an.supplierName ?? null,
                releaseNo: an.releaseNo ?? null,
                arrivalNoticeId: an.id,
                arrivalNoticeNo: an.anNo,
                arrivalDate: an.arrivalDate,
                packingListNo: an.packingListNo ?? null,
                packingListNoNorm: an.packingListNo ? normalizeCode(an.packingListNo) : null,
                packageNo: line.packageNo ?? null,
                packageNoNorm: line.packageNo ? normalizeCode(line.packageNo) : null,
                itemNo: line.itemNo ?? null,
                itemNoNorm: line.itemNo ? normalizeCode(line.itemNo) : null,
                tagKks: line.tagKks ?? null,
                tagKksNorm: line.tagKks ? normalizeCode(line.tagKks) : null,
                materialCode: line.materialCode ?? null,
                descriptionEn: line.descriptionEn,
                descriptionFa: line.descriptionFa ?? null,
                technicalInfo: line.technicalInfo ?? null,
                uom: line.uom,
                qtyPackingList: line.qtyPackingList ?? line.qtyArrived,
                qtyReceived: line.qtyArrived,
                netWeightKg: line.netWeightKg ?? null,
                grossWeightKg: line.grossWeightKg ?? null,
                isSparePart: line.isSparePart,
                opiStatus: 'OPEN',
                qcStatus: 'ok',
                hasDiscrepancy: false,
                legacyRowHash: `live-an:${an.id}:${line.id}`,
                customFields: {},
                createdBy: auth.user.id,
                createdAt: now,
                updatedAt: now,
              });

              const [linked] = await tx
                .update(arrivalNoticeLines)
                .set({ lotId })
                .where(eq(arrivalNoticeLines.id, line.id))
                .returning();
              updatedLines.push(linked ?? { ...line, lotId });
            } else {
              updatedLines.push(line);
            }

            proposedMoves.push({
              lotId,
              moveType: 'arrival_in',
              ownerBucket: 'org',
              qualityBucket: 'unopened',
              qtyDelta: line.qtyArrived,
              refDocType: 'arrival',
              refDocNo: an.anNo,
              refDocId: an.id,
              refLineId: line.id,
              partyName: an.supplierName,
              locationCode: line.locationCode,
              note: line.remarks ?? an.remarks,
            });
          }

          const createdMoves = await appendValidatedMoves(tx as unknown as OrmLike, {
            projectId: projCtx.project.id,
            actorUserId: auth.user.id,
            moves: proposedMoves,
          });

          if (an.inTransitRecordId) {
            await tx
              .update(inTransitRecords)
              .set({ status: 'ARRIVED', updatedAt: now })
              .where(
                and(
                  eq(inTransitRecords.id, an.inTransitRecordId),
                  eq(inTransitRecords.projectId, projCtx.project.id),
                ),
              );
          }

          const [postedAn] = await tx
            .update(arrivalNotices)
            .set({
              status: 'posted',
              postedAt: now,
              postedBy: auth.user.id,
              updatedAt: now,
            })
            .where(eq(arrivalNotices.id, an.id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'arrival',
            entityId: an.id,
            action: 'arrival_posted',
            afterJson: {
              an_no: an.anNo,
              lots_count: updatedLines.length,
              moves_count: createdMoves.length,
            },
          });

          return {
            idempotent: false,
            arrival: postedAn,
            lines: updatedLines,
            stock_moves_created: createdMoves.length,
          };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/arrivals/:id/reverse',
    { preHandler: guards.requireProjectAccess({ permission: 'document.reverse' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam(
          (request.params as { id?: string }).id,
          reply,
          'شناسه صورتجلسه ورود',
        );
        if (!id) return;
        const body = OpsReverseInputSchema.safeParse(request.body ?? {});
        const reason = body.success ? body.data.reason : undefined;

        const result = await db.orm.transaction(async (tx) => {
          const [an] = await tx
            .select()
            .from(arrivalNotices)
            .where(and(eq(arrivalNotices.id, id), eq(arrivalNotices.projectId, projCtx.project.id)))
            .limit(1);
          if (!an) throw new OpsDomainError(404, 'NOT_FOUND', 'صورتجلسه ورود یافت نشد.');
          if (an.status === 'cancelled') {
            return { idempotent: true, arrival: an, reversals_created: 0 };
          }

          let revCount = 0;
          if (an.status === 'posted') {
            const rev = await reverseDocumentMoves(tx as unknown as OrmLike, {
              projectId: projCtx.project.id,
              actorUserId: auth.user.id,
              refDocType: 'arrival',
              refDocId: an.id,
              refDocNo: an.anNo,
              reason,
            });
            revCount = rev.reversalMoves.length;
          }

          const now = new Date();
          const [updated] = await tx
            .update(arrivalNotices)
            .set({
              status: 'cancelled',
              reversedAt: now,
              reversedBy: auth.user.id,
              reversalReason: reason ?? null,
              updatedAt: now,
            })
            .where(eq(arrivalNotices.id, an.id))
            .returning();

          return { idempotent: false, arrival: updated, reversals_created: revCount };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 4. OPI Inspection (supports org OR pre-OPI contractor source + auto GCV)
  // ==========================================================================

  app.get(
    '/api/v1/ops/opi',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const items = await db.orm
          .select()
          .from(opiRecords)
          .where(eq(opiRecords.projectId, projCtx.project.id))
          .orderBy(desc(opiRecords.createdAt));
        return reply.send({ items });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.get(
    '/api/v1/ops/opi/:id',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه OPI');
        if (!id) return;
        const [header] = await db.orm
          .select()
          .from(opiRecords)
          .where(and(eq(opiRecords.id, id), eq(opiRecords.projectId, projCtx.project.id)))
          .limit(1);
        if (!header) return sendApiError(reply, 404, 'NOT_FOUND', 'صورتجلسه OPI یافت نشد.');
        const lines = await db.orm
          .select()
          .from(opiLines)
          .where(eq(opiLines.opiRecordId, id))
          .orderBy(asc(opiLines.lineNo));
        return reply.send({ ...header, lines });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/opi',
    { preHandler: guards.requireProjectAccess({ permission: 'document.draft' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const parsed = CreateOpiInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات صورتجلسه OPI معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const created = await db.orm.transaction(async (tx) => {
          const lotIds = Array.from(new Set(input.lines.map((l) => l.lot_id)));
          const foundLots = await tx
            .select({ id: stockLots.id })
            .from(stockLots)
            .where(and(eq(stockLots.projectId, projCtx.project.id), inArray(stockLots.id, lotIds)));
          if (foundLots.length !== lotIds.length) {
            throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'یکی از لات‌های OPI یافت نشد.');
          }

          const opiNo =
            input.opi_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'opi',
            ));
          const now = new Date();
          const opiId = uuidv7();
          const hasDiscrepancy = input.lines.some(
            (l) => l.has_discrepancy || compareDec(l.qty_quarantine, 0) > 0,
          );

          const [header] = await tx
            .insert(opiRecords)
            .values({
              id: opiId,
              projectId: projCtx.project.id,
              opiNo,
              opiNoNorm: normalizeCode(opiNo),
              opiDate: input.opi_date,
              arrivalNoticeId: input.arrival_notice_id ?? null,
              inspectorName: input.inspector_name ?? null,
              hasDiscrepancy,
              autoIssueGcv: input.auto_issue_gcv,
              gcvNoRequested: input.gcv_no ?? null,
              gcvContractorName: input.gcv_contractor_name ?? null,
              status: 'draft',
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          const insertedLines = await tx
            .insert(opiLines)
            .values(
              input.lines.map((line, idx) => ({
                id: uuidv7(),
                projectId: projCtx.project.id,
                opiRecordId: opiId,
                lineNo: idx + 1,
                lotId: line.lot_id,
                arrivalNoticeLineId: line.arrival_notice_line_id ?? null,
                sourceOwnerBucket: line.source_owner_bucket,
                qtyGood: line.qty_good,
                qtyQuarantine: line.qty_quarantine,
                gcvQty: line.gcv_qty ?? null,
                heatBatchNo: line.heat_batch_no ?? null,
                expiryDate: line.expiry_date ?? null,
                drumNo: line.drum_no ?? null,
                cableStartM: line.cable_start_m ?? null,
                cableEndM: line.cable_end_m ?? null,
                bareCopperWeightKg: line.bare_copper_weight_kg ?? null,
                storageClass: line.storage_class ?? null,
                locationCode: line.location_code ?? null,
                isSparePart: line.is_spare_part ?? null,
                hasDiscrepancy: line.has_discrepancy || compareDec(line.qty_quarantine, 0) > 0,
                discrepancyNotes: line.discrepancy_notes ?? null,
                remarks: line.remarks ?? null,
                createdAt: now,
              })),
            )
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'opi',
            entityId: opiId,
            action: 'opi_created',
            afterJson: {
              opi_no: opiNo,
              has_discrepancy: hasDiscrepancy,
              line_count: insertedLines.length,
            },
          });

          return { ...header, lines: insertedLines };
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/opi/:id/post',
    { preHandler: guards.requireProjectAccess({ permission: 'document.post' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه OPI');
        if (!id) return;

        const result = await db.orm.transaction(async (tx) => {
          const [opi] = await tx
            .select()
            .from(opiRecords)
            .where(and(eq(opiRecords.id, id), eq(opiRecords.projectId, projCtx.project.id)))
            .limit(1);
          if (!opi) throw new OpsDomainError(404, 'NOT_FOUND', 'صورتجلسه OPI یافت نشد.');
          if (opi.status === 'posted') {
            return { idempotent: true, opi, linked_gcv: null, stock_moves_created: 0 };
          }
          if (opi.status === 'cancelled') {
            throw new OpsDomainError(409, 'DOCUMENT_CANCELLED', 'صورتجلسه OPI لغو شده است.');
          }

          const lines = await tx
            .select()
            .from(opiLines)
            .where(eq(opiLines.opiRecordId, id))
            .orderBy(asc(opiLines.lineNo));
          if (lines.length === 0) {
            throw new OpsDomainError(409, 'EMPTY_DOCUMENT', 'صورتجلسه OPI بدون ردیف است.');
          }

          const now = new Date();
          const opiMoves: ProposedStockMove[] = [];
          const autoGcvLines: Array<{
            lotId: string;
            qty: string;
            remarks: string | null;
          }> = [];

          for (const line of lines) {
            const owner = line.sourceOwnerBucket as 'org' | 'contractor';
            if (compareDec(line.qtyGood, 0) > 0) {
              opiMoves.push(
                {
                  lotId: line.lotId,
                  moveType: 'opi_pass',
                  ownerBucket: owner,
                  qualityBucket: 'unopened',
                  qtyDelta: roundTo(dec(line.qtyGood).negated(), QTY_SCALE),
                  refDocType: 'opi',
                  refDocNo: opi.opiNo,
                  refDocId: opi.id,
                  refLineId: line.id,
                  locationCode: line.locationCode,
                  note: line.remarks,
                },
                {
                  lotId: line.lotId,
                  moveType: 'opi_pass',
                  ownerBucket: owner,
                  qualityBucket: 'good',
                  qtyDelta: line.qtyGood,
                  refDocType: 'opi',
                  refDocNo: opi.opiNo,
                  refDocId: opi.id,
                  refLineId: line.id,
                  locationCode: line.locationCode,
                  note: line.remarks,
                },
              );
            }
            if (compareDec(line.qtyQuarantine, 0) > 0) {
              opiMoves.push(
                {
                  lotId: line.lotId,
                  moveType: 'opi_quarantine',
                  ownerBucket: owner,
                  qualityBucket: 'unopened',
                  qtyDelta: roundTo(dec(line.qtyQuarantine).negated(), QTY_SCALE),
                  refDocType: 'opi',
                  refDocNo: opi.opiNo,
                  refDocId: opi.id,
                  refLineId: line.id,
                  locationCode: line.locationCode,
                  note: line.discrepancyNotes ?? line.remarks,
                },
                {
                  lotId: line.lotId,
                  moveType: 'opi_quarantine',
                  ownerBucket: owner,
                  qualityBucket: 'quarantine',
                  qtyDelta: line.qtyQuarantine,
                  refDocType: 'opi',
                  refDocNo: opi.opiNo,
                  refDocId: opi.id,
                  refLineId: line.id,
                  locationCode: line.locationCode,
                  note: line.discrepancyNotes ?? line.remarks,
                },
              );
            }

            if (opi.autoIssueGcv && owner === 'org') {
              const targetGcvQty = line.gcvQty ?? line.qtyGood;
              if (compareDec(targetGcvQty, 0) > 0) {
                autoGcvLines.push({
                  lotId: line.lotId,
                  qty: targetGcvQty,
                  remarks: line.remarks,
                });
              }
            }
          }

          const opiCreatedMoves = await appendValidatedMoves(tx as unknown as OrmLike, {
            projectId: projCtx.project.id,
            actorUserId: auth.user.id,
            moves: opiMoves,
          });

          // Update lot-level inspection attributes (NEVER mutating stock balance columns directly)
          for (const line of lines) {
            const hasDisc = line.hasDiscrepancy || compareDec(line.qtyQuarantine, 0) > 0;
            await tx
              .update(stockLots)
              .set({
                ...(line.heatBatchNo !== null ? { heatBatchNo: line.heatBatchNo } : {}),
                ...(line.expiryDate !== null ? { expiryDate: line.expiryDate } : {}),
                ...(line.drumNo !== null ? { drumNo: line.drumNo } : {}),
                ...(line.cableStartM !== null ? { cableStartM: line.cableStartM } : {}),
                ...(line.cableEndM !== null ? { cableEndM: line.cableEndM } : {}),
                ...(line.bareCopperWeightKg !== null
                  ? { bareCopperWeightKg: line.bareCopperWeightKg }
                  : {}),
                ...(line.storageClass !== null ? { storageClass: line.storageClass } : {}),
                ...(line.locationCode !== null ? { locationCode: line.locationCode } : {}),
                ...(line.isSparePart !== null ? { isSparePart: line.isSparePart } : {}),
                opiStatus: 'CLOSED',
                opiNo: opi.opiNo,
                opiDate: opi.opiDate,
                hasDiscrepancy: hasDisc,
                qcStatus: compareDec(line.qtyQuarantine, 0) > 0 ? 'quarantine' : 'ok',
                updatedAt: now,
              })
              .where(
                and(eq(stockLots.id, line.lotId), eq(stockLots.projectId, projCtx.project.id)),
              );
          }

          let linkedGcv: typeof gcvVouchers.$inferSelect | null = null;
          let gcvMovesCount = 0;

          if (opi.autoIssueGcv && opi.gcvContractorName && autoGcvLines.length > 0) {
            const gcvNo =
              opi.gcvNoRequested?.trim() ||
              (await allocateDocumentNumber(
                tx as unknown as OrmLike,
                projCtx.project.id,
                projCtx.project.code,
                'gcv',
              ));
            const gcvId = uuidv7();
            const [createdGcv] = await tx
              .insert(gcvVouchers)
              .values({
                id: gcvId,
                projectId: projCtx.project.id,
                gcvNo,
                gcvNoNorm: normalizeCode(gcvNo),
                gcvDate: opi.opiDate,
                contractorName: opi.gcvContractorName,
                opiRecordId: opi.id,
                status: 'posted',
                postedAt: now,
                postedBy: auth.user.id,
                remarks: `Auto-issued during OPI ${opi.opiNo}`,
                createdBy: auth.user.id,
                createdAt: now,
                updatedAt: now,
              })
              .returning();

            const gcvMoves: ProposedStockMove[] = [];
            const gcvLineRows = autoGcvLines.map((gl, idx) => {
              const gLineId = uuidv7();
              gcvMoves.push(
                {
                  lotId: gl.lotId,
                  moveType: 'gcv_to_contractor',
                  ownerBucket: 'org',
                  qualityBucket: 'good',
                  qtyDelta: roundTo(dec(gl.qty).negated(), QTY_SCALE),
                  refDocType: 'gcv',
                  refDocNo: gcvNo,
                  refDocId: gcvId,
                  refLineId: gLineId,
                  partyName: opi.gcvContractorName,
                  note: gl.remarks,
                },
                {
                  lotId: gl.lotId,
                  moveType: 'gcv_to_contractor',
                  ownerBucket: 'contractor',
                  qualityBucket: 'good',
                  qtyDelta: gl.qty,
                  refDocType: 'gcv',
                  refDocNo: gcvNo,
                  refDocId: gcvId,
                  refLineId: gLineId,
                  partyName: opi.gcvContractorName,
                  note: gl.remarks,
                },
              );
              return {
                id: gLineId,
                projectId: projCtx.project.id,
                gcvVoucherId: gcvId,
                lineNo: idx + 1,
                lotId: gl.lotId,
                qty: gl.qty,
                qualityBucket: 'good',
                remarks: gl.remarks,
                createdAt: now,
              };
            });

            await tx.insert(gcvLines).values(gcvLineRows);
            const postedGcvMoves = await appendValidatedMoves(tx as unknown as OrmLike, {
              projectId: projCtx.project.id,
              actorUserId: auth.user.id,
              moves: gcvMoves,
            });
            gcvMovesCount = postedGcvMoves.length;
            linkedGcv = createdGcv ?? null;
          }

          const [postedOpi] = await tx
            .update(opiRecords)
            .set({
              status: 'posted',
              linkedGcvId: linkedGcv?.id ?? null,
              postedAt: now,
              postedBy: auth.user.id,
              updatedAt: now,
            })
            .where(eq(opiRecords.id, opi.id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'opi',
            entityId: opi.id,
            action: 'opi_posted',
            afterJson: {
              opi_no: opi.opiNo,
              moves_count: opiCreatedMoves.length,
              linked_gcv_no: linkedGcv?.gcvNo ?? null,
            },
          });

          return {
            idempotent: false,
            opi: postedOpi,
            linked_gcv: linkedGcv,
            stock_moves_created: opiCreatedMoves.length + gcvMovesCount,
          };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/opi/:id/reverse',
    { preHandler: guards.requireProjectAccess({ permission: 'document.reverse' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه OPI');
        if (!id) return;
        const body = OpsReverseInputSchema.safeParse(request.body ?? {});
        const reason = body.success ? body.data.reason : undefined;

        const result = await db.orm.transaction(async (tx) => {
          const [opi] = await tx
            .select()
            .from(opiRecords)
            .where(and(eq(opiRecords.id, id), eq(opiRecords.projectId, projCtx.project.id)))
            .limit(1);
          if (!opi) throw new OpsDomainError(404, 'NOT_FOUND', 'صورتجلسه OPI یافت نشد.');
          if (opi.status === 'cancelled') {
            return { idempotent: true, opi, reversals_created: 0 };
          }

          let revCount = 0;
          const now = new Date();
          if (opi.status === 'posted') {
            if (opi.linkedGcvId) {
              const [gcv] = await tx
                .select()
                .from(gcvVouchers)
                .where(eq(gcvVouchers.id, opi.linkedGcvId))
                .limit(1);
              if (gcv && gcv.status === 'posted') {
                const gRev = await reverseDocumentMoves(tx as unknown as OrmLike, {
                  projectId: projCtx.project.id,
                  actorUserId: auth.user.id,
                  refDocType: 'gcv',
                  refDocId: gcv.id,
                  refDocNo: gcv.gcvNo,
                  reason,
                });
                revCount += gRev.reversalMoves.length;
                await tx
                  .update(gcvVouchers)
                  .set({
                    status: 'cancelled',
                    reversedAt: now,
                    reversedBy: auth.user.id,
                    reversalReason: reason ?? null,
                    updatedAt: now,
                  })
                  .where(eq(gcvVouchers.id, gcv.id));
              }
            }
            const oRev = await reverseDocumentMoves(tx as unknown as OrmLike, {
              projectId: projCtx.project.id,
              actorUserId: auth.user.id,
              refDocType: 'opi',
              refDocId: opi.id,
              refDocNo: opi.opiNo,
              reason,
            });
            revCount += oRev.reversalMoves.length;
          }

          const [updated] = await tx
            .update(opiRecords)
            .set({
              status: 'cancelled',
              reversedAt: now,
              reversedBy: auth.user.id,
              reversalReason: reason ?? null,
              updatedAt: now,
            })
            .where(eq(opiRecords.id, opi.id))
            .returning();

          return { idempotent: false, opi: updated, reversals_created: revCount };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 5. Goods Custody Voucher (GCV — post-OPI OR pre-OPI unopened transfer)
  // ==========================================================================

  app.get(
    '/api/v1/ops/gcv',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const items = await db.orm
          .select()
          .from(gcvVouchers)
          .where(eq(gcvVouchers.projectId, projCtx.project.id))
          .orderBy(desc(gcvVouchers.createdAt));
        return reply.send({ items });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.get(
    '/api/v1/ops/gcv/:id',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه GCV');
        if (!id) return;
        const [header] = await db.orm
          .select()
          .from(gcvVouchers)
          .where(and(eq(gcvVouchers.id, id), eq(gcvVouchers.projectId, projCtx.project.id)))
          .limit(1);
        if (!header) return sendApiError(reply, 404, 'NOT_FOUND', 'حواله تحویل GCV یافت نشد.');
        const lines = await db.orm
          .select()
          .from(gcvLines)
          .where(eq(gcvLines.gcvVoucherId, id))
          .orderBy(asc(gcvLines.lineNo));
        return reply.send({ ...header, lines });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/gcv',
    { preHandler: guards.requireProjectAccess({ permission: 'document.draft' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const parsed = CreateGcvInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات حواله تحویل GCV معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const created = await db.orm.transaction(async (tx) => {
          const lotIds = Array.from(new Set(input.lines.map((l) => l.lot_id)));
          const foundLots = await tx
            .select({ id: stockLots.id })
            .from(stockLots)
            .where(and(eq(stockLots.projectId, projCtx.project.id), inArray(stockLots.id, lotIds)));
          if (foundLots.length !== lotIds.length) {
            throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'یکی از لات‌های GCV یافت نشد.');
          }

          const gcvNo =
            input.gcv_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'gcv',
            ));
          const now = new Date();
          const gcvId = uuidv7();

          const [header] = await tx
            .insert(gcvVouchers)
            .values({
              id: gcvId,
              projectId: projCtx.project.id,
              gcvNo,
              gcvNoNorm: normalizeCode(gcvNo),
              gcvDate: input.gcv_date,
              contractorId: input.contractor_id ?? null,
              contractorName: input.contractor_name,
              opiRecordId: input.opi_record_id ?? null,
              receiverName: input.receiver_name ?? null,
              status: 'draft',
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          const insertedLines = await tx
            .insert(gcvLines)
            .values(
              input.lines.map((line, idx) => ({
                id: uuidv7(),
                projectId: projCtx.project.id,
                gcvVoucherId: gcvId,
                lineNo: idx + 1,
                lotId: line.lot_id,
                qty: line.qty,
                qualityBucket: line.quality_bucket,
                remarks: line.remarks ?? null,
                createdAt: now,
              })),
            )
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'gcv',
            entityId: gcvId,
            action: 'gcv_created',
            afterJson: { gcv_no: gcvNo, contractor_name: input.contractor_name },
          });

          return { ...header, lines: insertedLines };
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/gcv/:id/post',
    { preHandler: guards.requireProjectAccess({ permission: 'document.post' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه GCV');
        if (!id) return;

        const result = await db.orm.transaction(async (tx) => {
          const [gcv] = await tx
            .select()
            .from(gcvVouchers)
            .where(and(eq(gcvVouchers.id, id), eq(gcvVouchers.projectId, projCtx.project.id)))
            .limit(1);
          if (!gcv) throw new OpsDomainError(404, 'NOT_FOUND', 'حواله تحویل GCV یافت نشد.');
          if (gcv.status === 'posted') {
            return { idempotent: true, gcv, stock_moves_created: 0 };
          }
          if (gcv.status === 'cancelled') {
            throw new OpsDomainError(409, 'DOCUMENT_CANCELLED', 'حواله تحویل GCV لغو شده است.');
          }

          const lines = await tx
            .select()
            .from(gcvLines)
            .where(eq(gcvLines.gcvVoucherId, id))
            .orderBy(asc(gcvLines.lineNo));
          if (lines.length === 0) {
            throw new OpsDomainError(409, 'EMPTY_DOCUMENT', 'حواله GCV بدون ردیف است.');
          }

          const proposedMoves: ProposedStockMove[] = [];
          for (const line of lines) {
            const qBucket = line.qualityBucket as 'good' | 'unopened';
            proposedMoves.push(
              {
                lotId: line.lotId,
                moveType: 'gcv_to_contractor',
                ownerBucket: 'org',
                qualityBucket: qBucket,
                qtyDelta: roundTo(dec(line.qty).negated(), QTY_SCALE),
                refDocType: 'gcv',
                refDocNo: gcv.gcvNo,
                refDocId: gcv.id,
                refLineId: line.id,
                partyName: gcv.contractorName,
                note: line.remarks ?? gcv.remarks,
              },
              {
                lotId: line.lotId,
                moveType: 'gcv_to_contractor',
                ownerBucket: 'contractor',
                qualityBucket: qBucket,
                qtyDelta: line.qty,
                refDocType: 'gcv',
                refDocNo: gcv.gcvNo,
                refDocId: gcv.id,
                refLineId: line.id,
                partyName: gcv.contractorName,
                note: line.remarks ?? gcv.remarks,
              },
            );
          }

          const createdMoves = await appendValidatedMoves(tx as unknown as OrmLike, {
            projectId: projCtx.project.id,
            actorUserId: auth.user.id,
            moves: proposedMoves,
          });

          const now = new Date();
          for (const line of lines) {
            await tx
              .update(stockLots)
              .set({
                gcvNo: gcv.gcvNo,
                gcvDate: gcv.gcvDate,
                contractorName: gcv.contractorName,
                updatedAt: now,
              })
              .where(
                and(eq(stockLots.id, line.lotId), eq(stockLots.projectId, projCtx.project.id)),
              );
          }

          const [postedGcv] = await tx
            .update(gcvVouchers)
            .set({
              status: 'posted',
              postedAt: now,
              postedBy: auth.user.id,
              updatedAt: now,
            })
            .where(eq(gcvVouchers.id, gcv.id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'gcv',
            entityId: gcv.id,
            action: 'gcv_posted',
            afterJson: { gcv_no: gcv.gcvNo, moves_count: createdMoves.length },
          });

          return {
            idempotent: false,
            gcv: postedGcv,
            stock_moves_created: createdMoves.length,
          };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/gcv/:id/reverse',
    { preHandler: guards.requireProjectAccess({ permission: 'document.reverse' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه GCV');
        if (!id) return;
        const body = OpsReverseInputSchema.safeParse(request.body ?? {});
        const reason = body.success ? body.data.reason : undefined;

        const result = await db.orm.transaction(async (tx) => {
          const [gcv] = await tx
            .select()
            .from(gcvVouchers)
            .where(and(eq(gcvVouchers.id, id), eq(gcvVouchers.projectId, projCtx.project.id)))
            .limit(1);
          if (!gcv) throw new OpsDomainError(404, 'NOT_FOUND', 'حواله تحویل GCV یافت نشد.');
          if (gcv.status === 'cancelled') {
            return { idempotent: true, gcv, reversals_created: 0 };
          }

          let revCount = 0;
          if (gcv.status === 'posted') {
            const rev = await reverseDocumentMoves(tx as unknown as OrmLike, {
              projectId: projCtx.project.id,
              actorUserId: auth.user.id,
              refDocType: 'gcv',
              refDocId: gcv.id,
              refDocNo: gcv.gcvNo,
              reason,
            });
            revCount = rev.reversalMoves.length;
          }

          const now = new Date();
          const [updated] = await tx
            .update(gcvVouchers)
            .set({
              status: 'cancelled',
              reversedAt: now,
              reversedBy: auth.user.id,
              reversalReason: reason ?? null,
              updatedAt: now,
            })
            .where(eq(gcvVouchers.id, gcv.id))
            .returning();

          return { idempotent: false, gcv: updated, reversals_created: revCount };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 6. Material Issue Voucher (MIV — 1-shot & multi-stage partial issuance)
  // ==========================================================================

  app.get(
    '/api/v1/ops/miv',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const items = await db.orm
          .select()
          .from(mivRequests)
          .where(eq(mivRequests.projectId, projCtx.project.id))
          .orderBy(desc(mivRequests.createdAt));
        return reply.send({ items });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.get(
    '/api/v1/ops/miv/:id',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه MIV');
        if (!id) return;

        const [header] = await db.orm
          .select()
          .from(mivRequests)
          .where(and(eq(mivRequests.id, id), eq(mivRequests.projectId, projCtx.project.id)))
          .limit(1);
        if (!header) return sendApiError(reply, 404, 'NOT_FOUND', 'درخواست حواله MIV یافت نشد.');

        const [lines, issues] = await Promise.all([
          db.orm
            .select()
            .from(mivRequestLines)
            .where(eq(mivRequestLines.mivRequestId, id))
            .orderBy(asc(mivRequestLines.lineNo)),
          db.orm
            .select()
            .from(mivIssues)
            .where(eq(mivIssues.mivRequestId, id))
            .orderBy(asc(mivIssues.issueSeq)),
        ]);

        const issueIds = issues.map((i) => i.id);
        const issueLines =
          issueIds.length > 0
            ? await db.orm
                .select()
                .from(mivIssueLines)
                .where(inArray(mivIssueLines.mivIssueId, issueIds))
            : [];
        const issueLinesByIssue = new Map<string, typeof issueLines>();
        for (const il of issueLines) {
          const arr = issueLinesByIssue.get(il.mivIssueId) ?? [];
          arr.push(il);
          issueLinesByIssue.set(il.mivIssueId, arr);
        }

        const lotIds = lines.map((l) => l.lotId);
        const balances = await getLotsBalances(db.orm, projCtx.project.id, lotIds);

        return reply.send({
          ...header,
          lines: lines.map((l) => ({
            ...l,
            lot_balances: balances.get(l.lotId) ?? null,
          })),
          issues: issues.map((i) => ({
            ...i,
            lines: issueLinesByIssue.get(i.id) ?? [],
          })),
        });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/miv',
    { preHandler: guards.requireProjectAccess({ permission: 'document.draft' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const parsed = CreateMivRequestInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات درخواست حواله MIV معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        if (
          input.issue_immediately &&
          !hasPermission(projCtx.role, 'document.post', projCtx.permissionOverrides)
        ) {
          return sendApiError(
            reply,
            403,
            'FORBIDDEN_PERMISSION',
            'شما مجوز ثبت نهایی خروج حواله را ندارید.',
          );
        }

        const created = await db.orm.transaction(async (tx) => {
          const lotIds = Array.from(new Set(input.lines.map((l) => l.lot_id)));
          const foundLots = await tx
            .select({ id: stockLots.id })
            .from(stockLots)
            .where(and(eq(stockLots.projectId, projCtx.project.id), inArray(stockLots.id, lotIds)));
          if (foundLots.length !== lotIds.length) {
            throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'یکی از لات‌های حواله یافت نشد.');
          }

          const mivNo =
            input.miv_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'miv',
            ));
          const now = new Date();
          const mivId = uuidv7();

          const [header] = await tx
            .insert(mivRequests)
            .values({
              id: mivId,
              projectId: projCtx.project.id,
              mivNo,
              mivNoNorm: normalizeCode(mivNo),
              requestDate: input.request_date,
              contractorId: input.contractor_id ?? null,
              contractorName: input.contractor_name ?? null,
              requesterName: input.requester_name,
              unitCode: input.unit_code ?? null,
              systemName: input.system_name ?? null,
              issuanceMode: input.issuance_mode,
              status: input.status,
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          const insertedLines = await tx
            .insert(mivRequestLines)
            .values(
              input.lines.map((line, idx) => ({
                id: uuidv7(),
                projectId: projCtx.project.id,
                mivRequestId: mivId,
                lineNo: idx + 1,
                lotId: line.lot_id,
                requestedQty: line.requested_qty,
                issuedQty: '0.000',
                sourceOwnerBucket: line.source_owner_bucket,
                sourceQualityBucket: line.source_quality_bucket,
                remarks: line.remarks ?? null,
                createdAt: now,
                updatedAt: now,
              })),
            )
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'miv_request',
            entityId: mivId,
            action: 'miv_request_created',
            afterJson: {
              miv_no: mivNo,
              issuance_mode: input.issuance_mode,
              issue_immediately: input.issue_immediately,
            },
          });

          if (input.issue_immediately && header) {
            const issueRes = await postMivIssueTx({
              tx: tx as unknown as OrmLike,
              projectId: projCtx.project.id,
              actorUserId: auth.user.id,
              projCtx,
              mivRequest: header,
              issueDate: input.issue_date ?? input.request_date,
              receiverName: input.receiver_name ?? input.requester_name,
              remarks: input.remarks,
              spareOverrideReason: input.spare_override_reason,
              allowQuarantineOverride: input.allow_quarantine_override,
              quarantineOverrideReason: input.quarantine_override_reason,
              lines: insertedLines.map((rl) => ({
                miv_request_line_id: rl.id,
                issued_qty: rl.requestedQty,
              })),
            });
            return {
              ...issueRes.miv_request,
              lines: insertedLines.map((rl) => ({ ...rl, issuedQty: rl.requestedQty })),
              issues: [issueRes.issue],
              stock_moves_created: issueRes.stock_moves_created,
            };
          }

          return { ...header, lines: insertedLines, issues: [], stock_moves_created: 0 };
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/miv/:id/issues',
    { preHandler: guards.requireProjectAccess({ permission: 'document.post' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه MIV');
        if (!id) return;

        const parsed = CreateMivIssueInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات خروج حواله MIV معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const result = await db.orm.transaction(async (tx) => {
          const [mivReq] = await tx
            .select()
            .from(mivRequests)
            .where(and(eq(mivRequests.id, id), eq(mivRequests.projectId, projCtx.project.id)))
            .limit(1);
          if (!mivReq) throw new OpsDomainError(404, 'NOT_FOUND', 'درخواست حواله MIV یافت نشد.');

          return postMivIssueTx({
            tx: tx as unknown as OrmLike,
            projectId: projCtx.project.id,
            actorUserId: auth.user.id,
            projCtx,
            mivRequest: mivReq,
            issueDate: input.issue_date,
            receiverName: input.receiver_name,
            remarks: input.remarks,
            spareOverrideReason: input.spare_override_reason,
            allowQuarantineOverride: input.allow_quarantine_override,
            quarantineOverrideReason: input.quarantine_override_reason,
            overRequestOverrideReason: input.over_request_override_reason,
            lines: input.lines,
          });
        });

        return reply.status(201).send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/miv/:id/cancel',
    { preHandler: guards.requireProjectAccess({ permission: 'document.draft' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه MIV');
        if (!id) return;

        const parsed = CancelMivInputSchema.safeParse(request.body ?? {});
        const reason = parsed.success ? (parsed.data.reason ?? null) : null;

        const result = await db.orm.transaction(async (tx) => {
          const [mivReq] = await tx
            .select()
            .from(mivRequests)
            .where(and(eq(mivRequests.id, id), eq(mivRequests.projectId, projCtx.project.id)))
            .limit(1);
          if (!mivReq) throw new OpsDomainError(404, 'NOT_FOUND', 'درخواست حواله MIV یافت نشد.');
          if (mivReq.status === 'cancelled') {
            return { idempotent: true, miv_request: mivReq, reversals_created: 0 };
          }

          const postedIssues = await tx
            .select()
            .from(mivIssues)
            .where(and(eq(mivIssues.mivRequestId, id), eq(mivIssues.status, 'posted')))
            .orderBy(desc(mivIssues.issueSeq));

          let revCount = 0;
          const now = new Date();
          if (postedIssues.length > 0) {
            if (!canReverseDocument(projCtx.role, projCtx.permissionOverrides)) {
              throw new OpsDomainError(
                403,
                'FORBIDDEN_PERMISSION',
                'لغو حواله دارای خروج ثبت‌شده نیاز به مجوز ابطال سند (document.reverse) دارد.',
              );
            }
            for (const iss of postedIssues) {
              const rev = await reverseDocumentMoves(tx as unknown as OrmLike, {
                projectId: projCtx.project.id,
                actorUserId: auth.user.id,
                refDocType: 'miv_issue',
                refDocId: iss.id,
                refDocNo: iss.issueNo,
                reason,
              });
              revCount += rev.reversalMoves.length;
              await tx
                .update(mivIssues)
                .set({ status: 'reversed', reversedAt: now, reversedBy: auth.user.id })
                .where(eq(mivIssues.id, iss.id));
            }

            await tx
              .update(mivRequestLines)
              .set({ issuedQty: '0.000', updatedAt: now })
              .where(eq(mivRequestLines.mivRequestId, id));
          }

          const [updated] = await tx
            .update(mivRequests)
            .set({
              status: 'cancelled',
              cancelledAt: now,
              cancelledBy: auth.user.id,
              cancelReason: reason,
              updatedAt: now,
            })
            .where(eq(mivRequests.id, id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'miv_request',
            entityId: id,
            action: 'miv_request_cancelled',
            afterJson: { miv_no: mivReq.mivNo, reversals_created: revCount, reason },
          });

          return { idempotent: false, miv_request: updated, reversals_created: revCount };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 7. Surplus Material Return (SMR)
  // ==========================================================================

  app.get(
    '/api/v1/ops/smr',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const items = await db.orm
          .select()
          .from(smrReturns)
          .where(eq(smrReturns.projectId, projCtx.project.id))
          .orderBy(desc(smrReturns.createdAt));
        return reply.send({ items });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.get(
    '/api/v1/ops/smr/:id',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه SMR');
        if (!id) return;
        const [header] = await db.orm
          .select()
          .from(smrReturns)
          .where(and(eq(smrReturns.id, id), eq(smrReturns.projectId, projCtx.project.id)))
          .limit(1);
        if (!header) return sendApiError(reply, 404, 'NOT_FOUND', 'سند برگشتی SMR یافت نشد.');
        const lines = await db.orm
          .select()
          .from(smrReturnLines)
          .where(eq(smrReturnLines.smrReturnId, id))
          .orderBy(asc(smrReturnLines.lineNo));
        return reply.send({ ...header, lines });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/smr',
    { preHandler: guards.requireProjectAccess({ permission: 'document.draft' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const parsed = CreateSmrInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات برگشتی SMR معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        const created = await db.orm.transaction(async (tx) => {
          const lotIds = Array.from(new Set(input.lines.map((l) => l.lot_id)));
          const foundLots = await tx
            .select({ id: stockLots.id })
            .from(stockLots)
            .where(and(eq(stockLots.projectId, projCtx.project.id), inArray(stockLots.id, lotIds)));
          if (foundLots.length !== lotIds.length) {
            throw new OpsDomainError(404, 'LOT_NOT_FOUND', 'یکی از لات‌های SMR یافت نشد.');
          }

          const smrNo =
            input.smr_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'smr',
            ));
          const now = new Date();
          const smrId = uuidv7();

          const [header] = await tx
            .insert(smrReturns)
            .values({
              id: smrId,
              projectId: projCtx.project.id,
              smrNo,
              smrNoNorm: normalizeCode(smrNo),
              returnDate: input.return_date,
              contractorId: input.contractor_id ?? null,
              contractorName: input.contractor_name ?? null,
              targetOwnerBucket: input.target_owner_bucket,
              releaseNoteNo: input.release_note_no ?? null,
              status: 'draft',
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          const insertedLines = await tx
            .insert(smrReturnLines)
            .values(
              input.lines.map((line, idx) => ({
                id: uuidv7(),
                projectId: projCtx.project.id,
                smrReturnId: smrId,
                lineNo: idx + 1,
                lotId: line.lot_id,
                qtyReturned: line.qty_returned,
                conditionGrade: line.condition_grade,
                returnReason: line.return_reason ?? null,
                remarks: line.remarks ?? null,
                createdAt: now,
              })),
            )
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'smr',
            entityId: smrId,
            action: 'smr_created',
            afterJson: { smr_no: smrNo, target_owner_bucket: input.target_owner_bucket },
          });

          return { ...header, lines: insertedLines };
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/smr/:id/post',
    { preHandler: guards.requireProjectAccess({ permission: 'document.post' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه SMR');
        if (!id) return;

        const result = await db.orm.transaction(async (tx) => {
          const [smr] = await tx
            .select()
            .from(smrReturns)
            .where(and(eq(smrReturns.id, id), eq(smrReturns.projectId, projCtx.project.id)))
            .limit(1);
          if (!smr) throw new OpsDomainError(404, 'NOT_FOUND', 'سند برگشتی SMR یافت نشد.');
          if (smr.status === 'posted') {
            return { idempotent: true, smr, stock_moves_created: 0 };
          }
          if (smr.status === 'cancelled') {
            throw new OpsDomainError(409, 'DOCUMENT_CANCELLED', 'سند SMR لغو شده است.');
          }

          const lines = await tx
            .select()
            .from(smrReturnLines)
            .where(eq(smrReturnLines.smrReturnId, id))
            .orderBy(asc(smrReturnLines.lineNo));
          if (lines.length === 0) {
            throw new OpsDomainError(409, 'EMPTY_DOCUMENT', 'سند SMR بدون ردیف است.');
          }

          const targetOwner = smr.targetOwnerBucket as 'contractor' | 'org';
          const proposedMoves: ProposedStockMove[] = [];

          for (const line of lines) {
            const mapped = smrConditionToQualityBucket(
              line.conditionGrade as 'good' | 'quarantine' | 'scrap',
            );
            proposedMoves.push(
              {
                lotId: line.lotId,
                moveType: mapped.move_type,
                ownerBucket: 'site_installed',
                qualityBucket: 'good',
                qtyDelta: roundTo(dec(line.qtyReturned).negated(), QTY_SCALE),
                refDocType: 'smr',
                refDocNo: smr.smrNo,
                refDocId: smr.id,
                refLineId: line.id,
                partyName: smr.contractorName,
                note: line.returnReason ?? line.remarks,
              },
              {
                lotId: line.lotId,
                moveType: mapped.move_type,
                ownerBucket: targetOwner,
                qualityBucket: mapped.quality_bucket,
                qtyDelta: line.qtyReturned,
                refDocType: 'smr',
                refDocNo: smr.smrNo,
                refDocId: smr.id,
                refLineId: line.id,
                partyName: smr.contractorName,
                note: line.returnReason ?? line.remarks,
              },
            );
          }

          const createdMoves = await appendValidatedMoves(tx as unknown as OrmLike, {
            projectId: projCtx.project.id,
            actorUserId: auth.user.id,
            moves: proposedMoves,
          });

          const now = new Date();
          for (const line of lines) {
            await tx
              .update(stockLots)
              .set({
                smrNoRaw: smr.smrNo,
                smrConditionGrade: line.conditionGrade,
                updatedAt: now,
              })
              .where(
                and(eq(stockLots.id, line.lotId), eq(stockLots.projectId, projCtx.project.id)),
              );
          }

          const [postedSmr] = await tx
            .update(smrReturns)
            .set({
              status: 'posted',
              postedAt: now,
              postedBy: auth.user.id,
              updatedAt: now,
            })
            .where(eq(smrReturns.id, smr.id))
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'smr',
            entityId: smr.id,
            action: 'smr_posted',
            afterJson: { smr_no: smr.smrNo, moves_count: createdMoves.length },
          });

          return {
            idempotent: false,
            smr: postedSmr,
            stock_moves_created: createdMoves.length,
          };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/smr/:id/reverse',
    { preHandler: guards.requireProjectAccess({ permission: 'document.reverse' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const id = parseUuidParam((request.params as { id?: string }).id, reply, 'شناسه SMR');
        if (!id) return;
        const body = OpsReverseInputSchema.safeParse(request.body ?? {});
        const reason = body.success ? body.data.reason : undefined;

        const result = await db.orm.transaction(async (tx) => {
          const [smr] = await tx
            .select()
            .from(smrReturns)
            .where(and(eq(smrReturns.id, id), eq(smrReturns.projectId, projCtx.project.id)))
            .limit(1);
          if (!smr) throw new OpsDomainError(404, 'NOT_FOUND', 'سند برگشتی SMR یافت نشد.');
          if (smr.status === 'cancelled') {
            return { idempotent: true, smr, reversals_created: 0 };
          }

          let revCount = 0;
          if (smr.status === 'posted') {
            const rev = await reverseDocumentMoves(tx as unknown as OrmLike, {
              projectId: projCtx.project.id,
              actorUserId: auth.user.id,
              refDocType: 'smr',
              refDocId: smr.id,
              refDocNo: smr.smrNo,
              reason,
            });
            revCount = rev.reversalMoves.length;
          }

          const now = new Date();
          const [updated] = await tx
            .update(smrReturns)
            .set({
              status: 'cancelled',
              reversedAt: now,
              reversedBy: auth.user.id,
              reversalReason: reason ?? null,
              updatedAt: now,
            })
            .where(eq(smrReturns.id, smr.id))
            .returning();

          return { idempotent: false, smr: updated, reversals_created: revCount };
        });

        return reply.send(result);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 8. Balance Material Report (BMR)
  // ==========================================================================

  app.get(
    '/api/v1/ops/bmr/calculate',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const parsed = BmrFilterQuerySchema.safeParse(request.query ?? {});
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'فیلترهای گزارش BMR نامعتبر است.',
            parsed.error.flatten(),
          );
        }
        const calc = await calculateBmrData(db.orm, projCtx.project.id, parsed.data);
        return reply.send(calc);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.get(
    '/api/v1/ops/bmr',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const items = await db.orm
          .select()
          .from(bmrReports)
          .where(eq(bmrReports.projectId, projCtx.project.id))
          .orderBy(desc(bmrReports.createdAt));
        return reply.send({ items });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/ops/bmr',
    { preHandler: guards.requireProjectAccess({ permission: 'document.draft' }) },
    async (request, reply) => {
      try {
        const auth = getAuthContext(request);
        const projCtx = getProjectContext(request);
        const parsed = CreateBmrReportInputSchema.safeParse(request.body);
        if (!parsed.success) {
          return sendApiError(
            reply,
            400,
            'VALIDATION_ERROR',
            'اطلاعات گزارش BMR معتبر نیست.',
            parsed.error.flatten(),
          );
        }
        const input = parsed.data;

        if (
          input.finalize &&
          !hasPermission(projCtx.role, 'document.post', projCtx.permissionOverrides)
        ) {
          return sendApiError(
            reply,
            403,
            'FORBIDDEN_PERMISSION',
            'شما مجوز نهایی‌سازی گزارش BMR را ندارید.',
          );
        }

        const created = await db.orm.transaction(async (tx) => {
          const filters = {
            unit_code: input.unit_code ?? null,
            contractor_name: input.contractor_name ?? null,
            supplier_name: input.supplier_name ?? null,
            lot_id: input.lot_id,
          };
          const calc = await calculateBmrData(
            tx as unknown as OrmLike,
            projCtx.project.id,
            filters,
          );
          const bmrNo =
            input.bmr_no?.trim() ||
            (await allocateDocumentNumber(
              tx as unknown as OrmLike,
              projCtx.project.id,
              projCtx.project.code,
              'bmr',
            ));
          const now = new Date();
          const bmrId = uuidv7();
          const status = input.finalize ? 'finalized' : 'draft';

          const [row] = await tx
            .insert(bmrReports)
            .values({
              id: bmrId,
              projectId: projCtx.project.id,
              bmrNo,
              bmrNoNorm: normalizeCode(bmrNo),
              reportDate: input.report_date,
              title: input.title ?? null,
              filterJson: filters as unknown as Record<string, unknown>,
              summaryJson: calc.summary as unknown as Record<string, unknown>,
              linesJson: calc.lines as unknown as Array<Record<string, unknown>>,
              status,
              finalizedAt: input.finalize ? now : null,
              finalizedBy: input.finalize ? auth.user.id : null,
              remarks: input.remarks ?? null,
              createdBy: auth.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          await recordOpsAudit(tx as unknown as OrmLike, {
            actorId: auth.user.id,
            projectId: projCtx.project.id,
            entityType: 'bmr',
            entityId: bmrId,
            action: input.finalize ? 'bmr_finalized' : 'bmr_created',
            afterJson: { bmr_no: bmrNo, status, lot_count: calc.lot_count },
          });

          return row;
        });

        return reply.status(201).send(created);
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // ==========================================================================
  // 9. Lot Ledger Timeline (Audit & Drawers)
  // ==========================================================================

  app.get(
    '/api/v1/ops/lots/:lotId/ledger',
    { preHandler: guards.requireProjectAccess({ permission: 'operational.view' }) },
    async (request, reply) => {
      try {
        const projCtx = getProjectContext(request);
        const lotId = parseUuidParam(
          (request.params as { lotId?: string }).lotId,
          reply,
          'شناسه لات',
        );
        if (!lotId) return;

        const [lot] = await db.orm
          .select()
          .from(stockLots)
          .where(and(eq(stockLots.id, lotId), eq(stockLots.projectId, projCtx.project.id)))
          .limit(1);
        if (!lot) return sendApiError(reply, 404, 'LOT_NOT_FOUND', 'لات مورد نظر یافت نشد.');

        const [balances, moves] = await Promise.all([
          getLotBalances(db.orm, projCtx.project.id, lotId),
          db.orm
            .select()
            .from(stockMoves)
            .where(and(eq(stockMoves.projectId, projCtx.project.id), eq(stockMoves.lotId, lotId)))
            .orderBy(asc(stockMoves.createdAt), asc(stockMoves.id)),
        ]);

        return reply.send({
          lot,
          balances,
          moves: moves.map((m) => ({
            id: m.id,
            move_type: m.moveType,
            owner_bucket: m.ownerBucket as OwnerBucket,
            quality_bucket: m.qualityBucket as QualityBucket,
            qty_delta: m.qtyDelta,
            ref_doc_type: m.refDocType,
            ref_doc_no: m.refDocNo,
            ref_doc_id: m.refDocId,
            reversal_of_move_id: m.reversalOfMoveId,
            party_name: m.partyName,
            location_code: m.locationCode,
            note: m.note,
            is_legacy_baseline: m.isLegacyBaseline,
            created_by: m.createdBy,
            created_at: m.createdAt.toISOString(),
          })),
        });
      } catch (err) {
        return handleOpsError(reply, err);
      }
    },
  );

  // Explicit unused-type check silencer for sql import in strict builds
  void sql;
}
