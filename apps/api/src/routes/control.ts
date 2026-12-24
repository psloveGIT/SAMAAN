import {
  ApproveStockCountInputSchema,
  ControlDocTypeSchema,
  ControlReverseInputSchema,
  CreateDaorInputSchema,
  CreateLiquidityInputSchema,
  CreateLocationMoveInputSchema,
  CreateMerInputSchema,
  CreateMnfInputSchema,
  CreateMrInputSchema,
  CreatePurchaseRequestInputSchema,
  CreateRepInputSchema,
  CreateResupplyObligationInputSchema,
  CreateStockCountInputSchema,
  CreateUnidentifiedInputSchema,
  canViewFinancials,
  dec,
  evaluateDaorInsuranceAlert,
  hasPermission,
  IRR_SCALE,
  RecordResupplyReceiptInputSchema,
  RejectStockCountInputSchema,
  ResolveDaorInputSchema,
  ResolveMerInputSchema,
  roundTo,
  tehranToday,
  UpdateDaorInsuranceInputSchema,
  UpdateLiquidityInputSchema,
  UpdateMnfStatusInputSchema,
  UpdateMrStatusInputSchema,
  UpdatePurchaseRequestStatusInputSchema,
  UpdateUnidentifiedInputSchema,
  UuidSchema,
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
  daorLines,
  daorReports,
  freightLiquidityRecords,
  locationMoveLines,
  locationMoves,
  merLines,
  merReports,
  mnfLines,
  mnfReports,
  mrRequests,
  purchaseRequestLines,
  purchaseRequests,
  repLines,
  repVouchers,
  resupplyObligations,
  resupplyReceipts,
  stockCountLines,
  stockCounts,
  unidentifiedMaterials,
} from '../db/schema.js';
import {
  approveStockCountTx,
  type ControlActor,
  countOpenOverdueResupply,
  createDaorTx,
  createLiquidityTx,
  createLocationMoveTx,
  createMerTx,
  createMnfTx,
  createMrTx,
  createPurchaseRequestTx,
  createRepTx,
  createResupplyObligationTx,
  createStockCountTx,
  createUnidentifiedTx,
  postLocationMoveTx,
  postRepTx,
  recordResupplyReceiptTx,
  resolveDaorTx,
  resolveMerTx,
  reverseDaorTx,
  reverseLocationMoveTx,
  reverseMerTx,
  reverseRepTx,
  reverseStockCountTx,
  updateLiquidityTx,
} from '../services/controlService.js';
import {
  OpsDomainError,
  peekNextDocumentNumber,
  recordOpsAudit,
} from '../services/ledgerService.js';

export interface ControlRoutesDeps {
  db: DbHandle;
  guards: SecurityGuards;
}

function toControlActor(projCtx: ProjectAccessContext, userId: string): ControlActor {
  return {
    projectId: projCtx.project.id,
    projectCode: projCtx.project.code,
    procurementLimits: (projCtx.project.procurementLimits ?? {}) as Record<string, unknown>,
    userId,
    canApproveOverrides: hasPermission(
      projCtx.role,
      'stock_count.approve',
      projCtx.permissionOverrides,
    ),
  };
}

