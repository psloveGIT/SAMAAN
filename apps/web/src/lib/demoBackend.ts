import {
  type AuthEventType,
  type BmrFilterQuery,
  type CommandBatch,
  type ControlDocType,
  type ConvertGuardPreEntryToAnInput,
  type CreateArrivalInput,
  type CreateBmrReportInput,
  type CreateDaorInput,
  type CreateGcvInput,
  type CreateGuardPreEntryInput,
  type CreateImportMappingProfileInput,
  type CreateLiquidityInput,
  type CreateLocationMoveInput,
  type CreateMerInput,
  type CreateMivIssueInput,
  type CreateMivRequestInput,
  type CreateMnfInput,
  type CreateMrInput,
  type CreateOpiInput,
  type CreatePurchaseRequestInput,
  type CreateRepInput,
  type CreateResupplyObligationInput,
  type CreateSmrInput,
  type CreateStockCountInput,
  type CreateTemporaryEntryInput,
  type CreateUnidentifiedInput,
  canViewFinancials,
  DEFAULT_TRUSTED_EMAIL_DOMAINS,
  decideSessionAdmission,
  effectiveSessionLimit,
  evaluatePasswordStrength,
  getEffectivePermissions,
  type ImportBulkResolveInput,
  type ImportResolutionInput,
  type ImportSheetType,
  isAllowedEmailDomain,
  isDisposableEmail,
  isTrustedEmail,
  isValidStrictEmail,
  type LegacyPdfFileInput,
  type LegacyPdfMatchCandidate,
  type MapnaStorageClass,
  matchesSearch,
  normalizeCode,
  normalizeDevicePin,
  normalizeIranMobile,
  normalizeOtpCode,
  type OpsDocType,
  type PartyRole,
  ProjectPermissionOverridesSchema,
  type ProjectStatus,
  type RecordResupplyReceiptInput,
  type RecordTempExitInput,
  type RegistrationMode,
  type ResolveDaorInput,
  type ResolveMerInput,
  type Role,
  resolveFeatureFlags,
  type SelfRequestableRole,
  STANDARD_PLANT_UNITS,
  STANDARD_WAREHOUSE_ZONES,
  toLatinDigits,
  toPersianDigits,
  type UpdateDaorInsuranceInput,
  type UpdateGuardPreEntryInput,
  type UpdateLiquidityInput,
  type UpdateMnfStatusInput,
  type UpdateMrStatusInput,
  type UpdatePurchaseRequestStatusInput,
  type UpdateUnidentifiedInput,
  type UserStatus,
  uuidv7,
  type WarehouseType,
} from '@samaan/shared';
import {
  type AdminProjectDto,
  type AdminUserDto,
  ApiClientError,
  type AuditLogDto,
  type CaptchaResponseDto,
  type InviteListItemDto,
  type LocationDto,
  type LoginResponseDto,
  type MeResponseDto,
  type OrganizationDto,
  type OtpVerifyResponseDto,
  type PartyDto,
  type PublicProjectOptionDto,
  type QuickDemoAccountKey,
  type RegisterResponseDto,
  type SafeUserDto,
  type SessionProbeResponseDto,
  type SessionSummaryDto,
  type TenancyContextDto,
  type UnitDto,
  type UserMembershipDto,
  type WarehouseDto,
} from './apiTypes';
import { type DemoControlContext, demoControl } from './demoControl';
import { type DemoImportContext, demoImports } from './demoImports';
import { type DemoOpsContext, demoOperations } from './demoOperations';

const DEMO_DB_STORAGE_KEY = 'samaan.demo.db.v1';
const DEMO_SESSION_STORAGE_KEY = 'samaan.demo.session.v1';

interface DemoUserRecord extends SafeUserDto {
  password: string;
  pin?: string | null;
  pin_expires_at?: string | null;
  pin_failed_attempts?: number;
  pin_locked_until?: string | null;
  passkeys: Array<{ id: string; device_id: string; device_label: string; created_at: string }>;
}

interface DemoProjectRecord {
  id: string;
  organization_id: string;
  code: string;
  name_fa: string;
  name_en: string;
  status: ProjectStatus;
  registration_mode: RegistrationMode;
  trusted_email_domains: string[];
  feature_flags: Record<string, boolean>;
  settings: Record<string, unknown>;
}

interface DemoMembershipRecord {
  id: string;
  user_id: string;
  project_id: string;
  role: Role;
  status: 'pending' | 'active' | 'rejected' | 'suspended' | 'expired';
  expires_at: string | null;
}

interface DemoSessionRecord {
  id: string;
  token: string;
  csrf_token: string;
  user_id: string;
  active_project_id: string | null;
  device_id: string;
  device_label: string | null;
  ip_address: string;
  user_agent: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
}

