-- ============================================================================
-- MIGRATION 011: VILLAGES MASTER TABLE & CASE-INSENSITIVE UNIQUENESS
-- ============================================================================
-- Safe, idempotent, NON-DESTRUCTIVE migration for Kushwaha Borewell.
-- Run once in Supabase Dashboard -> SQL Editor.
--
-- Purpose:
--   1. Creates `public.villages` master table to store registered village/area
--      names centrally across all users and devices.
--   2. Enforces case-insensitive, whitespace-normalized uniqueness via
--      `normalized_name` + BEFORE INSERT/UPDATE trigger so "Sanwer", "sanwer",
--      and " SANWER " can never create duplicates.
--   3. Backfills existing distinct villages from `customers.village` and
--      `borewell_jobs.village` without modifying any existing records.
--   4. Applies active-user RLS policies consistent with Migration 009.
-- ============================================================================

BEGIN;

-- 1. Create villages master table
CREATE TABLE IF NOT EXISTS public.villages (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name            TEXT NOT NULL CHECK (BTRIM(name) <> ''),
  normalized_name TEXT NOT NULL UNIQUE,
  created_by      UUID REFERENCES public.user_profiles(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_villages_name ON public.villages (name);

-- 2. Normalize `name` & compute `normalized_name` automatically on every write
CREATE OR REPLACE FUNCTION public.normalize_village_row()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.name := BTRIM(regexp_replace(COALESCE(NEW.name, ''), '\s+', ' ', 'g'));
  IF NEW.name = '' THEN
    RAISE EXCEPTION 'Village name cannot be empty' USING ERRCODE = '22023';
  END IF;
  NEW.normalized_name := LOWER(NEW.name);
  IF TG_OP = 'INSERT' AND NEW.created_by IS NULL THEN
    NEW.created_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_villages_normalize ON public.villages;
CREATE TRIGGER trg_villages_normalize
  BEFORE INSERT OR UPDATE ON public.villages
  FOR EACH ROW EXECUTE FUNCTION public.normalize_village_row();

-- 3. Non-destructive backfill from existing `customers` and `borewell_jobs`
INSERT INTO public.villages (name, normalized_name)
SELECT DISTINCT ON (LOWER(cleaned))
  cleaned AS name,
  LOWER(cleaned) AS normalized_name
FROM (
  SELECT BTRIM(regexp_replace(village, '\s+', ' ', 'g')) AS cleaned, 1 AS priority
  FROM public.customers
  WHERE village IS NOT NULL AND BTRIM(village) <> ''
  UNION ALL
  SELECT BTRIM(regexp_replace(village, '\s+', ' ', 'g')) AS cleaned, 2 AS priority
  FROM public.borewell_jobs
  WHERE village IS NOT NULL AND BTRIM(village) <> ''
) src
WHERE cleaned <> ''
ORDER BY LOWER(cleaned), priority ASC, cleaned ASC
ON CONFLICT (normalized_name) DO NOTHING;

-- 4. Row Level Security (aligned with Migration 009 active-user & RBAC model)
ALTER TABLE public.villages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Active users can read villages" ON public.villages;
CREATE POLICY "Active users can read villages"
  ON public.villages FOR SELECT TO authenticated
  USING (public.is_active_user());

DROP POLICY IF EXISTS "Active users can register villages" ON public.villages;
CREATE POLICY "Active users can register villages"
  ON public.villages FOR INSERT TO authenticated
  WITH CHECK (public.is_active_user());

DROP POLICY IF EXISTS "Admins and managers can update villages" ON public.villages;
CREATE POLICY "Admins and managers can update villages"
  ON public.villages FOR UPDATE TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS "Admins and managers can delete villages" ON public.villages;
CREATE POLICY "Admins and managers can delete villages"
  ON public.villages FOR DELETE TO authenticated
  USING (public.is_admin_or_manager());

REVOKE ALL ON TABLE public.villages FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.villages TO authenticated;

COMMIT;
