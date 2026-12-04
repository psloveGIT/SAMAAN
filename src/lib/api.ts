import { handleStaticApiRequest, StaticEngineError } from './browserEngine.ts';
import {
  deriveNetworkModeState,
  networkModeStatesEqual,
  runConnectivityProbe,
  type NetworkModeState,
} from '../shared/networkStatus.ts';
import { recordDiagnosticEvent } from './diagnostics.ts';
import {
  markProjectModifiedNow,
  requestPersistentStorage,
} from './multiStorageManager.ts';

export type { NetworkModeState };

export class ApiError extends Error {
  public status: number;
  public code?: string;
  public payload?: unknown;

  constructor(message: string, status: number, code?: string, payload?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

const LEGACY_MANUAL_OFFLINE_KEY = 'samaan_manual_offline_v1';

// Clear any legacy manual offline flag so connectivity is strictly automatic
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(LEGACY_MANUAL_OFFLINE_KEY);
  }
} catch {
  // Ignore storage errors
}

function isBrowserOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

let apiReachable = isBrowserOnline();
let hostReachable = isBrowserOnline();
let probeInFlight: Promise<boolean> | null = null;
let probeSeq = 0;
let lastEmittedState: NetworkModeState = deriveNetworkModeState({
  browserOnline: isBrowserOnline(),
  apiReachable,
  hostReachable,
});
const networkListeners = new Set<(state: NetworkModeState) => void>();

export function getNetworkModeState(): NetworkModeState {
  return deriveNetworkModeState({
    browserOnline: isBrowserOnline(),
    apiReachable,
    hostReachable,
  });
}

function emitNetworkModeStateIfChanged(): void {
  const prevServerReachable = lastEmittedState.serverReachable;
  const next = getNetworkModeState();
  if (networkModeStatesEqual(lastEmittedState, next)) {
    return;
  }
  lastEmittedState = next;
  for (const listener of networkListeners) {
    try {
      listener(next);
    } catch {
      // Ignore listener errors
    }
  }
  // When transitioning from offline -> online (server reachable again), notify listeners so
  // OfflineIndicator can run mandatory Pre-Sync Backup & ask the user before syncing queued edits.
  if (!prevServerReachable && next.serverReachable && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('samaan:server-reconnected', {
        detail: { projectId: getActiveProjectId(), reconnectedAt: new Date().toISOString() },
      }),
    );
  }
}

function setConnectivity(nextApiReachable: boolean, nextHostReachable: boolean): void {
  apiReachable = nextApiReachable;
  hostReachable = nextHostReachable;
  emitNetworkModeStateIfChanged();
}

export function subscribeNetworkMode(listener: (state: NetworkModeState) => void): () => void {
  networkListeners.add(listener);
  return () => {
    networkListeners.delete(listener);
  };
}

export function isStaticFallbackMode(): boolean {
  return getNetworkModeState().staticFallback;
}

/**
 * Automatically probes server/host reachability (/api/health with ./app-version.json fallback)
 * and updates online/offline state. Strictly automatic — never manually toggled.
 */
export async function probeServerConnection(force = false): Promise<boolean> {
  if (!isBrowserOnline()) {
    probeSeq += 1;
    setConnectivity(false, false);
    return false;
  }
  if (probeInFlight && !force) {
    return probeInFlight;
  }

  const seq = ++probeSeq;
  const run = (async () => {
    try {
      const result = await runConnectivityProbe({
        browserOnline: isBrowserOnline(),
      });
      // Ignore stale probe results superseded by a newer online/offline event
      if (seq !== probeSeq) {
        return !getNetworkModeState().isOffline;
      }
      setConnectivity(result.apiReachable, result.hostReachable);
      return result.apiReachable || result.hostReachable;
    } finally {
      if (seq === probeSeq) {
        probeInFlight = null;
      }
    }
  })();

  probeInFlight = run;
  return run;
}

if (typeof window !== 'undefined') {
  // Request persistent storage at app startup so browsers protect local warehouse data
  void requestPersistentStorage();

  window.addEventListener('online', () => {
    probeSeq += 1;
    // Reflect browser reconnect immediately, then confirm live host/API reachability
    setConnectivity(apiReachable, true);
    void probeServerConnection(true);
  });
  window.addEventListener('offline', () => {
    probeSeq += 1;
    setConnectivity(false, false);
  });
  window.addEventListener('focus', () => {
    void probeServerConnection(false);
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void probeServerConnection(false);
      }
    });
  }
  // Initial connectivity verification and light periodic check in both online and offline states
  void probeServerConnection(true);
  setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      void probeServerConnection(false);
    }
  }, 15000);
}

const ACTIVE_PROJECT_KEY = 'samaan_active_project_v1';
const FALLBACK_PROJECT_ID = 'neka-md1';

