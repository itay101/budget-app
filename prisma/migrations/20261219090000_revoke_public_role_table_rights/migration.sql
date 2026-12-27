-- Take away the anon and authenticated roles' rights on the app's tables.
--
-- Supabase grants both roles every right on every table in `public` by
-- default, so the Data API (PostgREST) can reach them with the anon key
-- that ships to the browser. Row level security is what stopped it, and
-- one missed RLS block reopened a table (fixed in 20261219080000). The
-- app never uses the Data API: Prisma connects as the table owner, and
-- auth runs through Supabase Auth's own role. So the rights are revoked
-- outright, as a second wall behind RLS, for the tables, sequences and
-- functions that exist now and for those that later migrations create.
--
-- Guarded so it also applies on plain Postgres (e2e/CI), which has no
-- anon/authenticated roles.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
    END IF;
  END LOOP;
END;
$$;
