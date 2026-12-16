-- ─── Outreach tracker: útgerðir (hull-cleaning sales outreach) ──────────────
--
-- One row per company (or, in the 'unknown_owner' section, per ship whose
-- owner is not yet known). Shared by Jón and Tristan; signed-in users only.
--
-- Seed data is NOT in this file: the repository is public and the rows hold
-- contact details. It was loaded directly into the database from
-- Outreach-tracker-utgerdir.xlsx.

CREATE TABLE IF NOT EXISTS public.outreach_companies (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  region           text NOT NULL DEFAULT 'is'
                   CHECK (region IN ('is', 'foreign', 'unknown_owner')),
  company          text NOT NULL DEFAULT '',
  ships            text,
  ports            text,
  contact          text,
  status           text NOT NULL DEFAULT 'Ekki haft samband'
                   CHECK (status IN ('Viðskiptavinur', 'Í viðræðum', 'Tilboð sent',
                                     'Haft samband', 'Ekki haft samband',
                                     'Óstaðfest', 'Ekki áhugi')),
  last_contact     date,
  next_step        text,
  next_window      text,            -- free text, e.g. "Hfj. 18. des.–2. jan."
  next_window_date date,            -- optional, first day of the window, used for sorting
  notes            text,
  owner            text,            -- 'jon' | 'tristan' | null (keys of WS_TEAM)
  sort_order       integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       text             -- email of the signed-in user, set by trigger
);

CREATE INDEX IF NOT EXISTS outreach_companies_region_idx
  ON public.outreach_companies (region, sort_order);

-- Stamp who changed a row and when, from the caller's JWT (cannot be spoofed
-- by the client). Falls back to the supplied value for service-role writes.
CREATE OR REPLACE FUNCTION public.outreach_companies_stamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := COALESCE(auth.jwt() ->> 'email', NEW.updated_by);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS outreach_companies_stamp ON public.outreach_companies;
CREATE TRIGGER outreach_companies_stamp
  BEFORE INSERT OR UPDATE ON public.outreach_companies
  FOR EACH ROW EXECUTE FUNCTION public.outreach_companies_stamp();

ALTER TABLE public.outreach_companies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated full access" ON public.outreach_companies;
CREATE POLICY "Authenticated full access" ON public.outreach_companies
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
