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

/**
 * Ensures all Phase 1 & Phase 2 relational tables and indexes exist cleanly on both
 * embedded PGlite (local dev / Vitest) and PostgreSQL 16 (production).
 */
export async function ensureSchema(db: DbHandle): Promise<void> {
  await db.execSql(PHASE1_SCHEMA_SQL);
  await db.execSql(PHASE2_SCHEMA_SQL);
}
