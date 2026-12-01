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
