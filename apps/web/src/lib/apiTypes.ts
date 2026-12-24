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

// --- Phase 3: Live Warehouse Operations DTOs ---

export type OpsDocTypeKey =
  | 'guard_pre_entry'
  | 'temporary_entry'
  | 'arrival'
  | 'opi'
  | 'gcv'
  | 'miv'
  | 'smr'
  | 'bmr';

export interface OpsRecentDocDto {
  id: string;
  doc_type: 'arrival' | 'opi' | 'gcv' | 'miv' | 'smr';
  doc_no: string;
  status: string;
  doc_date: string;
  created_at: string;
}

export interface OpsSummaryDto {
  as_of_date: string;
  guard_pre_entry_enabled: boolean;
  pending_pre_entries: number;
  open_temp_entries: number;
  overdue_temp_entries: number;
  awaiting_opi_lots: number;
  awaiting_opi_15d: number;
  awaiting_opi_30d: number;
  draft_opi_docs: number;
  active_partial_mivs: number;
  open_miv_requests: number;
  open_quarantine_lots: number;
  recent_documents: OpsRecentDocDto[];
}

export interface OpsNextNumberDto {
  doc_type: OpsDocTypeKey;
  prefix: string;
  next_no: string;
}

export interface OpsGuardPreEntryDto {
  id: string;
  projectId: string;
  permitNo: string;
  permitDate: string;
  inTransitRecordId: string | null;
  supplierName: string | null;
  carrierName: string | null;
  vehiclePlate: string | null;
  driverName: string | null;
  billOfLadingNo: string | null;
  packageCountDeclared: number | null;
  grossWeightDeclaredKg: string | null;
  securityOfficerName: string | null;
  remarks: string | null;
  status: 'draft' | 'verified' | 'converted_to_arrival' | 'cancelled';
  linkedArrivalId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpsTemporaryEntryLineDto {
  id: string;
  temporaryEntryId: string;
  lineNo: number;
  description: string;
  serialOrPlate: string | null;
  uom: string;
  qtyIn: string;
  qtyReturned: string;
  remarks: string | null;
}

export interface OpsTemporaryEntryExitDto {
  id: string;
  temporaryEntryId: string;
  exitDate: string;
  exitPermitNo: string | null;
  receiverName: string | null;
  linesJson: Array<{ line_id: string; description: string; qty_exit: string }>;
  remarks: string | null;
  createdAt: string;
}

export interface OpsTemporaryEntryDto {
  id: string;
  projectId: string;
  entryNo: string;
  guardPermitNo: string | null;
  entryDate: string;
  partyId: string | null;
  partyName: string;
  vehiclePlate: string | null;
  driverName: string | null;
  returnDueDate: string | null;
  status: 'open' | 'partially_returned' | 'closed';
  closedAt: string | null;
  remarks: string | null;
  is_overdue: boolean;
  lines: OpsTemporaryEntryLineDto[];
  exits: OpsTemporaryEntryExitDto[];
  createdAt: string;
  updatedAt: string;
}

export interface OpsLotBucketBalancesDto {
  unopened_org: string;
  good_org: string;
  quarantine_org: string;
  unopened_contractor: string;
  good_contractor: string;
  quarantine_contractor: string;
  site_installed: string;
  total_on_hand: string;
}

export interface OpsArrivalDto {
  id: string;
  projectId: string;
  anNo: string;
  arrivalDate: string;
  sourceType: 'in_transit' | 'guard_pre_entry' | 'hand_carry' | 'local_mr' | 'direct';
  inTransitRecordId: string | null;
  guardPreEntryId: string | null;
  isHandCarry: boolean;
  supplierName: string | null;
  releaseNo: string | null;
  packingListNo: string | null;
  waybillNo: string | null;
  vehiclePlate: string | null;
  driverName: string | null;
  carrierName: string | null;
  unitCode: string | null;
  unloadingPlace: string | null;
  packageCount: number | null;
  packagingType: string | null;
  grossWeightKg: string | null;
  netWeightKg: string | null;
  scaleWeightKg: string | null;
  lengthMm: string | null;
  widthMm: string | null;
  heightMm: string | null;
  status: 'draft' | 'posted' | 'cancelled';
  postedAt: string | null;
  reversalReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpsArrivalLineDto {
  id: string;
  arrivalNoticeId: string;
  lineNo: number;
  lotId: string | null;
  packageNo: string | null;
  itemNo: string | null;
  tagKks: string | null;
  materialCode: string | null;
  descriptionEn: string;
  descriptionFa: string | null;
  technicalInfo: string | null;
  uom: string;
  qtyPackingList: string | null;
  qtyArrived: string;
  grossWeightKg: string | null;
  netWeightKg: string | null;
  unitCode: string | null;
  systemName: string | null;
  subsystemName: string | null;
  locationCode: string | null;
  storageClass: MapnaStorageClass | null;
  isSparePart: boolean;
  remarks: string | null;
  lot_balances?: OpsLotBucketBalancesDto | null;
}

export interface OpsArrivalDetailDto extends OpsArrivalDto {
  lines: OpsArrivalLineDto[];
}

export interface OpsOpiDto {
  id: string;
  projectId: string;
  opiNo: string;
  opiDate: string;
  arrivalNoticeId: string | null;
  inspectorName: string | null;
  hasDiscrepancy: boolean;
  autoIssueGcv: boolean;
  gcvNoRequested: string | null;
  gcvContractorName: string | null;
  linkedGcvId: string | null;
  status: 'draft' | 'posted' | 'cancelled';
  postedAt: string | null;
  reversalReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpsOpiLineDto {
  id: string;
  opiRecordId: string;
  lineNo: number;
  lotId: string;
  arrivalNoticeLineId: string | null;
  sourceOwnerBucket: 'org' | 'contractor';
  qtyGood: string;
  qtyQuarantine: string;
  gcvQty: string | null;
  heatBatchNo: string | null;
  expiryDate: string | null;
  drumNo: string | null;
  cableStartM: string | null;
  cableEndM: string | null;
  bareCopperWeightKg: string | null;
  storageClass: MapnaStorageClass | null;
  locationCode: string | null;
  isSparePart: boolean | null;
  hasDiscrepancy: boolean;
  discrepancyNotes: string | null;
  remarks: string | null;
}

export interface OpsOpiDetailDto extends OpsOpiDto {
  lines: OpsOpiLineDto[];
}

export interface OpsGcvDto {
  id: string;
  projectId: string;
  gcvNo: string;
  gcvDate: string;
  contractorId: string | null;
  contractorName: string;
  opiRecordId: string | null;
  receiverName: string | null;
  status: 'draft' | 'posted' | 'cancelled';
  postedAt: string | null;
  reversalReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpsGcvLineDto {
  id: string;
  gcvVoucherId: string;
  lineNo: number;
  lotId: string;
  qty: string;
  qualityBucket: 'good' | 'unopened';
  remarks: string | null;
}

export interface OpsGcvDetailDto extends OpsGcvDto {
  lines: OpsGcvLineDto[];
}

export interface OpsMivDto {
  id: string;
  projectId: string;
  mivNo: string;
  requestDate: string;
  contractorId: string | null;
  contractorName: string | null;
  requesterName: string;
  unitCode: string | null;
  systemName: string | null;
  issuanceMode: 'full' | 'partial';
  status: 'draft' | 'approved' | 'partially_issued' | 'fully_issued' | 'cancelled';
  cancelReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpsMivRequestLineDto {
  id: string;
  mivRequestId: string;
  lineNo: number;
  lotId: string;
  requestedQty: string;
  issuedQty: string;
  sourceOwnerBucket: 'org' | 'contractor';
  sourceQualityBucket: 'good' | 'quarantine';
  remarks: string | null;
  lot_balances?: OpsLotBucketBalancesDto | null;
}

export interface OpsMivIssueLineDto {
  id: string;
  mivIssueId: string;
  mivRequestLineId: string;
  lotId: string;
  issuedQty: string;
  sourceOwnerBucket: 'org' | 'contractor';
  sourceQualityBucket: 'good' | 'quarantine';
}

export interface OpsMivIssueDto {
  id: string;
  mivRequestId: string;
  issueSeq: number;
  issueNo: string;
  issueDate: string;
  receiverName: string;
  status: 'posted' | 'reversed';
  spareOverrideReason: string | null;
  quarantineOverrideReason: string | null;
  remarks: string | null;
  postedAt: string;
  lines: OpsMivIssueLineDto[];
}

export interface OpsMivDetailDto extends OpsMivDto {
  lines: OpsMivRequestLineDto[];
  issues: OpsMivIssueDto[];
  stock_moves_created?: number;
}

export interface OpsSmrDto {
  id: string;
  projectId: string;
  smrNo: string;
  returnDate: string;
  contractorId: string | null;
  contractorName: string | null;
  targetOwnerBucket: 'contractor' | 'org';
  releaseNoteNo: string | null;
  status: 'draft' | 'posted' | 'cancelled';
  postedAt: string | null;
  reversalReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpsSmrLineDto {
  id: string;
  smrReturnId: string;
  lineNo: number;
  lotId: string;
  qtyReturned: string;
  conditionGrade: 'good' | 'quarantine' | 'scrap';
  returnReason: string | null;
  remarks: string | null;
}

export interface OpsSmrDetailDto extends OpsSmrDto {
  lines: OpsSmrLineDto[];
}

export interface OpsBmrSummaryDto {
  received: string;
  org_unopened: string;
  org_good: string;
  org_quarantine: string;
  org_balance: string;
  contractor_unopened: string;
  contractor_good: string;
  contractor_quarantine: string;
  contractor_balance: string;
  quarantine_balance: string;
  site_issued: string;
  smr_returned: string;
  net_consumed: string;
}

export interface OpsBmrLineDto extends OpsBmrSummaryDto {
  lot_id: string;
  unit_code: string | null;
  supplier_name: string | null;
  contractor_name: string | null;
  packing_list_no: string | null;
  package_no: string | null;
  item_no: string | null;
  tag_kks: string | null;
  description_en: string | null;
  uom: string | null;
  storage_class: string | null;
  location_code: string | null;
  is_spare_part: boolean;
  arrival_date?: string | null;
}

export interface OpsBmrCalculationDto {
  filters: {
    unit_code?: string | null;
    contractor_name?: string | null;
    supplier_name?: string | null;
    lot_id?: string | null;
  };
  summary: OpsBmrSummaryDto;
  lines: OpsBmrLineDto[];
  lot_count: number;
}

export interface OpsBmrReportDto {
  id: string;
  projectId: string;
  bmrNo: string;
  reportDate: string;
  title: string | null;
  filterJson: Record<string, unknown>;
  summaryJson: OpsBmrSummaryDto;
  linesJson: OpsBmrLineDto[];
  status: 'draft' | 'finalized';
  finalizedAt: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface OpsLotSummaryDto {
  id: string;
  projectId: string;
  unitCode: string | null;
  systemName: string | null;
  subsystemName: string | null;
  locationCode: string | null;
  storageClass: MapnaStorageClass | null;
  supplierName: string | null;
  contractorName: string | null;
  arrivalNoticeNo: string | null;
  arrivalDate: string | null;
  packingListNo: string | null;
  packageNo: string | null;
  itemNo: string | null;
  tagKks: string | null;
  materialCode: string | null;
  descriptionEn: string | null;
  descriptionFa: string | null;
  uom: string | null;
  heatBatchNo: string | null;
  expiryDate: string | null;
  drumNo: string | null;
  cableStartM: string | null;
  cableEndM: string | null;
  bareCopperWeightKg: string | null;
  qcStatus: string | null;
  hasDiscrepancy: boolean | null;
  isSparePart: boolean;
  opiStatus: string | null;
  opiNo: string | null;
  gcvNo: string | null;
  smrNoRaw: string | null;
}

export interface OpsStockMoveDto {
  id: string;
  move_type: string;
  owner_bucket: 'org' | 'contractor' | 'site_installed';
  quality_bucket: 'unopened' | 'good' | 'quarantine';
  qty_delta: string;
  ref_doc_type: string | null;
  ref_doc_no: string | null;
  ref_doc_id: string | null;
  reversal_of_move_id: string | null;
  party_name: string | null;
  location_code: string | null;
  note: string | null;
  is_legacy_baseline: boolean;
  created_by: string | null;
  created_at: string;
}

export interface OpsLotLedgerDto {
  lot: OpsLotSummaryDto;
  balances: OpsLotBucketBalancesDto;
  moves: OpsStockMoveDto[];
}

// ============================================================================
// Phase 4 — Control, Discrepancies, Inventory Count, Procurement & Sync DTOs
// ============================================================================

export type ControlDocTypeDto =
  | 'mer'
  | 'daor'
  | 'mnf'
  | 'unidentified'
  | 'rep'
  | 'location_move'
  | 'stock_count'
  | 'purchase_request'
  | 'mr';

export interface ControlDaorInsuranceAlertDto {
  id: string;
  daor_no: string;
  discovered_on: string;
  deadline_date: string;
  days_elapsed: number;
  days_remaining: number;
  severity: 'none' | 'warning' | 'overdue';
}

export interface ControlSummaryDto {
  as_of_date: string;
  open_mer_count: number;
  open_daor_count: number;
  daor_insurance_alerts: ControlDaorInsuranceAlertDto[];
  open_mnf_count: number;
  open_unidentified_count: number;
  draft_rep_count: number;
  open_resupply_count: number;
  overdue_resupply_count: number;
  pending_stock_count_approvals: number;
  open_purchase_requests: number;
  open_mr_requests: number;
  latest_change_seq: number;
  financials_redacted: boolean;
  liquidity_summary: {
    record_count: number;
    total_irr: string;
    unsettled_irr: string;
  } | null;
}

export interface ControlNextNumberDto {
  doc_type: ControlDocTypeDto;
  prefix: string;
  next_no: string;
}

export interface ControlMerDto {
  id: string;
  projectId: string;
  merNo: string;
  merDate: string;
  opiRecordId: string | null;
  supplierName: string | null;
  contractorName: string | null;
  status: 'draft' | 'open' | 'in_progress' | 'closed' | 'cancelled';
  remarks: string | null;
  reversalReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlMerLineDto {
  id: string;
  merReportId: string;
  lineNo: number;
  lotId: string;
  opiLineId: string | null;
  ownerBucket: 'org' | 'contractor';
  discrepancyType: 'shortage' | 'damage' | 'wrong_item' | 'excess' | 'missing_docs';
  packingListQty: string;
  receivedQty: string;
  discrepantQty: string;
  resolvedQty: string;
  disposition: 'pending' | 'release_to_good' | 'scrap' | 'return_to_supplier' | 'repaired';
  notes: string | null;
}

export interface ControlMerDetailDto extends ControlMerDto {
  lines: ControlMerLineDto[];
}

export interface ControlDaorInsuranceEvalDto {
  deadline_date: string;
  days_elapsed: number;
  days_remaining: number;
  severity: 'none' | 'warning' | 'overdue';
}

export interface ControlDaorDto {
  id: string;
  projectId: string;
  daorNo: string;
  kind: 'damage_after_opi' | 'discrepancy_after_opi';
  discoveredOn: string;
  unitCode: string | null;
  partyName: string | null;
  damageCategory: string | null;
  remedialAction: string | null;
  actionBy: string | null;
  insuranceClaimed: boolean;
  insuranceNotifiedAt: string | null;
  insuranceRefNo: string | null;
  status: 'draft' | 'open' | 'in_progress' | 'closed' | 'cancelled';
  remarks: string | null;
  reversalReason: string | null;
  insurance_alert?: ControlDaorInsuranceEvalDto;
  createdAt: string;
  updatedAt: string;
}

export interface ControlDaorLineDto {
  id: string;
  daorReportId: string;
  lineNo: number;
  lotId: string;
  ownerBucket: 'org' | 'contractor';
  affectedQty: string;
  quarantinedQty: string;
  resolvedQty: string;
  damageCategory: string | null;
  disposition: 'pending' | 'release_to_good' | 'scrap' | 'return_to_supplier' | 'repaired';
  notes: string | null;
}

export interface ControlDaorDetailDto extends ControlDaorDto {
  lines: ControlDaorLineDto[];
}

export interface ControlMnfDto {
  id: string;
  projectId: string;
  mnfNo: string;
  reportDate: string;
  ncrNo: string | null;
  unitCode: string | null;
  reason: string | null;
  costBearer: 'md1' | 'contractor' | 'supplier' | 'client';
  status: 'draft' | 'open' | 'closed' | 'cancelled';
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlMnfLineDto {
  id: string;
  mnfReportId: string;
  lineNo: number;
  lotId: string | null;
  drawingNo: string | null;
  tagKks: string | null;
  description: string;
  uom: string;
  drawingQty: string;
  rasQty: string;
  diffQty: string;
  notes: string | null;
}

export interface ControlMnfDetailDto extends ControlMnfDto {
  lines: ControlMnfLineDto[];
}

export interface ControlUnidentifiedDto {
  id: string;
  projectId: string;
  recordNo: string;
  foundDate: string;
  locationCode: string | null;
  description: string;
  suspectedParty: string | null;
  qtyText: string | null;
  identifiedLotId: string | null;
  dispositionNotes: string | null;
  status: 'open' | 'identified' | 'disposed' | 'closed';
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlRepDto {
  id: string;
  projectId: string;
  repNo: string;
  repDate: string;
  urgency: 'normal' | 'urgent';
  reason: string | null;
  resupplyByParty: string | null;
  resupplyDueDate: string | null;
  costBearer: 'md1' | 'contractor' | 'supplier' | 'client';
  status: 'draft' | 'posted' | 'cancelled';
  postedAt: string | null;
  reversalReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlRepLineDto {
  id: string;
  repVoucherId: string;
  lineNo: number;
  direction: 'out' | 'in';
  lotId: string;
  qty: string;
  ownerBucket: 'org' | 'contractor';
  qualityBucket: 'good' | 'quarantine';
  notes: string | null;
}

export interface ControlRepDetailDto extends ControlRepDto {
  lines: ControlRepLineDto[];
}

export interface ControlResupplyObligationDto {
  id: string;
  projectId: string;
  sourceType: 'mer' | 'daor' | 'rep' | 'mnf' | 'manual';
  sourceDocId: string | null;
  sourceDocNo: string | null;
  lotId: string | null;
  description: string;
  obligatedPartyName: string;
  qtyOwed: string;
  qtyReceivedBack: string;
  uom: string;
  dueDate: string | null;
  status: 'open' | 'partial' | 'settled' | 'waived';
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlResupplyReceiptDto {
  id: string;
  obligationId: string;
  receiptDate: string;
  qtyReceived: string;
  refDocNo: string | null;
  lotId: string | null;
  ownerBucket: 'org' | 'contractor';
  postedToLedger: boolean;
  notes: string | null;
  createdAt: string;
}

export interface ControlResupplyObligationDetailDto extends ControlResupplyObligationDto {
  receipts: ControlResupplyReceiptDto[];
}

export interface ControlLocationMoveDto {
  id: string;
  projectId: string;
  moveNo: string;
  moveDate: string;
  reason: string | null;
  classMismatchOverrideReason: string | null;
  classMismatchOverrideBy: string | null;
  status: 'draft' | 'posted' | 'cancelled';
  postedAt: string | null;
  reversalReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlLocationMoveLineDto {
  id: string;
  locationMoveId: string;
  lineNo: number;
  lotId: string;
  qty: string;
  ownerBucket: 'org' | 'contractor';
  qualityBucket: 'unopened' | 'good' | 'quarantine';
  fromLocationCode: string | null;
  toLocationCode: string;
  fromStorageClass: MapnaStorageClass | null;
  toStorageClass: MapnaStorageClass | null;
  notes: string | null;
}

export interface ControlLocationMoveDetailDto extends ControlLocationMoveDto {
  lines: ControlLocationMoveLineDto[];
}

export interface ControlStockCountDto {
  id: string;
  projectId: string;
  countNo: string;
  countDate: string;
  warehouseCode: string | null;
  title: string | null;
  status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'cancelled';
  approvedAt: string | null;
  approvalNotes: string | null;
  rejectedReason: string | null;
  reversalReason: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlStockCountLineDto {
  id: string;
  stockCountId: string;
  lineNo: number;
  lotId: string;
  ownerBucket: 'org' | 'contractor';
  qualityBucket: 'unopened' | 'good' | 'quarantine';
  bookQty: string;
  countedQty: string;
  diffQty: string;
  notes: string | null;
}

export interface ControlStockCountDetailDto extends ControlStockCountDto {
  lines: ControlStockCountLineDto[];
}

export interface ControlPurchaseRequestDto {
  id: string;
  projectId: string;
  requestNo: string;
  requestDate: string;
  strategyCode: string | null;
  hasAttachment: boolean;
  urgency: 'normal' | 'urgent';
  unitCode: string | null;
  island: string | null;
  systemName: string | null;
  basisOfSupply: 'a' | 'b' | 'c';
  basisPartyName: string | null;
  basisArticleNo: string | null;
  basisContractSection: 'agreement' | 'special_conditions' | 'general_conditions' | null;
  basisContractNo: string | null;
  basisResponsibility: 'md1' | 'contractor' | null;
  basisOtherText: string | null;
  costCenter: string | null;
  totalEstimatedIrr: string | null;
  pmCeilingIrrSnapshot: string | null;
  requiresDeputyPmApproval: boolean;
  financials_redacted?: boolean;
  status:
    | 'draft'
    | 'submitted'
    | 'approved'
    | 'not_approved'
    | 'purchased'
    | 'received'
    | 'cancelled';
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlPurchaseRequestLineDto {
  id: string;
  purchaseRequestId: string;
  lineNo: number;
  materialCode: string | null;
  description: string;
  technicalSpecs: string | null;
  qty: string;
  uom: string;
  estimatedBudgetIrr: string | null;
  usage: string | null;
  deliveredQty: string;
  qcHseConfirmed: boolean;
}

export interface ControlPurchaseRequestDetailDto extends ControlPurchaseRequestDto {
  lines: ControlPurchaseRequestLineDto[];
}

export interface ControlMrDto {
  id: string;
  projectId: string;
  mrNo: string;
  requestDate: string;
  requesterName: string;
  unitCode: string | null;
  sourceWarehouseNote: string | null;
  description: string;
  qty: string;
  uom: string;
  linkedArrivalId: string | null;
  status: 'draft' | 'submitted' | 'approved' | 'fulfilled' | 'cancelled';
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ControlLiquidityDto {
  id: string;
  projectId: string;
  requestNo: string | null;
  requestDate: string | null;
  shipmentNo: string | null;
  payeeName: string | null;
  costType: 'freight' | 'unloading' | 'crane' | 'escort' | 'storage' | 'other' | null;
  freightAmountIrr: string | null;
  unloadingAmountIrr: string | null;
  totalAmountIrr: string | null;
  settlementDate: string | null;
  status: 'draft' | 'approved' | 'settled' | 'cancelled';
  arrivalNoticeId: string | null;
  inTransitRecordId: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncChangeLogEntryDto {
  change_seq: number;
  entity: string;
  id: string;
  op: string;
  data: Record<string, unknown>;
}

export interface SyncPullResponseDto {
  project_id: string;
  cursor: number;
  next_since: number;
  has_more: boolean;
  changes: SyncChangeLogEntryDto[];
}

export interface SyncCommandResultDto {
  command_id: string;
  status: 'applied' | 'duplicate' | 'rejected';
  change_seq?: number;
  result?: Record<string, unknown>;
  error?: { code: string; message: string };
}

export interface SyncCommandBatchResponseDto {
  results: SyncCommandResultDto[];
}
