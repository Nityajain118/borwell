-- ============================================================
-- MIGRATION 003: Add missing drilling detail columns to borewell_jobs
-- Root cause: Frontend saves drilling_rate_mode, materials, etc. but
-- these columns did not exist → Supabase rejected entire UPDATE silently.
-- Run this in Supabase SQL Editor → after 001_initial_schema.sql
-- ============================================================

ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS drilling_start_date DATE;
ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS completion_date DATE;
ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS drilling_rate_mode TEXT DEFAULT 'single';
ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS drilling_rate NUMERIC(10,2);
ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS drilling_amount NUMERIC(12,2);
ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS rate_slabs TEXT;
ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS materials TEXT;
ALTER TABLE borewell_jobs ADD COLUMN IF NOT EXISTS discount NUMERIC(12,2) DEFAULT 0;