function handleControlError(reply: FastifyReply, err: unknown): FastifyReply {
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

function parseId(raw: unknown, reply: FastifyReply): string | null {
  const parsed = UuidSchema.safeParse(raw);
  if (!parsed.success) {
    sendApiError(reply, 400, 'INVALID_ID', 'شناسه نامعتبر است.');
    return null;
  }
  return parsed.data;
}

function redactPrHeader(row: typeof purchaseRequests.$inferSelect, showFinancials: boolean) {
  if (showFinancials) return row;
  return {
    ...row,
    totalEstimatedIrr: null,
    pmCeilingIrrSnapshot: null,
    financials_redacted: true,
  };
}

function redactPrLines(
  lines: Array<typeof purchaseRequestLines.$inferSelect>,
  showFinancials: boolean,
) {
  if (showFinancials) return lines;
  return lines.map((l) => ({ ...l, estimatedBudgetIrr: null }));
}

export function registerControlRoutes(app: FastifyInstance, deps: ControlRoutesDeps): void {
  const { db, guards } = deps;

  const viewGuard = guards.requireProjectAccess({ permission: 'operational.view' });
  const fieldDraftGuard = guards.requireProjectAccess({ permission: 'field_draft.create' });
  const draftGuard = guards.requireProjectAccess({ permission: 'document.draft' });
  const postGuard = guards.requireProjectAccess({ permission: 'document.post' });
  const approveGuard = guards.requireProjectAccess({ permission: 'stock_count.approve' });
  const reverseGuard = guards.requireProjectAccess({ permission: 'document.reverse' });
  const prCreateGuard = guards.requireProjectAccess({ permission: 'purchase_request.create' });
  const liqViewGuard = guards.requireProjectAccess({ permission: 'liquidity.view' });
  const liqEditGuard = guards.requireProjectAccess({ permission: 'liquidity.edit' });

  // ── 1. Summary & Next Number ────────────────────────────────────────────────
  app.get('/api/v1/control/summary', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const projectId = projCtx.project.id;
    const today = tehranToday();
    const showFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);

    const [
      [merOpen],
      daorRows,
      [mnfOpen],
      [unidOpen],
      [repDraft],
      [resupplyOpen],
      resupplyOverdue,
      [scPending],
      [prOpen],
      [mrOpen],
    ] = await Promise.all([
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(merReports)
        .where(
          and(
            eq(merReports.projectId, projectId),
            inArray(merReports.status, ['draft', 'open', 'in_progress']),
          ),
        ),
      db.orm
        .select({
          id: daorReports.id,
          daorNo: daorReports.daorNo,
          discoveredOn: daorReports.discoveredOn,
          insuranceClaimed: daorReports.insuranceClaimed,
          status: daorReports.status,
        })
        .from(daorReports)
        .where(
          and(
            eq(daorReports.projectId, projectId),
            inArray(daorReports.status, ['draft', 'open', 'in_progress']),
          ),
        ),
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(mnfReports)
        .where(
          and(eq(mnfReports.projectId, projectId), inArray(mnfReports.status, ['draft', 'open'])),
        ),
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(unidentifiedMaterials)
        .where(
          and(
            eq(unidentifiedMaterials.projectId, projectId),
            eq(unidentifiedMaterials.status, 'open'),
          ),
        ),
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(repVouchers)
        .where(and(eq(repVouchers.projectId, projectId), eq(repVouchers.status, 'draft'))),
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(resupplyObligations)
        .where(
          and(
            eq(resupplyObligations.projectId, projectId),
            inArray(resupplyObligations.status, ['open', 'partial']),
          ),
        ),
      countOpenOverdueResupply(db.orm, projectId),
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(stockCounts)
        .where(and(eq(stockCounts.projectId, projectId), eq(stockCounts.status, 'submitted'))),
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(purchaseRequests)
        .where(
          and(
            eq(purchaseRequests.projectId, projectId),
            inArray(purchaseRequests.status, ['draft', 'submitted', 'approved']),
          ),
        ),
      db.orm
        .select({ count: sql<number>`count(*)::int` })
        .from(mrRequests)
        .where(
          and(
            eq(mrRequests.projectId, projectId),
            inArray(mrRequests.status, ['draft', 'submitted', 'approved']),
          ),
        ),
    ]);

    const daorAlerts = daorRows
      .map((r) => {
        const alert = evaluateDaorInsuranceAlert(
          r.discoveredOn,
          today,
          r.insuranceClaimed,
          r.status,
        );
        return {
          id: r.id,
          daor_no: r.daorNo,
          discovered_on: r.discoveredOn,
          ...alert,
        };
      })
      .filter((a) => a.severity !== 'none');

    let liquiditySummary: Record<string, unknown> | null = null;
    if (showFinancials) {
      const liqRows = await db.orm
        .select({
          status: freightLiquidityRecords.status,
          totalAmountIrr: freightLiquidityRecords.totalAmountIrr,
        })
        .from(freightLiquidityRecords)
        .where(eq(freightLiquidityRecords.projectId, projectId));
      let totalIrr = dec(0);
      let unsettledIrr = dec(0);
      for (const r of liqRows) {
        if (r.status === 'cancelled') continue;
        const amt = dec(r.totalAmountIrr ?? '0');
        totalIrr = totalIrr.plus(amt);
        if (r.status !== 'settled') unsettledIrr = unsettledIrr.plus(amt);
      }
      liquiditySummary = {
        record_count: liqRows.length,
        total_irr: roundTo(totalIrr, IRR_SCALE),
        unsettled_irr: roundTo(unsettledIrr, IRR_SCALE),
      };
    }

    return reply.status(200).send({
      as_of_date: today,
      open_mer_count: merOpen?.count ?? 0,
      open_daor_count: daorRows.length,
      daor_insurance_alerts: daorAlerts,
      open_mnf_count: mnfOpen?.count ?? 0,
      open_unidentified_count: unidOpen?.count ?? 0,
      draft_rep_count: repDraft?.count ?? 0,
      open_resupply_count: resupplyOpen?.count ?? 0,
      overdue_resupply_count: resupplyOverdue,
      pending_stock_count_approvals: scPending?.count ?? 0,
      open_purchase_requests: prOpen?.count ?? 0,
      open_mr_requests: mrOpen?.count ?? 0,
      latest_change_seq: Number(projCtx.project.changeSeq ?? 0),
      financials_redacted: !showFinancials,
      liquidity_summary: liquiditySummary,
    });
  });

  app.get('/api/v1/control/next-number', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const query = request.query as { docType?: string; prefix?: string };
    const parsedType = ControlDocTypeSchema.safeParse(query.docType);
    if (!parsedType.success) {
      return sendApiError(reply, 400, 'INVALID_DOC_TYPE', 'نوع سند نامعتبر است.');
    }
    const res = await peekNextDocumentNumber(
      db.orm,
      projCtx.project.id,
      projCtx.project.code,
      parsedType.data,
      query.prefix,
    );
    return reply.status(200).send(res);
  });

  // ── 2. MER ──────────────────────────────────────────────────────────────────
  app.get('/api/v1/control/mer', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(merReports)
      .where(eq(merReports.projectId, projCtx.project.id))
      .orderBy(desc(merReports.createdAt));
    return reply.status(200).send({ items });
  });

  app.get('/api/v1/control/mer/:id', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const [header] = await db.orm
      .select()
      .from(merReports)
      .where(and(eq(merReports.id, id), eq(merReports.projectId, projCtx.project.id)))
      .limit(1);
    if (!header) return sendApiError(reply, 404, 'MER_NOT_FOUND', 'گزارش MER یافت نشد.');
    const lines = await db.orm
      .select()
      .from(merLines)
      .where(eq(merLines.merReportId, id))
      .orderBy(asc(merLines.lineNo));
    return reply.status(200).send({ ...header, lines });
  });

  app.post('/api/v1/control/mer', { preHandler: draftGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const parsed = CreateMerInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات MER نامعتبر است.',
        parsed.error.flatten(),
      );
    }
    try {
      const res = await db.orm.transaction((tx) =>
        createMerTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
      );
      return reply.status(201).send({ ...res.header, lines: res.lines });
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.post('/api/v1/control/mer/:id/resolve', { preHandler: postGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const parsed = ResolveMerInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات تعیین‌تکلیف MER نامعتبر است.',
        parsed.error.flatten(),
      );
    }
    try {
      const res = await db.orm.transaction((tx) =>
        resolveMerTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data),
      );
      return reply.status(200).send(res);
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.post(
    '/api/v1/control/mer/:id/reverse',
    { preHandler: reverseGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = ControlReverseInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'دلیل ابطال نامعتبر است.');
      }
      try {
        const res = await db.orm.transaction((tx) =>
          reverseMerTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data.reason),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  // ── 3. DAOR (with 15-day insurance alert) ──────────────────────────────────
  app.get('/api/v1/control/daor', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const today = tehranToday();
    const rows = await db.orm
      .select()
      .from(daorReports)
      .where(eq(daorReports.projectId, projCtx.project.id))
      .orderBy(desc(daorReports.createdAt));
    return reply.status(200).send({
      items: rows.map((r) => ({
        ...r,
        insurance_alert: evaluateDaorInsuranceAlert(
          r.discoveredOn,
          today,
          r.insuranceClaimed,
          r.status,
        ),
      })),
    });
  });

  app.get('/api/v1/control/daor/:id', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const [header] = await db.orm
      .select()
      .from(daorReports)
      .where(and(eq(daorReports.id, id), eq(daorReports.projectId, projCtx.project.id)))
      .limit(1);
    if (!header) return sendApiError(reply, 404, 'DAOR_NOT_FOUND', 'گزارش DAOR یافت نشد.');
    const lines = await db.orm
      .select()
      .from(daorLines)
      .where(eq(daorLines.daorReportId, id))
      .orderBy(asc(daorLines.lineNo));
    return reply.status(200).send({
      ...header,
      insurance_alert: evaluateDaorInsuranceAlert(
        header.discoveredOn,
        tehranToday(),
        header.insuranceClaimed,
        header.status,
      ),
      lines,
    });
  });

  app.post('/api/v1/control/daor', { preHandler: draftGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const parsed = CreateDaorInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات DAOR نامعتبر است.',
        parsed.error.flatten(),
      );
    }
    try {
      const res = await db.orm.transaction((tx) =>
        createDaorTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
      );
      return reply.status(201).send({
        ...res.header,
        lines: res.lines,
        stock_moves_created: res.stock_moves_created,
      });
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.patch(
    '/api/v1/control/daor/:id/insurance',
    { preHandler: draftGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = UpdateDaorInsuranceInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات بیمه نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      const [updated] = await db.orm
        .update(daorReports)
        .set({
          insuranceClaimed: parsed.data.insurance_claimed,
          insuranceNotifiedAt: parsed.data.insurance_notified_at ?? null,
          insuranceRefNo: parsed.data.insurance_ref_no ?? null,
          updatedAt: new Date(),
        })
        .where(and(eq(daorReports.id, id), eq(daorReports.projectId, projCtx.project.id)))
        .returning();
      if (!updated) return sendApiError(reply, 404, 'DAOR_NOT_FOUND', 'گزارش DAOR یافت نشد.');
      await recordOpsAudit(db.orm, {
        actorId: auth.user.id,
        projectId: projCtx.project.id,
        entityType: 'daor',
        entityId: id,
        action: 'daor_insurance_updated',
        afterJson: {
          insurance_claimed: updated.insuranceClaimed,
          insurance_ref_no: updated.insuranceRefNo,
        },
      });
      return reply.status(200).send({
        ...updated,
        insurance_alert: evaluateDaorInsuranceAlert(
          updated.discoveredOn,
          tehranToday(),
          updated.insuranceClaimed,
          updated.status,
        ),
      });
    },
  );

  app.post(
    '/api/v1/control/daor/:id/resolve',
    { preHandler: postGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = ResolveDaorInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات تعیین‌تکلیف DAOR نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const res = await db.orm.transaction((tx) =>
          resolveDaorTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/control/daor/:id/reverse',
    { preHandler: reverseGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = ControlReverseInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'دلیل ابطال نامعتبر است.');
      }
      try {
        const res = await db.orm.transaction((tx) =>
          reverseDaorTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data.reason),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  // ── 4. MNF ──────────────────────────────────────────────────────────────────
  app.get('/api/v1/control/mnf', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(mnfReports)
      .where(eq(mnfReports.projectId, projCtx.project.id))
      .orderBy(desc(mnfReports.createdAt));
    return reply.status(200).send({ items });
  });

  app.get('/api/v1/control/mnf/:id', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const [header] = await db.orm
      .select()
      .from(mnfReports)
      .where(and(eq(mnfReports.id, id), eq(mnfReports.projectId, projCtx.project.id)))
      .limit(1);
    if (!header) return sendApiError(reply, 404, 'MNF_NOT_FOUND', 'گزارش MNF یافت نشد.');
    const lines = await db.orm
      .select()
      .from(mnfLines)
      .where(eq(mnfLines.mnfReportId, id))
      .orderBy(asc(mnfLines.lineNo));
    return reply.status(200).send({ ...header, lines });
  });

  app.post('/api/v1/control/mnf', { preHandler: draftGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const parsed = CreateMnfInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات MNF نامعتبر است.',
        parsed.error.flatten(),
      );
    }
    try {
      const res = await db.orm.transaction((tx) =>
        createMnfTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
      );
      return reply.status(201).send({ ...res.header, lines: res.lines });
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.patch('/api/v1/control/mnf/:id/status', { preHandler: postGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const parsed = UpdateMnfStatusInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(reply, 400, 'VALIDATION_ERROR', 'وضعیت MNF نامعتبر است.');
    }
    const [updated] = await db.orm
      .update(mnfReports)
      .set({
        status: parsed.data.status,
        remarks: parsed.data.remarks ?? undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(mnfReports.id, id), eq(mnfReports.projectId, projCtx.project.id)))
      .returning();
    if (!updated) return sendApiError(reply, 404, 'MNF_NOT_FOUND', 'گزارش MNF یافت نشد.');
    return reply.status(200).send(updated);
  });

  // ── 5. Unidentified Materials (FQP02/03-03) ────────────────────────────────
  app.get('/api/v1/control/unidentified', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(unidentifiedMaterials)
      .where(eq(unidentifiedMaterials.projectId, projCtx.project.id))
      .orderBy(desc(unidentifiedMaterials.createdAt));
    return reply.status(200).send({ items });
  });

  app.post(
    '/api/v1/control/unidentified',
    { preHandler: fieldDraftGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateUnidentifiedInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات کالای ناشناخته نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const res = await db.orm.transaction((tx) =>
          createUnidentifiedTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
        );
        return reply.status(201).send(res.row);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.patch(
    '/api/v1/control/unidentified/:id',
    { preHandler: draftGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = UpdateUnidentifiedInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'اطلاعات به‌روزرسانی نامعتبر است.');
      }
      const [existing] = await db.orm
        .select()
        .from(unidentifiedMaterials)
        .where(
          and(
            eq(unidentifiedMaterials.id, id),
            eq(unidentifiedMaterials.projectId, projCtx.project.id),
          ),
        )
        .limit(1);
      if (!existing)
        return sendApiError(reply, 404, 'UNIDENTIFIED_NOT_FOUND', 'مورد ناشناخته یافت نشد.');
      const [updated] = await db.orm
        .update(unidentifiedMaterials)
        .set({
          status: parsed.data.status ?? existing.status,
          suspectedParty:
            parsed.data.suspected_party === undefined
              ? existing.suspectedParty
              : parsed.data.suspected_party,
          identifiedLotId:
            parsed.data.identified_lot_id === undefined
              ? existing.identifiedLotId
              : parsed.data.identified_lot_id,
          dispositionNotes:
            parsed.data.disposition_notes === undefined
              ? existing.dispositionNotes
              : parsed.data.disposition_notes,
          remarks: parsed.data.remarks === undefined ? existing.remarks : parsed.data.remarks,
          updatedAt: new Date(),
        })
        .where(eq(unidentifiedMaterials.id, id))
        .returning();
      return reply.status(200).send(updated);
    },
  );

  // ── 6. REP (Replacement Voucher) ───────────────────────────────────────────
  app.get('/api/v1/control/rep', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(repVouchers)
      .where(eq(repVouchers.projectId, projCtx.project.id))
      .orderBy(desc(repVouchers.createdAt));
    return reply.status(200).send({ items });
  });

  app.get('/api/v1/control/rep/:id', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const [header] = await db.orm
      .select()
      .from(repVouchers)
      .where(and(eq(repVouchers.id, id), eq(repVouchers.projectId, projCtx.project.id)))
      .limit(1);
    if (!header) return sendApiError(reply, 404, 'REP_NOT_FOUND', 'سند REP یافت نشد.');
    const lines = await db.orm
      .select()
      .from(repLines)
      .where(eq(repLines.repVoucherId, id))
      .orderBy(asc(repLines.lineNo));
    return reply.status(200).send({ ...header, lines });
  });

  app.post('/api/v1/control/rep', { preHandler: draftGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const parsed = CreateRepInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات REP نامعتبر است.',
        parsed.error.flatten(),
      );
    }
    try {
      const res = await db.orm.transaction((tx) =>
        createRepTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
      );
      return reply.status(201).send({ ...res.header, lines: res.lines });
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.post('/api/v1/control/rep/:id/post', { preHandler: postGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    try {
      const res = await db.orm.transaction((tx) =>
        postRepTx(tx, toControlActor(projCtx, auth.user.id), id),
      );
      return reply.status(200).send(res);
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.post(
    '/api/v1/control/rep/:id/reverse',
    { preHandler: reverseGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = ControlReverseInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'دلیل ابطال نامعتبر است.');
      }
      try {
        const res = await db.orm.transaction((tx) =>
          reverseRepTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data.reason),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  // ── 7. Re-Supply Obligations ───────────────────────────────────────────────
  app.get(
    '/api/v1/control/resupply-obligations',
    { preHandler: viewGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const items = await db.orm
        .select()
        .from(resupplyObligations)
        .where(eq(resupplyObligations.projectId, projCtx.project.id))
        .orderBy(desc(resupplyObligations.createdAt));
      return reply.status(200).send({ items });
    },
  );

  app.get(
    '/api/v1/control/resupply-obligations/:id',
    { preHandler: viewGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const [ob] = await db.orm
        .select()
        .from(resupplyObligations)
        .where(
          and(
            eq(resupplyObligations.id, id),
            eq(resupplyObligations.projectId, projCtx.project.id),
          ),
        )
        .limit(1);
      if (!ob) return sendApiError(reply, 404, 'OBLIGATION_NOT_FOUND', 'تعهد تأمین مجدد یافت نشد.');
      const receipts = await db.orm
        .select()
        .from(resupplyReceipts)
        .where(eq(resupplyReceipts.obligationId, id))
        .orderBy(desc(resupplyReceipts.createdAt));
      return reply.status(200).send({ ...ob, receipts });
    },
  );

  app.post(
    '/api/v1/control/resupply-obligations',
    { preHandler: draftGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateResupplyObligationInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات تعهد تأمین مجدد نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const row = await db.orm.transaction((tx) =>
          createResupplyObligationTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
        );
        return reply.status(201).send(row);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/control/resupply-obligations/:id/receipts',
    { preHandler: postGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = RecordResupplyReceiptInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات دریافت جبرانی نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const res = await db.orm.transaction((tx) =>
          recordResupplyReceiptTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data),
        );
        return reply.status(201).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  // ── 8. Location Moves (MD1 A–D storage class mismatch guard) ───────────────
  app.get('/api/v1/control/location-moves', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(locationMoves)
      .where(eq(locationMoves.projectId, projCtx.project.id))
      .orderBy(desc(locationMoves.createdAt));
    return reply.status(200).send({ items });
  });

  app.get(
    '/api/v1/control/location-moves/:id',
    { preHandler: viewGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const [header] = await db.orm
        .select()
        .from(locationMoves)
        .where(and(eq(locationMoves.id, id), eq(locationMoves.projectId, projCtx.project.id)))
        .limit(1);
      if (!header)
        return sendApiError(reply, 404, 'LOCATION_MOVE_NOT_FOUND', 'سند جابه‌جایی یافت نشد.');
      const lines = await db.orm
        .select()
        .from(locationMoveLines)
        .where(eq(locationMoveLines.locationMoveId, id))
        .orderBy(asc(locationMoveLines.lineNo));
      return reply.status(200).send({ ...header, lines });
    },
  );

  app.post(
    '/api/v1/control/location-moves',
    { preHandler: fieldDraftGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateLocationMoveInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات جابه‌جایی نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const res = await db.orm.transaction((tx) =>
          createLocationMoveTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
        );
        return reply.status(201).send({ ...res.header, lines: res.lines });
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/control/location-moves/:id/post',
    { preHandler: postGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      try {
        const res = await db.orm.transaction((tx) =>
          postLocationMoveTx(tx, toControlActor(projCtx, auth.user.id), id),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/control/location-moves/:id/reverse',
    { preHandler: reverseGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = ControlReverseInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'دلیل ابطال نامعتبر است.');
      }
      try {
        const res = await db.orm.transaction((tx) =>
          reverseLocationMoveTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data.reason),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  // ── 9. Stock Counts (Supervisor+ approval to post) ─────────────────────────
  app.get('/api/v1/control/stock-counts', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(stockCounts)
      .where(eq(stockCounts.projectId, projCtx.project.id))
      .orderBy(desc(stockCounts.createdAt));
    return reply.status(200).send({ items });
  });

  app.get('/api/v1/control/stock-counts/:id', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const [header] = await db.orm
      .select()
      .from(stockCounts)
      .where(and(eq(stockCounts.id, id), eq(stockCounts.projectId, projCtx.project.id)))
      .limit(1);
    if (!header)
      return sendApiError(reply, 404, 'STOCK_COUNT_NOT_FOUND', 'سند انبارگردانی یافت نشد.');
    const lines = await db.orm
      .select()
      .from(stockCountLines)
      .where(eq(stockCountLines.stockCountId, id))
      .orderBy(asc(stockCountLines.lineNo));
    return reply.status(200).send({ ...header, lines });
  });

  app.post(
    '/api/v1/control/stock-counts',
    { preHandler: fieldDraftGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const parsed = CreateStockCountInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات شمارش نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const res = await db.orm.transaction((tx) =>
          createStockCountTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
        );
        return reply.status(201).send({ ...res.header, lines: res.lines });
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/control/stock-counts/:id/approve',
    { preHandler: approveGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = ApproveStockCountInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'یادداشت تأیید نامعتبر است.');
      }
      try {
        const res = await db.orm.transaction((tx) =>
          approveStockCountTx(
            tx,
            toControlActor(projCtx, auth.user.id),
            id,
            parsed.data.approval_notes,
          ),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.post(
    '/api/v1/control/stock-counts/:id/reject',
    { preHandler: approveGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = RejectStockCountInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'دلیل رد شمارش الزامی است.');
      }
      const [updated] = await db.orm
        .update(stockCounts)
        .set({ status: 'rejected', rejectedReason: parsed.data.reason, updatedAt: new Date() })
        .where(and(eq(stockCounts.id, id), eq(stockCounts.projectId, projCtx.project.id)))
        .returning();
      if (!updated)
        return sendApiError(reply, 404, 'STOCK_COUNT_NOT_FOUND', 'سند انبارگردانی یافت نشد.');
      return reply.status(200).send(updated);
    },
  );

  app.post(
    '/api/v1/control/stock-counts/:id/reverse',
    { preHandler: reverseGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = ControlReverseInputSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'دلیل ابطال نامعتبر است.');
      }
      try {
        const res = await db.orm.transaction((tx) =>
          reverseStockCountTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data.reason),
        );
        return reply.status(200).send(res);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  // ── 10. Purchase Requests (MD1EX-FQW15/01-05) ─────────────────────────────
  app.get(
    '/api/v1/control/purchase-requests',
    { preHandler: viewGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const showFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);
      const rows = await db.orm
        .select()
        .from(purchaseRequests)
        .where(eq(purchaseRequests.projectId, projCtx.project.id))
        .orderBy(desc(purchaseRequests.createdAt));
      return reply.status(200).send({
        financials_redacted: !showFinancials,
        items: rows.map((r) => redactPrHeader(r, showFinancials)),
      });
    },
  );

  app.get(
    '/api/v1/control/purchase-requests/:id',
    { preHandler: viewGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const showFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const [header] = await db.orm
        .select()
        .from(purchaseRequests)
        .where(and(eq(purchaseRequests.id, id), eq(purchaseRequests.projectId, projCtx.project.id)))
        .limit(1);
      if (!header) return sendApiError(reply, 404, 'PR_NOT_FOUND', 'درخواست خرید یافت نشد.');
      const lines = await db.orm
        .select()
        .from(purchaseRequestLines)
        .where(eq(purchaseRequestLines.purchaseRequestId, id))
        .orderBy(asc(purchaseRequestLines.lineNo));
      return reply.status(200).send({
        ...redactPrHeader(header, showFinancials),
        lines: redactPrLines(lines, showFinancials),
      });
    },
  );

  app.post(
    '/api/v1/control/purchase-requests',
    { preHandler: prCreateGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const showFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);
      const parsed = CreatePurchaseRequestInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات درخواست خرید نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const res = await db.orm.transaction((tx) =>
          createPurchaseRequestTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
        );
        if (!res.header) {
          return sendApiError(reply, 500, 'INSERT_FAILED', 'ثبت درخواست خرید ناموفق بود.');
        }
        return reply.status(201).send({
          ...redactPrHeader(res.header, showFinancials),
          lines: redactPrLines(res.lines, showFinancials),
        });
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );

  app.patch(
    '/api/v1/control/purchase-requests/:id/status',
    { preHandler: draftGuard },
    async (request, reply) => {
      const projCtx = getProjectContext(request);
      const showFinancials = canViewFinancials(projCtx.role, projCtx.permissionOverrides);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = UpdatePurchaseRequestStatusInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(reply, 400, 'VALIDATION_ERROR', 'وضعیت درخواست خرید نامعتبر است.');
      }
      const [updated] = await db.orm
        .update(purchaseRequests)
        .set({
          status: parsed.data.status,
          costCenter: parsed.data.cost_center ?? undefined,
          remarks: parsed.data.remarks ?? undefined,
          updatedAt: new Date(),
        })
        .where(and(eq(purchaseRequests.id, id), eq(purchaseRequests.projectId, projCtx.project.id)))
        .returning();
      if (!updated) return sendApiError(reply, 404, 'PR_NOT_FOUND', 'درخواست خرید یافت نشد.');
      return reply.status(200).send(redactPrHeader(updated, showFinancials));
    },
  );

  // ── 11. Local Site MR ──────────────────────────────────────────────────────
  app.get('/api/v1/control/mr', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(mrRequests)
      .where(eq(mrRequests.projectId, projCtx.project.id))
      .orderBy(desc(mrRequests.createdAt));
    return reply.status(200).send({ items });
  });

  app.post('/api/v1/control/mr', { preHandler: prCreateGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const parsed = CreateMrInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات MR نامعتبر است.',
        parsed.error.flatten(),
      );
    }
    try {
      const res = await db.orm.transaction((tx) =>
        createMrTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
      );
      return reply.status(201).send(res.row);
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.patch('/api/v1/control/mr/:id/status', { preHandler: draftGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const id = parseId((request.params as { id: string }).id, reply);
    if (!id) return;
    const parsed = UpdateMrStatusInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(reply, 400, 'VALIDATION_ERROR', 'وضعیت MR نامعتبر است.');
    }
    const [updated] = await db.orm
      .update(mrRequests)
      .set({
        status: parsed.data.status,
        linkedArrivalId: parsed.data.linked_arrival_id ?? undefined,
        remarks: parsed.data.remarks ?? undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(mrRequests.id, id), eq(mrRequests.projectId, projCtx.project.id)))
      .returning();
    if (!updated) return sendApiError(reply, 404, 'MR_NOT_FOUND', 'درخواست MR یافت نشد.');
    return reply.status(200).send(updated);
  });

  // ── 12. Liquidity CRUD (Option 2 RBAC: liquidity.view / liquidity.edit) ────
  app.get('/api/v1/control/liquidity', { preHandler: liqViewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const items = await db.orm
      .select()
      .from(freightLiquidityRecords)
      .where(eq(freightLiquidityRecords.projectId, projCtx.project.id))
      .orderBy(desc(freightLiquidityRecords.createdAt))
      .limit(200);
    return reply.status(200).send({ items });
  });

  app.post('/api/v1/control/liquidity', { preHandler: liqEditGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const parsed = CreateLiquidityInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات نقدینگی حمل نامعتبر است.',
        parsed.error.flatten(),
      );
    }
    try {
      const row = await db.orm.transaction((tx) =>
        createLiquidityTx(tx, toControlActor(projCtx, auth.user.id), parsed.data),
      );
      return reply.status(201).send(row);
    } catch (err) {
      return handleControlError(reply, err);
    }
  });

  app.patch(
    '/api/v1/control/liquidity/:id',
    { preHandler: liqEditGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const projCtx = getProjectContext(request);
      const id = parseId((request.params as { id: string }).id, reply);
      if (!id) return;
      const parsed = UpdateLiquidityInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش نقدینگی نامعتبر است.',
          parsed.error.flatten(),
        );
      }
      try {
        const row = await db.orm.transaction((tx) =>
          updateLiquidityTx(tx, toControlActor(projCtx, auth.user.id), id, parsed.data),
        );
        return reply.status(200).send(row);
      } catch (err) {
        return handleControlError(reply, err);
      }
    },
  );
}
