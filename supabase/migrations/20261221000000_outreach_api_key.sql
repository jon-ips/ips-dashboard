-- ============================================================================
-- Outreach JSON API key store  --  used by supabase/functions/outreach
--
-- The outreach Edge Function authenticates "Authorization: Bearer <key>".
-- It uses the OUTREACH_API_KEY function secret when one is set; otherwise it
-- reads the key's SHA-256 hash (hex) from here. Only the hash is stored —
-- the key itself is never in the database or the (public) repository.
--
-- The hash row is inserted / rotated by hand, not in this file:
--   INSERT INTO private.api_keys (name, sha256_hex) VALUES ('outreach', '<hex>')
--   ON CONFLICT (name) DO UPDATE SET sha256_hex = EXCLUDED.sha256_hex, rotated_at = now();
-- After rotating, redeploy the function (it caches the hash per instance).
--
-- private is not an API-exposed schema; only service_role can call the getter.
-- Idempotent.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.api_keys (
  name        text PRIMARY KEY,
  sha256_hex  text NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  rotated_at  timestamptz
);
REVOKE ALL ON private.api_keys FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.outreach_api_key_hash()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT sha256_hex FROM private.api_keys WHERE name = 'outreach';
$$;

REVOKE ALL ON FUNCTION public.outreach_api_key_hash() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.outreach_api_key_hash() TO service_role;

NOTIFY pgrst, 'reload schema';
