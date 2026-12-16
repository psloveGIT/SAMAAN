import type {
  AuthEventType,
  MapnaStorageClass,
  PartyRole,
  Permission,
  ProjectStatus,
  RegistrationMode,
  Role,
  SelfRequestableRole,
  SessionLimitReachedDetails,
  UserStatus,
  WarehouseType,
} from '@samaan/shared';

export interface SafeUserDto {
  id: string;
  full_name_fa: string;
  full_name_en: string | null;
  mobile: string;
  email: string | null;
  username: string | null;
  job_title: string | null;
  organization_text: string | null;
  status: UserStatus;
  is_owner: boolean;
  allow_multi_session: boolean;
  max_active_sessions: number;
  trusted_email_badge: boolean;
  must_change_password: boolean;
  deactivated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserMembershipDto {
  id: string;
  project_id: string;
  project_code: string;
  project_name_fa: string;
  project_name_en?: string;
  role: Role;
  status: 'pending' | 'active' | 'rejected' | 'suspended' | 'expired';
  expires_at: string | null;
}

export interface SessionSummaryDto {
  id: string;
  device_id: string;
  device_label: string | null;
  ip_address?: string | null;
  user_agent?: string | null;
  active_project_id: string | null;
  created_at?: string;
  last_seen_at?: string;
  expires_at: string;
  is_current?: boolean;
}

export interface QuickUnlockStatusDto {
  pin_configured: boolean;
  pin_expires_at: string | null;
  passkey_count: number;
}

export interface MeResponseDto {
  user: SafeUserDto;
  pending_approval: boolean;
  session: SessionSummaryDto;
  quick_unlock: QuickUnlockStatusDto;
  memberships: UserMembershipDto[];
}

export type SessionProbeResponseDto =
  | ({ authenticated: true } & MeResponseDto)
  | {
      authenticated: false;
      user: null;
      pending_approval: false;
      session: null;
      quick_unlock: QuickUnlockStatusDto;
      memberships: UserMembershipDto[];
    };

export interface LoginResponseDto {
  access_token: string;
  csrf_token: string;
  pending_approval: boolean;
  revoked_session_ids: string[];
  session: SessionSummaryDto;
  user: SafeUserDto;
  memberships: UserMembershipDto[];
}

export interface CaptchaResponseDto {
  captcha_id: string;
  question_fa: string;
  question_en: string;
  expires_at: string;
}

export interface PublicProjectOptionDto {
  id: string;
  code: string;
  name_fa: string;
  name_en: string;
  registration_mode: RegistrationMode;
  organization_id: string;
  organization_code: string;
  organization_name_fa: string;
  organization_name_en: string;
}

export interface RegisterResponseDto {
  user: SafeUserDto;
  registration_request_id: string;
  project_id: string;
  verification_required: boolean;
  verification_channel: 'email' | 'sms' | null;
  auto_approved: boolean;
  /** Strictly populated only in local dev / static Demo Mode without SMTP */
  dev_otp_hint?: string;
}

export interface OtpVerifyResponseDto {
  verified: boolean;
  purpose: 'registration' | 'password_reset' | 'verify_contact';
  user_status: UserStatus | null;
}

export interface OrganizationDto {
  id: string;
  code: string;
  name_fa: string;
  name_en: string;
}

export interface UnitDto {
  id: string;
  project_id?: string;
  code: string;
  name_fa: string;
  name_en: string;
  sort_order: number;
}

export interface WarehouseDto {
  id: string;
  code: string;
  name_fa: string;
  name_en: string;
  type: WarehouseType;
}

export interface LocationDto {
  id: string;
  warehouse_id: string;
  parent_id: string | null;
  code: string;
  level_label: string | null;
  storage_class_mapna: MapnaStorageClass;
  capacity_notes: string | null;
  active: boolean;
}

export interface PartyDto {
  id: string;
  name_fa: string;
  name_en: string;
  short_code: string;
  roles: PartyRole[];
}

export interface AccessibleProjectDto {
  id: string;
  code: string;
  name_fa: string;
  name_en: string;
  status: ProjectStatus;
  organization_id: string;
  organization_code: string;
  organization_name_fa: string;
  organization_name_en: string;
}

export interface TenancyContextDto {
  user_id: string;
  organization: OrganizationDto | null;
  project: {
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
  };
  role: Role;
  permissions: Permission[];
  can_view_financials: boolean;
  units: UnitDto[];
  warehouses: WarehouseDto[];
  locations: LocationDto[];
  parties: PartyDto[];
  accessible_projects: AccessibleProjectDto[];
}

export interface AdminUserDto extends SafeUserDto {
  active_session_count: number;
  memberships: UserMembershipDto[];
}

export interface AdminProjectDto {
  id: string;
  organization_id: string;
  organization_code: string;
  organization_name_fa: string;
  organization_name_en?: string;
  code: string;
  name_fa: string;
  name_en: string;
  status: ProjectStatus;
  registration_mode: RegistrationMode;
  trusted_email_domains: string[];
}

export interface InviteListItemDto {
  id: string;
  project_id: string;
  project_code: string;
  project_name_fa: string;
  project_name_en?: string;
  code_prefix: string;
  role: SelfRequestableRole;
  max_uses: number;
  uses: number;
  expires_at: string;
  auto_approve: boolean;
  note: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuditLogDto {
  id: string;
  event_type: AuthEventType;
  actor_user_id: string | null;
  target_user_id: string | null;
  actor_display_fa?: string;
  actor_display_en?: string;
  target_display_fa?: string | null;
  target_display_en?: string | null;
  device_display_fa?: string;
  device_display_en?: string;
  project_id: string | null;
  session_id: string | null;
  device_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  success: boolean;
  reason: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get sessionLimitDetails(): SessionLimitReachedDetails | null {
    if (
      this.code !== 'SESSION_LIMIT_REACHED' ||
      !this.details ||
      typeof this.details !== 'object'
    ) {
      return null;
    }
    return this.details as SessionLimitReachedDetails;
  }
}

export type QuickDemoAccountKey = 'owner' | 'storekeeper' | 'viewer';