export function getActiveProjectId(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = (localStorage.getItem(ACTIVE_PROJECT_KEY) || '').trim();
      if (val && val !== 'default' && val !== 'default-md2' && val !== 'default-md3') return val;
    }
  } catch {
    // Ignore storage errors
  }
  return FALLBACK_PROJECT_ID;
}

export function setActiveProjectId(projectId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const clean = (projectId || '').trim();
      localStorage.setItem(ACTIVE_PROJECT_KEY, clean || FALLBACK_PROJECT_ID);
    }
  } catch {
    // Ignore storage errors
  }
}

function getActiveLang(): 'fa' | 'en' {
  try {
    if (typeof document !== 'undefined' && document.documentElement.lang === 'en') {
      return 'en';
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('samaan_user_preferences_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { language?: string };
        if (parsed.language === 'en') return 'en';
      }
    }
  } catch {
    // Ignore storage errors
  }
  return 'fa';
}

function notifyIfMutated(url: string, options: RequestInit): void {
  if (typeof window === 'undefined') return;
  const method = (options.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return;
  if (
    url.startsWith('/api/auth/') ||
    url.startsWith('/api/ai/') ||
    url.startsWith('/api/admin/ai/') ||
    url.startsWith('/api/admin/email/') ||
    url.startsWith('/api/history/') ||
    url.startsWith('/api/sync/')
  ) {
    return;
  }
  void markProjectModifiedNow(getActiveProjectId());
  window.dispatchEvent(new CustomEvent('samaan:mutation-done', { detail: { url, method } }));
}

async function runFallback<T>(
  url: string,
  options: RequestInit,
  reason: 'none' | 'static_host' | 'network_error' = 'static_host',
): Promise<T> {
  if (reason === 'static_host') {
    setConnectivity(false, hostReachable);
  } else if (reason === 'network_error') {
    setConnectivity(false, false);
    if (isBrowserOnline()) {
      void probeServerConnection(true);
    }
  }
  const lang = getActiveLang();
  const projectId = getActiveProjectId();
  try {
    const result = await handleStaticApiRequest<T>(url, {
      ...options,
      headers: {
        'X-Samaan-Lang': lang,
        'X-Samaan-Project': projectId,
        ...((options.headers as Record<string, string>) || {}),
      },
    });
    notifyIfMutated(url, options);
    return result;
  } catch (err) {
    if (err instanceof StaticEngineError) {
      throw new ApiError(err.message, err.status, err.code);
    }
    throw err;
  }
}

function getTimeoutMs(url: string): number {
  if (
    url.startsWith('/api/import/') ||
    url.startsWith('/api/categories/') ||
    url.startsWith('/api/backup/') ||
    url.startsWith('/api/database/') ||
    url.startsWith('/api/sync/')
  ) {
    return 180000;
  }
  if (url.startsWith('/api/ai/') || url.startsWith('/api/admin/ai/')) {
    return 60000;
  }
  return 20000;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const isAiRoute = url.startsWith('/api/ai/') || url.startsWith('/api/admin/ai/');
  const isSyncRoute = url.startsWith('/api/sync/');
  const method = (options.method || 'GET').toUpperCase();
  const isBulkCategoryMutation =
    url.startsWith('/api/categories/') && method !== 'GET';
  const isHeavyRoute =
    url.startsWith('/api/import/') ||
    url.startsWith('/api/backup/') ||
    url.startsWith('/api/database/') ||
    isBulkCategoryMutation ||
    isSyncRoute;
  const browserOnline = isBrowserOnline();

  // Sync routes MUST communicate with the live backend — never fake them in the offline engine
  if (isSyncRoute && !browserOnline) {
    setConnectivity(false, false);
    const lang = getActiveLang();
    throw new ApiError(
      lang === 'en'
        ? 'Cannot synchronize while offline. Reconnect to the server and try again.'
        : 'همگام‌سازی در حالت آفلاین امکان‌پذیر نیست. پس از اتصال به سرور دوباره تلاش کنید.',
      503,
      'OFFLINE_SYNC_UNAVAILABLE',
    );
  }

  // Immediate offline bypass — never hang waiting on fetch when the device is offline
  if (!browserOnline) {
    setConnectivity(false, false);
    return runFallback<T>(url, options, 'none');
  }

  if (!apiReachable && !isAiRoute && !isSyncRoute) {
    return runFallback<T>(url, options, 'none');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Samaan-Lang': getActiveLang(),
    'X-Samaan-Project': getActiveProjectId(),
    ...((options.headers as Record<string, string>) || {}),
  };

  let res: Response;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const externalSignal = options.signal;
  let externallyAborted = Boolean(externalSignal?.aborted);
  const onExternalAbort = () => {
    externallyAborted = true;
    controller?.abort();
  };
  if (externalSignal && controller) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timeoutMs = getTimeoutMs(url);
  let timedOut = false;
  const timer =
    controller && !externallyAborted
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    res = await fetch(url, {
      ...options,
      headers,
      credentials: 'same-origin',
      signal: controller ? controller.signal : externalSignal,
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
    if (externallyAborted || externalSignal?.aborted) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (isSyncRoute) {
      setConnectivity(false, false);
      const lang = getActiveLang();
      throw new ApiError(
        lang === 'en'
          ? 'Server connection lost during sync. Your offline queue and pre-sync backup remain safe.'
          : 'ارتباط با سرور حین همگام‌سازی قطع شد. صف تغییرات و نسخه پشتیبان پیش‌ازهمگام‌سازی محفوظ است.',
        503,
        'SYNC_NETWORK_ERROR',
      );
    }
    if (timedOut && isBrowserOnline()) {
      recordDiagnosticEvent({
        kind: 'api_error',
        severity: 'error',
        message: `API Timeout (504): ${options.method || 'GET'} ${url}`,
        details: `Timeout after ${timeoutMs}ms`,
      });
      const lang = getActiveLang();
      throw new ApiError(
        lang === 'en'
          ? isHeavyRoute
            ? 'The server took too long to process this request. Please retry or split large files into smaller batches.'
            : 'The server took too long to respond. Please click Retry.'
          : isHeavyRoute
            ? 'زمان پاسخ‌گویی سرور به پایان رسید. لطفاً مجدداً تلاش کنید یا در فایل‌های بسیار حجیم شیت‌ها را مرحله‌به‌مرحله وارد نمایید.'
            : 'زمان پاسخ‌گویی سرور به پایان رسید. لطفاً روی «تلاش مجدد» کلیک کنید.',
        504,
        'REQUEST_TIMEOUT',
      );
    }
    // Never silently drop heavy online imports or bulk category mutations into the local offline queue!
    if (isBrowserOnline() && isHeavyRoute) {
      const lang = getActiveLang();
      throw new ApiError(
        lang === 'en'
          ? 'Could not reach the server to complete this bulk operation. Please check your connection and retry.'
          : 'ارتباط با سرور برای تکمیل این عملیات حجیم برقرار نشد. لطفاً اتصال خود را بررسی کرده و دوباره تلاش کنید.',
        503,
        'BULK_NETWORK_ERROR',
      );
    }
    // Unreachable backend server — fall back seamlessly to local offline engine
    return runFallback<T>(url, options, 'network_error');
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const snippet = await res.text().catch(() => '');
    const status = res.status || 502;
    const isProxyOrServerError = status >= 400;

    // Never silently drop heavy/sync routes or HTTP 4xx/5xx proxy error pages (e.g. Nginx 413/502/504)
    // into local offline fallback — otherwise huge imports silently queue 25,000+ offline mutations!
    if (isSyncRoute || isHeavyRoute || isAiRoute || isProxyOrServerError) {
      recordDiagnosticEvent({
        kind: 'api_error',
        severity: 'error',
        message: `Non-JSON API Response (${status}): ${options.method || 'GET'} ${url}`,
        details: `content-type="${contentType || 'none'}" snippet="${snippet.replace(/\s+/g, ' ').slice(0, 180)}"`,
      });
      const lang = getActiveLang();
      if (status === 413) {
        throw new ApiError(
          lang === 'en'
            ? 'Request payload exceeded the server limit (HTTP 413). Data will be split into smaller batches.'
            : 'حجم بسته ارسالی بیش از سقف مجاز سرور بود (خطای ۴۱۳). لطفاً با بسته‌های کوچک‌تر مجدداً تلاش کنید.',
          413,
          'PAYLOAD_TOO_LARGE',
        );
      }
      if (status === 502 || status === 503 || status === 504) {
        throw new ApiError(
          lang === 'en'
            ? `Server gateway temporarily unavailable (HTTP ${status}). Retrying automatically or please try again shortly.`
            : `سرور یا درگاه شبکه موقتاً پاسخ نداد (خطای ${status}). تلاش مجدد به‌صورت خودکار انجام می‌شود یا چند لحظه دیگر مجدداً امتحان کنید.`,
          status,
          'GATEWAY_TIMEOUT',
        );
      }
      throw new ApiError(
        lang === 'en'
          ? `Unexpected non-JSON response from server (HTTP ${status}). Please verify server availability.`
          : `پاسخ نامعتبر (غیر JSON) از سرور دریافت شد (کد وضعیت ${status}). لطفاً وضعیت اتصال سرور را بررسی کنید.`,
        status,
        isSyncRoute ? 'SYNC_NON_JSON_RESPONSE' : 'NON_JSON_RESPONSE',
      );
    }
    return runFallback<T>(url, options, 'static_host');
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    const status = res.status || 502;
    if (isSyncRoute || isHeavyRoute || status >= 400) {
      const lang = getActiveLang();
      throw new ApiError(
        lang === 'en'
          ? `Malformed JSON response from server (HTTP ${status}).`
          : `پاسخ ناقص از سرور دریافت شد (کد وضعیت ${status}). لطفاً دوباره تلاش کنید.`,
        status,
        isSyncRoute ? 'SYNC_MALFORMED_JSON' : 'MALFORMED_JSON',
      );
    }
    return runFallback<T>(url, options, 'static_host');
  }

  // Server returned valid JSON — mark API and host reachable
  if (!apiReachable || !hostReachable) {
    setConnectivity(true, true);
  }

  if (!res.ok) {
    const obj = (data || {}) as { error?: string; code?: string };
    if (res.status >= 500) {
      recordDiagnosticEvent({
        kind: 'api_error',
        severity: 'error',
        message: `API Error (${res.status}): ${options.method || 'GET'} ${url}`,
        details: obj.error || text.slice(0, 300),
      });
    }
    throw new ApiError(
      obj.error || `Request failed (${res.status})`,
      res.status,
      obj.code,
      data,
    );
  }

  notifyIfMutated(url, options);
  return data as T;
}

export function isAbortError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError',
  );
}

