-- FinancePR Versi R.02 — Initial Schema & Row Level Security
-- Target Supabase Project: financepr-sig
-- All monetary amounts are stored in full Rupiah (NUMERIC(20,4)).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. ENUMS & PRIVATE AUTH HELPERS
-- ============================================================================
CREATE TYPE public.user_role AS ENUM ('SPECTATOR', 'ACCOUNTING', 'ADMIN');
CREATE TYPE public.scenario_type AS ENUM ('PROGNOSA', 'RKAP');
CREATE TYPE public.scenario_status AS ENUM ('DRAFT', 'FINAL');
CREATE TYPE public.statement_type AS ENUM ('PL', 'CF', 'NERACA');
CREATE TYPE public.coa_statement_type AS ENUM ('PL', 'NERACA');
CREATE TYPE public.normal_balance_type AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE public.line_section_type AS ENUM ('PL_ROUTINE', 'PL_NON_ROUTINE', 'CASH_OUT');
CREATE TYPE public.projection_method_type AS ENUM (
  'ACTUAL_PLUS_SPLIT',
  'FOLLOW_LAST_MONTH',
  'FACTOR_MULTIPLIER',
  'MANUAL',
  'MODULE'
);
CREATE TYPE public.monthly_value_type AS ENUM ('ACTUAL', 'PROJECTION', 'MANUAL');

-- ============================================================================
-- 2. TABLES (Per Blueprint R.02 ERD)
-- ============================================================================

-- 2.1 profiles
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role public.user_role NOT NULL DEFAULT 'SPECTATOR',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.2 coa_accounts (8-digit GL accounts)
CREATE TABLE public.coa_accounts (
  account_code CHAR(8) PRIMARY KEY CHECK (account_code ~ '^[0-9]{8}$'),
  account_name TEXT NOT NULL,
  statement_type public.coa_statement_type NOT NULL,
  report_line TEXT,
  normal_balance public.normal_balance_type NOT NULL DEFAULT 'DEBIT',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.3 fiscal_scenarios
CREATE TABLE public.fiscal_scenarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  year INTEGER NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  type public.scenario_type NOT NULL,
  cutoff_month INTEGER NOT NULL DEFAULT 8 CHECK (cutoff_month BETWEEN 1 AND 12),
  with_shl BOOLEAN NOT NULL DEFAULT FALSE,
  status public.scenario_status NOT NULL DEFAULT 'DRAFT',
  base_scenario_id UUID REFERENCES public.fiscal_scenarios(id) ON DELETE SET NULL,
  assumption_version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  finalized_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  finalized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_fiscal_scenarios_year_type ON public.fiscal_scenarios(year, type);
CREATE INDEX idx_fiscal_scenarios_base ON public.fiscal_scenarios(base_scenario_id);

-- 2.4 opening_balances (full Rupiah)
CREATE TABLE public.opening_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  account_code CHAR(8) NOT NULL REFERENCES public.coa_accounts(account_code) ON DELETE RESTRICT,
  amount NUMERIC(20, 4) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scenario_id, account_code)
);

CREATE INDEX idx_opening_balances_scenario ON public.opening_balances(scenario_id);

-- 2.5 line_items
CREATE TABLE public.line_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  section public.line_section_type NOT NULL,
  category TEXT NOT NULL,
  sub_category TEXT,
  lr_category TEXT,
  item_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  annual_budget NUMERIC(20, 4) NOT NULL DEFAULT 0,
  prior_year_amount NUMERIC(20, 4) NOT NULL DEFAULT 0,
  projection_method public.projection_method_type NOT NULL DEFAULT 'MANUAL',
  projection_factor NUMERIC(10, 6) NOT NULL DEFAULT 1.000000,
  rounding_digits INTEGER NOT NULL DEFAULT -4,
  cash_lag_months INTEGER NOT NULL DEFAULT 0 CHECK (cash_lag_months BETWEEN 0 AND 12),
  debit_account CHAR(8) REFERENCES public.coa_accounts(account_code) ON DELETE SET NULL,
  credit_account CHAR(8) REFERENCES public.coa_accounts(account_code) ON DELETE SET NULL,
  cf_category TEXT,
  module_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_line_items_scenario ON public.line_items(scenario_id, section, sort_order);

-- 2.6 monthly_values (full Rupiah)
CREATE TABLE public.monthly_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  line_item_id UUID NOT NULL REFERENCES public.line_items(id) ON DELETE CASCADE,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  value_type public.monthly_value_type NOT NULL DEFAULT 'PROJECTION',
  amount NUMERIC(20, 4) NOT NULL DEFAULT 0,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (line_item_id, month)
);

CREATE INDEX idx_monthly_values_line_item ON public.monthly_values(line_item_id, month);

