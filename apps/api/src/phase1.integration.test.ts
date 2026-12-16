import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME } from './auth/context.js';
import { createDb, type DbHandle } from './db/client.js';
import { DEV_SEED_ACCOUNTS, type SeedResult, seedDevDatabase } from './db/seed.js';
import type { OtpDispatchPayload } from './routes/auth.js';

function solveEnglishMathCaptcha(questionEn: string): string {
  const match = /(\d+)\s*\+\s*(\d+)/.exec(questionEn);
  if (!match?.[1] || !match[2]) {
    throw new Error(`Unable to parse math captcha: ${questionEn}`);
  }
  return String(Number.parseInt(match[1], 10) + Number.parseInt(match[2], 10));
}

async function fetchCaptcha(app: FastifyInstance): Promise<{ id: string; answer: string }> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/auth/captcha' });
  expect(res.statusCode).toBe(200);
  const body = res.json<{ captcha_id: string; question_en: string; question_fa: string }>();
  expect(body.question_fa).toContain('؟');
  return {
    id: body.captcha_id,
    answer: solveEnglishMathCaptcha(body.question_en),
  };
}

async function loginAs(
  app: FastifyInstance,
  identifier: string,
  password: string,
  deviceId: string,
  forceReplace = false,
) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: {
      identifier,
      password,
      device_id: deviceId,
      device_label: `Device ${deviceId}`,
      force_replace: forceReplace,
    },
  });
}

