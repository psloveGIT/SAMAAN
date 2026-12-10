import { z } from 'zod';
import { UuidSchema } from '../ids.js';
import { iranMobileSchema, isDisposableEmail } from '../validators.js';
import { IsoDateTimeSchema } from './tenancy.js';

export const RoleSchema = z.enum([
  'owner',
  'supply_manager',
  'supervisor',
  'specialist',
  'storekeeper',
  'worker',
  'viewer',
]);
export type Role = z.infer<typeof RoleSchema>;

export const ROLE_RANK: Record<Role, number> = {
  owner: 70,
  supply_manager: 60,
  supervisor: 50,
  specialist: 40,
  storekeeper: 30,
  worker: 20,
  viewer: 10,
};

export const SELF_REQUESTABLE_ROLES = [
  'supervisor',
  'specialist',
  'storekeeper',
  'worker',
  'viewer',
] as const;

export const SelfRequestableRoleSchema = z.enum(SELF_REQUESTABLE_ROLES);
export type SelfRequestableRole = z.infer<typeof SelfRequestableRoleSchema>;

/**
 * Zero role-escalation rule: nobody can grant, approve, or modify a role equal to
 * or higher than their own. Owner can manage every non-owner role.
 */
export function canManageRole(actor: Role, target: Role): boolean {
  if (target === 'owner') return false;
  return ROLE_RANK[actor] > ROLE_RANK[target];
}

export const UserStatusSchema = z.enum([
  'pending_verification',
  'pending_approval',
  'active',
  'rejected',
  'suspended',
]);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const MembershipStatusSchema = z.enum([
  'pending',
  'active',
  'rejected',
  'suspended',
  'expired',
]);
export type MembershipStatus = z.infer<typeof MembershipStatusSchema>;

export const UserSchema = z.object({
  id: UuidSchema,
  full_name_fa: z.string().min(2).max(150),
  full_name_en: z.string().max(150).nullable().optional(),
  mobile: iranMobileSchema,
  email: z.string().email().nullable().optional(),
  username: z
    .string()
    .regex(/^[a-z0-9._-]{3,32}$/)
    .nullable()
    .optional(),
  status: UserStatusSchema.default('pending_approval'),
  allow_multi_session: z.boolean().default(false),
  max_active_sessions: z.number().int().min(1).max(10).default(1),
  trusted_email_badge: z.boolean().default(false),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type User = z.infer<typeof UserSchema>;

export const MembershipSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  project_id: UuidSchema,
  role: RoleSchema,
  status: MembershipStatusSchema.default('pending'),
  expires_at: IsoDateTimeSchema.nullable().optional(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type Membership = z.infer<typeof MembershipSchema>;

export const SignUpSchema = z
  .object({
    full_name_fa: z.string().trim().min(2).max(150),
    full_name_en: z.string().trim().max(150).optional(),
    mobile: iranMobileSchema,
    email: z
      .string()
      .trim()
      .email()
      .refine((val) => !isDisposableEmail(val), {
        message: 'Disposable email addresses are not permitted',
      })
      .optional(),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9._-]{3,32}$/, 'Username must be 3-32 Latin characters')
      .optional(),
    password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    password_confirm: z.string().min(10).max(128),
    job_title: z.string().trim().min(2).max(120),
    organization_text: z.string().trim().min(2).max(150),
    project_id: UuidSchema.optional(),
    invite_code: z.string().trim().min(4).max(64).optional(),
    requested_role: SelfRequestableRoleSchema,
    terms: z.literal(true),
    website: z.string().max(0, 'Honeypot must remain empty').optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.password_confirm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password_confirm'],
        message: 'Password confirmation does not match',
      });
    }
    const lowerPw = data.password.toLowerCase();
    if (lowerPw.includes(data.mobile)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: 'Password must not contain your mobile number',
      });
    }
    if (data.username && lowerPw.includes(data.username.toLowerCase())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: 'Password must not contain your username',
      });
    }
    const hasProject = Boolean(data.project_id);
    const hasInvite = Boolean(data.invite_code);
    if (hasProject === hasInvite) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['project_id'],
        message: 'Provide either project_id or invite_code (not both)',
      });
    }
  });
export type SignUpInput = z.infer<typeof SignUpSchema>;

export const LoginSchema = z.object({
  identifier: z.string().trim().min(3).max(150),
  password: z.string().min(1).max(128),
  remember_me: z.boolean().default(false),
  device_id: z.string().trim().min(4).max(128),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const InviteSchema = z.object({
  id: UuidSchema,
  project_id: UuidSchema,
  code_hash: z.string().min(16),
  role: SelfRequestableRoleSchema,
  max_uses: z.number().int().min(1).default(1),
  uses: z.number().int().nonnegative().default(0),
  expires_at: IsoDateTimeSchema,
  auto_approve: z.boolean().default(false),
  revoked_at: IsoDateTimeSchema.nullable().optional(),
  created_by: UuidSchema,
  created_at: IsoDateTimeSchema,
});
export type Invite = z.infer<typeof InviteSchema>;

export const SessionSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  device_id: z.string().min(4).max(128),
  created_at: IsoDateTimeSchema,
  last_seen_at: IsoDateTimeSchema,
  revoked_at: IsoDateTimeSchema.nullable().optional(),
});
export type Session = z.infer<typeof SessionSchema>;

export interface SessionPolicyUser {
  allow_multi_session: boolean;
  max_active_sessions: number;
}

export function effectiveSessionLimit(user: SessionPolicyUser): number {
  if (!user.allow_multi_session) return 1;
  return Math.max(1, Math.min(10, Math.floor(user.max_active_sessions)));
}

/**
 * Given a user's policy and their currently active (non-revoked) sessions,
 * returns the session IDs (oldest first) that must be revoked so that admitting
 * 1 new session keeps the total active count <= effectiveSessionLimit(user).
 */
export function decideSessionAdmission(
  user: SessionPolicyUser,
  activeSessions: readonly Pick<Session, 'id' | 'last_seen_at' | 'revoked_at'>[],
): { limit: number; revokeSessionIds: string[] } {
  const limit = effectiveSessionLimit(user);
  const live = activeSessions
    .filter((s) => !s.revoked_at)
    .slice()
    .sort((a, b) => a.last_seen_at.localeCompare(b.last_seen_at));

  const maxExistingToKeep = Math.max(0, limit - 1);
  const excess = live.length - maxExistingToKeep;
  if (excess <= 0) {
    return { limit, revokeSessionIds: [] };
  }

  return {
    limit,
    revokeSessionIds: live.slice(0, excess).map((s) => s.id),
  };
}
