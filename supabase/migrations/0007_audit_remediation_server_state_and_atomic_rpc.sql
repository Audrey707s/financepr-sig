-- FinancePR Migration 0007 — Audit Remediation (G01, G02, G03, G09, G19, G20, G24)
-- Server-side per-scenario draft persistence, optimistic revision locking,
-- staged actual_imports with normalized rows, and single-transaction atomic finalization RPC.

-- 1. Extend fiscal_scenarios for server-side per-scenario draft state & authoritative lineage (G01, G07, G09)
ALTER TABLE public.fiscal_scenarios
  ADD COLUMN IF NOT EXISTS baseline_version_id UUID REFERENCES public.scenario_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS actual_snapshot_id UUID REFERENCES public.actual_imports(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS draft_payload JSONB,
  ADD COLUMN IF NOT EXISTS accepted_datasets JSONB NOT NULL DEFAULT '{"GL_MOVEMENT": false, "TB_CLOSING": false, "CF_MOVEMENT": false}'::jsonb;

-- 2. Extend actual_imports for staged raw storage, normalized rows, and atomic active pointer (G02, G03)
ALTER TABLE public.actual_imports
  ADD COLUMN IF NOT EXISTS raw_storage_path TEXT,
  ADD COLUMN IF NOT EXISTS normalized_rows JSONB,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS accepted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_actual_imports_active_lookup
  ON public.actual_imports(entity_code, fiscal_year, dataset_type, is_active)
  WHERE is_active = TRUE;

-- 3. Single-Transaction Atomic Finalization RPC with Advisory Lock (G20 / D07 / FR-18)
-- Callable ONLY by service_role (never publicly exposed to anon/authenticated).
CREATE OR REPLACE FUNCTION public.finalize_scenario_version_atomic(
  p_version_id UUID,
  p_actor_id UUID,
  p_actor_name TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.scenario_versions%ROWTYPE;
  v_prev_id UUID;
  v_blocker_count INTEGER;
  v_lock_key BIGINT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT * INTO v_target
  FROM public.scenario_versions
  WHERE id = p_version_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Versi tidak ditemukan.';
  END IF;

  -- Advisory transaction lock scoped by entity + year + scenario_type to serialize concurrent finalizes
  v_lock_key := hashtextextended(v_target.entity_code || ':' || v_target.fiscal_year::text || ':' || v_target.scenario_type::text, 0);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  IF v_target.data_coverage <> 'FULL' THEN
    RAISE EXCEPTION 'PARTIAL_ACTUAL_COVERAGE: Versi parsial tidak dapat ditetapkan sebagai Final.';
  END IF;

  IF v_target.artifact_sha256 IS NULL OR v_target.artifact_storage_path IS NULL THEN
    RAISE EXCEPTION 'ARTIFACT_MISSING: Versi belum memiliki artefak Excel terverifikasi.';
  END IF;

  SELECT COUNT(*) INTO v_blocker_count
  FROM jsonb_array_elements(COALESCE(v_target.reconciliation_issues, '[]'::jsonb)) AS elem
  WHERE elem ->> 'severity' = 'BLOCKER';

  IF v_blocker_count > 0 THEN
    RAISE EXCEPTION 'RECONCILIATION_BLOCKER: Masih terdapat % blocker rekonsiliasi.', v_blocker_count;
  END IF;

  SELECT active_version_id INTO v_prev_id
  FROM public.final_scenario_pointers
  WHERE entity_code = v_target.entity_code
    AND fiscal_year = v_target.fiscal_year
    AND scenario_type = v_target.scenario_type
  FOR UPDATE;

  IF v_prev_id = p_version_id THEN
    RETURN jsonb_build_object(
      'status', 'FINAL',
      'active_version_id', p_version_id,
      'superseded_version_id', NULL,
      'version_code', v_target.version_code,
      'idempotent', TRUE
    );
  END IF;

  IF v_prev_id IS NOT NULL THEN
    UPDATE public.scenario_versions
    SET status = 'SUPERSEDED'
    WHERE id = v_prev_id;
  END IF;

  UPDATE public.scenario_versions
  SET
    status = 'FINAL',
    approved_by = p_actor_id,
    approved_by_name = p_actor_name,
    approved_at = v_now
  WHERE id = p_version_id;

  INSERT INTO public.final_scenario_pointers (
    entity_code,
    fiscal_year,
    scenario_type,
    active_version_id,
    previous_version_id,
    approved_by,
    approved_by_name,
    reason,
    updated_at
  ) VALUES (
    v_target.entity_code,
    v_target.fiscal_year,
    v_target.scenario_type,
    p_version_id,
    v_prev_id,
    p_actor_id,
    p_actor_name,
    p_reason,
    v_now
  )
  ON CONFLICT (entity_code, fiscal_year, scenario_type) DO UPDATE
  SET
    previous_version_id = EXCLUDED.previous_version_id,
    active_version_id = EXCLUDED.active_version_id,
    approved_by = EXCLUDED.approved_by,
    approved_by_name = EXCLUDED.approved_by_name,
    reason = EXCLUDED.reason,
    updated_at = EXCLUDED.updated_at;

  INSERT INTO public.audit_logs (
    actor_id,
    actor_name,
    action,
    object,
    old_value,
    new_value,
    reason
  ) VALUES (
    p_actor_id,
    p_actor_name,
    'Tetapkan Versi Final (Atomik)',
    v_target.version_code,
    jsonb_build_object('previous_final_version_id', v_prev_id),
    jsonb_build_object('active_version_id', p_version_id, 'status', 'FINAL'),
    p_reason
  );

  RETURN jsonb_build_object(
    'status', 'FINAL',
    'active_version_id', p_version_id,
    'superseded_version_id', v_prev_id,
    'version_code', v_target.version_code,
    'idempotent', FALSE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_scenario_version_atomic(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_scenario_version_atomic(UUID, UUID, TEXT, TEXT) TO service_role;
