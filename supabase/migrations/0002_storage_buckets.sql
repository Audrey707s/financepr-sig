-- FinancePR Versi R.02 — Private Storage Buckets & RLS
-- Buckets 'imports' and 'exports' are strictly private (non-public).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'imports',
    'imports',
    FALSE,
    10485760,
    ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv']
  ),
  (
    'exports',
    'exports',
    FALSE,
    20971520,
    ARRAY['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
  )
ON CONFLICT (id) DO NOTHING;

-- Storage RLS: Accounting and Admin only (INSERT + SELECT + UPDATE for upsert support)
CREATE POLICY "financepr_storage_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('imports', 'exports')
    AND private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
  );

CREATE POLICY "financepr_storage_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('imports', 'exports')
    AND private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
  );

CREATE POLICY "financepr_storage_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('imports', 'exports')
    AND private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
  )
  WITH CHECK (
    bucket_id IN ('imports', 'exports')
    AND private.current_user_role() IN ('ACCOUNTING', 'ADMIN')
  );