-- 2.7 assumptions
CREATE TABLE public.assumptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT,
  value NUMERIC(20, 6) NOT NULL,
  unit TEXT NOT NULL DEFAULT 'IDR',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scenario_id, key, version)
);

CREATE INDEX idx_assumptions_scenario ON public.assumptions(scenario_id, version DESC);

-- 2.8 loan_facilities
CREATE TABLE public.loan_facilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  facility_name TEXT NOT NULL,
  contract_no TEXT,
  facility_type TEXT NOT NULL DEFAULT 'SHL' CHECK (facility_type IN ('SHL', 'NP')),
  is_existing BOOLEAN NOT NULL DEFAULT TRUE,
  principal NUMERIC(20, 4) NOT NULL DEFAULT 0,
  annual_rate NUMERIC(10, 6) NOT NULL DEFAULT 0.064400,
  day_basis INTEGER NOT NULL DEFAULT 360 CHECK (day_basis = 360),
  start_date DATE,
  end_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_loan_facilities_scenario ON public.loan_facilities(scenario_id);

-- 2.9 loan_drawdowns
CREATE TABLE public.loan_drawdowns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  facility_id UUID NOT NULL REFERENCES public.loan_facilities(id) ON DELETE CASCADE,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  amount NUMERIC(20, 4) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scenario_id, facility_id, month)
);

CREATE INDEX idx_loan_drawdowns_scenario ON public.loan_drawdowns(scenario_id, month);

-- 2.10 payroll_groups
CREATE TABLE public.payroll_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  group_name TEXT NOT NULL CHECK (group_name IN ('PENGURUS', 'KARYAWAN', 'MARKETING', 'KEAMANAN')),
  role_name TEXT NOT NULL,
  base_salary NUMERIC(20, 4) NOT NULL DEFAULT 0,
  allowance NUMERIC(20, 4) NOT NULL DEFAULT 0,
  ptkp NUMERIC(20, 4) NOT NULL DEFAULT 63000000,
  tax_rate NUMERIC(10, 6) NOT NULL DEFAULT 0.050000,
  months_per_year INTEGER NOT NULL DEFAULT 12 CHECK (months_per_year IN (12, 13)),
  thr_multiplier NUMERIC(6, 2) NOT NULL DEFAULT 1.00,
  jamsostek_rate NUMERIC(10, 6) NOT NULL DEFAULT 0.060000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payroll_groups_scenario ON public.payroll_groups(scenario_id);

-- 2.11 asset_modules (Amortisasi, Quarry Infra, Jamrek, Capex, Dampak SHL)
CREATE TABLE public.asset_modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  module_type TEXT NOT NULL CHECK (
    module_type IN ('AMORTISASI_SERTIFIKAT', 'PENYUSUTAN_IUP', 'QUARRY_INFRA', 'JAMREK', 'CAPEX', 'DAMPAK_SHL')
  ),
  commodity TEXT,
  item_name TEXT NOT NULL,
  amount NUMERIC(20, 4) NOT NULL DEFAULT 0,
  economic_impact NUMERIC(20, 4) NOT NULL DEFAULT 0,
  useful_life_months INTEGER NOT NULL DEFAULT 0,
  percentage NUMERIC(10, 6) NOT NULL DEFAULT 0,
  schedule JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_asset_modules_scenario ON public.asset_modules(scenario_id, module_type);

-- 2.12 calculated_statements
CREATE TABLE public.calculated_statements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  statement_type public.statement_type NOT NULL,
  assumption_version INTEGER NOT NULL DEFAULT 1,
  payload JSONB NOT NULL,
  balance_diff NUMERIC(20, 4) NOT NULL DEFAULT 0,
  unmapped_accounts_count INTEGER NOT NULL DEFAULT 0,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scenario_id, statement_type)
);

CREATE INDEX idx_calculated_statements_scenario ON public.calculated_statements(scenario_id);

-- 2.13 audit_logs
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name TEXT,
  action TEXT NOT NULL,
  object TEXT NOT NULL,
  old_value JSONB,
  new_value JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

-- 2.14 export_logs
CREATE TABLE public.export_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario_id UUID NOT NULL REFERENCES public.fiscal_scenarios(id) ON DELETE CASCADE,
  export_type public.scenario_type NOT NULL,
  file_name TEXT NOT NULL,
  storage_path TEXT,
  sheets_included TEXT[] NOT NULL DEFAULT ARRAY['PL', 'CF', 'NERACA'],
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_export_logs_created_at ON public.export_logs(created_at DESC);

-- ============================================================================
-- 3. PRIVATE HELPER FUNCTIONS (Unexposed Schema for Safe RLS)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE),
    'SPECTATOR'::public.user_role
  );
$$;

CREATE OR REPLACE FUNCTION private.is_scenario_draft(target_scenario_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.fiscal_scenarios
    WHERE id = target_scenario_id AND status = 'DRAFT'
  );
$$;

