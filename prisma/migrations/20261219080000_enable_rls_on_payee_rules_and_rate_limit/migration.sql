-- PayeeRenameRule (20261216200000) and ApiRequestWindow (20261218100000)
-- shipped without the RLS block every other public table has (precedent:
-- 20261027120000_enable_rls_on_public_tables). Without it, Supabase's Data
-- API (PostgREST) lets the anon and authenticated roles reach both tables
-- with the public anon key. Prisma connects as the table owner and
-- bypasses RLS, so the app itself is unaffected; this only closes the
-- Data API, as for the other tables.
ALTER TABLE public."PayeeRenameRule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ApiRequestWindow" ENABLE ROW LEVEL SECURITY;

-- Same service-role-only policy as the other tables. Guarded so the
-- migration also applies on plain Postgres (e2e/CI), which has no
-- service_role, and re-runs cleanly if a policy already exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'PayeeRenameRule' AND policyname = 'service_role_all'
    ) THEN
      CREATE POLICY service_role_all ON public."PayeeRenameRule"
        TO service_role USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'ApiRequestWindow' AND policyname = 'service_role_all'
    ) THEN
      CREATE POLICY service_role_all ON public."ApiRequestWindow"
        TO service_role USING (true) WITH CHECK (true);
    END IF;
  END IF;
END;
$$;
