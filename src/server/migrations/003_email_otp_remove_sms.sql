-- SAMAAN Stage 1 Migration: Remove SMS OTP & Enable Email OTP Authentication
-- Safe, idempotent upgrade for existing PostgreSQL 14+ databases.
-- Preserves all existing `app_users` records (including active SUPERUSER accounts).

-- 1. Track email verification state on app_users without locking out existing accounts
ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill existing approved / superuser accounts that already have an email address
UPDATE app_users
SET email_verified = TRUE
WHERE (role = 'SUPERUSER' OR status = 'APPROVED')
  AND email IS NOT NULL
  AND TRIM(email) <> ''
  AND email_verified = FALSE;

-- 2. Partial case-insensitive unique email index (safe when legacy rows have NULL/empty email)
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_email_lower_unique
  ON app_users (LOWER(TRIM(email)))
  WHERE email IS NOT NULL AND TRIM(email) <> '';

-- 3. Hashed Email OTP codes for REGISTER, LOGIN, and RESET_PASSWORD flows (10-minute expiry)
CREATE TABLE IF NOT EXISTS email_otps (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('LOGIN', 'REGISTER', 'RESET_PASSWORD')),
  code_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_otps_email_purpose_created
  ON email_otps (LOWER(email), purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_otps_expires_at
  ON email_otps (expires_at);

-- 4. Remove legacy SMS OTP table (no user records are affected)
DROP TABLE IF EXISTS sms_otps;
