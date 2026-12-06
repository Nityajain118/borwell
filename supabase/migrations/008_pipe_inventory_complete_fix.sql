-- ============================================================
-- MIGRATION 008: COMPLETE PIPE INVENTORY SCHEMA & RPC FIX
-- ============================================================
-- Safe, idempotent, NON-DESTRUCTIVE consolidated migration.
-- Run once in Supabase Dashboard -> SQL Editor (optional: the
-- frontend already works safely on the base schema, and running
-- this upgrades all pipe operations to single-round-trip atomic
-- PostgreSQL RPCs with row-level FOR UPDATE locking and DB-level
-- client_request_id idempotency).
--
-- NEVER deletes or resets existing stock or transaction rows.
-- ============================================================

-- ── 1. Ensure pipe_types metadata & numeric quantities ────────────────────────
ALTER TABLE pipe_types
  ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 100,
  ADD COLUMN IF NOT EXISTS is_predefined BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE pipe_stock_master
  ALTER COLUMN total_qty TYPE NUMERIC(12,2) USING total_qty::NUMERIC(12,2);

ALTER TABLE pipe_stock_vehicle
  ALTER COLUMN current_qty TYPE NUMERIC(12,2) USING current_qty::NUMERIC(12,2);

ALTER TABLE pipe_transactions
  ALTER COLUMN quantity TYPE NUMERIC(12,2) USING quantity::NUMERIC(12,2);

-- ── 2. Ensure pipe_transactions columns & expanded CHECK constraint ───────────
ALTER TABLE pipe_transactions
  ADD COLUMN IF NOT EXISTS txn_date DATE DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS txn_ref TEXT,
  ADD COLUMN IF NOT EXISTS client_request_id UUID,
  ADD COLUMN IF NOT EXISTS source_location TEXT,
  ADD COLUMN IF NOT EXISTS dest_location TEXT;

