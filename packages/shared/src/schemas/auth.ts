import { z } from 'zod';
import { UuidSchema } from '../ids.js';
import {
  devicePinSchema,
  iranMobileSchema,
  isCommonPassword,
  isDisposableEmail,
  otpCodeSchema,
} from '../validators.js';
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
  job_title: z.string().max(120).nullable().optional(),
  organization_text: z.string().max(150).nullable().optional(),
  status: UserStatusSchema.default('pending_approval'),
  is_owner: z.boolean().default(false),
  allow_multi_session: z.boolean().default(false),
  max_active_sessions: z.number().int().min(1).max(10).default(1),
  trusted_email_badge: z.boolean().default(false),
  must_change_password: z.boolean().default(false),
  deactivated_at: IsoDateTimeSchema.nullable().optional(),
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
    captcha_id: UuidSchema.optional(),
    captcha_answer: z.string().trim().min(1).max(16).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.password_confirm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password_confirm'],
        message: 'Password confirmation does not match',
      });
    }
    if (isCommonPassword(data.password)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: 'Password is too common; choose a stronger passphrase',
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

export const RegisterApiRequestSchema = SignUpSchema.superRefine((data, ctx) => {
  if (!data.captcha_id) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['captcha_id'],
      message: 'Captcha challenge ID is required',
    });
  }
  if (!data.captcha_answer) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['captcha_answer'],
      message: 'Captcha answer is required',
    });
  }
});
export type RegisterApiRequest = z.infer<typeof RegisterApiRequestSchema>;

export const LoginSchema = z.object({
  identifier: z.string().trim().min(3).max(150),
  password: z.string().min(1).max(128),
  remember_me: z.boolean().default(false),
  device_id: z.string().trim().min(4).max(128),
  device_label: z.string().trim().max(120).optional(),
  force_replace: z.boolean().default(false),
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

export const SessionLimitReachedDetailsSchema = z.object({
  max_active_sessions: z.number().int().min(1).max(10),
  active_session_count: z.number().int().nonnegative(),
  allow_multi_session: z.boolean(),
  active_sessions: z.array(
    z.object({
      id: UuidSchema,
      device_id: z.string(),
      device_label: z.string().nullable().optional(),
      last_seen_at: IsoDateTimeSchema,
      created_at: IsoDateTimeSchema,
    }),
  ),
});
export type SessionLimitReachedDetails = z.infer<typeof SessionLimitReachedDetailsSchema>;

export const CaptchaChallengeResponseSchema = z.object({
  captcha_id: UuidSchema,
  question_fa: z.string(),
  question_en: z.string(),
  expires_at: IsoDateTimeSchema,
});
export type CaptchaChallengeResponse = z.infer<typeof CaptchaChallengeResponseSchema>;

export const OtpChannelSchema = z.enum(['email', 'sms']);
export type OtpChannel = z.infer<typeof OtpChannelSchema>;

export const OtpPurposeSchema = z.enum(['registration', 'password_reset', 'verify_contact']);
export type OtpPurpose = z.infer<typeof OtpPurposeSchema>;

export const OtpSendRequestSchema = z.object({
  target: z.string().trim().min(3).max(150),
  channel: OtpChannelSchema.default('email'),
  purpose: OtpPurposeSchema.default('registration'),
});
export type OtpSendRequest = z.infer<typeof OtpSendRequestSchema>;

export const OtpVerifyRequestSchema = z.object({
  target: z.string().trim().min(3).max(150),
  code: otpCodeSchema,
  purpose: OtpPurposeSchema.default('registration'),
});
export type OtpVerifyRequest = z.infer<typeof OtpVerifyRequestSchema>;

export const PasswordForgotRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(150),
  channel: OtpChannelSchema.optional(),
});
export type PasswordForgotRequest = z.infer<typeof PasswordForgotRequestSchema>;

export const PasswordResetRequestSchema = z
  .object({
    identifier: z.string().trim().min(3).max(150),
    code: z.string().trim().min(6).max(32),
    new_password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    new_password_confirm: z.string().min(10).max(128),
  })
  .superRefine((data, ctx) => {
    if (data.new_password !== data.new_password_confirm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['new_password_confirm'],
        message: 'Password confirmation does not match',
      });
    }
    if (isCommonPassword(data.new_password)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['new_password'],
        message: 'Password is too common; choose a stronger passphrase',
      });
    }
  });
export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;

export const PasswordChangeRequestSchema = z
  .object({
    current_password: z.string().min(1).max(128),
    new_password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    new_password_confirm: z.string().min(10).max(128),
  })
  .superRefine((data, ctx) => {
    if (data.new_password !== data.new_password_confirm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['new_password_confirm'],
        message: 'Password confirmation does not match',
      });
    }
    if (isCommonPassword(data.new_password)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['new_password'],
        message: 'Password is too common; choose a stronger passphrase',
      });
    }
  });
export type PasswordChangeRequest = z.infer<typeof PasswordChangeRequestSchema>;

export const PinSetupRequestSchema = z.object({
  device_id: z.string().trim().min(4).max(128),
  device_label: z.string().trim().max(120).optional(),
  pin: devicePinSchema,
});
export type PinSetupRequest = z.infer<typeof PinSetupRequestSchema>;

export const PinVerifyRequestSchema = z.object({
  device_id: z.string().trim().min(4).max(128),
  pin: devicePinSchema,
});
export type PinVerifyRequest = z.infer<typeof PinVerifyRequestSchema>;

export const PasskeyRegisterRequestSchema = z.object({
  device_id: z.string().trim().min(4).max(128),
  credential_id: z.string().trim().min(8).max(512),
  public_key: z.string().trim().min(16).max(4096),
  device_label: z.string().trim().max(120).optional(),
  transports: z.array(z.string().trim().max(32)).default([]),
});
export type PasskeyRegisterRequest = z.infer<typeof PasskeyRegisterRequestSchema>;

