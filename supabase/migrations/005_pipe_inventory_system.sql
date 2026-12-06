-- ============================================================
-- MIGRATION 005: COMPLETE VEHICLE-WISE PIPE INVENTORY SYSTEM
-- ============================================================
-- Safe, idempotent, NON-DESTRUCTIVE migration for Kushwaha Borewell.
-- Run this entire script in Supabase Dashboard -> SQL Editor.
-- Preserves all historical stock & transaction records.
-- ============================================================

-- ── 1. Non-destructive schema enhancements ────────────────────────────────────
ALTER TABLE pipe_types
  ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 100,
  ADD COLUMN IF NOT EXISTS is_predefined BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE pipe_stock_master
  ALTER COLUMN total_qty TYPE NUMERIC(12,2) USING total_qty::NUMERIC(12,2);

ALTER TABLE pipe_stock_vehicle
  ALTER COLUMN current_qty TYPE NUMERIC(12,2) USING current_qty::NUMERIC(12,2);

ALTER TABLE pipe_transactions
  ALTER COLUMN quantity TYPE NUMERIC(12,2) USING quantity::NUMERIC(12,2);

ALTER TABLE pipe_transactions
  ADD COLUMN IF NOT EXISTS txn_date DATE DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS txn_ref TEXT,
  ADD COLUMN IF NOT EXISTS client_request_id UUID;

-- Backfill txn_date for any pre-existing historical rows
UPDATE pipe_transactions
SET txn_date = COALESCE(txn_date, (created_at AT TIME ZONE 'Asia/Kolkata')::DATE, CURRENT_DATE)
WHERE txn_date IS NULL;

