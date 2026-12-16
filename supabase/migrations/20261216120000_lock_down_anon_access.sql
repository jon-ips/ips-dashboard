-- ============================================================================
-- Lock down anon access  --  signed-in users only, plus a narrow stevedore path
--
-- The publishable (anon) key ships in the public JS bundle, so until now
-- anyone could read and write every table. Since the main app signs in with
-- Supabase Auth, every request it makes carries a user JWT (role
-- "authenticated"), so the tables can be closed to anon.
--
-- The one sign-in-free surface is the stevedore view (?view=stevedore,
-- /stevedore.html). It gets two SECURITY DEFINER functions instead of table
-- access:
--   stevedore_jobs()                   read: upcoming jobs, only the columns
--                                      the view renders (no PO, invoice,
--                                      hours, cruise line or audit fields)
--   stevedore_report_finish(id, time)  write: sets jobs.stevedore_end only,
--                                      on a live, not-completed job in the
--                                      view's own date window
--
-- Telegram webhook uses the service role (bypasses RLS): unaffected.
--
-- Idempotent: safe to re-run.
-- ============================================================================

-- The Finish flow's column (20260831000000) was never applied to the live DB.
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS stevedore_end TEXT;

-- ── 1. Every public table: RLS on, authenticated-only, anon grants revoked ──
DO $$
DECLARE
  t   text;
  pol record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);

    -- Drop every existing policy (incl. the allow-all ones on jobs and
    -- task_drafts) so only the policy below remains.
    FOR pol IN SELECT policyname FROM pg_policies
               WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, t);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY "Authenticated full access" ON public.%I
         FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);

    -- Belt and braces: anon has no table privileges at all.
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  END LOOP;
END $$;

-- ── 2. Stevedore read path ──────────────────────────────────────────────────
-- Today-1 .. today+14 (the view shows today + 13; one day of slack each side
-- for phone/server clock differences). Agency and no_job rows are not
-- stevedore work and are left out.
CREATE OR REPLACE FUNCTION public.stevedore_jobs()
RETURNS TABLE (
  id            uuid,
  type          text,
  date          date,
  ship          text,
  port          text,
  shifts        jsonb,
  notes         text,
  completed     boolean,
  stevedore_end text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT j.id, j.type, j.date, j.ship, j.port, j.shifts, j.notes,
         j.completed, j.stevedore_end
  FROM public.jobs j
  WHERE j.deleted_at IS NULL
    AND j.type NOT IN ('agency', 'no_job')
    AND j.date BETWEEN current_date - 1 AND current_date + 14
  ORDER BY j.date;
$$;

-- ── 3. Stevedore Finish path ────────────────────────────────────────────────
-- Only stevedore_end, only "HH:MM", only a live, not-yet-completed resource
-- job inside the same window. Returns true when a row was updated.
CREATE OR REPLACE FUNCTION public.stevedore_report_finish(p_job_id uuid, p_time text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  n int;
BEGIN
  IF p_time IS NULL OR p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RETURN false;
  END IF;

  UPDATE public.jobs j
     SET stevedore_end = p_time
   WHERE j.id = p_job_id
     AND j.deleted_at IS NULL
     AND COALESCE(j.completed, false) = false
     AND j.type NOT IN ('agency', 'no_job', 'bindingar')
     AND j.date BETWEEN current_date - 1 AND current_date + 14;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END;
$$;

-- Functions are executable by PUBLIC by default: restrict to the roles that
-- need them.
REVOKE ALL ON FUNCTION public.stevedore_jobs() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.stevedore_report_finish(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stevedore_jobs() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stevedore_report_finish(uuid, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
