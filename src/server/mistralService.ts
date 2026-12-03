/**
 * Unified Server-Side Mistral AI REST Service (zero external SDK lock-in).
 * Reads MISTRAL_* configuration strictly from server environment variables,
 * enforces AbortController timeouts, validates MISTRAL_BASE_URL (http/https),
 * and sanitizes all upstream HTML/HTTP errors into clean Persian & English messages.
 */

export const DEFAULT_MISTRAL_BASE_URL = 'https://api.mistral.ai';
export const DEFAULT_MISTRAL_CHAT_MODEL = 'mistral-large-latest';
export const DEFAULT_MISTRAL_VISION_MODEL = 'pixtral-large-latest';
export const DEFAULT_MISTRAL_AUDIO_MODEL = 'voxtral-mini-latest';
export const DEFAULT_MISTRAL_OCR_MODEL = 'mistral-ocr-latest';
export const MAX_TOOL_CALL_ITERATIONS = 4;

export interface MistralConfig {
  apiKey: string;
  configured: boolean;
  baseUrl: string;
  baseUrlInvalid: boolean;
  chatModel: string;
  visionModel: string;
  audioModel: string;
  ocrModel: string;
}

export interface MistralPublicStatus {
  configured: boolean;
  mode: 'mistral' | 'local_fallback';
  baseUrl: string;
  baseUrlInvalid: boolean;
  chatModel: string;
  visionModel: string;
  audioModel: string;
  ocrModel: string;
}

export interface MistralToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface MistralToolCall {
  id: string;
  type?: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type MistralContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: string | { url: string } };

