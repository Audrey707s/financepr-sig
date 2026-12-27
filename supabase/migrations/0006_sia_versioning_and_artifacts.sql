-- FinancePR Migration 0006 — SIA Planning Blueprint v1.0
-- Immutable Scenario Versions, Atomic Final RKAP Pointer, Actual Import Evidence & Funding Policy Metadata
-- Target Supabase Project: financepr-sig

-- 1. Extend fiscal_scenarios with funding policy & revision metadata (optimistic locking + D03/D07)
ALTER TABLE public.fiscal_scenarios
  ADD COLUMN IF NOT EXISTS entity_code TEXT NOT NULL DEFAULT 'SIA',
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS funding_policy JSONB NOT NULL DEFAULT '{"autoProposeShl": true, "minCashRupiah": 0, "drawIncrementRupiah": 500000000}'::jsonb,
  ADD COLUMN IF NOT EXISTS data_coverage TEXT NOT NULL DEFAULT 'FULL' CHECK (data_coverage IN ('FULL', 'PARTIAL_LR_ONLY'));

-- 2. Extend loan_facilities with facility limit & rate segment support (D03/D04)
ALTER TABLE public.loan_facilities
  ADD COLUMN IF NOT EXISTS limit_amount NUMERIC(28, 2),
  ADD COLUMN IF NOT EXISTS monthly_extra_fees JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Immutable Actual Imports Registry (D02 / FR-03 / FR-04: SHA-256 dedupe + YTD/MOVEMENT audit)
CREATE TABLE IF NOT EXISTS public.actual_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_code TEXT NOT NULL DEFAULT 'SIA',
  scenario_id UUID REFERENCES public.fiscal_scenarios(id) ON DELETE SET NULL,
  dataset_type TEXT NOT NULL DEFAULT 'GL_MOVEMENT' CHECK (dataset_type IN ('GL_MOVEMENT', 'TB_CLOSING', 'CF_MOVEMENT', 'BUDGET')),
  input_mode TEXT NOT NULL DEFAULT 'MOVEMENT' CHECK (input_mode IN ('MOVEMENT', 'YTD', 'BALANCE')),
  unit TEXT NOT NULL DEFAULT 'IDR' CHECK (unit IN ('IDR', 'THOUSAND', 'MILLION')),
  fiscal_year INTEGER NOT NULL,
  cutoff_month INTEGER NOT NULL CHECK (cutoff_month BETWEEN 1 AND 12),
  file_name TEXT NOT NULL,
  file_sha256 TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  row_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('VALIDATING', 'NEEDS_REVIEW', 'REJECTED', 'PUBLISHED', 'SUPERSEDED')),
  corrected_from_id UUID REFERENCES public.actual_imports(id) ON DELETE SET NULL,
  diff_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL DEFAULT 'System',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_actual_imports_entity_hash
  ON public.actual_imports(entity_code, dataset_type, fiscal_year, file_sha256);

CREATE INDEX IF NOT EXISTS idx_actual_imports_scenario_created
  ON public.actual_imports(scenario_id, created_at DESC);

ALTER TABLE public.actual_imports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "actual_imports_select" ON public.actual_imports;
CREATE POLICY "actual_imports_select" ON public.actual_imports
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "actual_imports_insert" ON public.actual_imports;
CREATE POLICY "actual_imports_insert" ON public.actual_imports
  FOR INSERT TO authenticated
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'));

GRANT SELECT, INSERT ON public.actual_imports TO authenticated;
GRANT ALL ON public.actual_imports TO service_role;

