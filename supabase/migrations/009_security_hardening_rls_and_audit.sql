-- ============================================================================
-- MIGRATION 009: OWASP SECURITY HARDENING, VIEW LOCKDOWN, RBAC RLS & AUDIT LOG
-- ============================================================================
-- Safe, idempotent, NON-DESTRUCTIVE security migration for Kushwaha Borewell.
-- Run once in Supabase Dashboard -> SQL Editor.
--
-- Remediates:
--   • VULN-001 (CRITICAL): Locks all 4 financial SQL views with
--     `security_invoker = true` and revokes `PUBLIC` / `anon` SELECT access.
--   • VULN-002 (CRITICAL): Prevents self-assigned `admin` privilege escalation
--     on `user_profiles` while safely preserving existing admin accounts.
--   • VULN-003 (HIGH): Enforces `is_active = TRUE` and role-based permissions
--     (`admin` / `manager` / `staff`) across all business tables in PostgreSQL RLS.
--   • VULN-006 (HIGH): Enforces tamper-proof `created_by = auth.uid()` and
--     records immutable `financial_audit_logs` on financial mutations/deletes.
--   • VULN-012 (MEDIUM): Excludes `[OTHER INCOME]` / `[DELETED]` marker rows
--     from `vw_vehicle_summary.total_other_expenses` and adds `NOT VALID`
--     non-negative financial constraints on `invoices`.
-- ============================================================================

-- ── 0. Prerequisite column safety (if Migration 004 was not run yet) ─────────
ALTER TABLE public.fuel_entries
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;

-- ── 1. Bootstrap & Backfill `user_profiles` Safely (Zero Lockout Risk) ───────
UPDATE public.user_profiles
SET is_active = TRUE
WHERE is_active IS NULL;

DO $$
DECLARE
  v_has_admin BOOLEAN;
  v_first_uid UUID;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.user_profiles
    WHERE role = 'admin' AND COALESCE(is_active, TRUE) = TRUE
  ) INTO v_has_admin;

  -- If no active admin exists yet, promote the earliest auth.users account
  IF NOT v_has_admin THEN
    SELECT id INTO v_first_uid
    FROM auth.users
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_first_uid IS NOT NULL THEN
      INSERT INTO public.user_profiles (id, full_name, role, is_active)
      SELECT
        u.id,
        COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1), 'Admin'),
        'admin',
        TRUE
      FROM auth.users u
      WHERE u.id = v_first_uid
      ON CONFLICT (id) DO UPDATE
        SET role = 'admin', is_active = TRUE;
    END IF;
  END IF;

  -- Backfill any remaining auth.users with least-privilege `staff` role
  INSERT INTO public.user_profiles (id, full_name, role, is_active)
  SELECT
    u.id,
    COALESCE(NULLIF(BTRIM(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1), 'Staff'),
    'staff',
    TRUE
  FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.user_profiles p WHERE p.id = u.id)
  ON CONFLICT (id) DO NOTHING;
END $$;

-- Automatically create a least-privilege `staff` profile when an admin invites/creates a user
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (id, full_name, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1), 'Staff'),
    'staff',
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ── 2. Server-Side Active-User & Role Helper Functions ───────────────────────
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND COALESCE(is_active, TRUE) = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.user_profiles
  WHERE id = auth.uid()
    AND COALESCE(is_active, TRUE) = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() IN ('admin', 'manager'), FALSE);
$$;

REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin_or_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_or_manager() TO authenticated;

-- ── 3. Lock Down `user_profiles` Against Self-Escalation & Self-Lockout ──────
CREATE OR REPLACE FUNCTION public.protect_user_profile_privilege()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow direct administration from Supabase SQL Editor / service_role (where auth.uid() is NULL)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_admin() THEN
      IF NEW.id IS DISTINCT FROM auth.uid() OR NEW.role <> 'staff' OR COALESCE(NEW.is_active, TRUE) <> TRUE THEN
        RAISE EXCEPTION 'Unauthorized profile role assignment' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NOT public.is_admin() THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR COALESCE(NEW.is_active, TRUE) IS DISTINCT FROM COALESCE(OLD.is_active, TRUE) THEN
        RAISE EXCEPTION 'Only administrators can change user roles or active status' USING ERRCODE = '42501';
      END IF;
    ELSIF OLD.id = auth.uid() THEN
      IF NEW.role IS DISTINCT FROM OLD.role OR COALESCE(NEW.is_active, TRUE) = FALSE THEN
        RAISE EXCEPTION 'Administrators cannot demote or deactivate their own account' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_profile_privilege ON public.user_profiles;