export interface MistralChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | MistralContentPart[] | null;
  tool_calls?: MistralToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface MistralChatRequestOptions {
  messages: MistralChatMessage[];
  model?: string;
  tools?: MistralToolDefinition[];
  toolChoice?: 'auto' | 'none' | 'any';
  responseFormat?: 'json_object' | 'text';
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export interface MistralChatResult {
  content: string;
  toolCalls: MistralToolCall[];
  finishReason: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface MistralVisionRequestOptions {
  prompt: string;
  systemInstruction?: string;
  images: Array<{ mimeType: string; base64Data: string }>;
  model?: string;
  responseFormat?: 'json_object' | 'text';
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export interface MistralAudioTranscriptionOptions {
  audioBuffer: Buffer;
  mimeType?: string;
  filename?: string;
  language?: string;
  model?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export interface MistralAudioTranscriptionResult {
  text: string;
  model: string;
  mimeType: string;
  filename: string;
}

export interface MistralOcrRequestOptions {
  mimeType: string;
  base64Data: string;
  includeImageBase64?: boolean;
  model?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

export interface MistralOcrResult {
  pages: Array<{ index: number; markdown: string }>;
  fullMarkdown: string;
  model: string;
}

export interface MistralConnectionTestResult {
  ok: boolean;
  configured: boolean;
  mode: 'mistral' | 'local_fallback';
  latencyMs: number;
  baseUrl: string;
  chatModel: string;
  visionModel: string;
  audioModel: string;
  availableModelsCount?: number;
  code?: string;
  messageFa: string;
  messageEn: string;
}

export class MistralServiceError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly messageFa: string;
  public readonly messageEn: string;
  public readonly transient: boolean;

  constructor(opts: {
    status: number;
    code: string;
    messageFa: string;
    messageEn: string;
    transient?: boolean;
  }) {
    super(opts.messageEn);
    this.name = 'MistralServiceError';
    this.status = opts.status;
    this.code = opts.code;
    this.messageFa = opts.messageFa;
    this.messageEn = opts.messageEn;
    this.transient = Boolean(opts.transient);
  }
}

export function validateMistralBaseUrl(raw?: string | null): {
  url: string;
  invalid: boolean;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { url: DEFAULT_MISTRAL_BASE_URL, invalid: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { url: DEFAULT_MISTRAL_BASE_URL, invalid: true };
    }
    if (!parsed.hostname) {
      return { url: DEFAULT_MISTRAL_BASE_URL, invalid: true };
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return {
      url: `${parsed.origin}${cleanPath}`,
      invalid: false,
    };
  } catch {
    return { url: DEFAULT_MISTRAL_BASE_URL, invalid: true };
  }
}

export function getMistralConfig(env: NodeJS.ProcessEnv = process.env): MistralConfig {
  const apiKey = String(env.MISTRAL_API_KEY || '').trim();
  const baseCheck = validateMistralBaseUrl(env.MISTRAL_BASE_URL);
  return {
    apiKey,
    configured: apiKey.length > 0,
    baseUrl: baseCheck.url,
    baseUrlInvalid: baseCheck.invalid,
    chatModel: String(env.MISTRAL_CHAT_MODEL || '').trim() || DEFAULT_MISTRAL_CHAT_MODEL,
    visionModel: String(env.MISTRAL_VISION_MODEL || '').trim() || DEFAULT_MISTRAL_VISION_MODEL,
    audioModel: String(env.MISTRAL_AUDIO_MODEL || '').trim() || DEFAULT_MISTRAL_AUDIO_MODEL,
    ocrModel: String(env.MISTRAL_OCR_MODEL || '').trim() || DEFAULT_MISTRAL_OCR_MODEL,
  };
}

export function getMistralPublicStatus(env: NodeJS.ProcessEnv = process.env): MistralPublicStatus {
  const cfg = getMistralConfig(env);
  return {
    configured: cfg.configured,
    mode: cfg.configured ? 'mistral' : 'local_fallback',
    baseUrl: cfg.baseUrl,
    baseUrlInvalid: cfg.baseUrlInvalid,
    chatModel: cfg.chatModel,
    visionModel: cfg.visionModel,
    audioModel: cfg.audioModel,
    ocrModel: cfg.ocrModel,
  };
}

function stripHtmlAndSecrets(raw: string): string {
  const text = String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, 220);
}

export function isLikelyHtmlPayload(raw: string): boolean {
  return /<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<title[\s>]/i.test(raw);
}

export function sanitizeMistralError(status: number, rawBody: string): MistralServiceError {
  const body = String(rawBody || '');
  let providerMsg = '';

  if (body && !isLikelyHtmlPayload(body)) {
    try {
      const parsed = JSON.parse(body) as {
        message?: string;
        detail?: string | Array<{ msg?: string }>;
        error?: { message?: string } | string;
      };
      if (typeof parsed.message === 'string') {
        providerMsg = parsed.message;
      } else if (typeof parsed.error === 'string') {
        providerMsg = parsed.error;
      } else if (parsed.error && typeof parsed.error.message === 'string') {
        providerMsg = parsed.error.message;
      } else if (typeof parsed.detail === 'string') {
        providerMsg = parsed.detail;
      } else if (Array.isArray(parsed.detail) && parsed.detail[0]?.msg) {
        providerMsg = parsed.detail[0].msg;
      }
    } catch {
      providerMsg = '';
    }
  }

  const safeDetail = providerMsg ? stripHtmlAndSecrets(providerMsg) : '';

  if (status === 401) {
    return new MistralServiceError({
      status: 401,
      code: 'MISTRAL_UNAUTHORIZED',
      messageFa: 'کلید MISTRAL_API_KEY نامعتبر یا منقضی شده است. لطفاً مقدار کلید را در تنظیمات سرور بررسی کنید.',
      messageEn: 'Invalid or expired MISTRAL_API_KEY. Please verify the API key in server environment settings.',
      transient: false,
    });
  }

  if (status === 403) {
    return new MistralServiceError({
      status: 403,
      code: 'MISTRAL_FORBIDDEN',
      messageFa:
        'دسترسی به سرویس Mistral AI مسدود شد (کد ۴۰۳). در صورت محدودیت منطقه‌ای یا فایروال، نشانی MISTRAL_BASE_URL یا دسترسی کلید را بررسی کنید.',
      messageEn:
        'Access to Mistral AI was denied (HTTP 403). Verify API key permissions or MISTRAL_BASE_URL proxy settings.',
      transient: false,
    });
  }

  if (status === 404) {
    return new MistralServiceError({
      status: 404,
      code: 'MISTRAL_NOT_FOUND',
      messageFa:
        'مدل یا مسیر درخواستی در سرویس Mistral AI یافت نشد (کد ۴۰۴). نام مدل‌ها و MISTRAL_BASE_URL را بررسی کنید.',
      messageEn:
        'Requested Mistral AI model or endpoint was not found (HTTP 404). Verify model names and MISTRAL_BASE_URL.',
      transient: false,
    });
  }

  if (status === 413) {
    return new MistralServiceError({
      status: 413,
      code: 'MISTRAL_PAYLOAD_TOO_LARGE',
      messageFa: 'حجم فایل یا داده ارسالی به سرویس هوش مصنوعی بیش از سقف مجاز است (کد ۴۱۳).',
      messageEn: 'The uploaded payload exceeds the Mistral AI size limit (HTTP 413).',
      transient: false,
    });
  }

  if (status === 429) {
    return new MistralServiceError({
      status: 429,
      code: 'MISTRAL_RATE_LIMITED',
      messageFa:
        'سهمیه یا سقف نرخ درخواست‌های Mistral AI موقتاً تکمیل شده است (کد ۴۲۹). لطفاً چند لحظه دیگر دوباره تلاش کنید.',
      messageEn: 'Mistral AI rate limit or quota reached (HTTP 429). Please retry shortly.',
      transient: true,
    });
  }

  if (status >= 500) {
    return new MistralServiceError({
      status: 502,
      code: 'MISTRAL_UPSTREAM_ERROR',
      messageFa: `سرویس Mistral AI موقتاً در دسترس نیست (کد ${status}). لطفاً چند لحظه دیگر دوباره تلاش کنید.`,
      messageEn: `Mistral AI service is temporarily unavailable (HTTP ${status}). Please try again shortly.`,
      transient: true,
    });
  }

  return new MistralServiceError({
    status: status || 502,
    code: 'MISTRAL_REQUEST_FAILED',
    messageFa: safeDetail
      ? `درخواست به سرویس Mistral AI با خطا مواجه شد (کد ${status}): ${safeDetail}`
      : `درخواست به سرویس Mistral AI با خطا مواجه شد (کد ${status}). لطفاً دوباره تلاش کنید.`,
    messageEn: safeDetail
      ? `Mistral AI request failed (HTTP ${status}): ${safeDetail}`
      : `Mistral AI request failed (HTTP ${status}). Please try again.`,
    transient: status === 408 || status >= 500,
  });
}

export function normalizeThrownMistralError(err: unknown): MistralServiceError {
  if (err instanceof MistralServiceError) {
    return err;
  }
  const isAbort = Boolean(
    err &&
      typeof err === 'object' &&
      'name' in err &&
      String((err as { name?: string }).name) === 'AbortError',
  );
  if (isAbort) {
    return new MistralServiceError({
      status: 504,
      code: 'MISTRAL_TIMEOUT',
      messageFa: 'زمان پاسخ‌گویی سرویس Mistral AI به پایان رسید. لطفاً مجدداً تلاش کنید.',
      messageEn: 'Mistral AI request timed out. Please try again.',
      transient: true,
    });
  }
  return new MistralServiceError({
    status: 502,
    code: 'MISTRAL_NETWORK_ERROR',
    messageFa:
      'ارتباط با سرور Mistral AI برقرار نشد. وضعیت اتصال اینترنت سرور یا نشانی MISTRAL_BASE_URL را بررسی کنید.',
    messageEn:
      'Could not connect to the Mistral AI endpoint. Verify server network connectivity and MISTRAL_BASE_URL.',
    transient: true,
  });
}

export function resolveAudioUploadMeta(
  mimeType?: string,
  filename?: string,
): { mimeType: string; filename: string; ext: string } {
  const cleanMime = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  const mimeToExt: Record<string, { ext: string; normalizedMime: string }> = {
    'audio/webm': { ext: 'webm', normalizedMime: 'audio/webm' },
    'video/webm': { ext: 'webm', normalizedMime: 'audio/webm' },
    'audio/mp4': { ext: 'm4a', normalizedMime: 'audio/mp4' },
    'video/mp4': { ext: 'mp4', normalizedMime: 'audio/mp4' },
    'audio/x-m4a': { ext: 'm4a', normalizedMime: 'audio/mp4' },
    'audio/m4a': { ext: 'm4a', normalizedMime: 'audio/mp4' },
    'audio/aac': { ext: 'aac', normalizedMime: 'audio/aac' },
    'audio/mpeg': { ext: 'mp3', normalizedMime: 'audio/mpeg' },
    'audio/mp3': { ext: 'mp3', normalizedMime: 'audio/mpeg' },
    'audio/wav': { ext: 'wav', normalizedMime: 'audio/wav' },
    'audio/x-wav': { ext: 'wav', normalizedMime: 'audio/wav' },
    'audio/wave': { ext: 'wav', normalizedMime: 'audio/wav' },
    'audio/ogg': { ext: 'ogg', normalizedMime: 'audio/ogg' },
    'audio/opus': { ext: 'ogg', normalizedMime: 'audio/ogg' },
    'audio/flac': { ext: 'flac', normalizedMime: 'audio/flac' },
  };

  const mapped = mimeToExt[cleanMime];
  if (mapped) {
    const cleanName = String(filename || '').trim().replace(/[^A-Za-z0-9._-]/g, '');
    const finalName =
      cleanName && cleanName.includes('.') ? cleanName : `recording.${mapped.ext}`;
    return {
      mimeType: mapped.normalizedMime,
      filename: finalName,
      ext: mapped.ext,
    };
  }

  const extMatch = String(filename || '')
    .trim()
    .toLowerCase()
    .match(/\.([a-z0-9]{2,5})$/);
  const extFromName = extMatch?.[1];
  if (extFromName === 'mp4' || extFromName === 'm4a') {
    return { mimeType: 'audio/mp4', filename: `recording.${extFromName}`, ext: extFromName };
  }
  if (extFromName === 'mp3') {
    return { mimeType: 'audio/mpeg', filename: 'recording.mp3', ext: 'mp3' };
  }
  if (extFromName === 'wav') {
    return { mimeType: 'audio/wav', filename: 'recording.wav', ext: 'wav' };
  }
  if (extFromName === 'ogg') {
    return { mimeType: 'audio/ogg', filename: 'recording.ogg', ext: 'ogg' };
  }
  return { mimeType: 'audio/webm', filename: 'recording.webm', ext: 'webm' };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function extractMistralMessageText(content: unknown): string {
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string') {
        parts.push((part as { text: string }).text);
      }
    }
    return parts.join('\n').trim();
  }
  return '';
}

export function extractJsonFromMistralText<T = Record<string, unknown>>(rawText: string): T {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return {} as T;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Strip optional ```json ... ``` markdown fences
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim()) as T;
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Malformed JSON output from Mistral AI');
  }
}

