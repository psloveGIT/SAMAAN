import {
  getEffectivePermissions,
  hasPermission,
  type Permission,
  type ProjectPermissionOverrides,
  ProjectPermissionOverridesSchema,
  type Role,
  RoleSchema,
  UuidSchema,
} from '@samaan/shared';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiConfig } from '../config.js';
import type { DbHandle } from '../db/client.js';
import { organizations, projectMemberships, projects, sessions, users } from '../db/schema.js';
import { extractRequestMeta, recordAuthAudit, type UserRow } from './audit.js';
import { hmacSha256Hex, parseCookies, timingSafeEqualHex } from './crypto.js';

export const SESSION_COOKIE_NAME = 'samaan_session';
export const CSRF_COOKIE_NAME = 'samaan_csrf';

export type SessionRow = typeof sessions.$inferSelect;
export type MembershipRow = typeof projectMemberships.$inferSelect;
export type ProjectRow = typeof projects.$inferSelect;
export type OrganizationRow = typeof organizations.$inferSelect;

export interface AuthenticatedContext {
  user: UserRow;
  session: SessionRow;
  authSource: 'cookie' | 'bearer';
  memberships: MembershipRow[];
}

export interface ProjectAccessContext {
  project: ProjectRow;
  organization: OrganizationRow;
  membership: MembershipRow;
  role: Role;
  permissions: Permission[];
  permissionOverrides?: ProjectPermissionOverrides;
}

const authContextMap = new WeakMap<FastifyRequest, AuthenticatedContext>();
const projectContextMap = new WeakMap<FastifyRequest, ProjectAccessContext>();

export function getAuthContext(request: FastifyRequest): AuthenticatedContext {
  const ctx = authContextMap.get(request);
  if (!ctx) {
    throw new Error('AuthContext accessed before requireAuth guard ran');
  }
  return ctx;
}

export function getProjectContext(request: FastifyRequest): ProjectAccessContext {
  const ctx = projectContextMap.get(request);
  if (!ctx) {
    throw new Error('ProjectAccessContext accessed before requireProjectAccess guard ran');
  }
  return ctx;
}

export function sendApiError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): FastifyReply {
  return reply.status(statusCode).send({
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  });
}

function extractSessionToken(
  request: FastifyRequest,
): { token: string; source: 'cookie' | 'bearer' } | null {
  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length >= 16) {
      return { token: bearer, source: 'bearer' };
    }
  }

  const cookies = parseCookies(request.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.length >= 16) {
    return { token: cookieToken, source: 'cookie' };
  }

  return null;
}

