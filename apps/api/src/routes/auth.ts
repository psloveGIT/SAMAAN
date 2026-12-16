import { randomInt } from 'node:crypto';
import {
  DEFAULT_TRUSTED_EMAIL_DOMAINS,
  decideSessionAdmission,
  effectiveSessionLimit,
  evaluatePasswordStrength,
  isAllowedEmailDomain,
  isDisposableEmail,
  isTrustedEmail,
  isValidStrictEmail,
  LoginSchema,
  normalizeIranMobile,
  normalizeOtpCode,
  OtpSendRequestSchema,
  OtpVerifyRequestSchema,
  PasskeyRegisterRequestSchema,
  PasswordChangeRequestSchema,
  PasswordForgotRequestSchema,
  PasswordResetRequestSchema,
  PinSetupRequestSchema,
  PinVerifyRequestSchema,
  ProjectAccessRequestSchema,
  RegisterApiRequestSchema,
  toLatinDigits,
  toPersianDigits,
  UuidSchema,
  uuidv7,
} from '@samaan/shared';
import { and, desc, eq, gt, isNull, ne, or } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { extractRequestMeta, recordAuthAudit, serializeUser, type UserRow } from '../auth/audit.js';
import {
  type AuthenticatedContext,
  CSRF_COOKIE_NAME,
  getAuthContext,
  SESSION_COOKIE_NAME,
  type SecurityGuards,
  sendApiError,
} from '../auth/context.js';
import {
  generateNumericOtp,
  generateOpaqueToken,
  hmacSha256Hex,
  serializeCookie,
  timingSafeEqualHex,
} from '../auth/crypto.js';
import { hasValidEmailMxRecord } from '../auth/emailMx.js';
import type { PasswordHasher } from '../auth/password.js';
import type { SlidingWindowRateLimiter } from '../auth/rateLimit.js';
import type { ApiConfig } from '../config.js';
import type { DbHandle } from '../db/client.js';
import {
  captchaChallenges,
  devices,
  invites,
  organizations,
  otpCodes,
  passwordResetCodes,
  projectMemberships,
  projects,
  registrationRequests,
  sessions,
  users,
  webauthnCredentials,
} from '../db/schema.js';

export interface OtpDispatchPayload {
  target: string;
  channel: 'email' | 'sms';
  purpose: 'registration' | 'password_reset' | 'verify_contact';
  code: string;
  expiresAt: Date;
}

export type OtpDispatcher = (payload: OtpDispatchPayload) => void | Promise<void>;

export interface AuthRoutesDeps {
  db: DbHandle;
  config: ApiConfig;
  guards: SecurityGuards;
  hasher: PasswordHasher;
  rateLimiter: SlidingWindowRateLimiter;
  rateLimitEnabled: boolean;
  otpDispatcher?: OtpDispatcher;
}

const CAPTCHA_TTL_MS = 10 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const LOCKOUT_MAX_ATTEMPTS = 10;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const PIN_MAX_ATTEMPTS = 5;
const PIN_COOLDOWN_MS = 5 * 60 * 1000;
const DEV_FALLBACK_DEVICE_ID = 'dev-default-device';

function setSessionCookies(
  reply: FastifyReply,
  config: ApiConfig,
  sessionToken: string,
  csrfToken: string,
  maxAgeSeconds: number,
): void {
  const isProd = config.nodeEnv === 'production';
  const sessionCookie = serializeCookie(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'Strict',
    path: '/',
    maxAgeSeconds,
  });
  const csrfCookie = serializeCookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'Strict',
    path: '/',
    maxAgeSeconds,
  });
  reply.header('set-cookie', [sessionCookie, csrfCookie]);
}

function clearSessionCookies(reply: FastifyReply, config: ApiConfig): void {
  const isProd = config.nodeEnv === 'production';
  reply.header('set-cookie', [
    serializeCookie(SESSION_COOKIE_NAME, '', {
      httpOnly: true,
      secure: isProd,
      sameSite: 'Strict',
      path: '/',
      maxAgeSeconds: 0,
    }),
    serializeCookie(CSRF_COOKIE_NAME, '', {
      httpOnly: false,
      secure: isProd,
      sameSite: 'Strict',
      path: '/',
      maxAgeSeconds: 0,
    }),
  ]);
}

async function findUserByIdentifier(db: DbHandle, rawIdentifier: string): Promise<UserRow | null> {
  const trimmed = rawIdentifier.trim();
  const normalizedMobile = normalizeIranMobile(trimmed);
  if (normalizedMobile) {
    const [byMobile] = await db.orm
      .select()
      .from(users)
      .where(eq(users.mobile, normalizedMobile))
      .limit(1);
    if (byMobile) return byMobile;
  }

  const lower = trimmed.toLowerCase();
  const [byEmailOrUsername] = await db.orm
    .select()
    .from(users)
    .where(or(eq(users.emailNorm, lower), eq(users.usernameNorm, lower)))
    .limit(1);

  return byEmailOrUsername ?? null;
}

