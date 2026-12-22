-- FinancePR Versi R.02 — Explicit Table & Function Grants for PostgREST Roles
-- Ensures authenticated & service_role have SQL privileges (RLS still enforces all RBAC & FINAL lock rules).

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.current_user_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_scenario_draft(UUID) TO authenticated, service_role;
