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

/**
 * Ensures all Phase 1 relational tables and indexes exist cleanly on both
 * embedded PGlite (local dev / Vitest) and PostgreSQL 16 (production).
 */
export async function ensureSchema(db: DbHandle): Promise<void> {
  await db.execSql(PHASE1_SCHEMA_SQL);
}
