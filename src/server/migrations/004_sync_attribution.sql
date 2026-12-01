-- SAMAAN Power Plant Warehouse Management System
-- Migration 004: Safe idempotent sync attribution columns & lookup index
-- Ensures `updated_by` and `updated_at` exist on `project_records` for all
-- legacy and fresh deployments without breaking existing rows.

ALTER TABLE project_records
  ADD COLUMN IF NOT EXISTS updated_by TEXT;

ALTER TABLE project_records
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_project_records_project_updated_at
  ON project_records (project_id, updated_at DESC);
