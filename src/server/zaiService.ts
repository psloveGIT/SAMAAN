/**
 * Unified Server-Side Z.AI OpenAI-Compatible REST Service (zero external SDK lock-in).
 * Reads ZAI_* configuration strictly from server environment variables,
 * always sets thinking: { type: "disabled" } so reasoning_tokens stays 0,
 * retries HTTP 429 / Z.AI code 1305 with backoff, rotates through ZAI_FALLBACK_CHAT_MODELS,
 * enforces AbortController timeouts, validates ZAI_BASE_URL (http/https),
 * and sanitizes all upstream HTML/4xx/5xx errors into clean bilingual Persian/English messages.
 */

export const DEFAULT_ZAI_BASE_URL = 'https://api.z.ai/api/paas/v4';
export const DEFAULT_ZAI_CHAT_MODEL = 'glm-4.6v-flash';
export const DEFAULT_ZAI_VISION_MODEL = 'glm-4.6v-flash';
export const DEFAULT_ZAI_FALLBACK_CHAT_MODELS: readonly string[] = ['glm-4.7-flash', 'glm-4.5-flash'];
export const DEFAULT_ZAI_RETRY_DELAYS_MS: readonly number[] = [1500, 3000];
export const DEFAULT_ZAI_TIMEOUT_MS = 45000;
export const MAX_TOOL_CALL_ITERATIONS = 4;

export interface ZaiConfig {
  apiKey: string;
  configured: boolean;
  baseUrl: string;
  baseUrlInvalid: boolean;
  chatModel: string;
  visionModel: string;
  fallbackChatModels: string[];
}

export interface ZaiPublicStatus {
  configured: boolean;
  mode: 'zai' | 'local_fallback';
  baseUrl: string;
  baseUrlInvalid: boolean;
  chatModel: string;
  visionModel: string;
  fallbackChatModels: string[];
}

export interface ZaiToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ZaiToolCall {
  id: string;
  type?: 'function';
  function: {
    name: string;
    arguments: string | Record<string, unknown>;
  };
}