interface DemoInviteRecord {
  id: string;
  code: string;
  code_prefix: string;
  project_id: string;
  role: SelfRequestableRole;
  max_uses: number;
  uses: number;
  expires_at: string;
  auto_approve: boolean;
  note: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface DemoOtpRecord {
  target: string;
  purpose: 'registration' | 'password_reset' | 'verify_contact';
  code: string;
  user_id: string | null;
  expires_at: string;
  consumed: boolean;
}

interface DemoResetCodeRecord {
  user_id: string;
  code: string;
  expires_at: string;
  consumed: boolean;
}

interface DemoCaptchaRecord {
  id: string;
  answer: string;
  expires_at: string;
  consumed: boolean;
}

interface DemoDatabaseState {
  organizations: OrganizationDto[];
  projects: DemoProjectRecord[];
  units: Array<UnitDto & { project_id: string; deleted?: boolean }>;
  warehouses: Array<WarehouseDto & { project_id: string; deleted?: boolean }>;
  locations: Array<LocationDto & { project_id: string; deleted?: boolean }>;
  parties: Array<PartyDto & { project_id: string }>;
  users: DemoUserRecord[];
  memberships: DemoMembershipRecord[];
  sessions: DemoSessionRecord[];
  invites: DemoInviteRecord[];
  otps: DemoOtpRecord[];
  reset_codes: DemoResetCodeRecord[];
  captchas: DemoCaptchaRecord[];
  audit_logs: AuditLogDto[];
}

export const DEMO_QUICK_CREDENTIALS: Record<
  QuickDemoAccountKey,
  { identifier: string; password: string; defaultPin?: string }
> = {
  owner: {
    identifier: 'arash@mapnagroup.com',
    password: 'SamaanOwner#1405',
    defaultPin: '1234',
  },
  storekeeper: {
    identifier: 'reza.storekeeper@mapnagroup.com',
    password: 'SamaanStore#1405',
  },
  viewer: {
    identifier: 'contractor.demo@iran.ir',
    password: 'SamaanGuest#1405',
  },
};

const SEED_IDS = {
  orgMd1: '0194b1a0-0000-7000-8000-000000000001',
  projNk: '0194b1a0-0000-7000-8000-000000000010',
  userOwner: '0194b1a0-0000-7000-8000-000000000101',
  userStorekeeper: '0194b1a0-0000-7000-8000-000000000102',
  userContractor: '0194b1a0-0000-7000-8000-000000000103',
  userPending: '0194b1a0-0000-7000-8000-000000000104',
} as const;

function createSeedDatabase(): DemoDatabaseState {
  const nowIso = new Date().toISOString();
  const pinExpIso = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  const whMap: Record<string, string> = {};
  const warehouses = STANDARD_WAREHOUSE_ZONES.map((z, idx) => {
    const id = `0194b1a0-0000-7000-8000-00000000030${idx + 1}`;
    whMap[z.code] = id;
    return {
      id,
      project_id: SEED_IDS.projNk,
      code: z.code,
      name_fa: z.name_fa,
      name_en: z.name_en,
      type: z.type as WarehouseType,
    };
  });

  const locSpecs: ReadonlyArray<{
    wh: string;
    code: string;
    level: string;
    mapna: MapnaStorageClass;
    notes: string;
  }> = [
    {
      wh: 'W1',
      code: 'W1-A1',
      level: 'Rack A / Level 1',
      mapna: 'C',
      notes: 'Electrical & Instrumentation',
    },
    {
      wh: 'W1',
      code: 'W1-B4',
      level: 'Rack B / Level 4',
      mapna: 'C',
      notes: 'Mechanical Valves & Fittings',
    },
    {
      wh: 'S/SS',
      code: 'S/SS-01',
      level: 'Main Covered Shed',
      mapna: 'B',
      notes: 'Piping Spools & Pallets',
    },
    {
      wh: 'S/SS',
      code: 'S/SS-CHEM',
      level: 'Paint & Chemical Room',
      mapna: 'D',
      notes: 'Controlled Paint & Chemicals',
    },
    {
      wh: 'CR',
      code: 'CR-01',
      level: 'Climate Room 1',
      mapna: 'D',
      notes: 'Turbine Control Boards',
    },
    {
      wh: 'YD1',
      code: 'YD1-N1',
      level: 'North Open Yard',
      mapna: 'A',
      notes: 'Heavy Steel Structures',
    },
  ];

  const locations = locSpecs.map((l, idx) => ({
    id: `0194b1a0-0000-7000-8000-00000000040${idx + 1}`,
    project_id: SEED_IDS.projNk,
    warehouse_id: whMap[l.wh] ?? warehouses[0]?.id ?? '',
    parent_id: null,
    code: l.code,
    level_label: l.level,
    storage_class_mapna: l.mapna,
    capacity_notes: l.notes,
    active: true,
  }));

  const units = STANDARD_PLANT_UNITS.map((u, idx) => ({
    id: `0194b1a0-0000-7000-8000-00000000020${idx + 1}`,
    project_id: SEED_IDS.projNk,
    code: u.code,
    name_fa: u.name_fa,
    name_en: u.name_en,
    sort_order: u.sort_order,
  }));

  const parties: Array<PartyDto & { project_id: string }> = [
    {
      id: '0194b1a0-0000-7000-8000-000000000501',
      project_id: SEED_IDS.projNk,
      short_code: 'NK-CLIENT',
      name_fa: 'کارفرمای نیروگاه سیکل ترکیبی نکا (آزمایشی)',
      name_en: 'Neka CCPP Client (Synthetic)',
      roles: ['client', 'operator'] as PartyRole[],
    },
    {
      id: '0194b1a0-0000-7000-8000-000000000502',
      project_id: SEED_IDS.projNk,
      short_code: 'MOSHANIR',
      name_fa: 'دستگاه نظارت مشانیر (آزمایشی)',
      name_en: 'Moshanir Supervision (Synthetic)',
      roles: ['consultant'] as PartyRole[],
    },
    {
      id: '0194b1a0-0000-7000-8000-000000000503',
      project_id: SEED_IDS.projNk,
      short_code: 'MAPNA-TURBINE',
      name_fa: 'گروه ساخت توربین مپنا (آزمایشی)',
      name_en: 'MAPNA Turbine Manufacturing (Synthetic)',
      roles: ['manufacturer', 'supplier'] as PartyRole[],
    },
    {
      id: '0194b1a0-0000-7000-8000-000000000504',
      project_id: SEED_IDS.projNk,
      short_code: 'ERECT-DEMO',
      name_fa: 'پیمانکار نصب سازه و مکانیک (آزمایشی)',
      name_en: 'Synthetic Erection Contractor',
      roles: ['erection_contractor'] as PartyRole[],
    },
  ];

  const users: DemoUserRecord[] = [
    {
      id: SEED_IDS.userOwner,
      full_name_fa: 'آرش ذوقی',
      full_name_en: 'Arash Zoghi',
      mobile: '09120000001',
      email: 'arash@mapnagroup.com',
      username: 'arash.zoghi',
      job_title: 'Equipment Warehouse Specialist (Owner)',
      organization_text: 'MAPNA MD1',
      status: 'active',
      is_owner: true,
      allow_multi_session: false,
      max_active_sessions: 1,
      trusted_email_badge: true,
      must_change_password: false,
      deactivated_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      password: DEMO_QUICK_CREDENTIALS.owner.password,
      pin: '1234',
      pin_expires_at: pinExpIso,
      passkeys: [],
    },
    {
      id: SEED_IDS.userStorekeeper,
      full_name_fa: 'رضا کریمی (آزمایشی)',
      full_name_en: 'Reza Karimi (Demo)',
      mobile: '09120000002',
      email: 'reza.storekeeper@mapnagroup.com',
      username: 'reza.storekeeper',
      job_title: 'Site Storekeeper',
      organization_text: 'MAPNA MD1',
      status: 'active',
      is_owner: false,
      allow_multi_session: false,
      max_active_sessions: 1,
      trusted_email_badge: true,
      must_change_password: false,
      deactivated_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      password: DEMO_QUICK_CREDENTIALS.storekeeper.password,
      pin: null,
      pin_expires_at: null,
      passkeys: [],
    },
    {
      id: SEED_IDS.userContractor,
      full_name_fa: 'مهدی رضایی (پیمانکار آزمایشی)',
      full_name_en: 'Mehdi Rezaei (Demo Contractor)',
      mobile: '09120000003',
      email: 'contractor.demo@iran.ir',
      username: 'contractor.demo',
      job_title: 'Contractor Representative',
      organization_text: 'Synthetic Erection Co.',
      status: 'active',
      is_owner: false,
      allow_multi_session: false,
      max_active_sessions: 1,
      trusted_email_badge: false,
      must_change_password: false,
      deactivated_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      password: DEMO_QUICK_CREDENTIALS.viewer.password,
      pin: null,
      pin_expires_at: null,
      passkeys: [],
    },
    {
      id: SEED_IDS.userPending,
      full_name_fa: 'سارا محمدی (آزمایشی)',
      full_name_en: 'Sara Mohammadi (Demo)',
      mobile: '09120000004',
      email: 'sara.pending@mapnagroup.com',
      username: 'sara.pending',
      job_title: 'Material Control Specialist',
      organization_text: 'MAPNA MD1',
      status: 'pending_approval',
      is_owner: false,
      allow_multi_session: false,
      max_active_sessions: 1,
      trusted_email_badge: true,
      must_change_password: false,
      deactivated_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      password: 'SamaanWait#1405',
      pin: null,
      pin_expires_at: null,
      passkeys: [],
    },
  ];

  const memberships: DemoMembershipRecord[] = [
    {
      id: '0194b1a0-0000-7000-8000-000000000601',
      user_id: SEED_IDS.userOwner,
      project_id: SEED_IDS.projNk,
      role: 'owner',
      status: 'active',
      expires_at: null,
    },
    {
      id: '0194b1a0-0000-7000-8000-000000000602',
      user_id: SEED_IDS.userStorekeeper,
      project_id: SEED_IDS.projNk,
      role: 'storekeeper',
      status: 'active',
      expires_at: null,
    },
    {
      id: '0194b1a0-0000-7000-8000-000000000603',
      user_id: SEED_IDS.userContractor,
      project_id: SEED_IDS.projNk,
      role: 'viewer',
      status: 'active',
      expires_at: null,
    },
    {
      id: '0194b1a0-0000-7000-8000-000000000604',
      user_id: SEED_IDS.userPending,
      project_id: SEED_IDS.projNk,
      role: 'specialist',
      status: 'pending',
      expires_at: null,
    },
  ];

  const initialAudit: AuditLogDto[] = [
    {
      id: uuidv7(),
      event_type: 'register_submitted',
      actor_user_id: SEED_IDS.userPending,
      target_user_id: SEED_IDS.userPending,
      project_id: SEED_IDS.projNk,
      session_id: null,
      device_id: 'demo-seed-browser',
      ip_address: '127.0.0.1',
      user_agent: 'SAMAAN Demo Seed',
      success: true,
      reason: null,
      metadata: { requested_role: 'specialist', trusted_email_badge: true },
      created_at: nowIso,
    },
  ];

  return {
    organizations: [
      {
        id: SEED_IDS.orgMd1,
        code: 'MD1',
        name_fa: 'مپنا توسعه یک',
        name_en: 'MAPNA Development 1',
      },
    ],
    projects: [
      {
        id: SEED_IDS.projNk,
        organization_id: SEED_IDS.orgMd1,
        code: 'NK',
        name_fa: 'نیروگاه سیکل ترکیبی نکا',
        name_en: 'Neka Combined Cycle Power Plant',
        status: 'active',
        registration_mode: 'open_with_approval',
        trusted_email_domains: [...DEFAULT_TRUSTED_EMAIL_DOMAINS],
        feature_flags: resolveFeatureFlags('standard'),
        settings: { default_currency: 'IRR', timezone: 'Asia/Tehran' },
      },
    ],
    units,
    warehouses,
    locations,
    parties,
    users,
    memberships,
    sessions: [],
    invites: [],
    otps: [],
    reset_codes: [],
    captchas: [],
    audit_logs: initialAudit,
  };
}

function loadDb(): DemoDatabaseState {
  if (typeof window === 'undefined') {
    return createSeedDatabase();
  }
  try {
    const raw = window.localStorage.getItem(DEMO_DB_STORAGE_KEY);
    if (!raw) {
      const fresh = createSeedDatabase();
      window.localStorage.setItem(DEMO_DB_STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const parsed = JSON.parse(raw) as DemoDatabaseState;
    if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.projects)) {
      const fresh = createSeedDatabase();
      window.localStorage.setItem(DEMO_DB_STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    // Migrate older cached demo seed labels cleanly
    for (const o of parsed.organizations) {
      if (o.code === 'MD1' && o.name_fa === 'مپنا توسعه یک (MD1)') {
        o.name_fa = 'مپنا توسعه یک';
        o.name_en = 'MAPNA Development 1';
      }
    }
    for (const p of parsed.projects) {
      if (p.code === 'NK' && p.name_fa === 'نیروگاه سیکل ترکیبی نکا (NK)') {
        p.name_fa = 'نیروگاه سیکل ترکیبی نکا';
        p.name_en = 'Neka Combined Cycle Power Plant';
      }
    }
    for (const u of parsed.users) {
      if (u.email === 'contractor.demo@example-contractor.ir') {
        u.email = 'contractor.demo@iran.ir';
      }
    }
    if (Array.isArray(parsed.parties)) {
      for (const party of parsed.parties) {
        if (party.short_code === 'TUGA') {
          party.short_code = 'MAPNA-TURBINE';
          party.name_fa = 'گروه ساخت توربین مپنا (آزمایشی)';
          party.name_en = 'MAPNA Turbine Manufacturing (Synthetic)';
        }
      }
    }
    if (Array.isArray(parsed.locations)) {
      for (const loc of parsed.locations as unknown as Array<Record<string, unknown>>) {
        delete loc.storage_class_tuga;
      }
    }
    return parsed;
  } catch {
    return createSeedDatabase();
  }
}

function saveDb(db: DemoDatabaseState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_DB_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota issues in restricted browsers
  }
}

function getStoredDemoToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(DEMO_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredDemoToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem(DEMO_SESSION_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(DEMO_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function stripSecrets(u: DemoUserRecord): SafeUserDto {
  const {
    password: _p,
    pin: _pin,
    pin_expires_at: _pe,
    pin_failed_attempts: _pf,
    pin_locked_until: _pl,
    passkeys: _pk,
    ...safe
  } = u;
  return safe;
}

function appendAudit(
  db: DemoDatabaseState,
  entry: Omit<AuditLogDto, 'id' | 'created_at' | 'ip_address' | 'user_agent'>,
): void {
  db.audit_logs.unshift({
    ...entry,
    id: uuidv7(),
    ip_address: '127.0.0.1',
    user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : 'Demo',
    created_at: new Date().toISOString(),
  });
  if (db.audit_logs.length > 300) {
    db.audit_logs.length = 300;
  }
}

function findUserByIdentifier(
  db: DemoDatabaseState,
  identifier: string,
): DemoUserRecord | undefined {
  const trimmed = identifier.trim();
  const normMobile = normalizeIranMobile(trimmed);
  if (normMobile) {
    const byMob = db.users.find((u) => u.mobile === normMobile);
    if (byMob) return byMob;
  }
  const lower = trimmed.toLowerCase();
  return db.users.find(
    (u) => u.email?.toLowerCase() === lower || u.username?.toLowerCase() === lower,
  );
}

function requireActiveDemoSession(
  db: DemoDatabaseState,
  allowPending = false,
): { user: DemoUserRecord; session: DemoSessionRecord } {
  const token = getStoredDemoToken();
  if (!token) {
    throw new ApiClientError(401, 'UNAUTHORIZED', 'نشست معتبر یافت نشد.');
  }
  const now = Date.now();
  const session = db.sessions.find(
    (s) => s.token === token && !s.revoked_at && new Date(s.expires_at).getTime() > now,
  );
  if (!session) {
    setStoredDemoToken(null);
    throw new ApiClientError(401, 'SESSION_EXPIRED_OR_REVOKED', 'نشست شما منقضی یا لغو شده است.');
  }
  const user = db.users.find((u) => u.id === session.user_id);
  if (!user || user.deactivated_at || user.status === 'suspended' || user.status === 'rejected') {
    session.revoked_at = new Date().toISOString();
    saveDb(db);
    setStoredDemoToken(null);
    throw new ApiClientError(401, 'ACCOUNT_INACTIVE', 'حساب کاربری غیرفعال است.');
  }
  if (!allowPending && user.status !== 'active') {
    throw new ApiClientError(
      403,
      'ACCOUNT_PENDING_APPROVAL',
      'حساب شما در انتظار تأیید مدیر ارشد است.',
    );
  }
  session.last_seen_at = new Date().toISOString();
  saveDb(db);
  return { user, session };
}

function requireOwnerDemoSession(db: DemoDatabaseState): {
  user: DemoUserRecord;
  session: DemoSessionRecord;
} {
  const ctx = requireActiveDemoSession(db, false);
  if (!ctx.user.is_owner) {
    appendAudit(db, {
      event_type: 'cross_tenant_denied',
      actor_user_id: ctx.user.id,
      target_user_id: null,
      project_id: ctx.session.active_project_id,
      session_id: ctx.session.id,
      device_id: ctx.session.device_id,
      success: false,
      reason: 'owner_required',
      metadata: {},
    });
    saveDb(db);
    throw new ApiClientError(403, 'OWNER_REQUIRED', 'این بخش فقط برای مدیر ارشد (مالک) است.');
  }
  return ctx;
}

function mapMemberships(db: DemoDatabaseState, userId: string): UserMembershipDto[] {
  return db.memberships
    .filter((m) => m.user_id === userId)
    .map((m) => {
      const proj = db.projects.find((p) => p.id === m.project_id);
      return {
        id: m.id,
        project_id: m.project_id,
        project_code: proj?.code ?? 'NK',
        project_name_fa: proj?.name_fa ?? '',
        project_name_en: proj?.name_en ?? '',
        role: m.role,
        status: m.status,
        expires_at: m.expires_at,
      };
    });
}

function buildDemoTenancyContext(
  db: DemoDatabaseState,
  user: DemoUserRecord,
  projectId: string,
): TenancyContextDto {
  const activeMemberships = db.memberships.filter(
    (m) =>
      m.user_id === user.id &&
      m.status === 'active' &&
      (!m.expires_at || new Date(m.expires_at).getTime() > Date.now()),
  );
  const membership = activeMemberships.find((m) => m.project_id === projectId);
  if (!membership) {
    throw new ApiClientError(
      403,
      'CROSS_TENANT_ACCESS_DENIED',
      'شما عضویت فعال در این پروژه ندارید.',
    );
  }
  const project = db.projects.find((p) => p.id === projectId);
  if (!project) {
    throw new ApiClientError(404, 'PROJECT_NOT_FOUND', 'پروژه یافت نشد.');
  }
  const org = db.organizations.find((o) => o.id === project.organization_id) ?? null;
  const accessible = activeMemberships
    .map((m) => db.projects.find((p) => p.id === m.project_id))
    .filter((p): p is DemoProjectRecord => Boolean(p))
    .map((p) => {
      const o = db.organizations.find((item) => item.id === p.organization_id);
      return {
        id: p.id,
        code: p.code,
        name_fa: p.name_fa,
        name_en: p.name_en,
        status: p.status,
        organization_id: p.organization_id,
        organization_code: o?.code ?? 'MD1',
        organization_name_fa: o?.name_fa ?? 'مپنا توسعه یک (MD1)',
        organization_name_en: o?.name_en ?? 'MAPNA Development 1 (MD1)',
      };
    });

  const parsedOverrides = ProjectPermissionOverridesSchema.safeParse(
    project.settings?.permission_overrides,
  );
  const overrides = parsedOverrides.success ? parsedOverrides.data : undefined;

  return {
    user_id: user.id,
    organization: org,
    project: {
      id: project.id,
      organization_id: project.organization_id,
      code: project.code,
      name_fa: project.name_fa,
      name_en: project.name_en,
      status: project.status,
      registration_mode: project.registration_mode,
      trusted_email_domains: project.trusted_email_domains,
      feature_flags: project.feature_flags,
      settings: project.settings,
    },
    role: membership.role,
    permissions: getEffectivePermissions(membership.role, overrides),
    can_view_financials: canViewFinancials(membership.role, overrides),
    units: db.units
      .filter((u) => u.project_id === projectId && !u.deleted)
      .sort((a, b) => a.sort_order - b.sort_order),
    warehouses: db.warehouses.filter((w) => w.project_id === projectId && !w.deleted),
    locations: db.locations.filter((l) => l.project_id === projectId && !l.deleted),
    parties: db.parties.filter((p) => p.project_id === projectId),
    accessible_projects: accessible,
  };
}

function buildDemoImportContext(db: DemoDatabaseState): DemoImportContext {
  const { user, session } = requireActiveDemoSession(db, false);
  const projectId = session.active_project_id;
  if (!projectId) {
    throw new ApiClientError(400, 'PROJECT_CONTEXT_REQUIRED', 'پروژه فعال یافت نشد.');
  }
  const tenancy = buildDemoTenancyContext(db, user, projectId);
  return {
    userId: user.id,
    projectId: tenancy.project.id,
    projectCode: tenancy.project.code,
    permissions: tenancy.permissions,
    canViewFinancials: tenancy.can_view_financials,
  };
}

function buildDemoOpsContext(db: DemoDatabaseState): DemoOpsContext {
  const { user, session } = requireActiveDemoSession(db, false);
  const projectId = session.active_project_id;
  if (!projectId) {
    throw new ApiClientError(400, 'PROJECT_CONTEXT_REQUIRED', 'پروژه فعال یافت نشد.');
  }
  const tenancy = buildDemoTenancyContext(db, user, projectId);
  const parsedOverrides = ProjectPermissionOverridesSchema.safeParse(
    tenancy.project.settings?.permission_overrides,
  );
  return {
    userId: user.id,
    projectId: tenancy.project.id,
    projectCode: tenancy.project.code,
    role: tenancy.role,
    featureFlags: tenancy.project.feature_flags,
    permissionOverrides: parsedOverrides.success ? parsedOverrides.data : undefined,
  };
}

function buildDemoControlContext(db: DemoDatabaseState): DemoControlContext {
  const { user, session } = requireActiveDemoSession(db, false);
  const projectId = session.active_project_id;
  if (!projectId) {
    throw new ApiClientError(400, 'PROJECT_CONTEXT_REQUIRED', 'پروژه فعال یافت نشد.');
  }
  const tenancy = buildDemoTenancyContext(db, user, projectId);
  const parsedOverrides = ProjectPermissionOverridesSchema.safeParse(
    tenancy.project.settings?.permission_overrides,
  );
  return {
    userId: user.id,
    projectId: tenancy.project.id,
    projectCode: tenancy.project.code,
    role: tenancy.role,
    featureFlags: tenancy.project.feature_flags,
    permissionOverrides: parsedOverrides.success ? parsedOverrides.data : undefined,
    locations: tenancy.locations,
    procurementLimits: (tenancy.project.settings?.procurement_limits ?? {}) as Record<
      string,
      unknown
    >,
  };
}

function randomHumanCode(len = 8): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)] ?? 'A';
  }
  return out;
}

export const demoBackend = {
  reset(): void {
    const fresh = createSeedDatabase();
    saveDb(fresh);
    setStoredDemoToken(null);
  },

  async getCaptcha(): Promise<CaptchaResponseDto> {
    const db = loadDb();
    const a = 3 + Math.floor(Math.random() * 14);
    const b = 2 + Math.floor(Math.random() * 11);
    const id = uuidv7();
    const expires_at = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    db.captchas.push({ id, answer: String(a + b), expires_at, consumed: false });
    if (db.captchas.length > 30) db.captchas.shift();
    saveDb(db);
    return {
      captcha_id: id,
      question_fa: `${toPersianDigits(String(a))} + ${toPersianDigits(String(b))} = ؟`,
      question_en: `${a} + ${b} = ?`,
      expires_at,
    };
  },

  async getPublicProjects(): Promise<{ projects: PublicProjectOptionDto[] }> {
    const db = loadDb();
    const list = db.projects
      .filter((p) => p.status === 'active' && p.registration_mode === 'open_with_approval')
      .map((p) => {
        const org = db.organizations.find((o) => o.id === p.organization_id);
        return {
          id: p.id,
          code: p.code,
          name_fa: p.name_fa,
          name_en: p.name_en,
          registration_mode: p.registration_mode,
          organization_id: p.organization_id,
          organization_code: org?.code ?? 'MD1',
          organization_name_fa: org?.name_fa ?? 'مپنا توسعه یک (MD1)',
          organization_name_en: org?.name_en ?? 'MAPNA Development 1 (MD1)',
        };
      });
    return { projects: list };
  },

  async register(payload: {
    full_name_fa: string;
    full_name_en?: string;
    mobile: string;
    email?: string;
    username?: string;
    password: string;
    password_confirm: string;
    job_title: string;
    organization_text: string;
    project_id?: string;
    invite_code?: string;
    requested_role: SelfRequestableRole;
    terms: true;
    captcha_id: string;
    captcha_answer: string;
  }): Promise<RegisterResponseDto> {
    const db = loadDb();
    if (payload.email && payload.email.trim().length > 0) {
      const cleanEmail = payload.email.trim();
      if (!isValidStrictEmail(cleanEmail)) {
        throw new ApiClientError(
          400,
          'INVALID_EMAIL_FORMAT',
          'فرمت نشانی ایمیل معتبر نیست. فقط حروف و اعداد انگلیسی مجاز است.',
        );
      }
      if (isDisposableEmail(cleanEmail)) {
        throw new ApiClientError(
          400,
          'DISPOSABLE_EMAIL_REJECTED',
          'استفاده از ایمیل‌های موقت و یک‌بارمصرف مجاز نیست.',
        );
      }
      if (!isAllowedEmailDomain(cleanEmail)) {
        throw new ApiClientError(
          400,
          'EMAIL_DOMAIN_NOT_ALLOWED',
          'فقط ایمیل سازمانی (@mapnagroup.com) یا ارائه‌دهندگان معتبر ایمیل (مانند Gmail، Yahoo، Outlook، iCloud) مجاز است.',
        );
      }
    }

    const mobile = normalizeIranMobile(payload.mobile);
    if (!mobile) {
      throw new ApiClientError(400, 'VALIDATION_ERROR', 'فرمت شماره همراه ایرانی معتبر نیست.');
    }

    if (payload.password !== payload.password_confirm) {
      throw new ApiClientError(400, 'VALIDATION_ERROR', 'تکرار رمز عبور مطابقت ندارد.');
    }
    const strength = evaluatePasswordStrength(payload.password, {
      mobile,
      username: payload.username,
      email: payload.email,
    });
    if (!strength.valid) {
      throw new ApiClientError(
        400,
        'WEAK_PASSWORD',
        'رمز عبور باید حداقل ۱۰ کاراکتر و فاقد شماره همراه یا الگوهای ساده باشد.',
      );
    }

    const now = Date.now();
    const captcha = db.captchas.find(
      (c) => c.id === payload.captcha_id && !c.consumed && new Date(c.expires_at).getTime() > now,
    );
    const normalizedAns = toLatinDigits(payload.captcha_answer).replace(/\s+/g, '');
    if (!captcha || captcha.answer !== normalizedAns) {
      throw new ApiClientError(400, 'CAPTCHA_INVALID', 'پاسخ کد امنیتی نادرست یا منقضی است.');
    }
    captcha.consumed = true;

    let targetProjectId = payload.project_id ?? '';
    let matchedInvite: DemoInviteRecord | undefined;
    let role: SelfRequestableRole = payload.requested_role;

    if (payload.invite_code) {
      const codeNorm = toLatinDigits(payload.invite_code).trim().toUpperCase();
      matchedInvite = db.invites.find(
        (i) =>
          i.code === codeNorm &&
          !i.revoked_at &&
          new Date(i.expires_at).getTime() > now &&
          i.uses < i.max_uses,
      );
      if (!matchedInvite) {
        throw new ApiClientError(400, 'INVITE_INVALID', 'کد دعوت نامعتبر یا منقضی است.');
      }
      targetProjectId = matchedInvite.project_id;
      role = matchedInvite.role;
    }

    const project = db.projects.find((p) => p.id === targetProjectId);
    if (!project) {
      throw new ApiClientError(404, 'PROJECT_NOT_FOUND', 'پروژه انتخاب‌شده یافت نشد.');
    }

    if (db.users.some((u) => u.mobile === mobile)) {
      throw new ApiClientError(409, 'DUPLICATE_MOBILE', 'این شماره همراه قبلاً ثبت شده است.');
    }
    const emailNorm = payload.email?.trim().toLowerCase() || null;
    if (emailNorm && db.users.some((u) => u.email?.toLowerCase() === emailNorm)) {
      throw new ApiClientError(409, 'DUPLICATE_EMAIL', 'این ایمیل قبلاً ثبت شده است.');
    }

    const nowIso = new Date().toISOString();
    const userId = uuidv7();
    const trusted = payload.email
      ? isTrustedEmail(payload.email, project.trusted_email_domains)
      : false;

    // In Demo Mode, always enable the 6-digit OTP step when an email is provided so full OTP flow is testable!
    const needsOtp = Boolean(emailNorm);
    const autoApprove = Boolean(matchedInvite?.auto_approve);
    const status: UserStatus = needsOtp
      ? 'pending_verification'
      : autoApprove
        ? 'active'
        : 'pending_approval';

    const newUser: DemoUserRecord = {
      id: userId,
      full_name_fa: payload.full_name_fa.trim(),
      full_name_en: payload.full_name_en?.trim() || null,
      mobile,
      email: payload.email?.trim() || null,
      username: payload.username?.trim().toLowerCase() || null,
      job_title: payload.job_title.trim(),
      organization_text: payload.organization_text.trim(),
      status,
      is_owner: false,
      allow_multi_session: false,
      max_active_sessions: 1,
      trusted_email_badge: trusted,
      must_change_password: false,
      deactivated_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      password: payload.password,
      pin: null,
      pin_expires_at: null,
      passkeys: [],
    };
    db.users.push(newUser);
    db.memberships.push({
      id: uuidv7(),
      user_id: userId,
      project_id: project.id,
      role,
      status: !needsOtp && autoApprove ? 'active' : 'pending',
      expires_at: null,
    });
    if (matchedInvite) {
      matchedInvite.uses += 1;
    }

    let devOtpHint: string | undefined;
    if (needsOtp && emailNorm) {
      devOtpHint = String(100000 + Math.floor(Math.random() * 900000));
      db.otps.push({
        target: emailNorm,
        purpose: 'registration',
        code: devOtpHint,
        user_id: userId,
        expires_at: new Date(now + 10 * 60 * 1000).toISOString(),
        consumed: false,
      });
    }

    appendAudit(db, {
      event_type: 'register_submitted',
      actor_user_id: userId,
      target_user_id: userId,
      project_id: project.id,
      session_id: null,
      device_id: null,
      success: true,
      reason: null,
      metadata: {
        status,
        requested_role: role,
        trusted_email_badge: trusted,
      },
    });
    saveDb(db);

    return {
      user: stripSecrets(newUser),
      registration_request_id: uuidv7(),
      project_id: project.id,
      verification_required: needsOtp,
      verification_channel: needsOtp ? 'email' : null,
      auto_approved: !needsOtp && autoApprove,
      dev_otp_hint: devOtpHint,
    };
  },

  async sendOtp(payload: {
    target: string;
    channel: 'email' | 'sms';
    purpose: 'registration' | 'password_reset' | 'verify_contact';
  }): Promise<{ sent: boolean; expires_at: string; dev_otp_hint?: string }> {
    const db = loadDb();
    const target =
      payload.channel === 'sms'
        ? (normalizeIranMobile(payload.target) ?? payload.target.trim())
        : payload.target.trim().toLowerCase();
    const user = findUserByIdentifier(db, target);
    const code = String(100000 + Math.floor(Math.random() * 900000));
    const expires_at = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    db.otps.push({
      target,
      purpose: payload.purpose,
      code,
      user_id: user?.id ?? null,
      expires_at,
      consumed: false,
    });
    saveDb(db);
    return { sent: true, expires_at, dev_otp_hint: code };
  },

  async verifyOtp(payload: {
    target: string;
    code: string;
    purpose: 'registration' | 'password_reset' | 'verify_contact';
  }): Promise<OtpVerifyResponseDto> {
    const db = loadDb();
    const normCode = normalizeOtpCode(payload.code);
    if (!normCode) {
      throw new ApiClientError(400, 'OTP_INVALID', 'کد تأیید باید ۶ رقم باشد.');
    }
    const rawTarget = payload.target.trim();
    const target = normalizeIranMobile(rawTarget) ?? rawTarget.toLowerCase();
    const now = Date.now();
    const match = [...db.otps]
      .reverse()
      .find(
        (o) =>
          o.target === target &&
          o.purpose === payload.purpose &&
          !o.consumed &&
          new Date(o.expires_at).getTime() > now,
      );

    if (!match || match.code !== normCode) {
      throw new ApiClientError(400, 'OTP_INVALID', 'کد تأیید ۶ رقمی نادرست یا منقضی است.');
    }
    match.consumed = true;

    let nextStatus: UserStatus | null = null;
    if (payload.purpose === 'registration' && match.user_id) {
      const user = db.users.find((u) => u.id === match.user_id);
      if (user && user.status === 'pending_verification') {
        user.status = 'pending_approval';
        user.updated_at = new Date().toISOString();
        nextStatus = user.status;
      } else if (user) {
        nextStatus = user.status;
      }
      appendAudit(db, {
        event_type: 'otp_verified',
        actor_user_id: match.user_id,
        target_user_id: match.user_id,
        project_id: null,
        session_id: null,
        device_id: null,
        success: true,
        reason: null,
        metadata: { purpose: payload.purpose, next_user_status: nextStatus },
      });
    }
    saveDb(db);
    return { verified: true, purpose: payload.purpose, user_status: nextStatus };
  },

  async login(payload: {
    identifier: string;
    password: string;
    device_id: string;
    device_label?: string;
    remember_me?: boolean;
    force_replace?: boolean;
  }): Promise<LoginResponseDto> {
    const db = loadDb();
    const user = findUserByIdentifier(db, payload.identifier);
    if (!user || user.password !== payload.password) {
      appendAudit(db, {
        event_type: 'login_failed',
        actor_user_id: null,
        target_user_id: user?.id ?? null,
        project_id: null,
        session_id: null,
        device_id: payload.device_id,
        success: false,
        reason: 'invalid_credentials',
        metadata: {},
      });
      saveDb(db);
      throw new ApiClientError(401, 'INVALID_CREDENTIALS', 'شناسه کاربری یا رمز عبور نادرست است.');
    }

    if (user.deactivated_at || user.status === 'suspended') {
      throw new ApiClientError(403, 'ACCOUNT_SUSPENDED', 'حساب کاربری غیرفعال شده است.');
    }
    if (user.status === 'rejected') {
      throw new ApiClientError(403, 'ACCOUNT_REJECTED', 'درخواست عضویت این حساب رد شده است.');
    }
    if (user.status === 'pending_verification') {
      throw new ApiClientError(
        403,
        'VERIFICATION_REQUIRED',
        'ابتدا کد تأیید ۶ رقمی ارسال‌شده را وارد کنید.',
      );
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const liveSessions = db.sessions.filter(
      (s) => s.user_id === user.id && !s.revoked_at && new Date(s.expires_at).getTime() > now,
    );
    const otherSessions = liveSessions.filter((s) => s.device_id !== payload.device_id);
    const sameDeviceSessions = liveSessions.filter((s) => s.device_id === payload.device_id);

    const policy = {
      allow_multi_session: user.allow_multi_session,
      max_active_sessions: user.max_active_sessions,
    };
    const limit = effectiveSessionLimit(policy);
    const admission = decideSessionAdmission(
      policy,
      otherSessions.map((s) => ({
        id: s.id,
        last_seen_at: s.last_seen_at,
        revoked_at: null,
      })),
    );

    if (admission.revokeSessionIds.length > 0 && !payload.force_replace) {
      appendAudit(db, {
        event_type: 'login_session_limit_blocked',
        actor_user_id: user.id,
        target_user_id: user.id,
        project_id: null,
        session_id: null,
        device_id: payload.device_id,
        success: false,
        reason: 'session_limit_reached',
        metadata: { limit, active_count: otherSessions.length },
      });
      saveDb(db);
      throw new ApiClientError(
        409,
        'SESSION_LIMIT_REACHED',
        'حداکثر تعداد نشست‌های فعال تکمیل شده است.',
        {
          max_active_sessions: limit,
          active_session_count: otherSessions.length,
          allow_multi_session: user.allow_multi_session,
          active_sessions: otherSessions.map((s) => ({
            id: s.id,
            device_id: s.device_id,
            device_label: s.device_label,
            last_seen_at: s.last_seen_at,
            created_at: s.created_at,
          })),
        },
      );
    }

    const revokedIds: string[] = [];
    for (const oldId of admission.revokeSessionIds) {
      const target = db.sessions.find((s) => s.id === oldId);
      if (target) {
        target.revoked_at = nowIso;
        revokedIds.push(oldId);
      }
    }
    for (const s of sameDeviceSessions) {
      s.revoked_at = nowIso;
    }

    const memberships = mapMemberships(db, user.id);
    const activeMembership =
      user.status === 'active'
        ? memberships.find(
            (m) =>
              m.status === 'active' && (!m.expires_at || new Date(m.expires_at).getTime() > now),
          )
        : undefined;

    const ttlMs = payload.remember_me ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
    const session: DemoSessionRecord = {
      id: uuidv7(),
      token: `demo_${uuidv7()}`,
      csrf_token: `csrf_${uuidv7()}`,
      user_id: user.id,
      active_project_id: activeMembership?.project_id ?? null,
      device_id: payload.device_id,
      device_label: payload.device_label ?? 'Web Browser',
      ip_address: '127.0.0.1',
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 100) : 'Demo',
      created_at: nowIso,
      last_seen_at: nowIso,
      expires_at: new Date(now + ttlMs).toISOString(),
      revoked_at: null,
    };
    db.sessions.push(session);
    setStoredDemoToken(session.token);

    appendAudit(db, {
      event_type: 'login_success',
      actor_user_id: user.id,
      target_user_id: user.id,
      project_id: session.active_project_id,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { demo_mode: true, revoked_count: revokedIds.length },
    });
    saveDb(db);

    return {
      access_token: session.token,
      csrf_token: session.csrf_token,
      pending_approval: user.status === 'pending_approval',
      revoked_session_ids: revokedIds,
      session: {
        id: session.id,
        device_id: session.device_id,
        device_label: session.device_label,
        active_project_id: session.active_project_id,
        created_at: session.created_at,
        last_seen_at: session.last_seen_at,
        expires_at: session.expires_at,
      },
      user: stripSecrets(user),
      memberships,
    };
  },

  async logout(): Promise<{ logged_out: boolean }> {
    const db = loadDb();
    const token = getStoredDemoToken();
    if (token) {
      const s = db.sessions.find((item) => item.token === token);
      if (s) {
        s.revoked_at = new Date().toISOString();
        appendAudit(db, {
          event_type: 'logout',
          actor_user_id: s.user_id,
          target_user_id: s.user_id,
          project_id: s.active_project_id,
          session_id: s.id,
          device_id: s.device_id,
          success: true,
          reason: null,
          metadata: {},
        });
        saveDb(db);
      }
    }
    setStoredDemoToken(null);
    return { logged_out: true };
  },

  async getSession(): Promise<SessionProbeResponseDto> {
    try {
      const data = await this.me();
      return { authenticated: true, ...data };
    } catch {
      return {
        authenticated: false,
        user: null,
        pending_approval: false,
        session: null,
        quick_unlock: { pin_configured: false, pin_expires_at: null, passkey_count: 0 },
        memberships: [],
      };
    }
  },

  async me(): Promise<MeResponseDto> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, true);
    const now = Date.now();
    const pinActive = Boolean(
      user.pin && user.pin_expires_at && new Date(user.pin_expires_at).getTime() > now,
    );
    return {
      user: stripSecrets(user),
      pending_approval: user.status === 'pending_approval',
      session: {
        id: session.id,
        device_id: session.device_id,
        device_label: session.device_label,
        active_project_id: user.status === 'active' ? session.active_project_id : null,
        created_at: session.created_at,
        last_seen_at: session.last_seen_at,
        expires_at: session.expires_at,
      },
      quick_unlock: {
        pin_configured: pinActive,
        pin_expires_at: pinActive ? (user.pin_expires_at ?? null) : null,
        passkey_count: user.passkeys.length,
      },
      memberships: mapMemberships(db, user.id),
    };
  },

  async listSessions(): Promise<{
    allow_multi_session: boolean;
    max_active_sessions: number;
    sessions: SessionSummaryDto[];
  }> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, true);
    const now = Date.now();
    const active = db.sessions
      .filter(
        (s) => s.user_id === user.id && !s.revoked_at && new Date(s.expires_at).getTime() > now,
      )
      .map((s) => ({
        id: s.id,
        device_id: s.device_id,
        device_label: s.device_label,
        ip_address: s.ip_address,
        user_agent: s.user_agent,
        active_project_id: s.active_project_id,
        created_at: s.created_at,
        last_seen_at: s.last_seen_at,
        expires_at: s.expires_at,
        is_current: s.id === session.id,
      }));
    return {
      allow_multi_session: user.allow_multi_session,
      max_active_sessions: effectiveSessionLimit({
        allow_multi_session: user.allow_multi_session,
        max_active_sessions: user.max_active_sessions,
      }),
      sessions: active,
    };
  },

  async revokeSession(sessionId: string): Promise<{ revoked: boolean }> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, true);
    const nowIso = new Date().toISOString();
    if (sessionId === 'all') {
      for (const s of db.sessions) {
        if (s.user_id === user.id && !s.revoked_at) s.revoked_at = nowIso;
      }
      setStoredDemoToken(null);
    } else {
      const target = db.sessions.find((s) => s.id === sessionId && s.user_id === user.id);
      if (!target) {
        throw new ApiClientError(404, 'SESSION_NOT_FOUND', 'نشست مورد نظر یافت نشد.');
      }
      target.revoked_at = nowIso;
      if (target.id === session.id) {
        setStoredDemoToken(null);
      }
    }
    appendAudit(db, {
      event_type: 'session_revoked',
      actor_user_id: user.id,
      target_user_id: user.id,
      project_id: session.active_project_id,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { target: sessionId },
    });
    saveDb(db);
    return { revoked: true };
  },

  async forgotPassword(identifier: string): Promise<{ ok: boolean; dev_otp_hint?: string }> {
    const db = loadDb();
    const user = findUserByIdentifier(db, identifier);
    let devHint: string | undefined;
    if (user) {
      devHint = String(100000 + Math.floor(Math.random() * 900000));
      const target = user.email?.toLowerCase() ?? user.mobile;
      db.otps.push({
        target,
        purpose: 'password_reset',
        code: devHint,
        user_id: user.id,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        consumed: false,
      });
      appendAudit(db, {
        event_type: 'password_reset_requested',
        actor_user_id: null,
        target_user_id: user.id,
        project_id: null,
        session_id: null,
        device_id: null,
        success: true,
        reason: null,
        metadata: {},
      });
      saveDb(db);
    }
    return { ok: true, dev_otp_hint: devHint };
  },

  async resetPassword(payload: {
    identifier: string;
    code: string;
    new_password: string;
    new_password_confirm: string;
  }): Promise<{ reset: boolean }> {
    const db = loadDb();
    if (payload.new_password !== payload.new_password_confirm) {
      throw new ApiClientError(400, 'VALIDATION_ERROR', 'تکرار رمز عبور مطابقت ندارد.');
    }
    const user = findUserByIdentifier(db, payload.identifier);
    if (!user) {
      throw new ApiClientError(400, 'RESET_CODE_INVALID', 'کد بازنشانی نامعتبر یا منقضی است.');
    }
    const strength = evaluatePasswordStrength(payload.new_password, {
      mobile: user.mobile,
      username: user.username ?? undefined,
      email: user.email ?? undefined,
    });
    if (!strength.valid) {
      throw new ApiClientError(400, 'WEAK_PASSWORD', 'رمز عبور جدید معیارهای امنیتی را ندارد.');
    }

    const now = Date.now();
    const otpDigits = normalizeOtpCode(payload.code);
    let matched = false;
    if (otpDigits) {
      const otp = [...db.otps]
        .reverse()
        .find(
          (o) =>
            o.user_id === user.id &&
            o.purpose === 'password_reset' &&
            !o.consumed &&
            new Date(o.expires_at).getTime() > now &&
            o.code === otpDigits,
        );
      if (otp) {
        otp.consumed = true;
        matched = true;
      }
    }
    if (!matched) {
      const normAdmin = toLatinDigits(payload.code).trim().toUpperCase();
      const rc = db.reset_codes.find(
        (r) =>
          r.user_id === user.id &&
          !r.consumed &&
          new Date(r.expires_at).getTime() > now &&
          r.code === normAdmin,
      );
      if (rc) {
        rc.consumed = true;
        matched = true;
      }
    }
    if (!matched) {
      throw new ApiClientError(400, 'RESET_CODE_INVALID', 'کد بازنشانی نامعتبر یا منقضی است.');
    }

    const nowIso = new Date().toISOString();
    user.password = payload.new_password;
    user.must_change_password = false;
    user.pin = null;
    user.pin_expires_at = null;
    user.updated_at = nowIso;
    for (const s of db.sessions) {
      if (s.user_id === user.id && !s.revoked_at) s.revoked_at = nowIso;
    }
    appendAudit(db, {
      event_type: 'password_reset_completed',
      actor_user_id: user.id,
      target_user_id: user.id,
      project_id: null,
      session_id: null,
      device_id: null,
      success: true,
      reason: null,
      metadata: {},
    });
    saveDb(db);
    return { reset: true };
  },

  async setupPin(payload: {
    device_id: string;
    pin: string;
    device_label?: string;
  }): Promise<{ configured: boolean; pin_expires_at: string }> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, false);
    const normPin = normalizeDevicePin(payload.pin);
    if (!normPin) {
      throw new ApiClientError(400, 'VALIDATION_ERROR', 'پین باید ۴ تا ۶ رقم باشد.');
    }
    const pinExp = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    user.pin = normPin;
    user.pin_expires_at = pinExp;
    user.pin_failed_attempts = 0;
    user.pin_locked_until = null;
    appendAudit(db, {
      event_type: 'pin_configured',
      actor_user_id: user.id,
      target_user_id: user.id,
      project_id: session.active_project_id,
      session_id: session.id,
      device_id: payload.device_id,
      success: true,
      reason: null,
      metadata: {},
    });
    saveDb(db);
    return { configured: true, pin_expires_at: pinExp };
  },

  async verifyPin(payload: {
    device_id: string;
    pin: string;
  }): Promise<{ unlocked: boolean; pin_expires_at: string }> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, false);
    const normPin = normalizeDevicePin(payload.pin);
    if (!user.pin || !user.pin_expires_at) {
      throw new ApiClientError(404, 'PIN_NOT_CONFIGURED', 'پین برای این دستگاه تنظیم نشده است.');
    }
    const nowMs = Date.now();
    if (user.pin_locked_until && new Date(user.pin_locked_until).getTime() > nowMs) {
      throw new ApiClientError(
        429,
        'PIN_LOCKED',
        'تعداد تلاش‌های ناموفق پین به سقف مجاز رسید. ۵ دقیقه بعد تلاش کنید.',
      );
    }
    if (!normPin || user.pin !== normPin) {
      const nextAttempts = (user.pin_failed_attempts ?? 0) + 1;
      const shouldCooldown = nextAttempts >= 5;
      user.pin_failed_attempts = shouldCooldown ? 0 : nextAttempts;
      user.pin_locked_until = shouldCooldown ? new Date(nowMs + 5 * 60 * 1000).toISOString() : null;
      appendAudit(db, {
        event_type: 'pin_failed',
        actor_user_id: user.id,
        target_user_id: user.id,
        project_id: session.active_project_id,
        session_id: session.id,
        device_id: payload.device_id,
        success: false,
        reason: shouldCooldown ? 'pin_cooldown_active' : 'pin_mismatch',
        metadata: { attempts: nextAttempts },
      });
      saveDb(db);
      if (shouldCooldown) {
        throw new ApiClientError(
          429,
          'PIN_LOCKED',
          'تعداد تلاش‌های ناموفق پین به سقف مجاز رسید. ۵ دقیقه بعد تلاش کنید.',
        );
      }
      throw new ApiClientError(401, 'PIN_INVALID', 'پین واردشده نادرست است.', {
        remaining_attempts: Math.max(0, 5 - nextAttempts),
      });
    }
    user.pin_failed_attempts = 0;
    user.pin_locked_until = null;
    appendAudit(db, {
      event_type: 'pin_verified',
      actor_user_id: user.id,
      target_user_id: user.id,
      project_id: session.active_project_id,
      session_id: session.id,
      device_id: payload.device_id,
      success: true,
      reason: null,
      metadata: {},
    });
    saveDb(db);
    return { unlocked: true, pin_expires_at: user.pin_expires_at };
  },

  async removePin(): Promise<{ revoked: boolean }> {
    const db = loadDb();
    const { user } = requireActiveDemoSession(db, false);
    user.pin = null;
    user.pin_expires_at = null;
    saveDb(db);
    return { revoked: true };
  },

  async registerPasskey(payload: {
    device_id: string;
    device_label?: string;
  }): Promise<{ id: string; credential_id: string }> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, false);
    const id = uuidv7();
    const credential_id = `passkey_${uuidv7()}`;
    user.passkeys.push({
      id,
      device_id: payload.device_id,
      device_label: payload.device_label ?? 'Biometric Passkey',
      created_at: new Date().toISOString(),
    });
    appendAudit(db, {
      event_type: 'passkey_registered',
      actor_user_id: user.id,
      target_user_id: user.id,
      project_id: session.active_project_id,
      session_id: session.id,
      device_id: payload.device_id,
      success: true,
      reason: null,
      metadata: {},
    });
    saveDb(db);
    return { id, credential_id };
  },

  async getTenancyContext(projectIdOverride?: string): Promise<TenancyContextDto> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, false);
    const targetProjectId = projectIdOverride || session.active_project_id;
    if (!targetProjectId) {
      throw new ApiClientError(400, 'PROJECT_CONTEXT_REQUIRED', 'پروژه فعال یافت نشد.');
    }
    return buildDemoTenancyContext(db, user, targetProjectId);
  },

  async switchProject(projectId: string): Promise<{
    switched: boolean;
    active_project_id: string;
    context: TenancyContextDto;
  }> {
    const db = loadDb();
    const { user, session } = requireActiveDemoSession(db, false);
    const context = buildDemoTenancyContext(db, user, projectId);
    session.active_project_id = projectId;
    appendAudit(db, {
      event_type: 'project_switched',
      actor_user_id: user.id,
      target_user_id: user.id,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { next_project_id: projectId },
    });
    saveDb(db);
    return { switched: true, active_project_id: projectId, context };
  },

  // --- Super Admin Endpoints ---
  async adminListUsers(filters?: { status?: string; search?: string }): Promise<{
    users: AdminUserDto[];
  }> {
    const db = loadDb();
    requireOwnerDemoSession(db);
    const now = Date.now();
    const filtered = db.users.filter((u) => {
      if (filters?.status && filters.status !== 'all' && u.status !== filters.status) return false;
      if (filters?.search?.trim()) {
        const hay = [
          u.full_name_fa,
          u.full_name_en ?? '',
          u.mobile,
          u.email ?? '',
          u.username ?? '',
        ].join(' ');
        if (!matchesSearch(hay, filters.search)) return false;
      }
      return true;
    });
    return {
      users: filtered.map((u) => ({
        ...stripSecrets(u),
        active_session_count: db.sessions.filter(
          (s) => s.user_id === u.id && !s.revoked_at && new Date(s.expires_at).getTime() > now,
        ).length,
        memberships: mapMemberships(db, u.id),
      })),
    };
  },

  async adminApproveUser(
    userId: string,
    payload: {
      project_assignments: Array<{ project_id: string; role: Exclude<Role, 'owner'> }>;
      allow_multi_session?: boolean;
      max_active_sessions?: number;
      note?: string;
    },
  ): Promise<{ approved: boolean; user: SafeUserDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const target = db.users.find((u) => u.id === userId);
    if (!target) {
      throw new ApiClientError(404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
    }
    const nowIso = new Date().toISOString();
    target.status = 'active';
    target.deactivated_at = null;
    if (payload.max_active_sessions !== undefined) {
      target.max_active_sessions = Math.max(1, Math.min(10, payload.max_active_sessions));
      target.allow_multi_session = payload.allow_multi_session ?? target.max_active_sessions > 1;
    } else if (payload.allow_multi_session !== undefined) {
      target.allow_multi_session = payload.allow_multi_session;
      if (!target.allow_multi_session) target.max_active_sessions = 1;
    }
    target.updated_at = nowIso;

    for (const assignment of payload.project_assignments) {
      const existing = db.memberships.find(
        (m) => m.user_id === target.id && m.project_id === assignment.project_id,
      );
      if (existing) {
        existing.role = assignment.role;
        existing.status = 'active';
      } else {
        db.memberships.push({
          id: uuidv7(),
          user_id: target.id,
          project_id: assignment.project_id,
          role: assignment.role,
          status: 'active',
          expires_at: null,
        });
      }
    }

    appendAudit(db, {
      event_type: 'user_approved',
      actor_user_id: actor.id,
      target_user_id: target.id,
      project_id: payload.project_assignments[0]?.project_id ?? null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: payload.note ?? null,
      metadata: { assignments: payload.project_assignments },
    });
    saveDb(db);
    return { approved: true, user: stripSecrets(target) };
  },

  async adminRejectUser(userId: string, reason: string): Promise<{ rejected: boolean }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new ApiClientError(404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
    const nowIso = new Date().toISOString();
    target.status = 'rejected';
    target.updated_at = nowIso;
    for (const m of db.memberships) {
      if (m.user_id === target.id && m.status === 'pending') m.status = 'rejected';
    }
    for (const s of db.sessions) {
      if (s.user_id === target.id && !s.revoked_at) s.revoked_at = nowIso;
    }
    appendAudit(db, {
      event_type: 'user_rejected',
      actor_user_id: actor.id,
      target_user_id: target.id,
      project_id: null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason,
      metadata: {},
    });
    saveDb(db);
    return { rejected: true };
  },

  async adminUpdateSessionPolicy(
    userId: string,
    payload: { allow_multi_session?: boolean; max_active_sessions?: number },
  ): Promise<{ user: SafeUserDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new ApiClientError(404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
    const nextMax =
      payload.max_active_sessions !== undefined
        ? Math.max(1, Math.min(10, payload.max_active_sessions))
        : target.max_active_sessions;
    target.max_active_sessions = payload.allow_multi_session === false ? 1 : nextMax;
    target.allow_multi_session = payload.allow_multi_session ?? target.max_active_sessions > 1;
    target.updated_at = new Date().toISOString();
    appendAudit(db, {
      event_type: 'session_policy_updated',
      actor_user_id: actor.id,
      target_user_id: target.id,
      project_id: null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: {
        allow_multi_session: target.allow_multi_session,
        max_active_sessions: target.max_active_sessions,
      },
    });
    saveDb(db);
    return { user: stripSecrets(target) };
  },

  async adminUpsertMembership(
    userId: string,
    payload: { project_id: string; role: Exclude<Role, 'owner'> },
  ): Promise<{ ok: boolean }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const existing = db.memberships.find(
      (m) => m.user_id === userId && m.project_id === payload.project_id,
    );
    if (existing) {
      existing.role = payload.role;
      existing.status = 'active';
    } else {
      db.memberships.push({
        id: uuidv7(),
        user_id: userId,
        project_id: payload.project_id,
        role: payload.role,
        status: 'active',
        expires_at: null,
      });
    }
    appendAudit(db, {
      event_type: 'membership_updated',
      actor_user_id: actor.id,
      target_user_id: userId,
      project_id: payload.project_id,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { role: payload.role },
    });
    saveDb(db);
    return { ok: true };
  },

  async adminDeactivateUser(
    userId: string,
    reason?: string,
  ): Promise<{ deactivated: boolean; revoked_sessions_count: number }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new ApiClientError(404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
    if (target.is_owner) {
      throw new ApiClientError(
        403,
        'CANNOT_DEACTIVATE_OWNER',
        'امکان غیرفعال کردن مالک وجود ندارد.',
      );
    }
    const nowIso = new Date().toISOString();
    let revokedCount = 0;
    for (const s of db.sessions) {
      if (s.user_id === target.id && !s.revoked_at) {
        s.revoked_at = nowIso;
        revokedCount += 1;
      }
    }
    target.status = 'suspended';
    target.deactivated_at = nowIso;
    target.pin = null;
    target.pin_expires_at = null;
    target.updated_at = nowIso;
    appendAudit(db, {
      event_type: 'user_deactivated',
      actor_user_id: actor.id,
      target_user_id: target.id,
      project_id: null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: reason ?? null,
      metadata: { revoked_sessions_count: revokedCount },
    });
    saveDb(db);
    return { deactivated: true, revoked_sessions_count: revokedCount };
  },

  async adminReactivateUser(userId: string): Promise<{ reactivated: boolean }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new ApiClientError(404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
    target.status = 'active';
    target.deactivated_at = null;
    target.updated_at = new Date().toISOString();
    appendAudit(db, {
      event_type: 'user_reactivated',
      actor_user_id: actor.id,
      target_user_id: target.id,
      project_id: null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: {},
    });
    saveDb(db);
    return { reactivated: true };
  },

  async adminIssueResetCode(userId: string): Promise<{ reset_code: string; expires_at: string }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new ApiClientError(404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
    const code = randomHumanCode(8);
    const expires_at = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    db.reset_codes.push({ user_id: userId, code, expires_at, consumed: false });
    appendAudit(db, {
      event_type: 'password_reset_code_issued',
      actor_user_id: actor.id,
      target_user_id: userId,
      project_id: null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: {},
    });
    saveDb(db);
    return { reset_code: code, expires_at };
  },

  async adminListOrganizations(): Promise<{ organizations: OrganizationDto[] }> {
    const db = loadDb();
    requireOwnerDemoSession(db);
    return { organizations: [...db.organizations] };
  },

  async adminCreateOrganization(payload: {
    code: string;
    name_fa: string;
    name_en: string;
  }): Promise<{ organization: OrganizationDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const cleanCode = payload.code.trim().toUpperCase();
    const norm = normalizeCode(cleanCode);
    if (db.organizations.some((o) => normalizeCode(o.code) === norm)) {
      throw new ApiClientError(
        409,
        'ORG_CODE_EXISTS',
        `کد سازمان «${cleanCode}» قبلاً ثبت شده است.`,
      );
    }
    const org: OrganizationDto = {
      id: uuidv7(),
      code: cleanCode,
      name_fa: payload.name_fa.trim(),
      name_en: payload.name_en.trim(),
    };
    db.organizations.push(org);
    appendAudit(db, {
      event_type: 'organization_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { action: 'create', code: org.code },
    });
    saveDb(db);
    return { organization: org };
  },

  async adminUpdateOrganization(
    id: string,
    payload: { code?: string; name_fa?: string; name_en?: string },
  ): Promise<{ organization: OrganizationDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const org = db.organizations.find((o) => o.id === id);
    if (!org) throw new ApiClientError(404, 'ORGANIZATION_NOT_FOUND', 'سازمان یافت نشد.');

    const nextCode = payload.code ? payload.code.trim().toUpperCase() : org.code;
    const nextNorm = normalizeCode(nextCode);
    if (db.organizations.some((o) => o.id !== id && normalizeCode(o.code) === nextNorm)) {
      throw new ApiClientError(409, 'ORG_CODE_EXISTS', `کد سازمان «${nextCode}» قبلاً ثبت شده است.`);
    }

    org.code = nextCode;
    if (payload.name_fa !== undefined) org.name_fa = payload.name_fa.trim();
    if (payload.name_en !== undefined) org.name_en = payload.name_en.trim();

    appendAudit(db, {
      event_type: 'organization_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: null,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { action: 'update', code: org.code },
    });
    saveDb(db);
    return { organization: { ...org } };
  },

  async adminListProjects(): Promise<{ projects: AdminProjectDto[] }> {
    const db = loadDb();
    requireOwnerDemoSession(db);
    return {
      projects: db.projects.map((p) => {
        const org = db.organizations.find((o) => o.id === p.organization_id);
        return {
          id: p.id,
          organization_id: p.organization_id,
          organization_code: org?.code ?? 'MD1',
          organization_name_fa: org?.name_fa ?? '',
          organization_name_en: org?.name_en ?? '',
          code: p.code,
          name_fa: p.name_fa,
          name_en: p.name_en,
          status: p.status,
          registration_mode: p.registration_mode,
          trusted_email_domains: p.trusted_email_domains,
        };
      }),
    };
  },

  async adminCreateProject(payload: {
    organization_id: string;
    code: string;
    name_fa: string;
    name_en: string;
    registration_mode: RegistrationMode;
    seed_standard_units: boolean;
  }): Promise<{ project: AdminProjectDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const org = db.organizations.find((o) => o.id === payload.organization_id);
    if (!org) throw new ApiClientError(404, 'ORGANIZATION_NOT_FOUND', 'سازمان یافت نشد.');
    const cleanCode = payload.code.trim().toUpperCase();
    const norm = normalizeCode(cleanCode);
    if (db.projects.some((p) => p.organization_id === org.id && normalizeCode(p.code) === norm)) {
      throw new ApiClientError(
        409,
        'PROJECT_CODE_EXISTS',
        `کد پروژه «${cleanCode}» قبلاً در این سازمان ثبت شده است.`,
      );
    }

    const id = uuidv7();
    const proj: DemoProjectRecord = {
      id,
      organization_id: org.id,
      code: cleanCode,
      name_fa: payload.name_fa.trim(),
      name_en: payload.name_en.trim(),
      status: 'active',
      registration_mode: payload.registration_mode,
      trusted_email_domains: [...DEFAULT_TRUSTED_EMAIL_DOMAINS],
      feature_flags: resolveFeatureFlags('standard'),
      settings: {},
    };
    db.projects.push(proj);
    db.memberships.push({
      id: uuidv7(),
      user_id: actor.id,
      project_id: id,
      role: 'owner',
      status: 'active',
      expires_at: null,
    });
    if (payload.seed_standard_units) {
      for (const u of STANDARD_PLANT_UNITS) {
        db.units.push({
          id: uuidv7(),
          project_id: id,
          code: u.code,
          name_fa: u.name_fa,
          name_en: u.name_en,
          sort_order: u.sort_order,
        });
      }
    }
    appendAudit(db, {
      event_type: 'project_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: id,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { action: 'create', code: proj.code },
    });
    saveDb(db);

    return {
      project: {
        id: proj.id,
        organization_id: org.id,
        organization_code: org.code,
        organization_name_fa: org.name_fa,
        organization_name_en: org.name_en,
        code: proj.code,
        name_fa: proj.name_fa,
        name_en: proj.name_en,
        status: proj.status,
        registration_mode: proj.registration_mode,
        trusted_email_domains: proj.trusted_email_domains,
      },
    };
  },

  async adminUpdateProject(
    id: string,
    payload: {
      code?: string;
      name_fa?: string;
      name_en?: string;
      registration_mode?: RegistrationMode;
      status?: ProjectStatus;
    },
  ): Promise<{ project: AdminProjectDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const proj = db.projects.find((p) => p.id === id);
    if (!proj) throw new ApiClientError(404, 'PROJECT_NOT_FOUND', 'پروژه یافت نشد.');

    const nextCode = payload.code ? payload.code.trim().toUpperCase() : proj.code;
    const nextNorm = normalizeCode(nextCode);
    if (
      db.projects.some(
        (p) =>
          p.id !== id &&
          p.organization_id === proj.organization_id &&
          normalizeCode(p.code) === nextNorm,
      )
    ) {
      throw new ApiClientError(
        409,
        'PROJECT_CODE_EXISTS',
        `کد پروژه «${nextCode}» قبلاً در این سازمان ثبت شده است.`,
      );
    }

    proj.code = nextCode;
    if (payload.name_fa !== undefined) proj.name_fa = payload.name_fa.trim();
    if (payload.name_en !== undefined) proj.name_en = payload.name_en.trim();
    if (payload.registration_mode !== undefined) proj.registration_mode = payload.registration_mode;
    if (payload.status !== undefined) proj.status = payload.status;

    appendAudit(db, {
      event_type: 'project_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: proj.id,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { action: 'update', code: proj.code, status: proj.status },
    });
    saveDb(db);
    const org = db.organizations.find((o) => o.id === proj.organization_id);
    return {
      project: {
        id: proj.id,
        organization_id: proj.organization_id,
        organization_code: org?.code ?? 'MD1',
        organization_name_fa: org?.name_fa ?? '',
        organization_name_en: org?.name_en ?? '',
        code: proj.code,
        name_fa: proj.name_fa,
        name_en: proj.name_en,
        status: proj.status,
        registration_mode: proj.registration_mode,
        trusted_email_domains: proj.trusted_email_domains,
      },
    };
  },

  async adminGetProjectDetails(projectId: string): Promise<{
    units: UnitDto[];
    warehouses: WarehouseDto[];
    locations: LocationDto[];
  }> {
    const db = loadDb();
    requireOwnerDemoSession(db);
    return {
      units: db.units
        .filter((u) => u.project_id === projectId && !u.deleted)
        .sort((a, b) => a.sort_order - b.sort_order),
      warehouses: db.warehouses.filter((w) => w.project_id === projectId && !w.deleted),
      locations: db.locations.filter((l) => l.project_id === projectId && !l.deleted),
    };
  },

  async adminAddUnit(
    projectId: string,
    payload: { code: string; name_fa: string; name_en: string; sort_order?: number },
  ): Promise<{ unit: UnitDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const cleanCode = payload.code.trim().toUpperCase();
    const norm = normalizeCode(cleanCode);
    const existing = db.units.find(
      (u) => u.project_id === projectId && normalizeCode(u.code) === norm,
    );
    if (existing && !existing.deleted) {
      throw new ApiClientError(
        409,
        'UNIT_CODE_EXISTS',
        `کد واحد «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
      );
    }

    let unit: UnitDto & { project_id: string; deleted?: boolean };
    if (existing) {
      existing.deleted = false;
      existing.code = cleanCode;
      existing.name_fa = payload.name_fa.trim();
      existing.name_en = payload.name_en.trim() || cleanCode;
      if (payload.sort_order !== undefined) existing.sort_order = payload.sort_order;
      unit = existing;
    } else {
      unit = {
        id: uuidv7(),
        project_id: projectId,
        code: cleanCode,
        name_fa: payload.name_fa.trim(),
        name_en: payload.name_en.trim() || cleanCode,
        sort_order: payload.sort_order ?? 90,
      };
      db.units.push(unit);
    }

    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'unit', action: existing ? 'reactivate' : 'create', code: unit.code },
    });
    saveDb(db);
    return { unit };
  },

  async adminUpdateUnit(
    projectId: string,
    unitId: string,
    payload: { code?: string; name_fa?: string; name_en?: string; sort_order?: number },
  ): Promise<{ unit: UnitDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const found = db.units.find((u) => u.id === unitId && u.project_id === projectId && !u.deleted);
    if (!found) throw new ApiClientError(404, 'UNIT_NOT_FOUND', 'واحد یافت نشد.');

    const nextCode = payload.code ? payload.code.trim().toUpperCase() : found.code;
    const nextNorm = normalizeCode(nextCode);
    if (
      db.units.some(
        (u) =>
          u.id !== unitId &&
          u.project_id === projectId &&
          !u.deleted &&
          normalizeCode(u.code) === nextNorm,
      )
    ) {
      throw new ApiClientError(
        409,
        'UNIT_CODE_EXISTS',
        `کد واحد «${nextCode}» قبلاً در این پروژه ثبت شده است.`,
      );
    }

    found.code = nextCode;
    if (payload.name_fa !== undefined) found.name_fa = payload.name_fa.trim();
    if (payload.name_en !== undefined) found.name_en = payload.name_en.trim() || nextCode;
    if (payload.sort_order !== undefined) found.sort_order = payload.sort_order;

    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'unit', action: 'update', code: found.code },
    });
    saveDb(db);
    return { unit: { ...found } };
  },

  async adminDeleteUnit(projectId: string, unitId: string): Promise<{ deleted: boolean }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const found = db.units.find((u) => u.id === unitId && u.project_id === projectId && !u.deleted);
    if (!found) throw new ApiClientError(404, 'UNIT_NOT_FOUND', 'واحد یافت نشد.');
    found.deleted = true;
    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'unit', action: 'delete', code: found.code },
    });
    saveDb(db);
    return { deleted: true };
  },

  async adminCreateWarehouse(
    projectId: string,
    payload: { code: string; name_fa: string; name_en: string; type: WarehouseType },
  ): Promise<{ warehouse: WarehouseDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const cleanCode = payload.code.trim().toUpperCase();
    const norm = normalizeCode(cleanCode);
    const existing = db.warehouses.find(
      (w) => w.project_id === projectId && normalizeCode(w.code) === norm,
    );
    if (existing && !existing.deleted) {
      throw new ApiClientError(
        409,
        'WAREHOUSE_CODE_EXISTS',
        `کد زون / انبار «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
      );
    }

    let wh: WarehouseDto & { project_id: string; deleted?: boolean };
    if (existing) {
      existing.deleted = false;
      existing.code = cleanCode;
      existing.name_fa = payload.name_fa.trim();
      existing.name_en = payload.name_en.trim() || cleanCode;
      existing.type = payload.type;
      wh = existing;
    } else {
      wh = {
        id: uuidv7(),
        project_id: projectId,
        code: cleanCode,
        name_fa: payload.name_fa.trim(),
        name_en: payload.name_en.trim() || cleanCode,
        type: payload.type,
      };
      db.warehouses.push(wh);
    }

    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'warehouse', action: existing ? 'reactivate' : 'create', code: wh.code },
    });
    saveDb(db);
    return { warehouse: wh };
  },

  async adminUpdateWarehouse(
    projectId: string,
    warehouseId: string,
    payload: { code?: string; name_fa?: string; name_en?: string; type?: WarehouseType },
  ): Promise<{ warehouse: WarehouseDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const found = db.warehouses.find(
      (w) => w.id === warehouseId && w.project_id === projectId && !w.deleted,
    );
    if (!found) throw new ApiClientError(404, 'WAREHOUSE_NOT_FOUND', 'زون / انبار یافت نشد.');

    const nextCode = payload.code ? payload.code.trim().toUpperCase() : found.code;
    const nextNorm = normalizeCode(nextCode);
    if (
      db.warehouses.some(
        (w) =>
          w.id !== warehouseId &&
          w.project_id === projectId &&
          !w.deleted &&
          normalizeCode(w.code) === nextNorm,
      )
    ) {
      throw new ApiClientError(
        409,
        'WAREHOUSE_CODE_EXISTS',
        `کد زون / انبار «${nextCode}» قبلاً در این پروژه ثبت شده است.`,
      );
    }

    found.code = nextCode;
    if (payload.name_fa !== undefined) found.name_fa = payload.name_fa.trim();
    if (payload.name_en !== undefined) found.name_en = payload.name_en.trim() || nextCode;
    if (payload.type !== undefined) found.type = payload.type;

    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'warehouse', action: 'update', code: found.code },
    });
    saveDb(db);
    return { warehouse: { ...found } };
  },

  async adminDeleteWarehouse(
    projectId: string,
    warehouseId: string,
  ): Promise<{ deleted: boolean }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const found = db.warehouses.find(
      (w) => w.id === warehouseId && w.project_id === projectId && !w.deleted,
    );
    if (!found) throw new ApiClientError(404, 'WAREHOUSE_NOT_FOUND', 'زون / انبار یافت نشد.');
    found.deleted = true;
    for (const loc of db.locations) {
      if (loc.warehouse_id === warehouseId && !loc.deleted) {
        loc.deleted = true;
      }
    }
    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'warehouse', action: 'delete', code: found.code },
    });
    saveDb(db);
    return { deleted: true };
  },

  async adminCreateLocation(
    projectId: string,
    payload: {
      warehouse_id: string;
      code: string;
      level_label?: string | null;
      storage_class_mapna: MapnaStorageClass;
      capacity_notes?: string | null;
    },
  ): Promise<{ location: LocationDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const wh = db.warehouses.find(
      (w) => w.id === payload.warehouse_id && w.project_id === projectId && !w.deleted,
    );
    if (!wh) {
      throw new ApiClientError(404, 'WAREHOUSE_NOT_FOUND', 'زون / انبار انتخاب‌شده یافت نشد.');
    }

    const cleanCode = payload.code.trim().toUpperCase();
    const norm = normalizeCode(cleanCode);
    const existing = db.locations.find(
      (l) => l.project_id === projectId && normalizeCode(l.code) === norm,
    );
    if (existing && !existing.deleted) {
      throw new ApiClientError(
        409,
        'LOCATION_CODE_EXISTS',
        `کد لوکیشن «${cleanCode}» قبلاً در این پروژه ثبت شده است.`,
      );
    }

    let loc: LocationDto & { project_id: string; deleted?: boolean };
    if (existing) {
      existing.deleted = false;
      existing.warehouse_id = payload.warehouse_id;
      existing.code = cleanCode;
      existing.level_label = payload.level_label?.trim() || null;
      existing.storage_class_mapna = payload.storage_class_mapna;
      existing.capacity_notes = payload.capacity_notes?.trim() || null;
      existing.active = true;
      loc = existing;
    } else {
      loc = {
        id: uuidv7(),
        project_id: projectId,
        warehouse_id: payload.warehouse_id,
        parent_id: null,
        code: cleanCode,
        level_label: payload.level_label?.trim() || null,
        storage_class_mapna: payload.storage_class_mapna,
        capacity_notes: payload.capacity_notes?.trim() || null,
        active: true,
      };
      db.locations.push(loc);
    }

    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'location', action: existing ? 'reactivate' : 'create', code: loc.code },
    });
    saveDb(db);
    return { location: loc };
  },

  async adminUpdateLocation(
    projectId: string,
    locationId: string,
    payload: {
      warehouse_id?: string;
      code?: string;
      level_label?: string | null;
      storage_class_mapna?: MapnaStorageClass;
      capacity_notes?: string | null;
    },
  ): Promise<{ location: LocationDto }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const found = db.locations.find(
      (l) => l.id === locationId && l.project_id === projectId && !l.deleted,
    );
    if (!found) throw new ApiClientError(404, 'LOCATION_NOT_FOUND', 'لوکیشن یافت نشد.');

    const nextCode = payload.code ? payload.code.trim().toUpperCase() : found.code;
    const nextNorm = normalizeCode(nextCode);
    if (
      db.locations.some(
        (l) =>
          l.id !== locationId &&
          l.project_id === projectId &&
          !l.deleted &&
          normalizeCode(l.code) === nextNorm,
      )
    ) {
      throw new ApiClientError(
        409,
        'LOCATION_CODE_EXISTS',
        `کد لوکیشن «${nextCode}» قبلاً در این پروژه ثبت شده است.`,
      );
    }

    found.code = nextCode;
    if (payload.warehouse_id !== undefined) found.warehouse_id = payload.warehouse_id;
    if (payload.level_label !== undefined) found.level_label = payload.level_label?.trim() || null;
    if (payload.storage_class_mapna !== undefined) {
      found.storage_class_mapna = payload.storage_class_mapna;
    }
    if (payload.capacity_notes !== undefined) {
      found.capacity_notes = payload.capacity_notes?.trim() || null;
    }

    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'location', action: 'update', code: found.code },
    });
    saveDb(db);
    return { location: { ...found } };
  },

  async adminDeleteLocation(projectId: string, locationId: string): Promise<{ deleted: boolean }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const found = db.locations.find(
      (l) => l.id === locationId && l.project_id === projectId && !l.deleted,
    );
    if (!found) throw new ApiClientError(404, 'LOCATION_NOT_FOUND', 'لوکیشن یافت نشد.');
    found.deleted = true;
    appendAudit(db, {
      event_type: 'master_data_mutated',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: projectId,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { entity: 'location', action: 'delete', code: found.code },
    });
    saveDb(db);
    return { deleted: true };
  },

  async adminListInvites(): Promise<{ invites: InviteListItemDto[] }> {
    const db = loadDb();
    requireOwnerDemoSession(db);
    return {
      invites: db.invites.map((i) => {
        const proj = db.projects.find((p) => p.id === i.project_id);
        return {
          id: i.id,
          project_id: i.project_id,
          project_code: proj?.code ?? 'NK',
          project_name_fa: proj?.name_fa ?? '',
          project_name_en: proj?.name_en ?? '',
          code_prefix: i.code_prefix,
          role: i.role,
          max_uses: i.max_uses,
          uses: i.uses,
          expires_at: i.expires_at,
          auto_approve: i.auto_approve,
          note: i.note,
          revoked_at: i.revoked_at,
          created_at: i.created_at,
        };
      }),
    };
  },

  async adminCreateInvite(payload: {
    project_id: string;
    role: SelfRequestableRole;
    max_uses: number;
    expires_in_hours: number;
    auto_approve: boolean;
    note?: string;
  }): Promise<{ id: string; code: string; expires_at: string }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const proj = db.projects.find((p) => p.id === payload.project_id);
    if (!proj) throw new ApiClientError(404, 'PROJECT_NOT_FOUND', 'پروژه یافت نشد.');
    const code = `INV-${proj.code}-${randomHumanCode(8)}`;
    const nowIso = new Date().toISOString();
    const expires_at = new Date(
      Date.now() + payload.expires_in_hours * 60 * 60 * 1000,
    ).toISOString();
    const id = uuidv7();
    db.invites.unshift({
      id,
      code,
      code_prefix: code.slice(0, 10),
      project_id: proj.id,
      role: payload.role,
      max_uses: payload.max_uses,
      uses: 0,
      expires_at,
      auto_approve: payload.auto_approve,
      note: payload.note?.trim() || null,
      revoked_at: null,
      created_at: nowIso,
    });
    appendAudit(db, {
      event_type: 'invite_created',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: proj.id,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: { role: payload.role, auto_approve: payload.auto_approve },
    });
    saveDb(db);
    return { id, code, expires_at };
  },

  async adminRevokeInvite(inviteId: string): Promise<{ revoked: boolean }> {
    const db = loadDb();
    const { user: actor, session } = requireOwnerDemoSession(db);
    const inv = db.invites.find((i) => i.id === inviteId);
    if (!inv) throw new ApiClientError(404, 'INVITE_NOT_FOUND', 'دعوت‌نامه یافت نشد.');
    inv.revoked_at = new Date().toISOString();
    appendAudit(db, {
      event_type: 'invite_revoked',
      actor_user_id: actor.id,
      target_user_id: null,
      project_id: inv.project_id,
      session_id: session.id,
      device_id: session.device_id,
      success: true,
      reason: null,
      metadata: {},
    });
    saveDb(db);
    return { revoked: true };
  },

  async adminListAuditLogs(filters?: { event_type?: AuthEventType | 'all' }): Promise<{
    logs: AuditLogDto[];
  }> {
    const db = loadDb();
    requireOwnerDemoSession(db);
    const list = db.audit_logs.filter((l) => {
      if (
        filters?.event_type &&
        filters.event_type !== 'all' &&
        l.event_type !== filters.event_type
      ) {
        return false;
      }
      return true;
    });
    return {
      logs: list.map((l) => {
        const actor = l.actor_user_id ? db.users.find((u) => u.id === l.actor_user_id) : undefined;
        const target = l.target_user_id
          ? db.users.find((u) => u.id === l.target_user_id)
          : undefined;
        const ip = l.ip_address || '127.0.0.1';
        return {
          ...l,
          actor_display_fa: actor ? actor.full_name_fa : target ? target.full_name_fa : 'سامانه',
          actor_display_en: actor
            ? actor.full_name_en || actor.email || actor.full_name_fa
            : target
              ? target.full_name_en || target.email || target.full_name_fa
              : 'System',
          target_display_fa: target && target.id !== actor?.id ? target.full_name_fa : null,
          target_display_en:
            target && target.id !== actor?.id
              ? target.full_name_en || target.email || target.full_name_fa
              : null,
          device_display_fa: l.device_id ? `مرورگر وب · ${ip}` : `سامانه · ${ip}`,
          device_display_en: l.device_id ? `Web Browser · ${ip}` : `System · ${ip}`,
        };
      }),
    };
  },

  // --- Phase 2: Legacy Excel Import & Export ---
  async importListProfiles() {
    return demoImports.listProfiles(buildDemoImportContext(loadDb()));
  },
  async importSaveProfile(input: CreateImportMappingProfileInput) {
    return demoImports.saveProfile(buildDemoImportContext(loadDb()), input);
  },
  async importStageFiles(files: readonly File[], profileId?: string) {
    return demoImports.stageFiles(buildDemoImportContext(loadDb()), files, profileId);
  },
  async importStageSynthetic(profileId?: string) {
    return demoImports.stageSynthetic(buildDemoImportContext(loadDb()), profileId);
  },
  async importListBatches() {
    return demoImports.listBatches(buildDemoImportContext(loadDb()));
  },
  async importGetBatch(batchId: string) {
    return demoImports.getBatch(buildDemoImportContext(loadDb()), batchId);
  },
  async importGetBatchRows(
    batchId: string,
    opts?: {
      sheet?: string;
      severity?: string;
      issueCode?: string;
      search?: string;
      page?: number;
      page_size?: number;
    },
  ) {
    return demoImports.getBatchRows(buildDemoImportContext(loadDb()), batchId, opts);
  },
  async importResolveIssue(batchId: string, issueId: string, input: ImportResolutionInput) {
    return demoImports.resolveIssue(buildDemoImportContext(loadDb()), batchId, issueId, input);
  },
  async importBulkResolveIssues(batchId: string, input: ImportBulkResolveInput) {
    return demoImports.bulkResolveIssues(buildDemoImportContext(loadDb()), batchId, input);
  },
  async importCommitBatch(batchId: string) {
    return demoImports.commitBatch(buildDemoImportContext(loadDb()), batchId);
  },
  async importListRecords<S extends ImportSheetType>(
    sheet: S,
    opts?: { search?: string; page?: number; page_size?: number },
  ) {
    return demoImports.listRecords(buildDemoImportContext(loadDb()), sheet, opts);
  },
  async importExportWorkbook(opts?: { includeFinancials?: boolean }) {
    return demoImports.exportWorkbook(buildDemoImportContext(loadDb()), opts);
  },
  async importListPdfLinks() {
    return demoImports.listPdfLinks(buildDemoImportContext(loadDb()));
  },
  async importMatchPdfFiles(files: readonly LegacyPdfFileInput[]) {
    return demoImports.matchPdfFiles(buildDemoImportContext(loadDb()), files);
  },
  async importSavePdfLinks(links: readonly LegacyPdfMatchCandidate[]) {
    return demoImports.savePdfLinks(buildDemoImportContext(loadDb()), links);
  },
  async importDeletePdfLink(linkId: string) {
    return demoImports.deletePdfLink(buildDemoImportContext(loadDb()), linkId);
  },
  async importClearProjectData() {
    const db = loadDb();
    requireOwnerDemoSession(db);
    return demoImports.clearProjectData(buildDemoImportContext(db));
  },

  // --- Phase 3: Live Warehouse Operations ---
  async opsGetSummary() {
    return demoOperations.getSummary(buildDemoOpsContext(loadDb()));
  },
  async opsGetNextNumber(docType: OpsDocType, prefix?: string) {
    return demoOperations.getNextNumber(buildDemoOpsContext(loadDb()), docType, prefix);
  },
  async opsListGuardPreEntries() {
    return demoOperations.listGuardPreEntries(buildDemoOpsContext(loadDb()));
  },
  async opsCreateGuardPreEntry(input: CreateGuardPreEntryInput) {
    return demoOperations.createGuardPreEntry(buildDemoOpsContext(loadDb()), input);
  },
  async opsUpdateGuardPreEntry(id: string, input: UpdateGuardPreEntryInput) {
    return demoOperations.updateGuardPreEntry(buildDemoOpsContext(loadDb()), id, input);
  },
  async opsConvertGuardPreEntryToAn(id: string, input: ConvertGuardPreEntryToAnInput) {
    return demoOperations.convertGuardPreEntryToAn(buildDemoOpsContext(loadDb()), id, input);
  },
  async opsListTemporaryEntries() {
    return demoOperations.listTemporaryEntries(buildDemoOpsContext(loadDb()));
  },
  async opsCreateTemporaryEntry(input: CreateTemporaryEntryInput) {
    return demoOperations.createTemporaryEntry(buildDemoOpsContext(loadDb()), input);
  },
  async opsRecordTemporaryExit(id: string, input: RecordTempExitInput) {
    return demoOperations.recordTemporaryExit(buildDemoOpsContext(loadDb()), id, input);
  },
  async opsListArrivals() {
    return demoOperations.listArrivals(buildDemoOpsContext(loadDb()));
  },
  async opsGetArrival(id: string) {
    return demoOperations.getArrival(buildDemoOpsContext(loadDb()), id);
  },
  async opsCreateArrival(input: CreateArrivalInput) {
    return demoOperations.createArrival(buildDemoOpsContext(loadDb()), input);
  },
  async opsPostArrival(id: string) {
    return demoOperations.postArrival(buildDemoOpsContext(loadDb()), id);
  },
  async opsReverseArrival(id: string, reason?: string) {
    return demoOperations.reverseArrival(buildDemoOpsContext(loadDb()), id, reason);
  },
  async opsListOpis() {
    return demoOperations.listOpis(buildDemoOpsContext(loadDb()));
  },
  async opsGetOpi(id: string) {
    return demoOperations.getOpi(buildDemoOpsContext(loadDb()), id);
  },
  async opsCreateOpi(input: CreateOpiInput) {
    return demoOperations.createOpi(buildDemoOpsContext(loadDb()), input);
  },
  async opsPostOpi(id: string) {
    return demoOperations.postOpi(buildDemoOpsContext(loadDb()), id);
  },
  async opsReverseOpi(id: string, reason?: string) {
    return demoOperations.reverseOpi(buildDemoOpsContext(loadDb()), id, reason);
  },
  async opsListGcvs() {
    return demoOperations.listGcvs(buildDemoOpsContext(loadDb()));
  },
  async opsGetGcv(id: string) {
    return demoOperations.getGcv(buildDemoOpsContext(loadDb()), id);
  },
  async opsCreateGcv(input: CreateGcvInput) {
    return demoOperations.createGcv(buildDemoOpsContext(loadDb()), input);
  },
  async opsPostGcv(id: string) {
    return demoOperations.postGcv(buildDemoOpsContext(loadDb()), id);
  },
  async opsReverseGcv(id: string, reason?: string) {
    return demoOperations.reverseGcv(buildDemoOpsContext(loadDb()), id, reason);
  },
  async opsListMivs() {
    return demoOperations.listMivs(buildDemoOpsContext(loadDb()));
  },
  async opsGetMiv(id: string) {
    return demoOperations.getMiv(buildDemoOpsContext(loadDb()), id);
  },
  async opsCreateMiv(input: CreateMivRequestInput) {
    return demoOperations.createMiv(buildDemoOpsContext(loadDb()), input);
  },
  async opsCreateMivIssue(id: string, input: CreateMivIssueInput) {
    return demoOperations.createMivIssue(buildDemoOpsContext(loadDb()), id, input);
  },
  async opsCancelMiv(id: string, reason?: string) {
    return demoOperations.cancelMiv(buildDemoOpsContext(loadDb()), id, reason);
  },
  async opsListSmrs() {
    return demoOperations.listSmrs(buildDemoOpsContext(loadDb()));
  },
  async opsGetSmr(id: string) {
    return demoOperations.getSmr(buildDemoOpsContext(loadDb()), id);
  },
  async opsCreateSmr(input: CreateSmrInput) {
    return demoOperations.createSmr(buildDemoOpsContext(loadDb()), input);
  },
  async opsPostSmr(id: string) {
    return demoOperations.postSmr(buildDemoOpsContext(loadDb()), id);
  },
  async opsReverseSmr(id: string, reason?: string) {
    return demoOperations.reverseSmr(buildDemoOpsContext(loadDb()), id, reason);
  },
  async opsCalculateBmr(filters: BmrFilterQuery) {
    return demoOperations.calculateBmr(buildDemoOpsContext(loadDb()), filters);
  },
  async opsListBmrs() {
    return demoOperations.listBmrs(buildDemoOpsContext(loadDb()));
  },
  async opsCreateBmr(input: CreateBmrReportInput) {
    return demoOperations.createBmr(buildDemoOpsContext(loadDb()), input);
  },
  async opsGetLotLedger(lotId: string) {
    return demoOperations.getLotLedger(buildDemoOpsContext(loadDb()), lotId);
  },

  // --- Phase 4: Control, Discrepancies, Inventory Count, Procurement & Sync ---
  async controlSummary() {
    return demoControl.summary(buildDemoControlContext(loadDb()));
  },
  async controlNextNumber(docType: ControlDocType, prefix?: string) {
    return demoControl.nextNumber(buildDemoControlContext(loadDb()), docType, prefix);
  },
  async controlListMers() {
    return demoControl.listMers(buildDemoControlContext(loadDb()));
  },
  async controlGetMer(id: string) {
    return demoControl.getMer(buildDemoControlContext(loadDb()), id);
  },
  async controlCreateMer(input: CreateMerInput) {
    return demoControl.createMer(buildDemoControlContext(loadDb()), input);
  },
  async controlResolveMer(id: string, input: ResolveMerInput) {
    return demoControl.resolveMer(buildDemoControlContext(loadDb()), id, input);
  },
  async controlReverseMer(id: string, reason?: string) {
    return demoControl.reverseMer(buildDemoControlContext(loadDb()), id, reason);
  },
  async controlListDaors() {
    return demoControl.listDaors(buildDemoControlContext(loadDb()));
  },
  async controlGetDaor(id: string) {
    return demoControl.getDaor(buildDemoControlContext(loadDb()), id);
  },
  async controlCreateDaor(input: CreateDaorInput) {
    return demoControl.createDaor(buildDemoControlContext(loadDb()), input);
  },
  async controlUpdateDaorInsurance(id: string, input: UpdateDaorInsuranceInput) {
    return demoControl.updateDaorInsurance(buildDemoControlContext(loadDb()), id, input);
  },
  async controlResolveDaor(id: string, input: ResolveDaorInput) {
    return demoControl.resolveDaor(buildDemoControlContext(loadDb()), id, input);
  },
  async controlReverseDaor(id: string, reason?: string) {
    return demoControl.reverseDaor(buildDemoControlContext(loadDb()), id, reason);
  },
  async controlListMnfs() {
    return demoControl.listMnfs(buildDemoControlContext(loadDb()));
  },
  async controlGetMnf(id: string) {
    return demoControl.getMnf(buildDemoControlContext(loadDb()), id);
  },
  async controlCreateMnf(input: CreateMnfInput) {
    return demoControl.createMnf(buildDemoControlContext(loadDb()), input);
  },
  async controlUpdateMnfStatus(id: string, input: UpdateMnfStatusInput) {
    return demoControl.updateMnfStatus(buildDemoControlContext(loadDb()), id, input);
  },
  async controlListUnidentified() {
    return demoControl.listUnidentified(buildDemoControlContext(loadDb()));
  },
  async controlCreateUnidentified(input: CreateUnidentifiedInput) {
    return demoControl.createUnidentified(buildDemoControlContext(loadDb()), input);
  },
  async controlUpdateUnidentified(id: string, input: UpdateUnidentifiedInput) {
    return demoControl.updateUnidentified(buildDemoControlContext(loadDb()), id, input);
  },
  async controlListReps() {
    return demoControl.listReps(buildDemoControlContext(loadDb()));
  },
  async controlGetRep(id: string) {
    return demoControl.getRep(buildDemoControlContext(loadDb()), id);
  },
  async controlCreateRep(input: CreateRepInput) {
    return demoControl.createRep(buildDemoControlContext(loadDb()), input);
  },
  async controlPostRep(id: string) {
    return demoControl.postRep(buildDemoControlContext(loadDb()), id);
  },
  async controlReverseRep(id: string, reason?: string) {
    return demoControl.reverseRep(buildDemoControlContext(loadDb()), id, reason);
  },
  async controlListResupplyObligations() {
    return demoControl.listResupplyObligations(buildDemoControlContext(loadDb()));
  },
  async controlGetResupplyObligation(id: string) {
    return demoControl.getResupplyObligation(buildDemoControlContext(loadDb()), id);
  },
  async controlCreateResupplyObligation(input: CreateResupplyObligationInput) {
    return demoControl.createResupplyObligation(buildDemoControlContext(loadDb()), input);
  },
  async controlRecordResupplyReceipt(id: string, input: RecordResupplyReceiptInput) {
    return demoControl.recordResupplyReceipt(buildDemoControlContext(loadDb()), id, input);
  },
  async controlListLocationMoves() {
    return demoControl.listLocationMoves(buildDemoControlContext(loadDb()));
  },
  async controlGetLocationMove(id: string) {
    return demoControl.getLocationMove(buildDemoControlContext(loadDb()), id);
  },
  async controlCreateLocationMove(input: CreateLocationMoveInput) {
    return demoControl.createLocationMove(buildDemoControlContext(loadDb()), input);
  },
  async controlPostLocationMove(id: string) {
    return demoControl.postLocationMove(buildDemoControlContext(loadDb()), id);
  },
  async controlReverseLocationMove(id: string, reason?: string) {
    return demoControl.reverseLocationMove(buildDemoControlContext(loadDb()), id, reason);
  },
  async controlListStockCounts() {
    return demoControl.listStockCounts(buildDemoControlContext(loadDb()));
  },
  async controlGetStockCount(id: string) {
    return demoControl.getStockCount(buildDemoControlContext(loadDb()), id);
  },
  async controlCreateStockCount(input: CreateStockCountInput) {
    return demoControl.createStockCount(buildDemoControlContext(loadDb()), input);
  },
  async controlApproveStockCount(id: string, approvalNotes?: string) {
    return demoControl.approveStockCount(buildDemoControlContext(loadDb()), id, approvalNotes);
  },
  async controlRejectStockCount(id: string, reason: string) {
    return demoControl.rejectStockCount(buildDemoControlContext(loadDb()), id, reason);
  },
  async controlReverseStockCount(id: string, reason?: string) {
    return demoControl.reverseStockCount(buildDemoControlContext(loadDb()), id, reason);
  },
  async controlListPurchaseRequests() {
    return demoControl.listPurchaseRequests(buildDemoControlContext(loadDb()));
  },
  async controlGetPurchaseRequest(id: string) {
    return demoControl.getPurchaseRequest(buildDemoControlContext(loadDb()), id);
  },
  async controlCreatePurchaseRequest(input: CreatePurchaseRequestInput) {
    return demoControl.createPurchaseRequest(buildDemoControlContext(loadDb()), input);
  },
  async controlUpdatePurchaseRequestStatus(id: string, input: UpdatePurchaseRequestStatusInput) {
    return demoControl.updatePurchaseRequestStatus(buildDemoControlContext(loadDb()), id, input);
  },
  async controlListMrs() {
    return demoControl.listMrs(buildDemoControlContext(loadDb()));
  },
  async controlCreateMr(input: CreateMrInput) {
    return demoControl.createMr(buildDemoControlContext(loadDb()), input);
  },
  async controlUpdateMrStatus(id: string, input: UpdateMrStatusInput) {
    return demoControl.updateMrStatus(buildDemoControlContext(loadDb()), id, input);
  },
  async controlListLiquidity() {
    return demoControl.listLiquidity(buildDemoControlContext(loadDb()));
  },
  async controlCreateLiquidity(input: CreateLiquidityInput) {
    return demoControl.createLiquidity(buildDemoControlContext(loadDb()), input);
  },
  async controlUpdateLiquidity(id: string, input: UpdateLiquidityInput) {
    return demoControl.updateLiquidity(buildDemoControlContext(loadDb()), id, input);
  },
  async syncPull(since = 0, limit = 200) {
    return demoControl.syncPull(buildDemoControlContext(loadDb()), since, limit);
  },
  async syncSendCommands(batch: CommandBatch) {
    return demoControl.syncCommands(buildDemoControlContext(loadDb()), batch);
  },
};
