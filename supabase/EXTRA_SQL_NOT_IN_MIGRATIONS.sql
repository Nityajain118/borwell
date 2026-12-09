-- ============================================================================
-- KUSHWAHA BOREWELL MANAGEMENT SYSTEM — EXTRA SQL NOT IN MIGRATIONS (002–009)
-- ============================================================================
-- Purpose:
--   Every Supabase SQL object required by the application that does NOT live inside
--   supabase/migrations/002_... through 009_...sql:
--     1. Base PostgreSQL extension ("uuid-ossp") & number sequences
--        (job_number_seq, invoice_number_seq) from schema_final.sql
--     2. 19 Base tables from schema_final.sql (remember: no 001_*.sql file exists
--        in supabase/migrations/; 001 was consolidated into schema_final.sql)
--     3. Application-used columns missing from BOTH schema_final.sql & 002–009:
--          - payments.payment_type ('regular' | 'advance') — used in DailyLedgerPage & api.js
--          - job_pipe_usage.vehicle_id + numeric quantity columns — used in api.js
--            deductVehiclePipesForInvoice & backupRestore.js
--     4. Views only in schema_final.sql (vw_invoice_summary)
--     5. Functions only in schema_final.sql:
--          - update_updated_at_column()
--          - transfer_pipes(...)
--          - update_invoice_status()
--     6. Triggers only in schema_final.sql (7x trg_*_updated_at + trg_payment_update_invoice_status)
--     7. Baseline RLS enablement & fallback baseline policies (ONLY applied if
--        Migration 009's RBAC helper is_active_user() is NOT yet installed, so
--        running this file after 009 never weakens 009's RBAC policies!)
--     8. Default seed rows for expense_categories (idempotent ON CONFLICT DO NOTHING)
--     9. Storage bucket audit notes (none required), commented optional test seed.sql,
--        first-admin bootstrap snippet, and non-SQL Dashboard checklist.
--
-- Safe & idempotent: can be run on BOTH a live DB (where 001–006 or 001–009 are
-- already applied) AND a fresh blank DB before COMBINED_ALL_MIGRATIONS.sql.
-- ============================================================================

BEGIN;

-- ============================================================================
-- SECTION 1: EXTENSIONS & SEQUENCES (from supabase/schema_final.sql)
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE SEQUENCE IF NOT EXISTS public.job_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.invoice_number_seq START 1;


-- ============================================================================
-- SECTION 2: BASE TABLES FROM schema_final.sql (NOT CREATED IN 002–009)
-- (Safe CREATE TABLE IF NOT EXISTS — leaves existing live rows untouched)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'manager', 'staff')),
  phone       TEXT,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.customers (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         TEXT NOT NULL,
  mobile       TEXT NOT NULL,
  alt_mobile   TEXT,
  address      TEXT,
  village      TEXT,
  district     TEXT,
  notes        TEXT,
  is_active    BOOLEAN DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.vehicles (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reg_number      TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  make_model      TEXT,
  year            INTEGER,
  is_active       BOOLEAN DEFAULT TRUE,
  notes           TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.drivers (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        TEXT NOT NULL,
  mobile      TEXT NOT NULL,
  license_no  TEXT,
  vehicle_id  UUID REFERENCES public.vehicles(id) ON DELETE SET NULL,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fuel_suppliers (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         TEXT NOT NULL,
  contact      TEXT,
  address      TEXT,
  is_active    BOOLEAN DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fuel_entries (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id        UUID NOT NULL REFERENCES public.vehicles(id),
  supplier_id       UUID REFERENCES public.fuel_suppliers(id),
  entry_date        DATE NOT NULL,
  quantity_litres   NUMERIC(10,2) CHECK (quantity_litres IS NULL OR quantity_litres > 0),
  rate_per_litre    NUMERIC(10,2) CHECK (rate_per_litre IS NULL OR rate_per_litre > 0),
  total_amount      NUMERIC(10,2) NOT NULL CHECK (total_amount > 0),
  payment_mode      TEXT DEFAULT 'cash' CHECK (payment_mode IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other', 'credit')),
  amount_paid       NUMERIC(10,2) DEFAULT 0 CHECK (amount_paid IS NULL OR amount_paid >= 0),
  fuel_type         TEXT CHECK (fuel_type IS NULL OR fuel_type IN ('diesel', 'petrol')),
  notes             TEXT,
  created_by        UUID REFERENCES public.user_profiles(id),
  client_request_id UUID UNIQUE,
  is_deleted        BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at        TIMESTAMPTZ,
  deleted_by        UUID REFERENCES public.user_profiles(id),
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fuel_supplier_payments (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  supplier_id  UUID NOT NULL REFERENCES public.fuel_suppliers(id),
  payment_date DATE NOT NULL,
  amount       NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  payment_mode TEXT DEFAULT 'cash',
  reference_no TEXT,
  notes        TEXT,
  created_by   UUID REFERENCES public.user_profiles(id),
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pipe_categories (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pipe_types (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  category_id      UUID NOT NULL REFERENCES public.pipe_categories(id),
  name             TEXT NOT NULL,
  size             TEXT,
  length_per_piece NUMERIC(6,2),
  unit             TEXT DEFAULT 'FM',
  specifications   TEXT,
  sort_order       INTEGER DEFAULT 100,
  is_predefined    BOOLEAN NOT NULL DEFAULT FALSE,
  is_active        BOOLEAN DEFAULT TRUE,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pipe_stock_master (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pipe_type_id  UUID NOT NULL REFERENCES public.pipe_types(id) UNIQUE,
  total_qty     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_qty >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pipe_stock_vehicle (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id    UUID NOT NULL REFERENCES public.vehicles(id),
  pipe_type_id  UUID NOT NULL REFERENCES public.pipe_types(id),
  current_qty   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (current_qty >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(vehicle_id, pipe_type_id)
);

CREATE TABLE IF NOT EXISTS public.borewell_jobs (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  job_number           TEXT NOT NULL UNIQUE DEFAULT ('BW-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('public.job_number_seq')::TEXT, 4, '0')),
  customer_id          UUID NOT NULL REFERENCES public.customers(id),
  vehicle_id           UUID REFERENCES public.vehicles(id),
  driver_id            UUID REFERENCES public.drivers(id),
  job_date             DATE NOT NULL,
  location             TEXT,
  village              TEXT,
  district             TEXT,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                         'pending', 'vehicle_assigned', 'dispatched', 'in_progress',
                         'completed', 'invoice_generated', 'partially_paid',
                         'fully_paid', 'cancelled'
                       )),
  total_depth_ft       NUMERIC(8,2),
  water_found          BOOLEAN,
  water_depth_ft       NUMERIC(8,2),
  casing_depth_ft      NUMERIC(8,2),
  notes                TEXT,
  drilling_start_date  DATE,
  completion_date      DATE,
  drilling_rate_mode   TEXT DEFAULT 'single',
  drilling_rate        NUMERIC(10,2),
  drilling_amount      NUMERIC(12,2),
  rate_slabs           TEXT,
  materials            TEXT,
  discount             NUMERIC(12,2) DEFAULT 0,
  created_by           UUID REFERENCES public.user_profiles(id),
  created_at           TIMESTAMPTZ DEFAULT NOW(),
  updated_at           TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.job_pipe_usage (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  job_id            UUID NOT NULL REFERENCES public.borewell_jobs(id) ON DELETE CASCADE,
  vehicle_id        UUID REFERENCES public.vehicles(id) ON DELETE SET NULL,
  pipe_type_id      UUID NOT NULL REFERENCES public.pipe_types(id),
  quantity_used     NUMERIC(12,2) NOT NULL DEFAULT 0,
  quantity_returned NUMERIC(12,2) NOT NULL DEFAULT 0,
  quantity_damaged  NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes             TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pipe_transactions (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pipe_type_id       UUID NOT NULL REFERENCES public.pipe_types(id),
  txn_type           TEXT NOT NULL CHECK (txn_type IN (
                       'stock_added','stock_reduced',
                       'purchase','issue_to_job','return_from_job',
                       'transfer_out','transfer_in','damaged','adjustment'
                     )),
  quantity           NUMERIC(12,2) NOT NULL,
  unit               TEXT NOT NULL DEFAULT 'FM',
  txn_date           DATE DEFAULT CURRENT_DATE,
  source_vehicle_id  UUID REFERENCES public.vehicles(id),
  dest_vehicle_id    UUID REFERENCES public.vehicles(id),
  job_id             UUID REFERENCES public.borewell_jobs(id),
  reference_note     TEXT,
  txn_ref            TEXT,
  client_request_id  UUID,
  created_by         UUID REFERENCES public.user_profiles(id),
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_number   TEXT NOT NULL UNIQUE DEFAULT ('INV-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('public.invoice_number_seq')::TEXT, 4, '0')),
  job_id           UUID NOT NULL REFERENCES public.borewell_jobs(id),
  customer_id      UUID NOT NULL REFERENCES public.customers(id),
  vehicle_id       UUID REFERENCES public.vehicles(id),
  invoice_date     DATE NOT NULL,
  total_depth_ft   NUMERIC(8,2),
  rate_per_foot    NUMERIC(10,2),
  basic_amount     NUMERIC(12,2) NOT NULL,
  additional_total NUMERIC(12,2) DEFAULT 0,
  discount         NUMERIC(12,2) DEFAULT 0,
  final_amount     NUMERIC(12,2) NOT NULL,
  notes            TEXT,
  line_items       TEXT,
  status           TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','partial','paid')),
  created_by       UUID REFERENCES public.user_profiles(id),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.invoice_charges (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id  UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount      NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.payments (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id   UUID REFERENCES public.invoices(id),
  customer_id  UUID NOT NULL REFERENCES public.customers(id),
  payment_date DATE NOT NULL,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_mode TEXT DEFAULT 'cash' CHECK (payment_mode IN ('cash','upi','bank_transfer','cheque','other')),
  payment_type TEXT DEFAULT 'regular' CHECK (payment_type IS NULL OR payment_type IN ('regular', 'advance')),
  reference_no TEXT,
  notes        TEXT,
  created_by   UUID REFERENCES public.user_profiles(id),
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.expense_categories (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id   UUID REFERENCES public.vehicles(id),
  category_id  UUID REFERENCES public.expense_categories(id),
  expense_date DATE NOT NULL,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  description  TEXT,
  payment_mode TEXT DEFAULT 'cash',
  created_by   UUID REFERENCES public.user_profiles(id),
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);


-- ============================================================================
-- SECTION 3: APP-REQUIRED COLUMNS MISSING FROM BOTH schema_final.sql & 002–009
-- Discovered by auditing src/lib/api.js, src/pages/DailyLedgerPage.jsx, and
-- src/lib/backupRestore.js against all SQL files.
-- ============================================================================

-- 3A. payments.payment_type (used by Quick Entry & DailyLedgerPage)
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS payment_type TEXT DEFAULT 'regular';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payments'::regclass
      AND conname = 'payments_payment_type_check'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_payment_type_check
      CHECK (payment_type IS NULL OR payment_type IN ('regular', 'advance')) NOT VALID;
  END IF;
END $$;

UPDATE public.payments
SET payment_type = CASE WHEN invoice_id IS NULL THEN 'advance' ELSE 'regular' END
WHERE payment_type IS NULL;

-- 3B. job_pipe_usage.vehicle_id & decimal quantity columns
-- (used by api.js -> deductVehiclePipesForInvoice & backupRestore.js)
ALTER TABLE public.job_pipe_usage
  ADD COLUMN IF NOT EXISTS vehicle_id UUID REFERENCES public.vehicles(id) ON DELETE SET NULL;

ALTER TABLE public.job_pipe_usage
  ALTER COLUMN quantity_used TYPE NUMERIC(12,2) USING quantity_used::NUMERIC(12,2),
  ALTER COLUMN quantity_returned TYPE NUMERIC(12,2) USING quantity_returned::NUMERIC(12,2),
  ALTER COLUMN quantity_damaged TYPE NUMERIC(12,2) USING quantity_damaged::NUMERIC(12,2);

-- 3C. Schema drift safety net for older pre-schema_final databases
-- (no-op if columns already exist from schema_final.sql)
ALTER TABLE public.borewell_jobs
  ADD COLUMN IF NOT EXISTS drilling_start_date DATE,
  ADD COLUMN IF NOT EXISTS completion_date     DATE,
  ADD COLUMN IF NOT EXISTS drilling_rate_mode  TEXT DEFAULT 'single',
  ADD COLUMN IF NOT EXISTS drilling_rate       NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS drilling_amount     NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS rate_slabs          TEXT,
  ADD COLUMN IF NOT EXISTS materials           TEXT,
  ADD COLUMN IF NOT EXISTS discount            NUMERIC(12,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_by          UUID REFERENCES public.user_profiles(id);

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS line_items TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.user_profiles(id);

ALTER TABLE public.invoices
  ALTER COLUMN vehicle_id DROP NOT NULL,
  ALTER COLUMN total_depth_ft DROP NOT NULL,
  ALTER COLUMN rate_per_foot DROP NOT NULL;

ALTER TABLE public.borewell_jobs
  ALTER COLUMN vehicle_id DROP NOT NULL;


-- ============================================================================
-- SECTION 4: VIEWS ONLY IN schema_final.sql (MISSING FROM 002–009)
-- (vw_customer_summary, vw_vehicle_summary, vw_supplier_outstanding are already
--  updated in 003, 004, and 009; vw_invoice_summary exists ONLY here.)
-- ============================================================================
CREATE OR REPLACE VIEW public.vw_invoice_summary WITH (security_invoker = true) AS
SELECT
  i.id,
  i.invoice_number,
  i.invoice_date,
  i.final_amount,
  i.status,
  c.name AS customer_name,
  c.mobile AS customer_mobile,
  v.name AS vehicle_name,
  j.job_number,
  j.total_depth_ft,
  COALESCE(SUM(p.amount), 0) AS total_paid,
  i.final_amount - COALESCE(SUM(p.amount), 0) AS balance_due
FROM public.invoices i
JOIN public.customers c ON c.id = i.customer_id
LEFT JOIN public.vehicles v ON v.id = i.vehicle_id
JOIN public.borewell_jobs j ON j.id = i.job_id
LEFT JOIN public.payments p ON p.invoice_id = i.id
GROUP BY i.id, i.invoice_number, i.invoice_date, i.final_amount, i.status,
         c.name, c.mobile, v.name, j.job_number, j.total_depth_ft;

REVOKE ALL ON TABLE public.vw_invoice_summary FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.vw_invoice_summary TO authenticated;


-- ============================================================================
-- SECTION 5: FUNCTIONS & TRIGGERS ONLY IN schema_final.sql (NOT IN 002–009)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Legacy RPC still referenced in schema_final.sql & locked down in Migration 009
CREATE OR REPLACE FUNCTION public.transfer_pipes(
  p_pipe_type_id UUID,
  p_from_vehicle_id UUID,
  p_to_vehicle_id UUID,
  p_quantity INTEGER,
  p_user_id UUID,
  p_notes TEXT DEFAULT NULL
) RETURNS void AS $$
DECLARE
  v_from_stock NUMERIC;
BEGIN
  SELECT current_qty INTO v_from_stock
  FROM public.pipe_stock_vehicle
  WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id
  FOR UPDATE;

  IF v_from_stock IS NULL OR v_from_stock < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock in source vehicle. Available: %, Requested: %', COALESCE(v_from_stock, 0), p_quantity;
  END IF;

  UPDATE public.pipe_stock_vehicle
  SET current_qty = current_qty - p_quantity, updated_at = NOW()
  WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id;

  INSERT INTO public.pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty)
  VALUES (p_to_vehicle_id, p_pipe_type_id, p_quantity)
  ON CONFLICT (vehicle_id, pipe_type_id)
  DO UPDATE SET current_qty = public.pipe_stock_vehicle.current_qty + p_quantity, updated_at = NOW();

  INSERT INTO public.pipe_transactions (pipe_type_id, txn_type, quantity, source_vehicle_id, dest_vehicle_id, reference_note, created_by)
  VALUES (p_pipe_type_id, 'transfer_out', -p_quantity, p_from_vehicle_id, p_to_vehicle_id, p_notes, p_user_id);

  INSERT INTO public.pipe_transactions (pipe_type_id, txn_type, quantity, source_vehicle_id, dest_vehicle_id, reference_note, created_by)
  VALUES (p_pipe_type_id, 'transfer_in', p_quantity, p_from_vehicle_id, p_to_vehicle_id, p_notes, p_user_id);
END;
$$ LANGUAGE plpgsql;

-- Trigger function to automatically recalculate invoice status on payment insert/update/delete
CREATE OR REPLACE FUNCTION public.update_invoice_status()
RETURNS TRIGGER AS $$
DECLARE
  v_invoice_id UUID;
  v_total_paid NUMERIC;
  v_final_amount NUMERIC;
  v_new_status TEXT;
BEGIN
  v_invoice_id := COALESCE(NEW.invoice_id, OLD.invoice_id);
  IF v_invoice_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT COALESCE(SUM(p.amount), 0), i.final_amount
  INTO v_total_paid, v_final_amount
  FROM public.invoices i
  LEFT JOIN public.payments p ON p.invoice_id = i.id
  WHERE i.id = v_invoice_id
  GROUP BY i.final_amount;

  IF NOT FOUND THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF v_total_paid >= v_final_amount AND v_final_amount > 0 THEN
    v_new_status := 'paid';
  ELSIF v_total_paid > 0 THEN
    v_new_status := 'partial';
  ELSE
    v_new_status := 'unpaid';
  END IF;

  UPDATE public.invoices SET status = v_new_status, updated_at = NOW()
  WHERE id = v_invoice_id;

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- updated_at triggers (idempotent DROP + CREATE)
DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_vehicles_updated_at ON public.vehicles;
CREATE TRIGGER trg_vehicles_updated_at BEFORE UPDATE ON public.vehicles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_drivers_updated_at ON public.drivers;
CREATE TRIGGER trg_drivers_updated_at BEFORE UPDATE ON public.drivers FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_borewell_jobs_updated_at ON public.borewell_jobs;
CREATE TRIGGER trg_borewell_jobs_updated_at BEFORE UPDATE ON public.borewell_jobs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_invoices_updated_at ON public.invoices;
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_fuel_entries_updated_at ON public.fuel_entries;
CREATE TRIGGER trg_fuel_entries_updated_at BEFORE UPDATE ON public.fuel_entries FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_payment_update_invoice_status ON public.payments;
CREATE TRIGGER trg_payment_update_invoice_status
  AFTER INSERT OR UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.update_invoice_status();


-- ============================================================================
-- SECTION 6: BASELINE RLS ENABLEMENT & GUARDED PRE-009 POLICIES
-- IMPORTANT: Baseline USING (true) policies are ONLY installed if Migration 009
-- (public.is_active_user) is NOT yet installed, so running this file after 009
-- will NEVER re-introduce permissive policies over 009's RBAC policies.
-- ============================================================================
ALTER TABLE public.user_profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drivers                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_suppliers         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_entries           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fuel_supplier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipe_categories        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipe_types             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipe_stock_master      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipe_stock_vehicle     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipe_transactions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.borewell_jobs          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_pipe_usage         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_charges        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses               ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  IF to_regproc('public.is_active_user()') IS NULL THEN
    -- Migration 009 has not run yet; ensure baseline authenticated policies exist
    FOREACH t IN ARRAY ARRAY[
      'customers','vehicles','drivers','borewell_jobs','invoices','invoice_charges',
      'payments','fuel_suppliers','pipe_categories','pipe_types','pipe_stock_master',
      'pipe_stock_vehicle','job_pipe_usage','expenses'
    ] LOOP
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', t);
      EXECUTE format('CREATE POLICY "Authenticated users can read all" ON public.%I FOR SELECT TO authenticated USING (true)', t);
      EXECUTE format('CREATE POLICY "Authenticated users can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (true)', t);
      EXECUTE format('CREATE POLICY "Authenticated users can update" ON public.%I FOR UPDATE TO authenticated USING (true)', t);
    END LOOP;

    FOREACH t IN ARRAY ARRAY['fuel_supplier_payments','pipe_transactions','expense_categories'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('CREATE POLICY "Authenticated users can read all" ON public.%I FOR SELECT TO authenticated USING (true)', t);
      EXECUTE format('CREATE POLICY "Authenticated users can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (true)', t);
    END LOOP;

    DROP POLICY IF EXISTS "Users can read their own profile" ON public.user_profiles;
    DROP POLICY IF EXISTS "Users can update their own profile" ON public.user_profiles;
    DROP POLICY IF EXISTS "Users can insert their own profile" ON public.user_profiles;
    CREATE POLICY "Users can read their own profile" ON public.user_profiles FOR SELECT TO authenticated USING (auth.uid() = id);
    CREATE POLICY "Users can update their own profile" ON public.user_profiles FOR UPDATE TO authenticated USING (auth.uid() = id);
    CREATE POLICY "Users can insert their own profile" ON public.user_profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
  END IF;
END $$;


-- ============================================================================
-- SECTION 7: DEFAULT SEED DATA (from schema_final.sql — safe on live DB)
-- ============================================================================
INSERT INTO public.expense_categories (name) VALUES
  ('Vehicle Repair'),
  ('Labour / Wages'),
  ('Tools & Equipment'),
  ('Transportation'),
  ('Office Expenses'),
  ('Miscellaneous')
ON CONFLICT (name) DO NOTHING;

-- Refresh PostgREST schema cache so newly added columns (payments.payment_type,
-- job_pipe_usage.vehicle_id) are immediately visible to the frontend API.
NOTIFY pgrst, 'reload schema';

COMMIT;


-- ============================================================================
-- SECTION 8: STORAGE BUCKETS & POLICIES
-- ============================================================================
-- Audited all src/ files: ZERO Supabase Storage buckets or storage.objects
-- policies are used or required by this application (backups/exports/PDFs run
-- completely client-side).


-- ============================================================================
-- SECTION 9: OPTIONAL DEMO SEED DATA (from supabase/seed.sql) — COMMENTED OUT
-- ============================================================================
-- ⚠️ DO NOT RUN ON LIVE PRODUCTION DATABASE.
-- Only useful for local/staging test environments. Also note that seed.sql's
-- legacy pipe names ('6 inch MS Pipe 3m', '4 inch MS Pipe 3m', '6 inch PVC Casing 3m')
-- conflict with Migration 005's 5 standard Kushwaha pipe types ('PVC 8"', 'PVC 9"',
-- 'MS 8"/9"', 'MS 6"', 'MS 6.5"').
--
-- INSERT INTO customers (name, mobile, village, district, address) VALUES ...
-- (see supabase/seed.sql lines 5-30 if setting up a throwaway test DB)


-- ============================================================================
-- SECTION 10: MANUAL ADMIN BOOTSTRAP & DASHBOARD SETTINGS CHECKLIST
-- ============================================================================
-- A. First Admin User Bootstrap (ONLY if 009 reports active_admins = 0):
--    1. Find your user UUID in Supabase Dashboard -> Authentication -> Users
--    2. Run this once (replace <YOUR_AUTH_USER_UUID>):
--         UPDATE public.user_profiles
--         SET role = 'admin', is_active = TRUE
--         WHERE id = '<YOUR_AUTH_USER_UUID>';
--
-- B. Non-SQL Supabase Dashboard Security Settings (cannot be set via SQL):
--    1. Authentication -> Providers -> Email:
--         - Turn OFF "Allow new users to sign up" (disable public signups so
--           arbitrary outsiders cannot self-register; invite/create staff from
--           Supabase Auth -> Users instead).
--         - Enable "Confirm email" and set minimum password length >= 8 (recommended 10+).
--    2. Authentication -> URL Configuration:
--         - Set Site URL to your production Vercel URL (e.g. https://your-app.vercel.app)
--         - Remove localhost URLs from production Redirect URLs when ready.
--    3. Authentication -> Rate Limits / Attack Protection:
--         - Keep Auth rate limits active; optionally enable MFA (TOTP) for admin accounts.
--    4. Database -> Backups:
--         - Review automated backup schedule / PITR if on Pro plan, and continue
--           taking periodic encrypted exports via Settings -> Backup & Restore.