export type ZaiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ZaiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ZaiContentPart[] | null;
  tool_calls?: ZaiToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ZaiChatRequestOptions {
  messages: ZaiChatMessage[];
  model?: string;
  tools?: ZaiToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'any';
  responseFormat?: 'json_object';
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  allowFallbackModels?: boolean;
  retryDelaysMs?: readonly number[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export interface ZaiChatResult {
  content: string;
  toolCalls: ZaiToolCall[];
  model: string;
  finishReason: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface ZaiVisionRequestOptions {
  prompt: string;
  systemInstruction?: string;
  images: Array<{ mimeType: string; base64Data: string }>;
  model?: string;
  responseFormat?: 'json_object';
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  retryDelaysMs?: readonly number[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export interface ZaiConnectionTestResult {
  ok: boolean;
  configured: boolean;
  mode: 'zai' | 'local_fallback';
  latencyMs: number;
  baseUrl: string;
  chatModel: string;
  visionModel: string;
  fallbackChatModels: string[];
  testedModel?: string;
  replySnippet?: string;
  code?: string;
  messageFa: string;
  messageEn: string;
}

export class ZaiServiceError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly messageFa: string;
  public readonly messageEn: string;
  public readonly transient: boolean;
  public readonly isRateLimit: boolean;

  constructor(params: {
    status: number;
    code: string;
    messageFa: string;
    messageEn: string;
    transient?: boolean;
    isRateLimit?: boolean;
  }) {
    super(params.messageEn);
    this.name = 'ZaiServiceError';
    this.status = params.status;
    this.code = params.code;
    this.messageFa = params.messageFa;
    this.messageEn = params.messageEn;
    this.transient = Boolean(params.transient);
    this.isRateLimit = Boolean(params.isRateLimit);
  }
}

/**
 * Validates ZAI_BASE_URL to allow only http:// or https:// origins and trims trailing slashes.
 */
export function validateZaiBaseUrl(raw?: string | null): {
  url: string;
  invalid: boolean;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { url: DEFAULT_ZAI_BASE_URL, invalid: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { url: DEFAULT_ZAI_BASE_URL, invalid: true };
    }
    if (!parsed.hostname) {
      return { url: DEFAULT_ZAI_BASE_URL, invalid: true };
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return {
      url: `${parsed.origin}${cleanPath}`,
      invalid: false,
    };
  } catch {
    return { url: DEFAULT_ZAI_BASE_URL, invalid: true };
  }
}

export function parseFallbackChatModels(raw?: string | null): string[] {
  if (raw === undefined || raw === null) {
    return [...DEFAULT_ZAI_FALLBACK_CHAT_MODELS];
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return [...DEFAULT_ZAI_FALLBACK_CHAT_MODELS];
  }
  if (trimmed.toLowerCase() === 'none' || trimmed === '-') {
    return [];
  }
  const seen = new Set<string>();
  const models: string[] = [];
  for (const part of trimmed.split(',')) {
    const m = part.trim();
    if (m && !seen.has(m)) {
      seen.add(m);
      models.push(m);
    }
  }
  return models;
}

export function getZaiConfig(env: NodeJS.ProcessEnv = process.env): ZaiConfig {
  const apiKey = String(env.ZAI_API_KEY || '').trim();
  const baseCheck = validateZaiBaseUrl(env.ZAI_BASE_URL);
  const chatModel = String(env.ZAI_CHAT_MODEL || '').trim() || DEFAULT_ZAI_CHAT_MODEL;
  const visionModel = String(env.ZAI_VISION_MODEL || '').trim() || DEFAULT_ZAI_VISION_MODEL;
  const fallbackChatModels = parseFallbackChatModels(env.ZAI_FALLBACK_CHAT_MODELS).filter(
    (m) => m !== chatModel,
  );
  return {
    apiKey,
    configured: apiKey.length > 0 && !baseCheck.invalid,
    baseUrl: baseCheck.url,
    baseUrlInvalid: baseCheck.invalid,
    chatModel,
    visionModel,
    fallbackChatModels,
  };
}

export function getZaiPublicStatus(env: NodeJS.ProcessEnv = process.env): ZaiPublicStatus {
  const cfg = getZaiConfig(env);
  return {
    configured: cfg.configured,
    mode: cfg.configured ? 'zai' : 'local_fallback',
    baseUrl: cfg.baseUrl,
    baseUrlInvalid: cfg.baseUrlInvalid,
    chatModel: cfg.chatModel,
    visionModel: cfg.visionModel,
    fallbackChatModels: cfg.fallbackChatModels,
  };
}

function isLikelyHtml(text: string): boolean {
  const sample = text.slice(0, 600).trim().toLowerCase();
  return (
    sample.startsWith('<!doctype') ||
    sample.startsWith('<html') ||
    sample.includes('<head>') ||
    sample.includes('<body') ||
    sample.includes('<title>')
  );
}

function extractUpstreamErrorMeta(rawBody: string): { code: string; message: string } {
  const trimmed = String(rawBody || '').trim();
  if (!trimmed || isLikelyHtml(trimmed)) return { code: '', message: '' };
  try {
    const parsed = JSON.parse(trimmed) as {
      code?: string | number;
      message?: string;
      detail?: string;
      error?: string | { code?: string | number; message?: string };
    };
    if (parsed && typeof parsed.error === 'object' && parsed.error) {
      return {
        code: parsed.error.code !== undefined ? String(parsed.error.code).trim() : '',
        message: typeof parsed.error.message === 'string' ? parsed.error.message.trim() : '',
      };
    }
    const msg =
      (typeof parsed?.message === 'string' && parsed.message) ||
      (typeof parsed?.detail === 'string' && parsed.detail) ||
      (typeof parsed?.error === 'string' && parsed.error) ||
      '';
    return {
      code: parsed?.code !== undefined ? String(parsed.code).trim() : '',
      message: String(msg).trim(),
    };
  } catch {
    return { code: '', message: '' };
  }
}

export function isZaiOverloadBody(rawBody: string): boolean {
  const meta = extractUpstreamErrorMeta(rawBody);
  return meta.code === '1305' || meta.code === '1302' || meta.code === '1303';
}

/**
 * Sanitizes any upstream Z.AI HTTP error (including HTML WAF pages, 401/403/429/code 1305/5xx)
 * into clean, safe Persian & English messages without leaking API keys or raw HTML.
 */
export function sanitizeZaiError(status: number, rawBody: string): ZaiServiceError {
  const html = isLikelyHtml(rawBody);
  const meta = extractUpstreamErrorMeta(rawBody);
  const isOverload = status === 429 || meta.code === '1305' || meta.code === '1302' || meta.code === '1303';

  if (status === 401) {
    return new ZaiServiceError({
      status: 401,
      code: 'ZAI_UNAUTHORIZED',
      messageFa: 'کلید ZAI_API_KEY نامعتبر یا منقضی شده است. لطفاً مقدار کلید را در تنظیمات سرور بررسی کنید.',
      messageEn: 'Invalid or expired ZAI_API_KEY. Please verify the API key in server environment settings.',
      transient: false,
      isRateLimit: false,
    });
  }

  if (status === 403) {
    return new ZaiServiceError({
      status: 403,
      code: 'ZAI_FORBIDDEN',
      messageFa:
        'دسترسی به سرویس Z.AI مسدود شد (کد ۴۰۳). لطفاً سطح دسترسی کلید یا تنظیمات شبکه/فایروال سرور را بررسی کنید.',
      messageEn:
        'Access to Z.AI was denied (HTTP 403). Verify API key permissions or server firewall/proxy settings.',
      transient: false,
      isRateLimit: false,
    });
  }

  if (isOverload) {
    const codeTag = meta.code ? ` (کد ${meta.code})` : '';
    const codeTagEn = meta.code ? ` (code ${meta.code})` : '';
    return new ZaiServiceError({
      status: 429,
      code: meta.code === '1305' ? 'ZAI_OVERLOADED_1305' : 'ZAI_RATE_LIMITED',
      messageFa: `سرویس Z.AI موقتاً پرترافیک یا به سقف مجاز درخواست رسیده است${codeTag}. لطفاً چند لحظه بعد دوباره تلاش کنید.`,
      messageEn: `Z.AI is temporarily busy or rate-limited${codeTagEn}. Please retry in a few seconds.`,
      transient: true,
      isRateLimit: true,
    });
  }

  if (status === 404) {
    return new ZaiServiceError({
      status: 404,
      code: 'ZAI_NOT_FOUND',
      messageFa:
        'مدل یا مسیر درخواستی در Z.AI یافت نشد (۴۰۴). نام مدل (مثلاً glm-4.6v-flash) و ZAI_BASE_URL را بررسی کنید.',
      messageEn:
        'Requested Z.AI model or endpoint was not found (HTTP 404). Verify model name and ZAI_BASE_URL.',
      transient: false,
      isRateLimit: false,
    });
  }

  if (status === 413) {
    return new ZaiServiceError({
      status: 413,
      code: 'ZAI_PAYLOAD_TOO_LARGE',
      messageFa: 'حجم فایل یا پیام ارسالی بیش از سقف مجاز سرویس Z.AI است.',
      messageEn: 'Request payload exceeds the maximum size accepted by Z.AI.',
      transient: false,
      isRateLimit: false,
    });
  }

  if (status >= 500 || html) {
    return new ZaiServiceError({
      status: status >= 500 ? status : 502,
      code: 'ZAI_UPSTREAM_UNAVAILABLE',
      messageFa:
        'سرویس Z.AI موقتاً در دسترس نیست یا پاسخ غیرمنتظره ارسال کرد. لطفاً لحظاتی دیگر مجدداً تلاش کنید.',
      messageEn: 'Z.AI service is temporarily unavailable or returned an unexpected response. Please retry shortly.',
      transient: true,
      isRateLimit: false,
    });
  }

  const safeDetail = meta.message ? meta.message.replace(/\s+/g, ' ').slice(0, 180) : '';
  return new ZaiServiceError({
    status: status || 502,
    code: 'ZAI_REQUEST_FAILED',
    messageFa: safeDetail
      ? `درخواست به سرویس Z.AI با خطا مواجه شد: ${safeDetail}`
      : `درخواست به سرویس Z.AI با خطا مواجه شد (کد وضعیت ${status || 502}).`,
    messageEn: safeDetail
      ? `Z.AI request failed: ${safeDetail}`
      : `Z.AI request failed (HTTP ${status || 502}).`,
    transient: status >= 500,
    isRateLimit: false,
  });
}

export function normalizeThrownZaiError(err: unknown, timeoutMs?: number): ZaiServiceError {
  if (err instanceof ZaiServiceError) {
    return err;
  }
  const isAbort =
    Boolean(err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError');
  if (isAbort) {
    const secs = timeoutMs ? Math.round(timeoutMs / 1000) : 45;
    return new ZaiServiceError({
      status: 504,
      code: 'ZAI_TIMEOUT',
      messageFa: `زمان انتظار برای پاسخ سرویس Z.AI به پایان رسید (${secs} ثانیه). لطفاً مجدداً تلاش کنید.`,
      messageEn: `Z.AI request timed out after ${secs}s. Please retry.`,
      transient: true,
      isRateLimit: false,
    });
  }
  return new ZaiServiceError({
    status: 503,
    code: 'ZAI_NETWORK_ERROR',
    messageFa:
      'برقراری ارتباط شبکه‌ای با سرور Z.AI ممکن نشد. دسترسی اینترنت سرور، DNS (IPv4) یا نشانی ZAI_BASE_URL را بررسی کنید.',
    messageEn:
      'Could not connect to Z.AI over the network. Verify server outbound connectivity, IPv4 DNS, or ZAI_BASE_URL.',
    transient: true,
    isRateLimit: false,
  });
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    throw normalizeThrownZaiError(err, timeoutMs);
  } finally {
    clearTimeout(timer);
  }
}

function normalizeMessageContent(rawContent: unknown): string {
  if (typeof rawContent === 'string') return rawContent;
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text || '');
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function requireConfiguredZai(env?: NodeJS.ProcessEnv): ZaiConfig {
  const cfg = getZaiConfig(env);
  if (cfg.baseUrlInvalid) {
    throw new ZaiServiceError({
      status: 500,
      code: 'ZAI_INVALID_BASE_URL',
      messageFa: 'نشانی ZAI_BASE_URL نامعتبر است. نشانی باید با http:// یا https:// شروع شود.',
      messageEn: 'Invalid ZAI_BASE_URL configuration. URL must start with http:// or https://.',
      transient: false,
    });
  }
  if (!cfg.configured) {
    throw new ZaiServiceError({
      status: 503,
      code: 'ZAI_NOT_CONFIGURED',
      messageFa: 'کلید ZAI_API_KEY در سرور تنظیم نشده است؛ سامانه در حالت موتور محلی فعالیت می‌کند.',
      messageEn: 'ZAI_API_KEY is not configured on the server; using local deterministic mode.',
      transient: false,
    });
  }
  return cfg;
}

function extractBalancedJsonSnippet(text: string): string | null {
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';
  if (firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)) {
    start = firstBrace;
    openChar = '{';
    closeChar = '}';
  } else if (firstBracket >= 0) {
    start = firstBracket;
    openChar = '[';
    closeChar = ']';
  }
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

/**
 * Safely strips markdown code fences (```json ... ```) and any leading/trailing prose
 * before parsing JSON returned by Z.AI GLM models.
 */
export function extractJsonFromZaiText<T = Record<string, unknown>>(rawText: string): T {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new ZaiServiceError({
      status: 502,
      code: 'ZAI_EMPTY_JSON',
      messageFa: 'پاسخ ساختاریافته‌ای از سرویس Z.AI دریافت نشد.',
      messageEn: 'Empty structured JSON response from Z.AI.',
      transient: true,
    });
  }

  // Prefer fenced JSON block if present (even surrounded by leading/trailing prose)
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates: string[] = [];
  if (fenceMatch && fenceMatch[1]) {
    candidates.push(fenceMatch[1].trim());
  }
  candidates.push(trimmed);

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      const balanced = extractBalancedJsonSnippet(candidate);
      if (balanced) {
        try {
          return JSON.parse(balanced) as T;
        } catch {
          // continue to next candidate
        }
      }
    }
  }

  throw new ZaiServiceError({
    status: 502,
    code: 'ZAI_MALFORMED_JSON',
    messageFa: 'قالب خروجی JSON دریافتی از Z.AI قابل پردازش نبود.',
    messageEn: 'Malformed JSON output received from Z.AI.',
    transient: true,
  });
}

function buildZaiChatRequestBody(params: {
  model: string;
  options: ZaiChatRequestOptions;
  includeThinking: boolean;
  overrideMaxTokens?: number;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.options.messages,
    temperature: typeof params.options.temperature === 'number' ? params.options.temperature : 0.15,
  };

  if (params.includeThinking) {
    body.thinking = { type: 'disabled' };
  }

  const effectiveMaxTokens =
    typeof params.overrideMaxTokens === 'number'
      ? params.overrideMaxTokens
      : params.options.maxTokens;
  if (typeof effectiveMaxTokens === 'number') {
    body.max_tokens = effectiveMaxTokens;
  }
  if (params.options.tools && params.options.tools.length > 0) {
    body.tools = params.options.tools;
    body.tool_choice = params.options.toolChoice || 'auto';
  }
  if (params.options.responseFormat === 'json_object') {
    body.response_format = { type: 'json_object' };
  }
  return body;
}

function computeThinkingFallbackMaxTokens(originalMaxTokens?: number): number {
  if (typeof originalMaxTokens === 'number' && Number.isFinite(originalMaxTokens) && originalMaxTokens > 0) {
    return Math.max(Math.round(originalMaxTokens * 2), originalMaxTokens + 1024, 2048);
  }
  return 4096;
}

async function executeSingleZaiChatCompletion(params: {
  cfg: ZaiConfig;
  model: string;
  options: ZaiChatRequestOptions;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}): Promise<ZaiChatResult> {
  const trimmedKey = params.cfg.apiKey.trim();
  const headers = {
    Authorization: `Bearer ${trimmedKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const initialBody = buildZaiChatRequestBody({
    model: params.model,
    options: params.options,
    includeThinking: true,
  });

  let res = await fetchWithTimeout(
    `${params.cfg.baseUrl}/chat/completions`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(initialBody),
    },
    params.timeoutMs,
    params.fetchImpl,
  );
  let rawText = await res.text();

  // If a Z.AI model rejects `thinking: { type: "disabled" }` with HTTP 400,
  // retry once without the `thinking` field and with a higher `max_tokens`.
  if (res.status === 400) {
    const retryBody = buildZaiChatRequestBody({
      model: params.model,
      options: params.options,
      includeThinking: false,
      overrideMaxTokens: computeThinkingFallbackMaxTokens(params.options.maxTokens),
    });
    res = await fetchWithTimeout(
      `${params.cfg.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(retryBody),
      },
      params.timeoutMs,
      params.fetchImpl,
    );
    rawText = await res.text();
  }

  if (!res.ok) {
    throw sanitizeZaiError(res.status, rawText);
  }
  if (isLikelyHtml(rawText)) {
    throw sanitizeZaiError(502, rawText);
  }

  let parsed: {
    model?: string;
    error?: { code?: string | number; message?: string };
    choices?: Array<{
      finish_reason?: string;
      message?: {
        content?: unknown;
        tool_calls?: ZaiToolCall[];
      };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw sanitizeZaiError(502, rawText);
  }

  // Some OpenAI-compatible gateways return HTTP 200 with an error body (e.g., Z.AI code 1305)
  if (parsed.error && (!parsed.choices || parsed.choices.length === 0)) {
    throw sanitizeZaiError(isZaiOverloadBody(rawText) ? 429 : 502, rawText);
  }

  const firstChoice = parsed.choices?.[0];
  const msg = firstChoice?.message;
  const content = normalizeMessageContent(msg?.content);
  const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];

  return {
    content,
    toolCalls,
    model: parsed.model || params.model,
    finishReason: firstChoice?.finish_reason || 'stop',
    usage: parsed.usage
      ? {
          promptTokens: parsed.usage.prompt_tokens,
          completionTokens: parsed.usage.completion_tokens,
          totalTokens: parsed.usage.total_tokens,
        }
      : undefined,
  };
}