-- Trigger to auto-create profile with default SPECTATOR role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, role, is_active)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'name', split_part(NEW.email, '@', 1)),
    NEW.email,
    'SPECTATOR',
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coa_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opening_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_drawdowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calculated_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.export_logs ENABLE ROW LEVEL SECURITY;

-- profiles: Users can read own profile; Admin can read/update all profiles
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR private.current_user_role() = 'ADMIN');

CREATE POLICY "profiles_update_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (private.current_user_role() = 'ADMIN')
  WITH CHECK (private.current_user_role() = 'ADMIN');

-- coa_accounts: All authenticated can read; only Admin can insert/update/delete
CREATE POLICY "coa_select" ON public.coa_accounts
  FOR SELECT TO authenticated
  USING (TRUE);

CREATE POLICY "coa_admin_write" ON public.coa_accounts
  FOR ALL TO authenticated
  USING (private.current_user_role() = 'ADMIN')
  WITH CHECK (private.current_user_role() = 'ADMIN');

-- fiscal_scenarios:
-- Read: All authenticated
CREATE POLICY "scenarios_select" ON public.fiscal_scenarios
  FOR SELECT TO authenticated
  USING (TRUE);

-- Insert: Accounting or Admin (always starts as DRAFT)
CREATE POLICY "scenarios_insert" ON public.fiscal_scenarios
  FOR INSERT TO authenticated
  WITH CHECK (
    private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
    AND status = 'DRAFT'
  );

-- Update:
-- Accounting can update ONLY DRAFT scenarios (can transition DRAFT -> FINAL)
-- Admin can update DRAFT or FINAL scenarios (can unlock FINAL -> DRAFT)
CREATE POLICY "scenarios_update" ON public.fiscal_scenarios
  FOR UPDATE TO authenticated
  USING (
    (private.current_user_role() = 'ACCOUNTING' AND status = 'DRAFT')
    OR private.current_user_role() = 'ADMIN'
  )
  WITH CHECK (
    private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
  );

-- Delete: Accounting or Admin, ONLY when DRAFT
CREATE POLICY "scenarios_delete" ON public.fiscal_scenarios
  FOR DELETE TO authenticated
  USING (
    private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
    AND status = 'DRAFT'
  );

-- Helper macro pattern for scenario child tables:
-- Read: all authenticated
-- Write (INSERT/UPDATE/DELETE): Accounting or Admin AND parent scenario MUST be DRAFT

-- opening_balances
CREATE POLICY "opening_balances_select" ON public.opening_balances
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "opening_balances_write" ON public.opening_balances
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- line_items
CREATE POLICY "line_items_select" ON public.line_items
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "line_items_write" ON public.line_items
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- monthly_values
CREATE POLICY "monthly_values_select" ON public.monthly_values
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "monthly_values_write" ON public.monthly_values
  FOR ALL TO authenticated
  USING (
    private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
    AND EXISTS (
      SELECT 1 FROM public.line_items li
      WHERE li.id = line_item_id AND private.is_scenario_draft(li.scenario_id)
    )
  )
  WITH CHECK (
    private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
    AND EXISTS (
      SELECT 1 FROM public.line_items li
      WHERE li.id = line_item_id AND private.is_scenario_draft(li.scenario_id)
    )
  );

-- assumptions
CREATE POLICY "assumptions_select" ON public.assumptions
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "assumptions_write" ON public.assumptions
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- loan_facilities
CREATE POLICY "loan_facilities_select" ON public.loan_facilities
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "loan_facilities_write" ON public.loan_facilities
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- loan_drawdowns
CREATE POLICY "loan_drawdowns_select" ON public.loan_drawdowns
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "loan_drawdowns_write" ON public.loan_drawdowns
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- payroll_groups
CREATE POLICY "payroll_groups_select" ON public.payroll_groups
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "payroll_groups_write" ON public.payroll_groups
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- asset_modules
CREATE POLICY "asset_modules_select" ON public.asset_modules
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "asset_modules_write" ON public.asset_modules
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- calculated_statements
CREATE POLICY "calculated_statements_select" ON public.calculated_statements
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "calculated_statements_write" ON public.calculated_statements
  FOR ALL TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id))
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN') AND private.is_scenario_draft(scenario_id));

-- audit_logs: Admin can read; Accounting & Admin can insert (append-only)
CREATE POLICY "audit_logs_select_admin" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (private.current_user_role() = 'ADMIN');

CREATE POLICY "audit_logs_insert" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'));

-- export_logs: Accounting & Admin can read and insert (Spectator cannot export)
CREATE POLICY "export_logs_select" ON public.export_logs
  FOR SELECT TO authenticated
  USING (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'));

CREATE POLICY "export_logs_insert" ON public.export_logs
  FOR INSERT TO authenticated
  WITH CHECK (private.current_user_role() IN ('ACCOUNTING', 'ADMIN'));
