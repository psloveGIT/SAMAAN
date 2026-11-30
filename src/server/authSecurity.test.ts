import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateSync } from 'otplib';
import {
  AuthRepository,
  buildSessionCookieAttributes,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSetup,
  hashPassword,
  normalizeIranMobile,
  verifyPassword,
  verifyTotpCode,
} from './auth.ts';
import { CaptchaService } from './captcha.ts';
import {
  buildAdminTestEmailTemplate,
  buildOtpEmailTemplate,
  EMAIL_APP_SUBTITLE_FA,
  EMAIL_APP_TITLE_FA,
  getEmailServiceStatus,
  resolveSmtpConfig,
  sendAdminTestEmail,
  sendOtpEmail,
} from './emailService.ts';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('002_auth_security.sql and 003_email_otp_remove_sms.sql define security tables, partial unique email index, email_otps, and drop sms_otps safely', () => {
  const sql002 = fs.readFileSync(
    path.join(process.cwd(), 'src', 'server', 'migrations', '002_auth_security.sql'),
    'utf-8',
  );

  assert.match(sql002, /CREATE TABLE IF NOT EXISTS app_users/i);
  assert.match(sql002, /role\s+TEXT\s+NOT NULL\s+DEFAULT\s+'USER'\s+CHECK\s*\(role\s+IN\s*\('SUPERUSER',\s*'USER'\)\)/i);
  assert.match(sql002, /status\s+TEXT\s+NOT NULL\s+DEFAULT\s+'PENDING'\s+CHECK\s*\(status\s+IN\s*\('PENDING',\s*'APPROVED',\s*'REJECTED'\)\)/i);

  assert.match(sql002, /CREATE TABLE IF NOT EXISTS user_project_access/i);
  assert.match(sql002, /REFERENCES\s+app_users\(id\)\s+ON DELETE CASCADE/i);
  assert.match(sql002, /REFERENCES\s+projects\(id\)\s+ON DELETE CASCADE/i);
  assert.match(sql002, /PRIMARY KEY\s*\(user_id,\s*project_id\)/i);
  assert.match(sql002, /CREATE INDEX IF NOT EXISTS idx_user_project_access_user_id\s+ON\s+user_project_access\s*\(user_id\)/i);
  assert.match(sql002, /CREATE INDEX IF NOT EXISTS idx_user_project_access_project_id\s+ON\s+user_project_access\s*\(project_id\)/i);
  assert.match(sql002, /CREATE TABLE IF NOT EXISTS auth_sessions/i);

  const sql003 = fs.readFileSync(
    path.join(process.cwd(), 'src', 'server', 'migrations', '003_email_otp_remove_sms.sql'),
    'utf-8',
  );
  assert.match(sql003, /ALTER TABLE app_users\s+ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE/i);
  // Safety requirement: case-insensitive email unique index MUST be partial so existing users without email migrate cleanly
  assert.match(
    sql003,
    /CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_email_lower_unique[\s\S]*ON app_users\s*\(LOWER\(TRIM\(email\)\)\)[\s\S]*WHERE email IS NOT NULL AND TRIM\(email\)\s*<>\s*''/i,
  );
  assert.match(sql003, /CREATE TABLE IF NOT EXISTS email_otps/i);
  assert.match(sql003, /CHECK\s*\(purpose\s+IN\s*\('LOGIN',\s*'REGISTER',\s*'RESET_PASSWORD'\)\)/i);
  assert.match(sql003, /DROP TABLE IF EXISTS sms_otps/i);
  // Ensure migration never deletes or drops app_users
  assert.doesNotMatch(sql003, /DROP TABLE.*app_users|DELETE FROM app_users|TRUNCATE.*app_users/i);
});