-- Expand txn_type CHECK constraint non-destructively (retains all legacy types)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'pipe_transactions'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%txn_type%'
  LOOP
    EXECUTE format('ALTER TABLE pipe_transactions DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE pipe_transactions
  ADD CONSTRAINT pipe_transactions_txn_type_check CHECK (txn_type IN (
    'stock_added', 'stock_reduced',
    'transfer_out', 'transfer_in',
    'purchase', 'issue_to_job', 'return_from_job', 'damaged', 'adjustment'
  ));

-- Unique idempotency key per transaction direction (allows transfer_out + transfer_in to share one client_request_id)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pipe_txn_client_req_type
  ON pipe_transactions (client_request_id, txn_type)
  WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pipe_txn_date_desc
  ON pipe_transactions (txn_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pipe_txn_pipe_type
  ON pipe_transactions (pipe_type_id);

CREATE INDEX IF NOT EXISTS idx_pipe_txn_vehicles
  ON pipe_transactions (source_vehicle_id, dest_vehicle_id);

-- Prevent duplicate active pipe type names (case-insensitive, trimmed)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pipe_types_unique_active_name
  ON pipe_types (LOWER(BTRIM(name)))
  WHERE is_active = TRUE;

-- ── 2. Categories & exact 5 predefined pipe types ─────────────────────────────
INSERT INTO pipe_categories (name, description, is_active) VALUES
  ('PVC Pipe', 'PVC Borewell Casing Pipes', TRUE),
  ('MS Pipe',  'Mild Steel Borewell Casing Pipes', TRUE)
ON CONFLICT (name) DO UPDATE SET is_active = TRUE;

-- Safely archive excluded service items (Depth, Recutting, Flexing, Welding, Filter)
-- NEVER delete rows so any historical references stay intact.
UPDATE pipe_types
SET is_active = FALSE
WHERE LOWER(BTRIM(name)) IN ('depth', 'recutting', 'flexing', 'welding', 'filter');

-- Seed or update the exact 5 predefined pipe types
DO $$
DECLARE
  v_pvc_cat UUID;
  v_ms_cat  UUID;
BEGIN
  SELECT id INTO v_pvc_cat FROM pipe_categories WHERE name = 'PVC Pipe' LIMIT 1;
  SELECT id INTO v_ms_cat  FROM pipe_categories WHERE name = 'MS Pipe'  LIMIT 1;

  -- 1. PVC 8"
  IF EXISTS (SELECT 1 FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'pvc 8"') THEN
    UPDATE pipe_types
    SET name = 'PVC 8"', size = '8"', category_id = v_pvc_cat,
        sort_order = 1, is_predefined = TRUE, is_active = TRUE
    WHERE id = (SELECT id FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'pvc 8"' ORDER BY created_at ASC LIMIT 1);
  ELSE
    INSERT INTO pipe_types (category_id, name, size, sort_order, is_predefined, is_active)
    VALUES (v_pvc_cat, 'PVC 8"', '8"', 1, TRUE, TRUE);
  END IF;

  -- 2. PVC 9"
  IF EXISTS (SELECT 1 FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'pvc 9"') THEN
    UPDATE pipe_types
    SET name = 'PVC 9"', size = '9"', category_id = v_pvc_cat,
        sort_order = 2, is_predefined = TRUE, is_active = TRUE
    WHERE id = (SELECT id FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'pvc 9"' ORDER BY created_at ASC LIMIT 1);
  ELSE
    INSERT INTO pipe_types (category_id, name, size, sort_order, is_predefined, is_active)
    VALUES (v_pvc_cat, 'PVC 9"', '9"', 2, TRUE, TRUE);
  END IF;

  -- 3. MS 8"/9"
  IF EXISTS (SELECT 1 FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'ms 8"/9"') THEN
    UPDATE pipe_types
    SET name = 'MS 8"/9"', size = '8"/9"', category_id = v_ms_cat,
        sort_order = 3, is_predefined = TRUE, is_active = TRUE
    WHERE id = (SELECT id FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'ms 8"/9"' ORDER BY created_at ASC LIMIT 1);
  ELSE
    INSERT INTO pipe_types (category_id, name, size, sort_order, is_predefined, is_active)
    VALUES (v_ms_cat, 'MS 8"/9"', '8"/9"', 3, TRUE, TRUE);
  END IF;

  -- 4. MS 6"
  IF EXISTS (SELECT 1 FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'ms 6"') THEN
    UPDATE pipe_types
    SET name = 'MS 6"', size = '6"', category_id = v_ms_cat,
        sort_order = 4, is_predefined = TRUE, is_active = TRUE
    WHERE id = (SELECT id FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'ms 6"' ORDER BY created_at ASC LIMIT 1);
  ELSE
    INSERT INTO pipe_types (category_id, name, size, sort_order, is_predefined, is_active)
    VALUES (v_ms_cat, 'MS 6"', '6"', 4, TRUE, TRUE);
  END IF;

  -- 5. MS 6.5"
  IF EXISTS (SELECT 1 FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'ms 6.5"') THEN
    UPDATE pipe_types
    SET name = 'MS 6.5"', size = '6.5"', category_id = v_ms_cat,
        sort_order = 5, is_predefined = TRUE, is_active = TRUE
    WHERE id = (SELECT id FROM pipe_types WHERE LOWER(REPLACE(REPLACE(BTRIM(name), '”', '"'), '″', '"')) = 'ms 6.5"' ORDER BY created_at ASC LIMIT 1);
  ELSE
    INSERT INTO pipe_types (category_id, name, size, sort_order, is_predefined, is_active)
    VALUES (v_ms_cat, 'MS 6.5"', '6.5"', 5, TRUE, TRUE);
  END IF;
END $$;

-- ── 3. Internal helpers ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION _pipe_sync_master(p_pipe_type_id UUID)
RETURNS void AS $$
DECLARE
  v_total NUMERIC(12,2);
BEGIN
  SELECT COALESCE(SUM(current_qty), 0) INTO v_total
  FROM pipe_stock_vehicle
  WHERE pipe_type_id = p_pipe_type_id;

  INSERT INTO pipe_stock_master (pipe_type_id, total_qty, updated_at)
  VALUES (p_pipe_type_id, v_total, NOW())
  ON CONFLICT (pipe_type_id)
  DO UPDATE SET total_qty = EXCLUDED.total_qty, updated_at = NOW();
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION _pipe_assert_valid_type(p_pipe_type_id UUID)
RETURNS void AS $$
DECLARE
  v_pt RECORD;
BEGIN
  SELECT id, name, is_active INTO v_pt
  FROM pipe_types
  WHERE id = p_pipe_type_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected pipe type does not exist';
  END IF;
  IF NOT COALESCE(v_pt.is_active, FALSE) THEN
    RAISE EXCEPTION 'Pipe type "%" is archived and cannot be used for new stock movements', v_pt.name;
  END IF;
  IF LOWER(BTRIM(v_pt.name)) IN ('depth', 'recutting', 'flexing', 'welding', 'filter') THEN
    RAISE EXCEPTION 'Item "%" is not a valid pipe inventory type', v_pt.name;
  END IF;
END;
$$ LANGUAGE plpgsql;

-- ── 4. Atomic RPC: Add Stock to a Vehicle ─────────────────────────────────────
CREATE OR REPLACE FUNCTION pipe_add_stock_safe(
  p_vehicle_id        UUID,
  p_pipe_type_id      UUID,
  p_quantity          NUMERIC,
  p_txn_date          DATE DEFAULT CURRENT_DATE,
  p_notes             TEXT DEFAULT NULL,
  p_user_id           UUID DEFAULT NULL,
  p_client_request_id UUID DEFAULT NULL
) RETURNS JSONB AS $$
DECLARE
  v_new_qty    NUMERIC(12,2);
  v_txn        pipe_transactions%ROWTYPE;
  v_ref        TEXT;
BEGIN
  IF p_vehicle_id IS NULL THEN RAISE EXCEPTION 'Vehicle is required'; END IF;
  IF p_pipe_type_id IS NULL THEN RAISE EXCEPTION 'Pipe type is required'; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
    RAISE EXCEPTION 'Selected vehicle does not exist or is inactive';
  END IF;

  PERFORM _pipe_assert_valid_type(p_pipe_type_id);

  -- Idempotency check
  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_txn
    FROM pipe_transactions
    WHERE client_request_id = p_client_request_id AND txn_type = 'stock_added'
    LIMIT 1;
    IF FOUND THEN
      SELECT COALESCE(current_qty, 0) INTO v_new_qty
      FROM pipe_stock_vehicle
      WHERE vehicle_id = p_vehicle_id AND pipe_type_id = p_pipe_type_id;
      RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_txn.txn_ref, 'new_qty', v_new_qty, 'duplicate', TRUE);
    END IF;
  END IF;

  -- Upsert vehicle stock balance atomically
  INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
  VALUES (p_vehicle_id, p_pipe_type_id, ROUND(p_quantity, 2), NOW())
  ON CONFLICT (vehicle_id, pipe_type_id)
  DO UPDATE SET
    current_qty = pipe_stock_vehicle.current_qty + ROUND(p_quantity, 2),
    updated_at  = NOW()
  RETURNING current_qty INTO v_new_qty;

  PERFORM _pipe_sync_master(p_pipe_type_id);

  v_ref := 'ADD-' || TO_CHAR(COALESCE(p_txn_date, CURRENT_DATE), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_vehicle_id, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id, 'stock_added', ROUND(p_quantity, 2), COALESCE(p_txn_date, CURRENT_DATE),
    NULL, p_vehicle_id,
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''), v_ref, p_client_request_id, COALESCE(p_user_id, auth.uid())
  ) RETURNING * INTO v_txn;

  RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_ref, 'new_qty', v_new_qty, 'duplicate', FALSE);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