CREATE TRIGGER trg_protect_user_profile_privilege
  BEFORE INSERT OR UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_profile_privilege();

DROP POLICY IF EXISTS "Users can read their own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Users can update their own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Users can insert their own profile" ON public.user_profiles;
DROP POLICY IF EXISTS "Active users read own or admin reads all" ON public.user_profiles;
DROP POLICY IF EXISTS "Admin or self-staff profile insert" ON public.user_profiles;
DROP POLICY IF EXISTS "Active user updates own or admin updates all" ON public.user_profiles;

CREATE POLICY "Active users read own or admin reads all"
  ON public.user_profiles FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Admin or self-staff profile insert"
  ON public.user_profiles FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (auth.uid() = id AND role = 'staff' AND COALESCE(is_active, TRUE) = TRUE)
  );

CREATE POLICY "Active user updates own or admin updates all"
  ON public.user_profiles FOR UPDATE TO authenticated
  USING ((auth.uid() = id AND public.is_active_user()) OR public.is_admin())
  WITH CHECK ((auth.uid() = id AND public.is_active_user()) OR public.is_admin());

-- ── 4. CRITICAL FIX (VULN-001 & VULN-012): Lock All 4 Financial SQL Views ────
-- Update vw_vehicle_summary so marker rows ([DELETED], [OTHER INCOME], [CREDIT...])
-- are never miscounted as vehicle expenses, and enable `security_invoker = true`
-- on all 4 views while revoking PUBLIC and anon access completely.
CREATE OR REPLACE VIEW public.vw_vehicle_summary
WITH (security_invoker = true) AS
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
      AND COALESCE(e.description, '') !~* '^\[(DELETED|OTHER INCOME|CREDIT)'
  ), 0) AS total_other_expenses
FROM public.vehicles v
LEFT JOIN public.borewell_jobs j ON j.vehicle_id = v.id
LEFT JOIN public.invoices i ON i.vehicle_id = v.id
GROUP BY v.id, v.name, v.reg_number, v.is_active;

ALTER VIEW public.vw_customer_summary     SET (security_invoker = true);
ALTER VIEW public.vw_vehicle_summary      SET (security_invoker = true);
ALTER VIEW public.vw_supplier_outstanding SET (security_invoker = true);
ALTER VIEW public.vw_invoice_summary      SET (security_invoker = true);

REVOKE ALL ON TABLE public.vw_customer_summary     FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.vw_vehicle_summary      FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.vw_supplier_outstanding FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.vw_invoice_summary      FROM PUBLIC, anon;

GRANT SELECT ON TABLE public.vw_customer_summary     TO authenticated;
GRANT SELECT ON TABLE public.vw_vehicle_summary      TO authenticated;
GRANT SELECT ON TABLE public.vw_supplier_outstanding TO authenticated;
GRANT SELECT ON TABLE public.vw_invoice_summary      TO authenticated;

-- ── 5. Enforce Active-User & Role-Based RLS Across All Business Tables ───────
DO $$
DECLARE
  t TEXT;
  operational_tables TEXT[] := ARRAY[
    'customers', 'vehicles', 'drivers', 'borewell_jobs', 'job_pipe_usage',
    'fuel_suppliers', 'pipe_stock_master', 'pipe_stock_vehicle'
  ];
  financial_edit_tables TEXT[] := ARRAY[
    'invoices', 'invoice_charges', 'payments', 'expenses', 'fuel_supplier_payments'
  ];