/**
 * Calls Z.AI `/chat/completions` with:
 * - Always `thinking: { type: "disabled" }`
 * - Retry with short backoff on HTTP 429 or Z.AI overload code `1305`
 * - Automatic rotation through `ZAI_FALLBACK_CHAT_MODELS` on 429/5xx/timeout for chat endpoints
 */
export async function callZaiChat(options: ZaiChatRequestOptions): Promise<ZaiChatResult> {
  const cfg = requireConfiguredZai(options.env);
  const primaryModel = options.model || cfg.chatModel;
  const timeoutMs = options.timeoutMs ?? DEFAULT_ZAI_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl || fetch;
  const retryDelays = options.retryDelaysMs ?? DEFAULT_ZAI_RETRY_DELAYS_MS;

  const candidateModels: string[] = [primaryModel];
  if (options.allowFallbackModels !== false) {
    for (const fb of cfg.fallbackChatModels) {
      if (fb && !candidateModels.includes(fb)) {
        candidateModels.push(fb);
      }
    }
  }

  let lastError: ZaiServiceError | null = null;

  for (let mIdx = 0; mIdx < candidateModels.length; mIdx += 1) {
    const model = candidateModels[mIdx];
    const maxAttemptsForModel = 1 + retryDelays.length;

    for (let attempt = 0; attempt < maxAttemptsForModel; attempt += 1) {
      try {
        return await executeSingleZaiChatCompletion({
          cfg,
          model,
          options,
          timeoutMs,
          fetchImpl,
        });
      } catch (err) {
        const mapped = normalizeThrownZaiError(err, timeoutMs);
        lastError = mapped;

        // Auth / bad-request errors won't be fixed by retrying or rotating models
        if (mapped.status === 401 || mapped.status === 403 || mapped.status === 413) {
          throw mapped;
        }

        // Retry with backoff on 429 / code 1305 while attempts remain for this model
        if (mapped.isRateLimit && attempt < retryDelays.length) {
          await sleep(retryDelays[attempt]);
          continue;
        }

        // Rotate to next fallback chat model on 429 / 5xx / timeout / 404 model unavailable
        const canRotate =
          mIdx < candidateModels.length - 1 &&
          (mapped.isRateLimit || mapped.status >= 500 || mapped.status === 404 || mapped.transient);
        if (canRotate) {
          break;
        }

        throw mapped;
      }
    }
  }

  throw (
    lastError ||
    new ZaiServiceError({
      status: 503,
      code: 'ZAI_ALL_MODELS_FAILED',
      messageFa: 'تمامی مدل‌های Z.AI موقتاً در دسترس نبودند.',
      messageEn: 'All Z.AI models failed to respond.',
      transient: true,
    })
  );
}

