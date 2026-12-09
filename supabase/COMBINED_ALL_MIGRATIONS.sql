-- ============================================================================
-- KUSHWAHA BOREWELL MANAGEMENT SYSTEM — COMBINED ALL MIGRATIONS (002 -> 009)
-- ============================================================================
-- Generated from supabase/migrations/* in exact numeric order.
--
-- IMPORTANT NOTES:
--   1. No 001_*.sql file exists in supabase/migrations/ (the initial 001 schema
--      was consolidated into supabase/schema_final.sql). If deploying to a
--      completely blank database, run supabase/EXTRA_SQL_NOT_IN_MIGRATIONS.sql
--      (or supabase/schema_final.sql) FIRST, then run this file.
--   2. Safe & idempotent on a live DB where 001-006 are already applied and
--      007-009 are pending:
--        * Wrapped in a single BEGIN ... COMMIT transaction.
--        * Original bare CREATE POLICY statements in 002 are guarded with
--          DROP POLICY IF EXISTS.
--        * 007 includes a guard ensuring fuel_entries.fuel_type CHECK constraint
--          survives even if 004 re-runs on the same DB later.
--        * 008 checks borwell.had_godown_table recorded before 006 runs so an
--          empty pipe_stock_godown table from an existing 006 DB is never
--          backfilled with vehicle sums from pipe_stock_master.
--        * 009 wraps the auth.users trigger in an insufficient_privilege savepoint
--          so the transaction never aborts if dashboard SQL role lacks auth.users DDL.
--   3. Existing files in supabase/migrations/ remain completely unmodified.
-- ============================================================================

BEGIN;

-- Record whether pipe_stock_godown already existed BEFORE 006 runs in this script
SELECT set_config(
  'borwell.had_godown_table',
  (to_regclass('public.pipe_stock_godown') IS NOT NULL)::TEXT,
  true
);


-- ############################################################################
-- SOURCE FILE: supabase/migrations/002_vehicle_owner_payments.sql
-- ############################################################################

-- Migration: Vehicle Owner Payment Settlements
-- Run this in Supabase SQL Editor

CREATE TABLE IF NOT EXISTS vehicle_owner_payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id    UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  amount        NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_date  DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_mode  TEXT DEFAULT 'cash',
  notes         TEXT,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE vehicle_owner_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read all" ON vehicle_owner_payments;
CREATE POLICY "Authenticated users can read all"
  ON vehicle_owner_payments FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated users can insert" ON vehicle_owner_payments;
CREATE POLICY "Authenticated users can insert"
  ON vehicle_owner_payments FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users can update" ON vehicle_owner_payments;
CREATE POLICY "Authenticated users can update"
  ON vehicle_owner_payments FOR UPDATE TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated users can delete" ON vehicle_owner_payments;
CREATE POLICY "Authenticated users can delete"
  ON vehicle_owner_payments FOR DELETE TO authenticated USING (true);


-- ############################################################################
-- SOURCE FILE: supabase/migrations/003_fix_payments_and_views.sql
-- ############################################################################

-- ============================================================
-- Migration 003: Fix payments.invoice_id NOT NULL constraint
--                + Ensure vw_customer_summary view exists
-- Run this in: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

-- 1. Drop NOT NULL constraint on payments.invoice_id
--    (allows Quick Entry advance payments without an invoice link)
ALTER TABLE payments
  ALTER COLUMN invoice_id DROP NOT NULL;

-- 2. Ensure vw_customer_summary view is up to date
--    (used in Quick Entry dropdown to show real outstanding balances)
CREATE OR REPLACE VIEW vw_customer_summary AS
SELECT
  c.id,
  c.name,
  c.mobile,
  c.village,
  c.district,
  c.is_active,
  COALESCE(SUM(DISTINCT i.final_amount), 0) AS total_billed,
  COALESCE((SELECT SUM(p2.amount) FROM payments p2 WHERE p2.customer_id = c.id), 0) AS total_paid,
  COALESCE(SUM(DISTINCT i.final_amount), 0)
    - COALESCE((SELECT SUM(p2.amount) FROM payments p2 WHERE p2.customer_id = c.id), 0) AS outstanding,
  COUNT(DISTINCT j.id) AS total_jobs
FROM customers c
LEFT JOIN invoices i ON i.customer_id = c.id
LEFT JOIN borewell_jobs j ON j.customer_id = c.id
GROUP BY c.id, c.name, c.mobile, c.village, c.district, c.is_active;

-- Done. These two changes enable:
--   • Quick Entry "Customer Payment Received" to save without an invoice_id
--   • Quick Entry customer dropdown to show real outstanding balances


-- ############################################################################
-- SOURCE FILE: supabase/migrations/004_smart_fuel_quick_entry.sql
-- ############################################################################

-- ============================================================
-- Migration 004: Smart Fuel Expense Quick Entry & Atomic Sync
-- Run this in: Supabase Dashboard → SQL Editor → New Query
-- Recommended: Create a backup / checkpoint in Supabase before running.
-- Safe & non-destructive: Preserves all historical data.
-- ============================================================

-- 1. Relax optional quantity_litres / rate_per_litre and add idempotency + soft-delete columns
ALTER TABLE public.fuel_entries
  ALTER COLUMN quantity_litres DROP NOT NULL,
  ALTER COLUMN rate_per_litre DROP NOT NULL;

ALTER TABLE public.fuel_entries
  ADD COLUMN IF NOT EXISTS client_request_id UUID,
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES public.user_profiles(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_fuel_entries_client_request_id
  ON public.fuel_entries (client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fuel_entries_supplier_active
  ON public.fuel_entries (supplier_id, entry_date)
  WHERE is_deleted = FALSE;

CREATE INDEX IF NOT EXISTS idx_fuel_entries_vehicle_active
  ON public.fuel_entries (vehicle_id, entry_date)
  WHERE is_deleted = FALSE;

-- 2. Replace CHECK constraints on fuel_entries cleanly
--    (supports optional litres/rate + bank payment modes alongside cash & credit)
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'fuel_entries'
      AND c.contype = 'c'
  LOOP
    EXECUTE format('ALTER TABLE public.fuel_entries DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.fuel_entries
  ADD CONSTRAINT fuel_entries_quantity_litres_check
    CHECK (quantity_litres IS NULL OR quantity_litres > 0) NOT VALID,
  ADD CONSTRAINT fuel_entries_rate_per_litre_check
    CHECK (rate_per_litre IS NULL OR rate_per_litre > 0) NOT VALID,
  ADD CONSTRAINT fuel_entries_total_amount_check
    CHECK (total_amount > 0) NOT VALID,
  ADD CONSTRAINT fuel_entries_payment_mode_check
    CHECK (payment_mode IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other', 'credit')) NOT VALID,
  ADD CONSTRAINT fuel_entries_amount_paid_check
    CHECK (amount_paid IS NULL OR amount_paid >= 0) NOT VALID;

-- 3. RLS policies on fuel_entries (hide soft-deleted entries from all SELECT queries)
DROP POLICY IF EXISTS "Authenticated users can read all" ON public.fuel_entries;
CREATE POLICY "Authenticated users can read all"
  ON public.fuel_entries
  FOR SELECT
  TO authenticated
  USING (COALESCE(is_deleted, FALSE) = FALSE);

-- 4. Update views so soft-deleted fuel entries are excluded and
--    vw_supplier_outstanding matches buildSupplierLedger() 1:1
CREATE OR REPLACE VIEW public.vw_vehicle_summary AS
SELECT
  v.id,
  v.name,
  v.reg_number,
  v.is_active,
  COUNT(DISTINCT j.id) AS total_jobs,
  COALESCE(SUM(DISTINCT i.final_amount), 0) AS total_income,
  COALESCE((
    SELECT SUM(fe.total_amount)
    FROM public.fuel_entries fe
    WHERE fe.vehicle_id = v.id
      AND COALESCE(fe.is_deleted, FALSE) = FALSE
  ), 0) AS total_fuel_expense,
  COALESCE((
    SELECT SUM(e.amount)
    FROM public.expenses e
    WHERE e.vehicle_id = v.id
  ), 0) AS total_other_expenses
FROM public.vehicles v
LEFT JOIN public.borewell_jobs j ON j.vehicle_id = v.id
LEFT JOIN public.invoices i ON i.vehicle_id = v.id
GROUP BY v.id, v.name, v.reg_number, v.is_active;

-- Preserve original first 6 columns & types, append total_purchases and address cleanly
CREATE OR REPLACE VIEW public.vw_supplier_outstanding AS
SELECT
  fs.id,
  fs.name,
  fs.contact,
  COALESCE(SUM(fe.total_amount) FILTER (
    WHERE fe.payment_mode = 'credit' AND COALESCE(fe.is_deleted, FALSE) = FALSE
  ), 0) AS total_credit_purchases,
  (
    COALESCE((SELECT SUM(fsp.amount) FROM public.fuel_supplier_payments fsp WHERE fsp.supplier_id = fs.id), 0)
    + COALESCE(SUM(fe.total_amount) FILTER (
        WHERE fe.payment_mode IS DISTINCT FROM 'credit' AND COALESCE(fe.is_deleted, FALSE) = FALSE
      ), 0)
  ) AS total_paid,
  (
    COALESCE(SUM(fe.total_amount) FILTER (
      WHERE fe.payment_mode = 'credit' AND COALESCE(fe.is_deleted, FALSE) = FALSE
    ), 0)
    - COALESCE((SELECT SUM(fsp.amount) FROM public.fuel_supplier_payments fsp WHERE fsp.supplier_id = fs.id), 0)
  ) AS outstanding,
  COALESCE(SUM(fe.total_amount) FILTER (
    WHERE COALESCE(fe.is_deleted, FALSE) = FALSE
  ), 0) AS total_purchases,
  fs.address
FROM public.fuel_suppliers fs
LEFT JOIN public.fuel_entries fe ON fe.supplier_id = fs.id
GROUP BY fs.id, fs.name, fs.contact, fs.address;

-- 5. Atomic server-side RPCs with full validation + idempotency
CREATE OR REPLACE FUNCTION public.create_fuel_entry_safe(
  p_vehicle_id        UUID,
  p_supplier_id       UUID,
  p_entry_date        DATE,
  p_total_amount      NUMERIC,
  p_payment_mode      TEXT DEFAULT 'cash',
  p_quantity_litres   NUMERIC DEFAULT NULL,
  p_rate_per_litre    NUMERIC DEFAULT NULL,
  p_amount_paid       NUMERIC DEFAULT NULL,
  p_notes             TEXT DEFAULT NULL,
  p_client_request_id UUID DEFAULT NULL,
  p_require_supplier  BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid         UUID := auth.uid();
  v_mode        TEXT := LOWER(TRIM(COALESCE(p_payment_mode, 'cash')));
  v_amount_paid NUMERIC;
  v_row         public.fuel_entries%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Idempotency check: return already-saved transaction on duplicate/retry
  IF p_client_request_id IS NOT NULL THEN
    SELECT * INTO v_row
    FROM public.fuel_entries
    WHERE client_request_id = p_client_request_id
    LIMIT 1;
    IF FOUND THEN
      RETURN to_jsonb(v_row);
    END IF;
  END IF;

  IF p_entry_date IS NULL THEN
    RAISE EXCEPTION 'Entry date is required';
  END IF;

  IF p_total_amount IS NULL OR p_total_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero';
  END IF;

  IF p_quantity_litres IS NOT NULL AND p_quantity_litres <= 0 THEN
    RAISE EXCEPTION 'Fuel quantity (litres) must be greater than zero when provided';
  END IF;

  IF p_rate_per_litre IS NOT NULL AND p_rate_per_litre <= 0 THEN
    RAISE EXCEPTION 'Rate per litre must be greater than zero when provided';
  END IF;

  IF v_mode NOT IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other', 'credit') THEN
    RAISE EXCEPTION 'Invalid payment mode: %', p_payment_mode;
  END IF;

  IF p_vehicle_id IS NULL THEN
    RAISE EXCEPTION 'Vehicle is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.vehicles
    WHERE id = p_vehicle_id AND COALESCE(is_active, TRUE) = TRUE
  ) THEN
    RAISE EXCEPTION 'Selected vehicle does not exist or is inactive';
  END IF;

  IF p_require_supplier OR v_mode = 'credit' OR p_supplier_id IS NOT NULL THEN
    IF p_supplier_id IS NULL THEN
      RAISE EXCEPTION 'Petrol pump / fuel supplier is required';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.fuel_suppliers
      WHERE id = p_supplier_id AND COALESCE(is_active, TRUE) = TRUE
    ) THEN
      RAISE EXCEPTION 'Selected fuel supplier does not exist or is inactive';
    END IF;
  END IF;

  IF v_mode = 'credit' THEN
    v_amount_paid := COALESCE(p_amount_paid, 0);
    IF v_amount_paid < 0 OR v_amount_paid > p_total_amount THEN
      RAISE EXCEPTION 'Amount paid must be between 0 and total amount';
    END IF;
  ELSE
    v_amount_paid := p_total_amount;
  END IF;

  BEGIN
    INSERT INTO public.fuel_entries (
      vehicle_id,
      supplier_id,
      entry_date,
      quantity_litres,
      rate_per_litre,
      total_amount,
      payment_mode,
      amount_paid,
      notes,
      created_by,
      client_request_id,
      is_deleted
    )
    VALUES (
      p_vehicle_id,
      p_supplier_id,
      p_entry_date,
      p_quantity_litres,
      p_rate_per_litre,
      ROUND(p_total_amount, 2),
      v_mode,
      ROUND(v_amount_paid, 2),
      NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      v_uid,
      p_client_request_id,
      FALSE
    )
    RETURNING * INTO v_row;
  EXCEPTION WHEN unique_violation THEN
    IF p_client_request_id IS NOT NULL THEN
      SELECT * INTO v_row
      FROM public.fuel_entries
      WHERE client_request_id = p_client_request_id
      LIMIT 1;
      IF FOUND THEN
        RETURN to_jsonb(v_row);
      END IF;
    END IF;
    RAISE;
  END;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_fuel_entry_safe(
  p_id                UUID,
  p_vehicle_id        UUID,
  p_supplier_id       UUID,
  p_entry_date        DATE,
  p_total_amount      NUMERIC,
  p_payment_mode      TEXT DEFAULT 'cash',
  p_quantity_litres   NUMERIC DEFAULT NULL,
  p_rate_per_litre    NUMERIC DEFAULT NULL,
  p_amount_paid       NUMERIC DEFAULT NULL,
  p_notes             TEXT DEFAULT NULL,
  p_require_supplier  BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid         UUID := auth.uid();
  v_mode        TEXT := LOWER(TRIM(COALESCE(p_payment_mode, 'cash')));
  v_amount_paid NUMERIC;
  v_row         public.fuel_entries%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_id IS NULL THEN
    RAISE EXCEPTION 'Fuel entry ID is required';
  END IF;

  SELECT * INTO v_row
  FROM public.fuel_entries
  WHERE id = p_id AND COALESCE(is_deleted, FALSE) = FALSE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fuel entry not found or already deleted';
  END IF;

  IF p_entry_date IS NULL THEN
    RAISE EXCEPTION 'Entry date is required';
  END IF;

  IF p_total_amount IS NULL OR p_total_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero';
  END IF;

  IF p_quantity_litres IS NOT NULL AND p_quantity_litres <= 0 THEN
    RAISE EXCEPTION 'Fuel quantity (litres) must be greater than zero when provided';
  END IF;

  IF p_rate_per_litre IS NOT NULL AND p_rate_per_litre <= 0 THEN
    RAISE EXCEPTION 'Rate per litre must be greater than zero when provided';
  END IF;

  IF v_mode NOT IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other', 'credit') THEN
    RAISE EXCEPTION 'Invalid payment mode: %', p_payment_mode;
  END IF;

  IF p_vehicle_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.vehicles
    WHERE id = p_vehicle_id AND COALESCE(is_active, TRUE) = TRUE
  ) THEN
    RAISE EXCEPTION 'Selected vehicle does not exist or is inactive';
  END IF;

  IF p_require_supplier OR v_mode = 'credit' OR p_supplier_id IS NOT NULL THEN
    IF p_supplier_id IS NULL THEN
      RAISE EXCEPTION 'Petrol pump / fuel supplier is required';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.fuel_suppliers
      WHERE id = p_supplier_id AND COALESCE(is_active, TRUE) = TRUE
    ) THEN
      RAISE EXCEPTION 'Selected fuel supplier does not exist or is inactive';
    END IF;
  END IF;

  IF v_mode = 'credit' THEN
    v_amount_paid := COALESCE(p_amount_paid, 0);
    IF v_amount_paid < 0 OR v_amount_paid > p_total_amount THEN
      RAISE EXCEPTION 'Amount paid must be between 0 and total amount';
    END IF;
  ELSE
    v_amount_paid := p_total_amount;
  END IF;

  UPDATE public.fuel_entries
  SET
    vehicle_id      = p_vehicle_id,
    supplier_id     = p_supplier_id,
    entry_date      = p_entry_date,
    quantity_litres = p_quantity_litres,
    rate_per_litre  = p_rate_per_litre,
    total_amount    = ROUND(p_total_amount, 2),
    payment_mode    = v_mode,
    amount_paid     = ROUND(v_amount_paid, 2),
    notes           = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
    updated_at      = NOW()
  WHERE id = p_id
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_fuel_entry_safe(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.fuel_entries%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_id IS NULL THEN
    RAISE EXCEPTION 'Fuel entry ID is required';
  END IF;

  UPDATE public.fuel_entries
  SET
    is_deleted = TRUE,
    deleted_at = NOW(),
    deleted_by = v_uid,
    updated_at = NOW()
  WHERE id = p_id AND COALESCE(is_deleted, FALSE) = FALSE
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fuel entry not found or already deleted';
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.create_fuel_entry_safe(UUID, UUID, DATE, NUMERIC, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_fuel_entry_safe(UUID, UUID, DATE, NUMERIC, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, UUID, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.update_fuel_entry_safe(UUID, UUID, UUID, DATE, NUMERIC, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_fuel_entry_safe(UUID, UUID, UUID, DATE, NUMERIC, TEXT, NUMERIC, NUMERIC, NUMERIC, TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.delete_fuel_entry_safe(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_fuel_entry_safe(UUID) TO authenticated;


-- ############################################################################
-- SOURCE FILE: supabase/migrations/005_pipe_inventory_system.sql
-- ############################################################################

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


-- ############################################################################
-- SOURCE FILE: supabase/migrations/006_pipe_godown_inventory.sql
-- ############################################################################

-- ============================================================
-- MIGRATION 006: GODOWN STOCK & MULTI-LOCATION PIPE INVENTORY
-- ============================================================
-- Safe, idempotent, NON-DESTRUCTIVE migration for Kushwaha Borewell.
-- Run this entire script in Supabase Dashboard -> SQL Editor.
-- Preserves all existing pipe types, vehicle stock, and transaction history.
--
-- Stock Architecture:
--   1. pipe_stock_godown   -> Physical warehouse (Godown) stock per pipe type
--   2. pipe_stock_vehicle  -> Registered vehicle stock per (vehicle_id, pipe_type_id)
--   3. All Vehicles Stock  -> SUM(pipe_stock_vehicle) ONLY (never includes Godown)
--   4. Total Physical Stock-> Godown Stock + All Vehicles Stock (synced to pipe_stock_master)
-- ============================================================

-- ── 1. Dedicated Godown Stock Table ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS pipe_stock_godown (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pipe_type_id  UUID NOT NULL REFERENCES pipe_types(id) UNIQUE,
  current_qty   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (current_qty >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE pipe_stock_godown ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read all" ON pipe_stock_godown;
DROP POLICY IF EXISTS "Authenticated users can insert" ON pipe_stock_godown;
DROP POLICY IF EXISTS "Authenticated users can update" ON pipe_stock_godown;
CREATE POLICY "Authenticated users can read all" ON pipe_stock_godown FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON pipe_stock_godown FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON pipe_stock_godown FOR UPDATE TO authenticated USING (true);

-- ── 2. Non-destructive location columns on pipe_transactions ──────────────────
ALTER TABLE pipe_transactions
  ADD COLUMN IF NOT EXISTS source_location TEXT CHECK (source_location IS NULL OR source_location IN ('godown', 'vehicle')),
  ADD COLUMN IF NOT EXISTS dest_location   TEXT CHECK (dest_location   IS NULL OR dest_location   IN ('godown', 'vehicle'));

-- Backfill existing historical rows cleanly
UPDATE pipe_transactions
SET source_location = 'vehicle'
WHERE source_vehicle_id IS NOT NULL AND source_location IS NULL;

UPDATE pipe_transactions
SET dest_location = 'vehicle'
WHERE dest_vehicle_id IS NOT NULL AND dest_location IS NULL;

CREATE INDEX IF NOT EXISTS idx_pipe_txn_locations
  ON pipe_transactions (source_location, dest_location);

-- ── 3. Sync pipe_stock_master = Godown Stock + All Vehicles Stock ─────────────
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

-- ── 4. Atomic RPC: Add Stock to Godown OR Vehicle ─────────────────────────────
CREATE OR REPLACE FUNCTION pipe_add_stock_location_safe(
  p_location_type     TEXT,       -- 'godown' or 'vehicle'
  p_vehicle_id        UUID,       -- NULL when p_location_type = 'godown'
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
  IF p_pipe_type_id IS NULL THEN
    RAISE EXCEPTION 'Pipe type is required';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;

  v_qty := ROUND(p_quantity, 2);
  PERFORM _pipe_assert_valid_type(p_pipe_type_id);

  IF v_loc = 'vehicle' THEN
    IF p_vehicle_id IS NULL THEN RAISE EXCEPTION 'Vehicle is required'; END IF;
    IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = p_vehicle_id AND COALESCE(is_active, TRUE) = TRUE) THEN
      RAISE EXCEPTION 'Selected vehicle does not exist or is inactive';
    END IF;
  END IF;

  -- Idempotency check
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
    DO UPDATE SET
      current_qty = pipe_stock_godown.current_qty + v_qty,
      updated_at  = NOW()
    RETURNING current_qty INTO v_new_qty;
  ELSE
    INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
    VALUES (p_vehicle_id, p_pipe_type_id, v_qty, NOW())
    ON CONFLICT (vehicle_id, pipe_type_id)
    DO UPDATE SET
      current_qty = pipe_stock_vehicle.current_qty + v_qty,
      updated_at  = NOW()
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

-- ── 5. Atomic RPC: Plus (+) / Minus (-) Adjustment on Godown OR Vehicle ───────
CREATE OR REPLACE FUNCTION pipe_adjust_stock_location_safe(
  p_location_type     TEXT,       -- 'godown' or 'vehicle'
  p_vehicle_id        UUID,       -- NULL when p_location_type = 'godown'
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
  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Adjustment quantity must be non-zero';
  END IF;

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

  -- Idempotency check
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
    SELECT current_qty INTO v_cur_qty
    FROM pipe_stock_godown
    WHERE pipe_type_id = p_pipe_type_id
    FOR UPDATE;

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
    SELECT current_qty INTO v_cur_qty
    FROM pipe_stock_vehicle
    WHERE vehicle_id = p_vehicle_id AND pipe_type_id = p_pipe_type_id
    FOR UPDATE;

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
    p_pipe_type_id,
    v_txn_type,
    v_delta,
    COALESCE(p_txn_date, CURRENT_DATE),
    CASE WHEN v_delta < 0 THEN v_loc ELSE NULL END,
    CASE WHEN v_delta < 0 AND v_loc = 'vehicle' THEN p_vehicle_id ELSE NULL END,
    CASE WHEN v_delta > 0 THEN v_loc ELSE NULL END,
    CASE WHEN v_delta > 0 AND v_loc = 'vehicle' THEN p_vehicle_id ELSE NULL END,
    v_clean_rsn,
    v_ref,
    p_client_request_id,
    COALESCE(p_user_id, auth.uid())
  ) RETURNING * INTO v_txn;

  RETURN jsonb_build_object('transaction_id', v_txn.id, 'txn_ref', v_ref, 'new_qty', v_new_qty, 'duplicate', FALSE);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

-- ── 6. Atomic RPC: Transfer Between Godown & Vehicles (All 3 Directions) ──────
-- Supports:
--   1. Godown  -> Vehicle
--   2. Vehicle -> Godown
--   3. Vehicle -> Vehicle
-- Total physical inventory (Godown + All Vehicles) is ALWAYS conserved.
CREATE OR REPLACE FUNCTION pipe_transfer_location_safe(
  p_pipe_type_id      UUID,
  p_from_type         TEXT,       -- 'godown' or 'vehicle'
  p_from_vehicle_id   UUID,       -- NULL if p_from_type = 'godown'
  p_to_type           TEXT,       -- 'godown' or 'vehicle'
  p_to_vehicle_id     UUID,       -- NULL if p_to_type = 'godown'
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
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be greater than zero';
  END IF;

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

  -- Deterministic lock order: Godown first (if involved), then vehicle rows by UUID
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
    ORDER BY vehicle_id
    FOR UPDATE;
  ELSIF v_from_loc = 'vehicle' THEN
    PERFORM 1 FROM pipe_stock_vehicle
    WHERE pipe_type_id = p_pipe_type_id AND vehicle_id = p_from_vehicle_id
    FOR UPDATE;
  ELSIF v_to_loc = 'vehicle' THEN
    PERFORM 1 FROM pipe_stock_vehicle
    WHERE pipe_type_id = p_pipe_type_id AND vehicle_id = p_to_vehicle_id
    FOR UPDATE;
  END IF;

  -- 1. Check & deduct source stock
  IF v_from_loc = 'godown' THEN
    SELECT COALESCE(current_qty, 0) INTO v_from_qty
    FROM pipe_stock_godown
    WHERE pipe_type_id = p_pipe_type_id;

    IF v_from_qty IS NULL OR v_from_qty < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock in Godown. Available: %, Requested: %', COALESCE(v_from_qty, 0), v_qty;
    END IF;

    UPDATE pipe_stock_godown
    SET current_qty = current_qty - v_qty, updated_at = NOW()
    WHERE pipe_type_id = p_pipe_type_id
    RETURNING current_qty INTO v_from_qty;
  ELSE
    SELECT COALESCE(current_qty, 0) INTO v_from_qty
    FROM pipe_stock_vehicle
    WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id;

    IF v_from_qty IS NULL OR v_from_qty < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock in source vehicle. Available: %, Requested: %', COALESCE(v_from_qty, 0), v_qty;
    END IF;

    UPDATE pipe_stock_vehicle
    SET current_qty = current_qty - v_qty, updated_at = NOW()
    WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id
    RETURNING current_qty INTO v_from_qty;
  END IF;

  -- 2. Add to destination stock (upsert)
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

  -- 3. Log paired transfer_out & transfer_in atomically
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

  RETURN jsonb_build_object(
    'txn_ref', v_ref,
    'from_qty', v_from_qty,
    'to_qty', v_to_qty,
    'duplicate', FALSE
  );
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

-- ── 7. Update Archive RPC to check both Godown and Vehicle stock ──────────────
CREATE OR REPLACE FUNCTION pipe_archive_type_safe(p_pipe_type_id UUID)
RETURNS JSONB AS $$
DECLARE
  v_veh_total    NUMERIC(12,2);
  v_godown_total NUMERIC(12,2);
  v_predef       BOOLEAN;
BEGIN
  SELECT COALESCE(is_predefined, FALSE) INTO v_predef
  FROM pipe_types WHERE id = p_pipe_type_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pipe type not found';
  END IF;
  IF v_predef THEN
    RAISE EXCEPTION 'Predefined pipe types cannot be archived';
  END IF;

  SELECT COALESCE(SUM(current_qty), 0) INTO v_veh_total
  FROM pipe_stock_vehicle WHERE pipe_type_id = p_pipe_type_id;

  SELECT COALESCE(current_qty, 0) INTO v_godown_total
  FROM pipe_stock_godown WHERE pipe_type_id = p_pipe_type_id;

  IF (v_veh_total + COALESCE(v_godown_total, 0)) > 0 THEN
    RAISE EXCEPTION 'Cannot archive pipe type while % stock remains across Godown and vehicles', (v_veh_total + COALESCE(v_godown_total, 0));
  END IF;

  UPDATE pipe_types SET is_active = FALSE WHERE id = p_pipe_type_id;
  RETURN jsonb_build_object('archived', TRUE, 'id', p_pipe_type_id);
END;
$$ LANGUAGE plpgsql SECURITY INVOKER;

-- Grant execute permissions to authenticated users
GRANT EXECUTE ON FUNCTION pipe_add_stock_location_safe(TEXT, UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_adjust_stock_location_safe(TEXT, UUID, UUID, NUMERIC, TEXT, DATE, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_transfer_location_safe(UUID, TEXT, UUID, TEXT, UUID, NUMERIC, DATE, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION pipe_archive_type_safe(UUID) TO authenticated;

-- Verification output
SELECT 'pipe_stock_godown ready' AS status, COUNT(*) AS active_pipe_types
FROM pipe_types WHERE is_active = TRUE;


-- ############################################################################
-- SOURCE FILE: supabase/migrations/007_quick_wins_rls_and_fuel_type.sql
-- ############################################################################

-- ============================================================
-- Migration 007: Quick Wins — Safe Delete RLS & Optional Fuel Type
-- Safe, additive, idempotent migration. Zero destructive operations.
-- ============================================================

-- 1. Enable DELETE RLS policy on expenses so authenticated users can remove
--    mistaken or duplicate expense entries from ExpensesPage.
DROP POLICY IF EXISTS "Authenticated users can delete" ON expenses;
CREATE POLICY "Authenticated users can delete"
  ON expenses FOR DELETE TO authenticated USING (true);

-- 2. Enable DELETE RLS policy on payments so authenticated users can remove
--    mistaken or duplicate payment entries from PaymentsPage.
--    Note: trg_payment_update_invoice_status (schema_final.sql) already fires
--    AFTER INSERT OR UPDATE OR DELETE ON payments to recompute invoice status.
DROP POLICY IF EXISTS "Authenticated users can delete" ON payments;
CREATE POLICY "Authenticated users can delete"
  ON payments FOR DELETE TO authenticated USING (true);

-- 3. Add optional fuel_type column to fuel_entries ('diesel' | 'petrol').
--    Existing rows remain valid (NULL) and are still detected via notes if tagged.
ALTER TABLE fuel_entries
  ADD COLUMN IF NOT EXISTS fuel_type TEXT
  CHECK (fuel_type IS NULL OR fuel_type IN ('diesel', 'petrol'));

-- [Combined-migration idempotency guard]: Ensure fuel_type CHECK constraint exists even if 004 dropped/rebuilt fuel_entries CHECK constraints on re-run
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.fuel_entries'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%fuel_type%'
  ) THEN
    ALTER TABLE public.fuel_entries
      ADD CONSTRAINT fuel_entries_fuel_type_check
      CHECK (fuel_type IS NULL OR fuel_type IN ('diesel', 'petrol')) NOT VALID;
  END IF;
END $$;


-- ############################################################################
-- SOURCE FILE: supabase/migrations/008_pipe_inventory_complete_fix.sql
-- ############################################################################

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
  IF current_setting('borwell.had_godown_table', true) IS DISTINCT FROM 'true'
     AND NOT EXISTS (SELECT 1 FROM pipe_stock_godown LIMIT 1) THEN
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


-- ############################################################################
-- SOURCE FILE: supabase/migrations/009_security_hardening_rls_and_audit.sql
-- ############################################################################

-- ============================================================================
-- MIGRATION 009: OWASP SECURITY HARDENING, VIEW LOCKDOWN, RBAC RLS & AUDIT LOG
-- ============================================================================
-- Safe, idempotent, NON-DESTRUCTIVE security migration for Kushwaha Borewell.
-- Run once in Supabase Dashboard -> SQL Editor.
--
-- Remediates:
--   • VULN-001 (CRITICAL): Locks all 4 financial SQL views with
--     `security_invoker = true` and revokes `PUBLIC` / `anon` SELECT access.
--   • VULN-002 (CRITICAL): Prevents self-assigned `admin` privilege escalation
--     on `user_profiles` while safely preserving existing admin accounts.
--   • VULN-003 (HIGH): Enforces `is_active = TRUE` and role-based permissions
--     (`admin` / `manager` / `staff`) across all business tables in PostgreSQL RLS.
--   • VULN-006 (HIGH): Enforces tamper-proof `created_by = auth.uid()` and
--     records immutable `financial_audit_logs` on financial mutations/deletes.
--   • VULN-012 (MEDIUM): Excludes `[OTHER INCOME]` / `[DELETED]` marker rows
--     from `vw_vehicle_summary.total_other_expenses` and adds `NOT VALID`
--     non-negative financial constraints on `invoices`.
-- ============================================================================

-- ── 0. Prerequisite column safety (if Migration 004 was not run yet) ─────────
ALTER TABLE public.fuel_entries
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;

-- ── 1. Bootstrap & Backfill `user_profiles` Safely (Zero Lockout Risk) ───────
UPDATE public.user_profiles
SET is_active = TRUE
WHERE is_active IS NULL;

DO $$
DECLARE
  v_has_admin BOOLEAN;
  v_first_uid UUID;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE role = 'admin' AND COALESCE(is_active, TRUE) = TRUE
  ) INTO v_has_admin;

  -- If no active admin exists yet, promote the earliest auth.users account
  IF NOT v_has_admin THEN
    SELECT id INTO v_first_uid
    FROM auth.users
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_first_uid IS NOT NULL THEN
      INSERT INTO public.user_profiles (id, full_name, role, is_active)
      SELECT
        u.id,
        COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1), 'Admin'),
        'admin',
        TRUE
      FROM auth.users u
      WHERE u.id = v_first_uid
      ON CONFLICT (id) DO UPDATE
        SET role = 'admin', is_active = TRUE;
    END IF;
  END IF;

  -- Backfill any remaining auth.users with least-privilege `staff` role
  INSERT INTO public.user_profiles (id, full_name, role, is_active)
  SELECT
    u.id,
    COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1), 'Staff'),
    'staff',
    TRUE
  FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id)
  ON CONFLICT (id) DO NOTHING;
END $$;

-- Automatically create a least-privilege `staff` profile when an admin invites/creates a user
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (id, full_name, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1), 'Staff'),
    'staff',
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
  CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Skipped auth.users trigger creation (insufficient_privilege) — ensure Supabase Auth hook/trigger on_auth_user_created exists via Dashboard SQL/Postgres role.';
END $$;

-- ── 2. Server-Side Active-User & Role Helper Functions ───────────────────────
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND COALESCE(is_active, TRUE) = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.user_profiles
  WHERE id = auth.uid()
    AND COALESCE(is_active, TRUE) = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('admin', 'manager'), FALSE);
$$;

REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin_or_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_or_manager() TO authenticated;

-- ── 3. Lock Down `user_profiles` Against Self-Escalation & Self-Lockout ──────
CREATE OR REPLACE FUNCTION public.protect_user_profile_privilege()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow direct administration from Supabase SQL Editor / service_role (where auth.uid() is NULL)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_admin() THEN
      IF NEW.id IS DISTINCT FROM auth.uid() OR NEW.role <> 'staff' OR COALESCE(NEW.is_active, TRUE) <> TRUE THEN
        RAISE EXCEPTION 'Unauthorized profile role assignment' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NOT public.is_admin() THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR COALESCE(NEW.is_active, TRUE) IS DISTINCT FROM COALESCE(OLD.is_active, TRUE) THEN
        RAISE EXCEPTION 'Only administrators can change user roles or active status' USING ERRCODE = '42501';
      END IF;
    ELSIF OLD.id = auth.uid() THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR COALESCE(NEW.is_active, TRUE) = FALSE THEN
        RAISE EXCEPTION 'Administrators cannot demote or deactivate their own account' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_profile_privilege ON public.user_profiles;
CREATE TRIGGER trg_protect_user_profile_privilege
  BEFORE INSERT OR UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_profile_privilege();

DROP POLICY IF EXISTS "Users can read their own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Users can insert their own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Active users read own or admin reads all" ON public.user_profiles;
DROP POLICY IF EXISTS "Admin or self-staff profile insert" ON public.user_profiles;
DROP POLICY IF EXISTS "Active user updates own or admin updates all" ON public.user_profiles;

CREATE POLICY "Active users read own or admin reads all"
  ON public.user_profiles FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Admin or self-staff profile insert"
  ON public.user_profiles FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (auth.uid() = id AND role = 'staff' AND COALESCE(is_active, TRUE) = TRUE)
  );

CREATE POLICY "Active user updates own or admin updates all"
  ON public.user_profiles FOR UPDATE TO authenticated
  USING ((auth.uid() = id AND public.is_active_user()) OR public.is_admin())
  WITH CHECK ((auth.uid() = id AND public.is_active_user()) OR public.is_admin());

-- ── 4. CRITICAL FIX (VULN-001 & VULN-012): Lock All 4 Financial SQL Views ────
-- Update vw_vehicle_summary so marker rows ([DELETED], [OTHER INCOME], [CREDIT...])
-- are never miscounted as vehicle expenses, and enable `security_invoker = true`
-- on all 4 views while revoking PUBLIC and anon access completely.
CREATE OR REPLACE VIEW public.vw_vehicle_summary
WITH (security_invoker = true) AS
SELECT
  v.id,
  v.name,
  v.reg_number,
  v.is_active,
  COUNT(DISTINCT j.id) AS total_jobs,
  COALESCE(SUM(DISTINCT i.final_amount), 0) AS total_income,
  COALESCE((
    SELECT SUM(fe.total_amount)
    FROM public.fuel_entries fe
    WHERE fe.vehicle_id = v.id
      AND COALESCE(fe.is_deleted, FALSE) = FALSE
  ), 0) AS total_fuel_expense,
  COALESCE((
    SELECT SUM(e.amount)
    FROM public.expenses e
    WHERE e.vehicle_id = v.id
      AND COALESCE(e.description, '') !~* '^\[(DELETED|OTHER INCOME|CREDIT)'
  ), 0) AS total_other_expenses
FROM public.vehicles v
LEFT JOIN public.borewell_jobs j ON j.vehicle_id = v.id
LEFT JOIN public.invoices i ON i.vehicle_id = v.id
GROUP BY v.id, v.name, v.reg_number, v.is_active;

ALTER VIEW public.vw_customer_summary     SET (security_invoker = true);
ALTER VIEW public.vw_vehicle_summary      SET (security_invoker = true);
ALTER VIEW public.vw_supplier_outstanding SET (security_invoker = true);
ALTER VIEW public.vw_invoice_summary      SET (security_invoker = true);

REVOKE ALL ON TABLE public.vw_customer_summary     FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.vw_vehicle_summary      FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.vw_supplier_outstanding FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.vw_invoice_summary      FROM PUBLIC, anon;

GRANT SELECT ON TABLE public.vw_customer_summary     TO authenticated;
GRANT SELECT ON TABLE public.vw_vehicle_summary      TO authenticated;
GRANT SELECT ON TABLE public.vw_supplier_outstanding TO authenticated;
GRANT SELECT ON TABLE public.vw_invoice_summary      TO authenticated;

-- ── 5. Enforce Active-User & Role-Based RLS Across All Business Tables ───────
DO $$
DECLARE
  t TEXT;
  operational_tables TEXT[] := ARRAY[
    'customers', 'vehicles', 'drivers', 'borewell_jobs', 'job_pipe_usage',
    'fuel_suppliers', 'pipe_stock_master', 'pipe_stock_vehicle'
  ];
  financial_edit_tables TEXT[] := ARRAY[
    'invoices', 'invoice_charges', 'payments', 'expenses', 'fuel_supplier_payments'
  ];
BEGIN
  -- 5A. Operational tables: Active users can SELECT/INSERT/UPDATE; only Admin can DELETE
  FOREACH t IN ARRAY operational_tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can delete" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can read" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can update" ON public.%I', t);

      EXECUTE format('CREATE POLICY "Active users can read" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Active users can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Active users can update" ON public.%I FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user())', t);
    END IF;
  END LOOP;

  -- Optional pipe_stock_godown table (if Migration 006/008 is installed)
  IF to_regclass('public.pipe_stock_godown') IS NOT NULL THEN
    ALTER TABLE public.pipe_stock_godown ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.pipe_stock_godown FROM PUBLIC, anon;
    DROP POLICY IF EXISTS "Authenticated users can read all" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Authenticated users can insert" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Authenticated users can update" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Active users can read" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Active users can insert" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Active users can update" ON public.pipe_stock_godown;
    CREATE POLICY "Active users can read" ON public.pipe_stock_godown FOR SELECT TO authenticated USING (public.is_active_user());
    CREATE POLICY "Active users can insert" ON public.pipe_stock_godown FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
    CREATE POLICY "Active users can update" ON public.pipe_stock_godown FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());
  END IF;

  -- 5B. Catalog tables: Active users read; Admin or Manager can insert/update
  FOREACH t IN ARRAY ARRAY['pipe_categories', 'pipe_types', 'expense_categories'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can read" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admin or manager can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admin or manager can update" ON public.%I', t);

      EXECUTE format('CREATE POLICY "Active users can read" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Admin or manager can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_manager())', t);
      EXECUTE format('CREATE POLICY "Admin or manager can update" ON public.%I FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager())', t);
    END IF;
  END LOOP;

  -- 5C. Append-only pipe_transactions ledger: Active users read & insert; no direct client update/delete
  IF to_regclass('public.pipe_transactions') IS NOT NULL THEN
    ALTER TABLE public.pipe_transactions ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.pipe_transactions FROM PUBLIC, anon;
    DROP POLICY IF EXISTS "Authenticated users can read all" ON public.pipe_transactions;
    DROP POLICY IF EXISTS "Authenticated users can insert" ON public.pipe_transactions;
    DROP POLICY IF EXISTS "Active users can read" ON public.pipe_transactions;
    DROP POLICY IF EXISTS "Active users can insert" ON public.pipe_transactions;
    CREATE POLICY "Active users can read" ON public.pipe_transactions FOR SELECT TO authenticated USING (public.is_active_user());
    CREATE POLICY "Active users can insert" ON public.pipe_transactions FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
  END IF;

  -- 5D. Financial tables: Active users read & insert; Admin/Manager update; strictly Admin hard-deletes
  FOREACH t IN ARRAY financial_edit_tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can delete" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can read" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admin or manager can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admins can delete" ON public.%I', t);

      EXECUTE format('CREATE POLICY "Active users can read" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Active users can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Admin or manager can update" ON public.%I FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager())', t);
    END IF;
  END LOOP;

  -- Explicit Admin-only DELETE on payments & expenses
  CREATE POLICY "Admins can delete" ON public.payments FOR DELETE TO authenticated USING (public.is_admin());
  CREATE POLICY "Admins can delete" ON public.expenses FOR DELETE TO authenticated USING (public.is_admin());

  -- Fuel entries (preserves soft-delete SELECT filter)
  ALTER TABLE public.fuel_entries ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.fuel_entries FROM PUBLIC, anon;
  DROP POLICY IF EXISTS "Authenticated users can read all" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Authenticated users can insert" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Authenticated users can update" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Active users can read" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Active users can insert" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Admin or manager can update" ON public.fuel_entries;
  CREATE POLICY "Active users can read" ON public.fuel_entries FOR SELECT TO authenticated USING (public.is_active_user() AND COALESCE(is_deleted, FALSE) = FALSE);
  CREATE POLICY "Active users can insert" ON public.fuel_entries FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
  CREATE POLICY "Admin or manager can update" ON public.fuel_entries FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager());

  -- Optional vehicle_owner_payments table (Migration 002)
  IF to_regclass('public.vehicle_owner_payments') IS NOT NULL THEN
    ALTER TABLE public.vehicle_owner_payments ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.vehicle_owner_payments FROM PUBLIC, anon;
    DROP POLICY IF EXISTS "Authenticated users can read all" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Authenticated users can insert" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Authenticated users can update" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Authenticated users can delete" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Active users can read" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Active users can insert" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Admin or manager can update" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Admins can delete" ON public.vehicle_owner_payments;
    CREATE POLICY "Active users can read" ON public.vehicle_owner_payments FOR SELECT TO authenticated USING (public.is_active_user());
    CREATE POLICY "Active users can insert" ON public.vehicle_owner_payments FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
    CREATE POLICY "Admin or manager can update" ON public.vehicle_owner_payments FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager());
    CREATE POLICY "Admins can delete" ON public.vehicle_owner_payments FOR DELETE TO authenticated USING (public.is_admin());
  END IF;
END $$;

-- ── 6. Tamper-Proof `created_by` Attribution & Immutable Financial Audit Log ──
CREATE OR REPLACE FUNCTION public.enforce_created_by_uid()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid()) THEN
      NEW.created_by := auth.uid();
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.created_by := OLD.created_by;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['borewell_jobs', 'invoices', 'payments', 'fuel_entries', 'fuel_supplier_payments', 'expenses', 'pipe_transactions'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_enforce_created_by ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_enforce_created_by BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_created_by_uid()', t);
    END IF;
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS public.financial_audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name  TEXT NOT NULL,
  record_id   UUID,
  action      TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  old_data    JSONB,
  new_data    JSONB,
  actor_id    UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fin_audit_table_record ON public.financial_audit_logs (table_name, record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_audit_actor ON public.financial_audit_logs (actor_id, created_at DESC);

ALTER TABLE public.financial_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.financial_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.financial_audit_logs TO authenticated;

DROP POLICY IF EXISTS "Admins can read financial audit logs" ON public.financial_audit_logs;
CREATE POLICY "Admins can read financial audit logs"
  ON public.financial_audit_logs FOR SELECT TO authenticated
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.log_financial_audit_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.financial_audit_logs (table_name, record_id, action, old_data, new_data, actor_id)
    VALUES (TG_TABLE_NAME, NEW.id, 'INSERT', NULL, to_jsonb(NEW), auth.uid());
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
      INSERT INTO public.financial_audit_logs (table_name, record_id, action, old_data, new_data, actor_id)
      VALUES (TG_TABLE_NAME, NEW.id, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), auth.uid());
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.financial_audit_logs (table_name, record_id, action, old_data, new_data, actor_id)
    VALUES (TG_TABLE_NAME, OLD.id, 'DELETE', to_jsonb(OLD), NULL, auth.uid());
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoices', 'payments', 'expenses', 'fuel_entries', 'fuel_supplier_payments', 'vehicle_owner_payments'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_financial_audit_log ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_financial_audit_log AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.log_financial_audit_event()', t);
    END IF;
  END LOOP;
END $$;

-- ── 7. Non-Destructive Financial Constraints & Legacy RPC Lockdown ────────────
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_non_negative_amounts_check;
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_non_negative_amounts_check
  CHECK (
    basic_amount >= 0
    AND COALESCE(additional_total, 0) >= 0
    AND COALESCE(discount, 0) >= 0
    AND final_amount >= 0
    AND COALESCE(discount, 0) <= basic_amount + COALESCE(additional_total, 0)
  ) NOT VALID;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'transfer_pipes'
  ) THEN
    REVOKE ALL ON FUNCTION public.transfer_pipes(UUID, UUID, UUID, INTEGER, UUID, TEXT) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.transfer_pipes(UUID, UUID, UUID, INTEGER, UUID, TEXT) TO authenticated;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

SELECT 'migration_009_security_hardening_applied' AS status,
       (SELECT COUNT(*) FROM public.user_profiles WHERE role = 'admin' AND is_active = TRUE) AS active_admins;


-- ============================================================================
-- END OF COMBINED MIGRATIONS
-- ============================================================================
COMMIT;