export interface OperationalHydrateResponse {
  detailedItems: import('../shared/types.ts').DetailedComputed[];
  generalEntries: import('../shared/types.ts').GeneralEntry[];
}

export async function hydrateOperationalRefs(
  params: {
    detailedIds?: string[];
    generalIds?: string[];
    packingNos?: string[];
    includeDetailedForPackings?: boolean;
  },
  signal?: AbortSignal,
): Promise<OperationalHydrateResponse> {
  const detailedIds = Array.from(
    new Set((params.detailedIds || []).map((x) => String(x || '').trim()).filter(Boolean)),
  );
  const generalIds = Array.from(
    new Set((params.generalIds || []).map((x) => String(x || '').trim()).filter(Boolean)),
  );
  const packingNos = Array.from(
    new Set((params.packingNos || []).map((x) => String(x || '').trim()).filter(Boolean)),
  );
  if (detailedIds.length === 0 && generalIds.length === 0 && packingNos.length === 0) {
    return { detailedItems: [], generalEntries: [] };
  }
  return apiRequest<OperationalHydrateResponse>('/api/operational/hydrate', {
    method: 'POST',
    body: JSON.stringify({
      detailedIds,
      generalIds,
      packingNos,
      includeDetailedForPackings: Boolean(params.includeDetailedForPackings),
    }),
    signal,
  });
}