test('scrypt password hashing and Iranian mobile normalization (using iranPhone.ts for contact phone)', () => {
  const hash = hashPassword('Samaan@2026#Strong');
  assert.ok(verifyPassword('Samaan@2026#Strong', hash));
  assert.equal(verifyPassword('WrongPassword', hash), false);

  const normalized = normalizeIranMobile('۰۹۱۲-۳۴۵-۶۷۸۹');
  assert.equal(normalized.valid, true);
  assert.equal(normalized.normalized, '09123456789');

  const intl = normalizeIranMobile('+98 912 345 6789');
  assert.equal(intl.valid, true);
  assert.equal(intl.normalized, '09123456789');

  const invalid = normalizeIranMobile('02188776655');
  assert.equal(invalid.valid, false);
});

test('AES-256-GCM TOTP secret encryption roundtrip and tamper rejection', () => {
  const keyHex = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const plaintext = 'JBSWY3DPEHPK3PXP';
  const encrypted = encryptTotpSecret(plaintext, keyHex);
  assert.ok(encrypted.startsWith('v1:'));
  assert.notEqual(encrypted, plaintext);
  assert.equal(decryptTotpSecret(encrypted, keyHex), plaintext);

  // Tamper with ciphertext
  const parts = encrypted.split(':');
  parts[3] = Buffer.from('tampered_payload').toString('base64');
  assert.throws(() => decryptTotpSecret(parts.join(':'), keyHex));
});

test('Offline TOTP 2FA generates local QR data URL and verifies 6-digit code including Persian digits', async () => {
  const setup = await generateTotpSetup({ accountLabel: '09123456789' });
  assert.ok(setup.secret.length >= 16);
  assert.ok(setup.otpauthUri.startsWith('otpauth://totp/'));
  assert.ok(setup.qrDataUrl.startsWith('data:image/png;base64,'));

  const validCode = generateSync({ secret: setup.secret });
  assert.equal(verifyTotpCode(setup.secret, validCode), true);

  // Convert ASCII digits to Persian digits and verify
  const persianCode = validCode.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d)));
  assert.equal(verifyTotpCode(setup.secret, persianCode), true);
  assert.equal(verifyTotpCode(setup.secret, '000000') && validCode !== '000000', false);
});

test('Self-hosted CaptchaService is case-insensitive, single-use, and expires cleanly', () => {
  const baseNow = 1_700_000_000_000;
  const service = new CaptchaService(5 * 60 * 1000);
  try {
    const challenge = service.generate(baseNow);
    assert.ok(challenge.captchaId.length > 10);
    assert.ok(challenge.svg.includes('<svg'));

    const internalMap = (
      service as unknown as { store: Map<string, { answerLower: string; expiresAt: number }> }
    ).store;
    const answer = internalMap.get(challenge.captchaId)!.answerLower;

    assert.equal(service.verify(challenge.captchaId, answer.toUpperCase(), baseNow + 1000), true);
    assert.equal(service.verify(challenge.captchaId, answer, baseNow + 2000), false);

    const challenge2 = service.generate(baseNow);
    const answer2 = internalMap.get(challenge2.captchaId)!.answerLower;
    assert.equal(service.verify(challenge2.captchaId, answer2, baseNow + 6 * 60 * 1000), false);
  } finally {
    service.dispose();
  }
});