-- 4. Immutable Processed Scenario Versions & Live-Formula Workbook Artifacts (D07/D08/FR-16/FR-17)
CREATE TABLE IF NOT EXISTS public.scenario_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_code TEXT NOT NULL DEFAULT 'SIA',
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  scenario_type public.scenario_type NOT NULL,
  fiscal_year INTEGER NOT NULL,
  cutoff_month INTEGER NOT NULL CHECK (cutoff_month BETWEEN 1 AND 12),
  version_number INTEGER NOT NULL DEFAULT 1,
  version_code TEXT NOT NULL,
  label TEXT NOT NULL,
  parent_version_id UUID REFERENCES public.scenario_versions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'PROCESSED' CHECK (status IN ('PROCESSED', 'FINAL', 'SUPERSEDED')),
  data_coverage TEXT NOT NULL DEFAULT 'FULL' CHECK (data_coverage IN ('FULL', 'PARTIAL_LR_ONLY')),
  input_hash TEXT NOT NULL,
  engine_version TEXT NOT NULL DEFAULT '2.0.0-blueprint',
  snapshot_payload JSONB NOT NULL,
  report_summary JSONB NOT NULL,
  reconciliation_issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  artifact_file_name TEXT,
  artifact_storage_path TEXT,
  artifact_sha256 TEXT,
  artifact_size_bytes BIGINT,
  formula_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL DEFAULT 'System',
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entity_code, version_code)
);

CREATE INDEX IF NOT EXISTS idx_scenario_versions_lookup
  ON public.scenario_versions(entity_code, fiscal_year DESC, scenario_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_scenario_versions_scenario
  ON public.scenario_versions(scenario_id, version_number DESC);

ALTER TABLE public.scenario_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "scenario_versions_select" ON public.scenario_versions;
CREATE POLICY "scenario_versions_select" ON public.scenario_versions
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "scenario_versions_insert" ON public.scenario_versions;
CREATE POLICY "scenario_versions_insert" ON public.scenario_versions
  FOR INSERT TO authenticated
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'));

DROP POLICY IF EXISTS "scenario_versions_update_status" ON public.scenario_versions;
CREATE POLICY "scenario_versions_update_status" ON public.scenario_versions
  FOR UPDATE TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'));

GRANT SELECT, INSERT, UPDATE ON public.scenario_versions TO authenticated;
GRANT ALL ON public.scenario_versions TO service_role;

-- 5. Atomic Final Pointer (D07/FR-18: exact ONE active FINAL version per entity + year + type)
CREATE TABLE IF NOT EXISTS public.final_scenario_pointers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_code TEXT NOT NULL DEFAULT 'SIA',
  fiscal_year INTEGER NOT NULL,
  scenario_type public.scenario_type NOT NULL,
  active_version_id UUID NOT NULL REFERENCES public.scenario_versions(id) ON DELETE RESTRICT,
  previous_version_id UUID REFERENCES public.scenario_versions(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by_name TEXT NOT NULL,
  reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (entity_code, fiscal_year, scenario_type)
);

ALTER TABLE public.final_scenario_pointers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "final_pointers_select" ON public.final_scenario_pointers;
CREATE POLICY "final_pointers_select" ON public.final_scenario_pointers
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "final_pointers_write" ON public.final_scenario_pointers;
CREATE POLICY "final_pointers_write" ON public.final_scenario_pointers
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'));

GRANT SELECT, INSERT, UPDATE ON public.final_scenario_pointers TO authenticated;
GRANT ALL ON public.final_scenario_pointers TO service_role;

-- 6. Guard trigger preventing mutation of immutable snapshot_payload / artifact_sha256 on scenario_versions
CREATE OR REPLACE FUNCTION public.guard_immutable_version_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.snapshot_payload IS DISTINCT FROM OLD.snapshot_payload
     OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
     OR NEW.artifact_sha256 IS DISTINCT FROM OLD.artifact_sha256
     OR NEW.artifact_storage_path IS DISTINCT FROM OLD.artifact_storage_path THEN
    RAISE EXCEPTION 'Snapshot versi yang sudah diproses bersifat immutable. Buat versi baru atau fork draft.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_immutable_version_snapshot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_immutable_version_snapshot ON public.scenario_versions;
CREATE TRIGGER trg_guard_immutable_version_snapshot
  BEFORE UPDATE ON public.scenario_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_immutable_version_snapshot();