-- ── 5. Atomic RPC: Plus (+) / Minus (-) Stock Adjustment ──────────────────────
CREATE OR REPLACE FUNCTION pipe_adjust_stock_safe(
  p_vehicle_id        UUID,
  p_pipe_type_id      UUID,
  p_delta             NUMERIC,
  p_reason            TEXT DEFAULT NULL,
  p_txn_date          DATE DEFAULT CURRENT_DATE,
  p_user_id           UUID DEFAULT NULL,
  p_client_request_id UUID DEFAULT NULL
) RETURNS JSONB AS $$
DECLARE
  v_cur_qty    NUMERIC(12,2);
  v_new_qty    NUMERIC(12,2);
  v_txn_type   TEXT;
  v_clean_rsn  TEXT;
  v_txn        pipe_transactions%ROWTYPE;
  v_ref        TEXT;
BEGIN
  IF p_vehicle_id IS NULL THEN RAISE EXCEPTION 'Vehicle is required'; END IF;
  IF p_pipe_type_id IS NULL THEN RAISE EXCEPTION 'Pipe type is required'; END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Adjustment quantity must be non-zero';
  END IF;

  v_clean_rsn := NULLIF(BTRIM(COALESCE(p_reason, '')), '');
  IF p_delta < 0 AND v_clean_rsn IS NULL THEN
    RAISE EXCEPTION 'A reason is required when reducing stock';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
    RAISE EXCEPTION 'Selected vehicle does not exist or is inactive';
  END IF;

  PERFORM _pipe_assert_valid_type(p_pipe_type_id);
  v_txn_type := CASE WHEN p_delta > 0 THEN 'stock_added' ELSE 'stock_reduced' END;

  -- Idempotency check
  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_txn
    FROM pipe_transactions
    WHERE client_request_id = p_client_request_id AND txn_type = v_txn_type
    LIMIT 1;
    IF FOUND THEN
      SELECT COALESCE(current_qty, 0) INTO v_new_qty
      FROM pipe_stock_vehicle
      WHERE vehicle_id = p_vehicle_id AND pipe_type_id = p_pipe_type_id;
      RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_txn.txn_ref, 'new_qty', v_new_qty, 'duplicate', TRUE);
    END IF;
  END IF;

  -- Lock vehicle stock row if it exists
  SELECT current_qty INTO v_cur_qty
  FROM pipe_stock_vehicle
  WHERE vehicle_id = p_vehicle_id AND pipe_type_id = p_pipe_type_id
  FOR UPDATE;

  v_cur_qty := COALESCE(v_cur_qty, 0);
  v_new_qty := v_cur_qty + ROUND(p_delta, 2);

  IF v_new_qty < 0 THEN
    RAISE EXCEPTION 'Insufficient stock. Available: %, Requested reduction: %', v_cur_qty, ABS(ROUND(p_delta, 2));
  END IF;

  INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
  VALUES (p_vehicle_id, p_pipe_type_id, v_new_qty, NOW())
  ON CONFLICT (vehicle_id, pipe_type_id)
  DO UPDATE SET current_qty = EXCLUDED.current_qty, updated_at = NOW();

  PERFORM _pipe_sync_master(p_pipe_type_id);

  v_ref := (CASE WHEN p_delta > 0 THEN 'ADJ+' ELSE 'ADJ-' END)
    || TO_CHAR(COALESCE(p_txn_date, CURRENT_DATE), 'YYYYMMDD') || '-'
    || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_vehicle_id, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id,
    v_txn_type,
    ROUND(p_delta, 2),
    COALESCE(p_txn_date, CURRENT_DATE),
    CASE WHEN p_delta < 0 THEN p_vehicle_id ELSE NULL END,
    CASE WHEN p_delta > 0 THEN p_vehicle_id ELSE NULL END,
    v_clean_rsn,
    v_ref,
    p_client_request_id,
    COALESCE(p_user_id, auth.uid())
  ) RETURNING * INTO v_txn;

  RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_ref, 'new_qty', v_new_qty, 'duplicate', FALSE);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