export const RegistrationRequestStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  'cancelled',
]);
export type RegistrationRequestStatus = z.infer<typeof RegistrationRequestStatusSchema>;

export const RegistrationRequestSchema = z.object({
  id: UuidSchema,
  user_id: UuidSchema,
  project_id: UuidSchema,
  invite_id: UuidSchema.nullable().optional(),
  requested_role: SelfRequestableRoleSchema,
  job_title: z.string().max(120).nullable().optional(),
  organization_text: z.string().max(150).nullable().optional(),
  status: RegistrationRequestStatusSchema,
  reviewed_by: UuidSchema.nullable().optional(),
  reviewed_at: IsoDateTimeSchema.nullable().optional(),
  review_note: z.string().max(500).nullable().optional(),
  created_at: IsoDateTimeSchema,
  updated_at: IsoDateTimeSchema,
});
export type RegistrationRequest = z.infer<typeof RegistrationRequestSchema>;

export const ProjectAssignmentInputSchema = z.object({
  project_id: UuidSchema,
  role: RoleSchema.refine((r) => r !== 'owner', {
    message: 'Owner role cannot be assigned through UI approval',
  }),
  expires_at: IsoDateTimeSchema.nullable().optional(),
});
export type ProjectAssignmentInput = z.infer<typeof ProjectAssignmentInputSchema>;

export const ApproveUserRequestSchema = z.object({
  project_assignments: z.array(ProjectAssignmentInputSchema).min(1),
  allow_multi_session: z.boolean().optional(),
  max_active_sessions: z.number().int().min(1).max(10).optional(),
  note: z.string().trim().max(500).optional(),
});
export type ApproveUserRequest = z.infer<typeof ApproveUserRequestSchema>;

export const RejectUserRequestSchema = z.object({
  reason: z.string().trim().min(2).max(500),
  project_id: UuidSchema.optional(),
});
export type RejectUserRequest = z.infer<typeof RejectUserRequestSchema>;

export const UpdateSessionPolicyRequestSchema = z
  .object({
    allow_multi_session: z.boolean().optional(),
    max_active_sessions: z.number().int().min(1).max(10).optional(),
  })
  .refine(
    (data) => data.allow_multi_session !== undefined || data.max_active_sessions !== undefined,
    {
      message: 'Provide allow_multi_session and/or max_active_sessions',
    },
  );
export type UpdateSessionPolicyRequest = z.infer<typeof UpdateSessionPolicyRequestSchema>;

export const UpdateMembershipRequestSchema = z
  .object({
    role: RoleSchema.refine((r) => r !== 'owner', {
      message: 'Owner role cannot be granted via membership update',
    }).optional(),
    status: MembershipStatusSchema.optional(),
    expires_at: IsoDateTimeSchema.nullable().optional(),
  })
  .refine(
    (data) => data.role !== undefined || data.status !== undefined || data.expires_at !== undefined,
    { message: 'Provide at least one field to update' },
  );
export type UpdateMembershipRequest = z.infer<typeof UpdateMembershipRequestSchema>;

export const DeactivateUserRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type DeactivateUserRequest = z.infer<typeof DeactivateUserRequestSchema>;

export const CreateInviteRequestSchema = z.object({
  project_id: UuidSchema,
  role: SelfRequestableRoleSchema,
  max_uses: z.number().int().min(1).max(1000).default(1),
  expires_in_hours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .default(72),
  auto_approve: z.boolean().default(false),
  note: z.string().trim().max(300).optional(),
});
export type CreateInviteRequest = z.infer<typeof CreateInviteRequestSchema>;

export const ProjectAccessRequestSchema = z.object({
  project_id: UuidSchema,
  requested_role: SelfRequestableRoleSchema,
  note: z.string().trim().max(500).optional(),
});
export type ProjectAccessRequest = z.infer<typeof ProjectAccessRequestSchema>;

export const AuthEventTypeSchema = z.enum([
  'register_submitted',
  'otp_sent',
  'otp_verified',
  'otp_failed',
  'login_success',
  'login_failed',
  'login_locked',
  'login_session_limit_blocked',
  'login_session_replaced',
  'logout',
  'session_revoked',
  'project_switched',
  'cross_tenant_denied',
  'pin_configured',
  'pin_verified',
  'pin_failed',
  'pin_revoked',
  'passkey_registered',
  'passkey_revoked',
  'password_reset_requested',
  'password_reset_code_issued',
  'password_reset_completed',
  'password_changed',
  'user_approved',
  'user_rejected',
  'user_deactivated',
  'user_reactivated',
  'session_policy_updated',
  'membership_updated',
  'invite_created',
  'invite_revoked',
  'organization_mutated',
  'project_mutated',
  'master_data_mutated',
]);
export type AuthEventType = z.infer<typeof AuthEventTypeSchema>;

export const AuthAuditLogSchema = z.object({
  id: UuidSchema,
  event_type: AuthEventTypeSchema,
  actor_user_id: UuidSchema.nullable().optional(),
  target_user_id: UuidSchema.nullable().optional(),
  project_id: UuidSchema.nullable().optional(),
  session_id: UuidSchema.nullable().optional(),
  device_id: z.string().max(128).nullable().optional(),
  ip_address: z.string().max(64).nullable().optional(),
  user_agent: z.string().max(512).nullable().optional(),
  success: z.boolean(),
  reason: z.string().max(500).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  created_at: IsoDateTimeSchema,
});
export type AuthAuditLog = z.infer<typeof AuthAuditLogSchema>;
