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

CREATE POLICY "Authenticated users can read all"
  ON vehicle_owner_payments FOR SELECT TO authenticated USING (true);

CREATE POLICY "Authenticated users can insert"
  ON vehicle_owner_payments FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated users can update"
  ON vehicle_owner_payments FOR UPDATE TO authenticated USING (true);

CREATE POLICY "Authenticated users can delete"
  ON vehicle_owner_payments FOR DELETE TO authenticated USING (true);
