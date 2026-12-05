import dns from 'node:dns';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import {
  isPreferredCorporateDomain,
  validateEmailAddress,
  WELL_KNOWN_VALID_EMAIL_DOMAINS,
} from '../shared/emailValidation.ts';

export type EmailOtpPurpose = 'LOGIN' | 'REGISTER' | 'RESET_PASSWORD';

export const EMAIL_APP_TITLE_FA = 'سمان | سامانه مدیریت انبارهای نیروگاهی';
export const EMAIL_APP_SUBTITLE_FA =
  'بستر جامع مدیریت انبار، تدارکات و کنترل تجهیزات پروژه‌های نیروگاهی';
export const EMAIL_APP_TITLE_EN = 'SAMAAN | Power Plant Warehouse Management System';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  configured: boolean;
}

export interface EmailServiceStatus {
  configured: boolean;
  mode: 'smtp' | 'dev_fallback' | 'unconfigured';
  host: string;
  port: number;
  secure: boolean;
  from: string;
  userConfigured: boolean;
  passConfigured: boolean;
  developerNotifyConfigured: boolean;
  isProduction: boolean;
}

export interface EmailSendResult {
  sent: boolean;
  mode: 'smtp' | 'dev_fallback' | 'unconfigured';
  messageId?: string;
  devPreviewMode?: boolean;
  devNoticeFa?: string;
  devNoticeEn?: string;
  errorFa?: string;
  errorEn?: string;
}

export interface DeveloperNotifyEmailResult {
  sent: boolean;
  mode: 'smtp' | 'skipped_no_recipient' | 'invalid_recipient' | 'unconfigured';
  recipientConfigured: boolean;
  messageId?: string;
}

export interface MxCheckResult {
  ok: boolean;
  checked: boolean;
  skippedReason?: 'well_known' | 'timeout_or_network';
  errorFa?: string;
  errorEn?: string;
}

export const EMAIL_OTP_PURPOSE_META: Readonly<
  Record<
    EmailOtpPurpose,
    {
      actionFa: string;
      actionEn: string;
      subjectFa: string;
      introFa: string;
    }
  >
> = Object.freeze({
  REGISTER: {
    actionFa: 'تایید ایمیل و ثبت‌نام',
    actionEn: 'Email Verification & Registration',
    subjectFa: `کد تایید ثبت‌نام — ${EMAIL_APP_TITLE_FA}`,
    introFa: 'برای تکمیل فرآیند ثبت‌نام و احراز مالکیت نشانی ایمیل خود، کد تایید ۶ رقمی زیر را در سامانه وارد کنید:',
  },
  LOGIN: {
    actionFa: 'ورود با کد ایمیلی',
    actionEn: 'Email OTP Sign-In',
    subjectFa: `کد تایید ورود به سامانه — ${EMAIL_APP_TITLE_FA}`,
    introFa: 'درخواست ورود با کد یک‌بارمصرف ایمیلی برای حساب کاربری شما ثبت شده است. برای ورود، کد ۶ رقمی زیر را وارد کنید:',
  },
  RESET_PASSWORD: {
    actionFa: 'بازیابی رمز عبور',
    actionEn: 'Password Reset',
    subjectFa: `کد تایید بازیابی رمز عبور — ${EMAIL_APP_TITLE_FA}`,
    introFa: 'درخواست بازنشانی رمز عبور حساب کاربری شما ثبت شده است. برای تنظیم رمز عبور جدید، کد تایید ۶ رقمی زیر را وارد کنید:',
  },
});

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig {
  const host = String(env.SMTP_HOST || '').trim();
  const rawPort = Number(env.SMTP_PORT || 587);
  const port = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? Math.floor(rawPort) : 587;
  const rawSecure = String(env.SMTP_SECURE || '').trim().toLowerCase();
  const secure =
    rawSecure === 'true' || rawSecure === '1'
      ? true
      : rawSecure === 'false' || rawSecure === '0'
        ? false
        : port === 465;
  const user = String(env.SMTP_USER || '').trim();
  const pass = String(env.SMTP_PASS || '').trim();

  const rawFrom = String(env.SMTP_FROM || '').trim();
  const fromEmail = String(env.SMTP_FROM_EMAIL || '').trim() || user || 'admin@samaanapp.ir';
  const fromName = String(env.SMTP_FROM_NAME || '').trim() || EMAIL_APP_TITLE_FA;
  const from = rawFrom || `"${fromName.replace(/"/g, '')}" <${fromEmail}>`;

  const configured = Boolean(host && user && pass);
  return {
    host,
    port,
    secure,
    user,
    pass,
    from,
    configured,
  };
}