describe('Phase 1 Backend: Auth, OTP, Session Limits, Multi-Tenant Isolation & Super Admin (PGlite)', () => {
  let db: DbHandle;
  let app: FastifyInstance;
  let seeded: SeedResult;
  const dispatchedOtps: OtpDispatchPayload[] = [];
  let ownerToken = '';
  let storekeeperToken = '';
  let contractorToken = '';

  beforeAll(async () => {
    db = await createDb({ driver: 'pglite', pgliteDataDir: ':memory:' });
    seeded = await seedDevDatabase(db);
    app = buildApp({
      db,
      version: '0.2.0-test',
      config: {
        authVerificationMode: 'email_otp',
        authSecret: 'test-only-auth-secret-minimum-32-chars-ok',
      },
      rateLimitEnabled: false,
      otpDispatcher: (payload) => {
        dispatchedOtps.push(payload);
      },
    });

    const ownerLogin = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.owner.email,
      DEV_SEED_ACCOUNTS.owner.password,
      'owner-primary-pc',
    );
    expect(ownerLogin.statusCode).toBe(200);
    ownerToken = ownerLogin.json<{ access_token: string }>().access_token;

    const skLogin = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.mobile,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'sk-primary-pc',
    );
    expect(skLogin.statusCode).toBe(200);
    storekeeperToken = skLogin.json<{ access_token: string }>().access_token;

    const ctLogin = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.contractor.username,
      DEV_SEED_ACCOUNTS.contractor.password,
      'contractor-pc',
    );
    expect(ctLogin.statusCode).toBe(200);
    contractorToken = ctLogin.json<{ access_token: string }>().access_token;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (db) {
      await db.close();
    }
  });

  it('returns 200 OK from /api/v1/auth/session whether unauthenticated or authenticated (zero 401 console error on boot)', async () => {
    const anonRes = await app.inject({ method: 'GET', url: '/api/v1/auth/session' });
    expect(anonRes.statusCode).toBe(200);
    expect(anonRes.json<{ authenticated: boolean; user: unknown }>()).toMatchObject({
      authenticated: false,
      user: null,
    });

    const authRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(authRes.statusCode).toBe(200);
    expect(authRes.json<{ authenticated: boolean; user: { is_owner: boolean } }>()).toMatchObject({
      authenticated: true,
      user: { is_owner: true },
    });
  });

  it('rejects disposable email domains, unknown/fake domains, and invalid captcha answers on registration', async () => {
    const captcha = await fetchCaptcha(app);

    const disposableRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name_fa: 'کاربر ایمیل موقت',
        mobile: '۰۹۱۹۱۱۱۲۲۳۳',
        email: 'throwaway@mailinator.com',
        password: 'StrongPassword#2026',
        password_confirm: 'StrongPassword#2026',
        job_title: 'کارشناس',
        organization_text: 'شرکت آزمایشی',
        project_id: seeded.projectId,
        requested_role: 'specialist',
        terms: true,
        captcha_id: captcha.id,
        captcha_answer: captcha.answer,
      },
    });
    expect(disposableRes.statusCode).toBe(400);
    expect(disposableRes.json<{ error: { code: string } }>().error.code).toBe(
      'DISPOSABLE_EMAIL_REJECTED',
    );

    const fakeDomainRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name_fa: 'کاربر دامنه نامعتبر',
        mobile: '09191112239',
        email: 'sadsd@gags.com',
        password: 'StrongPassword#2026',
        password_confirm: 'StrongPassword#2026',
        job_title: 'کارشناس',
        organization_text: 'شرکت آزمایشی',
        project_id: seeded.projectId,
        requested_role: 'specialist',
        terms: true,
        captcha_id: captcha.id,
        captcha_answer: captcha.answer,
      },
    });
    expect(fakeDomainRes.statusCode).toBe(400);
    expect(fakeDomainRes.json<{ error: { code: string } }>().error.code).toBe(
      'EMAIL_DOMAIN_NOT_ALLOWED',
    );

    const captcha2 = await fetchCaptcha(app);
    const badCaptchaRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name_fa: 'کاربر کپچای اشتباه',
        mobile: '09191112244',
        email: 'valid.user@gmail.com',
        password: 'StrongPassword#2026',
        password_confirm: 'StrongPassword#2026',
        job_title: 'کارشناس',
        organization_text: 'شرکت آزمایشی',
        project_id: seeded.projectId,
        requested_role: 'specialist',
        terms: true,
        captcha_id: captcha2.id,
        captcha_answer: '999',
      },
    });
    expect(badCaptchaRes.statusCode).toBe(400);
    expect(badCaptchaRes.json<{ error: { code: string } }>().error.code).toBe('CAPTCHA_INVALID');
  });

  it('runs complete register -> 6-digit Email OTP -> pending approval -> Owner approve -> login & @mapnagroup.com badge', async () => {
    const captcha = await fetchCaptcha(app);
    const registerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name_fa: 'حمید ناصری (آزمایشی)',
        full_name_en: 'Hamid Naseri',
        mobile: '۰۹۱۹-۵۵۵-۶۶۷۷',
        email: 'hamid.naseri@mapnagroup.com',
        username: 'hamid.naseri',
        password: 'NekaSecure#1405!',
        password_confirm: 'NekaSecure#1405!',
        job_title: 'کارشناس ابزاردقیق انبار',
        organization_text: 'مپنا توسعه یک',
        project_id: seeded.projectId,
        requested_role: 'specialist',
        terms: true,
        captcha_id: captcha.id,
        captcha_answer: captcha.answer,
      },
    });

    expect(registerRes.statusCode).toBe(201);
    const regBody = registerRes.json<{
      user: {
        id: string;
        mobile: string;
        status: string;
        trusted_email_badge: boolean;
        max_active_sessions: number;
      };
      verification_required: boolean;
    }>();

    expect(regBody.user.mobile).toBe('09195556677');
    expect(regBody.user.trusted_email_badge).toBe(true);
    expect(regBody.user.status).toBe('pending_verification');
    expect(regBody.user.max_active_sessions).toBe(1);
    expect(regBody.verification_required).toBe(true);

    // Captcha cannot be reused
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name_fa: 'کاربر تکراری کپچا',
        mobile: '09195556688',
        email: 'other@iran.ir',
        password: 'NekaSecure#1405!',
        password_confirm: 'NekaSecure#1405!',
        job_title: 'انباردار',
        organization_text: 'مپنا',
        project_id: seeded.projectId,
        requested_role: 'storekeeper',
        terms: true,
        captcha_id: captcha.id,
        captcha_answer: captcha.answer,
      },
    });
    expect(reuseRes.statusCode).toBe(400);
    expect(reuseRes.json<{ error: { code: string } }>().error.code).toBe('CAPTCHA_INVALID');

    // Login BEFORE OTP verification is blocked
    const preOtpLogin = await loginAs(app, '۰۹۱۹۵۵۵۶۶۷۷', 'NekaSecure#1405!', 'hamid-dev-1');
    expect(preOtpLogin.statusCode).toBe(403);
    expect(preOtpLogin.json<{ error: { code: string } }>().error.code).toBe(
      'VERIFICATION_REQUIRED',
    );

    // Capture dispatched 6-digit OTP
    const otpEntry = dispatchedOtps.find(
      (o) => o.target === 'hamid.naseri@mapnagroup.com' && o.purpose === 'registration',
    );
    expect(otpEntry).toBeDefined();
    expect(otpEntry?.code).toMatch(/^\d{6}$/);

    // Wrong OTP fails
    const badOtp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/otp/verify',
      payload: {
        target: 'hamid.naseri@mapnagroup.com',
        code: '000000',
        purpose: 'registration',
      },
    });
    expect(badOtp.statusCode).toBe(400);

    // Correct OTP verifies and moves user to pending_approval
    const verifyOtp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/otp/verify',
      payload: {
        target: 'hamid.naseri@mapnagroup.com',
        code: otpEntry?.code,
        purpose: 'registration',
      },
    });
    expect(verifyOtp.statusCode).toBe(200);
    expect(verifyOtp.json<{ verified: boolean; user_status: string }>()).toEqual({
      verified: true,
      purpose: 'registration',
      user_status: 'pending_approval',
    });

    // Pending user can view /me (zero operational data) but is blocked (403) from tenancy & sync
    const pendingLogin = await loginAs(app, '۰۹۱۹-۵۵۵-۶۶۷۷', 'NekaSecure#1405!', 'hamid-dev-1');
    expect(pendingLogin.statusCode).toBe(200);
    const pendingAuth = pendingLogin.json<{
      access_token: string;
      pending_approval: boolean;
      session: { active_project_id: string | null };
    }>();
    expect(pendingAuth.pending_approval).toBe(true);
    expect(pendingAuth.session.active_project_id).toBeNull();

    const pendingTenancy = await app.inject({
      method: 'GET',
      url: '/api/v1/tenancy/context',
      headers: {
        authorization: `Bearer ${pendingAuth.access_token}`,
        'x-project-id': seeded.projectId,
      },
    });
    expect(pendingTenancy.statusCode).toBe(403);
    expect(pendingTenancy.json<{ error: { code: string } }>().error.code).toBe(
      'ACCOUNT_PENDING_APPROVAL',
    );

    const pendingSync = await app.inject({
      method: 'GET',
      url: '/api/v1/sync/pull',
      headers: {
        authorization: `Bearer ${pendingAuth.access_token}`,
        'x-project-id': seeded.projectId,
      },
    });
    expect(pendingSync.statusCode).toBe(403);

    // Owner approves Hamid and assigns NK specialist role
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${regBody.user.id}/approve`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        project_assignments: [{ project_id: seeded.projectId, role: 'specialist' }],
        max_active_sessions: 1,
        note: 'تأیید کارشناس انبار نکا',
      },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json<{ approved: boolean; user: { status: string } }>().user.status).toBe(
      'active',
    );

    // Fresh login after approval grants active NK tenancy context
    const activeLogin = await loginAs(app, 'hamid.naseri', 'NekaSecure#1405!', 'hamid-dev-1');
    expect(activeLogin.statusCode).toBe(200);
    const activeToken = activeLogin.json<{ access_token: string; pending_approval: boolean }>();
    expect(activeToken.pending_approval).toBe(false);

    const ctxRes = await app.inject({
      method: 'GET',
      url: '/api/v1/tenancy/context',
      headers: { authorization: `Bearer ${activeToken.access_token}` },
    });
    expect(ctxRes.statusCode).toBe(200);
    const ctx = ctxRes.json<{
      project: { code: string };
      role: string;
      can_view_financials: boolean;
      units: Array<{ code: string }>;
    }>();
    expect(ctx.project.code).toBe('NK');
    expect(ctx.role).toBe('specialist');
    expect(ctx.can_view_financials).toBe(true);
    expect(ctx.units.some((u) => u.code === 'GAS1')).toBe(true);
  });

  it('enforces single-session limit (max_active_sessions = 1 vs 2) with SESSION_LIMIT_REACHED and force_replace', async () => {
    // Storekeeper starts with max_active_sessions = 1 (already logged in on sk-primary-pc)
    const blockedSecondDevice = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.email,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'sk-second-phone',
      false,
    );
    expect(blockedSecondDevice.statusCode).toBe(409);
    const conflict = blockedSecondDevice.json<{
      error: {
        code: string;
        details: { max_active_sessions: number; active_session_count: number };
      };
    }>();
    expect(conflict.error.code).toBe('SESSION_LIMIT_REACHED');
    expect(conflict.error.details.max_active_sessions).toBe(1);
    expect(conflict.error.details.active_session_count).toBe(1);

    // First session is STILL valid while second device was blocked
    const stillValid = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${storekeeperToken}` },
    });
    expect(stillValid.statusCode).toBe(200);

    // Second device confirms force_replace -> revokes first session immediately!
    const replacedLogin = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.email,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'sk-second-phone',
      true,
    );
    expect(replacedLogin.statusCode).toBe(200);
    const replacedBody = replacedLogin.json<{
      access_token: string;
      revoked_session_ids: string[];
    }>();
    expect(replacedBody.revoked_session_ids).toHaveLength(1);

    const oldTokenCheck = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${storekeeperToken}` },
    });
    expect(oldTokenCheck.statusCode).toBe(401);
    storekeeperToken = replacedBody.access_token;

    // Owner increases Storekeeper limit to max_active_sessions = 2
    const policyRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${seeded.storekeeperUserId}/session-policy`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { allow_multi_session: true, max_active_sessions: 2 },
    });
    expect(policyRes.statusCode).toBe(200);
    expect(policyRes.json<{ effective_limit: number }>().effective_limit).toBe(2);

    // Second concurrent device logs in cleanly without force_replace
    const dev2 = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.mobile,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'sk-tablet-2',
      false,
    );
    expect(dev2.statusCode).toBe(200);
    const dev2Token = dev2.json<{ access_token: string }>().access_token;

    // Both sessions are simultaneously alive
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/me',
          headers: { authorization: `Bearer ${storekeeperToken}` },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/me',
          headers: { authorization: `Bearer ${dev2Token}` },
        })
      ).statusCode,
    ).toBe(200);

    // Third concurrent device hits SESSION_LIMIT_REACHED (limit = 2)
    const dev3Blocked = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.mobile,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'sk-laptop-3',
      false,
    );
    expect(dev3Blocked.statusCode).toBe(409);
    expect(
      dev3Blocked.json<{ error: { code: string; details: { max_active_sessions: number } } }>()
        .error.details.max_active_sessions,
    ).toBe(2);
  });

  it('enforces strict cross-tenant 403 isolation and multi-project switching', async () => {
    // Owner creates a second project: Parand (PR)
    const createProj = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        organization_id: seeded.organizationId,
        code: 'PR',
        name_fa: 'نیروگاه پرند (آزمایشی)',
        name_en: 'Parand Power Plant (Synthetic)',
        registration_mode: 'invite_only',
        seed_standard_units: true,
      },
    });
    expect(createProj.statusCode).toBe(201);
    const prProjectId = createProj.json<{ project: { id: string } }>().project.id;

    // Contractor (member ONLY of NK) tries to access PR via x-project-id, route param, sync, and switch-project
    const crossHeader = await app.inject({
      method: 'GET',
      url: '/api/v1/tenancy/context',
      headers: {
        authorization: `Bearer ${contractorToken}`,
        'x-project-id': prProjectId,
      },
    });
    expect(crossHeader.statusCode).toBe(403);
    expect(crossHeader.json<{ error: { code: string } }>().error.code).toBe(
      'CROSS_TENANT_ACCESS_DENIED',
    );

    const crossUnits = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${prProjectId}/units`,
      headers: { authorization: `Bearer ${contractorToken}` },
    });
    expect(crossUnits.statusCode).toBe(403);

    const crossSwitch = await app.inject({
      method: 'POST',
      url: '/api/v1/tenancy/switch-project',
      headers: { authorization: `Bearer ${contractorToken}` },
      payload: { project_id: prProjectId },
    });
    expect(crossSwitch.statusCode).toBe(403);

    // Verify viewer financial masking flag on their own allowed project (NK)
    const nkCtx = await app.inject({
      method: 'GET',
      url: '/api/v1/tenancy/context',
      headers: { authorization: `Bearer ${contractorToken}` },
    });
    expect(nkCtx.statusCode).toBe(200);
    expect(nkCtx.json<{ can_view_financials: boolean }>().can_view_financials).toBe(false);

    // Owner grants Storekeeper access to PR -> Storekeeper can switch cleanly
    const grantRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${seeded.storekeeperUserId}/memberships`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { project_id: prProjectId, role: 'storekeeper' },
    });
    expect(grantRes.statusCode).toBe(200);

    const switchOk = await app.inject({
      method: 'POST',
      url: '/api/v1/tenancy/switch-project',
      headers: { authorization: `Bearer ${storekeeperToken}` },
      payload: { project_id: prProjectId },
    });
    expect(switchOk.statusCode).toBe(200);
    expect(
      switchOk.json<{ switched: boolean; active_project_id: string }>().active_project_id,
    ).toBe(prProjectId);
  });

  it('blocks non-owner users with HTTP 403 on all Super Admin endpoints & blocks owner role escalation', async () => {
    const adminChecks = [
      { method: 'GET' as const, url: '/api/v1/admin/users' },
      { method: 'GET' as const, url: '/api/v1/admin/audit-logs' },
      { method: 'GET' as const, url: '/api/v1/admin/projects' },
      {
        method: 'PATCH' as const,
        url: `/api/v1/admin/users/${seeded.contractorUserId}/session-policy`,
        payload: { allow_multi_session: true, max_active_sessions: 3 },
      },
      {
        method: 'POST' as const,
        url: `/api/v1/admin/users/${seeded.contractorUserId}/deactivate`,
        payload: { reason: 'unauthorized attempt' },
      },
    ];

    for (const check of adminChecks) {
      const res = await app.inject({
        method: check.method,
        url: check.url,
        headers: { authorization: `Bearer ${storekeeperToken}` },
        payload: check.payload,
      });
      expect(res.statusCode).toBe(403);
      expect(res.json<{ error: { code: string } }>().error.code).toBe('OWNER_REQUIRED');
    }

    // Even Owner cannot assign `owner` role via approve HTTP endpoint
    const escalateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${seeded.pendingUserId}/approve`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        project_assignments: [{ project_id: seeded.projectId, role: 'owner' }],
      },
    });
    expect(escalateRes.statusCode).toBe(400);
  });

  it('supports 4-digit PIN setup/verify, Cookie + CSRF protection, invite links, password reset, and soft-deactivation revoking all sessions immediately', async () => {
    // 1. Pre-seeded Super Admin default dev PIN (1234) works immediately on real PGlite API
    const ownerMe = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerMe.statusCode).toBe(200);
    expect(
      ownerMe.json<{ quick_unlock: { pin_configured: boolean } }>().quick_unlock.pin_configured,
    ).toBe(true);

    const ownerPinOk = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/pin/verify',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { device_id: 'owner-browser-pc', pin: '1234' },
    });
    expect(ownerPinOk.statusCode).toBe(200);
    expect(ownerPinOk.json<{ unlocked: boolean }>().unlocked).toBe(true);

    // 1b. Setup & verify 4-digit Quick-Unlock PIN (including Persian digits!) and verify 5 failed attempts trigger 429 PIN_LOCKED without wiping PIN
    const pinSetup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/pin/setup',
      headers: { authorization: `Bearer ${contractorToken}` },
      payload: { device_id: 'contractor-pc', pin: '۴۸۲۶' },
    });
    expect(pinSetup.statusCode).toBe(200);
    expect(pinSetup.json<{ configured: boolean }>().configured).toBe(true);

    const pinBad = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/pin/verify',
      headers: { authorization: `Bearer ${contractorToken}` },
      payload: { device_id: 'contractor-pc', pin: '1111' },
    });
    expect(pinBad.statusCode).toBe(401);
    expect(pinBad.json<{ error: { code: string } }>().error.code).toBe('PIN_INVALID');

    const pinOk = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/pin/verify',
      headers: { authorization: `Bearer ${contractorToken}` },
      payload: { device_id: 'contractor-pc', pin: '4826' },
    });
    expect(pinOk.statusCode).toBe(200);
    expect(pinOk.json<{ unlocked: boolean }>().unlocked).toBe(true);

    // 5 consecutive wrong attempts MUST trigger temporary cooldown (429 PIN_LOCKED) and NEVER wipe pinHash
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/pin/verify',
        headers: { authorization: `Bearer ${contractorToken}` },
        payload: { device_id: 'contractor-pc', pin: '9999' },
      });
      expect(failRes.statusCode).toBe(401);
    }
    const fifthFail = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/pin/verify',
      headers: { authorization: `Bearer ${contractorToken}` },
      payload: { device_id: 'contractor-pc', pin: '9999' },
    });
    expect(fifthFail.statusCode).toBe(429);
    expect(fifthFail.json<{ error: { code: string } }>().error.code).toBe('PIN_LOCKED');

    const lockedFollowUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/pin/verify',
      headers: { authorization: `Bearer ${contractorToken}` },
      payload: { device_id: 'contractor-pc', pin: '4826' },
    });
    expect(lockedFollowUp.statusCode).toBe(429);
    expect(lockedFollowUp.json<{ error: { code: string } }>().error.code).toBe('PIN_LOCKED');

    const contractorMeAfterLock = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${contractorToken}` },
    });
    expect(contractorMeAfterLock.statusCode).toBe(200);
    expect(
      contractorMeAfterLock.json<{ quick_unlock: { pin_configured: boolean } }>().quick_unlock
        .pin_configured,
    ).toBe(true);

    // 2. Cookie + CSRF enforcement check
    const cookieLogin = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.contractor.username,
      DEV_SEED_ACCOUNTS.contractor.password,
      'contractor-pc',
      true,
    );
    expect(cookieLogin.statusCode).toBe(200);
    const cookieLoginBody = cookieLogin.json<{ access_token: string; csrf_token: string }>();
    contractorToken = cookieLoginBody.access_token;

    const csrfFail = await app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/pin',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${cookieLoginBody.access_token}; ${CSRF_COOKIE_NAME}=${cookieLoginBody.csrf_token}`,
      },
    });
    expect(csrfFail.statusCode).toBe(403);
    expect(csrfFail.json<{ error: { code: string } }>().error.code).toBe('CSRF_TOKEN_INVALID');

    const csrfPass = await app.inject({
      method: 'DELETE',
      url: '/api/v1/auth/pin',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${cookieLoginBody.access_token}; ${CSRF_COOKIE_NAME}=${cookieLoginBody.csrf_token}`,
        'x-csrf-token': cookieLoginBody.csrf_token,
      },
    });
    expect(csrfPass.statusCode).toBe(200);

    // 3. Invite creation & one-time admin password reset code
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/invites',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        project_id: seeded.projectId,
        role: 'worker',
        max_uses: 1,
        expires_in_hours: 24,
        auto_approve: true,
      },
    });
    expect(inviteRes.statusCode).toBe(201);
    const inviteCode = inviteRes.json<{ code: string }>().code;

    const previewRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/invite/${inviteCode}`,
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json<{ valid: boolean; auto_approve: boolean }>().auto_approve).toBe(true);

    // Admin issues 8-char reset code for contractor -> reset revokes active session
    const resetCodeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${seeded.contractorUserId}/reset-code`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(resetCodeRes.statusCode).toBe(201);
    const resetCode = resetCodeRes.json<{ reset_code: string }>().reset_code;

    const doReset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password/reset',
      payload: {
        identifier: DEV_SEED_ACCOUNTS.contractor.mobile,
        code: resetCode,
        new_password: 'NewContractor#1405!',
        new_password_confirm: 'NewContractor#1405!',
      },
    });
    expect(doReset.statusCode).toBe(200);
    expect(
      doReset.json<{ sessions_revoked: boolean; pins_revoked: boolean }>().sessions_revoked,
    ).toBe(true);

    // Old contractor token is immediately dead
    const deadAfterReset = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${contractorToken}` },
    });
    expect(deadAfterReset.statusCode).toBe(401);

    // 4. Soft-deactivation immediately revokes ALL active sessions for Storekeeper (who currently has 2 live sessions!)
    const deactivateRes = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/users/${seeded.storekeeperUserId}/deactivate`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { reason: 'پایان ماموریت کارگاه' },
    });
    expect(deactivateRes.statusCode).toBe(200);
    const deactBody = deactivateRes.json<{
      deactivated: boolean;
      revoked_sessions_count: number;
      user: { status: string; deactivated_at: string | null };
    }>();
    expect(deactBody.deactivated).toBe(true);
    expect(deactBody.revoked_sessions_count).toBeGreaterThanOrEqual(2);
    expect(deactBody.user.status).toBe('suspended');
    expect(deactBody.user.deactivated_at).toBeTruthy();

    // Storekeeper's previously valid token is immediately rejected (401)
    const afterDeactMe = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${storekeeperToken}` },
    });
    expect(afterDeactMe.statusCode).toBe(401);

    // Storekeeper cannot log back in while deactivated (403)
    const afterDeactLogin = await loginAs(
      app,
      DEV_SEED_ACCOUNTS.storekeeper.email,
      DEV_SEED_ACCOUNTS.storekeeper.password,
      'sk-new-pc',
    );
    expect(afterDeactLogin.statusCode).toBe(403);
    expect(afterDeactLogin.json<{ error: { code: string } }>().error.code).toBe(
      'ACCOUNT_SUSPENDED',
    );

    // 5. Immutable audit logs captured key security events with human-readable actor & device fields
    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs?limit=200',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(auditRes.statusCode).toBe(200);
    const auditLogs = auditRes.json<{
      logs: Array<{
        event_type: string;
        actor_display_fa: string | null;
        actor_display_en: string | null;
        device_display_fa: string | null;
      }>;
    }>().logs;
    const eventTypes = new Set(auditLogs.map((l) => l.event_type));
    expect(eventTypes.has('register_submitted')).toBe(true);
    expect(eventTypes.has('otp_verified')).toBe(true);
    expect(eventTypes.has('user_approved')).toBe(true);
    expect(eventTypes.has('login_session_limit_blocked')).toBe(true);
    expect(eventTypes.has('cross_tenant_denied')).toBe(true);
    expect(eventTypes.has('user_deactivated')).toBe(true);

    const approveLog = auditLogs.find((l) => l.event_type === 'user_approved');
    expect(approveLog?.actor_display_fa).toContain('آرش ذوقی');
    expect(approveLog?.actor_display_en).toContain('Arash Zoghi');
  });

  it('supports full Org/Project/Unit/Warehouse/Location CRUD, soft-deleted unit re-creation, and 409 conflict codes', async () => {
    // 1. Duplicate organization code -> 409 ORG_CODE_EXISTS
    const dupOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/organizations',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { code: 'MD1', name_fa: 'تکراری', name_en: 'Duplicate' },
    });
    expect(dupOrg.statusCode).toBe(409);
    expect(dupOrg.json<{ error: { code: string } }>().error.code).toBe('ORG_CODE_EXISTS');

    // Create & edit organization MD2
    const createOrg = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/organizations',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { code: 'MD2', name_fa: 'مپنا توسعه دو', name_en: 'MAPNA Development 2' },
    });
    expect(createOrg.statusCode).toBe(201);
    const md2Id = createOrg.json<{ organization: { id: string } }>().organization.id;

    const editOrg = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/organizations/${md2Id}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name_fa: 'مپنا توسعه دو ویرایش‌شده' },
    });
    expect(editOrg.statusCode).toBe(200);
    expect(editOrg.json<{ organization: { nameFa: string } }>().organization.nameFa).toBe(
      'مپنا توسعه دو ویرایش‌شده',
    );

    // 2. Create project TH with 8 auto-seeded standard units + verify duplicate -> 409 PROJECT_CODE_EXISTS + edit
    const createTh = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        organization_id: md2Id,
        code: 'TH',
        name_fa: 'نیروگاه تربت حیدریه',
        name_en: 'Torbat Heydarieh Power Plant',
        registration_mode: 'open_with_approval',
        seed_standard_units: true,
      },
    });
    expect(createTh.statusCode).toBe(201);
    const thId = createTh.json<{ project: { id: string } }>().project.id;

    const thUnitsInit = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/projects/${thId}/units`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(thUnitsInit.statusCode).toBe(200);
    expect(thUnitsInit.json<{ units: unknown[] }>().units).toHaveLength(8);

    const dupTh = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        organization_id: md2Id,
        code: 'TH',
        name_fa: 'تکراری',
        name_en: 'Duplicate TH',
        registration_mode: 'open_with_approval',
        seed_standard_units: false,
      },
    });
    expect(dupTh.statusCode).toBe(409);
    expect(dupTh.json<{ error: { code: string } }>().error.code).toBe('PROJECT_CODE_EXISTS');

    const editTh = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/projects/${thId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name_fa: 'نیروگاه سیکل ترکیبی تربت حیدریه', status: 'active' },
    });
    expect(editTh.statusCode).toBe(200);

    // 3. Unit create -> active duplicate 409 UNIT_CODE_EXISTS -> edit -> soft-delete -> RE-CREATE exact same code!
    const createUnit = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${thId}/units`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { code: 'TURB1', name_fa: 'توربین کمکی ۱', name_en: 'Aux Turbine 1' },
    });
    expect(createUnit.statusCode).toBe(201);
    const unitId = createUnit.json<{ unit: { id: string } }>().unit.id;

    const dupActiveUnit = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${thId}/units`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { code: 'TURB1', name_fa: 'تکراری', name_en: 'Dup' },
    });
    expect(dupActiveUnit.statusCode).toBe(409);
    expect(dupActiveUnit.json<{ error: { code: string } }>().error.code).toBe('UNIT_CODE_EXISTS');

    const editUnit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/projects/${thId}/units/${unitId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name_fa: 'توربین کمکی ویرایش‌شده' },
    });
    expect(editUnit.statusCode).toBe(200);

    const delUnit = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/projects/${thId}/units/${unitId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(delUnit.statusCode).toBe(200);

    const recreateUnit = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${thId}/units`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { code: 'TURB1', name_fa: 'توربین کمکی بازسازی‌شده', name_en: 'Aux Turbine Reborn' },
    });
    expect(recreateUnit.statusCode).toBe(201);
    const recreatedBody = recreateUnit.json<{
      unit: { id: string; code: string; nameFa: string };
      reactivated: boolean;
    }>();
    expect(recreatedBody.reactivated).toBe(true);
    expect(recreatedBody.unit.nameFa).toBe('توربین کمکی بازسازی‌شده');

    // 4. Warehouse & Location CRUD on TH (create, duplicate 409, edit, delete, re-create)
    const createWh = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${thId}/warehouses`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        code: 'W1',
        name_fa: 'انبار بسته تربت',
        name_en: 'Closed Store',
        type: 'closed_store',
      },
    });
    expect(createWh.statusCode).toBe(201);
    const whId = createWh.json<{ warehouse: { id: string } }>().warehouse.id;

    const dupWh = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${thId}/warehouses`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { code: 'W1', name_fa: 'تکراری', name_en: 'Dup', type: 'closed_store' },
    });
    expect(dupWh.statusCode).toBe(409);
    expect(dupWh.json<{ error: { code: string } }>().error.code).toBe('WAREHOUSE_CODE_EXISTS');

    const editWh = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/projects/${thId}/warehouses/${whId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name_fa: 'انبار مرکزی تربت حیدریه' },
    });
    expect(editWh.statusCode).toBe(200);

    const createLoc = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${thId}/locations`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        warehouse_id: whId,
        code: 'W1-A1',
        level_label: 'قفسه A طبقه ۱',
        storage_class_mapna: 'C',
      },
    });
    expect(createLoc.statusCode).toBe(201);
    const createdLoc = createLoc.json<{
      location: { id: string; storageClassMapna: string };
    }>().location;
    expect(createdLoc.storageClassMapna).toBe('C');
    const locId = createdLoc.id;

    const dupLoc = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/projects/${thId}/locations`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        warehouse_id: whId,
        code: 'W1-A1',
        storage_class_mapna: 'B',
      },
    });
    expect(dupLoc.statusCode).toBe(409);
    expect(dupLoc.json<{ error: { code: string } }>().error.code).toBe('LOCATION_CODE_EXISTS');

    const delLoc = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/projects/${thId}/locations/${locId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(delLoc.statusCode).toBe(200);

    const delWh = await app.inject({
      method: 'DELETE',
      url: `/api/v1/admin/projects/${thId}/warehouses/${whId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(delWh.statusCode).toBe(200);
  });
});