/**
 * Bounded tool-calling loop over Z.AI `/chat/completions`, strictly capped at `maxIterations` (default 4).
 */
export async function runZaiToolLoop(params: {
  messages: ZaiChatMessage[];
  tools: ZaiToolDefinition[];
  executeTool: (toolName: string, args: Record<string, unknown>) => unknown | Promise<unknown>;
  maxIterations?: number;
  model?: string;
  temperature?: number;
  timeoutMs?: number;
  retryDelaysMs?: readonly number[];
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<{
  answer: string;
  model: string;
  iterations: number;
  toolsUsed: string[];
}> {
  const maxIter = Math.max(1, Math.min(MAX_TOOL_CALL_ITERATIONS, params.maxIterations ?? MAX_TOOL_CALL_ITERATIONS));
  const conversation: ZaiChatMessage[] = [...params.messages];
  const toolsUsed: string[] = [];
  let lastModel = params.model || getZaiConfig(params.env).chatModel;
  let lastContent = '';

  for (let step = 0; step < maxIter; step += 1) {
    const isFinalStep = step === maxIter - 1;
    const result = await callZaiChat({
      messages: conversation,
      model: params.model,
      tools: isFinalStep ? undefined : params.tools,
      toolChoice: isFinalStep ? undefined : 'auto',
      temperature: params.temperature ?? 0.15,
      timeoutMs: params.timeoutMs ?? DEFAULT_ZAI_TIMEOUT_MS,
      allowFallbackModels: true,
      retryDelaysMs: params.retryDelaysMs,
      env: params.env,
      fetchImpl: params.fetchImpl,
    });
    lastModel = result.model;
    lastContent = result.content;

    if (!result.toolCalls.length || isFinalStep) {
      return {
        answer: result.content.trim(),
        model: lastModel,
        iterations: step + 1,
        toolsUsed,
      };
    }

    conversation.push({
      role: 'assistant',
      content: result.content || '',
      tool_calls: result.toolCalls,
    });

    for (const tc of result.toolCalls) {
      const fnName = tc.function?.name || '';
      let parsedArgs: Record<string, unknown> = {};
      if (typeof tc.function?.arguments === 'string') {
        try {
          const obj = JSON.parse(tc.function.arguments);
          if (obj && typeof obj === 'object') parsedArgs = obj as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
      } else if (tc.function?.arguments && typeof tc.function.arguments === 'object') {
        parsedArgs = tc.function.arguments;
      }

      if (fnName) toolsUsed.push(fnName);
      let toolOutput: unknown;
      try {
        toolOutput = await params.executeTool(fnName, parsedArgs);
      } catch (toolErr) {
        toolOutput = {
          error: toolErr instanceof Error ? toolErr.message : 'Tool execution error',
        };
      }

      conversation.push({
        role: 'tool',
        tool_call_id: tc.id || `call_${step}_${toolsUsed.length}`,
        name: fnName,
        content: JSON.stringify(toolOutput),
      });
    }
  }

  return {
    answer: lastContent.trim(),
    model: lastModel,
    iterations: maxIter,
    toolsUsed,
  };
}

/**
 * Vision helper using ZAI_VISION_MODEL (default: glm-4.6v-flash) over `/chat/completions`.
 * Supports single photos and multi-page scanned PDF JPEG batches (max 5 pages) with thinking disabled.
 */
export async function callZaiVision(options: ZaiVisionRequestOptions): Promise<ZaiChatResult> {
  const cfg = requireConfiguredZai(options.env);
  const parts: ZaiContentPart[] = [{ type: 'text', text: options.prompt }];
  for (const img of options.images) {
    const cleanB64 = img.base64Data.replace(/^data:[^;]+;base64,/, '').trim();
    const mime = img.mimeType || 'image/jpeg';
    parts.push({
      type: 'image_url',
      image_url: {
        url: `data:${mime};base64,${cleanB64}`,
      },
    });
  }

  const messages: ZaiChatMessage[] = [];
  if (options.systemInstruction) {
    messages.push({ role: 'system', content: options.systemInstruction });
  }
  messages.push({ role: 'user', content: parts });

  return callZaiChat({
    messages,
    model: options.model || cfg.visionModel,
    responseFormat: options.responseFormat,
    temperature: options.temperature ?? 0.1,
    maxTokens: options.maxTokens,
    timeoutMs: options.timeoutMs ?? DEFAULT_ZAI_TIMEOUT_MS,
    // Do NOT rotate vision calls to text-only fallback models
    allowFallbackModels: false,
    retryDelaysMs: options.retryDelaysMs,
    env: options.env,
    fetchImpl: options.fetchImpl,
  });
}

/**
 * Real lightweight Z.AI connectivity test for Superuser diagnostics panel.
 * Sends an actual POST /chat/completions probe (`max_tokens: 15`, `thinking: { type: "disabled" }`)
 * to verify API key validity, model availability, IPv4 networking, and real inference latency.
 */
export async function testZaiConnection(options?: {
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<ZaiConnectionTestResult> {
  const cfg = getZaiConfig(options?.env);
  const statusBase = getZaiPublicStatus(options?.env);

  if (cfg.baseUrlInvalid) {
    return {
      ok: false,
      ...statusBase,
      latencyMs: 0,
      code: 'ZAI_INVALID_BASE_URL',
      messageFa: 'نشانی ZAI_BASE_URL نامعتبر است. نشانی باید با http:// یا https:// آغاز شود.',
      messageEn: 'Invalid ZAI_BASE_URL. URL must begin with http:// or https://.',
    };
  }

  if (!cfg.configured) {
    return {
      ok: false,
      ...statusBase,
      latencyMs: 0,
      code: 'ZAI_NOT_CONFIGURED',
      messageFa:
        'کلید ZAI_API_KEY در فایل محیطی سرور تنظیم نشده است. سامانه اکنون با موتور محلی (Local Fallback) کار می‌کند.',
      messageEn:
        'ZAI_API_KEY is not configured in server environment. SAMAAN is currently running in Local Fallback mode.',
    };
  }

  const timeoutMs = options?.timeoutMs ?? 15000;
  const fetchImpl = options?.fetchImpl || fetch;
  const startedAt = Date.now();
  const trimmedKey = cfg.apiKey.trim();
  const headers = {
    Authorization: `Bearer ${trimmedKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  try {
    let res = await fetchWithTimeout(
      `${cfg.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cfg.chatModel,
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          max_tokens: 15,
          temperature: 0,
          thinking: { type: 'disabled' },
        }),
      },
      timeoutMs,
      fetchImpl,
    );
    let rawText = await res.text();

    // If the model rejects `thinking: { type: "disabled" }` with HTTP 400,
    // retry once without `thinking` and with a higher `max_tokens`.
    if (res.status === 400) {
      res = await fetchWithTimeout(
        `${cfg.baseUrl}/chat/completions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: cfg.chatModel,
            messages: [{ role: 'user', content: 'Reply with OK.' }],
            max_tokens: 256,
            temperature: 0,
          }),
        },
        timeoutMs,
        fetchImpl,
      );
      rawText = await res.text();
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!res.ok) {
      const mapped = sanitizeZaiError(res.status, rawText);
      return {
        ok: false,
        ...statusBase,
        latencyMs,
        testedModel: cfg.chatModel,
        code: mapped.code,
        messageFa: mapped.messageFa,
        messageEn: mapped.messageEn,
      };
    }

    if (isLikelyHtml(rawText)) {
      const mapped = sanitizeZaiError(502, rawText);
      return {
        ok: false,
        ...statusBase,
        latencyMs,
        testedModel: cfg.chatModel,
        code: mapped.code,
        messageFa: mapped.messageFa,
        messageEn: mapped.messageEn,
      };
    }

    let parsed: {
      model?: string;
      error?: { code?: string | number; message?: string };
      choices?: Array<{ message?: { content?: unknown } }>;
    } = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const mapped = sanitizeZaiError(502, rawText);
      return {
        ok: false,
        ...statusBase,
        latencyMs,
        testedModel: cfg.chatModel,
        code: mapped.code,
        messageFa: mapped.messageFa,
        messageEn: mapped.messageEn,
      };
    }

    if (parsed.error && (!parsed.choices || parsed.choices.length === 0)) {
      const mapped = sanitizeZaiError(isZaiOverloadBody(rawText) ? 429 : 502, rawText);
      return {
        ok: false,
        ...statusBase,
        latencyMs,
        testedModel: cfg.chatModel,
        code: mapped.code,
        messageFa: mapped.messageFa,
        messageEn: mapped.messageEn,
      };
    }

    const replySnippet = normalizeMessageContent(parsed.choices?.[0]?.message?.content).trim().slice(0, 60);
    const testedModel = parsed.model || cfg.chatModel;

    return {
      ok: true,
      ...statusBase,
      latencyMs,
      testedModel,
      replySnippet,
      messageFa: `اتصال واقعی به Z.AI با موفقیت برقرار شد (${latencyMs.toLocaleString('fa-IR')} میلی‌ثانیه · مدل ${testedModel}).`,
      messageEn: `Live Z.AI /chat/completions probe succeeded (${latencyMs} ms · model ${testedModel}).`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const mapped = normalizeThrownZaiError(err, timeoutMs);
    return {
      ok: false,
      ...statusBase,
      latencyMs,
      testedModel: cfg.chatModel,
      code: mapped.code,
      messageFa: mapped.messageFa,
      messageEn: mapped.messageEn,
    };
  }
}
