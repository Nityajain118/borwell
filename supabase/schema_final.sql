-- ============================================================
-- KUSHWAHA BOREWELL MANAGEMENT SYSTEM — COMPLETE DATABASE SCHEMA
-- Version: Final (consolidated — all fixes included)
-- ============================================================
--
-- ⚠️  IMPORTANT — READ BEFORE RUNNING:
--
--   This file is ONLY for a FRESH, EMPTY Supabase database.
--   NEVER run this file on a database that already has data.
--   It does NOT contain DROP TABLE — your existing data is safe.
--
--   For future fixes, run only small ALTER TABLE commands
--   in the Supabase SQL editor — never this whole file again.
--
-- ============================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- USER PROFILES (extends Supabase auth.users)
-- ============================================================
CREATE TABLE IF NOT EXISTS user_profiles (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'manager', 'staff')),
  phone       TEXT,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- CUSTOMERS
-- ============================================================
CREATE TABLE IF NOT EXISTS customers (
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

-- ============================================================
-- VEHICLES
-- ============================================================
CREATE TABLE IF NOT EXISTS vehicles (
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

-- ============================================================
-- DRIVERS
-- ============================================================
CREATE TABLE IF NOT EXISTS drivers (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        TEXT NOT NULL,
  mobile      TEXT NOT NULL,
  license_no  TEXT,
  vehicle_id  UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- FUEL SUPPLIERS
-- ============================================================
CREATE TABLE IF NOT EXISTS fuel_suppliers (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         TEXT NOT NULL,
  contact      TEXT,
  address      TEXT,
  is_active    BOOLEAN DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- FUEL ENTRIES
-- ============================================================
CREATE TABLE IF NOT EXISTS fuel_entries (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id       UUID NOT NULL REFERENCES vehicles(id),
  supplier_id      UUID REFERENCES fuel_suppliers(id),
  entry_date       DATE NOT NULL,
  quantity_litres  NUMERIC(10,2) CHECK (quantity_litres IS NULL OR quantity_litres > 0),
  rate_per_litre   NUMERIC(10,2) CHECK (rate_per_litre IS NULL OR rate_per_litre > 0),
  total_amount     NUMERIC(10,2) NOT NULL CHECK (total_amount > 0),
  payment_mode     TEXT DEFAULT 'cash' CHECK (payment_mode IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other', 'credit')),
  amount_paid      NUMERIC(10,2) DEFAULT 0 CHECK (amount_paid IS NULL OR amount_paid >= 0),
  notes            TEXT,
  created_by       UUID REFERENCES user_profiles(id),
  client_request_id UUID UNIQUE,
  is_deleted       BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at       TIMESTAMPTZ,
  deleted_by       UUID REFERENCES user_profiles(id),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- FUEL SUPPLIER PAYMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS fuel_supplier_payments (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  supplier_id  UUID NOT NULL REFERENCES fuel_suppliers(id),
  payment_date DATE NOT NULL,
  amount       NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  payment_mode TEXT DEFAULT 'cash',
  reference_no TEXT,
  notes        TEXT,
  created_by   UUID REFERENCES user_profiles(id),
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PIPE CATEGORIES
-- ============================================================
CREATE TABLE IF NOT EXISTS pipe_categories (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PIPE TYPES
-- ============================================================
CREATE TABLE IF NOT EXISTS pipe_types (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  category_id      UUID NOT NULL REFERENCES pipe_categories(id),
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

-- ============================================================
-- PIPE STOCK — MASTER (central warehouse / consolidated sum)
-- ============================================================
CREATE TABLE IF NOT EXISTS pipe_stock_master (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pipe_type_id  UUID NOT NULL REFERENCES pipe_types(id) UNIQUE,
  total_qty     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_qty >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PIPE STOCK — GODOWN (physical warehouse)
-- ============================================================
CREATE TABLE IF NOT EXISTS pipe_stock_godown (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pipe_type_id  UUID NOT NULL REFERENCES pipe_types(id) UNIQUE,
  current_qty   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (current_qty >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PIPE STOCK — PER VEHICLE
-- ============================================================
CREATE TABLE IF NOT EXISTS pipe_stock_vehicle (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id    UUID NOT NULL REFERENCES vehicles(id),
  pipe_type_id  UUID NOT NULL REFERENCES pipe_types(id),
  current_qty   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (current_qty >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(vehicle_id, pipe_type_id)
);

-- ============================================================
-- BOREWELL JOBS
-- (vehicle_id is nullable — vehicle may be assigned later)
-- (all 9 job statuses supported)
-- (all drilling detail columns included)
-- ============================================================
CREATE SEQUENCE IF NOT EXISTS job_number_seq START 1;

CREATE TABLE IF NOT EXISTS borewell_jobs (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  job_number           TEXT NOT NULL UNIQUE DEFAULT ('BW-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('job_number_seq')::TEXT, 4, '0')),
  customer_id          UUID NOT NULL REFERENCES customers(id),
  vehicle_id           UUID REFERENCES vehicles(id),          -- nullable: vehicle assigned later
  driver_id            UUID REFERENCES drivers(id),
  job_date             DATE NOT NULL,
  location             TEXT,
  village              TEXT,
  district             TEXT,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                         'pending',
                         'vehicle_assigned',
                         'dispatched',
                         'in_progress',
                         'completed',
                         'invoice_generated',
                         'partially_paid',
                         'fully_paid',
                         'cancelled'
                       )),
  total_depth_ft       NUMERIC(8,2),
  water_found          BOOLEAN,
  water_depth_ft       NUMERIC(8,2),
  casing_depth_ft      NUMERIC(8,2),
  notes                TEXT,
  -- Drilling detail / billing fields
  drilling_start_date  DATE,
  completion_date      DATE,
  drilling_rate_mode   TEXT DEFAULT 'single',
  drilling_rate        NUMERIC(10,2),
  drilling_amount      NUMERIC(12,2),
  rate_slabs           TEXT,
  materials            TEXT,
  discount             NUMERIC(12,2) DEFAULT 0,
  created_by           UUID REFERENCES user_profiles(id),
  created_at           TIMESTAMPTZ DEFAULT NOW(),
  updated_at           TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- JOB PIPE USAGE
-- ============================================================
CREATE TABLE IF NOT EXISTS job_pipe_usage (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  job_id            UUID NOT NULL REFERENCES borewell_jobs(id) ON DELETE CASCADE,
  pipe_type_id      UUID NOT NULL REFERENCES pipe_types(id),
  quantity_used     INTEGER NOT NULL DEFAULT 0,
  quantity_returned INTEGER NOT NULL DEFAULT 0,
  quantity_damaged  INTEGER NOT NULL DEFAULT 0,
  notes             TEXT,
  created_at        TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PIPE TRANSACTIONS (audit log)
-- ============================================================
CREATE TABLE IF NOT EXISTS pipe_transactions (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pipe_type_id       UUID NOT NULL REFERENCES pipe_types(id),
  txn_type           TEXT NOT NULL CHECK (txn_type IN (
                       'stock_added','stock_reduced',
                       'purchase','issue_to_job','return_from_job',
                       'transfer_out','transfer_in','damaged','adjustment'
                     )),
  quantity           NUMERIC(12,2) NOT NULL,
  unit               TEXT NOT NULL DEFAULT 'FM',
  txn_date           DATE DEFAULT CURRENT_DATE,
  source_vehicle_id  UUID REFERENCES vehicles(id),
  dest_vehicle_id    UUID REFERENCES vehicles(id),
  job_id             UUID REFERENCES borewell_jobs(id),
  reference_note     TEXT,
  txn_ref            TEXT,
  client_request_id  UUID,
  created_by         UUID REFERENCES user_profiles(id),
  created_at         TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- INVOICES
-- (total_depth_ft and rate_per_foot are optional)
-- (line_items TEXT column included for JSON billing data)
-- ============================================================
CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1;

CREATE TABLE IF NOT EXISTS invoices (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_number   TEXT NOT NULL UNIQUE DEFAULT ('INV-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('invoice_number_seq')::TEXT, 4, '0')),
  job_id           UUID NOT NULL REFERENCES borewell_jobs(id),
  customer_id      UUID NOT NULL REFERENCES customers(id),
  vehicle_id       UUID REFERENCES vehicles(id),             -- nullable: job may not have vehicle
  invoice_date     DATE NOT NULL,
  total_depth_ft   NUMERIC(8,2),                             -- optional
  rate_per_foot    NUMERIC(10,2),                            -- optional
  basic_amount     NUMERIC(12,2) NOT NULL,
  additional_total NUMERIC(12,2) DEFAULT 0,
  discount         NUMERIC(12,2) DEFAULT 0,
  final_amount     NUMERIC(12,2) NOT NULL,
  notes            TEXT,
  line_items       TEXT,                                     -- JSON string of billing line items
  status           TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','partial','paid')),
  created_by       UUID REFERENCES user_profiles(id),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- INVOICE CHARGES (additional line items)
-- ============================================================
CREATE TABLE IF NOT EXISTS invoice_charges (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id  UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount      NUMERIC(12,2) NOT NULL
);

-- ============================================================
-- PAYMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS payments (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id   UUID REFERENCES invoices(id),          -- nullable: advance/quick payments may not have an invoice
  customer_id  UUID NOT NULL REFERENCES customers(id),
  payment_date DATE NOT NULL,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_mode TEXT DEFAULT 'cash' CHECK (payment_mode IN ('cash','upi','bank_transfer','cheque','other')),
  reference_no TEXT,
  notes        TEXT,
  created_by   UUID REFERENCES user_profiles(id),
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- EXPENSE CATEGORIES
-- ============================================================
CREATE TABLE IF NOT EXISTS expense_categories (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- EXPENSES
-- ============================================================
CREATE TABLE IF NOT EXISTS expenses (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id   UUID REFERENCES vehicles(id),
  category_id  UUID REFERENCES expense_categories(id),
  expense_date DATE NOT NULL,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  description  TEXT,
  payment_mode TEXT DEFAULT 'cash',
  created_by   UUID REFERENCES user_profiles(id),
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- VIEWS
-- ============================================================

-- Customer financial summary
CREATE OR REPLACE VIEW vw_customer_summary WITH (security_invoker = true) AS
SELECT
  c.id,
  c.name,
  c.mobile,
  c.village,
  c.district,
  c.is_active,
  COALESCE(SUM(DISTINCT i.final_amount), 0) AS total_billed,
  COALESCE((SELECT SUM(p2.amount) FROM payments p2 WHERE p2.customer_id = c.id), 0) AS total_paid,
  COALESCE(SUM(DISTINCT i.final_amount), 0) - COALESCE((SELECT SUM(p2.amount) FROM payments p2 WHERE p2.customer_id = c.id), 0) AS outstanding,
  COUNT(DISTINCT j.id) AS total_jobs
FROM customers c
LEFT JOIN invoices i ON i.customer_id = c.id
LEFT JOIN borewell_jobs j ON j.customer_id = c.id
GROUP BY c.id, c.name, c.mobile, c.village, c.district, c.is_active;

-- Vehicle financial summary
CREATE OR REPLACE VIEW vw_vehicle_summary WITH (security_invoker = true) AS
SELECT
  v.id,
  v.name,
  v.reg_number,
  v.is_active,
  COUNT(DISTINCT j.id) AS total_jobs,
  COALESCE(SUM(DISTINCT i.final_amount), 0) AS total_income,
  COALESCE((SELECT SUM(fe.total_amount) FROM fuel_entries fe WHERE fe.vehicle_id = v.id AND COALESCE(fe.is_deleted, FALSE) = FALSE), 0) AS total_fuel_expense,
  COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.vehicle_id = v.id AND COALESCE(e.description, '') !~* '^\[(DELETED|OTHER INCOME|CREDIT)'), 0) AS total_other_expenses
FROM vehicles v
LEFT JOIN borewell_jobs j ON j.vehicle_id = v.id
LEFT JOIN invoices i ON i.vehicle_id = v.id
GROUP BY v.id, v.name, v.reg_number, v.is_active;

-- Supplier outstanding
CREATE OR REPLACE VIEW vw_supplier_outstanding WITH (security_invoker = true) AS
SELECT
  fs.id,
  fs.name,
  fs.contact,
  COALESCE(SUM(fe.total_amount) FILTER (WHERE fe.payment_mode = 'credit' AND COALESCE(fe.is_deleted, FALSE) = FALSE), 0) AS total_credit_purchases,
  (
    COALESCE((SELECT SUM(fsp.amount) FROM fuel_supplier_payments fsp WHERE fsp.supplier_id = fs.id), 0)
    + COALESCE(SUM(fe.total_amount) FILTER (WHERE fe.payment_mode IS DISTINCT FROM 'credit' AND COALESCE(fe.is_deleted, FALSE) = FALSE), 0)
  ) AS total_paid,
  COALESCE(SUM(fe.total_amount) FILTER (WHERE fe.payment_mode = 'credit' AND COALESCE(fe.is_deleted, FALSE) = FALSE), 0) -
  COALESCE((SELECT SUM(fsp.amount) FROM fuel_supplier_payments fsp WHERE fsp.supplier_id = fs.id), 0) AS outstanding,
  COALESCE(SUM(fe.total_amount) FILTER (WHERE COALESCE(fe.is_deleted, FALSE) = FALSE), 0) AS total_purchases,
  fs.address
FROM fuel_suppliers fs
LEFT JOIN fuel_entries fe ON fe.supplier_id = fs.id
GROUP BY fs.id, fs.name, fs.contact, fs.address;

-- Invoice payment summary
CREATE OR REPLACE VIEW vw_invoice_summary WITH (security_invoker = true) AS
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
FROM invoices i
JOIN customers c ON c.id = i.customer_id
LEFT JOIN vehicles v ON v.id = i.vehicle_id
JOIN borewell_jobs j ON j.id = i.job_id
LEFT JOIN payments p ON p.invoice_id = i.id
GROUP BY i.id, i.invoice_number, i.invoice_date, i.final_amount, i.status,
         c.name, c.mobile, v.name, j.job_number, j.total_depth_ft;

REVOKE ALL ON TABLE vw_customer_summary, vw_vehicle_summary, vw_supplier_outstanding, vw_invoice_summary FROM PUBLIC, anon;
GRANT SELECT ON TABLE vw_customer_summary, vw_vehicle_summary, vw_supplier_outstanding, vw_invoice_summary TO authenticated;

-- ============================================================
-- FUNCTIONS
-- ============================================================

-- Auto-update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Function to transfer pipes between vehicles (atomic)
CREATE OR REPLACE FUNCTION transfer_pipes(
  p_pipe_type_id UUID,
  p_from_vehicle_id UUID,
  p_to_vehicle_id UUID,
  p_quantity INTEGER,
  p_user_id UUID,
  p_notes TEXT DEFAULT NULL
) RETURNS void AS $$
DECLARE
  v_from_stock INTEGER;
BEGIN
  -- Check source stock
  SELECT current_qty INTO v_from_stock
  FROM pipe_stock_vehicle
  WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id
  FOR UPDATE;

  IF v_from_stock IS NULL OR v_from_stock < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock in source vehicle. Available: %, Requested: %', COALESCE(v_from_stock, 0), p_quantity;
  END IF;

  -- Deduct from source
  UPDATE pipe_stock_vehicle
  SET current_qty = current_qty - p_quantity, updated_at = NOW()
  WHERE vehicle_id = p_from_vehicle_id AND pipe_type_id = p_pipe_type_id;

  -- Add to destination (upsert)
  INSERT INTO pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty)
  VALUES (p_to_vehicle_id, p_pipe_type_id, p_quantity)
  ON CONFLICT (vehicle_id, pipe_type_id)
  DO UPDATE SET current_qty = pipe_stock_vehicle.current_qty + p_quantity, updated_at = NOW();

  -- Log transfer_out
  INSERT INTO pipe_transactions (pipe_type_id, txn_type, quantity, source_vehicle_id, dest_vehicle_id, reference_note, created_by)
  VALUES (p_pipe_type_id, 'transfer_out', -p_quantity, p_from_vehicle_id, p_to_vehicle_id, p_notes, p_user_id);

  -- Log transfer_in
  INSERT INTO pipe_transactions (pipe_type_id, txn_type, quantity, source_vehicle_id, dest_vehicle_id, reference_note, created_by)
  VALUES (p_pipe_type_id, 'transfer_in', p_quantity, p_from_vehicle_id, p_to_vehicle_id, p_notes, p_user_id);
END;
$$ LANGUAGE plpgsql;

-- Function to automatically update invoice status when payment is recorded
CREATE OR REPLACE FUNCTION update_invoice_status()
RETURNS TRIGGER AS $$
DECLARE
  v_total_paid NUMERIC;
  v_final_amount NUMERIC;
  v_new_status TEXT;
BEGIN
  SELECT COALESCE(SUM(amount), 0), i.final_amount
  INTO v_total_paid, v_final_amount
  FROM payments p
  JOIN invoices i ON i.id = p.invoice_id
  WHERE p.invoice_id = COALESCE(NEW.invoice_id, OLD.invoice_id)
  GROUP BY i.final_amount;

  IF v_total_paid >= v_final_amount AND v_final_amount > 0 THEN
    v_new_status := 'paid';
  ELSIF v_total_paid > 0 THEN
    v_new_status := 'partial';
  ELSE
    v_new_status := 'unpaid';
  END IF;

  UPDATE invoices SET status = v_new_status, updated_at = NOW()
  WHERE id = COALESCE(NEW.invoice_id, OLD.invoice_id);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- TRIGGERS
-- ============================================================

-- updated_at triggers (use CREATE OR REPLACE approach via DROP + CREATE for idempotency)
DROP TRIGGER IF EXISTS trg_customers_updated_at ON customers;
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_vehicles_updated_at ON vehicles;
CREATE TRIGGER trg_vehicles_updated_at BEFORE UPDATE ON vehicles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_drivers_updated_at ON drivers;
CREATE TRIGGER trg_drivers_updated_at BEFORE UPDATE ON drivers FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_borewell_jobs_updated_at ON borewell_jobs;
CREATE TRIGGER trg_borewell_jobs_updated_at BEFORE UPDATE ON borewell_jobs FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_invoices_updated_at ON invoices;
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_fuel_entries_updated_at ON fuel_entries;
CREATE TRIGGER trg_fuel_entries_updated_at BEFORE UPDATE ON fuel_entries FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON expenses;
CREATE TRIGGER trg_expenses_updated_at BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Auto-update invoice status when payment is recorded
DROP TRIGGER IF EXISTS trg_payment_update_invoice_status ON payments;
CREATE TRIGGER trg_payment_update_invoice_status
  AFTER INSERT OR UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION update_invoice_status();

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuel_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuel_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuel_supplier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_stock_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_stock_vehicle ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipe_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE borewell_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_pipe_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;

-- customers
DROP POLICY IF EXISTS "Authenticated users can read all" ON customers;
DROP POLICY IF EXISTS "Authenticated users can insert" ON customers;
DROP POLICY IF EXISTS "Authenticated users can update" ON customers;
CREATE POLICY "Authenticated users can read all" ON customers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON customers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON customers FOR UPDATE TO authenticated USING (true);

-- vehicles
DROP POLICY IF EXISTS "Authenticated users can read all" ON vehicles;
DROP POLICY IF EXISTS "Authenticated users can insert" ON vehicles;
DROP POLICY IF EXISTS "Authenticated users can update" ON vehicles;
CREATE POLICY "Authenticated users can read all" ON vehicles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON vehicles FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON vehicles FOR UPDATE TO authenticated USING (true);

-- drivers
DROP POLICY IF EXISTS "Authenticated users can read all" ON drivers;
DROP POLICY IF EXISTS "Authenticated users can insert" ON drivers;
DROP POLICY IF EXISTS "Authenticated users can update" ON drivers;
CREATE POLICY "Authenticated users can read all" ON drivers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON drivers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON drivers FOR UPDATE TO authenticated USING (true);

-- borewell_jobs
DROP POLICY IF EXISTS "Authenticated users can read all" ON borewell_jobs;
DROP POLICY IF EXISTS "Authenticated users can insert" ON borewell_jobs;
DROP POLICY IF EXISTS "Authenticated users can update" ON borewell_jobs;
CREATE POLICY "Authenticated users can read all" ON borewell_jobs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON borewell_jobs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON borewell_jobs FOR UPDATE TO authenticated USING (true);

-- invoices
DROP POLICY IF EXISTS "Authenticated users can read all" ON invoices;
DROP POLICY IF EXISTS "Authenticated users can insert" ON invoices;
DROP POLICY IF EXISTS "Authenticated users can update" ON invoices;
CREATE POLICY "Authenticated users can read all" ON invoices FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON invoices FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON invoices FOR UPDATE TO authenticated USING (true);

-- invoice_charges
DROP POLICY IF EXISTS "Authenticated users can read all" ON invoice_charges;
DROP POLICY IF EXISTS "Authenticated users can insert" ON invoice_charges;
DROP POLICY IF EXISTS "Authenticated users can update" ON invoice_charges;
CREATE POLICY "Authenticated users can read all" ON invoice_charges FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON invoice_charges FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON invoice_charges FOR UPDATE TO authenticated USING (true);

-- payments
DROP POLICY IF EXISTS "Authenticated users can read all" ON payments;
DROP POLICY IF EXISTS "Authenticated users can insert" ON payments;
DROP POLICY IF EXISTS "Authenticated users can update" ON payments;
CREATE POLICY "Authenticated users can read all" ON payments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON payments FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON payments FOR UPDATE TO authenticated USING (true);

-- fuel_suppliers
DROP POLICY IF EXISTS "Authenticated users can read all" ON fuel_suppliers;
DROP POLICY IF EXISTS "Authenticated users can insert" ON fuel_suppliers;
DROP POLICY IF EXISTS "Authenticated users can update" ON fuel_suppliers;
CREATE POLICY "Authenticated users can read all" ON fuel_suppliers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON fuel_suppliers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON fuel_suppliers FOR UPDATE TO authenticated USING (true);

-- fuel_entries
DROP POLICY IF EXISTS "Authenticated users can read all" ON fuel_entries;
DROP POLICY IF EXISTS "Authenticated users can insert" ON fuel_entries;
DROP POLICY IF EXISTS "Authenticated users can update" ON fuel_entries;
CREATE POLICY "Authenticated users can read all" ON fuel_entries FOR SELECT TO authenticated USING (COALESCE(is_deleted, FALSE) = FALSE);
CREATE POLICY "Authenticated users can insert" ON fuel_entries FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON fuel_entries FOR UPDATE TO authenticated USING (true);

-- fuel_supplier_payments
DROP POLICY IF EXISTS "Authenticated users can read all" ON fuel_supplier_payments;
DROP POLICY IF EXISTS "Authenticated users can insert" ON fuel_supplier_payments;
CREATE POLICY "Authenticated users can read all" ON fuel_supplier_payments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON fuel_supplier_payments FOR INSERT TO authenticated WITH CHECK (true);

-- pipe_categories
DROP POLICY IF EXISTS "Authenticated users can read all" ON pipe_categories;
DROP POLICY IF EXISTS "Authenticated users can insert" ON pipe_categories;
DROP POLICY IF EXISTS "Authenticated users can update" ON pipe_categories;
CREATE POLICY "Authenticated users can read all" ON pipe_categories FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON pipe_categories FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON pipe_categories FOR UPDATE TO authenticated USING (true);

-- pipe_types
DROP POLICY IF EXISTS "Authenticated users can read all" ON pipe_types;
DROP POLICY IF EXISTS "Authenticated users can insert" ON pipe_types;
DROP POLICY IF EXISTS "Authenticated users can update" ON pipe_types;
CREATE POLICY "Authenticated users can read all" ON pipe_types FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON pipe_types FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON pipe_types FOR UPDATE TO authenticated USING (true);

-- pipe_stock_master
DROP POLICY IF EXISTS "Authenticated users can read all" ON pipe_stock_master;
DROP POLICY IF EXISTS "Authenticated users can insert" ON pipe_stock_master;
DROP POLICY IF EXISTS "Authenticated users can update" ON pipe_stock_master;
CREATE POLICY "Authenticated users can read all" ON pipe_stock_master FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON pipe_stock_master FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON pipe_stock_master FOR UPDATE TO authenticated USING (true);

-- pipe_stock_vehicle
DROP POLICY IF EXISTS "Authenticated users can read all" ON pipe_stock_vehicle;
DROP POLICY IF EXISTS "Authenticated users can insert" ON pipe_stock_vehicle;
DROP POLICY IF EXISTS "Authenticated users can update" ON pipe_stock_vehicle;
CREATE POLICY "Authenticated users can read all" ON pipe_stock_vehicle FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON pipe_stock_vehicle FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON pipe_stock_vehicle FOR UPDATE TO authenticated USING (true);

-- pipe_transactions
DROP POLICY IF EXISTS "Authenticated users can read all" ON pipe_transactions;
DROP POLICY IF EXISTS "Authenticated users can insert" ON pipe_transactions;
CREATE POLICY "Authenticated users can read all" ON pipe_transactions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON pipe_transactions FOR INSERT TO authenticated WITH CHECK (true);

-- job_pipe_usage
DROP POLICY IF EXISTS "Authenticated users can read all" ON job_pipe_usage;
DROP POLICY IF EXISTS "Authenticated users can insert" ON job_pipe_usage;
DROP POLICY IF EXISTS "Authenticated users can update" ON job_pipe_usage;
CREATE POLICY "Authenticated users can read all" ON job_pipe_usage FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON job_pipe_usage FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON job_pipe_usage FOR UPDATE TO authenticated USING (true);

-- expenses
DROP POLICY IF EXISTS "Authenticated users can read all" ON expenses;
DROP POLICY IF EXISTS "Authenticated users can insert" ON expenses;
DROP POLICY IF EXISTS "Authenticated users can update" ON expenses;
CREATE POLICY "Authenticated users can read all" ON expenses FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON expenses FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update" ON expenses FOR UPDATE TO authenticated USING (true);

-- expense_categories
DROP POLICY IF EXISTS "Authenticated users can read all" ON expense_categories;
DROP POLICY IF EXISTS "Authenticated users can insert" ON expense_categories;
CREATE POLICY "Authenticated users can read all" ON expense_categories FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert" ON expense_categories FOR INSERT TO authenticated WITH CHECK (true);

-- user_profiles
DROP POLICY IF EXISTS "Users can read their own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON user_profiles;
DROP POLICY IF EXISTS "Users can insert their own profile" ON user_profiles;
CREATE POLICY "Users can read their own profile" ON user_profiles FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY "Users can update their own profile" ON user_profiles FOR UPDATE TO authenticated USING (auth.uid() = id);
CREATE POLICY "Users can insert their own profile" ON user_profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

-- ============================================================
-- DEFAULT SEED DATA (expense categories — only inserted once)
-- ============================================================
INSERT INTO expense_categories (name) VALUES
  ('Vehicle Repair'),
  ('Labour / Wages'),
  ('Tools & Equipment'),
  ('Transportation'),
  ('Office Expenses'),
  ('Miscellaneous')
ON CONFLICT (name) DO NOTHING;
