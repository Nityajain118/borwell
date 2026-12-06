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