-- Safely add location CHECK constraints if missing
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'pipe_transactions'::regclass
      AND conname = 'pipe_transactions_source_location_check'
  ) THEN
    ALTER TABLE pipe_transactions
      ADD CONSTRAINT pipe_transactions_source_location_check
      CHECK (source_location IS NULL OR source_location IN ('godown', 'vehicle'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'pipe_transactions'::regclass
      AND conname = 'pipe_transactions_dest_location_check'
  ) THEN
    ALTER TABLE pipe_transactions
      ADD CONSTRAINT pipe_transactions_dest_location_check
      CHECK (dest_location IS NULL OR dest_location IN ('godown', 'vehicle'));
  END IF;
END $$;

-- Backfill txn_date & locations non-destructively
UPDATE pipe_transactions
SET txn_date = COALESCE(txn_date, (created_at AT TIME ZONE 'Asia/Kolkata')::DATE, CURRENT_DATE)
WHERE txn_date IS NULL;

UPDATE pipe_transactions
SET source_location = 'vehicle'
WHERE source_vehicle_id IS NOT NULL AND source_location IS NULL;

UPDATE pipe_transactions
SET dest_location = 'vehicle'
WHERE dest_vehicle_id IS NOT NULL AND dest_location IS NULL;

-- Expand txn_type CHECK constraint (preserves all legacy & new txn types)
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

-- Indexes (idempotent)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pipe_txn_client_req_type
  ON pipe_transactions (client_request_id, txn_type)
  WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pipe_txn_date_desc
  ON pipe_transactions (txn_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pipe_txn_pipe_type
  ON pipe_transactions (pipe_type_id);

CREATE INDEX IF NOT EXISTS idx_pipe_txn_vehicles
  ON pipe_transactions (source_vehicle_id, dest_vehicle_id);

CREATE INDEX IF NOT EXISTS idx_pipe_txn_locations
  ON pipe_transactions (source_location, dest_location);

-- ── 3. Dedicated Godown Stock Table (safely preserving existing balances) ─────
CREATE TABLE IF NOT EXISTS pipe_stock_godown (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pipe_type_id  UUID NOT NULL REFERENCES pipe_types(id) UNIQUE,
  current_qty   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (current_qty >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- If pipe_stock_godown is currently empty, safely seed it from existing pipe_stock_master
-- Godown balances so zero stock is ever lost when upgrading from base schema_final.sql.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pipe_stock_godown LIMIT 1) THEN
    INSERT INTO pipe_stock_godown (pipe_type_id, current_qty, updated_at)
    SELECT pipe_type_id, GREATEST(COALESCE(total_qty, 0), 0), COALESCE(updated_at, NOW())
    FROM pipe_stock_master
    WHERE COALESCE(total_qty, 0) > 0
    ON CONFLICT (pipe_type_id) DO NOTHING;
  END IF;
END $$;

ALTER TABLE pipe_stock_godown ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read all" ON pipe_stock_godown;
DROP POLICY IF EXISTS "Authenticated users can insert" ON pipe_stock_godown;
DROP POLICY IF EXISTS "Authenticated users can update" ON pipe_stock_godown;
CREATE POLICY "Authenticated users can read all" ON pipe_stock_godown FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON pipe_stock_godown FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON pipe_stock_godown FOR UPDATE TO authenticated USING (true);

-- ── 4. Internal Helpers ───────────────────────────────────────────────────────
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

CREATE OR REPLACE FUNCTION _pipe_sync_master(p_pipe_type_id UUID)
RETURNS void AS $$
DECLARE
  v_veh_total    NUMERIC(12,2);
  v_godown_total NUMERIC(12,2);
BEGIN
  SELECT COALESCE(SUM(current_qty), 0) INTO v_veh_total
  FROM pipe_stock_vehicle
  WHERE pipe_type_id = p_pipe_type_id;

  SELECT COALESCE(current_qty, 0) INTO v_godown_total
  FROM pipe_stock_godown
  WHERE pipe_type_id = p_pipe_type_id;

  INSERT INTO pipe_stock_master (pipe_type_id, total_qty, updated_at)
  VALUES (p_pipe_type_id, v_veh_total + COALESCE(v_godown_total, 0), NOW())
  ON CONFLICT (pipe_type_id)
  DO UPDATE SET total_qty = EXCLUDED.total_qty, updated_at = NOW();
END;
$$ LANGUAGE plpgsql;

-- ── 5. Atomic RPCs (Add, Adjust +/-, Transfer, Archive) ──────────────────────
CREATE OR REPLACE FUNCTION pipe_add_stock_location_safe(
  p_location_type     TEXT,
  p_vehicle_id        UUID,
  p_pipe_type_id      UUID,
  p_quantity          NUMERIC,
  p_txn_date          DATE DEFAULT CURRENT_DATE,
  p_notes             TEXT DEFAULT NULL,
  p_user_id           UUID DEFAULT NULL,
  p_client_request_id UUID DEFAULT NULL
) RETURNS JSONB AS $$
DECLARE
  v_loc     TEXT;
  v_qty     NUMERIC(12,2);
  v_new_qty NUMERIC(12,2);
  v_txn     pipe_transactions%ROWTYPE;
  v_ref     TEXT;
BEGIN
  v_loc := LOWER(BTRIM(COALESCE(p_location_type, '')));
  IF v_loc NOT IN ('godown', 'vehicle') THEN
    RAISE EXCEPTION 'Invalid stock location type. Must be godown or vehicle.';
  END IF;
  IF p_pipe_type_id IS NULL THEN RAISE EXCEPTION 'Pipe type is required'; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be greater than zero'; END IF;

  v_qty := ROUND(p_quantity, 2);
  PERFORM _pipe_assert_valid_type(p_pipe_type_id);

  IF v_loc = 'vehicle' THEN
    IF p_vehicle_id IS NULL THEN RAISE EXCEPTION 'Vehicle is required'; END IF;
    IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
      RAISE EXCEPTION 'Selected vehicle does not exist or is inactive';
    END IF;
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_txn
    FROM pipe_transactions
    WHERE client_request_id = p_client_request_id AND txn_type = 'stock_added'
    LIMIT 1;
    IF FOUND THEN
      IF v_loc = 'godown' THEN
        SELECT COALESCE(current_qty, 0) INTO v_new_qty FROM pipe_stock_godown WHERE pipe_type_id = p_pipe_type_id;
      ELSE
        SELECT COALESCE(current_qty, 0) INTO v_new_qty FROM pipe_stock_vehicle WHERE vehicle_id = p_vehicle_id AND pipe_type_id = p_pipe_type_id;
      END IF;
      RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_txn.txn_ref, 'new_qty', COALESCE(v_new_qty, 0), 'duplicate', TRUE);
    END IF;
  END IF;

  IF v_loc = 'godown' THEN
    INSERT INTO pipe_stock_godown (pipe_type_id, current_qty, updated_at)
    VALUES (p_pipe_type_id, v_qty, NOW())
    ON CONFLICT (pipe_type_id)
    DO UPDATE SET current_qty = pipe_stock_godown.current_qty + v_qty, updated_at = NOW()
    RETURNING current_qty INTO v_new_qty;
  ELSE
    INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
    VALUES (p_vehicle_id, p_pipe_type_id, v_qty, NOW())
    ON CONFLICT (vehicle_id, pipe_type_id)
    DO UPDATE SET current_qty = pipe_stock_vehicle.current_qty + v_qty, updated_at = NOW()
    RETURNING current_qty INTO v_new_qty;
  END IF;

  PERFORM _pipe_sync_master(p_pipe_type_id);

  v_ref := 'ADD-' || TO_CHAR(COALESCE(p_txn_date, CURRENT_DATE), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_location, source_vehicle_id,
    dest_location, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id, 'stock_added', v_qty, COALESCE(p_txn_date, CURRENT_DATE),
    NULL, NULL,
    v_loc, CASE WHEN v_loc = 'vehicle' THEN p_vehicle_id ELSE NULL END,
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''), v_ref, p_client_request_id, COALESCE(p_user_id, auth.uid())
  ) RETURNING * INTO v_txn;

  RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_ref, 'new_qty', v_new_qty, 'duplicate', FALSE);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

