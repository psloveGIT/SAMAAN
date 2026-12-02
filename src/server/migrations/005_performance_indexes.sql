-- ==============================================================================
-- SAMAAN Migration 005 — Non-Destructive Performance Indexes (Stage 3A)
-- Strictly read/query acceleration indexes ONLY.
-- Zero table alterations, zero column changes, zero data restructuring.
-- ==============================================================================

-- 1. Fast active-record lookup & recency ordering per project and collection
CREATE INDEX IF NOT EXISTS idx_project_records_active_collection_updated
  ON project_records (project_id, collection_name, updated_at DESC)
  WHERE deleted_at IS NULL;

-- 2. JSONB GIN index (jsonb_path_ops) for containment & multi-field category/filter queries on active rows
CREATE INDEX IF NOT EXISTS idx_project_records_active_data_gin
  ON project_records USING GIN (data jsonb_path_ops)
  WHERE deleted_at IS NULL;

-- 3. Expression indexes on high-frequency filter, join, and sort fields (active rows only)
CREATE INDEX IF NOT EXISTS idx_project_records_active_packing_list_no
  ON project_records (project_id, collection_name, (data->>'packingListNo'))
  WHERE deleted_at IS NULL AND (data ? 'packingListNo');

CREATE INDEX IF NOT EXISTS idx_project_records_active_shipment_no
  ON project_records (project_id, collection_name, (data->>'shipmentNo'))
  WHERE deleted_at IS NULL AND (data ? 'shipmentNo');

CREATE INDEX IF NOT EXISTS idx_project_records_active_island
  ON project_records (project_id, collection_name, (data->>'island'))
  WHERE deleted_at IS NULL AND (data ? 'island');

CREATE INDEX IF NOT EXISTS idx_project_records_active_arrival_date
  ON project_records (project_id, collection_name, (data->>'arrivalDate'))
  WHERE deleted_at IS NULL AND (data ? 'arrivalDate');

CREATE INDEX IF NOT EXISTS idx_project_records_active_row_no
  ON project_records (project_id, collection_name, (data->>'rowNo'))
  WHERE deleted_at IS NULL AND (data ? 'rowNo');