export async function callMistralChat(options: MistralChatRequestOptions): Promise<MistralChatResult> {
  const cfg = getMistralConfig(options.env);
  if (!cfg.configured) {
    throw new MistralServiceError({
      status: 503,
      code: 'AI_KEY_REQUIRED',
      messageFa: 'کلید MISTRAL_API_KEY در تنظیمات محیطی سرور تنظیم نشده است.',
      messageEn: 'MISTRAL_API_KEY is not configured in the server environment.',
      transient: false,
    });
  }

  const fetchImpl = options.fetchImpl || fetch;
  const model = options.model || cfg.chatModel;
  const timeoutMs = options.timeoutMs ?? 45000;
  const maxRetries = Math.max(1, Math.min(3, options.maxRetries ?? 2));

  const payload: Record<string, unknown> = {
    model,
    messages: options.messages,
  };
  if (typeof options.temperature === 'number') {
    payload.temperature = options.temperature;
  }
  if (typeof options.maxTokens === 'number') {
    payload.max_tokens = options.maxTokens;
  }
  if (options.responseFormat === 'json_object') {
    payload.response_format = { type: 'json_object' };
  }
  if (options.tools && options.tools.length > 0) {
    payload.tools = options.tools;
    payload.tool_choice = options.toolChoice || 'auto';
  }

  let lastErr: MistralServiceError | null = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchWithTimeout(
        `${cfg.baseUrl}/v1/chat/completions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify(payload),
        },
        timeoutMs,
        fetchImpl,
      );

      const rawText = await res.text();
      if (!res.ok) {
        const mappedErr = sanitizeMistralError(res.status, rawText);
        if (mappedErr.transient && attempt < maxRetries) {
          lastErr = mappedErr;
          await new Promise((resolve) => setTimeout(resolve, attempt * 650));
          continue;
        }
        throw mappedErr;
      }

      if (isLikelyHtmlPayload(rawText)) {
        throw sanitizeMistralError(502, rawText);
      }

      let parsed: {
        model?: string;
        choices?: Array<{
          finish_reason?: string;
          message?: {
            content?: unknown;
            tool_calls?: MistralToolCall[];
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
        throw new MistralServiceError({
          status: 502,
          code: 'MISTRAL_INVALID_JSON',
          messageFa: 'پاسخ نامعتبر از سرویس Mistral AI دریافت شد. لطفاً مجدداً تلاش کنید.',
          messageEn: 'Received malformed JSON response from Mistral AI. Please retry.',
          transient: true,
        });
      }

      const choice = parsed.choices?.[0];
      const msg = choice?.message;
      const toolCalls: MistralToolCall[] = Array.isArray(msg?.tool_calls)
        ? msg!.tool_calls.filter((tc) => Boolean(tc?.function?.name))
        : [];

      return {
        content: extractMistralMessageText(msg?.content),
        toolCalls,
        finishReason: String(choice?.finish_reason || ''),
        model: String(parsed.model || model),
        usage: parsed.usage
          ? {
              promptTokens: parsed.usage.prompt_tokens,
              completionTokens: parsed.usage.completion_tokens,
              totalTokens: parsed.usage.total_tokens,
            }
          : undefined,
      };
    } catch (err) {
      const normalized = normalizeThrownMistralError(err);
      if (normalized.transient && attempt < maxRetries) {
        lastErr = normalized;
        await new Promise((resolve) => setTimeout(resolve, attempt * 650));
        continue;
      }
      throw normalized;
    }
  }

  throw (
    lastErr ||
    new MistralServiceError({
      status: 502,
      code: 'MISTRAL_UNKNOWN_ERROR',
      messageFa: 'خطای نامشخص در ارتباط با سرویس Mistral AI.',
      messageEn: 'Unknown Mistral AI error.',
      transient: true,
    })
  );
}

export async function runMistralToolLoop(options: {
  messages: MistralChatMessage[];
  tools: MistralToolDefinition[];
  executeTool: (
    toolName: string,
    args: Record<string, unknown>,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  maxIterations?: number;
  model?: string;
  temperature?: number;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<{
  answer: string;
  toolsUsed: string[];
  iterations: number;
  model: string;
}> {
  const maxIter = Math.max(1, Math.min(MAX_TOOL_CALL_ITERATIONS, options.maxIterations ?? MAX_TOOL_CALL_ITERATIONS));
  const workingMessages: MistralChatMessage[] = [...options.messages];
  const toolsUsed: string[] = [];
  let iterations = 0;
  let finalAnswer = '';
  let lastModel = options.model || getMistralConfig(options.env).chatModel;

  for (let round = 0; round < maxIter; round++) {
    iterations += 1;
    const result = await callMistralChat({
      messages: workingMessages,
      tools: options.tools,
      toolChoice: 'auto',
      model: options.model,
      temperature: options.temperature ?? 0.2,
      timeoutMs: options.timeoutMs ?? 45000,
      env: options.env,
      fetchImpl: options.fetchImpl,
    });
    lastModel = result.model;

    if (result.toolCalls.length > 0) {
      workingMessages.push({
        role: 'assistant',
        content: result.content || '',
        tool_calls: result.toolCalls,
      });

      for (const call of result.toolCalls) {
        const toolName = call.function?.name || '';
        toolsUsed.push(toolName);
        let parsedArgs: Record<string, unknown> = {};
        if (call.function?.arguments) {
          try {
            const candidate = JSON.parse(call.function.arguments);
            if (candidate && typeof candidate === 'object') {
              parsedArgs = candidate as Record<string, unknown>;
            }
          } catch {
            parsedArgs = {};
          }
        }
        const toolOutput = await options.executeTool(toolName, parsedArgs);
        workingMessages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: toolName,
          content: JSON.stringify(toolOutput),
        });
      }
      continue;
    }

    finalAnswer = result.content;
    break;
  }

  // If the model kept requesting tools up to the 4-iteration cap, execute one final tool-free synthesis turn
  if (!finalAnswer) {
    const synthesis = await callMistralChat({
      messages: workingMessages,
      model: options.model,
      temperature: options.temperature ?? 0.2,
      timeoutMs: options.timeoutMs ?? 45000,
      env: options.env,
      fetchImpl: options.fetchImpl,
    });
    lastModel = synthesis.model;
    finalAnswer = synthesis.content;
  }

  return {
    answer: finalAnswer,
    toolsUsed: Array.from(new Set(toolsUsed)),
    iterations,
    model: lastModel,
  };
}

export async function callMistralVision(options: MistralVisionRequestOptions): Promise<MistralChatResult> {
  const cfg = getMistralConfig(options.env);
  const parts: MistralContentPart[] = [];
  for (const img of options.images) {
    const cleanMime = String(img.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const raw = String(img.base64Data || '').trim();
    if (!raw) continue;
    const dataUrl = raw.startsWith('data:') ? raw : `data:${cleanMime};base64,${raw}`;
    parts.push({
      type: 'image_url',
      image_url: dataUrl,
    });
  }
  parts.push({
    type: 'text',
    text: options.prompt,
  });

  const messages: MistralChatMessage[] = [];
  if (options.systemInstruction) {
    messages.push({ role: 'system', content: options.systemInstruction });
  }
  messages.push({ role: 'user', content: parts });

  return callMistralChat({
    messages,
    model: options.model || cfg.visionModel,
    responseFormat: options.responseFormat,
    temperature: options.temperature ?? 0.1,
    maxTokens: options.maxTokens,
    timeoutMs: options.timeoutMs ?? 55000,
    env: options.env,
    fetchImpl: options.fetchImpl,
  });
}

export async function transcribeAudioWithMistral(
  options: MistralAudioTranscriptionOptions,
): Promise<MistralAudioTranscriptionResult> {
  const cfg = getMistralConfig(options.env);
  if (!cfg.configured) {
    throw new MistralServiceError({
      status: 503,
      code: 'AI_KEY_REQUIRED',
      messageFa: 'کلید MISTRAL_API_KEY در تنظیمات محیطی سرور تنظیم نشده است.',
      messageEn: 'MISTRAL_API_KEY is not configured in the server environment.',
      transient: false,
    });
  }

  const fetchImpl = options.fetchImpl || fetch;
  const model = options.model || cfg.audioModel;
  const timeoutMs = options.timeoutMs ?? 45000;
  const meta = resolveAudioUploadMeta(options.mimeType, options.filename);

  const form = new FormData();
  form.append('model', model);
  if (options.language) {
    form.append('language', options.language);
  }
  const audioBytes = new Uint8Array(options.audioBuffer);
  const blob = new Blob([audioBytes], { type: meta.mimeType });
  form.append('file', blob, meta.filename);

  try {
    const res = await fetchWithTimeout(
      `${cfg.baseUrl}/v1/audio/transcriptions`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: form,
      },
      timeoutMs,
      fetchImpl,
    );

    const rawText = await res.text();
    if (!res.ok) {
      throw sanitizeMistralError(res.status, rawText);
    }
    if (isLikelyHtmlPayload(rawText)) {
      throw sanitizeMistralError(502, rawText);
    }

    const parsed = JSON.parse(rawText) as { text?: string; model?: string };
    return {
      text: String(parsed.text || '').trim(),
      model: String(parsed.model || model),
      mimeType: meta.mimeType,
      filename: meta.filename,
    };
  } catch (err) {
    throw normalizeThrownMistralError(err);
  }
}

export async function callMistralOcr(options: MistralOcrRequestOptions): Promise<MistralOcrResult> {
  const cfg = getMistralConfig(options.env);
  if (!cfg.configured) {
    throw new MistralServiceError({
      status: 503,
      code: 'AI_KEY_REQUIRED',
      messageFa: 'کلید MISTRAL_API_KEY در تنظیمات محیطی سرور تنظیم نشده است.',
      messageEn: 'MISTRAL_API_KEY is not configured in the server environment.',
      transient: false,
    });
  }

  const fetchImpl = options.fetchImpl || fetch;
  const model = options.model || cfg.ocrModel;
  const timeoutMs = options.timeoutMs ?? 55000;
  const cleanMime = String(options.mimeType || 'application/pdf').split(';')[0].trim().toLowerCase();
  const raw = String(options.base64Data || '').trim();
  const dataUrl = raw.startsWith('data:') ? raw : `data:${cleanMime};base64,${raw}`;
  const isPdf = cleanMime === 'application/pdf';

  const document = isPdf
    ? { type: 'document_url', document_url: dataUrl }
    : { type: 'image_url', image_url: dataUrl };

  try {
    const res = await fetchWithTimeout(
      `${cfg.baseUrl}/v1/ocr`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model,
          document,
          include_image_base64: Boolean(options.includeImageBase64),
        }),
      },
      timeoutMs,
      fetchImpl,
    );

    const rawText = await res.text();
    if (!res.ok) {
      throw sanitizeMistralError(res.status, rawText);
    }
    if (isLikelyHtmlPayload(rawText)) {
      throw sanitizeMistralError(502, rawText);
    }

    const parsed = JSON.parse(rawText) as {
      model?: string;
      pages?: Array<{ index?: number; markdown?: string }>;
    };
    const pages = Array.isArray(parsed.pages)
      ? parsed.pages.map((p, idx) => ({
          index: typeof p.index === 'number' ? p.index : idx,
          markdown: String(p.markdown || '').trim(),
        }))
      : [];

    return {
      pages,
      fullMarkdown: pages.map((p) => p.markdown).filter(Boolean).join('\n\n'),
      model: String(parsed.model || model),
    };
  } catch (err) {
    throw normalizeThrownMistralError(err);
  }
}

export async function testMistralConnection(options?: {
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<MistralConnectionTestResult> {
  const cfg = getMistralConfig(options?.env);
  if (!cfg.configured) {
    return {
      ok: false,
      configured: false,
      mode: 'local_fallback',
      latencyMs: 0,
      baseUrl: cfg.baseUrl,
      chatModel: cfg.chatModel,
      visionModel: cfg.visionModel,
      audioModel: cfg.audioModel,
      code: 'AI_KEY_REQUIRED',
      messageFa:
        'کلید MISTRAL_API_KEY در فایل محیطی سرور (.env) تنظیم نشده است. سامانه اکنون روی موتور محلی کار می‌کند.',
      messageEn:
        'MISTRAL_API_KEY is not configured in server environment (.env). System is currently running in local deterministic fallback mode.',
    };
  }

  const fetchImpl = options?.fetchImpl || fetch;
  const timeoutMs = options?.timeoutMs ?? 12000;
  const startedAt = Date.now();

  try {
    const res = await fetchWithTimeout(
      `${cfg.baseUrl}/v1/models`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
      },
      timeoutMs,
      fetchImpl,
    );
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const rawText = await res.text();

    if (!res.ok) {
      const mapped = sanitizeMistralError(res.status, rawText);
      return {
        ok: false,
        configured: true,
        mode: 'mistral',
        latencyMs,
        baseUrl: cfg.baseUrl,
        chatModel: cfg.chatModel,
        visionModel: cfg.visionModel,
        audioModel: cfg.audioModel,
        code: mapped.code,
        messageFa: mapped.messageFa,
        messageEn: mapped.messageEn,
      };
    }

    if (isLikelyHtmlPayload(rawText)) {
      const mapped = sanitizeMistralError(502, rawText);
      return {
        ok: false,
        configured: true,
        mode: 'mistral',
        latencyMs,
        baseUrl: cfg.baseUrl,
        chatModel: cfg.chatModel,
        visionModel: cfg.visionModel,
        audioModel: cfg.audioModel,
        code: mapped.code,
        messageFa: mapped.messageFa,
        messageEn: mapped.messageEn,
      };
    }

    let availableModelsCount: number | undefined;
    try {
      const parsed = JSON.parse(rawText) as { data?: unknown[] };
      if (Array.isArray(parsed.data)) {
        availableModelsCount = parsed.data.length;
      }
    } catch {
      availableModelsCount = undefined;
    }

    return {
      ok: true,
      configured: true,
      mode: 'mistral',
      latencyMs,
      baseUrl: cfg.baseUrl,
      chatModel: cfg.chatModel,
      visionModel: cfg.visionModel,
      audioModel: cfg.audioModel,
      availableModelsCount,
      messageFa:
        availableModelsCount !== undefined
          ? `اتصال زنده به Mistral AI با موفقیت برقرار شد (${latencyMs} میلی‌ثانیه · ${availableModelsCount} مدل در دسترس).`
          : `اتصال زنده به Mistral AI با موفقیت برقرار شد (${latencyMs} میلی‌ثانیه).`,
      messageEn:
        availableModelsCount !== undefined
          ? `Connected to Mistral AI successfully (${latencyMs} ms · ${availableModelsCount} models available).`
          : `Connected to Mistral AI successfully (${latencyMs} ms).`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const normalized = normalizeThrownMistralError(err);
    return {
      ok: false,
      configured: true,
      mode: 'mistral',
      latencyMs,
      baseUrl: cfg.baseUrl,
      chatModel: cfg.chatModel,
      visionModel: cfg.visionModel,
      audioModel: cfg.audioModel,
      code: normalized.code,
      messageFa: normalized.messageFa,
      messageEn: normalized.messageEn,
    };
  }
}
