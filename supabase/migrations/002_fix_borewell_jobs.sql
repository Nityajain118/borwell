-- ============================================================
-- MIGRATION 002: Fix borewell_jobs table
-- Run this in Supabase SQL Editor → after 001_initial_schema.sql
-- ============================================================

-- Fix 1: Make vehicle_id nullable (vehicle is optional at booking time, assigned later)
ALTER TABLE borewell_jobs ALTER COLUMN vehicle_id DROP NOT NULL;

-- Fix 2: Expand status CHECK constraint to include all frontend statuses
ALTER TABLE borewell_jobs DROP CONSTRAINT IF EXISTS borewell_jobs_status_check;
ALTER TABLE borewell_jobs ADD CONSTRAINT borewell_jobs_status_check
  CHECK (status IN (
    'pending',
    'vehicle_assigned',
    'dispatched',
    'in_progress',
    'completed',
    'invoice_generated',
    'partially_paid',
    'fully_paid',
    'cancelled'
  ));
