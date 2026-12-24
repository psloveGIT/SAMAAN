import type {
  AuthEventType,
  BmrFilterQuery,
  CommandBatch,
  ControlDocType,
  ConvertGuardPreEntryToAnInput,
  CreateArrivalInput,
  CreateBmrReportInput,
  CreateDaorInput,
  CreateGcvInput,
  CreateGuardPreEntryInput,
  CreateImportMappingProfileInput,
  CreateLiquidityInput,
  CreateLocationMoveInput,
  CreateMerInput,
  CreateMivIssueInput,
  CreateMivRequestInput,
  CreateMnfInput,
  CreateMrInput,
  CreateOpiInput,
  CreatePurchaseRequestInput,
  CreateRepInput,
  CreateResupplyObligationInput,
  CreateSmrInput,
  CreateStockCountInput,
  CreateTemporaryEntryInput,
  CreateUnidentifiedInput,
  ImportBatch,
  ImportBulkResolveInput,
  ImportCommitResult,
  ImportMappingProfile,
  ImportResolutionInput,
  ImportSheetType,
  LegacyPdfAttachment,
  LegacyPdfFileInput,
  LegacyPdfMatchCandidate,
  OpsDocType,
  RecordResupplyReceiptInput,
  RecordTempExitInput,
  RegistrationMode,
  ResolveDaorInput,
  ResolveMerInput,
  Role,
  SelfRequestableRole,
  UpdateDaorInsuranceInput,
  UpdateGuardPreEntryInput,
  UpdateLiquidityInput,
  UpdateMnfStatusInput,
  UpdateMrStatusInput,
  UpdatePurchaseRequestStatusInput,
  UpdateUnidentifiedInput,
} from '@samaan/shared';
import {
  type AdminProjectDto,
  type AdminUserDto,
  ApiClientError,
  type AuditLogDto,
  type BulkResolveImportIssuesResponseDto,
  type CaptchaResponseDto,
  type ClearImportProjectDataResponseDto,
  type ControlDaorDetailDto,
  type ControlDaorDto,
  type ControlDaorLineDto,
  type ControlLiquidityDto,
  type ControlLocationMoveDetailDto,
  type ControlLocationMoveDto,
  type ControlMerDetailDto,
  type ControlMerDto,
  type ControlMerLineDto,
  type ControlMnfDetailDto,
  type ControlMnfDto,
  type ControlMrDto,
  type ControlNextNumberDto,
  type ControlPurchaseRequestDetailDto,
  type ControlPurchaseRequestDto,
  type ControlRepDetailDto,
  type ControlRepDto,
  type ControlResupplyObligationDetailDto,
  type ControlResupplyObligationDto,
  type ControlResupplyReceiptDto,
  type ControlStockCountDetailDto,
  type ControlStockCountDto,
  type ControlSummaryDto,
  type ControlUnidentifiedDto,
  type ExportLegacyWorkbookResultDto,
  type ImportProfilesResponseDto,
  type ImportRecordsResponseDto,
  type ImportRowsResponseDto,
  type ImportStageResponseDto,
  type InviteListItemDto,
  type LocationDto,
  type LoginResponseDto,
  type MeResponseDto,
  type OpsArrivalDetailDto,
  type OpsArrivalDto,
  type OpsArrivalLineDto,
  type OpsBmrCalculationDto,
  type OpsBmrReportDto,
  type OpsGcvDetailDto,
  type OpsGcvDto,
  type OpsGuardPreEntryDto,
  type OpsLotLedgerDto,
  type OpsMivDetailDto,
  type OpsMivDto,
  type OpsMivIssueDto,
  type OpsNextNumberDto,
  type OpsOpiDetailDto,
  type OpsOpiDto,
  type OpsSmrDetailDto,
  type OpsSmrDto,
  type OpsSummaryDto,
  type OpsTemporaryEntryDto,
  type OrganizationDto,
  type OtpVerifyResponseDto,
  type PublicProjectOptionDto,
  type RegisterResponseDto,
  type ResolveImportIssueResponseDto,
  type SafeUserDto,
  type SessionProbeResponseDto,
  type SessionSummaryDto,
  type SyncCommandBatchResponseDto,
  type SyncPullResponseDto,
  type TenancyContextDto,
  type UnitDto,
  type WarehouseDto,
} from './apiTypes';
import { demoBackend } from './demoBackend';
import { DEMO_MODE } from './demoMode';

export type BackendMode = 'api' | 'demo';

export interface CheckModeOptions {
  retries?: number;
  retryDelayMs?: number;
}

type BackendModeListener = (mode: BackendMode) => void;
type LiveDegradedListener = (degraded: boolean) => void;

const modeListeners = new Set<BackendModeListener>();
const liveDegradedListeners = new Set<LiveDegradedListener>();

let activeMode: BackendMode = DEMO_MODE ? 'demo' : 'api';
let liveSessionEstablished = false;
let liveConnectionDegraded = false;
let cachedCsrfToken: string | null = null;
let cachedProjectId: string | null = null;

function setLiveConnectionDegraded(degraded: boolean): void {
  if (liveConnectionDegraded === degraded) return;
  liveConnectionDegraded = degraded;
  for (const listener of liveDegradedListeners) {
    listener(degraded);
  }
}

export function setLiveSessionEstablished(active: boolean): void {
  liveSessionEstablished = active;
  if (!active) {
    setLiveConnectionDegraded(false);
  }
}

export function isLiveSessionEstablished(): boolean {
  return liveSessionEstablished;
}

export function isLiveConnectionDegraded(): boolean {
  return liveConnectionDegraded;
}

export function subscribeLiveConnectionDegraded(listener: LiveDegradedListener): () => void {
  liveDegradedListeners.add(listener);
  return () => {
    liveDegradedListeners.delete(listener);
  };
}

function setActiveMode(next: BackendMode): void {
  if (next === 'demo' && liveSessionEstablished) {
    return;
  }
  if (activeMode === next) return;
  if (activeMode === 'demo' && next === 'api') {
    cachedCsrfToken = null;
    cachedProjectId = null;
  }
  activeMode = next;
  for (const listener of modeListeners) {
    listener(next);
  }
}

export function subscribeBackendMode(listener: BackendModeListener): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

function isLocalhostRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return null;
}

function getCsrfToken(): string | null {
  return readCookie('samaan_csrf') ?? cachedCsrfToken;
}

export function getActiveBackendMode(): BackendMode {
  return activeMode;
}

export function setClientProjectHeader(projectId: string | null): void {
  cachedProjectId = projectId;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  projectId?: string | null;
}

async function httpRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const projectId = options.projectId ?? cachedProjectId;
  if (projectId) {
    headers['x-project-id'] = projectId;
  }

  if (method !== 'GET') {
    const csrf = getCsrfToken();
    if (csrf) {
      headers['x-csrf-token'] = csrf;
    }
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_UNREACHABLE', 'API server is unreachable');
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new ApiClientError(
      response.status,
      'NON_JSON_RESPONSE',
      'Static preview without API backend',
    );
  }

  const json = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const errObj =
      json.error && typeof json.error === 'object'
        ? (json.error as { code?: string; message?: string; details?: unknown })
        : {};
    throw new ApiClientError(
      response.status,
      errObj.code ?? `HTTP_${response.status}`,
      errObj.message ?? 'خطا در ارتباط با سرور رخ داد.',
      errObj.details,
    );
  }

  return json as T;
}

function shouldFallbackToDemo(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) return false;
  return (
    error.code === 'NETWORK_UNREACHABLE' ||
    error.code === 'NON_JSON_RESPONSE' ||
    error.status === 502 ||
    error.status === 503 ||
    error.status === 504
  );
}

async function withFallback<T>(apiFn: () => Promise<T>, demoFn: () => Promise<T>): Promise<T> {
  if (activeMode === 'demo' && !liveSessionEstablished) {
    return demoFn();
  }
  try {
    const result = await apiFn();
    if (liveSessionEstablished && liveConnectionDegraded) {
      setLiveConnectionDegraded(false);
    }
    return result;
  } catch (error) {
    if (shouldFallbackToDemo(error)) {
      if (liveSessionEstablished) {
        setLiveConnectionDegraded(true);
        throw new ApiClientError(
          error instanceof ApiClientError ? error.status : 0,
          'LIVE_API_TEMPORARILY_UNREACHABLE',
          'ارتباط با سرور زنده موقتاً قطع شد. نشست شما حفظ شده است؛ لطفاً دوباره تلاش کنید.',
          error instanceof ApiClientError ? error.details : undefined,
        );
      }
      setActiveMode('demo');
      return demoFn();
    }
    throw error;
  }
}

