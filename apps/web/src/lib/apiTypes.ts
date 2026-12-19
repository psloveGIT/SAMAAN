import type {
  AuthEventType,
  EntityAlias,
  ImportBatch,
  ImportCommitResult,
  ImportIssue,
  ImportIssueSeverity,
  ImportMappingProfile,
  ImportSheetType,
  ImportStageSummary,
  ImportStagingRow,
  ImportStagingRowStatus,
  LegacyPdfAttachment,
  LegacyPdfMatchCandidate,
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

// --- Phase 2: Legacy Excel Import & Export DTOs ---
export interface ImportProfilesResponseDto {
  profiles: ImportMappingProfile[];
  aliases: EntityAlias[];
}

export interface ImportStageResponseDto {
  batch: ImportBatch;
  summary: ImportStageSummary;
}

export interface ImportIssueCodeSummaryDto {
  rule_code: string;
  severity: ImportIssueSeverity;
  open_count: number;
  total_count: number;
}

export interface ImportRowsResponseDto {
  page: number;
  page_size: number;
  total: number;
  financials_redacted: boolean;
  issue_codes: ImportIssueCodeSummaryDto[];
  matching_open_warnings: number;
  matching_open_errors: number;
  rows: ImportStagingRow[];
}

export interface ResolveImportIssueResponseDto {
  issue: ImportIssue | null;
  row_status: ImportStagingRowStatus | null;
  batch: ImportBatch | null;
}

export interface BulkResolveImportIssuesResponseDto {
  resolved_count: number;
  affected_rows: number;
  batch: ImportBatch | null;
}

export interface LegacyInTransitRecordDto {
  id: string;
  project_id: string;
  source_row_no: number | null;
  release_no: string | null;
  release_date: string | null;
  supplier_name: string | null;
  dispatch_origin: string | null;
  packing_list_no: string | null;
  package_no: string | null;
  description: string | null;
  system_name: string | null;
  subsystem_name: string | null;
  unit_code: string | null;
  carrier_name: string | null;
  waybill_no: string | null;
  vehicle_plate: string | null;
  freight_amount_irr: string | null;
  status: string;
  custom_fields: Record<string, unknown>;
  created_at: string;
}

export interface LegacyGeneralRecordDto {
  id: string;
  project_id: string;
  source_row_no: number | null;
  arrival_date: string | null;
  release_no: string | null;
  arrival_notice_no: string | null;
  is_hand_carry: boolean;
  supplier_name: string | null;
  packing_list_no: string | null;
  package_count: number | null;
  packaging_type: string | null;
  shipment_gross_weight_kg: string | null;
  shipment_net_weight_kg: string | null;
  scale_weight_kg: string | null;
  length_mm: string | null;
  width_mm: string | null;
  height_mm: string | null;
  strategy_doc_no: string | null;
  invoice_no: string | null;
  remarks: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
}

export interface LegacyMivChildDto {
  id: string;
  entry_type: 'issue' | 'return';
  seq_no: number;
  doc_no: string;
  doc_date: string | null;
  doc_date_raw: string | null;
  qty: string | null;
  is_legacy_aggregated: boolean;
  pairing_warning: boolean;
}

export interface LegacyDetailRecordDto {
  id: string;
  project_id: string;
  source_row_no: number | null;
  unit_code: string | null;
  system_name: string | null;
  subsystem_name: string | null;
  location_code: string | null;
  storage_class: MapnaStorageClass | null;
  supplier_name: string | null;
  dispatch_origin: string | null;
  contract_no: string | null;
  release_no: string | null;
  arrival_notice_no: string | null;
  arrival_date: string | null;
  packing_list_no: string | null;
  package_no: string | null;
  item_no: string | null;
  tag_kks: string | null;
  material_code: string | null;
  drawing_no: string | null;
  description_en: string | null;
  description_fa: string | null;
  technical_info: string | null;
  uom: string | null;
  qty_packing_list: string | null;
  qty_received: string | null;
  qty_damaged: string | null;
  qty_gcv: string | null;
  qty_miv: string | null;
  qty_smr: string | null;
  qty_balance: string | null;
  opi_status: string | null;
  opi_no: string | null;
  opi_date: string | null;
  mer_status: string | null;
  mer_no: string | null;
  contractor_name: string | null;
  gcv_no: string | null;
  gcv_date: string | null;
  miv_no_raw: string | null;
  miv_date_raw: string | null;
  smr_no_raw: string | null;
  bmr_no: string | null;
  balance_status: string | null;
  remarks: string | null;
  custom_fields: Record<string, unknown>;
  legacy_mivs: LegacyMivChildDto[];
  ledger_balances: Record<string, string>;
  created_at: string;
}

export interface LegacyLiquidityRecordDto {
  id: string;
  project_id: string;
  source_row_no: number | null;
  request_no: string | null;
  request_date: string | null;
  shipment_no: string | null;
  payee_name: string | null;
  freight_amount_irr: string | null;
  unloading_amount_irr: string | null;
  total_amount_irr: string | null;
  settlement_date: string | null;
  remarks: string | null;
  custom_fields: Record<string, unknown>;
  created_at: string;
}

export type LegacyRecordBySheet = {
  in_transit: LegacyInTransitRecordDto;
  general: LegacyGeneralRecordDto;
  detail: LegacyDetailRecordDto;
  freight_liquidity: LegacyLiquidityRecordDto;
};

export interface ImportRecordsResponseDto<S extends ImportSheetType = ImportSheetType> {
  sheet: S;
  page: number;
  page_size: number;
  total: number;
  financials_redacted: boolean;
  records: Array<LegacyRecordBySheet[S]>;
}

export interface ExportLegacyWorkbookResultDto {
  blob: Blob;
  filename: string;
  financials_included: boolean;
}

export interface ClearImportProjectDataResponseDto {
  cleared: boolean;
  project_id: string;
  deleted_counts: {
    batches: number;
    staging_rows: number;
    issues: number;
    in_transit: number;
    general: number;
    detail: number;
    legacy_mivs: number;
    stock_moves: number;
    freight_liquidity: number;
    pdf_links: number;
  };
}

export type { ImportCommitResult, LegacyPdfAttachment, LegacyPdfMatchCandidate };