function normalizeOtpTarget(target: string, channel: 'email' | 'sms'): string | null {
  if (channel === 'sms') {
    return normalizeIranMobile(target);
  }
  const email = target.trim().toLowerCase();
  if (!email.includes('@') || !email.includes('.')) {
    return null;
  }
  return email;
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthRoutesDeps): void {
  const { db, config, guards, hasher, rateLimiter, rateLimitEnabled, otpDispatcher } = deps;

  async function issueOtp(params: {
    userId: string | null;
    target: string;
    channel: 'email' | 'sms';
    purpose: 'registration' | 'password_reset' | 'verify_contact';
  }): Promise<{ expiresAt: Date }> {
    const code = generateNumericOtp(6);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
    const codeHash = hmacSha256Hex(config.authSecret, `${params.purpose}:${params.target}:${code}`);

    // Invalidate any prior unconsumed OTP for same target+purpose
    await db.orm
      .update(otpCodes)
      .set({ consumedAt: now })
      .where(
        and(
          eq(otpCodes.target, params.target),
          eq(otpCodes.purpose, params.purpose),
          isNull(otpCodes.consumedAt),
        ),
      );

    await db.orm.insert(otpCodes).values({
      id: uuidv7(),
      userId: params.userId,
      target: params.target,
      channel: params.channel,
      purpose: params.purpose,
      codeHash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt,
      createdAt: now,
    });

    if (otpDispatcher) {
      await otpDispatcher({
        target: params.target,
        channel: params.channel,
        purpose: params.purpose,
        code,
        expiresAt,
      });
    }

    return { expiresAt };
  }

  // 1. Local math captcha (zero third-party origin!)
  app.get('/api/v1/auth/captcha', async (request, reply) => {
    const a = randomInt(2, 19);
    const b = randomInt(2, 15);
    const answer = String(a + b);
    const captchaId = uuidv7();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CAPTCHA_TTL_MS);
    const answerHash = hmacSha256Hex(config.authSecret, `${captchaId}:${answer}`);
    const meta = extractRequestMeta(request);

    await db.orm.insert(captchaChallenges).values({
      id: captchaId,
      answerHash,
      expiresAt,
      ipAddress: meta.ipAddress,
      createdAt: now,
    });

    return reply.status(200).send({
      captcha_id: captchaId,
      question_fa: `${toPersianDigits(String(a))} + ${toPersianDigits(String(b))} = ؟`,
      question_en: `${a} + ${b} = ?`,
      expires_at: expiresAt.toISOString(),
    });
  });

  // 2. Public list of open_with_approval projects for /register dropdown
  app.get('/api/v1/auth/projects', async (_request, reply) => {
    const rows = await db.orm
      .select({
        id: projects.id,
        code: projects.code,
        name_fa: projects.nameFa,
        name_en: projects.nameEn,
        registration_mode: projects.registrationMode,
        organization_id: organizations.id,
        organization_code: organizations.code,
        organization_name_fa: organizations.nameFa,
        organization_name_en: organizations.nameEn,
      })
      .from(projects)
      .innerJoin(organizations, eq(projects.organizationId, organizations.id))
      .where(
        and(
          eq(projects.status, 'active'),
          eq(projects.registrationMode, 'open_with_approval'),
          isNull(projects.deletedAt),
          isNull(organizations.deletedAt),
        ),
      );

    return reply.status(200).send({ projects: rows });
  });

  // 3. Invite code preview (without consuming)
  app.get('/api/v1/auth/invite/:code', async (request, reply) => {
    const { code } = request.params as { code: string };
    const normalized = toLatinDigits(code).trim().toUpperCase();
    const codeHash = hmacSha256Hex(config.authSecret, `invite:${normalized}`);
    const now = new Date();

    const [row] = await db.orm
      .select({
        id: invites.id,
        projectId: invites.projectId,
        role: invites.role,
        maxUses: invites.maxUses,
        uses: invites.uses,
        expiresAt: invites.expiresAt,
        autoApprove: invites.autoApprove,
        revokedAt: invites.revokedAt,
        projectCode: projects.code,
        projectNameFa: projects.nameFa,
        projectNameEn: projects.nameEn,
      })
      .from(invites)
      .innerJoin(projects, eq(invites.projectId, projects.id))
      .where(eq(invites.codeHash, codeHash))
      .limit(1);

    if (!row || row.revokedAt !== null || row.expiresAt <= now || row.uses >= row.maxUses) {
      return sendApiError(
        reply,
        404,
        'INVITE_INVALID',
        'کد دعوت نامعتبر، منقضی یا تکمیل ظرفیت شده است.',
      );
    }

    return reply.status(200).send({
      valid: true,
      project_id: row.projectId,
      project_code: row.projectCode,
      project_name_fa: row.projectNameFa,
      project_name_en: row.projectNameEn,
      role: row.role,
      auto_approve: row.autoApprove,
      expires_at: row.expiresAt.toISOString(),
    });
  });

  // 4. Self-Registration (docs/10)
  app.post('/api/v1/auth/register', async (request, reply) => {
    const meta = extractRequestMeta(request);

    if (rateLimitEnabled) {
      const ipLimit = rateLimiter.consume(`register:ip:${meta.ipAddress}`, 5, 60 * 60 * 1000);
      if (!ipLimit.allowed) {
        return sendApiError(
          reply,
          429,
          'RATE_LIMIT_EXCEEDED',
          'تعداد درخواست‌های ثبت‌نام از این آدرس بیش از حد مجاز است. لطفاً بعداً تلاش کنید.',
          { retry_after_seconds: ipLimit.retryAfterSeconds },
        );
      }
    }

    // Check email format & disposable email early for explicit error codes
    const rawBody = request.body as Record<string, unknown> | null;
    if (rawBody && typeof rawBody.email === 'string' && rawBody.email.trim().length > 0) {
      const rawEmail = rawBody.email.trim();
      if (!isValidStrictEmail(rawEmail)) {
        return sendApiError(
          reply,
          400,
          'INVALID_EMAIL_FORMAT',
          'فرمت نشانی ایمیل معتبر نیست. فقط حروف و اعداد انگلیسی مجاز است.',
        );
      }
      if (isDisposableEmail(rawEmail)) {
        return sendApiError(
          reply,
          400,
          'DISPOSABLE_EMAIL_REJECTED',
          'استفاده از ایمیل‌های موقت و یک‌بارمصرف مجاز نیست.',
        );
      }
    }

    const parsed = RegisterApiRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات ثبت‌نام نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const input = parsed.data;
    const now = new Date();

    if (rateLimitEnabled) {
      const mobileLimit = rateLimiter.consume(
        `register:mobile:${input.mobile}`,
        3,
        24 * 60 * 60 * 1000,
      );
      if (!mobileLimit.allowed) {
        return sendApiError(
          reply,
          429,
          'RATE_LIMIT_EXCEEDED',
          'تعداد درخواست ثبت‌نام برای این شماره همراه بیش از حد مجاز روزانه است.',
          { retry_after_seconds: mobileLimit.retryAfterSeconds },
        );
      }
    }

    // Verify & consume local math captcha
    const captchaId = input.captcha_id;
    const captchaAnswer = input.captcha_answer;
    if (!captchaId || !captchaAnswer) {
      return sendApiError(reply, 400, 'CAPTCHA_INVALID', 'کد امنیتی ارسال نشده است.');
    }

    const [challenge] = await db.orm
      .select()
      .from(captchaChallenges)
      .where(
        and(
          eq(captchaChallenges.id, captchaId),
          isNull(captchaChallenges.consumedAt),
          gt(captchaChallenges.expiresAt, now),
        ),
      )
      .limit(1);

    if (!challenge) {
      return sendApiError(reply, 400, 'CAPTCHA_INVALID', 'کد امنیتی منقضی یا نامعتبر است.');
    }

    const normalizedAnswer = toLatinDigits(captchaAnswer).replace(/\s+/g, '');
    const expectedHash = hmacSha256Hex(config.authSecret, `${captchaId}:${normalizedAnswer}`);
    if (!timingSafeEqualHex(expectedHash, challenge.answerHash)) {
      return sendApiError(reply, 400, 'CAPTCHA_INVALID', 'پاسخ معادله امنیتی نادرست است.');
    }

    await db.orm
      .update(captchaChallenges)
      .set({ consumedAt: now })
      .where(eq(captchaChallenges.id, captchaId));

    // Resolve target project via invite_code OR project_id
    let targetProjectId = input.project_id ?? null;
    let matchedInvite: typeof invites.$inferSelect | null = null;
    let effectiveRequestedRole = input.requested_role;

    if (input.invite_code) {
      const normCode = toLatinDigits(input.invite_code).trim().toUpperCase();
      const codeHash = hmacSha256Hex(config.authSecret, `invite:${normCode}`);
      const [inv] = await db.orm
        .select()
        .from(invites)
        .where(eq(invites.codeHash, codeHash))
        .limit(1);

      if (!inv || inv.revokedAt !== null || inv.expiresAt <= now || inv.uses >= inv.maxUses) {
        return sendApiError(
          reply,
          400,
          'INVITE_INVALID',
          'کد دعوت نامعتبر، منقضی یا تکمیل ظرفیت شده است.',
        );
      }
      matchedInvite = inv;
      targetProjectId = inv.projectId;
      effectiveRequestedRole = inv.role as typeof input.requested_role;
    }

    if (!targetProjectId) {
      return sendApiError(reply, 400, 'PROJECT_REQUIRED', 'انتخاب پروژه یا کد دعوت الزامی است.');
    }

    const [projectRow] = await db.orm
      .select()
      .from(projects)
      .where(and(eq(projects.id, targetProjectId), isNull(projects.deletedAt)))
      .limit(1);

    if (projectRow?.status !== 'active') {
      return sendApiError(
        reply,
        404,
        'PROJECT_NOT_FOUND',
        'پروژه انتخاب‌شده یافت نشد یا فعال نیست.',
      );
    }

    if (!matchedInvite) {
      if (projectRow.registrationMode === 'closed') {
        return sendApiError(reply, 403, 'REGISTRATION_CLOSED', 'ثبت‌نام برای این پروژه بسته است.');
      }
      if (projectRow.registrationMode === 'invite_only') {
        return sendApiError(
          reply,
          403,
          'INVITE_REQUIRED',
          'ثبت‌نام در این پروژه فقط از طریق کد دعوت مجاز است.',
        );
      }
    }

    // Verification channel check (if email_otp is active, email is required)
    if (config.authVerificationMode === 'email_otp' && !input.email) {
      return sendApiError(
        reply,
        400,
        'EMAIL_REQUIRED_FOR_OTP',
        'برای دریافت کد تأیید ایمیل، وارد کردن نشانی ایمیل الزامی است.',
      );
    }

    // Enforce locked owner email domain allowlist (corporate + trusted providers + project trusted domains)
    if (input.email) {
      if (!isAllowedEmailDomain(input.email, projectRow.trustedEmailDomains)) {
        return sendApiError(
          reply,
          400,
          'EMAIL_DOMAIN_NOT_ALLOWED',
          'فقط ایمیل سازمانی (@mapnagroup.com) یا ارائه‌دهندگان معتبر ایمیل (مانند Gmail، Yahoo، Outlook، iCloud) مجاز است.',
        );
      }
      const mxOk = await hasValidEmailMxRecord(input.email, {
        enabled: config.authCheckEmailMx,
      });
      if (!mxOk) {
        return sendApiError(
          reply,
          400,
          'EMAIL_DOMAIN_NO_MX',
          'دامنه ایمیل واردشده قابلیت دریافت ایمیل ندارد.',
        );
      }
    }

    // Uniqueness checks
    const emailNorm = input.email ? input.email.trim().toLowerCase() : null;
    const usernameNorm = input.username ? input.username.trim().toLowerCase() : null;

    const [dupMobile] = await db.orm
      .select({ id: users.id })
      .from(users)
      .where(eq(users.mobile, input.mobile))
      .limit(1);
    if (dupMobile) {
      return sendApiError(
        reply,
        409,
        'DUPLICATE_MOBILE',
        'این شماره همراه قبلاً در سامانه ثبت شده است.',
      );
    }

    if (emailNorm) {
      const [dupEmail] = await db.orm
        .select({ id: users.id })
        .from(users)
        .where(eq(users.emailNorm, emailNorm))
        .limit(1);
      if (dupEmail) {
        return sendApiError(
          reply,
          409,
          'DUPLICATE_EMAIL',
          'این نشانی ایمیل قبلاً در سامانه ثبت شده است.',
        );
      }
    }

    if (usernameNorm) {
      const [dupUser] = await db.orm
        .select({ id: users.id })
        .from(users)
        .where(eq(users.usernameNorm, usernameNorm))
        .limit(1);
      if (dupUser) {
        return sendApiError(
          reply,
          409,
          'DUPLICATE_USERNAME',
          'این نام کاربری قبلاً انتخاب شده است.',
        );
      }
    }

    const trustedDomains =
      projectRow.trustedEmailDomains.length > 0
        ? projectRow.trustedEmailDomains
        : DEFAULT_TRUSTED_EMAIL_DOMAINS;
    const trustedBadge = input.email ? isTrustedEmail(input.email, trustedDomains) : false;

    const needsOtp = config.authVerificationMode !== 'none';
    const autoApprove = Boolean(matchedInvite?.autoApprove);
    const initialUserStatus = needsOtp
      ? 'pending_verification'
      : autoApprove
        ? 'active'
        : 'pending_approval';
    const initialMembershipStatus = !needsOtp && autoApprove ? 'active' : 'pending';
    const initialRequestStatus = !needsOtp && autoApprove ? 'approved' : 'pending';

    const passwordHash = await hasher.hash(input.password);
    const userId = uuidv7();
    const membershipId = uuidv7();
    const requestId = uuidv7();

    const [createdUser] = await db.orm
      .insert(users)
      .values({
        id: userId,
        fullNameFa: input.full_name_fa,
        fullNameEn: input.full_name_en ?? null,
        mobile: input.mobile,
        email: input.email ?? null,
        emailNorm,
        username: usernameNorm,
        usernameNorm,
        passwordHash,
        jobTitle: input.job_title,
        organizationText: input.organization_text,
        status: initialUserStatus,
        isOwner: false,
        allowMultiSession: false,
        maxActiveSessions: 1,
        trustedEmailBadge: trustedBadge,
        mustChangePassword: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!createdUser) {
      return sendApiError(reply, 500, 'USER_CREATE_FAILED', 'خطا در ایجاد حساب کاربری.');
    }

    await db.orm.insert(projectMemberships).values({
      id: membershipId,
      userId,
      projectId: projectRow.id,
      role: effectiveRequestedRole,
      requestedRole: effectiveRequestedRole,
      status: initialMembershipStatus,
      approvedAt: initialMembershipStatus === 'active' ? now : null,
      createdAt: now,
      updatedAt: now,
    });

    await db.orm.insert(registrationRequests).values({
      id: requestId,
      userId,
      projectId: projectRow.id,
      inviteId: matchedInvite?.id ?? null,
      requestedRole: effectiveRequestedRole,
      jobTitle: input.job_title,
      organizationText: input.organization_text,
      status: initialRequestStatus,
      reviewedAt: initialRequestStatus === 'approved' ? now : null,
      createdAt: now,
      updatedAt: now,
    });

    if (matchedInvite) {
      await db.orm
        .update(invites)
        .set({ uses: matchedInvite.uses + 1 })
        .where(eq(invites.id, matchedInvite.id));
    }

    let otpChannel: 'email' | 'sms' | null = null;
    if (needsOtp) {
      otpChannel = config.authVerificationMode === 'email_otp' ? 'email' : 'sms';
      const target = otpChannel === 'email' ? (emailNorm ?? '') : input.mobile;
      await issueOtp({
        userId,
        target,
        channel: otpChannel,
        purpose: 'registration',
      });
      await recordAuthAudit(db, {
        eventType: 'otp_sent',
        actorUserId: userId,
        targetUserId: userId,
        projectId: projectRow.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        metadata: { channel: otpChannel, purpose: 'registration' },
      });
    }

    await recordAuthAudit(db, {
      eventType: 'register_submitted',
      actorUserId: userId,
      targetUserId: userId,
      projectId: projectRow.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      entityType: 'user',
      entityId: userId,
      metadata: {
        status: initialUserStatus,
        requested_role: effectiveRequestedRole,
        trusted_email_badge: trustedBadge,
        used_invite: Boolean(matchedInvite),
        auto_approved: autoApprove && !needsOtp,
      },
    });

    return reply.status(201).send({
      user: serializeUser(createdUser),
      registration_request_id: requestId,
      project_id: projectRow.id,
      verification_required: needsOtp,
      verification_channel: otpChannel,
      auto_approved: !needsOtp && autoApprove,
    });
  });

  // 5. Send / Resend 6-digit OTP
  app.post('/api/v1/auth/otp/send', async (request, reply) => {
    const meta = extractRequestMeta(request);
    const parsed = OtpSendRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات ارسال کد تأیید نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const { channel, purpose } = parsed.data;
    const target = normalizeOtpTarget(parsed.data.target, channel);
    if (!target) {
      return sendApiError(reply, 400, 'INVALID_TARGET', 'مقصد ارسال کد تأیید نامعتبر است.');
    }

    if (rateLimitEnabled) {
      const targetLimit = rateLimiter.consume(`otp:target:${target}`, 10, 24 * 60 * 60 * 1000);
      if (!targetLimit.allowed) {
        return sendApiError(
          reply,
          429,
          'OTP_RATE_LIMIT',
          'سقف مجاز ارسال روزانه کد تأیید برای این نشانی تکمیل شده است.',
          { retry_after_seconds: targetLimit.retryAfterSeconds },
        );
      }
    }

    const userRow = await findUserByIdentifier(db, target);
    const { expiresAt } = await issueOtp({
      userId: userRow?.id ?? null,
      target,
      channel,
      purpose,
    });

    await recordAuthAudit(db, {
      eventType: 'otp_sent',
      actorUserId: userRow?.id ?? null,
      targetUserId: userRow?.id ?? null,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      metadata: { channel, purpose },
    });

    return reply.status(200).send({
      sent: true,
      channel,
      purpose,
      expires_at: expiresAt.toISOString(),
    });
  });

  // 6. Verify 6-digit OTP
  app.post('/api/v1/auth/otp/verify', async (request, reply) => {
    const meta = extractRequestMeta(request);
    const parsed = OtpVerifyRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'کد تأیید یا نشانی واردشده نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const { code, purpose } = parsed.data;
    const rawTarget = parsed.data.target.trim();
    const target = normalizeIranMobile(rawTarget) ?? rawTarget.toLowerCase();
    const now = new Date();

    const [otpRow] = await db.orm
      .select()
      .from(otpCodes)
      .where(
        and(
          eq(otpCodes.target, target),
          eq(otpCodes.purpose, purpose),
          isNull(otpCodes.consumedAt),
          gt(otpCodes.expiresAt, now),
        ),
      )
      .orderBy(desc(otpCodes.createdAt))
      .limit(1);

    if (!otpRow) {
      await recordAuthAudit(db, {
        eventType: 'otp_failed',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        reason: 'otp_not_found_or_expired',
        metadata: { purpose },
      });
      return sendApiError(reply, 400, 'OTP_INVALID', 'کد تأیید نامعتبر یا منقضی شده است.');
    }

    if (otpRow.attempts >= otpRow.maxAttempts) {
      return sendApiError(
        reply,
        429,
        'OTP_MAX_ATTEMPTS',
        'تعداد تلاش‌های ناموفق برای کد تأیید به سقف مجاز رسید. کد جدید دریافت کنید.',
      );
    }

    const providedHash = hmacSha256Hex(config.authSecret, `${purpose}:${target}:${code}`);
    if (!timingSafeEqualHex(providedHash, otpRow.codeHash)) {
      await db.orm
        .update(otpCodes)
        .set({ attempts: otpRow.attempts + 1 })
        .where(eq(otpCodes.id, otpRow.id));

      await recordAuthAudit(db, {
        eventType: 'otp_failed',
        targetUserId: otpRow.userId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        reason: 'otp_code_mismatch',
        metadata: { purpose, attempts: otpRow.attempts + 1 },
      });
      return sendApiError(reply, 400, 'OTP_INVALID', 'کد تأیید واردشده نادرست است.');
    }

    await db.orm.update(otpCodes).set({ consumedAt: now }).where(eq(otpCodes.id, otpRow.id));

    let nextUserStatus: string | null = null;
    if (purpose === 'registration' && otpRow.userId) {
      const [userRow] = await db.orm
        .select()
        .from(users)
        .where(eq(users.id, otpRow.userId))
        .limit(1);

      if (userRow && userRow.status === 'pending_verification') {
        // Check whether an auto-approve invite backs this registration
        const [reqRow] = await db.orm
          .select()
          .from(registrationRequests)
          .where(eq(registrationRequests.userId, userRow.id))
          .orderBy(desc(registrationRequests.createdAt))
          .limit(1);

        let shouldAutoApprove = false;
        if (reqRow?.inviteId) {
          const [inv] = await db.orm
            .select()
            .from(invites)
            .where(eq(invites.id, reqRow.inviteId))
            .limit(1);
          shouldAutoApprove = Boolean(inv?.autoApprove);
        }

        nextUserStatus = shouldAutoApprove ? 'active' : 'pending_approval';
        await db.orm
          .update(users)
          .set({ status: nextUserStatus, updatedAt: now })
          .where(eq(users.id, userRow.id));

        if (shouldAutoApprove && reqRow) {
          await db.orm
            .update(projectMemberships)
            .set({ status: 'active', approvedAt: now, updatedAt: now })
            .where(
              and(
                eq(projectMemberships.userId, userRow.id),
                eq(projectMemberships.projectId, reqRow.projectId),
              ),
            );
          await db.orm
            .update(registrationRequests)
            .set({ status: 'approved', reviewedAt: now, updatedAt: now })
            .where(eq(registrationRequests.id, reqRow.id));
        }
      } else if (userRow) {
        nextUserStatus = userRow.status;
      }
    }

    await recordAuthAudit(db, {
      eventType: 'otp_verified',
      actorUserId: otpRow.userId,
      targetUserId: otpRow.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      metadata: { purpose, next_user_status: nextUserStatus },
    });

    return reply.status(200).send({
      verified: true,
      purpose,
      user_status: nextUserStatus,
    });
  });

  // 7. Login with max_active_sessions enforcement & structured SESSION_LIMIT_REACHED handling
  app.post('/api/v1/auth/login', async (request, reply) => {
    const meta = extractRequestMeta(request);
    const parsed = LoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات ورود نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const input = parsed.data;
    const now = new Date();
    const userRow = await findUserByIdentifier(db, input.identifier);

    if (!userRow) {
      await recordAuthAudit(db, {
        eventType: 'login_failed',
        deviceId: input.device_id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        reason: 'unknown_identifier',
      });
      return sendApiError(
        reply,
        401,
        'INVALID_CREDENTIALS',
        'شناسه کاربری یا رمز عبور نادرست است.',
      );
    }

    // Lockout check
    if (userRow.lockedUntil && userRow.lockedUntil > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((userRow.lockedUntil.getTime() - now.getTime()) / 1000),
      );
      return sendApiError(
        reply,
        429,
        'ACCOUNT_LOCKED',
        'حساب به دلیل تلاش‌های ناموفق متوالی موقتاً قفل شده است. ۱۵ دقیقه بعد تلاش کنید.',
        { retry_after_seconds: retryAfterSeconds, locked_until: userRow.lockedUntil.toISOString() },
      );
    }

    const passwordOk = await hasher.verify(input.password, userRow.passwordHash);
    if (!passwordOk) {
      const nextAttempts = userRow.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= LOCKOUT_MAX_ATTEMPTS;
      const lockedUntil = shouldLock ? new Date(now.getTime() + LOCKOUT_DURATION_MS) : null;

      await db.orm
        .update(users)
        .set({
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil,
          updatedAt: now,
        })
        .where(eq(users.id, userRow.id));

      await recordAuthAudit(db, {
        eventType: shouldLock ? 'login_locked' : 'login_failed',
        targetUserId: userRow.id,
        deviceId: input.device_id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        reason: shouldLock ? 'max_failed_attempts_locked' : 'invalid_password',
        metadata: { attempts: nextAttempts },
      });

      if (shouldLock) {
        return sendApiError(
          reply,
          429,
          'ACCOUNT_LOCKED',
          'به دلیل ۱۰ بار ورود ناموفق، حساب به مدت ۱۵ دقیقه قفل شد.',
          { retry_after_seconds: Math.floor(LOCKOUT_DURATION_MS / 1000) },
        );
      }

      return sendApiError(
        reply,
        401,
        'INVALID_CREDENTIALS',
        'شناسه کاربری یا رمز عبور نادرست است.',
      );
    }

    // Status checks
    if (userRow.deactivatedAt !== null || userRow.status === 'suspended') {
      return sendApiError(
        reply,
        403,
        'ACCOUNT_SUSPENDED',
        'حساب کاربری غیرفعال شده است. با مدیر سامانه تماس بگیرید.',
      );
    }
    if (userRow.status === 'rejected') {
      return sendApiError(
        reply,
        403,
        'ACCOUNT_REJECTED',
        'درخواست عضویت این حساب توسط مدیر رد شده است.',
      );
    }
    if (userRow.status === 'pending_verification') {
      return sendApiError(
        reply,
        403,
        'VERIFICATION_REQUIRED',
        'ابتدا کد تأیید ۶ رقمی ارسال‌شده به ایمیل یا موبایل خود را وارد کنید.',
      );
    }

    // Enforce max_active_sessions policy across other active devices
    const liveSessions = await db.orm
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, userRow.id),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
        ),
      );

    const sameDeviceSessions = liveSessions.filter((s) => s.deviceId === input.device_id);
    const otherDeviceSessions = liveSessions.filter((s) => s.deviceId !== input.device_id);

    const policy = {
      allow_multi_session: userRow.allowMultiSession,
      max_active_sessions: userRow.maxActiveSessions,
    };
    const limit = effectiveSessionLimit(policy);
    const admission = decideSessionAdmission(
      policy,
      otherDeviceSessions.map((s) => ({
        id: s.id,
        last_seen_at: s.lastSeenAt.toISOString(),
        revoked_at: null,
      })),
    );

    if (admission.revokeSessionIds.length > 0 && !input.force_replace) {
      await recordAuthAudit(db, {
        eventType: 'login_session_limit_blocked',
        actorUserId: userRow.id,
        targetUserId: userRow.id,
        deviceId: input.device_id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: false,
        reason: 'session_limit_reached',
        metadata: {
          limit,
          active_count: otherDeviceSessions.length,
        },
      });

      return sendApiError(
        reply,
        409,
        'SESSION_LIMIT_REACHED',
        'حداکثر تعداد نشست‌های فعال مجاز برای این حساب تکمیل شده است. برای جایگزینی نشست قبلی تأیید کنید.',
        {
          max_active_sessions: limit,
          active_session_count: otherDeviceSessions.length,
          allow_multi_session: userRow.allowMultiSession,
          active_sessions: otherDeviceSessions.map((s) => ({
            id: s.id,
            device_id: s.deviceId,
            device_label: s.deviceLabel ?? null,
            last_seen_at: s.lastSeenAt.toISOString(),
            created_at: s.createdAt.toISOString(),
          })),
        },
      );
    }

    const revokedIds: string[] = [];
    for (const oldId of admission.revokeSessionIds) {
      await db.orm
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'session_limit_replaced' })
        .where(eq(sessions.id, oldId));
      revokedIds.push(oldId);
    }

    for (const sameDev of sameDeviceSessions) {
      await db.orm
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'device_relogin' })
        .where(eq(sessions.id, sameDev.id));
    }

    // Load user memberships (active memberships for default project selection)
    const userMemberships = await db.orm
      .select({
        id: projectMemberships.id,
        project_id: projectMemberships.projectId,
        project_code: projects.code,
        project_name_fa: projects.nameFa,
        project_name_en: projects.nameEn,
        role: projectMemberships.role,
        status: projectMemberships.status,
        expires_at: projectMemberships.expiresAt,
      })
      .from(projectMemberships)
      .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
      .where(and(eq(projectMemberships.userId, userRow.id), isNull(projects.deletedAt)));

    const activeMembership =
      userRow.status === 'active'
        ? userMemberships.find(
            (m) => m.status === 'active' && (m.expires_at === null || m.expires_at > now),
          )
        : undefined;

    const ttlSeconds = input.remember_me
      ? config.rememberTtlDays * 24 * 60 * 60
      : config.sessionTtlHours * 60 * 60;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const sessionToken = generateOpaqueToken(32);
    const csrfToken = generateOpaqueToken(24);
    const sessionId = uuidv7();

    await db.orm.insert(sessions).values({
      id: sessionId,
      userId: userRow.id,
      activeProjectId: activeMembership?.project_id ?? null,
      tokenHash: hmacSha256Hex(config.authSecret, sessionToken),
      csrfTokenHash: hmacSha256Hex(config.authSecret, csrfToken),
      deviceId: input.device_id,
      deviceLabel: input.device_label ?? null,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      rememberMe: input.remember_me,
      expiresAt,
      createdAt: now,
      lastSeenAt: now,
    });

    // Reset failed login counter
    if (userRow.failedLoginAttempts > 0 || userRow.lockedUntil !== null) {
      await db.orm
        .update(users)
        .set({ failedLoginAttempts: 0, lockedUntil: null, updatedAt: now })
        .where(eq(users.id, userRow.id));
    }

    if (revokedIds.length > 0) {
      await recordAuthAudit(db, {
        eventType: 'login_session_replaced',
        actorUserId: userRow.id,
        targetUserId: userRow.id,
        sessionId,
        deviceId: input.device_id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        metadata: { revoked_session_ids: revokedIds },
      });
    }

    await recordAuthAudit(db, {
      eventType: 'login_success',
      actorUserId: userRow.id,
      targetUserId: userRow.id,
      projectId: activeMembership?.project_id ?? null,
      sessionId,
      deviceId: input.device_id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      metadata: {
        remember_me: input.remember_me,
        pending_approval: userRow.status === 'pending_approval',
      },
    });

    setSessionCookies(reply, config, sessionToken, csrfToken, ttlSeconds);

    return reply.status(200).send({
      access_token: sessionToken,
      csrf_token: csrfToken,
      pending_approval: userRow.status === 'pending_approval',
      revoked_session_ids: revokedIds,
      session: {
        id: sessionId,
        device_id: input.device_id,
        device_label: input.device_label ?? null,
        active_project_id: activeMembership?.project_id ?? null,
        expires_at: expiresAt.toISOString(),
      },
      user: serializeUser(userRow),
      memberships: userMemberships.map((m) => ({
        ...m,
        expires_at: m.expires_at ? m.expires_at.toISOString() : null,
      })),
    });
  });

  // 8. Logout
  app.post(
    '/api/v1/auth/logout',
    { preHandler: guards.requireAuth({ allowPending: true }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const now = new Date();

      await db.orm
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'user_logout' })
        .where(eq(sessions.id, auth.session.id));

      await recordAuthAudit(db, {
        eventType: 'logout',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      clearSessionCookies(reply, config);
      return reply.status(200).send({ logged_out: true });
    },
  );

  async function buildMePayload(auth: AuthenticatedContext) {
    const now = new Date();

    const allMemberships = await db.orm
      .select({
        id: projectMemberships.id,
        project_id: projectMemberships.projectId,
        project_code: projects.code,
        project_name_fa: projects.nameFa,
        project_name_en: projects.nameEn,
        role: projectMemberships.role,
        status: projectMemberships.status,
        expires_at: projectMemberships.expiresAt,
      })
      .from(projectMemberships)
      .innerJoin(projects, eq(projectMemberships.projectId, projects.id))
      .where(and(eq(projectMemberships.userId, auth.user.id), isNull(projects.deletedAt)));

    const deviceRows = await db.orm
      .select()
      .from(devices)
      .where(
        and(
          eq(devices.userId, auth.user.id),
          or(
            eq(devices.deviceId, auth.session.deviceId),
            eq(devices.deviceId, DEV_FALLBACK_DEVICE_ID),
          ),
          isNull(devices.revokedAt),
        ),
      );
    const deviceRow =
      deviceRows.find((d) => d.deviceId === auth.session.deviceId) ??
      deviceRows.find((d) => d.deviceId === DEV_FALLBACK_DEVICE_ID);

    const passkeyRows = await db.orm
      .select({ id: webauthnCredentials.id })
      .from(webauthnCredentials)
      .where(
        and(eq(webauthnCredentials.userId, auth.user.id), isNull(webauthnCredentials.revokedAt)),
      );

    return {
      user: serializeUser(auth.user),
      pending_approval: auth.user.status === 'pending_approval',
      session: {
        id: auth.session.id,
        device_id: auth.session.deviceId,
        device_label: auth.session.deviceLabel ?? null,
        active_project_id: auth.user.status === 'active' ? auth.session.activeProjectId : null,
        expires_at: auth.session.expiresAt.toISOString(),
        last_seen_at: auth.session.lastSeenAt.toISOString(),
      },
      quick_unlock: {
        pin_configured: Boolean(
          deviceRow?.pinHash && deviceRow.pinExpiresAt && deviceRow.pinExpiresAt > now,
        ),
        pin_expires_at: deviceRow?.pinExpiresAt ? deviceRow.pinExpiresAt.toISOString() : null,
        passkey_count: passkeyRows.length,
      },
      memberships: allMemberships.map((m) => ({
        ...m,
        expires_at: m.expires_at ? m.expires_at.toISOString() : null,
      })),
    };
  }

  // 8b. Silent 200-OK session probe used on initial web boot (avoids 401 console error when logged out)
  app.get('/api/v1/auth/session', async (request, reply) => {
    const auth = await guards.tryResolveAuth(request);
    if (!auth) {
      return reply.status(200).send({
        authenticated: false,
        user: null,
        pending_approval: false,
        session: null,
        quick_unlock: { pin_configured: false, pin_expires_at: null, passkey_count: 0 },
        memberships: [],
      });
    }
    const payload = await buildMePayload(auth);
    return reply.status(200).send({ authenticated: true, ...payload });
  });

  // 9. Current authenticated profile (/api/v1/me — safe for pending users too, zero operational data)
  app.get(
    '/api/v1/me',
    { preHandler: guards.requireAuth({ allowPending: true }) },
    async (request, reply) => {
      const payload = await buildMePayload(getAuthContext(request));
      return reply.status(200).send(payload);
    },
  );

  // 10. Request access to an additional project (docs/02: POST /me/project-requests)
  app.post(
    '/api/v1/me/project-requests',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const parsed = ProjectAccessRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'درخواست عضویت در پروژه نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const { project_id, requested_role, note } = parsed.data;
      const [proj] = await db.orm
        .select()
        .from(projects)
        .where(and(eq(projects.id, project_id), isNull(projects.deletedAt)))
        .limit(1);

      if (proj?.status !== 'active' || proj.registrationMode !== 'open_with_approval') {
        return sendApiError(
          reply,
          404,
          'PROJECT_UNAVAILABLE',
          'این پروژه برای ارسال درخواست عضویت در دسترس نیست.',
        );
      }

      const [existing] = await db.orm
        .select()
        .from(projectMemberships)
        .where(
          and(
            eq(projectMemberships.userId, auth.user.id),
            eq(projectMemberships.projectId, project_id),
          ),
        )
        .limit(1);

      if (existing && (existing.status === 'active' || existing.status === 'pending')) {
        return sendApiError(
          reply,
          409,
          'MEMBERSHIP_ALREADY_EXISTS',
          'شما قبلاً عضو یا دارای درخواست در انتظار برای این پروژه هستید.',
        );
      }

      const now = new Date();
      if (!existing) {
        await db.orm.insert(projectMemberships).values({
          id: uuidv7(),
          userId: auth.user.id,
          projectId: project_id,
          role: requested_role,
          requestedRole: requested_role,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        });
      } else {
        await db.orm
          .update(projectMemberships)
          .set({
            role: requested_role,
            requestedRole: requested_role,
            status: 'pending',
            updatedAt: now,
          })
          .where(eq(projectMemberships.id, existing.id));
      }

      const reqId = uuidv7();
      await db.orm.insert(registrationRequests).values({
        id: reqId,
        userId: auth.user.id,
        projectId: project_id,
        requestedRole: requested_role,
        jobTitle: auth.user.jobTitle,
        organizationText: auth.user.organizationText,
        reviewNote: note ?? null,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      });

      return reply.status(201).send({
        request_id: reqId,
        project_id,
        requested_role,
        status: 'pending',
      });
    },
  );

  // 11. List & revoke user's own active sessions
  app.get(
    '/api/v1/auth/sessions',
    { preHandler: guards.requireAuth({ allowPending: true }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const now = new Date();

      const rows = await db.orm
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, auth.user.id),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        )
        .orderBy(desc(sessions.lastSeenAt));

      return reply.status(200).send({
        allow_multi_session: auth.user.allowMultiSession,
        max_active_sessions: effectiveSessionLimit({
          allow_multi_session: auth.user.allowMultiSession,
          max_active_sessions: auth.user.maxActiveSessions,
        }),
        sessions: rows.map((s) => ({
          id: s.id,
          device_id: s.deviceId,
          device_label: s.deviceLabel ?? null,
          ip_address: s.ipAddress ?? null,
          user_agent: s.userAgent ?? null,
          active_project_id: s.activeProjectId ?? null,
          created_at: s.createdAt.toISOString(),
          last_seen_at: s.lastSeenAt.toISOString(),
          expires_at: s.expiresAt.toISOString(),
          is_current: s.id === auth.session.id,
        })),
      });
    },
  );

  app.delete(
    '/api/v1/auth/sessions/:id',
    { preHandler: guards.requireAuth({ allowPending: true }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      const now = new Date();

      if (id === 'all') {
        await db.orm
          .update(sessions)
          .set({ revokedAt: now, revokedReason: 'user_revoke_all' })
          .where(and(eq(sessions.userId, auth.user.id), isNull(sessions.revokedAt)));

        await recordAuthAudit(db, {
          eventType: 'session_revoked',
          actorUserId: auth.user.id,
          targetUserId: auth.user.id,
          sessionId: auth.session.id,
          deviceId: auth.session.deviceId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          success: true,
          metadata: { scope: 'all' },
        });
        clearSessionCookies(reply, config);
        return reply.status(200).send({ revoked: 'all' });
      }

      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_SESSION_ID', 'شناسه نشست نامعتبر است.');
      }

      const [target] = await db.orm
        .select()
        .from(sessions)
        .where(and(eq(sessions.id, id), eq(sessions.userId, auth.user.id)))
        .limit(1);

      if (!target) {
        return sendApiError(reply, 404, 'SESSION_NOT_FOUND', 'نشست مورد نظر یافت نشد.');
      }

      await db.orm
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'user_revoked' })
        .where(eq(sessions.id, target.id));

      await recordAuthAudit(db, {
        eventType: 'session_revoked',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: target.id,
        deviceId: target.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      if (target.id === auth.session.id) {
        clearSessionCookies(reply, config);
      }

      return reply.status(200).send({ revoked_session_id: target.id });
    },
  );

  // 12. Password reset request (OTP) & confirm (OTP or admin 8-char reset code)
  app.post('/api/v1/auth/password/forgot', async (request, reply) => {
    const meta = extractRequestMeta(request);
    const parsed = PasswordForgotRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'شناسه واردشده نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const userRow = await findUserByIdentifier(db, parsed.data.identifier);
    if (userRow && userRow.status !== 'rejected' && userRow.deactivatedAt === null) {
      const channel: 'email' | 'sms' = parsed.data.channel ?? (userRow.emailNorm ? 'email' : 'sms');
      const target = channel === 'email' && userRow.emailNorm ? userRow.emailNorm : userRow.mobile;

      const allowed =
        !rateLimitEnabled ||
        rateLimiter.consume(`otp:target:${target}`, 10, 24 * 60 * 60 * 1000).allowed;

      if (allowed) {
        await issueOtp({
          userId: userRow.id,
          target,
          channel,
          purpose: 'password_reset',
        });
      }

      await recordAuthAudit(db, {
        eventType: 'password_reset_requested',
        targetUserId: userRow.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        metadata: { channel },
      });
    }

    return reply.status(200).send({
      ok: true,
      message: 'در صورت معتبر بودن حساب، کد بازنشانی ارسال شد یا از طریق مدیر قابل دریافت است.',
    });
  });

  app.post('/api/v1/auth/password/reset', async (request, reply) => {
    const meta = extractRequestMeta(request);
    const parsed = PasswordResetRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendApiError(
        reply,
        400,
        'VALIDATION_ERROR',
        'اطلاعات بازنشانی رمز نامعتبر است.',
        parsed.error.flatten(),
      );
    }

    const { identifier, code, new_password } = parsed.data;
    const now = new Date();
    const userRow = await findUserByIdentifier(db, identifier);

    if (!userRow || userRow.deactivatedAt !== null || userRow.status === 'suspended') {
      return sendApiError(
        reply,
        400,
        'RESET_CODE_INVALID',
        'کد بازنشانی نامعتبر یا منقضی شده است.',
      );
    }

    const strength = evaluatePasswordStrength(new_password, {
      mobile: userRow.mobile,
      username: userRow.username ?? undefined,
      email: userRow.email ?? undefined,
    });
    if (!strength.valid) {
      return sendApiError(
        reply,
        400,
        'WEAK_PASSWORD',
        'رمز عبور جدید باید حداقل ۱۰ کاراکتر و فاقد شماره همراه یا نام کاربری باشد.',
        { reasons: strength.reasons },
      );
    }

    let verifiedVia: 'otp' | 'admin_reset_code' | null = null;

    // Path A: Try 6-digit password_reset OTP
    const normalizedSixDigit = normalizeOtpCode(code);
    if (normalizedSixDigit) {
      const candidateTargets = [userRow.mobile];
      if (userRow.emailNorm) candidateTargets.push(userRow.emailNorm);

      for (const target of candidateTargets) {
        const [otpRow] = await db.orm
          .select()
          .from(otpCodes)
          .where(
            and(
              eq(otpCodes.target, target),
              eq(otpCodes.purpose, 'password_reset'),
              isNull(otpCodes.consumedAt),
              gt(otpCodes.expiresAt, now),
            ),
          )
          .orderBy(desc(otpCodes.createdAt))
          .limit(1);

        if (otpRow && otpRow.attempts < otpRow.maxAttempts) {
          const hash = hmacSha256Hex(
            config.authSecret,
            `password_reset:${target}:${normalizedSixDigit}`,
          );
          if (timingSafeEqualHex(hash, otpRow.codeHash)) {
            await db.orm
              .update(otpCodes)
              .set({ consumedAt: now })
              .where(eq(otpCodes.id, otpRow.id));
            verifiedVia = 'otp';
            break;
          }
          await db.orm
            .update(otpCodes)
            .set({ attempts: otpRow.attempts + 1 })
            .where(eq(otpCodes.id, otpRow.id));
        }
      }
    }

    // Path B: Try admin-issued 8-char one-time reset code
    if (!verifiedVia) {
      const normalizedAdminCode = toLatinDigits(code).trim().toUpperCase();
      const adminCodeHash = hmacSha256Hex(
        config.authSecret,
        `reset:${userRow.id}:${normalizedAdminCode}`,
      );
      const [resetRow] = await db.orm
        .select()
        .from(passwordResetCodes)
        .where(
          and(
            eq(passwordResetCodes.userId, userRow.id),
            eq(passwordResetCodes.codeHash, adminCodeHash),
            isNull(passwordResetCodes.consumedAt),
            gt(passwordResetCodes.expiresAt, now),
          ),
        )
        .limit(1);

      if (resetRow) {
        await db.orm
          .update(passwordResetCodes)
          .set({ consumedAt: now })
          .where(eq(passwordResetCodes.id, resetRow.id));
        verifiedVia = 'admin_reset_code';
      }
    }

    if (!verifiedVia) {
      return sendApiError(
        reply,
        400,
        'RESET_CODE_INVALID',
        'کد بازنشانی نامعتبر یا منقضی شده است.',
      );
    }

    const newHash = await hasher.hash(new_password);
    await db.orm
      .update(users)
      .set({
        passwordHash: newHash,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        updatedAt: now,
      })
      .where(eq(users.id, userRow.id));

    // Per docs/10: any reset immediately revokes ALL active sessions AND all device PINs
    await db.orm
      .update(sessions)
      .set({ revokedAt: now, revokedReason: 'password_reset' })
      .where(and(eq(sessions.userId, userRow.id), isNull(sessions.revokedAt)));

    await db.orm
      .update(devices)
      .set({ pinHash: null, pinExpiresAt: null, revokedAt: now })
      .where(eq(devices.userId, userRow.id));

    await recordAuthAudit(db, {
      eventType: 'password_reset_completed',
      actorUserId: userRow.id,
      targetUserId: userRow.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      success: true,
      metadata: { verified_via: verifiedVia },
    });

    return reply.status(200).send({
      reset: true,
      sessions_revoked: true,
      pins_revoked: true,
    });
  });

  // 13. Authenticated Password Change
  app.post(
    '/api/v1/auth/password/change',
    { preHandler: guards.requireAuth({ allowPending: true }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const parsed = PasswordChangeRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات تغییر رمز عبور نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const validCurrent = await hasher.verify(
        parsed.data.current_password,
        auth.user.passwordHash,
      );
      if (!validCurrent) {
        return sendApiError(reply, 400, 'INVALID_CURRENT_PASSWORD', 'رمز عبور فعلی نادرست است.');
      }

      const strength = evaluatePasswordStrength(parsed.data.new_password, {
        mobile: auth.user.mobile,
        username: auth.user.username ?? undefined,
        email: auth.user.email ?? undefined,
      });
      if (!strength.valid) {
        return sendApiError(
          reply,
          400,
          'WEAK_PASSWORD',
          'رمز عبور جدید معیارهای امنیتی را برآورده نمی‌کند.',
          { reasons: strength.reasons },
        );
      }

      const now = new Date();
      const newHash = await hasher.hash(parsed.data.new_password);
      await db.orm
        .update(users)
        .set({ passwordHash: newHash, mustChangePassword: false, updatedAt: now })
        .where(eq(users.id, auth.user.id));

      // Revoke other sessions while keeping current session active
      await db.orm
        .update(sessions)
        .set({ revokedAt: now, revokedReason: 'password_changed' })
        .where(
          and(
            eq(sessions.userId, auth.user.id),
            ne(sessions.id, auth.session.id),
            isNull(sessions.revokedAt),
          ),
        );

      await recordAuthAudit(db, {
        eventType: 'password_changed',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: auth.session.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      return reply.status(200).send({ changed: true });
    },
  );

  // 14. 4–6 Digit Quick-Unlock Device PIN setup / verify / remove
  app.post(
    '/api/v1/auth/pin/setup',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const parsed = PinSetupRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'پین باید ۴ تا ۶ رقم باشد.',
          parsed.error.flatten(),
        );
      }

      const now = new Date();
      const pinExpiresAt = new Date(now.getTime() + config.offlinePinDays * 24 * 60 * 60 * 1000);
      const pinHash = await hasher.hash(parsed.data.pin);

      const [existing] = await db.orm
        .select()
        .from(devices)
        .where(and(eq(devices.userId, auth.user.id), eq(devices.deviceId, parsed.data.device_id)))
        .limit(1);

      if (existing) {
        await db.orm
          .update(devices)
          .set({
            deviceLabel: parsed.data.device_label ?? existing.deviceLabel,
            pinHash,
            pinSetAt: now,
            pinExpiresAt,
            pinFailedAttempts: 0,
            pinLockedUntil: null,
            revokedAt: null,
            lastSeenAt: now,
          })
          .where(eq(devices.id, existing.id));
      } else {
        await db.orm.insert(devices).values({
          id: uuidv7(),
          userId: auth.user.id,
          deviceId: parsed.data.device_id,
          deviceLabel: parsed.data.device_label ?? auth.session.deviceLabel ?? null,
          pinHash,
          pinSetAt: now,
          pinExpiresAt,
          pinFailedAttempts: 0,
          lastSeenAt: now,
          createdAt: now,
        });
      }

      await recordAuthAudit(db, {
        eventType: 'pin_configured',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: parsed.data.device_id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      return reply.status(200).send({
        configured: true,
        device_id: parsed.data.device_id,
        pin_expires_at: pinExpiresAt.toISOString(),
        offline_window_days: config.offlinePinDays,
      });
    },
  );

  app.post(
    '/api/v1/auth/pin/verify',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const parsed = PinVerifyRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'فرمت پین واردشده نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const now = new Date();
      const candidateDevices = await db.orm
        .select()
        .from(devices)
        .where(
          and(
            eq(devices.userId, auth.user.id),
            or(
              eq(devices.deviceId, parsed.data.device_id),
              eq(devices.deviceId, DEV_FALLBACK_DEVICE_ID),
            ),
            isNull(devices.revokedAt),
          ),
        );

      const deviceRow =
        candidateDevices.find((d) => d.deviceId === parsed.data.device_id) ??
        candidateDevices.find((d) => d.deviceId === DEV_FALLBACK_DEVICE_ID);

      if (!deviceRow?.pinHash || !deviceRow.pinExpiresAt) {
        return sendApiError(
          reply,
          404,
          'PIN_NOT_CONFIGURED',
          'پین برای این دستگاه تنظیم نشده است.',
        );
      }

      if (deviceRow.pinLockedUntil && deviceRow.pinLockedUntil > now) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((deviceRow.pinLockedUntil.getTime() - now.getTime()) / 1000),
        );
        return sendApiError(
          reply,
          429,
          'PIN_LOCKED',
          'تعداد تلاش‌های ناموفق پین به سقف مجاز رسید. چند دقیقه بعد تلاش کنید یا با رمز عبور وارد شوید.',
          {
            retry_after_seconds: retryAfterSeconds,
            locked_until: deviceRow.pinLockedUntil.toISOString(),
          },
        );
      }

      if (deviceRow.pinExpiresAt <= now) {
        return sendApiError(
          reply,
          403,
          'PIN_EXPIRED',
          'مهلت ۱۴ روزه پین آفلاین تمام شده است. لطفاً با رمز عبور وارد شوید.',
        );
      }

      const valid = await hasher.verify(parsed.data.pin, deviceRow.pinHash);
      if (!valid) {
        const nextAttempts = deviceRow.pinFailedAttempts + 1;
        const shouldCooldown = nextAttempts >= PIN_MAX_ATTEMPTS;
        const lockedUntil = shouldCooldown ? new Date(now.getTime() + PIN_COOLDOWN_MS) : null;

        // NEVER wipe pinHash on wrong attempts; enforce temporary cooldown instead
        await db.orm
          .update(devices)
          .set({
            pinFailedAttempts: shouldCooldown ? 0 : nextAttempts,
            pinLockedUntil: lockedUntil,
          })
          .where(eq(devices.id, deviceRow.id));

        await recordAuthAudit(db, {
          eventType: 'pin_failed',
          actorUserId: auth.user.id,
          targetUserId: auth.user.id,
          sessionId: auth.session.id,
          deviceId: parsed.data.device_id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          success: false,
          reason: shouldCooldown ? 'pin_cooldown_active' : 'pin_mismatch',
          metadata: { attempts: nextAttempts },
        });

        if (shouldCooldown) {
          return sendApiError(
            reply,
            429,
            'PIN_LOCKED',
            'تعداد تلاش‌های ناموفق پین به سقف مجاز رسید. ۵ دقیقه بعد تلاش کنید یا از خروج کامل استفاده کنید.',
            { retry_after_seconds: Math.floor(PIN_COOLDOWN_MS / 1000) },
          );
        }

        return sendApiError(reply, 401, 'PIN_INVALID', 'پین واردشده نادرست است.', {
          remaining_attempts: Math.max(0, PIN_MAX_ATTEMPTS - nextAttempts),
        });
      }

      await db.orm
        .update(devices)
        .set({ pinFailedAttempts: 0, pinLockedUntil: null, lastSeenAt: now })
        .where(eq(devices.id, deviceRow.id));

      await recordAuthAudit(db, {
        eventType: 'pin_verified',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: parsed.data.device_id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      return reply.status(200).send({
        unlocked: true,
        device_id: parsed.data.device_id,
        pin_expires_at: deviceRow.pinExpiresAt.toISOString(),
      });
    },
  );

  app.delete(
    '/api/v1/auth/pin',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const query = request.query as { device_id?: string };
      const targetDeviceId = query.device_id?.trim() || auth.session.deviceId;
      const now = new Date();

      await db.orm
        .update(devices)
        .set({ pinHash: null, pinExpiresAt: null, pinFailedAttempts: 0 })
        .where(and(eq(devices.userId, auth.user.id), eq(devices.deviceId, targetDeviceId)));

      await recordAuthAudit(db, {
        eventType: 'pin_revoked',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: targetDeviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
        metadata: { revoked_at: now.toISOString() },
      });

      return reply.status(200).send({ revoked: true, device_id: targetDeviceId });
    },
  );

  // 15. Biometric / Passkey (WebAuthn) readiness endpoints
  app.get(
    '/api/v1/auth/passkeys',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const rows = await db.orm
        .select()
        .from(webauthnCredentials)
        .where(
          and(eq(webauthnCredentials.userId, auth.user.id), isNull(webauthnCredentials.revokedAt)),
        )
        .orderBy(desc(webauthnCredentials.createdAt));

      return reply.status(200).send({
        passkeys: rows.map((r) => ({
          id: r.id,
          device_id: r.deviceId,
          credential_id: r.credentialId,
          device_label: r.deviceLabel ?? null,
          transports: r.transports,
          created_at: r.createdAt.toISOString(),
          last_used_at: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
        })),
      });
    },
  );

  app.post(
    '/api/v1/auth/passkeys/challenge',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      return reply.status(200).send({
        challenge: generateOpaqueToken(32),
        rp: { name: 'SAMAAN Warehouse Management' },
        user: {
          id: auth.user.id,
          name: auth.user.email ?? auth.user.mobile,
          displayName: auth.user.fullNameFa,
        },
        timeout_ms: 60_000,
      });
    },
  );

  app.post(
    '/api/v1/auth/passkeys/register',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const parsed = PasskeyRegisterRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendApiError(
          reply,
          400,
          'VALIDATION_ERROR',
          'اطلاعات کلید بیومتریک نامعتبر است.',
          parsed.error.flatten(),
        );
      }

      const id = uuidv7();
      const now = new Date();
      await db.orm.insert(webauthnCredentials).values({
        id,
        userId: auth.user.id,
        deviceId: parsed.data.device_id,
        credentialId: parsed.data.credential_id,
        publicKey: parsed.data.public_key,
        transports: parsed.data.transports,
        deviceLabel: parsed.data.device_label ?? auth.session.deviceLabel ?? null,
        createdAt: now,
      });

      await recordAuthAudit(db, {
        eventType: 'passkey_registered',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: parsed.data.device_id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      return reply.status(201).send({
        id,
        credential_id: parsed.data.credential_id,
        device_id: parsed.data.device_id,
      });
    },
  );

  app.delete(
    '/api/v1/auth/passkeys/:id',
    { preHandler: guards.requireAuth({ allowPending: false }) },
    async (request, reply) => {
      const auth = getAuthContext(request);
      const meta = extractRequestMeta(request);
      const { id } = request.params as { id: string };
      if (!UuidSchema.safeParse(id).success) {
        return sendApiError(reply, 400, 'INVALID_ID', 'شناسه کلید نامعتبر است.');
      }

      const now = new Date();
      const [existing] = await db.orm
        .select()
        .from(webauthnCredentials)
        .where(and(eq(webauthnCredentials.id, id), eq(webauthnCredentials.userId, auth.user.id)))
        .limit(1);

      if (!existing) {
        return sendApiError(reply, 404, 'PASSKEY_NOT_FOUND', 'کلید بیومتریک یافت نشد.');
      }

      await db.orm
        .update(webauthnCredentials)
        .set({ revokedAt: now })
        .where(eq(webauthnCredentials.id, existing.id));

      await recordAuthAudit(db, {
        eventType: 'passkey_revoked',
        actorUserId: auth.user.id,
        targetUserId: auth.user.id,
        sessionId: auth.session.id,
        deviceId: existing.deviceId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        success: true,
      });

      return reply.status(200).send({ revoked_id: existing.id });
    },
  );
}
