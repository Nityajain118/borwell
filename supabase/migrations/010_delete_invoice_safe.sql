-- ============================================================
-- MIGRATION 010: ADMIN-ONLY SAFE CASCADING INVOICE DELETION
-- ============================================================
-- Purpose:
--   Allows an active Administrator to permanently delete an
--   accidentally created invoice cleanly from everywhere in one
--   atomic PostgreSQL transaction:
--     1. Verifies caller is an active Admin (`public.is_admin()`).
--     2. Restores any vehicle pipe stock automatically deducted
--        for that specific invoice (and removes the matching
--        job_pipe_usage entry).
--     3. Deletes linked invoice payments (triggering immutable
--        `financial_audit_logs` DELETE entries).
--     4. Deletes `invoice_charges` and the `invoices` row
--        (triggering immutable `financial_audit_logs` DELETE entry).
--     5. Automatically syncs `borewell_jobs.status` back to
--        'completed' (if no other invoices remain for that job)
--        or to the status of any remaining invoice(s).
--
-- Safe & idempotent: run once in Supabase Dashboard -> SQL Editor.
-- ============================================================

BEGIN;

-- 1. Admin-only DELETE RLS policies on invoices & invoice_charges
DROP POLICY IF EXISTS "Admins can delete" ON public.invoices;
CREATE POLICY "Admins can delete"
  ON public.invoices FOR DELETE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete" ON public.invoice_charges;
CREATE POLICY "Admins can delete"
  ON public.invoice_charges FOR DELETE TO authenticated
  USING (public.is_admin());

-- 2. Atomic Admin-only invoice deletion RPC
CREATE OR REPLACE FUNCTION public.delete_invoice_safe(p_invoice_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid              UUID;
  v_inv              RECORD;
  v_pt               RECORD;
  v_restore_note     TEXT;
  v_deleted_payments INTEGER := 0;
  v_restored_pipes   INTEGER := 0;
  v_rem_total        INTEGER := 0;
  v_rem_paid         INTEGER := 0;
  v_rem_any_paid     INTEGER := 0;
  v_next_job_status  TEXT    := NULL;
BEGIN
  -- Strictly require an active Admin user
  v_uid := auth.uid();
  IF v_uid IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator privileges are required to delete an invoice.'
      USING ERRCODE = '42501';
  END IF;

  IF p_invoice_id IS NULL THEN
    RAISE EXCEPTION 'Invoice ID is required.' USING ERRCODE = '22023';
  END IF;

  -- Lock invoice row to prevent concurrent modifications
  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Restore any vehicle pipe stock automatically deducted for THIS invoice
  v_restore_note := 'Restored from deleted Invoice ' || COALESCE(v_inv.invoice_number, v_inv.id::TEXT);
  IF NOT EXISTS (
    SELECT 1 FROM public.pipe_transactions
    WHERE reference_note = v_restore_note
    LIMIT 1
  ) THEN
    FOR v_pt IN
      SELECT pipe_type_id, source_vehicle_id, ABS(quantity) AS qty
      FROM public.pipe_transactions
      WHERE source_vehicle_id IS NOT NULL
        AND quantity < 0
        AND reference_note IN (
          'Used on Invoice ' || COALESCE(v_inv.invoice_number, ''),
          'Used on Invoice ' || v_inv.id::TEXT
        )
    LOOP
      INSERT INTO public.pipe_stock_vehicle (vehicle_id, pipe_type_id, current_qty, updated_at)
      VALUES (v_pt.source_vehicle_id, v_pt.pipe_type_id, v_pt.qty, NOW())
      ON CONFLICT (vehicle_id, pipe_type_id)
      DO UPDATE SET
        current_qty = public.pipe_stock_vehicle.current_qty + EXCLUDED.current_qty,
        updated_at  = NOW();

      INSERT INTO public.pipe_transactions (
        pipe_type_id, txn_type, quantity, unit, txn_date,
        dest_location, dest_vehicle_id, job_id, reference_note, created_by
      )
      VALUES (
        v_pt.pipe_type_id, 'return_from_job', v_pt.qty, 'FM', CURRENT_DATE,
        'vehicle', v_pt.source_vehicle_id, v_inv.job_id, v_restore_note, v_uid
      );

      IF v_inv.job_id IS NOT NULL THEN
        DELETE FROM public.job_pipe_usage
        WHERE ctid IN (
          SELECT ctid
          FROM public.job_pipe_usage
          WHERE job_id = v_inv.job_id
            AND pipe_type_id = v_pt.pipe_type_id
            AND quantity_used = v_pt.qty
          ORDER BY created_at DESC
          LIMIT 1
        );
      END IF;

      IF to_regproc('public._pipe_sync_master(uuid)') IS NOT NULL THEN
        PERFORM public._pipe_sync_master(v_pt.pipe_type_id);
      END IF;

      v_restored_pipes := v_restored_pipes + 1;
    END LOOP;
  END IF;

  -- Delete linked payments (logs immutable DELETE rows in financial_audit_logs)
  DELETE FROM public.payments WHERE invoice_id = p_invoice_id;
  GET DIAGNOSTICS v_deleted_payments = ROW_COUNT;

  -- Delete invoice charges & invoice row (logs immutable DELETE row in financial_audit_logs)
  DELETE FROM public.invoice_charges WHERE invoice_id = p_invoice_id;
  DELETE FROM public.invoices WHERE id = p_invoice_id;

  -- Reconcile parent borewell_jobs status based on remaining invoices (if any)
  IF v_inv.job_id IS NOT NULL THEN
    SELECT
      COUNT(*),
      COUNT(*) FILTER (WHERE status = 'paid'),
      COUNT(*) FILTER (WHERE status IN ('partial', 'paid'))
    INTO v_rem_total, v_rem_paid, v_rem_any_paid
    FROM public.invoices
    WHERE job_id = v_inv.job_id;

    IF v_rem_total = 0 THEN
      v_next_job_status := 'completed';
    ELSIF v_rem_paid = v_rem_total THEN
      v_next_job_status := 'fully_paid';
    ELSIF v_rem_any_paid > 0 THEN
      v_next_job_status := 'partially_paid';
    ELSE
      v_next_job_status := 'invoice_generated';
    END IF;

    UPDATE public.borewell_jobs
    SET status = v_next_job_status, updated_at = NOW()
    WHERE id = v_inv.job_id
      AND status IN ('invoice_generated', 'partially_paid', 'fully_paid');
  END IF;

  RETURN jsonb_build_object(
    'deleted',                TRUE,
    'invoice_id',             v_inv.id,
    'invoice_number',         v_inv.invoice_number,
    'job_id',                 v_inv.job_id,
    'customer_id',            v_inv.customer_id,
    'vehicle_id',             v_inv.vehicle_id,
    'deleted_payments_count', v_deleted_payments,
    'restored_pipes_count',   v_restored_pipes,
    'job_status',             v_next_job_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_invoice_safe(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_invoice_safe(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

SELECT 'migration_010_delete_invoice_safe_applied' AS status;

COMMIT;
