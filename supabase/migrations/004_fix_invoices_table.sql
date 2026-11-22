-- ============================================================
-- MIGRATION 004: Fix invoices table for billing workflow
-- Problems:
--   1. 'line_items' column missing → frontend snapshot fails
--   2. total_depth_ft NOT NULL → billing form never sends it → INSERT fails
--   3. rate_per_foot NOT NULL → same problem
-- All changes are non-destructive (ADD COLUMN / DROP NOT NULL).
-- ============================================================

-- Fix 1: Add missing line_items column (stores full JSON snapshot of all invoice rows)
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS line_items TEXT;

-- Fix 2: Make total_depth_ft and rate_per_foot optional
-- (The billing form is flexible: slab/manual modes don't have a single rate_per_foot)
ALTER TABLE invoices ALTER COLUMN total_depth_ft DROP NOT NULL;
ALTER TABLE invoices ALTER COLUMN rate_per_foot DROP NOT NULL;
