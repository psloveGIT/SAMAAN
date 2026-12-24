import type { DbHandle } from './client.js';

const PHASE1_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY,
  code text NOT NULL,
  code_norm text NOT NULL,
  name_fa text NOT NULL,
  name_en text NOT NULL,
  logo_file_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS organizations_code_norm_uidx ON organizations (code_norm);

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  code_norm text NOT NULL,
  name_fa text NOT NULL,
  name_en text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  registration_mode text NOT NULL DEFAULT 'open_with_approval',
  trusted_email_domains jsonb NOT NULL DEFAULT '["mapnagroup.com"]'::jsonb,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  feature_flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  procurement_limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  geo_lat double precision,
  geo_lon double precision,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  change_seq bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS projects_org_code_norm_uidx ON projects (organization_id, code_norm);

CREATE TABLE IF NOT EXISTS units (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  code text NOT NULL,
  code_norm text NOT NULL,
  name_fa text NOT NULL,
  name_en text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  change_seq bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS units_project_code_norm_uidx ON units (project_id, code_norm);

CREATE TABLE IF NOT EXISTS parties (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  name_fa text NOT NULL,
  name_en text NOT NULL,
  short_code text NOT NULL,
  short_code_norm text NOT NULL,
  roles jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  change_seq bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS parties_project_short_code_norm_uidx ON parties (project_id, short_code_norm);

CREATE TABLE IF NOT EXISTS warehouses (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  code text NOT NULL,
  code_norm text NOT NULL,
  name_fa text NOT NULL,
  name_en text NOT NULL,
  type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  change_seq bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS warehouses_project_code_norm_uidx ON warehouses (project_id, code_norm);

CREATE TABLE IF NOT EXISTS locations (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  parent_id uuid,
  code text NOT NULL,
  code_norm text NOT NULL,
  level_label text,
  storage_class_mapna text NOT NULL,
  capacity_notes text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz,
  change_seq bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS locations_project_code_norm_uidx ON locations (project_id, code_norm);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  full_name_fa text NOT NULL,
  full_name_en text,
  mobile text NOT NULL,
  email text,
  email_norm text,
  username text,
  username_norm text,
  password_hash text NOT NULL,
  job_title text,
  organization_text text,
  status text NOT NULL DEFAULT 'pending_approval',
  is_owner boolean NOT NULL DEFAULT false,
  allow_multi_session boolean NOT NULL DEFAULT false,
  max_active_sessions integer NOT NULL DEFAULT 1,
  trusted_email_badge boolean NOT NULL DEFAULT false,
  must_change_password boolean NOT NULL DEFAULT false,
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  totp_secret_enc text,
  totp_enabled boolean NOT NULL DEFAULT false,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  deactivated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS users_mobile_uidx ON users (mobile);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_norm_uidx ON users (email_norm);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_norm_uidx ON users (username_norm);
CREATE INDEX IF NOT EXISTS users_status_idx ON users (status);

CREATE TABLE IF NOT EXISTS project_memberships (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  role text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  requested_role text,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_reason text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS project_memberships_user_project_uidx ON project_memberships (user_id, project_id);
CREATE INDEX IF NOT EXISTS project_memberships_project_status_idx ON project_memberships (project_id, status);

CREATE TABLE IF NOT EXISTS invites (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  code_hash text NOT NULL,
  code_prefix text NOT NULL,
  role text NOT NULL,
  max_uses integer NOT NULL DEFAULT 1,
  uses integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  auto_approve boolean NOT NULL DEFAULT false,
  note text,
  revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS invites_code_hash_uidx ON invites (code_hash);
CREATE INDEX IF NOT EXISTS invites_project_idx ON invites (project_id);

CREATE TABLE IF NOT EXISTS registration_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  invite_id uuid REFERENCES invites(id) ON DELETE SET NULL,
  requested_role text NOT NULL,
  job_title text,
  organization_text text,
  status text NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS registration_requests_status_idx ON registration_requests (status);
CREATE INDEX IF NOT EXISTS registration_requests_user_idx ON registration_requests (user_id);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  active_project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  token_hash text NOT NULL,
  csrf_token_hash text NOT NULL,
  device_id text NOT NULL,
  device_label text,
  ip_address text,
  user_agent text,
  remember_me boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_uidx ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS sessions_user_revoked_idx ON sessions (user_id, revoked_at);

CREATE TABLE IF NOT EXISTS devices (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  device_id text NOT NULL,
  device_label text,
  pin_hash text,
  pin_set_at timestamptz,
  pin_expires_at timestamptz,
  pin_failed_attempts integer NOT NULL DEFAULT 0,
  pin_locked_until timestamptz,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS devices_user_device_uidx ON devices (user_id, device_id);

CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  device_id text NOT NULL,
  credential_id text NOT NULL,
  public_key text NOT NULL,
  counter integer NOT NULL DEFAULT 0,
  transports jsonb NOT NULL DEFAULT '[]'::jsonb,
  device_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS webauthn_credentials_credential_id_uidx ON webauthn_credentials (credential_id);
CREATE INDEX IF NOT EXISTS webauthn_credentials_user_idx ON webauthn_credentials (user_id);

CREATE TABLE IF NOT EXISTS otp_codes (
  id uuid PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  target text NOT NULL,
  channel text NOT NULL,
  purpose text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otp_codes_target_purpose_idx ON otp_codes (target, purpose);

CREATE TABLE IF NOT EXISTS password_reset_codes (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  issued_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS password_reset_codes_hash_uidx ON password_reset_codes (code_hash);
CREATE INDEX IF NOT EXISTS password_reset_codes_user_idx ON password_reset_codes (user_id);

CREATE TABLE IF NOT EXISTS captcha_challenges (
  id uuid PRIMARY KEY,
  answer_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_events (
  id uuid PRIMARY KEY,
  event_type text NOT NULL,
  actor_user_id uuid,
  target_user_id uuid,
  project_id uuid,
  session_id uuid,
  device_id text,
  ip_address text,
  user_agent text,
  success boolean NOT NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_events_created_at_idx ON auth_events (created_at);
CREATE INDEX IF NOT EXISTS auth_events_actor_idx ON auth_events (actor_user_id);
CREATE INDEX IF NOT EXISTS auth_events_target_idx ON auth_events (target_user_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY,
  actor_id uuid,
  device_id text,
  command_id uuid,
  project_id uuid,
  entity_type text NOT NULL,
  entity_id text,
  action text NOT NULL,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created_at_idx ON audit_log (created_at);
CREATE INDEX IF NOT EXISTS audit_log_project_idx ON audit_log (project_id);

-- Idempotent cleanup for existing local PGlite/Postgres databases from earlier Phase 1 revisions
ALTER TABLE locations DROP COLUMN IF EXISTS storage_class_tuga;
`;

const PHASE2_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS import_mapping_profiles (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  name text NOT NULL,
  description text,
  sheet_aliases jsonb NOT NULL DEFAULT '{}'::jsonb,
  column_mappings jsonb NOT NULL DEFAULT '{}'::jsonb,
  header_row_hints jsonb NOT NULL DEFAULT '{}'::jsonb,
  options jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_default boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS import_mapping_profiles_project_name_uidx
  ON import_mapping_profiles (project_id, name);
CREATE INDEX IF NOT EXISTS import_mapping_profiles_project_idx
  ON import_mapping_profiles (project_id);

CREATE TABLE IF NOT EXISTS entity_aliases (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  alias_type text NOT NULL,
  source_value text NOT NULL,
  source_value_norm text NOT NULL,
  canonical_value text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS entity_aliases_project_type_source_uidx
  ON entity_aliases (project_id, alias_type, source_value_norm);
CREATE INDEX IF NOT EXISTS entity_aliases_project_idx
  ON entity_aliases (project_id);

CREATE TABLE IF NOT EXISTS import_batches (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  profile_id uuid REFERENCES import_mapping_profiles(id) ON DELETE SET NULL,
  filename text NOT NULL,
  file_sha256 text NOT NULL,
  file_size_bytes integer NOT NULL,
  status text NOT NULL DEFAULT 'staged',
  total_rows integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  warning_count integer NOT NULL DEFAULT 0,
  info_count integer NOT NULL DEFAULT 0,
  summary_json jsonb NOT NULL,
  commit_result_json jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  committed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  committed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_batches_project_created_idx
  ON import_batches (project_id, created_at);
CREATE INDEX IF NOT EXISTS import_batches_project_status_idx
  ON import_batches (project_id, status);

CREATE TABLE IF NOT EXISTS import_staging_rows (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  sheet_type text NOT NULL,
  sheet_name text NOT NULL,
  source_row_no integer NOT NULL,
  row_hash text NOT NULL,
  status text NOT NULL DEFAULT 'valid',
  raw_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  normalized_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_count integer NOT NULL DEFAULT 0,
  warning_count integer NOT NULL DEFAULT 0,
  open_error_count integer NOT NULL DEFAULT 0,
  open_warning_count integer NOT NULL DEFAULT 0,
  info_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_staging_rows_batch_sheet_row_idx
  ON import_staging_rows (batch_id, sheet_type, source_row_no);
CREATE INDEX IF NOT EXISTS import_staging_rows_project_batch_idx
  ON import_staging_rows (project_id, batch_id);
CREATE INDEX IF NOT EXISTS import_staging_rows_batch_id_idx
  ON import_staging_rows (batch_id, id);
CREATE INDEX IF NOT EXISTS import_staging_rows_batch_sheet_id_idx
  ON import_staging_rows (batch_id, sheet_type, id);

CREATE TABLE IF NOT EXISTS import_issues (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  staging_row_id uuid NOT NULL REFERENCES import_staging_rows(id) ON DELETE CASCADE,
  sheet_type text NOT NULL,
  source_row_no integer NOT NULL,
  column_key text,
  column_letter text,
  rule_code text NOT NULL,
  severity text NOT NULL,
  message_fa text NOT NULL,
  message_en text NOT NULL,
  raw_value text,
  suggested_value text,
  resolution text NOT NULL DEFAULT 'open',
  override_field text,
  override_value text,
  resolution_note text,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_issues_batch_sev_res_idx
  ON import_issues (batch_id, severity, resolution);
CREATE INDEX IF NOT EXISTS import_issues_row_idx
  ON import_issues (staging_row_id);
CREATE INDEX IF NOT EXISTS import_issues_project_batch_idx
  ON import_issues (project_id, batch_id);
CREATE INDEX IF NOT EXISTS import_issues_batch_res_sev_code_idx
  ON import_issues (batch_id, resolution, severity, rule_code);
CREATE INDEX IF NOT EXISTS import_issues_row_code_idx
  ON import_issues (staging_row_id, rule_code);

CREATE TABLE IF NOT EXISTS in_transit_records (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  source_row_no integer,
  release_no text,
  release_no_norm text,
  release_date date,
  supplier_name text,
  dispatch_origin text,
  packing_list_no text,
  packing_list_no_norm text,
  package_no text,
  package_no_norm text,
  description text,
  system_name text,
  subsystem_name text,
  unit_code text,
  carrier_name text,
  waybill_no text,
  waybill_no_norm text,
  vehicle_plate text,
  freight_amount_irr numeric(18,0),
  status text,
  legacy_row_hash text NOT NULL,
  last_import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS in_transit_records_project_hash_uidx
  ON in_transit_records (project_id, legacy_row_hash);
CREATE INDEX IF NOT EXISTS in_transit_records_project_idx
  ON in_transit_records (project_id);
CREATE INDEX IF NOT EXISTS in_transit_records_release_idx
  ON in_transit_records (project_id, release_no_norm);
CREATE INDEX IF NOT EXISTS in_transit_records_project_id_idx
  ON in_transit_records (project_id, id);
CREATE INDEX IF NOT EXISTS in_transit_records_project_source_row_idx
  ON in_transit_records (project_id, source_row_no, id);

CREATE TABLE IF NOT EXISTS general_arrivals (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  source_row_no integer,
  arrival_date date,
  release_no text,
  release_no_norm text,
  arrival_notice_no text,
  arrival_notice_no_norm text,
  is_hand_carry boolean NOT NULL DEFAULT false,
  supplier_name text,
  packing_list_no text,
  packing_list_no_norm text,
  package_count integer,
  packaging_type text,
  shipment_gross_weight_kg numeric(14,3),
  shipment_net_weight_kg numeric(14,3),
  scale_weight_kg numeric(14,3),
  length_mm numeric(10,1),
  width_mm numeric(10,1),
  height_mm numeric(10,1),
  strategy_doc_no text,
  invoice_no text,
  remarks text,
  legacy_row_hash text NOT NULL,
  last_import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS general_arrivals_project_hash_uidx
  ON general_arrivals (project_id, legacy_row_hash);
CREATE INDEX IF NOT EXISTS general_arrivals_project_idx
  ON general_arrivals (project_id);
CREATE INDEX IF NOT EXISTS general_arrivals_an_idx
  ON general_arrivals (project_id, arrival_notice_no_norm);
CREATE INDEX IF NOT EXISTS general_arrivals_project_id_idx
  ON general_arrivals (project_id, id);
CREATE INDEX IF NOT EXISTS general_arrivals_project_source_row_idx
  ON general_arrivals (project_id, source_row_no, id);

CREATE TABLE IF NOT EXISTS stock_lots (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  source_row_no integer,
  unit_code text,
  system_name text,
  subsystem_name text,
  location_code text,
  storage_class text,
  supplier_name text,
  dispatch_origin text,
  contract_no text,
  release_no text,
  arrival_notice_no text,
  arrival_date date,
  packing_list_no text,
  packing_list_no_norm text,
  package_no text,
  package_no_norm text,
  item_no text,
  item_no_norm text,
  tag_kks text,
  tag_kks_norm text,
  material_code text,
  drawing_no text,
  description_en text,
  description_fa text,
  technical_info text,
  uom text,
  qty_packing_list numeric(18,3),
  qty_received numeric(18,3),
  qty_damaged numeric(18,3),
  qty_gcv numeric(18,3),
  qty_miv numeric(18,3),
  qty_smr numeric(18,3),
  qty_balance numeric(18,3),
  net_weight_kg numeric(14,3),
  gross_weight_kg numeric(14,3),
  heat_batch_no text,
  expiry_date date,
  is_spare_part boolean NOT NULL DEFAULT false,
  opi_status text,
  opi_no text,
  opi_date date,
  mer_status text,
  mer_no text,
  contractor_name text,
  gcv_no text,
  gcv_date date,
  miv_no_raw text,
  miv_date_raw text,
  smr_no_raw text,
  bmr_no text,
  balance_status text,
  smr_contractor_status text,
  smr_org_status text,
  smr_condition_grade text,
  remarks text,
  legacy_row_hash text NOT NULL,
  last_import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_lots_storage_class_md1_chk
    CHECK (storage_class IS NULL OR storage_class IN ('A', 'B', 'C', 'D'))
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_lots_project_hash_uidx
  ON stock_lots (project_id, legacy_row_hash);
CREATE INDEX IF NOT EXISTS stock_lots_project_idx
  ON stock_lots (project_id);
CREATE INDEX IF NOT EXISTS stock_lots_packing_idx
  ON stock_lots (project_id, packing_list_no_norm, package_no_norm);
CREATE INDEX IF NOT EXISTS stock_lots_tag_idx
  ON stock_lots (project_id, tag_kks_norm);
CREATE INDEX IF NOT EXISTS stock_lots_project_id_idx
  ON stock_lots (project_id, id);
CREATE INDEX IF NOT EXISTS stock_lots_project_source_row_idx
  ON stock_lots (project_id, source_row_no, id);
CREATE INDEX IF NOT EXISTS stock_lots_project_packing_no_idx
  ON stock_lots (project_id, packing_list_no);

CREATE TABLE IF NOT EXISTS stock_lot_legacy_mivs (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE CASCADE,
  entry_type text NOT NULL DEFAULT 'issue',
  seq_no integer NOT NULL,
  doc_no text NOT NULL,
  doc_no_norm text NOT NULL,
  doc_date date,
  doc_date_raw text,
  qty numeric(18,3),
  is_legacy_aggregated boolean NOT NULL DEFAULT false,
  pairing_warning boolean NOT NULL DEFAULT false,
  import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_lot_legacy_mivs_lot_type_seq_uidx
  ON stock_lot_legacy_mivs (project_id, lot_id, entry_type, seq_no);
CREATE INDEX IF NOT EXISTS stock_lot_legacy_mivs_lot_idx
  ON stock_lot_legacy_mivs (lot_id);
CREATE INDEX IF NOT EXISTS stock_lot_legacy_mivs_project_lot_idx
  ON stock_lot_legacy_mivs (project_id, lot_id);

CREATE TABLE IF NOT EXISTS stock_moves (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  move_type text NOT NULL,
  owner_bucket text NOT NULL,
  quality_bucket text NOT NULL,
  qty_delta numeric(18,3) NOT NULL,
  ref_doc_type text,
  ref_doc_no text,
  is_legacy_baseline boolean NOT NULL DEFAULT false,
  import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_moves_owner_bucket_chk
    CHECK (owner_bucket IN ('org', 'contractor', 'site_installed')),
  CONSTRAINT stock_moves_quality_bucket_chk
    CHECK (quality_bucket IN ('unopened', 'good', 'quarantine')),
  CONSTRAINT stock_moves_qty_delta_nonzero_chk
    CHECK (qty_delta <> 0)
);
CREATE INDEX IF NOT EXISTS stock_moves_project_lot_idx
  ON stock_moves (project_id, lot_id);
CREATE INDEX IF NOT EXISTS stock_moves_project_bucket_idx
  ON stock_moves (project_id, owner_bucket, quality_bucket);
CREATE INDEX IF NOT EXISTS stock_moves_batch_idx
  ON stock_moves (import_batch_id);

CREATE TABLE IF NOT EXISTS freight_liquidity_records (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  source_row_no integer,
  request_no text,
  request_no_norm text,
  request_date date,
  shipment_no text,
  shipment_no_norm text,
  payee_name text,
  freight_amount_irr numeric(18,0),
  unloading_amount_irr numeric(18,0),
  total_amount_irr numeric(18,0),
  settlement_date date,
  remarks text,
  legacy_row_hash text NOT NULL,
  last_import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS freight_liquidity_records_project_hash_uidx
  ON freight_liquidity_records (project_id, legacy_row_hash);
CREATE INDEX IF NOT EXISTS freight_liquidity_records_project_idx
  ON freight_liquidity_records (project_id);
CREATE INDEX IF NOT EXISTS freight_liquidity_records_req_idx
  ON freight_liquidity_records (project_id, request_no_norm);
CREATE INDEX IF NOT EXISTS freight_liquidity_records_project_id_idx
  ON freight_liquidity_records (project_id, id);
CREATE INDEX IF NOT EXISTS freight_liquidity_records_project_source_row_idx
  ON freight_liquidity_records (project_id, source_row_no, id);

CREATE TABLE IF NOT EXISTS legacy_pdf_attachments (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  filename text NOT NULL,
  file_size_bytes integer NOT NULL DEFAULT 0,
  matched_doc_type text NOT NULL DEFAULT 'unknown',
  matched_doc_no text,
  matched_record_id uuid,
  matched_sheet_type text,
  matched_label text,
  confidence integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'linked',
  match_source text NOT NULL DEFAULT 'filename',
  is_image_scan boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legacy_pdf_attachments_doc_type_chk
    CHECK (matched_doc_type IN ('an', 'opi', 'opi_invite', 'mer', 'rep', 'gcv', 'miv', 'smr', 'bmr', 'daor', 'mnf', 'packing', 'unknown')),
  CONSTRAINT legacy_pdf_attachments_status_chk
    CHECK (status IN ('matched', 'unmatched', 'linked')),
  CONSTRAINT legacy_pdf_attachments_confidence_chk
    CHECK (confidence >= 0 AND confidence <= 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS legacy_pdf_attachments_project_file_target_uidx
  ON legacy_pdf_attachments (project_id, filename, matched_doc_type, COALESCE(matched_doc_no, ''));
CREATE INDEX IF NOT EXISTS legacy_pdf_attachments_project_idx
  ON legacy_pdf_attachments (project_id);

-- Additive idempotency guards for pre-existing Phase 2 staging tables
ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS commit_result_json jsonb;
ALTER TABLE import_staging_rows ADD COLUMN IF NOT EXISTS open_error_count integer NOT NULL DEFAULT 0;
ALTER TABLE import_staging_rows ADD COLUMN IF NOT EXISTS open_warning_count integer NOT NULL DEFAULT 0;
UPDATE import_staging_rows
SET open_error_count = error_count, open_warning_count = warning_count
WHERE (error_count > 0 OR warning_count > 0)
  AND open_error_count = 0
  AND open_warning_count = 0
  AND status IN ('error', 'warning');
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS contract_no text;
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS qty_balance numeric(18,3);
ALTER TABLE freight_liquidity_records ADD COLUMN IF NOT EXISTS payee_name text;
ALTER TABLE legacy_pdf_attachments ADD COLUMN IF NOT EXISTS match_source text NOT NULL DEFAULT 'filename';
ALTER TABLE legacy_pdf_attachments ADD COLUMN IF NOT EXISTS is_image_scan boolean NOT NULL DEFAULT false;
ALTER TABLE legacy_pdf_attachments DROP CONSTRAINT IF EXISTS legacy_pdf_attachments_doc_type_chk;
ALTER TABLE legacy_pdf_attachments ADD CONSTRAINT legacy_pdf_attachments_doc_type_chk
  CHECK (matched_doc_type IN ('an', 'opi', 'opi_invite', 'mer', 'rep', 'gcv', 'miv', 'smr', 'bmr', 'daor', 'mnf', 'packing', 'unknown'));
DROP INDEX IF EXISTS legacy_pdf_attachments_project_filename_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS legacy_pdf_attachments_project_file_target_uidx
  ON legacy_pdf_attachments (project_id, filename, matched_doc_type, COALESCE(matched_doc_no, ''));
`;

const PHASE3_SCHEMA_SQL = `
-- Additive Phase 3 columns on existing Phase 2 stock tables
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS drum_no text;
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS cable_start_m numeric(18,3);
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS cable_end_m numeric(18,3);
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS bare_copper_weight_kg numeric(14,3);
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS qc_status text NOT NULL DEFAULT 'ok';
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS has_discrepancy boolean NOT NULL DEFAULT false;
ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS arrival_notice_id uuid;

ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS ref_doc_id uuid;
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS ref_line_id uuid;
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS reversal_of_move_id uuid;
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS party_name text;
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS location_code text;
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS note text;

ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_moves_move_type_chk;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_move_type_chk
  CHECK (move_type IN ('legacy_baseline', 'legacy_adjustment', 'arrival_in', 'opi_pass', 'opi_quarantine', 'gcv_to_contractor', 'miv_issue', 'smr_return_good', 'smr_return_quarantine', 'temp_in', 'temp_exit', 'reversal'));

CREATE INDEX IF NOT EXISTS stock_moves_project_ref_doc_idx
  ON stock_moves (project_id, ref_doc_type, ref_doc_id);
CREATE INDEX IF NOT EXISTS stock_moves_project_created_idx
  ON stock_moves (project_id, created_at);
CREATE INDEX IF NOT EXISTS stock_moves_reversal_idx
  ON stock_moves (reversal_of_move_id);

CREATE TABLE IF NOT EXISTS document_sequences (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  doc_type text NOT NULL,
  prefix text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS document_sequences_proj_type_prefix_uidx
  ON document_sequences (project_id, doc_type, prefix);

CREATE TABLE IF NOT EXISTS guard_pre_entries (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  permit_no text NOT NULL,
  permit_no_norm text NOT NULL,
  permit_date date NOT NULL,
  in_transit_record_id uuid REFERENCES in_transit_records(id) ON DELETE SET NULL,
  supplier_name text,
  carrier_name text,
  vehicle_plate text,
  driver_name text,
  bill_of_lading_no text,
  package_count_declared integer,
  gross_weight_declared_kg numeric(14,3),
  security_officer_name text,
  remarks text,
  status text NOT NULL DEFAULT 'draft',
  linked_arrival_id uuid,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guard_pre_entries_status_chk
    CHECK (status IN ('draft', 'verified', 'converted_to_arrival', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS guard_pre_entries_project_permit_uidx
  ON guard_pre_entries (project_id, permit_no_norm);
CREATE INDEX IF NOT EXISTS guard_pre_entries_project_status_idx
  ON guard_pre_entries (project_id, status);

CREATE TABLE IF NOT EXISTS temporary_entries (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  entry_no text NOT NULL,
  entry_no_norm text NOT NULL,
  guard_permit_no text,
  entry_date date NOT NULL,
  party_id uuid REFERENCES parties(id) ON DELETE SET NULL,
  party_name text NOT NULL,
  vehicle_plate text,
  driver_name text,
  return_due_date date,
  status text NOT NULL DEFAULT 'open',
  closed_at timestamptz,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT temporary_entries_status_chk
    CHECK (status IN ('open', 'partially_returned', 'closed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS temporary_entries_project_no_uidx
  ON temporary_entries (project_id, entry_no_norm);
CREATE INDEX IF NOT EXISTS temporary_entries_project_status_idx
  ON temporary_entries (project_id, status);

CREATE TABLE IF NOT EXISTS temporary_entry_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  temporary_entry_id uuid NOT NULL REFERENCES temporary_entries(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  description text NOT NULL,
  serial_or_plate text,
  uom text NOT NULL DEFAULT 'PCS',
  qty_in numeric(18,3) NOT NULL,
  qty_returned numeric(18,3) NOT NULL DEFAULT 0.000,
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS temporary_entry_lines_entry_idx
  ON temporary_entry_lines (temporary_entry_id);

CREATE TABLE IF NOT EXISTS temporary_entry_exits (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  temporary_entry_id uuid NOT NULL REFERENCES temporary_entries(id) ON DELETE CASCADE,
  exit_date date NOT NULL,
  exit_permit_no text,
  receiver_name text,
  lines_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS temporary_entry_exits_entry_idx
  ON temporary_entry_exits (temporary_entry_id);

CREATE TABLE IF NOT EXISTS arrival_notices (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  an_no text NOT NULL,
  an_no_norm text NOT NULL,
  arrival_date date NOT NULL,
  source_type text NOT NULL DEFAULT 'direct',
  in_transit_record_id uuid REFERENCES in_transit_records(id) ON DELETE SET NULL,
  guard_pre_entry_id uuid REFERENCES guard_pre_entries(id) ON DELETE SET NULL,
  is_hand_carry boolean NOT NULL DEFAULT false,
  supplier_name text,
  release_no text,
  packing_list_no text,
  waybill_no text,
  vehicle_plate text,
  driver_name text,
  carrier_name text,
  unit_code text,
  unloading_place text,
  package_count integer,
  packaging_type text,
  gross_weight_kg numeric(14,3),
  net_weight_kg numeric(14,3),
  scale_weight_kg numeric(14,3),
  length_mm numeric(10,1),
  width_mm numeric(10,1),
  height_mm numeric(10,1),
  status text NOT NULL DEFAULT 'draft',
  posted_at timestamptz,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arrival_notices_status_chk
    CHECK (status IN ('draft', 'posted', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS arrival_notices_project_no_uidx
  ON arrival_notices (project_id, an_no_norm);
CREATE INDEX IF NOT EXISTS arrival_notices_project_status_idx
  ON arrival_notices (project_id, status);

CREATE TABLE IF NOT EXISTS arrival_notice_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  arrival_notice_id uuid NOT NULL REFERENCES arrival_notices(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid REFERENCES stock_lots(id) ON DELETE SET NULL,
  package_no text,
  item_no text,
  tag_kks text,
  material_code text,
  description_en text NOT NULL,
  description_fa text,
  technical_info text,
  uom text NOT NULL DEFAULT 'PCS',
  qty_packing_list numeric(18,3),
  qty_arrived numeric(18,3) NOT NULL,
  gross_weight_kg numeric(14,3),
  net_weight_kg numeric(14,3),
  unit_code text,
  system_name text,
  subsystem_name text,
  location_code text,
  storage_class text,
  is_spare_part boolean NOT NULL DEFAULT false,
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arrival_notice_lines_storage_class_chk
    CHECK (storage_class IS NULL OR storage_class IN ('A', 'B', 'C', 'D'))
);
CREATE INDEX IF NOT EXISTS arrival_notice_lines_an_idx
  ON arrival_notice_lines (arrival_notice_id);

CREATE TABLE IF NOT EXISTS opi_records (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  opi_no text NOT NULL,
  opi_no_norm text NOT NULL,
  opi_date date NOT NULL,
  arrival_notice_id uuid REFERENCES arrival_notices(id) ON DELETE SET NULL,
  inspector_name text,
  has_discrepancy boolean NOT NULL DEFAULT false,
  auto_issue_gcv boolean NOT NULL DEFAULT false,
  gcv_no_requested text,
  gcv_contractor_name text,
  linked_gcv_id uuid,
  status text NOT NULL DEFAULT 'draft',
  posted_at timestamptz,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opi_records_status_chk
    CHECK (status IN ('draft', 'posted', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS opi_records_project_no_uidx
  ON opi_records (project_id, opi_no_norm);
CREATE INDEX IF NOT EXISTS opi_records_project_status_idx
  ON opi_records (project_id, status);

CREATE TABLE IF NOT EXISTS opi_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  opi_record_id uuid NOT NULL REFERENCES opi_records(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  arrival_notice_line_id uuid REFERENCES arrival_notice_lines(id) ON DELETE SET NULL,
  source_owner_bucket text NOT NULL DEFAULT 'org',
  qty_good numeric(18,3) NOT NULL DEFAULT 0.000,
  qty_quarantine numeric(18,3) NOT NULL DEFAULT 0.000,
  gcv_qty numeric(18,3),
  heat_batch_no text,
  expiry_date date,
  drum_no text,
  cable_start_m numeric(18,3),
  cable_end_m numeric(18,3),
  bare_copper_weight_kg numeric(14,3),
  storage_class text,
  location_code text,
  is_spare_part boolean,
  has_discrepancy boolean NOT NULL DEFAULT false,
  discrepancy_notes text,
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opi_lines_storage_class_chk
    CHECK (storage_class IS NULL OR storage_class IN ('A', 'B', 'C', 'D')),
  CONSTRAINT opi_lines_source_owner_chk
    CHECK (source_owner_bucket IN ('org', 'contractor'))
);
CREATE INDEX IF NOT EXISTS opi_lines_opi_idx
  ON opi_lines (opi_record_id);

CREATE TABLE IF NOT EXISTS gcv_vouchers (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  gcv_no text NOT NULL,
  gcv_no_norm text NOT NULL,
  gcv_date date NOT NULL,
  contractor_id uuid REFERENCES parties(id) ON DELETE SET NULL,
  contractor_name text NOT NULL,
  opi_record_id uuid REFERENCES opi_records(id) ON DELETE SET NULL,
  receiver_name text,
  status text NOT NULL DEFAULT 'draft',
  posted_at timestamptz,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gcv_vouchers_status_chk
    CHECK (status IN ('draft', 'posted', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS gcv_vouchers_project_no_uidx
  ON gcv_vouchers (project_id, gcv_no_norm);
CREATE INDEX IF NOT EXISTS gcv_vouchers_project_status_idx
  ON gcv_vouchers (project_id, status);

CREATE TABLE IF NOT EXISTS gcv_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  gcv_voucher_id uuid NOT NULL REFERENCES gcv_vouchers(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  qty numeric(18,3) NOT NULL,
  quality_bucket text NOT NULL DEFAULT 'good',
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gcv_lines_quality_chk
    CHECK (quality_bucket IN ('good', 'unopened'))
);
CREATE INDEX IF NOT EXISTS gcv_lines_gcv_idx
  ON gcv_lines (gcv_voucher_id);

CREATE TABLE IF NOT EXISTS miv_requests (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  miv_no text NOT NULL,
  miv_no_norm text NOT NULL,
  request_date date NOT NULL,
  contractor_id uuid REFERENCES parties(id) ON DELETE SET NULL,
  contractor_name text,
  requester_name text NOT NULL,
  unit_code text,
  system_name text,
  issuance_mode text NOT NULL DEFAULT 'full',
  status text NOT NULL DEFAULT 'approved',
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT miv_requests_mode_chk
    CHECK (issuance_mode IN ('full', 'partial')),
  CONSTRAINT miv_requests_status_chk
    CHECK (status IN ('draft', 'approved', 'partially_issued', 'fully_issued', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS miv_requests_project_no_uidx
  ON miv_requests (project_id, miv_no_norm);
CREATE INDEX IF NOT EXISTS miv_requests_project_status_idx
  ON miv_requests (project_id, status);

CREATE TABLE IF NOT EXISTS miv_request_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  miv_request_id uuid NOT NULL REFERENCES miv_requests(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  requested_qty numeric(18,3) NOT NULL,
  issued_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  source_owner_bucket text NOT NULL,
  source_quality_bucket text NOT NULL DEFAULT 'good',
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT miv_request_lines_owner_chk
    CHECK (source_owner_bucket IN ('org', 'contractor')),
  CONSTRAINT miv_request_lines_quality_chk
    CHECK (source_quality_bucket IN ('good', 'quarantine'))
);
CREATE INDEX IF NOT EXISTS miv_request_lines_req_idx
  ON miv_request_lines (miv_request_id);

CREATE TABLE IF NOT EXISTS miv_issues (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  miv_request_id uuid NOT NULL REFERENCES miv_requests(id) ON DELETE CASCADE,
  issue_seq integer NOT NULL,
  issue_no text NOT NULL,
  issue_date date NOT NULL,
  receiver_name text NOT NULL,
  status text NOT NULL DEFAULT 'posted',
  spare_override_reason text,
  spare_override_by uuid REFERENCES users(id) ON DELETE SET NULL,
  quarantine_override_reason text,
  remarks text,
  posted_at timestamptz NOT NULL DEFAULT now(),
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT miv_issues_status_chk
    CHECK (status IN ('posted', 'reversed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS miv_issues_req_seq_uidx
  ON miv_issues (miv_request_id, issue_seq);
CREATE INDEX IF NOT EXISTS miv_issues_project_req_idx
  ON miv_issues (project_id, miv_request_id);

CREATE TABLE IF NOT EXISTS miv_issue_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  miv_issue_id uuid NOT NULL REFERENCES miv_issues(id) ON DELETE CASCADE,
  miv_request_line_id uuid NOT NULL REFERENCES miv_request_lines(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  issued_qty numeric(18,3) NOT NULL,
  source_owner_bucket text NOT NULL,
  source_quality_bucket text NOT NULL DEFAULT 'good',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT miv_issue_lines_owner_chk
    CHECK (source_owner_bucket IN ('org', 'contractor')),
  CONSTRAINT miv_issue_lines_quality_chk
    CHECK (source_quality_bucket IN ('good', 'quarantine'))
);
CREATE INDEX IF NOT EXISTS miv_issue_lines_issue_idx
  ON miv_issue_lines (miv_issue_id);

CREATE TABLE IF NOT EXISTS smr_returns (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  smr_no text NOT NULL,
  smr_no_norm text NOT NULL,
  return_date date NOT NULL,
  contractor_id uuid REFERENCES parties(id) ON DELETE SET NULL,
  contractor_name text,
  target_owner_bucket text NOT NULL DEFAULT 'contractor',
  release_note_no text,
  status text NOT NULL DEFAULT 'draft',
  posted_at timestamptz,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT smr_returns_owner_chk
    CHECK (target_owner_bucket IN ('contractor', 'org')),
  CONSTRAINT smr_returns_status_chk
    CHECK (status IN ('draft', 'posted', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS smr_returns_project_no_uidx
  ON smr_returns (project_id, smr_no_norm);
CREATE INDEX IF NOT EXISTS smr_returns_project_status_idx
  ON smr_returns (project_id, status);

CREATE TABLE IF NOT EXISTS smr_return_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  smr_return_id uuid NOT NULL REFERENCES smr_returns(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  qty_returned numeric(18,3) NOT NULL,
  condition_grade text NOT NULL DEFAULT 'good',
  return_reason text,
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT smr_return_lines_condition_chk
    CHECK (condition_grade IN ('good', 'quarantine', 'scrap'))
);
CREATE INDEX IF NOT EXISTS smr_return_lines_smr_idx
  ON smr_return_lines (smr_return_id);

CREATE TABLE IF NOT EXISTS bmr_reports (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  bmr_no text NOT NULL,
  bmr_no_norm text NOT NULL,
  report_date date NOT NULL,
  title text,
  filter_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  lines_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  finalized_at timestamptz,
  finalized_by uuid REFERENCES users(id) ON DELETE SET NULL,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmr_reports_status_chk
    CHECK (status IN ('draft', 'finalized'))
);
CREATE UNIQUE INDEX IF NOT EXISTS bmr_reports_project_no_uidx
  ON bmr_reports (project_id, bmr_no_norm);
CREATE INDEX IF NOT EXISTS bmr_reports_project_status_idx
  ON bmr_reports (project_id, status);
`;

const PHASE4_SCHEMA_SQL = `
-- Expand stock_moves move_type check constraint for Phase 4 append-only moves
ALTER TABLE stock_moves DROP CONSTRAINT IF EXISTS stock_moves_move_type_chk;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_move_type_chk
  CHECK (move_type IN (
    'legacy_baseline', 'legacy_adjustment',
    'arrival_in', 'opi_pass', 'opi_quarantine', 'gcv_to_contractor',
    'miv_issue', 'smr_return_good', 'smr_return_quarantine', 'temp_in', 'temp_exit',
    'quarantine_release', 'quarantine_writeoff', 'daor_quarantine',
    'rep_out', 'rep_in', 'resupply_in', 'location_move', 'stock_count_adjust',
    'reversal'
  ));

-- Additive Phase 4 columns on freight_liquidity_records
ALTER TABLE freight_liquidity_records ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'approved';
ALTER TABLE freight_liquidity_records ADD COLUMN IF NOT EXISTS cost_type text NOT NULL DEFAULT 'freight';
ALTER TABLE freight_liquidity_records ADD COLUMN IF NOT EXISTS arrival_notice_id uuid;
ALTER TABLE freight_liquidity_records ADD COLUMN IF NOT EXISTS in_transit_record_id uuid;

CREATE TABLE IF NOT EXISTS mer_reports (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  mer_no text NOT NULL,
  mer_no_norm text NOT NULL,
  mer_date date NOT NULL,
  opi_record_id uuid REFERENCES opi_records(id) ON DELETE SET NULL,
  supplier_name text,
  contractor_name text,
  status text NOT NULL DEFAULT 'open',
  resolution_notes text,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mer_reports_status_chk
    CHECK (status IN ('draft', 'open', 'in_progress', 'closed', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS mer_reports_project_no_uidx
  ON mer_reports (project_id, mer_no_norm);
CREATE INDEX IF NOT EXISTS mer_reports_project_status_idx
  ON mer_reports (project_id, status);

CREATE TABLE IF NOT EXISTS mer_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  mer_report_id uuid NOT NULL REFERENCES mer_reports(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  opi_line_id uuid REFERENCES opi_lines(id) ON DELETE SET NULL,
  owner_bucket text NOT NULL DEFAULT 'org',
  discrepancy_type text NOT NULL DEFAULT 'damage',
  packing_list_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  received_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  discrepant_qty numeric(18,3) NOT NULL,
  resolved_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  disposition text NOT NULL DEFAULT 'pending',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mer_lines_owner_chk CHECK (owner_bucket IN ('org', 'contractor')),
  CONSTRAINT mer_lines_type_chk CHECK (discrepancy_type IN ('shortage', 'damage', 'wrong_item', 'excess', 'missing_docs')),
  CONSTRAINT mer_lines_disposition_chk CHECK (disposition IN ('pending', 'release_to_good', 'scrap', 'return_to_supplier', 'repaired'))
);
CREATE INDEX IF NOT EXISTS mer_lines_mer_idx ON mer_lines (mer_report_id);

CREATE TABLE IF NOT EXISTS daor_reports (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  daor_no text NOT NULL,
  daor_no_norm text NOT NULL,
  kind text NOT NULL DEFAULT 'damage_after_opi',
  discovered_on date NOT NULL,
  unit_code text,
  party_name text,
  damage_category text,
  remedial_action text,
  action_by text,
  insurance_claimed boolean NOT NULL DEFAULT false,
  insurance_notified_at date,
  insurance_ref_no text,
  status text NOT NULL DEFAULT 'open',
  resolution_notes text,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daor_reports_kind_chk CHECK (kind IN ('damage_after_opi', 'discrepancy_after_opi')),
  CONSTRAINT daor_reports_status_chk CHECK (status IN ('draft', 'open', 'in_progress', 'closed', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS daor_reports_project_no_uidx
  ON daor_reports (project_id, daor_no_norm);
CREATE INDEX IF NOT EXISTS daor_reports_project_status_idx
  ON daor_reports (project_id, status);

CREATE TABLE IF NOT EXISTS daor_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  daor_report_id uuid NOT NULL REFERENCES daor_reports(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  owner_bucket text NOT NULL DEFAULT 'org',
  affected_qty numeric(18,3) NOT NULL,
  quarantined_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  resolved_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  disposition text NOT NULL DEFAULT 'pending',
  damage_category text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daor_lines_owner_chk CHECK (owner_bucket IN ('org', 'contractor')),
  CONSTRAINT daor_lines_disposition_chk CHECK (disposition IN ('pending', 'release_to_good', 'scrap', 'return_to_supplier', 'repaired'))
);
CREATE INDEX IF NOT EXISTS daor_lines_daor_idx ON daor_lines (daor_report_id);

CREATE TABLE IF NOT EXISTS mnf_reports (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  mnf_no text NOT NULL,
  mnf_no_norm text NOT NULL,
  report_date date NOT NULL,
  ncr_no text,
  unit_code text,
  reason text,
  cost_bearer text NOT NULL DEFAULT 'supplier',
  status text NOT NULL DEFAULT 'open',
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mnf_reports_status_chk CHECK (status IN ('draft', 'open', 'closed', 'cancelled')),
  CONSTRAINT mnf_reports_cost_bearer_chk CHECK (cost_bearer IN ('md1', 'contractor', 'supplier', 'client'))
);
CREATE UNIQUE INDEX IF NOT EXISTS mnf_reports_project_no_uidx
  ON mnf_reports (project_id, mnf_no_norm);
CREATE INDEX IF NOT EXISTS mnf_reports_project_status_idx
  ON mnf_reports (project_id, status);

CREATE TABLE IF NOT EXISTS mnf_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  mnf_report_id uuid NOT NULL REFERENCES mnf_reports(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid REFERENCES stock_lots(id) ON DELETE SET NULL,
  drawing_no text,
  tag_kks text,
  description text NOT NULL,
  uom text NOT NULL DEFAULT 'PCS',
  drawing_qty numeric(18,3) NOT NULL,
  ras_qty numeric(18,3) NOT NULL,
  diff_qty numeric(18,3) NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mnf_lines_mnf_idx ON mnf_lines (mnf_report_id);

CREATE TABLE IF NOT EXISTS unidentified_materials (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  record_no text NOT NULL,
  record_no_norm text NOT NULL,
  found_date date NOT NULL,
  location_code text,
  description text NOT NULL,
  suspected_party text,
  qty_text text,
  identified_lot_id uuid REFERENCES stock_lots(id) ON DELETE SET NULL,
  disposition_notes text,
  status text NOT NULL DEFAULT 'open',
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT unidentified_materials_status_chk CHECK (status IN ('open', 'identified', 'disposed', 'closed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS unidentified_materials_project_no_uidx
  ON unidentified_materials (project_id, record_no_norm);
CREATE INDEX IF NOT EXISTS unidentified_materials_project_status_idx
  ON unidentified_materials (project_id, status);

CREATE TABLE IF NOT EXISTS rep_vouchers (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  rep_no text NOT NULL,
  rep_no_norm text NOT NULL,
  rep_date date NOT NULL,
  urgency text NOT NULL DEFAULT 'normal',
  reason text,
  resupply_by_party text,
  resupply_due_date date,
  cost_bearer text NOT NULL DEFAULT 'supplier',
  status text NOT NULL DEFAULT 'draft',
  posted_at timestamptz,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rep_vouchers_urgency_chk CHECK (urgency IN ('normal', 'urgent')),
  CONSTRAINT rep_vouchers_status_chk CHECK (status IN ('draft', 'posted', 'cancelled')),
  CONSTRAINT rep_vouchers_cost_bearer_chk CHECK (cost_bearer IN ('md1', 'contractor', 'supplier', 'client'))
);
CREATE UNIQUE INDEX IF NOT EXISTS rep_vouchers_project_no_uidx
  ON rep_vouchers (project_id, rep_no_norm);
CREATE INDEX IF NOT EXISTS rep_vouchers_project_status_idx
  ON rep_vouchers (project_id, status);

CREATE TABLE IF NOT EXISTS rep_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  rep_voucher_id uuid NOT NULL REFERENCES rep_vouchers(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  direction text NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  qty numeric(18,3) NOT NULL,
  owner_bucket text NOT NULL DEFAULT 'org',
  quality_bucket text NOT NULL DEFAULT 'good',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rep_lines_direction_chk CHECK (direction IN ('out', 'in')),
  CONSTRAINT rep_lines_owner_chk CHECK (owner_bucket IN ('org', 'contractor')),
  CONSTRAINT rep_lines_quality_chk CHECK (quality_bucket IN ('good', 'quarantine'))
);
CREATE INDEX IF NOT EXISTS rep_lines_rep_idx ON rep_lines (rep_voucher_id);

CREATE TABLE IF NOT EXISTS resupply_obligations (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  source_type text NOT NULL DEFAULT 'manual',
  source_doc_id uuid,
  source_doc_no text,
  lot_id uuid REFERENCES stock_lots(id) ON DELETE SET NULL,
  description text NOT NULL,
  obligated_party_name text NOT NULL,
  qty_owed numeric(18,3) NOT NULL,
  qty_received_back numeric(18,3) NOT NULL DEFAULT 0.000,
  uom text NOT NULL DEFAULT 'PCS',
  due_date date,
  status text NOT NULL DEFAULT 'open',
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resupply_obligations_source_chk CHECK (source_type IN ('mer', 'daor', 'rep', 'mnf', 'manual')),
  CONSTRAINT resupply_obligations_status_chk CHECK (status IN ('open', 'partial', 'settled', 'waived'))
);
CREATE INDEX IF NOT EXISTS resupply_obligations_project_status_idx
  ON resupply_obligations (project_id, status);
CREATE INDEX IF NOT EXISTS resupply_obligations_source_idx
  ON resupply_obligations (project_id, source_type, source_doc_id);

CREATE TABLE IF NOT EXISTS resupply_receipts (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  obligation_id uuid NOT NULL REFERENCES resupply_obligations(id) ON DELETE CASCADE,
  receipt_date date NOT NULL,
  qty_received numeric(18,3) NOT NULL,
  ref_doc_no text,
  lot_id uuid REFERENCES stock_lots(id) ON DELETE SET NULL,
  owner_bucket text,
  posted_to_ledger boolean NOT NULL DEFAULT false,
  notes text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resupply_receipts_obligation_idx ON resupply_receipts (obligation_id);

CREATE TABLE IF NOT EXISTS location_moves (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  move_no text NOT NULL,
  move_no_norm text NOT NULL,
  move_date date NOT NULL,
  reason text,
  class_mismatch_override_reason text,
  class_mismatch_override_by uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft',
  posted_at timestamptz,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT location_moves_status_chk CHECK (status IN ('draft', 'posted', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS location_moves_project_no_uidx
  ON location_moves (project_id, move_no_norm);
CREATE INDEX IF NOT EXISTS location_moves_project_status_idx
  ON location_moves (project_id, status);

CREATE TABLE IF NOT EXISTS location_move_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  location_move_id uuid NOT NULL REFERENCES location_moves(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  qty numeric(18,3) NOT NULL,
  owner_bucket text NOT NULL DEFAULT 'org',
  quality_bucket text NOT NULL DEFAULT 'good',
  from_location_code text,
  to_location_code text NOT NULL,
  from_storage_class text,
  to_storage_class text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT location_move_lines_owner_chk CHECK (owner_bucket IN ('org', 'contractor')),
  CONSTRAINT location_move_lines_quality_chk CHECK (quality_bucket IN ('unopened', 'good', 'quarantine')),
  CONSTRAINT location_move_lines_to_class_chk CHECK (to_storage_class IS NULL OR to_storage_class IN ('A', 'B', 'C', 'D'))
);
CREATE INDEX IF NOT EXISTS location_move_lines_move_idx ON location_move_lines (location_move_id);

CREATE TABLE IF NOT EXISTS stock_counts (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  count_no text NOT NULL,
  count_no_norm text NOT NULL,
  count_date date NOT NULL,
  warehouse_code text,
  title text,
  status text NOT NULL DEFAULT 'submitted',
  approved_at timestamptz,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approval_notes text,
  rejected_reason text,
  reversed_at timestamptz,
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_counts_status_chk CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_counts_project_no_uidx
  ON stock_counts (project_id, count_no_norm);
CREATE INDEX IF NOT EXISTS stock_counts_project_status_idx
  ON stock_counts (project_id, status);

CREATE TABLE IF NOT EXISTS stock_count_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  stock_count_id uuid NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  lot_id uuid NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
  owner_bucket text NOT NULL DEFAULT 'org',
  quality_bucket text NOT NULL DEFAULT 'good',
  book_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  counted_qty numeric(18,3) NOT NULL,
  diff_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_count_lines_owner_chk CHECK (owner_bucket IN ('org', 'contractor')),
  CONSTRAINT stock_count_lines_quality_chk CHECK (quality_bucket IN ('unopened', 'good', 'quarantine'))
);
CREATE INDEX IF NOT EXISTS stock_count_lines_count_idx ON stock_count_lines (stock_count_id);

CREATE TABLE IF NOT EXISTS purchase_requests (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  request_no text NOT NULL,
  request_no_norm text NOT NULL,
  request_date date NOT NULL,
  strategy_code text,
  has_attachment boolean NOT NULL DEFAULT false,
  urgency text NOT NULL DEFAULT 'normal',
  unit_code text,
  island text,
  system_name text,
  basis_of_supply text NOT NULL DEFAULT 'a',
  basis_party_name text,
  basis_article_no text,
  basis_contract_section text,
  basis_contract_no text,
  basis_responsibility text,
  basis_other_text text,
  total_estimated_irr numeric(18,0) NOT NULL DEFAULT 0,
  pm_ceiling_irr_snapshot numeric(18,0) NOT NULL DEFAULT 500000000,
  requires_deputy_pm_approval boolean NOT NULL DEFAULT false,
  cost_center text,
  status text NOT NULL DEFAULT 'submitted',
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_requests_urgency_chk CHECK (urgency IN ('normal', 'urgent')),
  CONSTRAINT purchase_requests_basis_chk CHECK (basis_of_supply IN ('a', 'b', 'c')),
  CONSTRAINT purchase_requests_status_chk CHECK (status IN ('draft', 'submitted', 'approved', 'not_approved', 'purchased', 'received', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_requests_project_no_uidx
  ON purchase_requests (project_id, request_no_norm);
CREATE INDEX IF NOT EXISTS purchase_requests_project_status_idx
  ON purchase_requests (project_id, status);

CREATE TABLE IF NOT EXISTS purchase_request_lines (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  purchase_request_id uuid NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  material_code text,
  description text NOT NULL,
  technical_specs text,
  qty numeric(18,3) NOT NULL,
  uom text NOT NULL DEFAULT 'PCS',
  estimated_budget_irr numeric(18,0) NOT NULL DEFAULT 0,
  usage text,
  delivered_qty numeric(18,3) NOT NULL DEFAULT 0.000,
  qc_hse_confirmed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_request_lines_pr_idx ON purchase_request_lines (purchase_request_id);

CREATE TABLE IF NOT EXISTS mr_requests (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  mr_no text NOT NULL,
  mr_no_norm text NOT NULL,
  request_date date NOT NULL,
  requester_name text NOT NULL,
  unit_code text,
  source_warehouse_note text,
  description text NOT NULL,
  qty numeric(18,3) NOT NULL,
  uom text NOT NULL DEFAULT 'PCS',
  linked_arrival_id uuid REFERENCES arrival_notices(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'submitted',
  remarks text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mr_requests_status_chk CHECK (status IN ('draft', 'submitted', 'approved', 'fulfilled', 'cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS mr_requests_project_no_uidx
  ON mr_requests (project_id, mr_no_norm);
CREATE INDEX IF NOT EXISTS mr_requests_project_status_idx
  ON mr_requests (project_id, status);

CREATE TABLE IF NOT EXISTS sync_change_log (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  change_seq bigint NOT NULL,
  entity text NOT NULL,
  entity_id uuid NOT NULL,
  op text NOT NULL DEFAULT 'upsert',
  data_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sync_change_log_op_chk CHECK (op IN ('upsert', 'delete'))
);
CREATE UNIQUE INDEX IF NOT EXISTS sync_change_log_proj_seq_uidx
  ON sync_change_log (project_id, change_seq);
CREATE INDEX IF NOT EXISTS sync_change_log_proj_entity_idx
  ON sync_change_log (project_id, entity);

CREATE TABLE IF NOT EXISTS sync_command_receipts (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  command_id uuid NOT NULL,
  device_id text NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  command_type text NOT NULL,
  status text NOT NULL,
  change_seq bigint,
  result_json jsonb,
  error_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sync_command_receipts_proj_cmd_uidx
  ON sync_command_receipts (project_id, command_id);
CREATE INDEX IF NOT EXISTS sync_command_receipts_proj_device_idx
  ON sync_command_receipts (project_id, device_id);
`;

/**
 * Ensures all Phase 1, Phase 2, Phase 3 & Phase 4 relational tables and indexes exist cleanly on both
 * embedded PGlite (local dev / Vitest) and PostgreSQL 16 (production).
 */
export async function ensureSchema(db: DbHandle): Promise<void> {
  await db.execSql(PHASE1_SCHEMA_SQL);
  await db.execSql(PHASE2_SCHEMA_SQL);
  await db.execSql(PHASE3_SCHEMA_SQL);
  await db.execSql(PHASE4_SCHEMA_SQL);
}
