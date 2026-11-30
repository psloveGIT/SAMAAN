export type SmsProvider = 'mock' | 'smsir' | 'kavenegar';

/**
 * Strict OTP action types mapped to concise Persian SMS TYPE labels
 * so every SMS.ir Verify message fits comfortably inside a single 70-character Persian SMS page.
 */
export enum SmsOtpActionType {
  REGISTER = 'register',
  LOGIN = 'login',
  CHANGE_PASSWORD = 'change_password',
  RESET_PASSWORD = 'reset_password',
  CHANGE_PHONE = 'change_phone',
  SENSITIVE_ACTION = 'sensitive_action',
  INVITE = 'invite',
}

/** Legacy uppercase purpose aliases accepted for backward compatibility. */
export type SmsOtpPurpose = 'LOGIN' | 'REGISTER' | SmsOtpActionType;

export const SMS_OTP_TYPE_LABELS: Readonly<Record<SmsOtpActionType, string>> = Object.freeze({
  [SmsOtpActionType.REGISTER]: 'ثبتنام',
  [SmsOtpActionType.LOGIN]: 'ورود',
  [SmsOtpActionType.CHANGE_PASSWORD]: 'تغییر رمز',
  [SmsOtpActionType.RESET_PASSWORD]: 'بازیابی رمز',
  [SmsOtpActionType.CHANGE_PHONE]: 'تغییر شماره',
  [SmsOtpActionType.SENSITIVE_ACTION]: 'عملیات حساس',
  [SmsOtpActionType.INVITE]: 'دعوتنامه',
});

export function normalizeSmsOtpActionType(
  raw: SmsOtpActionType | SmsOtpPurpose,
): SmsOtpActionType {
  const clean = String(raw || '').trim().toLowerCase();
  switch (clean) {
    case SmsOtpActionType.REGISTER:
      return SmsOtpActionType.REGISTER;
    case SmsOtpActionType.LOGIN:
      return SmsOtpActionType.LOGIN;
    case SmsOtpActionType.CHANGE_PASSWORD:
      return SmsOtpActionType.CHANGE_PASSWORD;
    case SmsOtpActionType.RESET_PASSWORD:
      return SmsOtpActionType.RESET_PASSWORD;
    case SmsOtpActionType.CHANGE_PHONE:
      return SmsOtpActionType.CHANGE_PHONE;
    case SmsOtpActionType.SENSITIVE_ACTION:
      return SmsOtpActionType.SENSITIVE_ACTION;
    case SmsOtpActionType.INVITE:
      return SmsOtpActionType.INVITE;
    default:
      throw new Error(`Unsupported SMS OTP action type: "${String(raw)}"`);
  }
}

export function resolveSmsOtpTypeLabel(
  actionType: SmsOtpActionType | SmsOtpPurpose,
): string {
  const normalized = normalizeSmsOtpActionType(actionType);
  return SMS_OTP_TYPE_LABELS[normalized];
}

export interface SmsIrVerifyPayload {
  mobile: string;
  templateId: number;
  parameters: [
    { name: 'TYPE'; value: string },
    { name: 'CODE'; value: string },
  ];
}

export function buildSmsIrVerifyPayload(params: {
  phone: string;
  code: string;
  templateId: number;
  actionType: SmsOtpActionType | SmsOtpPurpose;
}): SmsIrVerifyPayload {
  const mappedType = resolveSmsOtpTypeLabel(params.actionType);
  return {
    mobile: params.phone,
    templateId: params.templateId,
    parameters: [
      { name: 'TYPE', value: mappedType },
      { name: 'CODE', value: params.code },
    ],
  };
}

export interface SmsSendResult {
  sent: boolean;
  provider: SmsProvider;
  messageId?: string;
  actionType: SmsOtpActionType;
  typeLabel: string;
}

export interface SmsServiceConfig {
  provider: SmsProvider;
  apiKey: string;
  templateId: string;
}

export function resolveSmsConfig(env: NodeJS.ProcessEnv = process.env): SmsServiceConfig {
  const rawProvider = String(env.SMS_PROVIDER || 'mock').trim().toLowerCase();
  const provider: SmsProvider =
    rawProvider === 'smsir' || rawProvider === 'kavenegar' ? rawProvider : 'mock';
  return {
    provider,
    apiKey: String(env.SMS_API_KEY || '').trim(),
    templateId: String(env.SMS_TEMPLATE_ID || '').trim(),
  };
}

