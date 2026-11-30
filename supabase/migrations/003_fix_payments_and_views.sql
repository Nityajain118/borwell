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