-- ── 6. Atomic RPC: Vehicle-to-Vehicle Transfer (Deadlock-safe + Idempotent) ──
CREATE OR REPLACE FUNCTION pipe_transfer_stock_safe(
  p_pipe_type_id      UUID,
  p_from_vehicle_id   UUID,
  p_to_vehicle_id     UUID,
  p_quantity          NUMERIC,
  p_txn_date          DATE DEFAULT CURRENT_DATE,
  p_notes             TEXT DEFAULT NULL,
  p_user_id           UUID DEFAULT NULL,
  p_client_request_id UUID DEFAULT NULL
) RETURNS JSONB AS $$
DECLARE
  v_qty        NUMERIC(12,2);
  v_from_qty   NUMERIC(12,2);
  v_to_qty     NUMERIC(12,2);
  v_txn        pipe_transactions%ROWTYPE;
  v_ref        TEXT;
  v_first_vid  UUID;
  v_second_vid UUID;
BEGIN
  IF p_pipe_type_id IS NULL THEN RAISE EXCEPTION 'Pipe type is required'; END IF;
  IF p_from_vehicle_id IS NULL OR p_to_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'Both source and destination vehicles are required';
  END IF;
  IF p_from_vehicle_id = p_to_vehicle_id THEN
    RAISE EXCEPTION 'Source and destination vehicles must be different';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be greater than zero';
  END IF;

  v_qty := ROUND(p_quantity, 2);

  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_from_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
    RAISE EXCEPTION 'Source vehicle does not exist or is inactive';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_to_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
    RAISE EXCEPTION 'Destination vehicle does not exist or is inactive';
  END IF;

  PERFORM _pipe_assert_valid_type(p_pipe_type_id);

  -- Idempotency check
  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_txn
    FROM pipe_transactions
    WHERE client_request_id = p_client_request_id AND txn_type = 'transfer_out'
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('txn_ref', v_txn.txn_ref, 'duplicate', TRUE);
    END IF;
  END IF;

  -- Lock vehicle stock rows in deterministic UUID order to prevent deadlocks
  IF p_from_vehicle_id < p_to_vehicle_id THEN
    v_first_vid := p_from_vehicle_id; v_second_vid := p_to_vehicle_id;
  ELSE
    v_first_vid := p_to_vehicle_id;   v_second_vid := p_from_vehicle_id;
  END IF;

  PERFORM 1 FROM pipe_stock_vehicle
  WHERE pipe_type_id = p_pipe_type_id AND vehicle_id IN (v_first_vid, v_second_vid)
  ORDER BY vehicle_id
  FOR UPDATE;

  SELECT COALESCE(current_qty, 0) INTO v_from_qty
  FROM pipe_stock_vehicle
  WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id;

  IF v_from_qty IS NULL OR v_from_qty < v_qty THEN
    RAISE EXCEPTION 'Insufficient stock in source vehicle. Available: %, Requested: %', COALESCE(v_from_qty, 0), v_qty;
  END IF;

  -- 1. Deduct from source
  UPDATE pipe_stock_vehicle
  SET current_qty = current_qty - v_qty, updated_at = NOW()
  WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id
  RETURNING current_qty INTO v_from_qty;

  -- 2. Add to destination (upsert)
  INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
  VALUES (p_to_vehicle_id, p_pipe_type_id, v_qty, NOW())
  ON CONFLICT (vehicle_id, pipe_type_id)
  DO UPDATE SET current_qty = pipe_stock_vehicle.current_qty + v_qty, updated_at = NOW()
  RETURNING current_qty INTO v_to_qty;

  -- Consolidated master total remains unchanged by construction, keep synced
  PERFORM _pipe_sync_master(p_pipe_type_id);

  v_ref := 'TRF-' || TO_CHAR(COALESCE(p_txn_date, CURRENT_DATE), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

  -- 3. Log transfer_out and transfer_in atomically with shared txn_ref
  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_vehicle_id, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id, 'transfer_out', -v_qty, COALESCE(p_txn_date, CURRENT_DATE),
    p_from_vehicle_id, p_to_vehicle_id,
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''), v_ref, p_client_request_id, COALESCE(p_user_id, auth.uid())
  );

  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_vehicle_id, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id, 'transfer_in', v_qty, COALESCE(p_txn_date, CURRENT_DATE),
    p_from_vehicle_id, p_to_vehicle_id,
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''), v_ref, p_client_request_id, COALESCE(p_user_id, auth.uid())
  );

  RETURN jsonb_build_object(
    'txn_ref', v_ref,
    'from_qty', v_from_qty,
    'to_qty', v_to_qty,
    'duplicate', FALSE
  );
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

