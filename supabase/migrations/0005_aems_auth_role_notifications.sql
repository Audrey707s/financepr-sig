-- FinancePR Migration 0005 — AEMS-Style Account Registration, Pending Approval, Hardened RLS & Role Email Notification Outbox
-- Target Supabase Project: financepr-sig

-- 1. Allow newly registered users to start with NULL role (Pending Admin Approval)
ALTER TABLE public.profiles
  ALTER COLUMN role DROP NOT NULL,
  ALTER COLUMN role DROP DEFAULT;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS role_assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS role_assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Backfill existing active profiles so existing Admin/users stay approved
UPDATE public.profiles
SET
  email_verified_at = COALESCE(email_verified_at, created_at),
  role_assigned_at = COALESCE(role_assigned_at, created_at)
WHERE role IS NOT NULL AND is_active = TRUE;

-- 2. Harden private.current_user_role() so pending/unapproved users return NULL (no financial data access)
CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
    AND is_active = TRUE
    AND role IS NOT NULL;
$$;

-- 3. Trigger: new signups start as PENDING (role = NULL) until Admin explicitly assigns a role
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, role, is_active, email_verified_at)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
      split_part(NEW.email, '@', 1)
    ),
    NEW.email,
    NULL,
    TRUE,
    NEW.email_confirmed_at
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = EXCLUDED.email,
    email_verified_at = COALESCE(public.profiles.email_verified_at, EXCLUDED.email_verified_at),
    updated_at = NOW();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Stamp email_verified_at when user completes email confirmation
CREATE OR REPLACE FUNCTION public.handle_auth_user_verified()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL AND (OLD.email_confirmed_at IS NULL OR NEW.email <> OLD.email) THEN
    INSERT INTO public.profiles (id, name, email, role, is_active, email_verified_at)
    VALUES (
      NEW.id,
      COALESCE(
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
        split_part(NEW.email, '@', 1)
      ),
      NEW.email,
      NULL,
      TRUE,
      NEW.email_confirmed_at
    )
    ON CONFLICT (id) DO UPDATE
    SET
      email = EXCLUDED.email,
      email_verified_at = COALESCE(public.profiles.email_verified_at, EXCLUDED.email_verified_at),
      updated_at = NOW();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_auth_user_verified() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_verified ON auth.users;
CREATE TRIGGER on_auth_user_verified
  AFTER UPDATE OF email, email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_verified();

-- 4. Guard: prevent demoting/deactivating the last active ADMIN
CREATE OR REPLACE FUNCTION public.guard_last_active_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  remaining_admins INTEGER;
BEGIN
  IF OLD.role = 'ADMIN' AND OLD.is_active = TRUE
     AND (NEW.role IS DISTINCT FROM 'ADMIN' OR NEW.is_active = FALSE) THEN
    SELECT COUNT(*) INTO remaining_admins
    FROM public.profiles
    WHERE role = 'ADMIN' AND is_active = TRUE AND id <> OLD.id;

    IF remaining_admins = 0 THEN
      RAISE EXCEPTION 'Tidak dapat mengubah atau menonaktifkan Admin aktif terakhir.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_last_active_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_last_active_admin ON public.profiles;
CREATE TRIGGER trg_guard_last_active_admin
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_last_active_admin();

-- 5. Transactional Email Notification Outbox (AEMS pattern)
CREATE TABLE IF NOT EXISTS public.account_notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  assigned_role public.user_role NOT NULL,
  assigned_by_name TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'CANCELLED')),
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_profile_created
  ON public.account_notification_outbox(profile_id, created_at DESC);

ALTER TABLE public.account_notification_outbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "outbox_admin_all" ON public.account_notification_outbox;
CREATE POLICY "outbox_admin_all" ON public.account_notification_outbox
  FOR ALL TO authenticated
  USING (private.current_user_role() = 'ADMIN')
  WITH CHECK (private.current_user_role() = 'ADMIN');

GRANT SELECT, INSERT, UPDATE ON public.account_notification_outbox TO authenticated;
GRANT ALL ON public.account_notification_outbox TO service_role;

-- 6. Tighten ALL financial read RLS policies so PENDING (role IS NULL) or inactive users cannot query data
DROP POLICY IF EXISTS "coa_select" ON public.coa_accounts;
CREATE POLICY "coa_select" ON public.coa_accounts
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "scenarios_select" ON public.fiscal_scenarios;
CREATE POLICY "scenarios_select" ON public.fiscal_scenarios
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "line_items_select" ON public.line_items;
CREATE POLICY "line_items_select" ON public.line_items
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "monthly_values_select" ON public.monthly_values;
CREATE POLICY "monthly_values_select" ON public.monthly_values
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "assumptions_select" ON public.assumptions;
CREATE POLICY "assumptions_select" ON public.assumptions
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "loan_facilities_select" ON public.loan_facilities;
CREATE POLICY "loan_facilities_select" ON public.loan_facilities
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "loan_drawdowns_select" ON public.loan_drawdowns;
CREATE POLICY "loan_drawdowns_select" ON public.loan_drawdowns
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "payroll_groups_select" ON public.payroll_groups;
CREATE POLICY "payroll_groups_select" ON public.payroll_groups
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "asset_modules_select" ON public.asset_modules;
CREATE POLICY "asset_modules_select" ON public.asset_modules
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "opening_balances_select" ON public.opening_balances;
CREATE POLICY "opening_balances_select" ON public.opening_balances
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "calculated_statements_select" ON public.calculated_statements;
CREATE POLICY "calculated_statements_select" ON public.calculated_statements
  FOR SELECT TO authenticated
  USING (private.current_user_role() IS NOT NULL);
