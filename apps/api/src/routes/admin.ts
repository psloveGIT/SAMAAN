import {
  ApproveUserRequestSchema,
  CreateInviteRequestSchema,
  CreateLocationInputSchema,
  CreateOrganizationInputSchema,
  CreateProjectInputSchema,
  CreateUnitInputSchema,
  CreateWarehouseInputSchema,
  canApproveRole,
  DeactivateUserRequestSchema,
  effectiveSessionLimit,
  type ModuleKey,
  mapnaToTuga,
  matchesSearch,
  normalizeCode,
  ProjectAssignmentInputSchema,
  RejectUserRequestSchema,
  resolveFeatureFlags,
  STANDARD_PLANT_UNITS,
  tugaToMapna,
  UpdateLocationInputSchema,
  UpdateMembershipRequestSchema,
  UpdateOrganizationInputSchema,
  UpdateProjectInputSchema,
  UpdateSessionPolicyRequestSchema,
  UpdateUnitInputSchema,
  UpdateWarehouseInputSchema,
  UuidSchema,
  uuidv7,
} from '@samaan/shared';
import { and, asc, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { extractRequestMeta, recordAuthAudit, serializeUser } from '../auth/audit.js';
import { getAuthContext, type SecurityGuards, sendApiError } from '../auth/context.js';
import { generateHumanCode, hmacSha256Hex } from '../auth/crypto.js';
import type { ApiConfig } from '../config.js';
import type { DbHandle } from '../db/client.js';
import {
  authEvents,
  devices,
  invites,
  locations,
  organizations,
  passwordResetCodes,
  projectMemberships,
  projects,
  registrationRequests,
  sessions,
  units,
  users,
  warehouses,
  webauthnCredentials,
} from '../db/schema.js';

export interface AdminRoutesDeps {
  db: DbHandle;
  config: ApiConfig;
  guards: SecurityGuards;
}

const RESET_CODE_TTL_MS = 24 * 60 * 60 * 1000;

function normalizeSessionPolicy(
  current: { allowMultiSession: boolean; maxActiveSessions: number },
  patch: { allow_multi_session?: boolean; max_active_sessions?: number },
): { allowMultiSession: boolean; maxActiveSessions: number } {
  let allowMulti = patch.allow_multi_session ?? current.allowMultiSession;
  let maxSessions = patch.max_active_sessions ?? current.maxActiveSessions;

  if (patch.allow_multi_session === false) {
    allowMulti = false;
    maxSessions = 1;
  } else if (patch.max_active_sessions !== undefined) {
    maxSessions = Math.max(1, Math.min(10, Math.floor(patch.max_active_sessions)));
    allowMulti = patch.allow_multi_session ?? maxSessions > 1;
    if (!allowMulti) {
      maxSessions = 1;
    }
  } else if (patch.allow_multi_session === true && maxSessions < 2) {
    maxSessions = 2;
  }

  return { allowMultiSession: allowMulti, maxActiveSessions: maxSessions };
}

export function registerAdminRoutes(app: FastifyInstance, deps: AdminRoutesDeps): void {
  const { db, config, guards } = deps;
  const ownerGuard = [guards.requireAuth({ allowPending: false }), guards.requireOwner()];

  // 1. Users list & filter
  app.get('/api/v1/admin/users', { preHandler: ownerGuard }, async (request, reply) => {
    const query = request.query as {
      status?: string;
      search?: string;
      project_id?: string;
      trusted_email_badge?: string;
    };

    const now = new Date();
    const allUsers = await db.orm.select().from(users).orderBy(desc(users.createdAt));
    const allMemberships = await db.orm
      .select({
        id: projectMemberships.id,
        userId: projectMemberships.userId,
        projectId: projectMemberships.projectId,
        projectCode: projects.code,
        projectNameFa: projects.nameFa,
        role: projectMemberships.role,
        status: projectMemberships.status,
        expiresAt: projectMemberships.expiresAt,
      })
      .from(projectMemberships)
      .innerJoin(projects, eq(projectMemberships.projectId, projects.id));

    const liveSessions = await db.orm
      .select({ userId: sessions.userId, id: sessions.id })
      .from(sessions)
      .where(and(isNull(sessions.revokedAt), gt(sessions.expiresAt, now)));

    const sessionCounts = new Map<string, number>();
    for (const s of liveSessions) {
      sessionCounts.set(s.userId, (sessionCounts.get(s.userId) ?? 0) + 1);
    }

    const membershipsByUser = new Map<string, typeof allMemberships>();
    for (const m of allMemberships) {
      const list = membershipsByUser.get(m.userId) ?? [];
      list.push(m);
      membershipsByUser.set(m.userId, list);
    }

    const filtered = allUsers.filter((u) => {
      if (query.status && u.status !== query.status) return false;
      if (query.trusted_email_badge === 'true' && !u.trustedEmailBadge) return false;
      if (query.trusted_email_badge === 'false' && u.trustedEmailBadge) return false;
      if (query.project_id) {
        const list = membershipsByUser.get(u.id) ?? [];
        if (!list.some((m) => m.projectId === query.project_id)) return false;
      }
      if (query.search && query.search.trim().length > 0) {
        const haystack = [
          u.fullNameFa,
          u.fullNameEn ?? '',
          u.mobile,
          u.email ?? '',
          u.username ?? '',
          u.organizationText ?? '',
        ].join(' ');
        if (!matchesSearch(haystack, query.search)) return false;
      }
      return true;
    });

    return reply.status(200).send({
      users: filtered.map((u) => ({
        ...serializeUser(u),
        active_session_count: sessionCounts.get(u.id) ?? 0,
        memberships: (membershipsByUser.get(u.id) ?? []).map((m) => ({
          id: m.id,
          project_id: m.projectId,
          project_code: m.projectCode,
          project_name_fa: m.projectNameFa,
          role: m.role,
          status: m.status,
          expires_at: m.expiresAt ? m.expiresAt.toISOString() : null,
        })),
      })),
    });
  });

  // 2. Pending / historical registration requests
  app.get('/api/v1/admin/registrations', { preHandler: ownerGuard }, async (request, reply) => {
    const query = request.query as { status?: string; project_id?: string };
    const rows = await db.orm
      .select({
        id: registrationRequests.id,
        userId: registrationRequests.userId,
        projectId: registrationRequests.projectId,
        inviteId: registrationRequests.inviteId,
        requestedRole: registrationRequests.requestedRole,
        jobTitle: registrationRequests.jobTitle,
        organizationText: registrationRequests.organizationText,
        status: registrationRequests.status,
        reviewNote: registrationRequests.reviewNote,
        reviewedAt: registrationRequests.reviewedAt,
        createdAt: registrationRequests.createdAt,
        fullNameFa: users.fullNameFa,
        mobile: users.mobile,
        email: users.email,
        trustedEmailBadge: users.trustedEmailBadge,
        userStatus: users.status,
        projectCode: projects.code,
        projectNameFa: projects.nameFa,
      })
      .from(registrationRequests)
      .innerJoin(users, eq(registrationRequests.userId, users.id))
      .innerJoin(projects, eq(registrationRequests.projectId, projects.id))
      .orderBy(desc(registrationRequests.createdAt));

    const filtered = rows.filter((r) => {
      if (query.status && r.status !== query.status) return false;
      if (query.project_id && r.projectId !== query.project_id) return false;
      return true;
    });

    return reply.status(200).send({
      registrations: filtered.map((r) => ({
        id: r.id,
        user_id: r.userId,
        project_id: r.projectId,
        project_code: r.projectCode,
        project_name_fa: r.projectNameFa,
        invite_id: r.inviteId,
        requested_role: r.requestedRole,
        job_title: r.jobTitle,
        organization_text: r.organizationText,
        status: r.status,
        review_note: r.reviewNote,
        reviewed_at: r.reviewedAt ? r.reviewedAt.toISOString() : null,
        created_at: r.createdAt.toISOString(),
        user: {
          full_name_fa: r.fullNameFa,
          mobile: r.mobile,
          email: r.email,
          trusted_email_badge: r.trustedEmailBadge,
          status: r.userStatus,
        },
      })),
    });
  });

  // 3. Approve user (assign projects, roles, optional max_active_sessions)
  async function approveTargetUser(
    targetUserId: string,
    body: unknown,
    actorId: string,
    sessionId: string,
    deviceId: string,
    meta: { ipAddress: string; userAgent: string },
  ): Promise<
    | {
        ok: true;
        user: ReturnType<typeof serializeUser>;
        assignments: Array<{ project_id: string; role: string }>;
      }
    | { ok: false; statusCode: number; code: string; message: string; details?: unknown }
  > {
    const parsed = ApproveUserRequestSchema.safeParse(body);
    if (!parsed.success) {
      return {
        ok: false,
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'اطلاعات تأیید کاربر نامعتبر است.',
        details: parsed.error.flatten(),
      };
    }

    const [targetUser] = await db.orm
      .select()
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!targetUser) {
      return { ok: false, statusCode: 404, code: 'USER_NOT_FOUND', message: 'کاربر یافت نشد.' };
    }

    const input = parsed.data;
    const projectIds = input.project_assignments.map((a) => a.project_id);
    const existingProjects = await db.orm
      .select({ id: projects.id })
      .from(projects)
      .where(and(inArray(projects.id, projectIds), isNull(projects.deletedAt)));

    if (existingProjects.length !== new Set(projectIds).size) {
      return {
        ok: false,
        statusCode: 404,
        code: 'PROJECT_NOT_FOUND',
        message: 'یک یا چند پروژه انتخاب‌شده یافت نشد.',
      };
    }

    for (const assignment of input.project_assignments) {
      if (!canApproveRole('owner', assignment.role)) {
        return {
          ok: false,
          statusCode: 403,
          code: 'ROLE_ESCALATION_BLOCKED',
          message: 'تخصیص نقش مالک از طریق پنل کاربری مجاز نیست.',
        };
      }
    }

    const now = new Date();
    const policy = normalizeSessionPolicy(targetUser, {
      allow_multi_session: input.allow_multi_session,
      max_active_sessions: input.max_active_sessions,
    });

    const [updatedUser] = await db.orm
      .update(users)
      .set({
        status: 'active',
        deactivatedAt: null,
        allowMultiSession: policy.allowMultiSession,
        maxActiveSessions: policy.maxActiveSessions,
        updatedAt: now,
        version: targetUser.version + 1,
      })
      .where(eq(users.id, targetUser.id))
      .returning();

    for (const assignment of input.project_assignments) {
      const expiresAt = assignment.expires_at ? new Date(assignment.expires_at) : null;
      const [existingMembership] = await db.orm
        .select()
        .from(projectMemberships)
        .where(
          and(
            eq(projectMemberships.userId, targetUser.id),
            eq(projectMemberships.projectId, assignment.project_id),
          ),
        )
        .limit(1);

      if (existingMembership) {
        await db.orm
          .update(projectMemberships)
          .set({
            role: assignment.role,
            status: 'active',
            approvedBy: actorId,
            approvedAt: now,
            rejectedReason: null,
            expiresAt,
            updatedAt: now,
            version: existingMembership.version + 1,
          })
          .where(eq(projectMemberships.id, existingMembership.id));
      } else {
        await db.orm.insert(projectMemberships).values({
          id: uuidv7(),
          userId: targetUser.id,
          projectId: assignment.project_id,
          role: assignment.role,
          requestedRole: assignment.role,
          status: 'active',
          approvedBy: actorId,
          approvedAt: now,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    await db.orm
      .update(registrationRequests)
      .set({
        status: 'approved',
        reviewedBy: actorId,
        reviewedAt: now,
        reviewNote: input.note ?? null,
        updatedAt: now,
      })
      .where(
        and(
          eq(registrationRequests.userId, targetUser.id),
          eq(registrationRequests.status, 'pending'),
        ),
      );

    await recordAuthAudit(db, {
      eventType: 'user_approved',
      actorUserId: actorId,
      targetUserId: targetUser.id,
      projectId: input.project_assignments[0]?.project_id ?? null,
      sessionId,
      deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      entityType: 'user',
      entityId: targetUser.id,
      metadata: {
        assignments: input.project_assignments,
        allow_multi_session: policy.allowMultiSession,
        max_active_sessions: policy.maxActiveSessions,
      },
    });

    return {
      ok: true,
      user: serializeUser(updatedUser ?? targetUser),
      assignments: input.project_assignments.map((a) => ({
        project_id: a.project_id,
        role: a.role,
      })),
    };
  }

  app.post(
    '/api/v1/admin/users/:id/approve',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کاربر نامعتبر است.');
      }

      const result = await approveTargetUser(
        id,
        request.body,
        auth.user.id,
        auth.session.id,
        auth.session.deviceId,
        meta,
      );
      if (!result.ok) {
        return sendApiError(reply, result.statusCode, result.code, result.message, result.details);
      }
      return reply.status(200).send({
        approved: true,
        user: result.user,
        assignments: result.assignments,
      });
    },
  );

  app.post(
    '/api/v1/admin/registrations/:id/approve',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه درخواست نامعتبر است.');
      }

      const [reqRow] = await db.orm
        .select()
        .from(registrationRequests)
        .where(eq(registrationRequests.id, id))
        .limit(1);

      if (!reqRow) {
        return sendApiError(reply, 404, 'REGISTRATION_NOT_FOUND', 'درخواست ثبت‌نام یافت نشد.');
      }

      const body =
        request.body && typeof request.body === 'object' && 'project_assignments' in request.body
          ? request.body
          : {
              project_assignments: [
                {
                  project_id: reqRow.projectId,
                  role: reqRow.requestedRole,
                },
              ],
            };

      const result = await approveTargetUser(
        reqRow.userId,
        body,
        auth.user.id,
        auth.session.id,
        auth.session.deviceId,
        meta,
      );
      if (!result.ok) {
        return sendApiError(reply, result.statusCode, result.code, result.message, result.details);
      }
      return reply.status(200).send({
        approved: true,
        user: result.user,
        assignments: result.assignments,
      });
    },
  );

  // 4. Reject user / registration request
  app.post('/api/v1/admin/users/:id/reject', { preHandler: ownerGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const meta = extractRequestMeta(request);
    const { id } = request.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کاربر نامعتبر است.');
    }

    const parsed = RejectUserRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'دلیل رد درخواست الزامی است.',
        parsed.error.flatten(),
      );
    }

    const [targetUser] = await db.orm.select().from(users).where(eq(users.id, id)).limit(1);
    if (!targetUser) {
      return sendApiError(reply, 404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
    }
    if (targetUser.isOwner) {
      return sendApiError(reply, 403, 'CANNOT_REJECT_OWNER', 'امکان رد کردن حساب مالک وجود ندارد.');
    }

    const now = new Date();
    await db.orm
      .update(users)
      .set({ status: 'rejected', updatedAt: now, version: targetUser.version + 1 })
      .where(eq(users.id, targetUser.id));

    await db.orm
      .update(projectMemberships)
      .set({ status: 'rejected', rejectedReason: parsed.data.reason, updatedAt: now })
      .where(
        and(eq(projectMemberships.userId, targetUser.id), eq(projectMemberships.status, 'pending')),
      );

    await db.orm
      .update(registrationRequests)
      .set({
        status: 'rejected',
        reviewedBy: auth.user.id,
        reviewedAt: now,
        reviewNote: parsed.data.reason,
        updatedAt: now,
      })
      .where(
        and(
          eq(registrationRequests.userId, targetUser.id),
          eq(registrationRequests.status, 'pending'),
        ),
      );

    await db.orm
      .update(sessions)
      .set({ revokedAt: now, revokedReason: 'registration_rejected' })
      .where(and(eq(sessions.userId, targetUser.id), isNull(sessions.revokedAt)));

    await recordAuthAudit(db, {
      eventType: 'user_rejected',
      actorUserId: auth.user.id,
      targetUserId: targetUser.id,
      sessionId: auth.session.id,
      deviceId: auth.session.deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      reason: parsed.data.reason,
    });

    return reply.status(200).send({ rejected: true, user_id: targetUser.id });
  });

  app.post(
    '/api/v1/admin/registrations/:id/reject',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه درخواست نامعتبر است.');
      }
      const parsed = RejectUserRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'دلیل رد درخواست الزامی است.',
          parsed.error.flatten(),
        );
      }

      const [reqRow] = await db.orm
        .select()
        .from(registrationRequests)
        .where(eq(registrationRequests.id, id))
        .limit(1);

      if (!reqRow) {
        return sendApiError(reply, 404, 'REGISTRATION_NOT_FOUND', 'درخواست یافت نشد.');
      }

      const now = new Date();
      await db.orm
        .update(registrationRequests)
        .set({
          status: 'rejected',
          reviewedBy: auth.user.id,
          reviewedAt: now,
          reviewNote: parsed.data.reason,
          updatedAt: now,
        })
        .where(eq(registrationRequests.id, reqRow.id));

      await db.orm
        .update(projectMemberships)
        .set({ status: 'rejected', rejectedReason: parsed.data.reason, updatedAt: now })
        .where(
          and(
            eq(projectMemberships.userId, reqRow.userId),
            eq(projectMemberships.projectId, reqRow.projectId),
          ),
        );

      const [targetUser] = await db.orm
        .select()
        .from(users)
        .where(eq(users.id, reqRow.userId))
        .limit(1);

      if (targetUser && targetUser.status === 'pending_approval') {
        await db.orm
          .update(users)
          .set({ status: 'rejected', updatedAt: now })
          .where(eq(users.id, targetUser.id));
        await db.orm
          .update(sessions)
          .set({ revokedAt: now, revokedReason: 'registration_rejected' })
          .where(and(eq(sessions.userId, targetUser.id), isNull(sessions.revokedAt)));
      }

      await recordAuthAudit(db, {
        eventType: 'user_rejected',
        actorUserId: auth.user.id,
        targetUserId: reqRow.userId,
        projectId: reqRow.projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        reason: parsed.data.reason,
      });

      return reply.status(200).send({ rejected: true, registration_id: reqRow.id });
    },
  );

  // 5. Update user's max_active_sessions / allow_multi_session policy (Owner-only!)
  app.patch(
    '/api/v1/admin/users/:id/session-policy',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کاربر نامعتبر است.');
      }

      const parsed = UpdateSessionPolicyRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'تنظیمات نشست هم‌زمان نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [targetUser] = await db.orm.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return sendApiError(reply, 404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
      }

      const now = new Date();
      const nextPolicy = normalizeSessionPolicy(targetUser, parsed.data);

      const [updated] = await db.orm
        .update(users)
        .set({
          allowMultiSession: nextPolicy.allowMultiSession,
          maxActiveSessions: nextPolicy.maxActiveSessions,
          updatedAt: now,
          version: targetUser.version + 1,
        })
        .where(eq(users.id, targetUser.id))
        .returning();

      // If limit decreased below current live sessions, trim oldest excess sessions cleanly
      const liveSessions = await db.orm
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, targetUser.id),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        );

      const newLimit = effectiveSessionLimit({
        allow_multi_session: nextPolicy.allowMultiSession,
        max_active_sessions: nextPolicy.maxActiveSessions,
      });

      const trimmedSessionIds: string[] = [];
      if (liveSessions.length > newLimit) {
        const excess = liveSessions.length - newLimit;
        const sortedOldest = liveSessions
          .slice()
          .sort((a, b) => a.lastSeenAt.getTime() - b.lastSeenAt.getTime());
        for (const s of sortedOldest.slice(0, excess)) {
          await db.orm
            .update(sessions)
            .set({ revokedAt: now, revokedReason: 'session_policy_reduced' })
            .where(eq(sessions.id, s.id));
          trimmedSessionIds.push(s.id);
        }
      }

      await recordAuthAudit(db, {
        eventType: 'session_policy_updated',
        actorUserId: auth.user.id,
        targetUserId: targetUser.id,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        beforeJson: {
          allow_multi_session: targetUser.allowMultiSession,
          max_active_sessions: targetUser.maxActiveSessions,
        },
        afterJson: {
          allow_multi_session: nextPolicy.allowMultiSession,
          max_active_sessions: nextPolicy.maxActiveSessions,
          trimmed_session_ids: trimmedSessionIds,
        },
      });

      return reply.status(200).send({
        user: serializeUser(updated ?? targetUser),
        effective_limit: newLimit,
        trimmed_session_ids: trimmedSessionIds,
      });
    },
  );

  // 6. Assign or update project memberships (Owner-only)
  app.post(
    '/api/v1/admin/users/:id/memberships',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کاربر نامعتبر است.');
      }

      const parsed = ProjectAssignmentInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات تخصیص پروژه نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [targetUser] = await db.orm.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return sendApiError(reply, 404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
      }

      const [proj] = await db.orm
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, parsed.data.project_id), isNull(projects.deletedAt)))
        .limit(1);
      if (!proj) {
        return sendApiError(reply, 404, 'PROJECT_NOT_FOUND', 'پروژه یافت نشد.');
      }

      const now = new Date();
      const expiresAt = parsed.data.expires_at ? new Date(parsed.data.expires_at) : null;
      const [existing] = await db.orm
        .select()
        .from(projectMemberships)
        .where(
          and(
            eq(projectMemberships.userId, targetUser.id),
            eq(projectMemberships.projectId, proj.id),
          ),
        )
        .limit(1);

      let saved: typeof projectMemberships.$inferSelect | undefined;
      if (existing) {
        [saved] = await db.orm
          .update(projectMemberships)
          .set({
            role: parsed.data.role,
            status: 'active',
            approvedBy: auth.user.id,
            approvedAt: now,
            expiresAt,
            updatedAt: now,
            version: existing.version + 1,
          })
          .where(eq(projectMemberships.id, existing.id))
          .returning();
      } else {
        [saved] = await db.orm
          .insert(projectMemberships)
          .values({
            id: uuidv7(),
            userId: targetUser.id,
            projectId: proj.id,
            role: parsed.data.role,
            requestedRole: parsed.data.role,
            status: 'active',
            approvedBy: auth.user.id,
            approvedAt: now,
            expiresAt,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
      }

      await recordAuthAudit(db, {
        eventType: 'membership_updated',
        actorUserId: auth.user.id,
        targetUserId: targetUser.id,
        projectId: proj.id,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        afterJson: { role: parsed.data.role, status: 'active' },
      });

      return reply.status(200).send({ membership: saved });
    },
  );

  app.patch('/api/v1/admin/memberships/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const meta = extractRequestMeta(request);
    const { id } = request.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendApiError(reply, 400, 'INVALID_ID', 'شناسه عضویت نامعتبر است.');
    }

    const parsed = UpdateMembershipRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات ویرایش عضویت نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const [existing] = await db.orm
      .select()
      .from(projectMemberships)
      .where(eq(projectMemberships.id, id))
      .limit(1);

    if (!existing) {
      return sendApiError(reply, 404, 'MEMBERSHIP_NOT_FOUND', 'عضویت مورد نظر یافت نشد.');
    }

    const now = new Date();
    const [updated] = await db.orm
      .update(projectMemberships)
      .set({
        role: parsed.data.role ?? existing.role,
        status: parsed.data.status ?? existing.status,
        expiresAt:
          parsed.data.expires_at !== undefined
            ? parsed.data.expires_at
              ? new Date(parsed.data.expires_at)
              : null
            : existing.expiresAt,
        updatedAt: now,
        version: existing.version + 1,
      })
      .where(eq(projectMemberships.id, existing.id))
      .returning();

    await recordAuthAudit(db, {
      eventType: 'membership_updated',
      actorUserId: auth.user.id,
      targetUserId: existing.userId,
      projectId: existing.projectId,
      sessionId: auth.session.id,
      deviceId: auth.session.deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      beforeJson: { role: existing.role, status: existing.status },
      afterJson: {
        role: updated?.role ?? existing.role,
        status: updated?.status ?? existing.status,
      },
    });

    return reply.status(200).send({ membership: updated });
  });

  // 7. Soft-deactivate / suspend user (NEVER hard-deletes; IMMEDIATELY revokes ALL sessions & PINs)
  async function handleSoftDeactivate(
    userId: string,
    body: unknown,
    actorId: string,
    sessionId: string,
    deviceId: string,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const parsed = DeactivateUserRequestSchema.safeParse(body ?? {});
    const reason = parsed.success
      ? (parsed.data.reason ?? 'admin_deactivated')
      : 'admin_deactivated';

    const [targetUser] = await db.orm.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!targetUser) {
      return {
        ok: false as const,
        statusCode: 404,
        code: 'USER_NOT_FOUND',
        message: 'کاربر یافت نشد.',
      };
    }
    if (targetUser.id === actorId || targetUser.isOwner) {
      return {
        ok: false as const,
        statusCode: 403,
        code: 'CANNOT_DEACTIVATE_OWNER',
        message: 'امکان غیرفعال کردن حساب مالک سامانه وجود ندارد.',
      };
    }

    const now = new Date();
    const activeSessions = await db.orm
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.userId, targetUser.id), isNull(sessions.revokedAt)));

    const [updatedUser] = await db.orm
      .update(users)
      .set({
        status: 'suspended',
        deactivatedAt: now,
        updatedAt: now,
        version: targetUser.version + 1,
      })
      .where(eq(users.id, targetUser.id))
      .returning();

    // Immediately revoke EVERY active session, device PIN, and WebAuthn passkey
    await db.orm
      .update(sessions)
      .set({ revokedAt: now, revokedReason: 'user_deactivated' })
      .where(and(eq(sessions.userId, targetUser.id), isNull(sessions.revokedAt)));

    await db.orm
      .update(devices)
      .set({ pinHash: null, pinExpiresAt: null, revokedAt: now })
      .where(eq(devices.userId, targetUser.id));

    await db.orm
      .update(webauthnCredentials)
      .set({ revokedAt: now })
      .where(
        and(eq(webauthnCredentials.userId, targetUser.id), isNull(webauthnCredentials.revokedAt)),
      );

    await recordAuthAudit(db, {
      eventType: 'user_deactivated',
      actorUserId: actorId,
      targetUserId: targetUser.id,
      sessionId,
      deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      reason,
      metadata: { revoked_sessions_count: activeSessions.length },
    });

    return {
      ok: true as const,
      user: serializeUser(updatedUser ?? targetUser),
      revoked_sessions_count: activeSessions.length,
    };
  }

  for (const path of ['/api/v1/admin/users/:id/deactivate', '/api/v1/admin/users/:id/suspend']) {
    app.post(path, { preHandler: ownerGuard }, async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کاربر نامعتبر است.');
      }

      const res = await handleSoftDeactivate(
        id,
        request.body,
        auth.user.id,
        auth.session.id,
        auth.session.deviceId,
        meta,
      );
      if (!res.ok) {
        return sendApiError(reply, res.statusCode, res.code, res.message);
      }

      return reply.status(200).send({
        deactivated: true,
        user: res.user,
        revoked_sessions_count: res.revoked_sessions_count,
      });
    });
  }

  app.post(
    '/api/v1/admin/users/:id/reactivate',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کاربر نامعتبر است.');
      }

      const [targetUser] = await db.orm.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return sendApiError(reply, 404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
      }

      const now = new Date();
      const [updated] = await db.orm
        .update(users)
        .set({
          status: 'active',
          deactivatedAt: null,
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: now,
          version: targetUser.version + 1,
        })
        .where(eq(users.id, targetUser.id))
        .returning();

      await recordAuthAudit(db, {
        eventType: 'user_reactivated',
        actorUserId: auth.user.id,
        targetUserId: targetUser.id,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      return reply
        .status(200)
        .send({ reactivated: true, user: serializeUser(updated ?? targetUser) });
    },
  );

  // 8. Issue one-time 8-char password reset code (docs/10, valid 24h, shown once)
  app.post(
    '/api/v1/admin/users/:id/reset-code',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کاربر نامعتبر است.');
      }

      const [targetUser] = await db.orm.select().from(users).where(eq(users.id, id)).limit(1);
      if (!targetUser) {
        return sendApiError(reply, 404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + RESET_CODE_TTL_MS);
      const plainCode = generateHumanCode(8);
      const codeHash = hmacSha256Hex(config.authSecret, `reset:${targetUser.id}:${plainCode}`);

      await db.orm
        .update(passwordResetCodes)
        .set({ consumedAt: now })
        .where(
          and(eq(passwordResetCodes.userId, targetUser.id), isNull(passwordResetCodes.consumedAt)),
        );

      await db.orm.insert(passwordResetCodes).values({
        id: uuidv7(),
        userId: targetUser.id,
        codeHash,
        issuedBy: auth.user.id,
        expiresAt,
        createdAt: now,
      });

      await db.orm
        .update(users)
        .set({ mustChangePassword: true, updatedAt: now })
        .where(eq(users.id, targetUser.id));

      await recordAuthAudit(db, {
        eventType: 'password_reset_code_issued',
        actorUserId: auth.user.id,
        targetUserId: targetUser.id,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      return reply.status(201).send({
        user_id: targetUser.id,
        reset_code: plainCode,
        expires_at: expiresAt.toISOString(),
      });
    },
  );

  // 9. Organizations (Employers) CRUD
  app.get('/api/v1/admin/organizations', { preHandler: ownerGuard }, async (_request, reply) => {
    const rows = await db.orm
      .select()
      .from(organizations)
      .where(isNull(organizations.deletedAt))
      .orderBy(asc(organizations.code));
    return reply.status(200).send({ organizations: rows });
  });

  app.post('/api/v1/admin/organizations', { preHandler: ownerGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const meta = extractRequestMeta(request);
    const parsed = CreateOrganizationInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات سازمان نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const codeNorm = normalizeCode(parsed.data.code);
    const [dup] = await db.orm
      .select()
      .from(organizations)
      .where(eq(organizations.codeNorm, codeNorm))
      .limit(1);

    if (dup && !dup.deletedAt) {
      return sendApiError(
        reply,
        409,
        'ORG_CODE_EXISTS',
        `کد سازمان «${parsed.data.code.trim().toUpperCase()}» قبلاً ثبت شده است.`,
      );
    }

    const now = new Date();
    const [created] = dup
      ? await db.orm
          .update(organizations)
          .set({
            code: parsed.data.code.trim().toUpperCase(),
            nameFa: parsed.data.name_fa.trim(),
            nameEn: parsed.data.name_en.trim(),
            logoFileId: parsed.data.logo_file_id ?? null,
            deletedAt: null,
            updatedAt: now,
            updatedBy: auth.user.id,
            version: dup.version + 1,
          })
          .where(eq(organizations.id, dup.id))
          .returning()
      : await db.orm
          .insert(organizations)
          .values({
            id: uuidv7(),
            code: parsed.data.code.trim().toUpperCase(),
            codeNorm,
            nameFa: parsed.data.name_fa.trim(),
            nameEn: parsed.data.name_en.trim(),
            logoFileId: parsed.data.logo_file_id ?? null,
            createdAt: now,
            createdBy: auth.user.id,
            updatedAt: now,
            updatedBy: auth.user.id,
          })
          .returning();

    await recordAuthAudit(db, {
      eventType: 'organization_mutated',
      actorUserId: auth.user.id,
      sessionId: auth.session.id,
      deviceId: auth.session.deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      entityType: 'organization',
      entityId: created?.id ?? null,
      metadata: { action: dup ? 'reactivate' : 'create', code: parsed.data.code },
    });

    return reply.status(201).send({ organization: created });
  });

  app.patch(
    '/api/v1/admin/organizations/:id',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه سازمان نامعتبر است.');
      }

      const parsed = UpdateOrganizationInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش سازمان نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(organizations)
        .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'ORGANIZATION_NOT_FOUND', 'سازمان یافت نشد.');
      }

      const nextCode = parsed.data.code ? parsed.data.code.trim().toUpperCase() : existing.code;
      const nextCodeNorm = parsed.data.code ? normalizeCode(parsed.data.code) : existing.codeNorm;
      if (nextCodeNorm !== existing.codeNorm) {
        const [dup] = await db.orm
          .select()
          .from(organizations)
          .where(eq(organizations.codeNorm, nextCodeNorm))
          .limit(1);
        if (dup && dup.id !== existing.id) {
          if (!dup.deletedAt) {
            return sendApiError(
              reply,
              409,
              'ORG_CODE_EXISTS',
              `کد سازمان «${nextCode}» قبلاً ثبت شده است.`,
            );
          }
          await db.orm
            .update(organizations)
            .set({ codeNorm: `${dup.codeNorm}__del_${dup.id.slice(0, 8)}` })
            .where(eq(organizations.id, dup.id));
        }
      }

      const now = new Date();
      const [updated] = await db.orm
        .update(organizations)
        .set({
          code: nextCode,
          codeNorm: nextCodeNorm,
          nameFa: parsed.data.name_fa ? parsed.data.name_fa.trim() : existing.nameFa,
          nameEn: parsed.data.name_en ? parsed.data.name_en.trim() : existing.nameEn,
          logoFileId:
            parsed.data.logo_file_id !== undefined ? parsed.data.logo_file_id : existing.logoFileId,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(organizations.id, existing.id))
        .returning();

      await recordAuthAudit(db, {
        eventType: 'organization_mutated',
        actorUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'organization',
        entityId: existing.id,
        metadata: { action: 'update', code: nextCode },
      });

      return reply.status(200).send({ organization: updated });
    },
  );

  // 10. Projects & Units CRUD (Owner-only)
  app.get('/api/v1/admin/projects', { preHandler: ownerGuard }, async (_request, reply) => {
    const rows = await db.orm
      .select({
        id: projects.id,
        organizationId: projects.organizationId,
        organizationCode: organizations.code,
        organizationNameFa: organizations.nameFa,
        code: projects.code,
        nameFa: projects.nameFa,
        nameEn: projects.nameEn,
        status: projects.status,
        registrationMode: projects.registrationMode,
        trustedEmailDomains: projects.trustedEmailDomains,
        featureFlags: projects.featureFlags,
        createdAt: projects.createdAt,
      })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .where(isNull(projects.deletedAt))
      .orderBy(asc(projects.code));

    return reply.status(200).send({ projects: rows });
  });

  app.post('/api/v1/admin/projects', { preHandler: ownerGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const meta = extractRequestMeta(request);
    const parsed = CreateProjectInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات پروژه نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const [org] = await db.orm
      .select({ id: organizations.id })
      .from(organizations)
      .where(
        and(eq(organizations.id, parsed.data.organization_id), isNull(organizations.deletedAt)),
      )
      .limit(1);

    if (!org) {
      return sendApiError(reply, 404, 'ORGANIZATION_NOT_FOUND', 'سازمان مجری یافت نشد.');
    }

    const codeNorm = normalizeCode(parsed.data.code);
    const [dup] = await db.orm
      .select({ id: projects.id, deletedAt: projects.deletedAt })
      .from(projects)
      .where(and(eq(projects.organizationId, org.id), eq(projects.codeNorm, codeNorm)))
      .limit(1);

    if (dup && !dup.deletedAt) {
      return sendApiError(
        reply,
        409,
        'PROJECT_CODE_EXISTS',
        `کد پروژه «${parsed.data.code.trim().toUpperCase()}» قبلاً در این سازمان ثبت شده است.`,
      );
    }

    const now = new Date();
    const projectId = uuidv7();
    const resolvedFlags = resolveFeatureFlags(
      'standard',
      parsed.data.feature_flags as Partial<Record<ModuleKey, boolean>>,
    );

    const [created] = await db.orm
      .insert(projects)
      .values({
        id: projectId,
        organizationId: org.id,
        code: parsed.data.code,
        codeNorm,
        nameFa: parsed.data.name_fa,
        nameEn: parsed.data.name_en,
        status: parsed.data.status,
        registrationMode: parsed.data.registration_mode,
        trustedEmailDomains: parsed.data.trusted_email_domains,
        settings: parsed.data.settings,
        featureFlags: resolvedFlags,
        procurementLimits: parsed.data.procurement_limits,
        geoLat: parsed.data.geo_lat ?? null,
        geoLon: parsed.data.geo_lon ?? null,
        createdAt: now,
        createdBy: auth.user.id,
        updatedAt: now,
        updatedBy: auth.user.id,
      })
      .returning();

    // Grant creating Owner an active `owner` membership on the new project
    await db.orm.insert(projectMemberships).values({
      id: uuidv7(),
      userId: auth.user.id,
      projectId,
      role: 'owner',
      requestedRole: 'owner',
      status: 'active',
      approvedBy: auth.user.id,
      approvedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    if (parsed.data.seed_standard_units) {
      for (const u of STANDARD_PLANT_UNITS) {
        await db.orm.insert(units).values({
          id: uuidv7(),
          projectId,
          code: u.code,
          codeNorm: normalizeCode(u.code),
          nameFa: u.name_fa,
          nameEn: u.name_en,
          sortOrder: u.sort_order,
          createdAt: now,
          createdBy: auth.user.id,
          updatedAt: now,
          updatedBy: auth.user.id,
        });
      }
    }

    await recordAuthAudit(db, {
      eventType: 'project_mutated',
      actorUserId: auth.user.id,
      projectId,
      sessionId: auth.session.id,
      deviceId: auth.session.deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      entityType: 'project',
      entityId: projectId,
      metadata: { action: 'create', code: parsed.data.code },
    });

    return reply.status(201).send({ project: created });
  });

  app.patch('/api/v1/admin/projects/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const meta = extractRequestMeta(request);
    const { id } = request.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendApiError(reply, 400, 'INVALID_ID', 'شناسه پروژه نامعتبر است.');
    }

    const parsed = UpdateProjectInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات ویرایش پروژه نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const [existing] = await db.orm
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
      .limit(1);

    if (!existing) {
      return sendApiError(reply, 404, 'PROJECT_NOT_FOUND', 'پروژه یافت نشد.');
    }

    const nextCode = parsed.data.code ? parsed.data.code.trim().toUpperCase() : existing.code;
    const nextCodeNorm = parsed.data.code ? normalizeCode(parsed.data.code) : existing.codeNorm;
    if (nextCodeNorm !== existing.codeNorm) {
      const [dup] = await db.orm
        .select()
        .from(projects)
        .where(
          and(
            eq(projects.organizationId, existing.organizationId),
            eq(projects.codeNorm, nextCodeNorm),
          ),
        )
        .limit(1);
      if (dup && dup.id !== existing.id) {
        if (!dup.deletedAt) {
          return sendApiError(
            reply,
            409,
            'PROJECT_CODE_EXISTS',
            `کد پروژه «${nextCode}» قبلاً در این سازمان ثبت شده است.`,
          );
        }
        await db.orm
          .update(projects)
          .set({ codeNorm: `${dup.codeNorm}__del_${dup.id.slice(0, 8)}` })
          .where(eq(projects.id, dup.id));
      }
    }

    const now = new Date();
    const [updated] = await db.orm
      .update(projects)
      .set({
        code: nextCode,
        codeNorm: nextCodeNorm,
        nameFa: parsed.data.name_fa ? parsed.data.name_fa.trim() : existing.nameFa,
        nameEn: parsed.data.name_en ? parsed.data.name_en.trim() : existing.nameEn,
        status: parsed.data.status ?? existing.status,
        registrationMode: parsed.data.registration_mode ?? existing.registrationMode,
        trustedEmailDomains: parsed.data.trusted_email_domains ?? existing.trustedEmailDomains,
        settings: parsed.data.settings ?? existing.settings,
        featureFlags: parsed.data.feature_flags
          ? resolveFeatureFlags(
              'standard',
              parsed.data.feature_flags as Partial<Record<ModuleKey, boolean>>,
            )
          : existing.featureFlags,
        procurementLimits: parsed.data.procurement_limits ?? existing.procurementLimits,
        geoLat: parsed.data.geo_lat !== undefined ? parsed.data.geo_lat : existing.geoLat,
        geoLon: parsed.data.geo_lon !== undefined ? parsed.data.geo_lon : existing.geoLon,
        updatedAt: now,
        updatedBy: auth.user.id,
        version: existing.version + 1,
      })
      .where(eq(projects.id, existing.id))
      .returning();

    await recordAuthAudit(db, {
      eventType: 'project_mutated',
      actorUserId: auth.user.id,
      projectId: existing.id,
      sessionId: auth.session.id,
      deviceId: auth.session.deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      entityType: 'project',
      entityId: existing.id,
      metadata: { action: 'update', code: nextCode, status: updated?.status },
    });

    return reply.status(200).send({ project: updated });
  });

  app.get(
    '/api/v1/admin/projects/:projectId/units',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      if (!UuidSchema.safeParse(projectId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه پروژه نامعتبر است.');
      }
      const rows = await db.orm
        .select()
        .from(units)
        .where(and(eq(units.projectId, projectId), isNull(units.deletedAt)))
        .orderBy(asc(units.sortOrder), asc(units.code));

      return reply.status(200).send({ units: rows });
    },
  );

  app.post(
    '/api/v1/admin/projects/:projectId/units',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId } = request.params as { projectId: string };
      if (!UuidSchema.safeParse(projectId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه پروژه نامعتبر است.');
      }
      const parsed = CreateUnitInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات واحد نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const cleanCode = parsed.data.code.trim().toUpperCase();
      const codeNorm = normalizeCode(cleanCode);
      const [existing] = await db.orm
        .select()
        .from(units)
        .where(and(eq(units.projectId, projectId), eq(units.codeNorm, codeNorm)))
        .limit(1);

      if (existing && !existing.deletedAt) {
        return sendApiError(
          reply,
          409,
          'UNIT_CODE_EXISTS',
          `کد واحد «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
        );
      }

      const now = new Date();
      const [saved] = existing
        ? await db.orm
            .update(units)
            .set({
              code: cleanCode,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              sortOrder: parsed.data.sort_order,
              deletedAt: null,
              updatedAt: now,
              updatedBy: auth.user.id,
              version: existing.version + 1,
            })
            .where(eq(units.id, existing.id))
            .returning()
        : await db.orm
            .insert(units)
            .values({
              id: uuidv7(),
              projectId,
              code: cleanCode,
              codeNorm,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              sortOrder: parsed.data.sort_order,
              createdAt: now,
              createdBy: auth.user.id,
              updatedAt: now,
              updatedBy: auth.user.id,
            })
            .returning();

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'unit',
        entityId: saved?.id ?? null,
        metadata: { action: existing ? 'reactivate' : 'create', code: cleanCode },
      });

      return reply.status(201).send({ unit: saved, reactivated: Boolean(existing) });
    },
  );

  app.patch(
    '/api/v1/admin/projects/:projectId/units/:unitId',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId, unitId } = request.params as { projectId: string; unitId: string };
      if (!UuidSchema.safeParse(projectId).success || !UuidSchema.safeParse(unitId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه نامعتبر است.');
      }
      const parsed = UpdateUnitInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش واحد نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(units)
        .where(and(eq(units.id, unitId), eq(units.projectId, projectId), isNull(units.deletedAt)))
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'UNIT_NOT_FOUND', 'واحد یافت نشد.');
      }

      const nextCode = parsed.data.code ? parsed.data.code.trim().toUpperCase() : existing.code;
      const nextCodeNorm = parsed.data.code ? normalizeCode(nextCode) : existing.codeNorm;
      if (nextCodeNorm !== existing.codeNorm) {
        const [dup] = await db.orm
          .select()
          .from(units)
          .where(and(eq(units.projectId, projectId), eq(units.codeNorm, nextCodeNorm)))
          .limit(1);
        if (dup && dup.id !== existing.id) {
          if (!dup.deletedAt) {
            return sendApiError(
              reply,
              409,
              'UNIT_CODE_EXISTS',
              `کد واحد «${nextCode}» قبلاً در این پروژه ثبت شده است.`,
            );
          }
          await db.orm
            .update(units)
            .set({ codeNorm: `${dup.codeNorm}__del_${dup.id.slice(0, 8)}` })
            .where(eq(units.id, dup.id));
        }
      }

      const now = new Date();
      const [updated] = await db.orm
        .update(units)
        .set({
          code: nextCode,
          codeNorm: nextCodeNorm,
          nameFa: parsed.data.name_fa ? parsed.data.name_fa.trim() : existing.nameFa,
          nameEn: parsed.data.name_en ? parsed.data.name_en.trim() : existing.nameEn,
          sortOrder: parsed.data.sort_order ?? existing.sortOrder,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(units.id, existing.id))
        .returning();

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'unit',
        entityId: existing.id,
        metadata: { action: 'update', code: nextCode },
      });

      return reply.status(200).send({ unit: updated });
    },
  );

  app.delete(
    '/api/v1/admin/projects/:projectId/units/:unitId',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId, unitId } = request.params as { projectId: string; unitId: string };
      if (!UuidSchema.safeParse(projectId).success || !UuidSchema.safeParse(unitId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه نامعتبر است.');
      }

      const now = new Date();
      const [existing] = await db.orm
        .select({ id: units.id, code: units.code })
        .from(units)
        .where(and(eq(units.id, unitId), eq(units.projectId, projectId), isNull(units.deletedAt)))
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'UNIT_NOT_FOUND', 'واحد یافت نشد.');
      }

      await db.orm
        .update(units)
        .set({ deletedAt: now, updatedAt: now, updatedBy: auth.user.id })
        .where(eq(units.id, existing.id));

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'unit',
        entityId: existing.id,
        metadata: { action: 'delete', code: existing.code },
      });

      return reply.status(200).send({ deleted: true, unit_id: existing.id });
    },
  );

  // 10b. Admin Warehouses / Zones & Storage Locations CRUD (Owner-only across any project)
  app.get(
    '/api/v1/admin/projects/:projectId/warehouses',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      if (!UuidSchema.safeParse(projectId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه پروژه نامعتبر است.');
      }
      const rows = await db.orm
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.projectId, projectId), isNull(warehouses.deletedAt)))
        .orderBy(asc(warehouses.code));
      return reply.status(200).send({ warehouses: rows });
    },
  );

  app.post(
    '/api/v1/admin/projects/:projectId/warehouses',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId } = request.params as { projectId: string };
      if (!UuidSchema.safeParse(projectId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه پروژه نامعتبر است.');
      }
      const parsed = CreateWarehouseInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات زون / انبار نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const cleanCode = parsed.data.code.trim().toUpperCase();
      const codeNorm = normalizeCode(cleanCode);
      const [existing] = await db.orm
        .select()
        .from(warehouses)
        .where(and(eq(warehouses.projectId, projectId), eq(warehouses.codeNorm, codeNorm)))
        .limit(1);

      if (existing && !existing.deletedAt) {
        return sendApiError(
          reply,
          409,
          'WAREHOUSE_CODE_EXISTS',
          `کد زون / انبار «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
        );
      }

      const now = new Date();
      const [saved] = existing
        ? await db.orm
            .update(warehouses)
            .set({
              code: cleanCode,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              type: parsed.data.type,
              deletedAt: null,
              updatedAt: now,
              updatedBy: auth.user.id,
              version: existing.version + 1,
            })
            .where(eq(warehouses.id, existing.id))
            .returning()
        : await db.orm
            .insert(warehouses)
            .values({
              id: uuidv7(),
              projectId,
              code: cleanCode,
              codeNorm,
              nameFa: parsed.data.name_fa.trim(),
              nameEn: parsed.data.name_en.trim() || cleanCode,
              type: parsed.data.type,
              createdAt: now,
              createdBy: auth.user.id,
              updatedAt: now,
              updatedBy: auth.user.id,
            })
            .returning();

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'warehouse',
        entityId: saved?.id ?? null,
        metadata: { action: existing ? 'reactivate' : 'create', code: cleanCode },
      });

      return reply.status(201).send({ warehouse: saved, reactivated: Boolean(existing) });
    },
  );

  app.patch(
    '/api/v1/admin/projects/:projectId/warehouses/:warehouseId',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId, warehouseId } = request.params as {
        projectId: string;
        warehouseId: string;
      };
      if (!UuidSchema.safeParse(projectId).success || !UuidSchema.safeParse(warehouseId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه نامعتبر است.');
      }
      const parsed = UpdateWarehouseInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش زون / انبار نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(warehouses)
        .where(
          and(
            eq(warehouses.id, warehouseId),
            eq(warehouses.projectId, projectId),
            isNull(warehouses.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'WAREHOUSE_NOT_FOUND', 'زون / انبار یافت نشد.');
      }

      const nextCode = parsed.data.code ? parsed.data.code.trim().toUpperCase() : existing.code;
      const nextCodeNorm = parsed.data.code ? normalizeCode(nextCode) : existing.codeNorm;
      if (nextCodeNorm !== existing.codeNorm) {
        const [dup] = await db.orm
          .select()
          .from(warehouses)
          .where(and(eq(warehouses.projectId, projectId), eq(warehouses.codeNorm, nextCodeNorm)))
          .limit(1);
        if (dup && dup.id !== existing.id) {
          if (!dup.deletedAt) {
            return sendApiError(
              reply,
              409,
              'WAREHOUSE_CODE_EXISTS',
              `کد زون / انبار «${nextCode}» قبلاً در این پروژه ثبت شده است.`,
            );
          }
          await db.orm
            .update(warehouses)
            .set({ codeNorm: `${dup.codeNorm}__del_${dup.id.slice(0, 8)}` })
            .where(eq(warehouses.id, dup.id));
        }
      }

      const now = new Date();
      const [updated] = await db.orm
        .update(warehouses)
        .set({
          code: nextCode,
          codeNorm: nextCodeNorm,
          nameFa: parsed.data.name_fa ? parsed.data.name_fa.trim() : existing.nameFa,
          nameEn: parsed.data.name_en ? parsed.data.name_en.trim() : existing.nameEn,
          type: parsed.data.type ?? existing.type,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(warehouses.id, existing.id))
        .returning();

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'warehouse',
        entityId: existing.id,
        metadata: { action: 'update', code: nextCode },
      });

      return reply.status(200).send({ warehouse: updated });
    },
  );

  app.delete(
    '/api/v1/admin/projects/:projectId/warehouses/:warehouseId',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId, warehouseId } = request.params as {
        projectId: string;
        warehouseId: string;
      };
      if (!UuidSchema.safeParse(projectId).success || !UuidSchema.safeParse(warehouseId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه نامعتبر است.');
      }

      const [existing] = await db.orm
        .select({ id: warehouses.id, code: warehouses.code })
        .from(warehouses)
        .where(
          and(
            eq(warehouses.id, warehouseId),
            eq(warehouses.projectId, projectId),
            isNull(warehouses.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'WAREHOUSE_NOT_FOUND', 'زون / انبار یافت نشد.');
      }

      const now = new Date();
      await db.orm
        .update(warehouses)
        .set({ deletedAt: now, updatedAt: now, updatedBy: auth.user.id })
        .where(eq(warehouses.id, existing.id));
      await db.orm
        .update(locations)
        .set({ deletedAt: now, updatedAt: now, updatedBy: auth.user.id })
        .where(and(eq(locations.warehouseId, existing.id), isNull(locations.deletedAt)));

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'warehouse',
        entityId: existing.id,
        metadata: { action: 'delete', code: existing.code },
      });

      return reply.status(200).send({ deleted: true, warehouse_id: existing.id });
    },
  );

  app.get(
    '/api/v1/admin/projects/:projectId/locations',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const { projectId } = request.params as { projectId: string };
      if (!UuidSchema.safeParse(projectId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه پروژه نامعتبر است.');
      }
      const rows = await db.orm
        .select()
        .from(locations)
        .where(and(eq(locations.projectId, projectId), isNull(locations.deletedAt)))
        .orderBy(asc(locations.code));
      return reply.status(200).send({ locations: rows });
    },
  );

  app.post(
    '/api/v1/admin/projects/:projectId/locations',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId } = request.params as { projectId: string };
      if (!UuidSchema.safeParse(projectId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه پروژه نامعتبر است.');
      }
      const parsed = CreateLocationInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات لوکیشن نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [wh] = await db.orm
        .select({ id: warehouses.id })
        .from(warehouses)
        .where(
          and(
            eq(warehouses.id, parsed.data.warehouse_id),
            eq(warehouses.projectId, projectId),
            isNull(warehouses.deletedAt),
          ),
        )
        .limit(1);

      if (!wh) {
        return sendApiError(
          reply,
          404,
          'WAREHOUSE_NOT_FOUND',
          'زون / انبار انتخاب‌شده در این پروژه یافت نشد.',
        );
      }

      const cleanCode = parsed.data.code.trim().toUpperCase();
      const codeNorm = normalizeCode(cleanCode);
      const [existing] = await db.orm
        .select()
        .from(locations)
        .where(and(eq(locations.projectId, projectId), eq(locations.codeNorm, codeNorm)))
        .limit(1);

      if (existing && !existing.deletedAt) {
        return sendApiError(
          reply,
          409,
          'LOCATION_CODE_EXISTS',
          `کد لوکیشن «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
        );
      }

      const now = new Date();
      const [saved] = existing
        ? await db.orm
            .update(locations)
            .set({
              warehouseId: parsed.data.warehouse_id,
              parentId: parsed.data.parent_id ?? null,
              code: cleanCode,
              levelLabel: parsed.data.level_label ?? null,
              storageClassMapna: parsed.data.storage_class_mapna,
              storageClassTuga: parsed.data.storage_class_tuga,
              capacityNotes: parsed.data.capacity_notes ?? null,
              active: parsed.data.active,
              deletedAt: null,
              updatedAt: now,
              updatedBy: auth.user.id,
              version: existing.version + 1,
            })
            .where(eq(locations.id, existing.id))
            .returning()
        : await db.orm
            .insert(locations)
            .values({
              id: uuidv7(),
              projectId,
              warehouseId: parsed.data.warehouse_id,
              parentId: parsed.data.parent_id ?? null,
              code: cleanCode,
              codeNorm,
              levelLabel: parsed.data.level_label ?? null,
              storageClassMapna: parsed.data.storage_class_mapna,
              storageClassTuga: parsed.data.storage_class_tuga,
              capacityNotes: parsed.data.capacity_notes ?? null,
              active: parsed.data.active,
              createdAt: now,
              createdBy: auth.user.id,
              updatedAt: now,
              updatedBy: auth.user.id,
            })
            .returning();

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'location',
        entityId: saved?.id ?? null,
        metadata: { action: existing ? 'reactivate' : 'create', code: cleanCode },
      });

      return reply.status(201).send({ location: saved, reactivated: Boolean(existing) });
    },
  );

  app.patch(
    '/api/v1/admin/projects/:projectId/locations/:locationId',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId, locationId } = request.params as {
        projectId: string;
        locationId: string;
      };
      if (!UuidSchema.safeParse(projectId).success || !UuidSchema.safeParse(locationId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه نامعتبر است.');
      }
      const parsed = UpdateLocationInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات ویرایش لوکیشن نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const [existing] = await db.orm
        .select()
        .from(locations)
        .where(
          and(
            eq(locations.id, locationId),
            eq(locations.projectId, projectId),
            isNull(locations.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'LOCATION_NOT_FOUND', 'لوکیشن یافت نشد.');
      }

      const nextCode = parsed.data.code ? parsed.data.code.trim().toUpperCase() : existing.code;
      const nextCodeNorm = parsed.data.code ? normalizeCode(nextCode) : existing.codeNorm;
      if (nextCodeNorm !== existing.codeNorm) {
        const [dup] = await db.orm
          .select()
          .from(locations)
          .where(and(eq(locations.projectId, projectId), eq(locations.codeNorm, nextCodeNorm)))
          .limit(1);
        if (dup && dup.id !== existing.id) {
          if (!dup.deletedAt) {
            return sendApiError(
              reply,
              409,
              'LOCATION_CODE_EXISTS',
              `کد لوکیشن «${nextCode}» قبلاً در این پروژه ثبت شده است.`,
            );
          }
          await db.orm
            .update(locations)
            .set({ codeNorm: `${dup.codeNorm}__del_${dup.id.slice(0, 8)}` })
            .where(eq(locations.id, dup.id));
        }
      }

      const nextMapna =
        parsed.data.storage_class_mapna ??
        (parsed.data.storage_class_tuga
          ? tugaToMapna(parsed.data.storage_class_tuga)
          : existing.storageClassMapna);
      const nextTuga =
        parsed.data.storage_class_tuga ??
        (parsed.data.storage_class_mapna
          ? mapnaToTuga(parsed.data.storage_class_mapna)
          : existing.storageClassTuga);

      const now = new Date();
      const [updated] = await db.orm
        .update(locations)
        .set({
          warehouseId: parsed.data.warehouse_id ?? existing.warehouseId,
          parentId: parsed.data.parent_id !== undefined ? parsed.data.parent_id : existing.parentId,
          code: nextCode,
          codeNorm: nextCodeNorm,
          levelLabel:
            parsed.data.level_label !== undefined ? parsed.data.level_label : existing.levelLabel,
          storageClassMapna: nextMapna,
          storageClassTuga: nextTuga,
          capacityNotes:
            parsed.data.capacity_notes !== undefined
              ? parsed.data.capacity_notes
              : existing.capacityNotes,
          active: parsed.data.active ?? existing.active,
          updatedAt: now,
          updatedBy: auth.user.id,
          version: existing.version + 1,
        })
        .where(eq(locations.id, existing.id))
        .returning();

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'location',
        entityId: existing.id,
        metadata: { action: 'update', code: nextCode },
      });

      return reply.status(200).send({ location: updated });
    },
  );

  app.delete(
    '/api/v1/admin/projects/:projectId/locations/:locationId',
    { preHandler: ownerGuard },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { projectId, locationId } = request.params as {
        projectId: string;
        locationId: string;
      };
      if (!UuidSchema.safeParse(projectId).success || !UuidSchema.safeParse(locationId).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه نامعتبر است.');
      }

      const [existing] = await db.orm
        .select({ id: locations.id, code: locations.code })
        .from(locations)
        .where(
          and(
            eq(locations.id, locationId),
            eq(locations.projectId, projectId),
            isNull(locations.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'LOCATION_NOT_FOUND', 'لوکیشن یافت نشد.');
      }

      const now = new Date();
      await db.orm
        .update(locations)
        .set({ deletedAt: now, updatedAt: now, updatedBy: auth.user.id })
        .where(eq(locations.id, existing.id));

      await recordAuthAudit(db, {
        eventType: 'master_data_mutated',
        actorUserId: auth.user.id,
        projectId,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        entityType: 'location',
        entityId: existing.id,
        metadata: { action: 'delete', code: existing.code },
      });

      return reply.status(200).send({ deleted: true, location_id: existing.id });
    },
  );

  // 11. Invites CRUD
  app.get('/api/v1/admin/invites', { preHandler: ownerGuard }, async (_request, reply) => {
    const rows = await db.orm
      .select({
        id: invites.id,
        project_id: invites.projectId,
        project_code: projects.code,
        project_name_fa: projects.nameFa,
        code_prefix: invites.codePrefix,
        role: invites.role,
        max_uses: invites.maxUses,
        uses: invites.uses,
        expires_at: invites.expiresAt,
        auto_approve: invites.autoApprove,
        note: invites.note,
        revoked_at: invites.revokedAt,
        created_at: invites.createdAt,
      })
      .from(invites)
      .innerJoin(projects, eq(invites.projectId, projects.id))
      .orderBy(desc(invites.createdAt));

    return reply.status(200).send({
      invites: rows.map((r) => ({
        ...r,
        expires_at: r.expires_at.toISOString(),
        revoked_at: r.revoked_at ? r.revoked_at.toISOString() : null,
        created_at: r.created_at.toISOString(),
      })),
    });
  });

  app.post('/api/v1/admin/invites', { preHandler: ownerGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const meta = extractRequestMeta(request);
    const parsed = CreateInviteRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات کد دعوت نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const [proj] = await db.orm
      .select({ id: projects.id, code: projects.code })
      .from(projects)
      .where(and(eq(projects.id, parsed.data.project_id), isNull(projects.deletedAt)))
      .limit(1);

    if (!proj) {
      return sendApiError(reply, 404, 'PROJECT_NOT_FOUND', 'پروژه یافت نشد.');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + parsed.data.expires_in_hours * 60 * 60 * 1000);
    const plainCode = `INV-${proj.code.toUpperCase()}-${generateHumanCode(8)}`;
    const codeHash = hmacSha256Hex(config.authSecret, `invite:${plainCode}`);
    const inviteId = uuidv7();

    await db.orm.insert(invites).values({
      id: inviteId,
      projectId: proj.id,
      codeHash,
      codePrefix: plainCode.slice(0, 10),
      role: parsed.data.role,
      maxUses: parsed.data.max_uses,
      uses: 0,
      expiresAt,
      autoApprove: parsed.data.auto_approve,
      note: parsed.data.note ?? null,
      createdBy: auth.user.id,
      createdAt: now,
    });

    await recordAuthAudit(db, {
      eventType: 'invite_created',
      actorUserId: auth.user.id,
      projectId: proj.id,
      sessionId: auth.session.id,
      deviceId: auth.session.deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      entityType: 'invite',
      entityId: inviteId,
      metadata: {
        role: parsed.data.role,
        max_uses: parsed.data.max_uses,
        auto_approve: parsed.data.auto_approve,
      },
    });

    return reply.status(201).send({
      id: inviteId,
      code: plainCode,
      project_id: proj.id,
      role: parsed.data.role,
      max_uses: parsed.data.max_uses,
      auto_approve: parsed.data.auto_approve,
      expires_at: expiresAt.toISOString(),
    });
  });

  app.delete('/api/v1/admin/invites/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const auth = getAuthContext(request);
    const meta = extractRequestMeta(request);
    const { id } = request.params as { id: string };
    if (!UuidSchema.safeParse(id).success) {
      return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کد دعوت نامعتبر است.');
    }

    const [existing] = await db.orm.select().from(invites).where(eq(invites.id, id)).limit(1);
    if (!existing) {
      return sendApiError(reply, 404, 'INVITE_NOT_FOUND', 'کد دعوت یافت نشد.');
    }

    const now = new Date();
    await db.orm.update(invites).set({ revokedAt: now }).where(eq(invites.id, existing.id));

    await recordAuthAudit(db, {
      eventType: 'invite_revoked',
      actorUserId: auth.user.id,
      projectId: existing.projectId,
      sessionId: auth.session.id,
      deviceId: auth.session.deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      entityType: 'invite',
      entityId: existing.id,
    });

    return reply.status(200).send({ revoked: true, invite_id: existing.id });
  });

  // 12. Immutable Auth Audit Logs (read-only)
  app.get('/api/v1/admin/audit-logs', { preHandler: ownerGuard }, async (request, reply) => {
    const query = request.query as {
      event_type?: string;
      actor_user_id?: string;
      target_user_id?: string;
      project_id?: string;
      limit?: string;
    };

    const parsedLimit = Number.parseInt(query.limit ?? '100', 10);
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(500, parsedLimit)) : 100;

    const [rows, allUsers, allSessions] = await Promise.all([
      db.orm.select().from(authEvents).orderBy(desc(authEvents.createdAt)).limit(limit),
      db.orm
        .select({
          id: users.id,
          fullNameFa: users.fullNameFa,
          fullNameEn: users.fullNameEn,
          email: users.email,
        })
        .from(users),
      db.orm
        .select({
          deviceId: sessions.deviceId,
          deviceLabel: sessions.deviceLabel,
        })
        .from(sessions),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const deviceLabelMap = new Map<string, string>();
    for (const s of allSessions) {
      if (s.deviceId && s.deviceLabel) {
        deviceLabelMap.set(s.deviceId, s.deviceLabel);
      }
    }

    const filtered = rows.filter((r) => {
      if (query.event_type && r.eventType !== query.event_type) return false;
      if (query.actor_user_id && r.actorUserId !== query.actor_user_id) return false;
      if (query.target_user_id && r.targetUserId !== query.target_user_id) return false;
      if (query.project_id && r.projectId !== query.project_id) return false;
      return true;
    });

    const formatDeviceLabel = (
      deviceId: string | null,
      ipAddress: string | null,
      lang: 'fa' | 'en',
    ): string => {
      const ip = ipAddress?.trim() || '127.0.0.1';
      const rawLabel = deviceId ? deviceLabelMap.get(deviceId) : undefined;
      let label: string;
      if (rawLabel && rawLabel !== 'SAMAAN Web Browser') {
        label = rawLabel;
      } else if (deviceId || rawLabel === 'SAMAAN Web Browser') {
        label = lang === 'fa' ? 'مرورگر وب' : 'Web Browser';
      } else {
        label = lang === 'fa' ? 'سامانه' : 'System';
      }
      return `${label} · ${ip}`;
    };

    return reply.status(200).send({
      logs: filtered.map((r) => {
        const actor = r.actorUserId ? userMap.get(r.actorUserId) : undefined;
        const target = r.targetUserId ? userMap.get(r.targetUserId) : undefined;
        const actorDisplayFa = actor ? actor.fullNameFa : target ? target.fullNameFa : 'سامانه';
        const actorDisplayEn = actor
          ? actor.fullNameEn || actor.email || actor.fullNameFa
          : target
            ? target.fullNameEn || target.email || target.fullNameFa
            : 'System';
        const targetDisplayFa = target && target.id !== actor?.id ? target.fullNameFa : null;
        const targetDisplayEn =
          target && target.id !== actor?.id
            ? target.fullNameEn || target.email || target.fullNameFa
            : null;

        return {
          id: r.id,
          event_type: r.eventType,
          actor_user_id: r.actorUserId,
          target_user_id: r.targetUserId,
          actor_display_fa: actorDisplayFa,
          actor_display_en: actorDisplayEn,
          target_display_fa: targetDisplayFa,
          target_display_en: targetDisplayEn,
          device_display_fa: formatDeviceLabel(r.deviceId, r.ipAddress, 'fa'),
          device_display_en: formatDeviceLabel(r.deviceId, r.ipAddress, 'en'),
          project_id: r.projectId,
          session_id: r.sessionId,
          device_id: r.deviceId,
          ip_address: r.ipAddress,
          user_agent: r.userAgent,
          success: r.success,
          reason: r.reason,
          metadata: r.metadata,
          created_at: r.createdAt.toISOString(),
        };
      }),
    });
  });

  // 13. Admin System Health Summary
  app.get('/api/v1/admin/health', { preHandler: ownerGuard }, async (_request, reply) => {
    const now = new Date();
    const [dbPing, orgRows, projRows, userRows, liveSessions] = await Promise.all([
      db.ping(),
      db.orm
        .select({ id: organizations.id })
        .from(organizations)
        .where(isNull(organizations.deletedAt)),
      db.orm.select({ id: projects.id }).from(projects).where(isNull(projects.deletedAt)),
      db.orm.select({ status: users.status }).from(users),
      db.orm
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(isNull(sessions.revokedAt), gt(sessions.expiresAt, now))),
    ]);

    return reply.status(200).send({
      db: {
        driver: db.driver,
        ok: dbPing.ok,
        server_version: dbPing.serverVersion,
      },
      counts: {
        organizations: orgRows.length,
        projects: projRows.length,
        users_total: userRows.length,
        users_active: userRows.filter((u) => u.status === 'active').length,
        users_pending: userRows.filter(
          (u) => u.status === 'pending_approval' || u.status === 'pending_verification',
        ).length,
        active_sessions: liveSessions.length,
      },
    });
  });
}