/**
 * Clean Iranian shared-pattern OTP SMS adapter.
 * Supports:
 * - `mock`: prints the OTP code & TYPE label to server logs for local/offline development (never exposes in HTTP body).
 * - `smsir`: SMS.ir Verify API (`POST https://api.sms.ir/v1/send/verify`) with dynamic `TYPE` + `CODE` parameters.
 * - `kavenegar`: Kavenegar Verify Lookup API (`https://api.kavenegar.com/v1/{apiKey}/verify/lookup.json`).
 */
export async function sendPatternOtpSms(
  params: {
    phone: string;
    code: string;
    actionType?: SmsOtpActionType;
    purpose?: SmsOtpPurpose;
  },
  configOverride?: Partial<SmsServiceConfig>,
): Promise<SmsSendResult> {
  const resolvedAction = normalizeSmsOtpActionType(
    params.actionType ?? params.purpose ?? SmsOtpActionType.LOGIN,
  );
  const mappedType = SMS_OTP_TYPE_LABELS[resolvedAction];

  const baseConfig = resolveSmsConfig();
  const config: SmsServiceConfig = {
    provider: configOverride?.provider ?? baseConfig.provider,
    apiKey: configOverride?.apiKey ?? baseConfig.apiKey,
    templateId: configOverride?.templateId ?? baseConfig.templateId,
  };

  if (config.provider === 'mock') {
    console.info(
      `[SAMAAN SMS MOCK] action=${resolvedAction} TYPE="${mappedType}" phone=${params.phone} CODE=${params.code} (valid 5m)`,
    );
    return {
      sent: true,
      provider: 'mock',
      messageId: `mock-${Date.now()}`,
      actionType: resolvedAction,
      typeLabel: mappedType,
    };
  }

  if (!config.apiKey || !config.templateId) {
    throw new Error(
      `SMS provider "${config.provider}" is configured, but SMS_API_KEY or SMS_TEMPLATE_ID is missing.`,
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    if (config.provider === 'smsir') {
      const numericTemplateId = Number(config.templateId);
      if (!Number.isFinite(numericTemplateId) || numericTemplateId <= 0) {
        throw new Error('SMS.ir requires a numeric SMS_TEMPLATE_ID.');
      }

      const payload = buildSmsIrVerifyPayload({
        phone: params.phone,
        code: params.code,
        templateId: numericTemplateId,
        actionType: resolvedAction,
      });

      const resp = await fetch('https://api.sms.ir/v1/send/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-API-KEY': config.apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const body = (await resp.json().catch(() => ({}))) as {
        status?: number;
        message?: string;
        data?: { messageId?: string | number };
      };
      if (!resp.ok || (typeof body.status === 'number' && body.status !== 1)) {
        throw new Error(
          `SMS.ir delivery failed (HTTP ${resp.status}): ${body.message || 'Unknown gateway error'}`,
        );
      }

      return {
        sent: true,
        provider: 'smsir',
        messageId: body.data?.messageId ? String(body.data.messageId) : undefined,
        actionType: resolvedAction,
        typeLabel: mappedType,
      };
    }

    // Kavenegar shared-pattern Verify Lookup
    const query = new URLSearchParams({
      receptor: params.phone,
      template: config.templateId,
      token: params.code,
      token2: mappedType,
    });
    const url = `https://api.kavenegar.com/v1/${encodeURIComponent(config.apiKey)}/verify/lookup.json`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: query.toString(),
      signal: controller.signal,
    });

    const body = (await resp.json().catch(() => ({}))) as {
      return?: { status?: number; message?: string };
      entries?: Array<{ messageid?: string | number }>;
    };
    if (!resp.ok || (body.return?.status && body.return.status !== 200)) {
      throw new Error(
        `Kavenegar delivery failed (HTTP ${resp.status}): ${body.return?.message || 'Unknown gateway error'}`,
      );
    }

    return {
      sent: true,
      provider: 'kavenegar',
      messageId: body.entries?.[0]?.messageid ? String(body.entries[0].messageid) : undefined,
      actionType: resolvedAction,
      typeLabel: mappedType,
    };
  } finally {
    clearTimeout(timeout);
  }
}