export const samaanApi = {
  async checkMode(options?: CheckModeOptions): Promise<BackendMode> {
    if (DEMO_MODE) {
      setActiveMode('demo');
      return 'demo';
    }
    const defaultRetries = isLocalhostRuntime() ? 3 : 0;
    const retries = Math.max(0, options?.retries ?? defaultRetries);
    const retryDelayMs = Math.max(0, options?.retryDelayMs ?? 800);
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        await httpRequest<{ status: string }>('/api/v1/health');
        setActiveMode('api');
        if (liveConnectionDegraded) {
          setLiveConnectionDegraded(false);
        }
        return 'api';
      } catch {
        if (attempt < retries) {
          await delay(retryDelayMs);
        }
      }
    }
    if (liveSessionEstablished) {
      setLiveConnectionDegraded(true);
      return 'api';
    }
    setActiveMode('demo');
    return 'demo';
  },

  getCaptcha(): Promise<CaptchaResponseDto> {
    return withFallback(
      () => httpRequest<CaptchaResponseDto>('/api/v1/auth/captcha'),
      () => demoBackend.getCaptcha(),
    );
  },

  getPublicProjects(): Promise<{ projects: PublicProjectOptionDto[] }> {
    return withFallback(
      () => httpRequest<{ projects: PublicProjectOptionDto[] }>('/api/v1/auth/projects'),
      () => demoBackend.getPublicProjects(),
    );
  },

  register(payload: Parameters<typeof demoBackend.register>[0]): Promise<RegisterResponseDto> {
    return withFallback(
      () =>
        httpRequest<RegisterResponseDto>('/api/v1/auth/register', {
          method: 'POST',
          body: payload,
        }),
      () => demoBackend.register(payload),
    );
  },

  sendOtp(payload: Parameters<typeof demoBackend.sendOtp>[0]) {
    return withFallback(
      () =>
        httpRequest<{ sent: boolean; expires_at: string; dev_otp_hint?: string }>(
          '/api/v1/auth/otp/send',
          { method: 'POST', body: payload },
        ),
      () => demoBackend.sendOtp(payload),
    );
  },

  verifyOtp(payload: Parameters<typeof demoBackend.verifyOtp>[0]): Promise<OtpVerifyResponseDto> {
    return withFallback(
      () =>
        httpRequest<OtpVerifyResponseDto>('/api/v1/auth/otp/verify', {
          method: 'POST',
          body: payload,
        }),
      () => demoBackend.verifyOtp(payload),
    );
  },

  async login(payload: Parameters<typeof demoBackend.login>[0]): Promise<LoginResponseDto> {
    const res = await withFallback(
      () =>
        httpRequest<LoginResponseDto>('/api/v1/auth/login', {
          method: 'POST',
          body: payload,
        }),
      () => demoBackend.login(payload),
    );
    cachedCsrfToken = res.csrf_token;
    cachedProjectId = res.session.active_project_id;
    return res;
  },

  async logout(): Promise<{ logged_out: boolean }> {
    try {
      return await withFallback(
        () => httpRequest<{ logged_out: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
        () => demoBackend.logout(),
      );
    } finally {
      cachedCsrfToken = null;
      cachedProjectId = null;
      setLiveSessionEstablished(false);
    }
  },

  getSession(): Promise<SessionProbeResponseDto> {
    return withFallback(
      () => httpRequest<SessionProbeResponseDto>('/api/v1/auth/session'),
      () => demoBackend.getSession(),
    );
  },

  me(): Promise<MeResponseDto> {
    return withFallback(
      () => httpRequest<MeResponseDto>('/api/v1/me'),
      () => demoBackend.me(),
    );
  },

  listSessions(): Promise<{
    allow_multi_session: boolean;
    max_active_sessions: number;
    sessions: SessionSummaryDto[];
  }> {
    return withFallback(
      () =>
        httpRequest<{
          allow_multi_session: boolean;
          max_active_sessions: number;
          sessions: SessionSummaryDto[];
        }>('/api/v1/auth/sessions'),
      () => demoBackend.listSessions(),
    );
  },

  revokeSession(sessionId: string): Promise<{ revoked: boolean }> {
    return withFallback(
      async () => {
        await httpRequest(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
        });
        return { revoked: true };
      },
      () => demoBackend.revokeSession(sessionId),
    );
  },

  forgotPassword(identifier: string): Promise<{ ok: boolean; dev_otp_hint?: string }> {
    return withFallback(
      () =>
        httpRequest<{ ok: boolean; dev_otp_hint?: string }>('/api/v1/auth/password/forgot', {
          method: 'POST',
          body: { identifier },
        }),
      () => demoBackend.forgotPassword(identifier),
    );
  },

  resetPassword(
    payload: Parameters<typeof demoBackend.resetPassword>[0],
  ): Promise<{ reset: boolean }> {
    return withFallback(
      () =>
        httpRequest<{ reset: boolean }>('/api/v1/auth/password/reset', {
          method: 'POST',
          body: payload,
        }),
      () => demoBackend.resetPassword(payload),
    );
  },

  setupPin(payload: {
    device_id: string;
    pin: string;
    device_label?: string;
  }): Promise<{ configured: boolean; pin_expires_at: string }> {
    return withFallback(
      () =>
        httpRequest<{ configured: boolean; pin_expires_at: string }>('/api/v1/auth/pin/setup', {
          method: 'POST',
          body: payload,
        }),
      () => demoBackend.setupPin(payload),
    );
  },

  verifyPin(payload: {
    device_id: string;
    pin: string;
  }): Promise<{ unlocked: boolean; pin_expires_at: string }> {
    return withFallback(
      () =>
        httpRequest<{ unlocked: boolean; pin_expires_at: string }>('/api/v1/auth/pin/verify', {
          method: 'POST',
          body: payload,
        }),
      () => demoBackend.verifyPin(payload),
    );
  },

  removePin(): Promise<{ revoked: boolean }> {
    return withFallback(
      () => httpRequest<{ revoked: boolean }>('/api/v1/auth/pin', { method: 'DELETE' }),
      () => demoBackend.removePin(),
    );
  },

  registerPasskey(payload: {
    device_id: string;
    device_label?: string;
  }): Promise<{ id: string; credential_id: string }> {
    return withFallback(
      async () => {
        const challenge = await httpRequest<{ challenge: string }>(
          '/api/v1/auth/passkeys/challenge',
          { method: 'POST' },
        );
        return httpRequest<{ id: string; credential_id: string }>(
          '/api/v1/auth/passkeys/register',
          {
            method: 'POST',
            body: {
              device_id: payload.device_id,
              device_label: payload.device_label ?? 'Device Passkey',
              credential_id: `webauthn_${challenge.challenge.slice(0, 24)}`,
              public_key: `pk_${challenge.challenge}`,
              transports: ['internal'],
            },
          },
        );
      },
      () => demoBackend.registerPasskey(payload),
    );
  },

  getTenancyContext(projectIdOverride?: string): Promise<TenancyContextDto> {
    return withFallback(
      () =>
        httpRequest<TenancyContextDto>('/api/v1/tenancy/context', {
          projectId: projectIdOverride,
        }),
      () => demoBackend.getTenancyContext(projectIdOverride),
    );
  },

  async switchProject(projectId: string): Promise<{
    switched: boolean;
    active_project_id: string;
    context: TenancyContextDto;
  }> {
    const res = await withFallback(
      () =>
        httpRequest<{ switched: boolean; active_project_id: string; context: TenancyContextDto }>(
          '/api/v1/tenancy/switch-project',
          { method: 'POST', body: { project_id: projectId } },
        ),
      () => demoBackend.switchProject(projectId),
    );
    cachedProjectId = res.active_project_id;
    return res;
  },

  // --- Super Admin ---
  adminListUsers(filters?: {
    status?: string;
    search?: string;
  }): Promise<{ users: AdminUserDto[] }> {
    const params = new URLSearchParams();
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    const qs = params.toString();
    return withFallback(
      () => httpRequest<{ users: AdminUserDto[] }>(`/api/v1/admin/users${qs ? `?${qs}` : ''}`),
      () => demoBackend.adminListUsers(filters),
    );
  },

  adminApproveUser(
    userId: string,
    payload: {
      project_assignments: Array<{ project_id: string; role: Exclude<Role, 'owner'> }>;
      allow_multi_session?: boolean;
      max_active_sessions?: number;
      note?: string;
    },
  ): Promise<{ approved: boolean; user: SafeUserDto }> {
    return withFallback(
      () =>
        httpRequest<{ approved: boolean; user: SafeUserDto }>(
          `/api/v1/admin/users/${encodeURIComponent(userId)}/approve`,
          { method: 'POST', body: payload },
        ),
      () => demoBackend.adminApproveUser(userId, payload),
    );
  },

  adminRejectUser(userId: string, reason: string): Promise<{ rejected: boolean }> {
    return withFallback(
      () =>
        httpRequest<{ rejected: boolean }>(
          `/api/v1/admin/users/${encodeURIComponent(userId)}/reject`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.adminRejectUser(userId, reason),
    );
  },

  adminUpdateSessionPolicy(
    userId: string,
    payload: { allow_multi_session?: boolean; max_active_sessions?: number },
  ): Promise<{ user: SafeUserDto }> {
    return withFallback(
      () =>
        httpRequest<{ user: SafeUserDto }>(
          `/api/v1/admin/users/${encodeURIComponent(userId)}/session-policy`,
          { method: 'PATCH', body: payload },
        ),
      () => demoBackend.adminUpdateSessionPolicy(userId, payload),
    );
  },

  adminUpsertMembership(
    userId: string,
    payload: { project_id: string; role: Exclude<Role, 'owner'> },
  ): Promise<{ ok: boolean }> {
    return withFallback(
      async () => {
        await httpRequest(`/api/v1/admin/users/${encodeURIComponent(userId)}/memberships`, {
          method: 'POST',
          body: payload,
        });
        return { ok: true };
      },
      () => demoBackend.adminUpsertMembership(userId, payload),
    );
  },

  adminDeactivateUser(
    userId: string,
    reason?: string,
  ): Promise<{ deactivated: boolean; revoked_sessions_count: number }> {
    return withFallback(
      () =>
        httpRequest<{ deactivated: boolean; revoked_sessions_count: number }>(
          `/api/v1/admin/users/${encodeURIComponent(userId)}/deactivate`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.adminDeactivateUser(userId, reason),
    );
  },

  adminReactivateUser(userId: string): Promise<{ reactivated: boolean }> {
    return withFallback(
      () =>
        httpRequest<{ reactivated: boolean }>(
          `/api/v1/admin/users/${encodeURIComponent(userId)}/reactivate`,
          { method: 'POST' },
        ),
      () => demoBackend.adminReactivateUser(userId),
    );
  },

  adminIssueResetCode(userId: string): Promise<{ reset_code: string; expires_at: string }> {
    return withFallback(
      () =>
        httpRequest<{ reset_code: string; expires_at: string }>(
          `/api/v1/admin/users/${encodeURIComponent(userId)}/reset-code`,
          { method: 'POST' },
        ),
      () => demoBackend.adminIssueResetCode(userId),
    );
  },

  adminListOrganizations(): Promise<{ organizations: OrganizationDto[] }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          organizations: Array<{ id: string; code: string; nameFa: string; nameEn: string }>;
        }>('/api/v1/admin/organizations');
        return {
          organizations: res.organizations.map((o) => ({
            id: o.id,
            code: o.code,
            name_fa: o.nameFa,
            name_en: o.nameEn,
          })),
        };
      },
      () => demoBackend.adminListOrganizations(),
    );
  },

  adminCreateOrganization(payload: {
    code: string;
    name_fa: string;
    name_en: string;
  }): Promise<{ organization: OrganizationDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          organization: { id: string; code: string; nameFa: string; nameEn: string };
        }>('/api/v1/admin/organizations', { method: 'POST', body: payload });
        return {
          organization: {
            id: res.organization.id,
            code: res.organization.code,
            name_fa: res.organization.nameFa,
            name_en: res.organization.nameEn,
          },
        };
      },
      () => demoBackend.adminCreateOrganization(payload),
    );
  },

  adminUpdateOrganization(
    id: string,
    payload: { code?: string; name_fa?: string; name_en?: string },
  ): Promise<{ organization: OrganizationDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          organization: { id: string; code: string; nameFa: string; nameEn: string };
        }>(`/api/v1/admin/organizations/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: payload,
        });
        return {
          organization: {
            id: res.organization.id,
            code: res.organization.code,
            name_fa: res.organization.nameFa,
            name_en: res.organization.nameEn,
          },
        };
      },
      () => demoBackend.adminUpdateOrganization(id, payload),
    );
  },

  adminListProjects(): Promise<{ projects: AdminProjectDto[] }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          projects: Array<{
            id: string;
            organizationId: string;
            organizationCode: string;
            organizationNameFa: string;
            code: string;
            nameFa: string;
            nameEn: string;
            status: 'active' | 'archived_readonly';
            registrationMode: RegistrationMode;
            trustedEmailDomains: string[];
          }>;
        }>('/api/v1/admin/projects');
        return {
          projects: res.projects.map((p) => ({
            id: p.id,
            organization_id: p.organizationId,
            organization_code: p.organizationCode,
            organization_name_fa: p.organizationNameFa,
            code: p.code,
            name_fa: p.nameFa,
            name_en: p.nameEn,
            status: p.status,
            registration_mode: p.registrationMode,
            trusted_email_domains: p.trustedEmailDomains,
          })),
        };
      },
      () => demoBackend.adminListProjects(),
    );
  },

  adminCreateProject(payload: {
    organization_id: string;
    code: string;
    name_fa: string;
    name_en: string;
    registration_mode: RegistrationMode;
    seed_standard_units: boolean;
  }): Promise<{ project: AdminProjectDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          project: {
            id: string;
            organizationId: string;
            code: string;
            nameFa: string;
            nameEn: string;
            status: 'active' | 'archived_readonly';
            registrationMode: RegistrationMode;
            trustedEmailDomains: string[];
          };
        }>('/api/v1/admin/projects', { method: 'POST', body: payload });
        return {
          project: {
            id: res.project.id,
            organization_id: res.project.organizationId,
            organization_code: '',
            organization_name_fa: '',
            code: res.project.code,
            name_fa: res.project.nameFa,
            name_en: res.project.nameEn,
            status: res.project.status,
            registration_mode: res.project.registrationMode,
            trusted_email_domains: res.project.trustedEmailDomains,
          },
        };
      },
      () => demoBackend.adminCreateProject(payload),
    );
  },

  adminUpdateProject(
    id: string,
    payload: {
      code?: string;
      name_fa?: string;
      name_en?: string;
      registration_mode?: RegistrationMode;
      status?: 'active' | 'archived_readonly';
    },
  ): Promise<{ project: AdminProjectDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          project: {
            id: string;
            organizationId: string;
            code: string;
            nameFa: string;
            nameEn: string;
            status: 'active' | 'archived_readonly';
            registrationMode: RegistrationMode;
            trustedEmailDomains: string[];
          };
        }>(`/api/v1/admin/projects/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: payload,
        });
        return {
          project: {
            id: res.project.id,
            organization_id: res.project.organizationId,
            organization_code: '',
            organization_name_fa: '',
            code: res.project.code,
            name_fa: res.project.nameFa,
            name_en: res.project.nameEn,
            status: res.project.status,
            registration_mode: res.project.registrationMode,
            trusted_email_domains: res.project.trustedEmailDomains,
          },
        };
      },
      () => demoBackend.adminUpdateProject(id, payload),
    );
  },

  adminGetProjectDetails(projectId: string): Promise<{
    units: UnitDto[];
    warehouses: WarehouseDto[];
    locations: LocationDto[];
  }> {
    return withFallback(
      async () => {
        const [uRes, wRes, lRes] = await Promise.all([
          httpRequest<{
            units: Array<{
              id: string;
              code: string;
              nameFa: string;
              nameEn: string;
              sortOrder: number;
            }>;
          }>(`/api/v1/admin/projects/${encodeURIComponent(projectId)}/units`),
          httpRequest<{
            warehouses: Array<{
              id: string;
              code: string;
              nameFa: string;
              nameEn: string;
              type: WarehouseDto['type'];
            }>;
          }>(`/api/v1/admin/projects/${encodeURIComponent(projectId)}/warehouses`),
          httpRequest<{
            locations: Array<{
              id: string;
              warehouseId: string;
              parentId: string | null;
              code: string;
              levelLabel: string | null;
              storageClassMapna: LocationDto['storage_class_mapna'];
              capacityNotes: string | null;
              active: boolean;
            }>;
          }>(`/api/v1/admin/projects/${encodeURIComponent(projectId)}/locations`),
        ]);
        return {
          units: uRes.units.map((u) => ({
            id: u.id,
            code: u.code,
            name_fa: u.nameFa,
            name_en: u.nameEn,
            sort_order: u.sortOrder,
          })),
          warehouses: wRes.warehouses.map((w) => ({
            id: w.id,
            code: w.code,
            name_fa: w.nameFa,
            name_en: w.nameEn,
            type: w.type,
          })),
          locations: lRes.locations.map((l) => ({
            id: l.id,
            warehouse_id: l.warehouseId,
            parent_id: l.parentId,
            code: l.code,
            level_label: l.levelLabel,
            storage_class_mapna: l.storageClassMapna,
            capacity_notes: l.capacityNotes,
            active: l.active,
          })),
        };
      },
      () => demoBackend.adminGetProjectDetails(projectId),
    );
  },

  adminAddUnit(
    projectId: string,
    payload: { code: string; name_fa: string; name_en: string; sort_order?: number },
  ): Promise<{ unit: UnitDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          unit: { id: string; code: string; nameFa: string; nameEn: string; sortOrder: number };
        }>(`/api/v1/admin/projects/${encodeURIComponent(projectId)}/units`, {
          method: 'POST',
          body: payload,
        });
        return {
          unit: {
            id: res.unit.id,
            code: res.unit.code,
            name_fa: res.unit.nameFa,
            name_en: res.unit.nameEn,
            sort_order: res.unit.sortOrder,
          },
        };
      },
      () => demoBackend.adminAddUnit(projectId, payload),
    );
  },

  adminUpdateUnit(
    projectId: string,
    unitId: string,
    payload: { code?: string; name_fa?: string; name_en?: string; sort_order?: number },
  ): Promise<{ unit: UnitDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          unit: { id: string; code: string; nameFa: string; nameEn: string; sortOrder: number };
        }>(
          `/api/v1/admin/projects/${encodeURIComponent(projectId)}/units/${encodeURIComponent(unitId)}`,
          { method: 'PATCH', body: payload },
        );
        return {
          unit: {
            id: res.unit.id,
            code: res.unit.code,
            name_fa: res.unit.nameFa,
            name_en: res.unit.nameEn,
            sort_order: res.unit.sortOrder,
          },
        };
      },
      () => demoBackend.adminUpdateUnit(projectId, unitId, payload),
    );
  },

  adminDeleteUnit(projectId: string, unitId: string): Promise<{ deleted: boolean }> {
    return withFallback(
      () =>
        httpRequest<{ deleted: boolean }>(
          `/api/v1/admin/projects/${encodeURIComponent(projectId)}/units/${encodeURIComponent(unitId)}`,
          { method: 'DELETE' },
        ),
      () => demoBackend.adminDeleteUnit(projectId, unitId),
    );
  },

  adminCreateWarehouse(
    projectId: string,
    payload: { code: string; name_fa: string; name_en: string; type: WarehouseDto['type'] },
  ): Promise<{ warehouse: WarehouseDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          warehouse: {
            id: string;
            code: string;
            nameFa: string;
            nameEn: string;
            type: WarehouseDto['type'];
          };
        }>(`/api/v1/admin/projects/${encodeURIComponent(projectId)}/warehouses`, {
          method: 'POST',
          body: payload,
        });
        return {
          warehouse: {
            id: res.warehouse.id,
            code: res.warehouse.code,
            name_fa: res.warehouse.nameFa,
            name_en: res.warehouse.nameEn,
            type: res.warehouse.type,
          },
        };
      },
      () => demoBackend.adminCreateWarehouse(projectId, payload),
    );
  },

  adminUpdateWarehouse(
    projectId: string,
    warehouseId: string,
    payload: { code?: string; name_fa?: string; name_en?: string; type?: WarehouseDto['type'] },
  ): Promise<{ warehouse: WarehouseDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          warehouse: {
            id: string;
            code: string;
            nameFa: string;
            nameEn: string;
            type: WarehouseDto['type'];
          };
        }>(
          `/api/v1/admin/projects/${encodeURIComponent(projectId)}/warehouses/${encodeURIComponent(warehouseId)}`,
          { method: 'PATCH', body: payload },
        );
        return {
          warehouse: {
            id: res.warehouse.id,
            code: res.warehouse.code,
            name_fa: res.warehouse.nameFa,
            name_en: res.warehouse.nameEn,
            type: res.warehouse.type,
          },
        };
      },
      () => demoBackend.adminUpdateWarehouse(projectId, warehouseId, payload),
    );
  },

  adminDeleteWarehouse(projectId: string, warehouseId: string): Promise<{ deleted: boolean }> {
    return withFallback(
      () =>
        httpRequest<{ deleted: boolean }>(
          `/api/v1/admin/projects/${encodeURIComponent(projectId)}/warehouses/${encodeURIComponent(warehouseId)}`,
          { method: 'DELETE' },
        ),
      () => demoBackend.adminDeleteWarehouse(projectId, warehouseId),
    );
  },

  adminCreateLocation(
    projectId: string,
    payload: {
      warehouse_id: string;
      code: string;
      level_label?: string | null;
      storage_class_mapna: LocationDto['storage_class_mapna'];
      capacity_notes?: string | null;
    },
  ): Promise<{ location: LocationDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          location: {
            id: string;
            warehouseId: string;
            parentId: string | null;
            code: string;
            levelLabel: string | null;
            storageClassMapna: LocationDto['storage_class_mapna'];
            capacityNotes: string | null;
            active: boolean;
          };
        }>(`/api/v1/admin/projects/${encodeURIComponent(projectId)}/locations`, {
          method: 'POST',
          body: payload,
        });
        return {
          location: {
            id: res.location.id,
            warehouse_id: res.location.warehouseId,
            parent_id: res.location.parentId,
            code: res.location.code,
            level_label: res.location.levelLabel,
            storage_class_mapna: res.location.storageClassMapna,
            capacity_notes: res.location.capacityNotes,
            active: res.location.active,
          },
        };
      },
      () => demoBackend.adminCreateLocation(projectId, payload),
    );
  },

  adminUpdateLocation(
    projectId: string,
    locationId: string,
    payload: {
      warehouse_id?: string;
      code?: string;
      level_label?: string | null;
      storage_class_mapna?: LocationDto['storage_class_mapna'];
      capacity_notes?: string | null;
    },
  ): Promise<{ location: LocationDto }> {
    return withFallback(
      async () => {
        const res = await httpRequest<{
          location: {
            id: string;
            warehouseId: string;
            parentId: string | null;
            code: string;
            levelLabel: string | null;
            storageClassMapna: LocationDto['storage_class_mapna'];
            capacityNotes: string | null;
            active: boolean;
          };
        }>(
          `/api/v1/admin/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(locationId)}`,
          { method: 'PATCH', body: payload },
        );
        return {
          location: {
            id: res.location.id,
            warehouse_id: res.location.warehouseId,
            parent_id: res.location.parentId,
            code: res.location.code,
            level_label: res.location.levelLabel,
            storage_class_mapna: res.location.storageClassMapna,
            capacity_notes: res.location.capacityNotes,
            active: res.location.active,
          },
        };
      },
      () => demoBackend.adminUpdateLocation(projectId, locationId, payload),
    );
  },

  adminDeleteLocation(projectId: string, locationId: string): Promise<{ deleted: boolean }> {
    return withFallback(
      () =>
        httpRequest<{ deleted: boolean }>(
          `/api/v1/admin/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(locationId)}`,
          { method: 'DELETE' },
        ),
      () => demoBackend.adminDeleteLocation(projectId, locationId),
    );
  },

  adminListInvites(): Promise<{ invites: InviteListItemDto[] }> {
    return withFallback(
      () => httpRequest<{ invites: InviteListItemDto[] }>('/api/v1/admin/invites'),
      () => demoBackend.adminListInvites(),
    );
  },

  adminCreateInvite(payload: {
    project_id: string;
    role: SelfRequestableRole;
    max_uses: number;
    expires_in_hours: number;
    auto_approve: boolean;
    note?: string;
  }): Promise<{ id: string; code: string; expires_at: string }> {
    return withFallback(
      () =>
        httpRequest<{ id: string; code: string; expires_at: string }>('/api/v1/admin/invites', {
          method: 'POST',
          body: payload,
        }),
      () => demoBackend.adminCreateInvite(payload),
    );
  },

  adminRevokeInvite(inviteId: string): Promise<{ revoked: boolean }> {
    return withFallback(
      () =>
        httpRequest<{ revoked: boolean }>(`/api/v1/admin/invites/${encodeURIComponent(inviteId)}`, {
          method: 'DELETE',
        }),
      () => demoBackend.adminRevokeInvite(inviteId),
    );
  },

  adminListAuditLogs(filters?: { event_type?: AuthEventType | 'all' }): Promise<{
    logs: AuditLogDto[];
  }> {
    const qs =
      filters?.event_type && filters.event_type !== 'all'
        ? `?event_type=${encodeURIComponent(filters.event_type)}`
        : '';
    return withFallback(
      () => httpRequest<{ logs: AuditLogDto[] }>(`/api/v1/admin/audit-logs${qs}`),
      () => demoBackend.adminListAuditLogs(filters),
    );
  },

  // --- Phase 2: Legacy Excel Import & Export ---
  importListProfiles(): Promise<ImportProfilesResponseDto> {
    return withFallback(
      () => httpRequest<ImportProfilesResponseDto>('/api/v1/imports/profiles'),
      () => demoBackend.importListProfiles(),
    );
  },

  importSaveProfile(
    payload: CreateImportMappingProfileInput,
  ): Promise<{ profile: ImportMappingProfile; aliases_upserted: number }> {
    return withFallback(
      () =>
        httpRequest<{ profile: ImportMappingProfile; aliases_upserted: number }>(
          '/api/v1/imports/profiles',
          { method: 'POST', body: payload },
        ),
      () => demoBackend.importSaveProfile(payload),
    );
  },

  importStageFiles(files: readonly File[], profileId?: string): Promise<ImportStageResponseDto> {
    return withFallback(
      async () => {
        const form = new FormData();
        if (profileId) form.append('profile_id', profileId);
        for (const f of files) {
          form.append('file', f, f.name);
        }
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (cachedProjectId) headers['x-project-id'] = cachedProjectId;
        const csrf = getCsrfToken();
        if (csrf) headers['x-csrf-token'] = csrf;

        let response: Response;
        try {
          response = await fetch('/api/v1/imports/stage', {
            method: 'POST',
            credentials: 'include',
            headers,
            body: form,
          });
        } catch {
          throw new ApiClientError(0, 'NETWORK_UNREACHABLE', 'API server is unreachable');
        }
        const ct = response.headers.get('content-type') ?? '';
        if (!ct.includes('application/json')) {
          throw new ApiClientError(response.status, 'NON_JSON_RESPONSE', 'Static preview');
        }
        const json = (await response.json()) as Record<string, unknown>;
        if (!response.ok) {
          const errObj =
            json.error && typeof json.error === 'object'
              ? (json.error as { code?: string; message?: string; details?: unknown })
              : {};
          throw new ApiClientError(
            response.status,
            errObj.code ?? `HTTP_${response.status}`,
            errObj.message ?? 'بارگذاری فایل اکسل ناموفق بود.',
            errObj.details,
          );
        }
        return json as unknown as ImportStageResponseDto;
      },
      () => demoBackend.importStageFiles(files, profileId),
    );
  },

  importStageSynthetic(profileId?: string): Promise<ImportStageResponseDto> {
    return withFallback(
      () =>
        httpRequest<ImportStageResponseDto>('/api/v1/imports/stage-synthetic', {
          method: 'POST',
          body: profileId ? { profile_id: profileId } : {},
        }),
      () => demoBackend.importStageSynthetic(profileId),
    );
  },

  importListBatches(): Promise<{ batches: ImportBatch[] }> {
    return withFallback(
      () => httpRequest<{ batches: ImportBatch[] }>('/api/v1/imports/batches'),
      () => demoBackend.importListBatches(),
    );
  },

  importGetBatch(batchId: string): Promise<{ batch: ImportBatch }> {
    return withFallback(
      () =>
        httpRequest<{ batch: ImportBatch }>(
          `/api/v1/imports/batches/${encodeURIComponent(batchId)}`,
        ),
      () => demoBackend.importGetBatch(batchId),
    );
  },

  importGetBatchRows(
    batchId: string,
    opts?: {
      sheet?: string;
      severity?: string;
      issueCode?: string;
      search?: string;
      page?: number;
      page_size?: number;
    },
  ): Promise<ImportRowsResponseDto> {
    const params = new URLSearchParams();
    if (opts?.sheet && opts.sheet !== 'all') params.set('sheet', opts.sheet);
    if (opts?.severity && opts.severity !== 'all') params.set('severity', opts.severity);
    if (opts?.issueCode?.trim()) params.set('issueCode', opts.issueCode.trim());
    if (opts?.search?.trim()) params.set('search', opts.search.trim());
    if (opts?.page) params.set('page', String(opts.page));
    if (opts?.page_size) params.set('page_size', String(opts.page_size));
    const qs = params.toString();
    return withFallback(
      () =>
        httpRequest<ImportRowsResponseDto>(
          `/api/v1/imports/batches/${encodeURIComponent(batchId)}/rows${qs ? `?${qs}` : ''}`,
        ),
      () => demoBackend.importGetBatchRows(batchId, opts),
    );
  },

  importResolveIssue(
    batchId: string,
    issueId: string,
    payload: ImportResolutionInput,
  ): Promise<ResolveImportIssueResponseDto> {
    return withFallback(
      () =>
        httpRequest<ResolveImportIssueResponseDto>(
          `/api/v1/imports/batches/${encodeURIComponent(batchId)}/issues/${encodeURIComponent(issueId)}`,
          { method: 'PATCH', body: payload },
        ),
      () => demoBackend.importResolveIssue(batchId, issueId, payload),
    );
  },

  importBulkResolveIssues(
    batchId: string,
    payload: ImportBulkResolveInput,
  ): Promise<BulkResolveImportIssuesResponseDto> {
    return withFallback(
      () =>
        httpRequest<BulkResolveImportIssuesResponseDto>(
          `/api/v1/imports/batches/${encodeURIComponent(batchId)}/issues/bulk-resolve`,
          { method: 'POST', body: payload },
        ),
      () => demoBackend.importBulkResolveIssues(batchId, payload),
    );
  },

  importCommitBatch(batchId: string): Promise<ImportCommitResult> {
    return withFallback(
      () =>
        httpRequest<ImportCommitResult>(
          `/api/v1/imports/batches/${encodeURIComponent(batchId)}/commit`,
          { method: 'POST', body: {} },
        ),
      () => demoBackend.importCommitBatch(batchId),
    );
  },

  importListRecords<S extends ImportSheetType>(
    sheet: S,
    opts?: { search?: string; page?: number; page_size?: number },
  ): Promise<ImportRecordsResponseDto<S>> {
    const params = new URLSearchParams({ sheet });
    if (opts?.search?.trim()) params.set('search', opts.search.trim());
    if (opts?.page) params.set('page', String(opts.page));
    if (opts?.page_size) params.set('page_size', String(opts.page_size));
    return withFallback(
      () =>
        httpRequest<ImportRecordsResponseDto<S>>(`/api/v1/imports/records?${params.toString()}`),
      () => demoBackend.importListRecords(sheet, opts),
    );
  },

  importExportWorkbook(opts?: {
    includeFinancials?: boolean;
  }): Promise<ExportLegacyWorkbookResultDto> {
    return withFallback(
      async () => {
        const qs = opts?.includeFinancials === false ? '?include_financials=false' : '';
        const headers: Record<string, string> = {};
        if (cachedProjectId) headers['x-project-id'] = cachedProjectId;
        let response: Response;
        try {
          response = await fetch(`/api/v1/exports/legacy-workbook${qs}`, {
            method: 'GET',
            credentials: 'include',
            headers,
          });
        } catch {
          throw new ApiClientError(0, 'NETWORK_UNREACHABLE', 'API server is unreachable');
        }
        const ct = response.headers.get('content-type') ?? '';
        if (ct.includes('text/html')) {
          throw new ApiClientError(response.status, 'NON_JSON_RESPONSE', 'Static preview');
        }
        if (!response.ok) {
          throw new ApiClientError(
            response.status,
            `HTTP_${response.status}`,
            'خروجی اکسل ناموفق بود.',
          );
        }
        const blob = await response.blob();
        const disp = response.headers.get('content-disposition') ?? '';
        const fnMatch = /filename="([^"]+)"/i.exec(disp);
        const filename = fnMatch?.[1] ?? 'SAMAAN-legacy.xlsx';
        const financialsIncluded = response.headers.get('x-samaan-financials-included') === 'true';
        return { blob, filename, financials_included: financialsIncluded };
      },
      () => demoBackend.importExportWorkbook(opts),
    );
  },

  importListPdfLinks(): Promise<{ links: LegacyPdfAttachment[] }> {
    return withFallback(
      () => httpRequest<{ links: LegacyPdfAttachment[] }>('/api/v1/imports/pdf-links'),
      () => demoBackend.importListPdfLinks(),
    );
  },

  importMatchPdfFiles(
    files: readonly LegacyPdfFileInput[],
  ): Promise<{ candidates: LegacyPdfMatchCandidate[] }> {
    return withFallback(
      () =>
        httpRequest<{ candidates: LegacyPdfMatchCandidate[] }>('/api/v1/imports/pdf-links/match', {
          method: 'POST',
          body: { files },
        }),
      () => demoBackend.importMatchPdfFiles(files),
    );
  },

  importSavePdfLinks(
    links: readonly LegacyPdfMatchCandidate[],
  ): Promise<{ saved_count: number; links: LegacyPdfAttachment[] }> {
    return withFallback(
      () =>
        httpRequest<{ saved_count: number; links: LegacyPdfAttachment[] }>(
          '/api/v1/imports/pdf-links',
          { method: 'POST', body: { links } },
        ),
      () => demoBackend.importSavePdfLinks(links),
    );
  },

  importDeletePdfLink(
    linkId: string,
  ): Promise<{ deleted_id: string; links: LegacyPdfAttachment[] }> {
    return withFallback(
      () =>
        httpRequest<{ deleted_id: string; links: LegacyPdfAttachment[] }>(
          `/api/v1/imports/pdf-links/${encodeURIComponent(linkId)}`,
          { method: 'DELETE' },
        ),
      () => demoBackend.importDeletePdfLink(linkId),
    );
  },

  importClearProjectData(): Promise<ClearImportProjectDataResponseDto> {
    return withFallback(
      () =>
        httpRequest<ClearImportProjectDataResponseDto>('/api/v1/imports/project-data', {
          method: 'DELETE',
        }),
      () => demoBackend.importClearProjectData(),
    );
  },

  // --- Phase 3: Live Warehouse Operations ---
  opsGetSummary(): Promise<OpsSummaryDto> {
    return withFallback(
      () => httpRequest<OpsSummaryDto>('/api/v1/ops/summary'),
      () => demoBackend.opsGetSummary(),
    );
  },

  opsGetNextNumber(docType: OpsDocType, prefix?: string): Promise<OpsNextNumberDto> {
    const params = new URLSearchParams({ docType });
    if (prefix?.trim()) params.set('prefix', prefix.trim());
    return withFallback(
      () => httpRequest<OpsNextNumberDto>(`/api/v1/ops/next-number?${params.toString()}`),
      () => demoBackend.opsGetNextNumber(docType, prefix),
    );
  },

  opsListGuardPreEntries(): Promise<{ items: OpsGuardPreEntryDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsGuardPreEntryDto[] }>('/api/v1/ops/guard-pre-entries'),
      () => demoBackend.opsListGuardPreEntries(),
    );
  },

  opsCreateGuardPreEntry(input: CreateGuardPreEntryInput): Promise<OpsGuardPreEntryDto> {
    return withFallback(
      () =>
        httpRequest<OpsGuardPreEntryDto>('/api/v1/ops/guard-pre-entries', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateGuardPreEntry(input),
    );
  },

  opsUpdateGuardPreEntry(
    id: string,
    input: UpdateGuardPreEntryInput,
  ): Promise<OpsGuardPreEntryDto> {
    return withFallback(
      () =>
        httpRequest<OpsGuardPreEntryDto>(
          `/api/v1/ops/guard-pre-entries/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            body: input,
          },
        ),
      () => demoBackend.opsUpdateGuardPreEntry(id, input),
    );
  },

  opsConvertGuardPreEntryToAn(
    id: string,
    input: ConvertGuardPreEntryToAnInput,
  ): Promise<{
    idempotent: boolean;
    guard_pre_entry: OpsGuardPreEntryDto;
    arrival: OpsArrivalDto | null;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          guard_pre_entry: OpsGuardPreEntryDto;
          arrival: OpsArrivalDto | null;
        }>(`/api/v1/ops/guard-pre-entries/${encodeURIComponent(id)}/convert-to-an`, {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsConvertGuardPreEntryToAn(id, input),
    );
  },

  opsListTemporaryEntries(): Promise<{ items: OpsTemporaryEntryDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsTemporaryEntryDto[] }>('/api/v1/ops/temporary-entries'),
      () => demoBackend.opsListTemporaryEntries(),
    );
  },

  opsCreateTemporaryEntry(input: CreateTemporaryEntryInput): Promise<OpsTemporaryEntryDto> {
    return withFallback(
      () =>
        httpRequest<OpsTemporaryEntryDto>('/api/v1/ops/temporary-entries', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateTemporaryEntry(input),
    );
  },

  opsRecordTemporaryExit(id: string, input: RecordTempExitInput): Promise<OpsTemporaryEntryDto> {
    return withFallback(
      () =>
        httpRequest<OpsTemporaryEntryDto>(
          `/api/v1/ops/temporary-entries/${encodeURIComponent(id)}/exit`,
          { method: 'POST', body: input },
        ),
      () => demoBackend.opsRecordTemporaryExit(id, input),
    );
  },

  opsListArrivals(): Promise<{ items: OpsArrivalDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsArrivalDto[] }>('/api/v1/ops/arrivals'),
      () => demoBackend.opsListArrivals(),
    );
  },

  opsGetArrival(id: string): Promise<OpsArrivalDetailDto> {
    return withFallback(
      () => httpRequest<OpsArrivalDetailDto>(`/api/v1/ops/arrivals/${encodeURIComponent(id)}`),
      () => demoBackend.opsGetArrival(id),
    );
  },

  opsCreateArrival(input: CreateArrivalInput): Promise<OpsArrivalDetailDto> {
    return withFallback(
      () =>
        httpRequest<OpsArrivalDetailDto>('/api/v1/ops/arrivals', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateArrival(input),
    );
  },

  opsPostArrival(id: string): Promise<{
    idempotent: boolean;
    arrival: OpsArrivalDto;
    lines: OpsArrivalLineDto[];
    stock_moves_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          arrival: OpsArrivalDto;
          lines: OpsArrivalLineDto[];
          stock_moves_created: number;
        }>(`/api/v1/ops/arrivals/${encodeURIComponent(id)}/post`, { method: 'POST', body: {} }),
      () => demoBackend.opsPostArrival(id),
    );
  },

  opsReverseArrival(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; arrival: OpsArrivalDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; arrival: OpsArrivalDto; reversals_created: number }>(
          `/api/v1/ops/arrivals/${encodeURIComponent(id)}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.opsReverseArrival(id, reason),
    );
  },

  opsListOpis(): Promise<{ items: OpsOpiDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsOpiDto[] }>('/api/v1/ops/opi'),
      () => demoBackend.opsListOpis(),
    );
  },

  opsGetOpi(id: string): Promise<OpsOpiDetailDto> {
    return withFallback(
      () => httpRequest<OpsOpiDetailDto>(`/api/v1/ops/opi/${encodeURIComponent(id)}`),
      () => demoBackend.opsGetOpi(id),
    );
  },

  opsCreateOpi(input: CreateOpiInput): Promise<OpsOpiDetailDto> {
    return withFallback(
      () =>
        httpRequest<OpsOpiDetailDto>('/api/v1/ops/opi', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateOpi(input),
    );
  },

  opsPostOpi(id: string): Promise<{
    idempotent: boolean;
    opi: OpsOpiDto;
    linked_gcv: OpsGcvDto | null;
    stock_moves_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          opi: OpsOpiDto;
          linked_gcv: OpsGcvDto | null;
          stock_moves_created: number;
        }>(`/api/v1/ops/opi/${encodeURIComponent(id)}/post`, { method: 'POST', body: {} }),
      () => demoBackend.opsPostOpi(id),
    );
  },

  opsReverseOpi(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; opi: OpsOpiDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; opi: OpsOpiDto; reversals_created: number }>(
          `/api/v1/ops/opi/${encodeURIComponent(id)}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.opsReverseOpi(id, reason),
    );
  },

  opsListGcvs(): Promise<{ items: OpsGcvDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsGcvDto[] }>('/api/v1/ops/gcv'),
      () => demoBackend.opsListGcvs(),
    );
  },

  opsGetGcv(id: string): Promise<OpsGcvDetailDto> {
    return withFallback(
      () => httpRequest<OpsGcvDetailDto>(`/api/v1/ops/gcv/${encodeURIComponent(id)}`),
      () => demoBackend.opsGetGcv(id),
    );
  },

  opsCreateGcv(input: CreateGcvInput): Promise<OpsGcvDetailDto> {
    return withFallback(
      () =>
        httpRequest<OpsGcvDetailDto>('/api/v1/ops/gcv', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateGcv(input),
    );
  },

  opsPostGcv(
    id: string,
  ): Promise<{ idempotent: boolean; gcv: OpsGcvDto; stock_moves_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; gcv: OpsGcvDto; stock_moves_created: number }>(
          `/api/v1/ops/gcv/${encodeURIComponent(id)}/post`,
          { method: 'POST', body: {} },
        ),
      () => demoBackend.opsPostGcv(id),
    );
  },

  opsReverseGcv(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; gcv: OpsGcvDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; gcv: OpsGcvDto; reversals_created: number }>(
          `/api/v1/ops/gcv/${encodeURIComponent(id)}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.opsReverseGcv(id, reason),
    );
  },

  opsListMivs(): Promise<{ items: OpsMivDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsMivDto[] }>('/api/v1/ops/miv'),
      () => demoBackend.opsListMivs(),
    );
  },

  opsGetMiv(id: string): Promise<OpsMivDetailDto> {
    return withFallback(
      () => httpRequest<OpsMivDetailDto>(`/api/v1/ops/miv/${encodeURIComponent(id)}`),
      () => demoBackend.opsGetMiv(id),
    );
  },

  opsCreateMiv(input: CreateMivRequestInput): Promise<OpsMivDetailDto> {
    return withFallback(
      () =>
        httpRequest<OpsMivDetailDto>('/api/v1/ops/miv', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateMiv(input),
    );
  },

  opsCreateMivIssue(
    id: string,
    input: CreateMivIssueInput,
  ): Promise<{ issue: OpsMivIssueDto; miv_request: OpsMivDto; stock_moves_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ issue: OpsMivIssueDto; miv_request: OpsMivDto; stock_moves_created: number }>(
          `/api/v1/ops/miv/${encodeURIComponent(id)}/issues`,
          { method: 'POST', body: input },
        ),
      () => demoBackend.opsCreateMivIssue(id, input),
    );
  },

  opsCancelMiv(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; miv_request: OpsMivDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; miv_request: OpsMivDto; reversals_created: number }>(
          `/api/v1/ops/miv/${encodeURIComponent(id)}/cancel`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.opsCancelMiv(id, reason),
    );
  },

  opsListSmrs(): Promise<{ items: OpsSmrDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsSmrDto[] }>('/api/v1/ops/smr'),
      () => demoBackend.opsListSmrs(),
    );
  },

  opsGetSmr(id: string): Promise<OpsSmrDetailDto> {
    return withFallback(
      () => httpRequest<OpsSmrDetailDto>(`/api/v1/ops/smr/${encodeURIComponent(id)}`),
      () => demoBackend.opsGetSmr(id),
    );
  },

  opsCreateSmr(input: CreateSmrInput): Promise<OpsSmrDetailDto> {
    return withFallback(
      () =>
        httpRequest<OpsSmrDetailDto>('/api/v1/ops/smr', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateSmr(input),
    );
  },

  opsPostSmr(
    id: string,
  ): Promise<{ idempotent: boolean; smr: OpsSmrDto; stock_moves_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; smr: OpsSmrDto; stock_moves_created: number }>(
          `/api/v1/ops/smr/${encodeURIComponent(id)}/post`,
          { method: 'POST', body: {} },
        ),
      () => demoBackend.opsPostSmr(id),
    );
  },

  opsReverseSmr(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; smr: OpsSmrDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; smr: OpsSmrDto; reversals_created: number }>(
          `/api/v1/ops/smr/${encodeURIComponent(id)}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.opsReverseSmr(id, reason),
    );
  },

  opsCalculateBmr(filters: BmrFilterQuery = {}): Promise<OpsBmrCalculationDto> {
    const params = new URLSearchParams();
    if (filters.unit_code?.trim()) params.set('unit_code', filters.unit_code.trim());
    if (filters.contractor_name?.trim())
      params.set('contractor_name', filters.contractor_name.trim());
    if (filters.supplier_name?.trim()) params.set('supplier_name', filters.supplier_name.trim());
    if (filters.lot_id) params.set('lot_id', filters.lot_id);
    const qs = params.toString();
    return withFallback(
      () => httpRequest<OpsBmrCalculationDto>(`/api/v1/ops/bmr/calculate${qs ? `?${qs}` : ''}`),
      () => demoBackend.opsCalculateBmr(filters),
    );
  },

  opsListBmrs(): Promise<{ items: OpsBmrReportDto[] }> {
    return withFallback(
      () => httpRequest<{ items: OpsBmrReportDto[] }>('/api/v1/ops/bmr'),
      () => demoBackend.opsListBmrs(),
    );
  },

  opsCreateBmr(input: CreateBmrReportInput): Promise<OpsBmrReportDto> {
    return withFallback(
      () =>
        httpRequest<OpsBmrReportDto>('/api/v1/ops/bmr', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.opsCreateBmr(input),
    );
  },

  opsGetLotLedger(lotId: string): Promise<OpsLotLedgerDto> {
    return withFallback(
      () => httpRequest<OpsLotLedgerDto>(`/api/v1/ops/lots/${encodeURIComponent(lotId)}/ledger`),
      () => demoBackend.opsGetLotLedger(lotId),
    );
  },

  // --- Phase 4: Control, Discrepancies, Inventory Count, Procurement & Sync ---
  controlSummary(): Promise<ControlSummaryDto> {
    return withFallback(
      () => httpRequest<ControlSummaryDto>('/api/v1/control/summary'),
      () => demoBackend.controlSummary(),
    );
  },

  controlNextNumber(docType: ControlDocType, prefix?: string): Promise<ControlNextNumberDto> {
    const params = new URLSearchParams({ docType });
    if (prefix?.trim()) params.set('prefix', prefix.trim());
    return withFallback(
      () => httpRequest<ControlNextNumberDto>(`/api/v1/control/next-number?${params.toString()}`),
      () => demoBackend.controlNextNumber(docType, prefix),
    );
  },

  controlListMers(): Promise<{ items: ControlMerDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlMerDto[] }>('/api/v1/control/mer'),
      () => demoBackend.controlListMers(),
    );
  },

  controlGetMer(id: string): Promise<ControlMerDetailDto> {
    return withFallback(
      () => httpRequest<ControlMerDetailDto>(`/api/v1/control/mer/${encodeURIComponent(id)}`),
      () => demoBackend.controlGetMer(id),
    );
  },

  controlCreateMer(input: CreateMerInput): Promise<ControlMerDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlMerDetailDto>('/api/v1/control/mer', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateMer(input),
    );
  },

  controlResolveMer(
    id: string,
    input: ResolveMerInput,
  ): Promise<{
    idempotent: boolean;
    header: ControlMerDto;
    lines: ControlMerLineDto[];
    stock_moves_created: number;
    obligations_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          header: ControlMerDto;
          lines: ControlMerLineDto[];
          stock_moves_created: number;
          obligations_created: number;
        }>(`/api/v1/control/mer/${encodeURIComponent(id)}/resolve`, {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlResolveMer(id, input),
    );
  },

  controlReverseMer(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; header: ControlMerDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; header: ControlMerDto; reversals_created: number }>(
          `/api/v1/control/mer/${encodeURIComponent(id)}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.controlReverseMer(id, reason),
    );
  },

  controlListDaors(): Promise<{ items: ControlDaorDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlDaorDto[] }>('/api/v1/control/daor'),
      () => demoBackend.controlListDaors(),
    );
  },

  controlGetDaor(id: string): Promise<ControlDaorDetailDto> {
    return withFallback(
      () => httpRequest<ControlDaorDetailDto>(`/api/v1/control/daor/${encodeURIComponent(id)}`),
      () => demoBackend.controlGetDaor(id),
    );
  },

  controlCreateDaor(
    input: CreateDaorInput,
  ): Promise<ControlDaorDetailDto & { stock_moves_created: number }> {
    return withFallback(
      () =>
        httpRequest<ControlDaorDetailDto & { stock_moves_created: number }>(
          '/api/v1/control/daor',
          {
            method: 'POST',
            body: input,
          },
        ),
      () => demoBackend.controlCreateDaor(input),
    );
  },

  controlUpdateDaorInsurance(id: string, input: UpdateDaorInsuranceInput): Promise<ControlDaorDto> {
    return withFallback(
      () =>
        httpRequest<ControlDaorDto>(`/api/v1/control/daor/${encodeURIComponent(id)}/insurance`, {
          method: 'PATCH',
          body: input,
        }),
      () => demoBackend.controlUpdateDaorInsurance(id, input),
    );
  },

  controlResolveDaor(
    id: string,
    input: ResolveDaorInput,
  ): Promise<{
    idempotent: boolean;
    header: ControlDaorDto;
    lines: ControlDaorLineDto[];
    stock_moves_created: number;
    obligations_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          header: ControlDaorDto;
          lines: ControlDaorLineDto[];
          stock_moves_created: number;
          obligations_created: number;
        }>(`/api/v1/control/daor/${encodeURIComponent(id)}/resolve`, {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlResolveDaor(id, input),
    );
  },

  controlReverseDaor(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; header: ControlDaorDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; header: ControlDaorDto; reversals_created: number }>(
          `/api/v1/control/daor/${encodeURIComponent(id)}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.controlReverseDaor(id, reason),
    );
  },

  controlListMnfs(): Promise<{ items: ControlMnfDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlMnfDto[] }>('/api/v1/control/mnf'),
      () => demoBackend.controlListMnfs(),
    );
  },

  controlGetMnf(id: string): Promise<ControlMnfDetailDto> {
    return withFallback(
      () => httpRequest<ControlMnfDetailDto>(`/api/v1/control/mnf/${encodeURIComponent(id)}`),
      () => demoBackend.controlGetMnf(id),
    );
  },

  controlCreateMnf(input: CreateMnfInput): Promise<ControlMnfDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlMnfDetailDto>('/api/v1/control/mnf', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateMnf(input),
    );
  },

  controlUpdateMnfStatus(id: string, input: UpdateMnfStatusInput): Promise<ControlMnfDto> {
    return withFallback(
      () =>
        httpRequest<ControlMnfDto>(`/api/v1/control/mnf/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          body: input,
        }),
      () => demoBackend.controlUpdateMnfStatus(id, input),
    );
  },

  controlListUnidentified(): Promise<{ items: ControlUnidentifiedDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlUnidentifiedDto[] }>('/api/v1/control/unidentified'),
      () => demoBackend.controlListUnidentified(),
    );
  },

  controlCreateUnidentified(input: CreateUnidentifiedInput): Promise<ControlUnidentifiedDto> {
    return withFallback(
      () =>
        httpRequest<ControlUnidentifiedDto>('/api/v1/control/unidentified', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateUnidentified(input),
    );
  },

  controlUpdateUnidentified(
    id: string,
    input: UpdateUnidentifiedInput,
  ): Promise<ControlUnidentifiedDto> {
    return withFallback(
      () =>
        httpRequest<ControlUnidentifiedDto>(
          `/api/v1/control/unidentified/${encodeURIComponent(id)}`,
          { method: 'PATCH', body: input },
        ),
      () => demoBackend.controlUpdateUnidentified(id, input),
    );
  },

  controlListReps(): Promise<{ items: ControlRepDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlRepDto[] }>('/api/v1/control/rep'),
      () => demoBackend.controlListReps(),
    );
  },

  controlGetRep(id: string): Promise<ControlRepDetailDto> {
    return withFallback(
      () => httpRequest<ControlRepDetailDto>(`/api/v1/control/rep/${encodeURIComponent(id)}`),
      () => demoBackend.controlGetRep(id),
    );
  },

  controlCreateRep(input: CreateRepInput): Promise<ControlRepDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlRepDetailDto>('/api/v1/control/rep', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateRep(input),
    );
  },

  controlPostRep(id: string): Promise<{
    idempotent: boolean;
    header: ControlRepDto;
    stock_moves_created: number;
    obligations_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          header: ControlRepDto;
          stock_moves_created: number;
          obligations_created: number;
        }>(`/api/v1/control/rep/${encodeURIComponent(id)}/post`, { method: 'POST', body: {} }),
      () => demoBackend.controlPostRep(id),
    );
  },

  controlReverseRep(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; header: ControlRepDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{ idempotent: boolean; header: ControlRepDto; reversals_created: number }>(
          `/api/v1/control/rep/${encodeURIComponent(id)}/reverse`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.controlReverseRep(id, reason),
    );
  },

  controlListResupplyObligations(): Promise<{ items: ControlResupplyObligationDto[] }> {
    return withFallback(
      () =>
        httpRequest<{ items: ControlResupplyObligationDto[] }>(
          '/api/v1/control/resupply-obligations',
        ),
      () => demoBackend.controlListResupplyObligations(),
    );
  },

  controlGetResupplyObligation(id: string): Promise<ControlResupplyObligationDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlResupplyObligationDetailDto>(
          `/api/v1/control/resupply-obligations/${encodeURIComponent(id)}`,
        ),
      () => demoBackend.controlGetResupplyObligation(id),
    );
  },

  controlCreateResupplyObligation(
    input: CreateResupplyObligationInput,
  ): Promise<ControlResupplyObligationDto> {
    return withFallback(
      () =>
        httpRequest<ControlResupplyObligationDto>('/api/v1/control/resupply-obligations', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateResupplyObligation(input),
    );
  },

  controlRecordResupplyReceipt(
    id: string,
    input: RecordResupplyReceiptInput,
  ): Promise<{
    obligation: ControlResupplyObligationDto;
    receipt: ControlResupplyReceiptDto;
    stock_moves_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          obligation: ControlResupplyObligationDto;
          receipt: ControlResupplyReceiptDto;
          stock_moves_created: number;
        }>(`/api/v1/control/resupply-obligations/${encodeURIComponent(id)}/receipts`, {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlRecordResupplyReceipt(id, input),
    );
  },

  controlListLocationMoves(): Promise<{ items: ControlLocationMoveDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlLocationMoveDto[] }>('/api/v1/control/location-moves'),
      () => demoBackend.controlListLocationMoves(),
    );
  },

  controlGetLocationMove(id: string): Promise<ControlLocationMoveDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlLocationMoveDetailDto>(
          `/api/v1/control/location-moves/${encodeURIComponent(id)}`,
        ),
      () => demoBackend.controlGetLocationMove(id),
    );
  },

  controlCreateLocationMove(input: CreateLocationMoveInput): Promise<ControlLocationMoveDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlLocationMoveDetailDto>('/api/v1/control/location-moves', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateLocationMove(input),
    );
  },

  controlPostLocationMove(id: string): Promise<{
    idempotent: boolean;
    header: ControlLocationMoveDto;
    stock_moves_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          header: ControlLocationMoveDto;
          stock_moves_created: number;
        }>(`/api/v1/control/location-moves/${encodeURIComponent(id)}/post`, {
          method: 'POST',
          body: {},
        }),
      () => demoBackend.controlPostLocationMove(id),
    );
  },

  controlReverseLocationMove(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; header: ControlLocationMoveDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          header: ControlLocationMoveDto;
          reversals_created: number;
        }>(`/api/v1/control/location-moves/${encodeURIComponent(id)}/reverse`, {
          method: 'POST',
          body: { reason },
        }),
      () => demoBackend.controlReverseLocationMove(id, reason),
    );
  },

  controlListStockCounts(): Promise<{ items: ControlStockCountDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlStockCountDto[] }>('/api/v1/control/stock-counts'),
      () => demoBackend.controlListStockCounts(),
    );
  },

  controlGetStockCount(id: string): Promise<ControlStockCountDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlStockCountDetailDto>(
          `/api/v1/control/stock-counts/${encodeURIComponent(id)}`,
        ),
      () => demoBackend.controlGetStockCount(id),
    );
  },

  controlCreateStockCount(input: CreateStockCountInput): Promise<ControlStockCountDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlStockCountDetailDto>('/api/v1/control/stock-counts', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateStockCount(input),
    );
  },

  controlApproveStockCount(
    id: string,
    approvalNotes?: string,
  ): Promise<{
    idempotent: boolean;
    header: ControlStockCountDto;
    stock_moves_created: number;
  }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          header: ControlStockCountDto;
          stock_moves_created: number;
        }>(`/api/v1/control/stock-counts/${encodeURIComponent(id)}/approve`, {
          method: 'POST',
          body: { approval_notes: approvalNotes },
        }),
      () => demoBackend.controlApproveStockCount(id, approvalNotes),
    );
  },

  controlRejectStockCount(id: string, reason: string): Promise<ControlStockCountDto> {
    return withFallback(
      () =>
        httpRequest<ControlStockCountDto>(
          `/api/v1/control/stock-counts/${encodeURIComponent(id)}/reject`,
          { method: 'POST', body: { reason } },
        ),
      () => demoBackend.controlRejectStockCount(id, reason),
    );
  },

  controlReverseStockCount(
    id: string,
    reason?: string,
  ): Promise<{ idempotent: boolean; header: ControlStockCountDto; reversals_created: number }> {
    return withFallback(
      () =>
        httpRequest<{
          idempotent: boolean;
          header: ControlStockCountDto;
          reversals_created: number;
        }>(`/api/v1/control/stock-counts/${encodeURIComponent(id)}/reverse`, {
          method: 'POST',
          body: { reason },
        }),
      () => demoBackend.controlReverseStockCount(id, reason),
    );
  },

  controlListPurchaseRequests(): Promise<{
    financials_redacted: boolean;
    items: ControlPurchaseRequestDto[];
  }> {
    return withFallback(
      () =>
        httpRequest<{ financials_redacted: boolean; items: ControlPurchaseRequestDto[] }>(
          '/api/v1/control/purchase-requests',
        ),
      () => demoBackend.controlListPurchaseRequests(),
    );
  },

  controlGetPurchaseRequest(id: string): Promise<ControlPurchaseRequestDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlPurchaseRequestDetailDto>(
          `/api/v1/control/purchase-requests/${encodeURIComponent(id)}`,
        ),
      () => demoBackend.controlGetPurchaseRequest(id),
    );
  },

  controlCreatePurchaseRequest(
    input: CreatePurchaseRequestInput,
  ): Promise<ControlPurchaseRequestDetailDto> {
    return withFallback(
      () =>
        httpRequest<ControlPurchaseRequestDetailDto>('/api/v1/control/purchase-requests', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreatePurchaseRequest(input),
    );
  },

  controlUpdatePurchaseRequestStatus(
    id: string,
    input: UpdatePurchaseRequestStatusInput,
  ): Promise<ControlPurchaseRequestDto> {
    return withFallback(
      () =>
        httpRequest<ControlPurchaseRequestDto>(
          `/api/v1/control/purchase-requests/${encodeURIComponent(id)}/status`,
          { method: 'PATCH', body: input },
        ),
      () => demoBackend.controlUpdatePurchaseRequestStatus(id, input),
    );
  },

  controlListMrs(): Promise<{ items: ControlMrDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlMrDto[] }>('/api/v1/control/mr'),
      () => demoBackend.controlListMrs(),
    );
  },

  controlCreateMr(input: CreateMrInput): Promise<ControlMrDto> {
    return withFallback(
      () =>
        httpRequest<ControlMrDto>('/api/v1/control/mr', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateMr(input),
    );
  },

  controlUpdateMrStatus(id: string, input: UpdateMrStatusInput): Promise<ControlMrDto> {
    return withFallback(
      () =>
        httpRequest<ControlMrDto>(`/api/v1/control/mr/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          body: input,
        }),
      () => demoBackend.controlUpdateMrStatus(id, input),
    );
  },

  controlListLiquidity(): Promise<{ items: ControlLiquidityDto[] }> {
    return withFallback(
      () => httpRequest<{ items: ControlLiquidityDto[] }>('/api/v1/control/liquidity'),
      () => demoBackend.controlListLiquidity(),
    );
  },

  controlCreateLiquidity(input: CreateLiquidityInput): Promise<ControlLiquidityDto> {
    return withFallback(
      () =>
        httpRequest<ControlLiquidityDto>('/api/v1/control/liquidity', {
          method: 'POST',
          body: input,
        }),
      () => demoBackend.controlCreateLiquidity(input),
    );
  },

  controlUpdateLiquidity(id: string, input: UpdateLiquidityInput): Promise<ControlLiquidityDto> {
    return withFallback(
      () =>
        httpRequest<ControlLiquidityDto>(`/api/v1/control/liquidity/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: input,
        }),
      () => demoBackend.controlUpdateLiquidity(id, input),
    );
  },

  syncPull(since = 0, limit = 200): Promise<SyncPullResponseDto> {
    const params = new URLSearchParams({
      since: String(Math.max(0, Math.floor(since))),
      limit: String(Math.min(Math.max(limit, 1), 1000)),
    });
    return withFallback(
      () => httpRequest<SyncPullResponseDto>(`/api/v1/sync/pull?${params.toString()}`),
      () => demoBackend.syncPull(since, limit),
    );
  },

  syncSendCommands(batch: CommandBatch): Promise<SyncCommandBatchResponseDto> {
    return withFallback(
      () =>
        httpRequest<SyncCommandBatchResponseDto>('/api/v1/commands', {
          method: 'POST',
          body: batch,
        }),
      () => demoBackend.syncSendCommands(batch),
    );
  },
};