export interface AdminAiStatusResponse {
  configured: boolean;
  mode: 'mistral' | 'local_fallback';
  baseUrl: string;
  baseUrlInvalid?: boolean;
  chatModel: string;
  visionModel: string;
  audioModel: string;
  ocrModel?: string;
}

export interface AdminAiTestResponse {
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

export async function fetchAdminAiStatus(): Promise<AdminAiStatusResponse> {
  return apiRequest<AdminAiStatusResponse>('/api/admin/ai/status');
}

export async function testAdminAiConnection(): Promise<AdminAiTestResponse> {
  return apiRequest<AdminAiTestResponse>('/api/admin/ai/test', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function requestSpreadsheetColumnMapping(payload: {
  target: 'general' | 'detailed';
  sampleMatrix: string[][];
  sheetName?: string;
  lang?: 'fa' | 'en';
}): Promise<{
  columnMapping: import('../shared/smartExtractor.ts').SpreadsheetColumnMapping;
  engine: 'mistral' | 'local';
  route: 'spreadsheet_hybrid';
}> {
  return apiRequest('/api/ai/extract-equipment', {
    method: 'POST',
    body: JSON.stringify({
      mode: 'spreadsheet_map',
      ...payload,
    }),
  });
}

export async function postVoiceToFields(payload: {
  audioBase64: string;
  mimeType: string;
  filename?: string;
  target: 'general' | 'detailed';
  fieldSchema: import('../shared/smartExtractor.ts').FieldSchemaDescriptor[];
  lang?: 'fa' | 'en';
  calendar?: 'jalali' | 'gregorian';
  fallbackTranscript?: string;
}): Promise<import('../shared/smartExtractor.ts').VoiceToFieldsResult> {
  return apiRequest('/api/ai/voice-to-fields', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function postTextToFields(payload: {
  text: string;
  target: 'general' | 'detailed';
  fieldSchema: import('../shared/smartExtractor.ts').FieldSchemaDescriptor[];
  lang?: 'fa' | 'en';
  calendar?: 'jalali' | 'gregorian';
}): Promise<import('../shared/smartExtractor.ts').VoiceToFieldsResult> {
  return apiRequest('/api/ai/text-to-fields', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

