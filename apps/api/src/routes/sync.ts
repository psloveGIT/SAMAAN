import {
  CommandBatchSchema,
  type CommandResult,
  CreateDaorInputSchema,
  CreateLocationMoveInputSchema,
  CreateMerInputSchema,
  CreateMrInputSchema,
  CreatePurchaseRequestInputSchema,
  CreateStockCountInputSchema,
  CreateUnidentifiedInputSchema,
  hasPermission,
  type Permission,
  uuidv7,
} from '@samaan/shared';
import { and, asc, eq, gt } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  getAuthContext,
  getProjectContext,
  type ProjectAccessContext,
  type SecurityGuards,
  sendApiError,
} from '../auth/context.js';
import type { DbHandle } from '../db/client.js';
import { syncChangeLog, syncCommandReceipts } from '../db/schema.js';
import {
  type ControlActor,
  createDaorTx,
  createLocationMoveTx,
  createMerTx,
  createMrTx,
  createPurchaseRequestTx,
  createStockCountTx,
  createUnidentifiedTx,
} from '../services/controlService.js';
import { OpsDomainError } from '../services/ledgerService.js';

export interface SyncRoutesDeps {
  db: DbHandle;
  guards: SecurityGuards;
}

const COMMAND_REQUIRED_PERMISSION: Partial<Record<string, Permission>> = {
  'mer.create': 'document.draft',
  'daor.create': 'document.draft',
  'unidentified.create': 'field_draft.create',
  'location_move.create': 'field_draft.create',
  'stock_count.create': 'field_draft.create',
  'purchase_request.create': 'purchase_request.create',
  'mr.create': 'purchase_request.create',
};