test('emailService resolves SMTP config safely, formats RTL Persian templates with exact official title, and handles dev/prod/SMTP modes', async () => {
  // 1. Default unconfigured status in dev vs production
  const devStatus = getEmailServiceStatus({ NODE_ENV: 'development' });
  assert.equal(devStatus.configured, false);
  assert.equal(devStatus.mode, 'dev_fallback');
  assert.equal(devStatus.port, 587);
  assert.equal(devStatus.secure, false);

  const prodUnconfigured = getEmailServiceStatus({ NODE_ENV: 'production' });
  assert.equal(prodUnconfigured.configured, false);
  assert.equal(prodUnconfigured.mode, 'unconfigured');

  // 2. Port 465 auto-enables TLS secure unless overridden
  const sslCfg = resolveSmtpConfig({
    SMTP_HOST: 'mail.samaanapp.ir',
    SMTP_PORT: '465',
    SMTP_USER: 'admin@samaanapp.ir',
    SMTP_PASS: 'app-pass',
  });
  assert.equal(sslCfg.configured, true);
  assert.equal(sslCfg.port, 465);
  assert.equal(sslCfg.secure, true);
  assert.ok(sslCfg.from.includes('admin@samaanapp.ir'));

  // 3. OTP template contains official Persian title, subtitle, 6-digit code, 10-min expiry, and escapes HTML
  const otpTpl = buildOtpEmailTemplate({
    code: '482910',
    purpose: 'REGISTER',
    ttlMinutes: 10,
    recipientEmail: 'user+<script>@mapnagroup.com',
  });
  assert.ok(otpTpl.subject.includes(EMAIL_APP_TITLE_FA));
  assert.ok(otpTpl.html.includes('dir="rtl"'));
  assert.ok(otpTpl.html.includes(EMAIL_APP_TITLE_FA));
  assert.ok(otpTpl.html.includes(EMAIL_APP_SUBTITLE_FA));
  assert.ok(otpTpl.html.includes('482910'));
  assert.ok(otpTpl.html.includes('10 دقیقه'));
  assert.ok(!otpTpl.html.includes('<script>'));
  assert.ok(otpTpl.html.includes('&lt;script&gt;'));
  assert.ok(otpTpl.text.includes('482910'));

  const testTpl = buildAdminTestEmailTemplate({
    recipientEmail: 'admin@mapnagroup.com',
    senderFrom: '"سمان" <admin@samaanapp.ir>',
    sentAtIso: '2026-06-16T10:00:00.000Z',
  });
  assert.ok(testTpl.subject.includes(EMAIL_APP_TITLE_FA));
  assert.ok(testTpl.html.includes('admin@mapnagroup.com'));

  // 4. Dev fallback succeeds safely when SMTP is unconfigured in non-production
  const devSend = await sendOtpEmail(
    { to: 'ali@mapnagroup.com', code: '123456', purpose: 'LOGIN' },
    { env: { NODE_ENV: 'development' } },
  );
  assert.equal(devSend.sent, true);
  assert.equal(devSend.mode, 'dev_fallback');
  assert.equal(devSend.devPreviewMode, true);

  // 5. Production refuses cleanly without crashing when SMTP is unconfigured
  const prodSend = await sendOtpEmail(
    { to: 'ali@mapnagroup.com', code: '123456', purpose: 'LOGIN' },
    { env: { NODE_ENV: 'production' } },
  );
  assert.equal(prodSend.sent, false);
  assert.equal(prodSend.mode, 'unconfigured');
  assert.ok(prodSend.errorFa && prodSend.errorFa.includes('SMTP'));

  // 6. Configured SMTP mode sends via transporter
  const sentPayloads: Array<Record<string, unknown>> = [];
  const mockTransporter = {
    sendMail: async (mailOptions: Record<string, unknown>) => {
      sentPayloads.push(mailOptions);
      return { messageId: '<msg-otp-1@samaanapp.ir>' };
    },
  };
  const smtpEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    SMTP_HOST: 'mail.samaanapp.ir',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: 'admin@samaanapp.ir',
    SMTP_PASS: 'secret-smtp-pass',
    SMTP_FROM: `"${EMAIL_APP_TITLE_FA}" <admin@samaanapp.ir>`,
  };
  const smtpSend = await sendOtpEmail(
    { to: 'sara@mapnagroup.com', code: '987654', purpose: 'RESET_PASSWORD' },
    { env: smtpEnv, transporterOverride: mockTransporter as never },
  );
  assert.equal(smtpSend.sent, true);
  assert.equal(smtpSend.mode, 'smtp');
  assert.equal(smtpSend.messageId, '<msg-otp-1@samaanapp.ir>');
  assert.equal(sentPayloads.length, 1);
  assert.equal(sentPayloads[0].to, 'sara@mapnagroup.com');
  assert.ok(String(sentPayloads[0].html).includes('987654'));

  // 7. Admin test email refuses when unconfigured, sends when configured
  const adminUnconfigured = await sendAdminTestEmail('admin@mapnagroup.com', { env: {} });
  assert.equal(adminUnconfigured.sent, false);
  assert.equal(adminUnconfigured.mode, 'unconfigured');

  const adminSent = await sendAdminTestEmail('admin@mapnagroup.com', {
    env: smtpEnv,
    transporterOverride: mockTransporter as never,
  });
  assert.equal(adminSent.sent, true);
  assert.equal(adminSent.mode, 'smtp');
  assert.equal(sentPayloads.length, 2);
});