function parseProjectOverrides(
  settings: Record<string, unknown>,
): ProjectPermissionOverrides | undefined {
  const raw = settings.permission_overrides;
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const parsed = ProjectPermissionOverridesSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export interface SecurityGuards {
  tryResolveAuth: (request: FastifyRequest) => Promise<AuthenticatedContext | null>;
  requireAuth: (opts?: {
    allowPending?: boolean;
  }) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireOwner: () => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireProjectAccess: (opts?: {
    permission?: Permission;
    allowArchivedMutation?: boolean;
  }) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createSecurityGuards(db: DbHandle, config: ApiConfig): SecurityGuards {
  const tryResolveAuth: SecurityGuards['tryResolveAuth'] = async (request) => {
    const extracted = extractSessionToken(request);
    if (!extracted) return null;

    const tokenHash = hmacSha256Hex(config.authSecret, extracted.token);
    const now = new Date();

    const [sessionRow] = await db.orm
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
        ),
      )
      .limit(1);

    if (!sessionRow) return null;

    const [userRow] = await db.orm
      .select()
      .from(users)
      .where(eq(users.id, sessionRow.userId))
      .limit(1);

    if (
      !userRow ||
      userRow.deactivatedAt !== null ||
      userRow.status === 'suspended' ||
      userRow.status === 'rejected'
    ) {
      return null;
    }

    const activeMemberships = await db.orm
      .select()
      .from(projectMemberships)
      .where(
        and(
          eq(projectMemberships.userId, userRow.id),
          eq(projectMemberships.status, 'active'),
          or(isNull(projectMemberships.expiresAt), gt(projectMemberships.expiresAt, now)),
        ),
      );

    return {
      user: userRow,
      session: sessionRow,
      authSource: extracted.source,
      memberships: activeMemberships,
    };
  };
  const requireAuth: SecurityGuards['requireAuth'] =
    (opts = {}) =>
    async (request, reply) => {
      const extracted = extractSessionToken(request);
      if (!extracted) {
        sendApiError(reply, 401, 'UNAUTHORIZED', 'نشست معتبر یافت نشد. لطفاً وارد شوید.');
        return;
      }

      const tokenHash = hmacSha256Hex(config.authSecret, extracted.token);
      const now = new Date();

      const [sessionRow] = await db.orm
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.tokenHash, tokenHash),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        )
        .limit(1);

      if (!sessionRow) {
        sendApiError(reply, 401, 'SESSION_EXPIRED_OR_REVOKED', 'نشست شما منقضی یا لغو شده است.');
        return;
      }

      // Enforce CSRF token match on cookie-authenticated mutating calls
      if (extracted.source === 'cookie' && MUTATING_METHODS.has(request.method.toUpperCase())) {
        const csrfHeader = request.headers['x-csrf-token'];
        if (typeof csrfHeader !== 'string' || csrfHeader.length < 16) {
          sendApiError(
            reply,
            403,
            'CSRF_TOKEN_INVALID',
            'توکن امنیتی CSRF ارسال نشده یا نامعتبر است.',
          );
          return;
        }
        const providedHash = hmacSha256Hex(config.authSecret, csrfHeader);
        if (!timingSafeEqualHex(providedHash, sessionRow.csrfTokenHash)) {
          sendApiError(reply, 403, 'CSRF_TOKEN_INVALID', 'توکن امنیتی CSRF نامعتبر است.');
          return;
        }
      }

      const [userRow] = await db.orm
        .select()
        .from(users)
        .where(eq(users.id, sessionRow.userId))
        .limit(1);

      if (
        !userRow ||
        userRow.deactivatedAt !== null ||
        userRow.status === 'suspended' ||
        userRow.status === 'rejected'
      ) {
        await db.orm
          .update(sessions)
          .set({ revokedAt: now, revokedReason: 'account_inactive' })
          .where(eq(sessions.id, sessionRow.id));
        sendApiError(reply, 401, 'ACCOUNT_INACTIVE', 'حساب کاربری غیرفعال است.');
        return;
      }

      if (!opts.allowPending && userRow.status !== 'active') {
        sendApiError(
          reply,
          403,
          'ACCOUNT_PENDING_APPROVAL',
          'حساب شما هنوز در انتظار تأیید مدیر است و دسترسی به داده‌های پروژه فعال نشده است.',
        );
        return;
      }

      const activeMemberships = await db.orm
        .select()
        .from(projectMemberships)
        .where(
          and(
            eq(projectMemberships.userId, userRow.id),
            eq(projectMemberships.status, 'active'),
            or(isNull(projectMemberships.expiresAt), gt(projectMemberships.expiresAt, now)),
          ),
        );

      // Update sliding lastSeenAt (and extend remember_me sliding window)
      const nextExpiry = sessionRow.rememberMe
        ? new Date(now.getTime() + config.rememberTtlDays * 24 * 60 * 60 * 1000)
        : sessionRow.expiresAt;

      await db.orm
        .update(sessions)
        .set({ lastSeenAt: now, expiresAt: nextExpiry })
        .where(eq(sessions.id, sessionRow.id));

      authContextMap.set(request, {
        user: userRow,
        session: { ...sessionRow, lastSeenAt: now, expiresAt: nextExpiry },
        authSource: extracted.source,
        memberships: activeMemberships,
      });
    };

  const requireOwner: SecurityGuards['requireOwner'] = () => async (request, reply) => {
    const auth = authContextMap.get(request);
    if (!auth) {
      await requireAuth({ allowPending: false })(request, reply);
      if (reply.sent) return;
    }
    const ctx = getAuthContext(request);
    if (!ctx.user.isOwner) {
      const meta = extractRequestMeta(request);
      await recordAuthAudit(db, {
        eventType: 'cross_tenant_denied',
        actorUserId: ctx.user.id,
        sessionId: ctx.session.id,
        deviceId: ctx.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        reason: 'owner_required',
        metadata: { route: request.url },
      });
      sendApiError(
        reply,
        403,
        'OWNER_REQUIRED',
        'این بخش فقط در اختیار مدیر ارشد (مالک سامانه) است.',
      );
      return;
    }
  };

  const requireProjectAccess: SecurityGuards['requireProjectAccess'] =
    (opts = {}) =>
    async (request, reply) => {
      const existingAuth = authContextMap.get(request);
      if (!existingAuth) {
        await requireAuth({ allowPending: false })(request, reply);
        if (reply.sent) return;
      }
      const auth = getAuthContext(request);

      const params = request.params as Record<string, string | undefined> | undefined;
      const headerProjectId = request.headers['x-project-id'];
      const rawProjectId =
        params?.projectId ??
        (typeof headerProjectId === 'string' ? headerProjectId.trim() : undefined) ??
        auth.session.activeProjectId ??
        undefined;

      if (!rawProjectId || !UuidSchema.safeParse(rawProjectId).success) {
        sendApiError(
          reply,
          400,
          'PROJECT_CONTEXT_REQUIRED',
          'شناسه پروژه فعال مشخص نشده یا نامعتبر است.',
        );
        return;
      }

      const membership = auth.memberships.find((m) => m.projectId === rawProjectId);
      if (!membership) {
        const meta = extractRequestMeta(request);
        await recordAuthAudit(db, {
          eventType: 'cross_tenant_denied',
          actorUserId: auth.user.id,
          projectId: rawProjectId,
          sessionId: auth.session.id,
          deviceId: auth.session.deviceId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          success: false,
          reason: 'no_active_project_membership',
          metadata: { requested_project_id: rawProjectId, route: request.url },
        });
        sendApiError(
          reply,
          403,
          'CROSS_TENANT_ACCESS_DENIED',
          'شما عضویت فعال در این پروژه ندارید و دسترسی غیرمجاز است.',
        );
        return;
      }

      const [projectRow] = await db.orm
        .select()
        .from(projects)
        .where(and(eq(projects.id, rawProjectId), isNull(projects.deletedAt)))
        .limit(1);

      if (!projectRow) {
        sendApiError(reply, 404, 'PROJECT_NOT_FOUND', 'پروژه مورد نظر یافت نشد.');
        return;
      }

      const [orgRow] = await db.orm
        .select()
        .from(organizations)
        .where(eq(organizations.id, projectRow.organizationId))
        .limit(1);

      if (!orgRow) {
        sendApiError(reply, 404, 'ORGANIZATION_NOT_FOUND', 'سازمان پروژه یافت نشد.');
        return;
      }

      const roleParse = RoleSchema.safeParse(membership.role);
      const role: Role = roleParse.success ? roleParse.data : 'viewer';
      const overrides = parseProjectOverrides(projectRow.settings);

      if (
        !opts.allowArchivedMutation &&
        projectRow.status === 'archived_readonly' &&
        MUTATING_METHODS.has(request.method.toUpperCase())
      ) {
        sendApiError(
          reply,
          403,
          'PROJECT_ARCHIVED_READONLY',
          'این پروژه در حالت بایگانی فقط‌خواندنی است و تغییر داده مجاز نیست.',
        );
        return;
      }

      if (opts.permission && !hasPermission(role, opts.permission, overrides)) {
        sendApiError(
          reply,
          403,
          'FORBIDDEN_PERMISSION',
          `شما مجوز لازم (${opts.permission}) را در این پروژه ندارید.`,
        );
        return;
      }

      projectContextMap.set(request, {
        project: projectRow,
        organization: orgRow,
        membership,
        role,
        permissions: getEffectivePermissions(role, overrides),
        permissionOverrides: overrides,
      });
    };

  return {
    tryResolveAuth,
    requireAuth,
    requireOwner,
    requireProjectAccess,
  };
}