BEGIN
  -- 5A. Operational tables: Active users can SELECT/INSERT/UPDATE; only Admin can DELETE
  FOREACH t IN ARRAY operational_tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can delete" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can read" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can update" ON public.%I', t);

      EXECUTE format('CREATE POLICY "Active users can read" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Active users can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Active users can update" ON public.%I FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user())', t);
    END IF;
  END LOOP;

  -- Optional pipe_stock_godown table (if Migration 006/008 is installed)
  IF to_regclass('public.pipe_stock_godown') IS NOT NULL THEN
    ALTER TABLE public.pipe_stock_godown ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.pipe_stock_godown FROM PUBLIC, anon;
    DROP POLICY IF EXISTS "Authenticated users can read all" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Authenticated users can insert" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Authenticated users can update" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Active users can read" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Active users can insert" ON public.pipe_stock_godown;
    DROP POLICY IF EXISTS "Active users can update" ON public.pipe_stock_godown;
    CREATE POLICY "Active users can read" ON public.pipe_stock_godown FOR SELECT TO authenticated USING (public.is_active_user());
    CREATE POLICY "Active users can insert" ON public.pipe_stock_godown FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
    CREATE POLICY "Active users can update" ON public.pipe_stock_godown FOR UPDATE TO authenticated USING (public.is_active_user()) WITH CHECK (public.is_active_user());
  END IF;

  -- 5B. Catalog tables: Active users read; Admin or Manager can insert/update
  FOREACH t IN ARRAY ARRAY['pipe_categories', 'pipe_types', 'expense_categories'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can read" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admin or manager can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admin or manager can update" ON public.%I', t);

      EXECUTE format('CREATE POLICY "Active users can read" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Admin or manager can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_admin_or_manager())', t);
      EXECUTE format('CREATE POLICY "Admin or manager can update" ON public.%I FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager())', t);
    END IF;
  END LOOP;

  -- 5C. Append-only pipe_transactions ledger: Active users read & insert; no direct client update/delete
  IF to_regclass('public.pipe_transactions') IS NOT NULL THEN
    ALTER TABLE public.pipe_transactions ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.pipe_transactions FROM PUBLIC, anon;
    DROP POLICY IF EXISTS "Authenticated users can read all" ON public.pipe_transactions;
    DROP POLICY IF EXISTS "Authenticated users can insert" ON public.pipe_transactions;
    DROP POLICY IF EXISTS "Active users can read" ON public.pipe_transactions;
    DROP POLICY IF EXISTS "Active users can insert" ON public.pipe_transactions;
    CREATE POLICY "Active users can read" ON public.pipe_transactions FOR SELECT TO authenticated USING (public.is_active_user());
    CREATE POLICY "Active users can insert" ON public.pipe_transactions FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
  END IF;

  -- 5D. Financial tables: Active users read & insert; Admin/Manager update; strictly Admin hard-deletes
  FOREACH t IN ARRAY financial_edit_tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can read all" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Authenticated users can delete" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can read" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Active users can insert" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admin or manager can update" ON public.%I', t);
      EXECUTE format('DROP POLICY IF EXISTS "Admins can delete" ON public.%I', t);

      EXECUTE format('CREATE POLICY "Active users can read" ON public.%I FOR SELECT TO authenticated USING (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Active users can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_active_user())', t);
      EXECUTE format('CREATE POLICY "Admin or manager can update" ON public.%I FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager())', t);
    END IF;
  END LOOP;

  -- Explicit Admin-only DELETE on payments & expenses
  CREATE POLICY "Admins can delete" ON public.payments FOR DELETE TO authenticated USING (public.is_admin());
  CREATE POLICY "Admins can delete" ON public.expenses FOR DELETE TO authenticated USING (public.is_admin());

  -- Fuel entries (preserves soft-delete SELECT filter)
  ALTER TABLE public.fuel_entries ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.fuel_entries FROM PUBLIC, anon;
  DROP POLICY IF EXISTS "Authenticated users can read all" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Authenticated users can insert" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Authenticated users can update" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Active users can read" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Active users can insert" ON public.fuel_entries;
  DROP POLICY IF EXISTS "Admin or manager can update" ON public.fuel_entries;
  CREATE POLICY "Active users can read" ON public.fuel_entries FOR SELECT TO authenticated USING (public.is_active_user() AND COALESCE(is_deleted, FALSE) = FALSE);
  CREATE POLICY "Active users can insert" ON public.fuel_entries FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
  CREATE POLICY "Admin or manager can update" ON public.fuel_entries FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager());

  -- Optional vehicle_owner_payments table (Migration 002)
  IF to_regclass('public.vehicle_owner_payments') IS NOT NULL THEN
    ALTER TABLE public.vehicle_owner_payments ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.vehicle_owner_payments FROM PUBLIC, anon;
    DROP POLICY IF EXISTS "Authenticated users can read all" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Authenticated users can insert" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Authenticated users can update" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Authenticated users can delete" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Active users can read" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Active users can insert" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Admin or manager can update" ON public.vehicle_owner_payments;
    DROP POLICY IF EXISTS "Admins can delete" ON public.vehicle_owner_payments;
    CREATE POLICY "Active users can read" ON public.vehicle_owner_payments FOR SELECT TO authenticated USING (public.is_active_user());
    CREATE POLICY "Active users can insert" ON public.vehicle_owner_payments FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
    CREATE POLICY "Admin or manager can update" ON public.vehicle_owner_payments FOR UPDATE TO authenticated USING (public.is_admin_or_manager()) WITH CHECK (public.is_admin_or_manager());
    CREATE POLICY "Admins can delete" ON public.vehicle_owner_payments FOR DELETE TO authenticated USING (public.is_admin());
  END IF;