CREATE OR REPLACE FUNCTION pipe_adjust_stock_location_safe(
  p_location_type     TEXT,
  p_vehicle_id        UUID,
  p_pipe_type_id      UUID,
  p_delta             NUMERIC,
  p_reason            TEXT DEFAULT NULL,
  p_txn_date          DATE DEFAULT CURRENT_DATE,
  p_user_id           UUID DEFAULT NULL,
  p_client_request_id UUID DEFAULT NULL
) RETURNS JSONB AS $$
DECLARE
  v_loc       TEXT;
  v_delta     NUMERIC(12,2);
  v_cur_qty   NUMERIC(12,2);
  v_new_qty   NUMERIC(12,2);
  v_txn_type  TEXT;
  v_clean_rsn TEXT;
  v_txn       pipe_transactions%ROWTYPE;
  v_ref       TEXT;
BEGIN
  v_loc := LOWER(BTRIM(COALESCE(p_location_type, '')));
  IF v_loc NOT IN ('godown', 'vehicle') THEN
    RAISE EXCEPTION 'Invalid stock location type. Must be godown or vehicle.';
  END IF;
  IF p_pipe_type_id IS NULL THEN RAISE EXCEPTION 'Pipe type is required'; END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN RAISE EXCEPTION 'Adjustment quantity must be non-zero'; END IF;

  v_delta := ROUND(p_delta, 2);
  v_clean_rsn := NULLIF(BTRIM(COALESCE(p_reason, '')), '');
  IF v_delta < 0 AND v_clean_rsn IS NULL THEN
    RAISE EXCEPTION 'A reason is required when reducing stock';
  END IF;

  PERFORM _pipe_assert_valid_type(p_pipe_type_id);

  IF v_loc = 'vehicle' THEN
    IF p_vehicle_id IS NULL THEN RAISE EXCEPTION 'Vehicle is required'; END IF;
    IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
      RAISE EXCEPTION 'Selected vehicle does not exist or is inactive';
    END IF;
  END IF;

  v_txn_type := CASE WHEN v_delta > 0 THEN 'stock_added' ELSE 'stock_reduced' END;

  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_txn
    FROM pipe_transactions
    WHERE client_request_id = p_client_request_id AND txn_type = v_txn_type
    LIMIT 1;
    IF FOUND THEN
      IF v_loc = 'godown' THEN
        SELECT COALESCE(current_qty, 0) INTO v_new_qty FROM pipe_stock_godown WHERE pipe_type_id = p_pipe_type_id;
      ELSE
        SELECT COALESCE(current_qty, 0) INTO v_new_qty FROM pipe_stock_vehicle WHERE vehicle_id = p_vehicle_id AND pipe_type_id = p_pipe_type_id;
      END IF;
      RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_txn.txn_ref, 'new_qty', COALESCE(v_new_qty, 0), 'duplicate', TRUE);
    END IF;
  END IF;

  IF v_loc = 'godown' THEN
    SELECT current_qty INTO v_cur_qty FROM pipe_stock_godown WHERE pipe_type_id = p_pipe_type_id FOR UPDATE;
    v_cur_qty := COALESCE(v_cur_qty, 0);
    v_new_qty := v_cur_qty + v_delta;
    IF v_new_qty < 0 THEN
      RAISE EXCEPTION 'Insufficient Godown stock. Available: %, Requested reduction: %', v_cur_qty, ABS(v_delta);
    END IF;
    INSERT INTO pipe_stock_godown (pipe_type_id, current_qty, updated_at)
    VALUES (p_pipe_type_id, v_new_qty, NOW())
    ON CONFLICT (pipe_type_id)
    DO UPDATE SET current_qty = EXCLUDED.current_qty, updated_at = NOW();
  ELSE
    SELECT current_qty INTO v_cur_qty FROM pipe_stock_vehicle WHERE vehicle_id = p_vehicle_id AND pipe_type_id = p_pipe_type_id FOR UPDATE;
    v_cur_qty := COALESCE(v_cur_qty, 0);
    v_new_qty := v_cur_qty + v_delta;
    IF v_new_qty < 0 THEN
      RAISE EXCEPTION 'Insufficient stock. Available: %, Requested reduction: %', v_cur_qty, ABS(v_delta);
    END IF;
    INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
    VALUES (p_vehicle_id, p_pipe_type_id, v_new_qty, NOW())
    ON CONFLICT (vehicle_id, pipe_type_id)
    DO UPDATE SET current_qty = EXCLUDED.current_qty, updated_at = NOW();
  END IF;

  PERFORM _pipe_sync_master(p_pipe_type_id);

  v_ref := (CASE WHEN v_delta > 0 THEN 'ADJ+' ELSE 'ADJ-' END)
    || TO_CHAR(COALESCE(p_txn_date, CURRENT_DATE), 'YYYYMMDD') || '-'
    || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_location, source_vehicle_id,
    dest_location, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id, v_txn_type, v_delta, COALESCE(p_txn_date, CURRENT_DATE),
    CASE WHEN v_delta < 0 THEN v_loc ELSE NULL END,
    CASE WHEN v_delta < 0 AND v_loc = 'vehicle' THEN p_vehicle_id ELSE NULL END,
    CASE WHEN v_delta > 0 THEN v_loc ELSE NULL END,
    CASE WHEN v_delta > 0 AND v_loc = 'vehicle' THEN p_vehicle_id ELSE NULL END,
    v_clean_rsn, v_ref, p_client_request_id, COALESCE(p_user_id, auth.uid())
  ) RETURNING * INTO v_txn;

  RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_ref, 'new_qty', v_new_qty, 'duplicate', FALSE);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

