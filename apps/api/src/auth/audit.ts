import { type AuthEventType, uuidv7 } from '@samaan/shared';
import type { FastifyRequest } from 'fastify';
import type { DbHandle } from '../db/client.js';
import { auditLog, authEvents, type users } from '../db/schema.js';

export type UserRow = typeof users.$inferSelect;

export interface SafeUserDto {
  id: string;
  full_name_fa: string;
  full_name_en: string | null;
  mobile: string;
  email: string | null;
  username: string | null;
  job_title: string | null;
  organization_text: string | null;
  status: string;
  is_owner: boolean;
  allow_multi_session: boolean;
  max_active_sessions: number;
  trusted_email_badge: boolean;
  must_change_password: boolean;
  deactivated_at: string | null;
  created_at: string;
  updated_at: string;
}

export function serializeUser(row: UserRow): SafeUserDto {
  return {
    id: row.id,
    full_name_fa: row.fullNameFa,
    full_name_en: row.fullNameEn ?? null,
    mobile: row.mobile,
    email: row.email ?? null,
    username: row.username ?? null,
    job_title: row.jobTitle ?? null,
    organization_text: row.organizationText ?? null,
    status: row.status,
    is_owner: row.isOwner,
    allow_multi_session: row.allowMultiSession,
    max_active_sessions: row.maxActiveSessions,
    trusted_email_badge: row.trustedEmailBadge,
    must_change_password: row.mustChangePassword,
    deactivated_at: row.deactivatedAt ? row.deactivatedAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export interface RecordAuthAuditInput {
  eventType: AuthEventType;
  actorUserId?: string | null;
  targetUserId?: string | null;
  projectId?: string | null;
  sessionId?: string | null;
  deviceId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  success: boolean;
  reason?: string | null;
  entityType?: string;
  entityId?: string | null;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}

export function extractRequestMeta(request: FastifyRequest): {
  ipAddress: string;
  userAgent: string;
} {
  const uaHeader = request.headers['user-agent'];
  const userAgent = typeof uaHeader === 'string' ? uaHeader.slice(0, 500) : 'unknown';
  return {
    ipAddress: request.ip || '127.0.0.1',
    userAgent,
  };
}

/**
 * Append-only audit writer per `docs/10-auth-registration.md`:
 * every auth/admin event writes to `auth_events` and mirrors cleanly to `audit_log`.
 */
export async function recordAuthAudit(db: DbHandle, input: RecordAuthAuditInput): Promise<void> {
  const now = new Date();
  const eventId = uuidv7();
  const auditId = uuidv7();
  const metadata = input.metadata ?? {};

  await db.orm.insert(authEvents).values({
    id: eventId,
    eventType: input.eventType,
    actorUserId: input.actorUserId ?? null,
    targetUserId: input.targetUserId ?? null,
    projectId: input.projectId ?? null,
    sessionId: input.sessionId ?? null,
    deviceId: input.deviceId ?? null,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
    success: input.success,
    reason: input.reason ?? null,
    metadata,
    createdAt: now,
  });

  await db.orm.insert(auditLog).values({
    id: auditId,
    actorId: input.actorUserId ?? null,
    deviceId: input.deviceId ?? null,
    projectId: input.projectId ?? null,
    entityType: input.entityType ?? 'auth_event',
    entityId: input.entityId ?? input.targetUserId ?? eventId,
    action: input.eventType,
    beforeJson: input.beforeJson ?? null,
    afterJson:
      input.afterJson ??
      ({
        success: input.success,
        reason: input.reason ?? null,
        ...metadata,
      } satisfies Record<string, unknown>),
    createdAt: now,
  });
}