END $$;

-- ── 6. Tamper-Proof `created_by` Attribution & Immutable Financial Audit Log ──
CREATE OR REPLACE FUNCTION public.enforce_created_by_uid()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid()) THEN
      NEW.created_by := auth.uid();
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.created_by := OLD.created_by;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['borewell_jobs', 'invoices', 'payments', 'fuel_entries', 'fuel_supplier_payments', 'expenses', 'pipe_transactions'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_enforce_created_by ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_enforce_created_by BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_created_by_uid()', t);
    END IF;
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS public.financial_audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name  TEXT NOT NULL,
  record_id   UUID,
  action      TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  old_data    JSONB,
  new_data    JSONB,
  actor_id    UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fin_audit_table_record ON public.financial_audit_logs (table_name, record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_audit_actor ON public.financial_audit_logs (actor_id, created_at DESC);

ALTER TABLE public.financial_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.financial_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.financial_audit_logs TO authenticated;

DROP POLICY IF EXISTS "Admins can read financial audit logs" ON public.financial_audit_logs;
CREATE POLICY "Admins can read financial audit logs"
  ON public.financial_audit_logs FOR SELECT TO authenticated
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.log_financial_audit_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.financial_audit_logs (table_name, record_id, action, old_data, new_data, actor_id)
    VALUES (TG_TABLE_NAME, NEW.id, 'INSERT', NULL, to_jsonb(NEW), auth.uid());
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
      INSERT INTO public.financial_audit_logs (table_name, record_id, action, old_data, new_data, actor_id)
      VALUES (TG_TABLE_NAME, NEW.id, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), auth.uid());
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.financial_audit_logs (table_name, record_id, action, old_data, new_data, actor_id)
    VALUES (TG_TABLE_NAME, OLD.id, 'DELETE', to_jsonb(OLD), NULL, auth.uid());
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoices', 'payments', 'expenses', 'fuel_entries', 'fuel_supplier_payments', 'vehicle_owner_payments'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_financial_audit_log ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_financial_audit_log AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.log_financial_audit_event()', t);
    END IF;
  END LOOP;
END $$;

-- ── 7. Non-Destructive Financial Constraints & Legacy RPC Lockdown ────────────
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_non_negative_amounts_check;
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_non_negative_amounts_check
  CHECK (
    basic_amount >= 0
    AND COALESCE(additional_total, 0) >= 0
    AND COALESCE(discount, 0) >= 0
    AND final_amount >= 0
    AND COALESCE(discount, 0) <= basic_amount + COALESCE(additional_total, 0)
  ) NOT VALID;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'transfer_pipes'
  ) THEN
    REVOKE ALL ON FUNCTION public.transfer_pipes(UUID, UUID, UUID, INTEGER, UUID, TEXT) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.transfer_pipes(UUID, UUID, UUID, INTEGER, UUID, TEXT) TO authenticated;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

SELECT 'migration_009_security_hardening_applied' AS status,
       (SELECT COUNT(*) FROM public.user_profiles WHERE role = 'admin' AND is_active = TRUE) AS active_admins;