CREATE OR REPLACE FUNCTION pipe_transfer_location_safe(
  p_pipe_type_id      UUID,
  p_from_type         TEXT,
  p_from_vehicle_id   UUID,
  p_to_type           TEXT,
  p_to_vehicle_id     UUID,
  p_quantity          NUMERIC,
  p_txn_date          DATE DEFAULT CURRENT_DATE,
  p_notes             TEXT DEFAULT NULL,
  p_user_id           UUID DEFAULT NULL,
  p_client_request_id UUID DEFAULT NULL
) RETURNS JSONB AS $$
DECLARE
  v_from_loc   TEXT;
  v_to_loc     TEXT;
  v_qty        NUMERIC(12,2);
  v_from_qty   NUMERIC(12,2);
  v_to_qty     NUMERIC(12,2);
  v_txn        pipe_transactions%ROWTYPE;
  v_ref        TEXT;
  v_first_vid  UUID;
  v_second_vid UUID;
BEGIN
  v_from_loc := LOWER(BTRIM(COALESCE(p_from_type, '')));
  v_to_loc   := LOWER(BTRIM(COALESCE(p_to_type, '')));

  IF p_pipe_type_id IS NULL THEN RAISE EXCEPTION 'Pipe type is required'; END IF;
  IF v_from_loc NOT IN ('godown', 'vehicle') OR v_to_loc NOT IN ('godown', 'vehicle') THEN
    RAISE EXCEPTION 'Source and destination locations must be godown or vehicle';
  END IF;
  IF v_from_loc = 'godown' AND v_to_loc = 'godown' THEN
    RAISE EXCEPTION 'Source and destination cannot both be Godown';
  END IF;
  IF v_from_loc = 'vehicle' AND v_to_loc = 'vehicle' AND p_from_vehicle_id = p_to_vehicle_id THEN
    RAISE EXCEPTION 'Source and destination vehicles must be different';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Transfer quantity must be greater than zero'; END IF;

  v_qty := ROUND(p_quantity, 2);
  PERFORM _pipe_assert_valid_type(p_pipe_type_id);

  IF v_from_loc = 'vehicle' THEN
    IF p_from_vehicle_id IS NULL THEN RAISE EXCEPTION 'Source vehicle is required'; END IF;
    IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_from_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
      RAISE EXCEPTION 'Source vehicle does not exist or is inactive';
    END IF;
  END IF;
  IF v_to_loc = 'vehicle' THEN
    IF p_to_vehicle_id IS NULL THEN RAISE EXCEPTION 'Destination vehicle is required'; END IF;
    IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_to_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
      RAISE EXCEPTION 'Destination vehicle does not exist or is inactive';
    END IF;
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_txn
    FROM pipe_transactions
    WHERE client_request_id = p_client_request_id AND txn_type = 'transfer_out'
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('txn_ref', v_txn.txn_ref, 'duplicate', TRUE);
    END IF;
  END IF;

  IF v_from_loc = 'godown' OR v_to_loc = 'godown' THEN
    PERFORM 1 FROM pipe_stock_godown WHERE pipe_type_id = p_pipe_type_id FOR UPDATE;
  END IF;

  IF v_from_loc = 'vehicle' AND v_to_loc = 'vehicle' THEN
    IF p_from_vehicle_id < p_to_vehicle_id THEN
      v_first_vid := p_from_vehicle_id; v_second_vid := p_to_vehicle_id;
    ELSE
      v_first_vid := p_to_vehicle_id;   v_second_vid := p_from_vehicle_id;
    END IF;
    PERFORM 1 FROM pipe_stock_vehicle
    WHERE pipe_type_id = p_pipe_type_id AND vehicle_id IN (v_first_vid, v_second_vid)
    ORDER BY vehicle_id FOR UPDATE;
  ELSIF v_from_loc = 'vehicle' THEN
    PERFORM 1 FROM pipe_stock_vehicle WHERE pipe_type_id = p_pipe_type_id AND vehicle_id = p_from_vehicle_id FOR UPDATE;
  ELSIF v_to_loc = 'vehicle' THEN
    PERFORM 1 FROM pipe_stock_vehicle WHERE pipe_type_id = p_pipe_type_id AND vehicle_id = p_to_vehicle_id FOR UPDATE;
  END IF;

  IF v_from_loc = 'godown' THEN
    SELECT COALESCE(current_qty, 0) INTO v_from_qty FROM pipe_stock_godown WHERE pipe_type_id = p_pipe_type_id;
    IF v_from_qty IS NULL OR v_from_qty < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock in Godown. Available: %, Requested: %', COALESCE(v_from_qty, 0), v_qty;
    END IF;
    UPDATE pipe_stock_godown SET current_qty = current_qty - v_qty, updated_at = NOW()
    WHERE pipe_type_id = p_pipe_type_id RETURNING current_qty INTO v_from_qty;
  ELSE
    SELECT COALESCE(current_qty, 0) INTO v_from_qty FROM pipe_stock_vehicle WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id;
    IF v_from_qty IS NULL OR v_from_qty < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock in source vehicle. Available: %, Requested: %', COALESCE(v_from_qty, 0), v_qty;
    END IF;
    UPDATE pipe_stock_vehicle SET current_qty = current_qty - v_qty, updated_at = NOW()
    WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id RETURNING current_qty INTO v_from_qty;
  END IF;

  IF v_to_loc = 'godown' THEN
    INSERT INTO pipe_stock_godown (pipe_type_id, current_qty, updated_at)
    VALUES (p_pipe_type_id, v_qty, NOW())
    ON CONFLICT (pipe_type_id)
    DO UPDATE SET current_qty = pipe_stock_godown.current_qty + v_qty, updated_at = NOW()
    RETURNING current_qty INTO v_to_qty;
  ELSE
    INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
    VALUES (p_to_vehicle_id, p_pipe_type_id, v_qty, NOW())
    ON CONFLICT (vehicle_id, pipe_type_id)
    DO UPDATE SET current_qty = pipe_stock_vehicle.current_qty + v_qty, updated_at = NOW()
    RETURNING current_qty INTO v_to_qty;
  END IF;

  PERFORM _pipe_sync_master(p_pipe_type_id);

  v_ref := 'TRF-' || TO_CHAR(COALESCE(p_txn_date, CURRENT_DATE), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));

  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_location, source_vehicle_id,
    dest_location, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id, 'transfer_out', -v_qty, COALESCE(p_txn_date, CURRENT_DATE),
    v_from_loc, CASE WHEN v_from_loc = 'vehicle' THEN p_from_vehicle_id ELSE NULL END,
    v_to_loc,   CASE WHEN v_to_loc   = 'vehicle' THEN p_to_vehicle_id   ELSE NULL END,
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''), v_ref, p_client_request_id, COALESCE(p_user_id, auth.uid())
  );

  INSERT INTO pipe_transactions (
    pipe_type_id, txn_type, quantity, txn_date,
    source_location, source_vehicle_id,
    dest_location, dest_vehicle_id,
    reference_note, txn_ref, client_request_id, created_by
  ) VALUES (
    p_pipe_type_id, 'transfer_in', v_qty, COALESCE(p_txn_date, CURRENT_DATE),
    v_from_loc, CASE WHEN v_from_loc = 'vehicle' THEN p_from_vehicle_id ELSE NULL END,
    v_to_loc,   CASE WHEN v_to_loc   = 'vehicle' THEN p_to_vehicle_id   ELSE NULL END,
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''), v_ref, p_client_request_id, COALESCE(p_user_id, auth.uid())
  );

  RETURN jsonb_build_object('txn_ref', v_ref, 'from_qty', v_from_qty, 'to_qty', v_to_qty, 'duplicate', FALSE);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

GRANT EXECUTE ON FUNCTION pipe_add_stock_location_safe(TEXT, UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_adjust_stock_location_safe(TEXT, UUID, UUID, NUMERIC, TEXT, DATE, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_transfer_location_safe(UUID, TEXT, UUID, TEXT, UUID, NUMERIC, DATE, TEXT, UUID, UUID) TO authenticated;

-- ── 6. Immediately refresh PostgREST schema cache ─────────────────────────────
NOTIFY pgrst, 'reload schema';

SELECT 'migration_008_pipe_inventory_complete_fix applied' AS status,
       (SELECT COUNT(*) FROM pipe_stock_godown) AS godown_rows,
       (SELECT COUNT(*) FROM pipe_stock_vehicle) AS vehicle_stock_rows;