export function getEmailServiceStatus(env: NodeJS.ProcessEnv = process.env): EmailServiceStatus {
  const cfg = resolveSmtpConfig(env);
  const isProduction = String(env.NODE_ENV || '').trim().toLowerCase() === 'production';
  const mode: EmailServiceStatus['mode'] = cfg.configured
    ? 'smtp'
    : isProduction
      ? 'unconfigured'
      : 'dev_fallback';
  const rawDevEmail = String(env.DEVELOPER_NOTIFY_EMAIL || '').trim();
  const developerNotifyConfigured = Boolean(rawDevEmail && validateEmailAddress(rawDevEmail).valid);

  return {
    configured: cfg.configured,
    mode,
    host: cfg.host || '',
    port: cfg.port,
    secure: cfg.secure,
    from: cfg.from,
    userConfigured: Boolean(cfg.user),
    passConfigured: Boolean(cfg.pass),
    developerNotifyConfigured,
    isProduction,
  };
}

let cachedTransporterKey = '';
let cachedTransporter: Transporter | null = null;

function getOrCreateTransporter(cfg: SmtpConfig): Transporter {
  const cacheKey = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.pass.length}`;
  if (cachedTransporter && cachedTransporterKey === cacheKey) {
    return cachedTransporter;
  }
  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  cachedTransporterKey = cacheKey;
  return cachedTransporter;
}

/**
 * Lightweight DNS MX record check with a strict timeout (default 2500ms).
 * Fails open gracefully on network/DNS timeouts or preview/offline environments,
 * and never falsely blocks `mapnagroup.com` or well-known valid providers.
 */
export async function verifyEmailDomainMx(
  rawEmail: string,
  options?: {
    timeoutMs?: number;
    resolver?: (domain: string) => Promise<Array<{ exchange: string; priority: number }>>;
  },
): Promise<MxCheckResult> {
  const check = validateEmailAddress(rawEmail);
  if (!check.valid) {
    return {
      ok: false,
      checked: false,
      errorFa: check.errorFa,
      errorEn: check.errorEn,
    };
  }

  const domain = check.domain;
  if (isPreferredCorporateDomain(domain) || WELL_KNOWN_VALID_EMAIL_DOMAINS.has(domain)) {
    return { ok: true, checked: false, skippedReason: 'well_known' };
  }

  const timeoutMs = options?.timeoutMs ?? 2500;
  const resolveMxFn = options?.resolver ?? ((d: string) => dns.promises.resolveMx(d));

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const records = await Promise.race([
      resolveMxFn(domain),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error('DNS MX lookup timeout') as NodeJS.ErrnoException;
          timeoutErr.code = 'ETIMEDOUT';
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);

    if (Array.isArray(records) && records.length > 0) {
      return { ok: true, checked: true };
    }

    return {
      ok: false,
      checked: true,
      errorFa: `دامنه ایمیل «${domain}» فاقد سرویس دریافت ایمیل (MX) معتبر است. لطفاً نشانی ایمیل را بررسی کنید.`,
      errorEn: `Email domain "${domain}" does not have valid mail (MX) records.`,
    };
  } catch (err) {
    const code = String((err as NodeJS.ErrnoException | undefined)?.code || '').toUpperCase();
    // Definitive non-existent domain / no MX record codes
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'NXDOMAIN') {
      return {
        ok: false,
        checked: true,
        errorFa: `دامنه ایمیل «${domain}» وجود ندارد یا قادر به دریافت ایمیل نیست. لطفاً نشانی صحیح وارد کنید.`,
        errorEn: `Email domain "${domain}" does not exist or cannot receive emails.`,
      };
    }
    // Network unreachable, DNS timeout, offline preview, SERVFAIL -> fail open gracefully
    return { ok: true, checked: false, skippedReason: 'timeout_or_network' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function buildOtpEmailTemplate(params: {
  code: string;
  purpose: EmailOtpPurpose;
  ttlMinutes?: number;
  recipientEmail?: string;
}): { subject: string; html: string; text: string } {
  const ttlMinutes = params.ttlMinutes ?? 10;
  const meta = EMAIL_OTP_PURPOSE_META[params.purpose];
  const safeCode = escapeHtml(params.code);
  const safeTitle = escapeHtml(EMAIL_APP_TITLE_FA);
  const safeSubtitle = escapeHtml(EMAIL_APP_SUBTITLE_FA);
  const safeAction = escapeHtml(meta.actionFa);
  const safeIntro = escapeHtml(meta.introFa);
  const safeRecipient = params.recipientEmail ? escapeHtml(params.recipientEmail) : '';

  const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(meta.subjectFa)}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:Tahoma,Arial,sans-serif;color:#0f172a;direction:rtl;text-align:right;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="background-color:#0f766e;padding:24px 28px;text-align:right;">
        <div style="font-size:19px;font-weight:bold;color:#ffffff;line-height:1.5;">${safeTitle}</div>
        <div style="font-size:12px;color:#ccfbf1;margin-top:6px;line-height:1.6;">${safeSubtitle}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <div style="display:inline-block;padding:4px 12px;border-radius:8px;background-color:#f0fdfa;border:1px solid #99f6e4;color:#0f766e;font-size:12px;font-weight:bold;margin-bottom:16px;">
          ${safeAction}
        </div>
        <p style="margin:0 0 18px 0;font-size:14px;line-height:1.9;color:#334155;">
          ${safeIntro}
        </p>
        <div style="margin:22px 0;padding:18px 20px;background-color:#f8fafc;border:2px dashed #0f766e;border-radius:14px;text-align:center;">
          <div style="font-size:11px;color:#64748b;margin-bottom:8px;">کد تایید یک‌بارمصرف ۶ رقمی</div>
          <div dir="ltr" style="font-family:'Courier New',Consolas,monospace;font-size:32px;font-weight:bold;letter-spacing:10px;color:#0f172a;">
            ${safeCode}
          </div>
        </div>
        <p style="margin:0 0 14px 0;font-size:13px;line-height:1.8;color:#475569;">
          مدت اعتبار این کد <strong>${ttlMinutes} دقیقه</strong> است و پس از یک بار استفاده منقضی می‌شود.
        </p>
        <div style="padding:12px 14px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:12px;line-height:1.8;color:#92400e;">
          <strong>نکته امنیتی:</strong> اگر شما این درخواست را ثبت نکرده‌اید، این ایمیل را نادیده بگیرید و کد تایید را در اختیار هیچ فرد دیگری قرار ندهید.
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.7;">
        این پیام به‌صورت خودکار توسط ${safeTitle} ارسال شده است.${safeRecipient ? ` (گیرنده: <span dir="ltr">${safeRecipient}</span>)` : ''}
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    EMAIL_APP_TITLE_FA,
    EMAIL_APP_SUBTITLE_FA,
    '',
    `موضوع: ${meta.actionFa}`,
    meta.introFa,
    '',
    `کد تایید شما: ${params.code}`,
    `مدت اعتبار: ${ttlMinutes} دقیقه`,
    '',
    'نکته امنیتی: این کد را در اختیار دیگران قرار ندهید. اگر شما این درخواست را ارسال نکرده‌اید، این پیام را نادیده بگیرید.',
  ].join('\n');

  return {
    subject: meta.subjectFa,
    html,
    text,
  };
}

export function buildAdminTestEmailTemplate(params: {
  recipientEmail: string;
  senderFrom: string;
  sentAtIso: string;
}): { subject: string; html: string; text: string } {
  const safeTitle = escapeHtml(EMAIL_APP_TITLE_FA);
  const safeSubtitle = escapeHtml(EMAIL_APP_SUBTITLE_FA);
  const safeRecipient = escapeHtml(params.recipientEmail);
  const safeSender = escapeHtml(params.senderFrom);
  const safeTime = escapeHtml(params.sentAtIso);

  const subject = `ایمیل آزمایشی اتصال SMTP — ${EMAIL_APP_TITLE_FA}`;
  const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:Tahoma,Arial,sans-serif;color:#0f172a;direction:rtl;text-align:right;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="background-color:#0f766e;padding:22px 26px;">
        <div style="font-size:18px;font-weight:bold;color:#ffffff;">${safeTitle}</div>
        <div style="font-size:12px;color:#ccfbf1;margin-top:6px;">${safeSubtitle}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:26px;">
        <div style="font-size:15px;font-weight:bold;color:#0f766e;margin-bottom:12px;">
          اتصال سرویس ایمیل SMTP با موفقیت برقرار است
        </div>
        <p style="margin:0 0 14px 0;font-size:13.5px;line-height:1.9;color:#334155;">
          این پیام آزمایشی از پنل مدیریت سامانه برای اطمینان از صحت تنظیمات ارسال ایمیل و تحویل کدهای تایید ارسال شده است.
        </p>
        <div style="padding:12px 14px;border-radius:10px;background-color:#f8fafc;border:1px solid #e2e8f0;font-size:12px;color:#475569;line-height:1.9;">
          <div><strong>فرستنده:</strong> <span dir="ltr">${safeSender}</span></div>
          <div><strong>گیرنده:</strong> <span dir="ltr">${safeRecipient}</span></div>
          <div><strong>زمان ارسال (UTC):</strong> <span dir="ltr">${safeTime}</span></div>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    EMAIL_APP_TITLE_FA,
    EMAIL_APP_SUBTITLE_FA,
    '',
    'اتصال سرویس ایمیل SMTP با موفقیت برقرار است.',
    `فرستنده: ${params.senderFrom}`,
    `گیرنده: ${params.recipientEmail}`,
    `زمان ارسال (UTC): ${params.sentAtIso}`,
  ].join('\n');

  return { subject, html, text };
}

export async function sendOtpEmail(
  params: {
    to: string;
    code: string;
    purpose: EmailOtpPurpose;
    ttlMinutes?: number;
  },
  options?: {
    env?: NodeJS.ProcessEnv;
    transporterOverride?: Pick<Transporter, 'sendMail'>;
  },
): Promise<EmailSendResult> {
  const env = options?.env ?? process.env;
  const cfg = resolveSmtpConfig(env);
  const isProduction = String(env.NODE_ENV || '').trim().toLowerCase() === 'production';
  const ttlMinutes = params.ttlMinutes ?? 10;

  if (!cfg.configured && !options?.transporterOverride) {
    // Always log clearly in non-production dev/preview so testing works without SMTP credentials
    if (!isProduction) {
      console.info(
        `[SAMAAN EMAIL DEV FALLBACK] purpose=${params.purpose} to=${params.to} CODE=${params.code} (valid ${ttlMinutes}m)`,
      );
      return {
        sent: true,
        mode: 'dev_fallback',
        messageId: `dev-fallback-${Date.now()}`,
        devPreviewMode: true,
        devNoticeFa:
          'سرویس SMTP در محیط پیش‌نمایش تنظیم نشده است؛ کد تایید ۶ رقمی در لاگ سرور ثبت شد.',
        devNoticeEn:
          'SMTP is not configured in this preview environment; the 6-digit verification code was logged to the server console.',
      };
    }

    console.error(
      `[SAMAAN EMAIL] Cannot send ${params.purpose} OTP to ${params.to}: SMTP_HOST, SMTP_USER, or SMTP_PASS is missing.`,
    );
    return {
      sent: false,
      mode: 'unconfigured',
      errorFa:
        'سرویس ارسال ایمیل (SMTP) روی سرور پیکربندی نشده است. لطفاً با مدیر سامانه تماس بگیرید.',
      errorEn:
        'SMTP email service is not configured on the server. Please contact the system administrator.',
    };
  }

  const template = buildOtpEmailTemplate({
    code: params.code,
    purpose: params.purpose,
    ttlMinutes,
    recipientEmail: params.to,
  });

  const transporter = options?.transporterOverride ?? getOrCreateTransporter(cfg);
  const info = await transporter.sendMail({
    from: cfg.from,
    to: params.to,
    subject: template.subject,
    text: template.text,
    html: template.html,
  });

  return {
    sent: true,
    mode: 'smtp',
    messageId: info?.messageId ? String(info.messageId) : undefined,
  };
}

export async function sendAdminTestEmail(
  recipientEmail: string,
  options?: {
    env?: NodeJS.ProcessEnv;
    transporterOverride?: Pick<Transporter, 'sendMail'>;
  },
): Promise<EmailSendResult> {
  const env = options?.env ?? process.env;
  const cfg = resolveSmtpConfig(env);

  if (!cfg.configured && !options?.transporterOverride) {
    return {
      sent: false,
      mode: 'unconfigured',
      errorFa:
        'تنظیمات SMTP (متغیرهای SMTP_HOST، SMTP_USER و SMTP_PASS) هنوز در فایل محیطی سرور مقداردهی نشده‌اند.',
      errorEn:
        'SMTP settings (SMTP_HOST, SMTP_USER, SMTP_PASS) are not yet configured in the server environment.',
    };
  }

  const template = buildAdminTestEmailTemplate({
    recipientEmail,
    senderFrom: cfg.from,
    sentAtIso: new Date().toISOString(),
  });

  const transporter = options?.transporterOverride ?? getOrCreateTransporter(cfg);
  const info = await transporter.sendMail({
    from: cfg.from,
    to: recipientEmail,
    subject: template.subject,
    text: template.text,
    html: template.html,
  });

  return {
    sent: true,
    mode: 'smtp',
    messageId: info?.messageId ? String(info.messageId) : undefined,
  };
}

/**
 * Optional developer notification delivery routed through the configured SMTP pipeline.
 * - Never falls back to hardcoded personal email addresses when DEVELOPER_NOTIFY_EMAIL is empty.
 * - Never exposes SMTP credentials or secrets in return values.
 * - Bounds attachments (max 5 files, max 4 MB decoded total) to prevent payload abuse.
 */
export async function sendDeveloperNotificationEmail(
  params: {
    subject: string;
    text: string;
    attachments?: Array<{ fileName: string; dataBase64: string }>;
  },
  options?: {
    env?: NodeJS.ProcessEnv;
    transporterOverride?: Pick<Transporter, 'sendMail'>;
  },
): Promise<DeveloperNotifyEmailResult> {
  const env = options?.env ?? process.env;
  const rawRecipient = String(env.DEVELOPER_NOTIFY_EMAIL || '').trim();
  if (!rawRecipient) {
    return {
      sent: false,
      mode: 'skipped_no_recipient',
      recipientConfigured: false,
    };
  }

  const emailCheck = validateEmailAddress(rawRecipient);
  if (!emailCheck.valid) {
    return {
      sent: false,
      mode: 'invalid_recipient',
      recipientConfigured: false,
    };
  }

  const cfg = resolveSmtpConfig(env);
  if (!cfg.configured && !options?.transporterOverride) {
    return {
      sent: false,
      mode: 'unconfigured',
      recipientConfigured: true,
    };
  }

  const MAX_ATTACHMENTS = 5;
  const MAX_TOTAL_ATT_BYTES = 4 * 1024 * 1024;
  const safeAttachments: Array<{ filename: string; content: Buffer }> = [];
  let totalAttBytes = 0;

  for (const att of (params.attachments || []).slice(0, MAX_ATTACHMENTS)) {
    const cleanB64 = String(att?.dataBase64 || '').replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    if (!cleanB64) continue;
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length === 0 || totalAttBytes + buf.length > MAX_TOTAL_ATT_BYTES) continue;
    totalAttBytes += buf.length;
    const safeName = String(att?.fileName || 'attachment.bin').replace(/[/\\<>:"|?*\x00-\x1f]/g, '_').slice(0, 120);
    safeAttachments.push({ filename: safeName || 'attachment.bin', content: buf });
  }

  const safeSubject = String(params.subject || 'SAMAAN Notification').slice(0, 240);
  const safeText = String(params.text || '').slice(0, 12000);
  const safeHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:20px;background:#f1f5f9;font-family:Tahoma,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="background:#0f766e;color:#ffffff;padding:16px 20px;font-weight:bold;font-size:15px;">
      ${escapeHtml(safeSubject)}
    </div>
    <pre style="margin:0;padding:20px;white-space:pre-wrap;word-break:break-word;font-family:Tahoma,Arial,sans-serif;font-size:13px;line-height:1.8;color:#334155;">${escapeHtml(safeText)}</pre>
  </div>
</body>
</html>`;

  const transporter = options?.transporterOverride ?? getOrCreateTransporter(cfg);
  const info = await transporter.sendMail({
    from: cfg.from,
    to: emailCheck.normalized,
    subject: safeSubject,
    text: safeText,
    html: safeHtml,
    ...(safeAttachments.length > 0 ? { attachments: safeAttachments } : {}),
  });

  return {
    sent: true,
    mode: 'smtp',
    recipientConfigured: true,
    messageId: info?.messageId ? String(info.messageId) : undefined,
  };
}