-- ── 7. Safe Archive RPC (never deletes pipe types with stock or history) ─────
CREATE OR REPLACE FUNCTION pipe_archive_type_safe(p_pipe_type_id UUID)
RETURNS JSONB AS $$
DECLARE
  v_total  NUMERIC(12,2);
  v_predef BOOLEAN;
BEGIN
  SELECT COALESCE(is_predefined, FALSE) INTO v_predef
  FROM pipe_types WHERE id = p_pipe_type_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pipe type not found';
  END IF;
  IF v_predef THEN
    RAISE EXCEPTION 'Predefined pipe types cannot be archived';
  END IF;

  SELECT COALESCE(SUM(current_qty), 0) INTO v_total
  FROM pipe_stock_vehicle WHERE pipe_type_id = p_pipe_type_id;

  IF v_total > 0 THEN
    RAISE EXCEPTION 'Cannot archive pipe type while % stock remains across vehicles', v_total;
  END IF;

  UPDATE pipe_types SET is_active = FALSE WHERE id = p_pipe_type_id;
  RETURN jsonb_build_object('archived', TRUE, 'id', p_pipe_type_id);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

-- Ensure RLS policies are present & append-only on pipe_transactions
ALTER TABLE pipe_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_stock_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_stock_vehicle ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_transactions ENABLE ROW LEVEL SECURITY;

-- Grant execute permissions to authenticated users
GRANT EXECUTE ON FUNCTION pipe_add_stock_safe(UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_adjust_stock_safe(UUID, UUID, NUMERIC, TEXT, DATE, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_transfer_stock_safe(UUID, UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_archive_type_safe(UUID) TO authenticated;

-- Verification output (shows the 5 active predefined pipe types immediately)
SELECT sort_order, name, size, is_predefined, is_active
FROM pipe_types
WHERE is_active = TRUE
ORDER BY sort_order, name;