test('AuthRepository (JSON fallback) enforces Superuser seeding, Email OTP (REGISTER/LOGIN/RESET_PASSWORD), M:N RBAC, email update, and session revocation', async () => {
  const tmpDir = makeTempDir('samaan-auth-test-');
  const authFile = path.join(tmpDir, 'samaan-auth.json');
  const repo = new AuthRepository({ jsonFilePath: authFile });

  try {
    await repo.init({
      mode: 'json',
      env: {
        SUPERUSER_PHONE: '09121112233',
        SUPERUSER_EMAIL: 'superuser@samaanapp.ir',
        SUPERUSER_PASSWORD: 'SuperSecretPassword!123',
        SUPERUSER_FIRST_NAME: 'مدیر',
        SUPERUSER_LAST_NAME: 'ارشد',
      },
    });

    // 1. Verify seeded Superuser has verified email & can be found case-insensitively
    const su = await repo.findUserByPhone('09121112233');
    assert.ok(su);
    assert.equal(su.role, 'SUPERUSER');
    assert.equal(su.status, 'APPROVED');
    assert.equal(su.email, 'superuser@samaanapp.ir');
    assert.equal(su.emailVerified, true);
    assert.equal(await repo.hasAnySuperuser(), true);

    const suByEmail = await repo.findUserByEmail('SUPERUSER@SamaanApp.IR');
    assert.ok(suByEmail);
    assert.equal(suByEmail.id, su.id);

    // 2. Register Email OTP (case-insensitive, single-use, 10-min TTL, attempt cap)
    const otpRec = await repo.createEmailOtp('Sara.Rezaei@MAPNAGROUP.COM', 'REGISTER');
    assert.match(otpRec.code, /^\d{6}$/);
    const badOtp = await repo.verifyEmailOtp('sara.rezaei@mapnagroup.com', 'REGISTER', '000000');
    if (otpRec.code !== '000000') {
      assert.equal(badOtp.ok, false);
    }
    const goodOtp = await repo.verifyEmailOtp('sara.rezaei@mapnagroup.com', 'REGISTER', otpRec.code);
    assert.equal(goodOtp.ok, true);
    const replayOtp = await repo.verifyEmailOtp('sara.rezaei@mapnagroup.com', 'REGISTER', otpRec.code);
    assert.equal(replayOtp.ok, false);

    // Verify 5-attempt lockout on Email OTP
    const lockOtp = await repo.createEmailOtp('locktest@mapnagroup.com', 'LOGIN');
    const wrongCode = lockOtp.code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i += 1) {
      const attemptRes = await repo.verifyEmailOtp('locktest@mapnagroup.com', 'LOGIN', wrongCode);
      assert.equal(attemptRes.ok, false);
    }
    const afterLockRes = await repo.verifyEmailOtp('locktest@mapnagroup.com', 'LOGIN', lockOtp.code);
    assert.equal(afterLockRes.ok, false);

    // 3. Create PENDING user with verified email & required contact phone requesting 2 projects
    const regUser = await repo.createPendingUser({
      firstName: 'سارا',
      lastName: 'رضایی',
      phone: '09129998877',
      email: 'sara.rezaei@mapnagroup.com',
      password: 'UserPass@2026',
      requestedEmployerId: 'mapna-md1',
      requestedProjectIds: ['default', 'default-md2'],
    });
    assert.equal(regUser.role, 'USER');
    assert.equal(regUser.status, 'PENDING');
    assert.equal(regUser.emailVerified, true);
    assert.deepEqual(await repo.getUserAssignedProjectIds(regUser.id), []);
    assert.equal(await repo.hasUserProjectAccess(regUser.id, 'default'), false);

    // 4. Superuser approves user & assigns 2 projects (M:N user_project_access)
    const approved = await repo.updateUserAccessAndStatus(regUser.id, {
      status: 'APPROVED',
      projectIds: ['default', 'default-md2'],
      approvedBy: 'مدیر ارشد',
    });
    assert.ok(approved);
    assert.equal(approved.status, 'APPROVED');
    assert.deepEqual(approved.assignedProjectIds.sort(), ['default', 'default-md2']);
    assert.equal(await repo.hasUserProjectAccess(regUser.id, 'default'), true);
    assert.equal(await repo.hasUserProjectAccess(regUser.id, 'default-md2'), true);
    assert.equal(await repo.hasUserProjectAccess(regUser.id, 'default-md3'), false);

    // 5. Create hashed session & verify lookup
    const session = await repo.createSession(regUser.id, {
      userAgent: 'node-test',
      ipAddress: '127.0.0.1',
    });
    const resolved = await repo.resolveSession(session.rawToken);
    assert.ok(resolved);
    assert.equal(resolved.appUser.id, regUser.id);
    assert.deepEqual(resolved.assignedProjectIds.sort(), ['default', 'default-md2']);

    // 6. Self-service email update normalizes and updates email cleanly
    const updatedEmail = await repo.updateUserEmail(regUser.id, 'S.Rezaei@MD1.MAPNAGROUP.COM', true);
    assert.ok(updatedEmail);
    assert.equal(updatedEmail.email, 's.rezaei@md1.mapnagroup.com');
    assert.equal(updatedEmail.emailVerified, true);
    assert.equal((await repo.findUserByEmail('s.rezaei@md1.mapnagroup.com'))?.id, regUser.id);

    // 7. Password reset OTP + password update + session revocation
    const resetOtp = await repo.createEmailOtp('s.rezaei@md1.mapnagroup.com', 'RESET_PASSWORD');
    const verifiedReset = await repo.verifyEmailOtp('s.rezaei@md1.mapnagroup.com', 'RESET_PASSWORD', resetOtp.code);
    assert.equal(verifiedReset.ok, true);
    await repo.updateUserPassword(regUser.id, 'NewStrongPass#2027');
    await repo.revokeAllUserSessions(regUser.id);
    assert.equal(await repo.resolveSession(session.rawToken), null);

    const refreshed = await repo.findUserById(regUser.id);
    assert.ok(refreshed);
    assert.equal(verifyPassword('NewStrongPass#2027', refreshed.passwordHash), true);
    assert.equal(verifyPassword('UserPass@2026', refreshed.passwordHash), false);

    // 8. Rejecting/suspending user revokes new active sessions immediately
    const session2 = await repo.createSession(regUser.id, {
      userAgent: 'node-test-2',
      ipAddress: '127.0.0.1',
    });
    await repo.updateUserAccessAndStatus(regUser.id, {
      status: 'REJECTED',
      approvedBy: 'مدیر ارشد',
    });
    assert.equal(await repo.resolveSession(session2.rawToken), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Session cookies always enforce HttpOnly and SameSite=Strict (plus Secure over HTTPS)', () => {
  const localAttrs = buildSessionCookieAttributes();
  assert.ok(localAttrs.includes('HttpOnly'));
  assert.ok(localAttrs.includes('SameSite=Strict'));

  const httpsReq = {
    secure: true,
    headers: { 'x-forwarded-proto': 'https' },
  } as unknown as Parameters<typeof buildSessionCookieAttributes>[0];
  const httpsAttrs = buildSessionCookieAttributes(httpsReq);
  assert.ok(httpsAttrs.includes('HttpOnly'));
  assert.ok(httpsAttrs.includes('SameSite=Strict'));
  assert.ok(httpsAttrs.includes('Secure'));
});
