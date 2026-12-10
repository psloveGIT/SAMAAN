import { describe, expect, it } from 'vitest';
import { uuidv7 } from '../ids.js';
import {
  canManageRole,
  decideSessionAdmission,
  effectiveSessionLimit,
  SignUpSchema,
} from './auth.js';

describe('auth schemas and policies', () => {
  it('enforces strict role hierarchy with zero escalation', () => {
    expect(canManageRole('owner', 'supply_manager')).toBe(true);
    expect(canManageRole('owner', 'owner')).toBe(false);
    expect(canManageRole('supply_manager', 'supervisor')).toBe(true);
    expect(canManageRole('supply_manager', 'supply_manager')).toBe(false);
    expect(canManageRole('supervisor', 'worker')).toBe(true);
    expect(canManageRole('storekeeper', 'specialist')).toBe(false);
  });

  it('enforces single-session default and owner multi-session override', () => {
    const s1 = {
      id: uuidv7(1_700_000_001_000),
      last_seen_at: '2026-12-08T08:00:00Z',
      revoked_at: null,
    };
    const s2 = {
      id: uuidv7(1_700_000_002_000),
      last_seen_at: '2026-12-08T09:00:00Z',
      revoked_at: null,
    };
    const s3 = {
      id: uuidv7(1_700_000_003_000),
      last_seen_at: '2026-12-08T10:00:00Z',
      revoked_at: null,
    };

    const singlePolicy = { allow_multi_session: false, max_active_sessions: 5 };
    expect(effectiveSessionLimit(singlePolicy)).toBe(1);
    expect(decideSessionAdmission(singlePolicy, [s1])).toEqual({
      limit: 1,
      revokeSessionIds: [s1.id],
    });

    const multiPolicy = { allow_multi_session: true, max_active_sessions: 3 };
    expect(decideSessionAdmission(multiPolicy, [s2, s1, s3])).toEqual({
      limit: 3,
      revokeSessionIds: [s1.id],
    });
  });

  it('rejects disposable email and non-self-requestable roles on sign-up', () => {
    const basePayload = {
      full_name_fa: 'کاربر آزمایشی',
      mobile: '۰۹۱۲۳۴۵۶۷۸۹',
      email: 'user@mapnagroup.com',
      password: 'SecurePassword!2026',
      password_confirm: 'SecurePassword!2026',
      job_title: 'کارشناس انبار',
      organization_text: 'مپنا توسعه یک',
      project_id: uuidv7(),
      requested_role: 'specialist',
      terms: true,
      website: '',
    };

    expect(SignUpSchema.safeParse(basePayload).success).toBe(true);

    expect(
      SignUpSchema.safeParse({
        ...basePayload,
        email: 'bad@mailinator.com',
      }).success,
    ).toBe(false);

    expect(
      SignUpSchema.safeParse({
        ...basePayload,
        requested_role: 'owner',
      }).success,
    ).toBe(false);

    expect(
      SignUpSchema.safeParse({
        ...basePayload,
        website: 'http://spam.invalid',
      }).success,
    ).toBe(false);
  });
});