function toActor(projCtx: ProjectAccessContext, userId: string): ControlActor {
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

export function registerSyncRoutes(app: FastifyInstance, deps: SyncRoutesDeps): void {
  const { db, guards } = deps;
  const viewGuard = guards.requireProjectAccess({ permission: 'operational.view' });

  // 1. Incremental per-project change_seq pull (preserves Phase 1 contract fields + Phase 4 log)
  app.get('/api/v1/sync/pull', { preHandler: viewGuard }, async (request, reply) => {
    const projCtx = getProjectContext(request);
    const query = request.query as { since?: string; limit?: string };
    const rawSince = Number.parseInt(query.since ?? '0', 10);
    const since = Number.isFinite(rawSince) && rawSince >= 0 ? rawSince : 0;
    const rawLimit = Number.parseInt(query.limit ?? '200', 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 1000) : 200;

    const rows = await db.orm
      .select()
      .from(syncChangeLog)
      .where(
        and(eq(syncChangeLog.projectId, projCtx.project.id), gt(syncChangeLog.changeSeq, since)),
      )
      .orderBy(asc(syncChangeLog.changeSeq))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = slice[slice.length - 1];
    const lastSeq = lastRow ? lastRow.changeSeq : Math.max(since, projCtx.project.changeSeq);

    return reply.status(200).send({
      project_id: projCtx.project.id,
      cursor: lastSeq,
      next_since: lastSeq,
      has_more: hasMore,
      changes: slice.map((r) => ({
        change_seq: Number(r.changeSeq),
        entity: r.entity,
        id: r.entityId,
        op: r.op,
        data: r.dataJson,
      })),
    });
  });

  // 2. Idempotent Offline Command Batch Execution (maps TMP-* -> final server numbers)
  app.post('/api/v1/commands', { preHandler: viewGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const projCtx = getProjectContext(request);
    const parsed = CommandBatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'قالب دسته دستورات آفلاین نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const actor = toActor(projCtx, auth.user.id);
    const results: CommandResult[] = [];

    for (const cmd of parsed.data.commands) {
      // Cross-tenant safety per command
      if (cmd.project_id !== projCtx.project.id) {
        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: {
            code: 'CROSS_TENANT_ACCESS_DENIED',
            message: 'دستور متعلق به پروژه فعال نیست.',
          },
        });
        continue;
      }

      // Idempotency lookup
      const [existing] = await db.orm
        .select()
        .from(syncCommandReceipts)
        .where(
          and(
            eq(syncCommandReceipts.projectId, projCtx.project.id),
            eq(syncCommandReceipts.commandId, cmd.command_id),
          ),
        )
        .limit(1);

      if (existing) {
        results.push({
          command_id: cmd.command_id,
          status: 'duplicate',
          change_seq: existing.changeSeq ?? undefined,
          result: existing.resultJson ?? undefined,
          error: (existing.errorJson as CommandResult['error']) ?? undefined,
        });
        continue;
      }

      const requiredPerm = COMMAND_REQUIRED_PERMISSION[cmd.type];
      if (!requiredPerm) {
        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: {
            code: 'UNSUPPORTED_COMMAND',
            message: `نوع دستور پشتیبانی نمی‌شود: ${cmd.type}`,
          },
        });
        continue;
      }

      if (!hasPermission(projCtx.role, requiredPerm, projCtx.permissionOverrides)) {
        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: {
            code: 'FORBIDDEN_PERMISSION',
            message: 'شما مجوز اجرای این دستور را ندارید.',
          },
        });
        continue;
      }

      try {
        const outcome = await db.orm.transaction(async (tx) => {
          let resultPayload: Record<string, unknown> = {};
          let changeSeq = 0;

          if (cmd.type === 'mer.create') {
            const p = CreateMerInputSchema.parse(cmd.payload);
            const r = await createMerTx(tx, actor, p);
            changeSeq = r.change_seq;
            if (!r.header)
              throw new OpsDomainError(500, 'INSERT_FAILED', 'ایجاد سند MER ناموفق بود.');
            resultPayload = { id: r.header.id, doc_no: r.header.merNo, status: r.header.status };
          } else if (cmd.type === 'daor.create') {
            const p = CreateDaorInputSchema.parse(cmd.payload);
            const r = await createDaorTx(tx, actor, p);
            changeSeq = r.change_seq;
            if (!r.header)
              throw new OpsDomainError(500, 'INSERT_FAILED', 'ایجاد سند DAOR ناموفق بود.');
            resultPayload = {
              id: r.header.id,
              doc_no: r.header.daorNo,
              status: r.header.status,
            };
          } else if (cmd.type === 'unidentified.create') {
            const p = CreateUnidentifiedInputSchema.parse(cmd.payload);
            const r = await createUnidentifiedTx(tx, actor, p);
            changeSeq = r.change_seq;
            if (!r.row)
              throw new OpsDomainError(500, 'INSERT_FAILED', 'ثبت کالای ناشناخته ناموفق بود.');
            resultPayload = { id: r.row.id, doc_no: r.row.recordNo, status: r.row.status };
          } else if (cmd.type === 'location_move.create') {
            const p = CreateLocationMoveInputSchema.parse(cmd.payload);
            const r = await createLocationMoveTx(tx, actor, p);
            changeSeq = r.change_seq;
            if (!r.header)
              throw new OpsDomainError(500, 'INSERT_FAILED', 'ایجاد سند جابه‌جایی ناموفق بود.');
            resultPayload = {
              id: r.header.id,
              doc_no: r.header.moveNo,
              status: r.header.status,
            };
          } else if (cmd.type === 'stock_count.create') {
            const p = CreateStockCountInputSchema.parse(cmd.payload);
            const r = await createStockCountTx(tx, actor, p);
            changeSeq = r.change_seq;
            if (!r.header)
              throw new OpsDomainError(500, 'INSERT_FAILED', 'ایجاد سند انبارگردانی ناموفق بود.');
            resultPayload = {
              id: r.header.id,
              doc_no: r.header.countNo,
              status: r.header.status,
            };
          } else if (cmd.type === 'purchase_request.create') {
            const p = CreatePurchaseRequestInputSchema.parse(cmd.payload);
            const r = await createPurchaseRequestTx(tx, actor, p);
            changeSeq = r.change_seq;
            if (!r.header)
              throw new OpsDomainError(500, 'INSERT_FAILED', 'ایجاد درخواست خرید ناموفق بود.');
            resultPayload = {
              id: r.header.id,
              doc_no: r.header.requestNo,
              status: r.header.status,
            };
          } else if (cmd.type === 'mr.create') {
            const p = CreateMrInputSchema.parse(cmd.payload);
            const r = await createMrTx(tx, actor, p);
            changeSeq = r.change_seq;
            if (!r.row)
              throw new OpsDomainError(500, 'INSERT_FAILED', 'ایجاد درخواست MR ناموفق بود.');
            resultPayload = { id: r.row.id, doc_no: r.row.mrNo, status: r.row.status };
          }

          await tx.insert(syncCommandReceipts).values({
            id: uuidv7(),
            projectId: projCtx.project.id,
            commandId: cmd.command_id,
            deviceId: cmd.device_id,
            userId: auth.user.id,
            commandType: cmd.type,
            status: 'applied',
            changeSeq,
            resultJson: resultPayload,
            createdAt: new Date(),
          });

          return { changeSeq, resultPayload };
        });

        results.push({
          command_id: cmd.command_id,
          status: 'applied',
          change_seq: outcome.changeSeq,
          result: outcome.resultPayload,
        });
      } catch (err) {
        const errorObj =
          err instanceof OpsDomainError
            ? { code: err.code, message: err.message }
            : { code: 'COMMAND_FAILED', message: err instanceof Error ? err.message : 'Error' };

        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: errorObj,
        });
      }
    }

    return reply.status(200).send({ results });
  });
}
