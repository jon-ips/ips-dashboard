// Supabase Edge Function — JSON API for the Outreach tracker (útgerðir)
//
// Same table as the dashboard UI (public.outreach_companies), so changes made
// here show up in the tracker on its next load / sync, and vice versa.
//
//   GET    /functions/v1/outreach          all rows (with ids)
//   POST   /functions/v1/outreach          create a row, returns it
//   PATCH  /functions/v1/outreach/:id      update fields, returns the row
//   DELETE /functions/v1/outreach/:id      delete a row
//
// Auth: "Authorization: Bearer <key>". The key is checked against
//   1. the OUTREACH_API_KEY function secret, when set, otherwise
//   2. the SHA-256 hash stored in private.api_keys (name = 'outreach'),
// comparing SHA-256 digests in constant time. Only the hash is ever stored.
// Deployed with verify_jwt = false: this function does its own auth.
//
// Rows written here are stamped updated_by = "API" so the tracker shows the
// change came from the assistant.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const TABLE = "outreach_companies";
const EDITOR = "API";

const REGIONS = ["is", "foreign", "unknown_owner"];
const STATUSES = [
  "Viðskiptavinur", "Í viðræðum", "Tilboð sent", "Haft samband",
  "Ekki haft samband", "Óstaðfest", "Ekki áhugi",
];
const OWNERS = ["jon", "tristan"];
const TEXT_FIELDS = ["company", "ships", "ports", "contact", "next_step", "next_window", "notes"];
const DATE_FIELDS = ["last_contact", "next_window_date"];
const WRITABLE = new Set([...TEXT_FIELDS, ...DATE_FIELDS, "region", "status", "owner", "sort_order"]);
const READ_ONLY = new Set(["id", "created_at", "updated_at", "updated_by"]);
const MAX_TEXT = 4000;
const MAX_BODY = 32_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── helpers ──────────────────────────────────────────────────────────────────

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
const fail = (status: number, error: string, details?: unknown) =>
  json(status, details ? { error, details } : { error });

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}
const fromHex = (h: string) => new Uint8Array((h.match(/../g) || []).map((b) => parseInt(b, 16)));

// Constant-time comparison of two equal-length digests.
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

let expectedDigest: Uint8Array | null = null;
async function getExpectedDigest(): Promise<Uint8Array | null> {
  if (expectedDigest) return expectedDigest;
  const envKey = Deno.env.get("OUTREACH_API_KEY");
  if (envKey) {
    expectedDigest = await sha256(envKey);
  } else {
    const { data, error } = await supabase.rpc("outreach_api_key_hash");
    if (error || typeof data !== "string" || data.length !== 64) return null;
    expectedDigest = fromHex(data);
  }
  return expectedDigest;
}

async function authorized(req: Request): Promise<boolean> {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer\s+(\S+)\s*$/i);
  if (!m) return false;
  const expected = await getExpectedDigest();
  if (!expected) return false;
  return timingSafeEqual(await sha256(m[1]), expected);
}

const isValidDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// Validate a create/update body. Returns { patch } or { errors }.
function validate(body: unknown): { patch?: Record<string, unknown>; errors?: string[] } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { errors: ["Body must be a JSON object."] };
  }
  const errors: string[] = [];
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (READ_ONLY.has(k)) { errors.push(`"${k}" is read-only.`); continue; }
    if (!WRITABLE.has(k)) { errors.push(`Unknown field "${k}".`); continue; }

    if (TEXT_FIELDS.includes(k)) {
      if (v === null) { patch[k] = k === "company" ? "" : null; continue; }
      if (typeof v !== "string") { errors.push(`"${k}" must be a string or null.`); continue; }
      if (v.length > MAX_TEXT) { errors.push(`"${k}" is longer than ${MAX_TEXT} characters.`); continue; }
      patch[k] = v.trim();
    } else if (DATE_FIELDS.includes(k)) {
      if (v === null || v === "") { patch[k] = null; continue; }
      if (typeof v !== "string" || !isValidDate(v)) { errors.push(`"${k}" must be a date "YYYY-MM-DD" or null.`); continue; }
      patch[k] = v;
    } else if (k === "region") {
      if (!REGIONS.includes(v as string)) { errors.push(`"region" must be one of: ${REGIONS.join(", ")}.`); continue; }
      patch[k] = v;
    } else if (k === "status") {
      if (!STATUSES.includes(v as string)) { errors.push(`"status" must be one of: ${STATUSES.join(", ")}.`); continue; }
      patch[k] = v;
    } else if (k === "owner") {
      if (v !== null && v !== "" && !OWNERS.includes(v as string)) { errors.push(`"owner" must be one of: ${OWNERS.join(", ")}, or null.`); continue; }
      patch[k] = v || null;
    } else if (k === "sort_order") {
      if (!Number.isInteger(v) || Math.abs(v as number) > 1_000_000) { errors.push(`"sort_order" must be an integer.`); continue; }
      patch[k] = v;
    }
  }
  return errors.length ? { errors } : { patch };
}

async function readJson(req: Request): Promise<{ body?: unknown; error?: Response }> {
  const text = await req.text();
  if (text.length > MAX_BODY) return { error: fail(413, "Request body too large.") };
  if (!text.trim()) return { error: fail(400, "Request body is empty; send a JSON object.") };
  try { return { body: JSON.parse(text) }; }
  catch { return { error: fail(400, "Request body is not valid JSON.") }; }
}

// ── handler ──────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  try {
    if (!(await authorized(req))) return fail(401, "Missing or invalid API key.");

    // Path after the function name: "" or "/<id>"
    const path = new URL(req.url).pathname.replace(/^.*?\/outreach/, "").replace(/\/+$/, "");
    const id = path.startsWith("/") ? decodeURIComponent(path.slice(1)) : null;
    if (path && (!id || id.includes("/"))) return fail(404, "Not found.");
    if (id && !UUID_RE.test(id)) return fail(400, "Invalid id: expected a UUID.");

    // ── collection ──
    if (!id) {
      if (req.method === "GET") {
        const { data, error } = await supabase.from(TABLE).select("*")
          .order("region", { ascending: true }).order("sort_order", { ascending: true });
        if (error) return fail(500, "Database error.", error.message);
        return json(200, data);
      }
      if (req.method === "POST") {
        const { body, error: bodyErr } = await readJson(req);
        if (bodyErr) return bodyErr;
        const { patch, errors } = validate(body);
        if (errors) return fail(400, "Validation failed.", errors);
        const row = { ...patch! };
        if (!row.region) row.region = "is";
        if (!String(row.company || "").trim() && !String(row.ships || "").trim()) {
          return fail(400, "Validation failed.", ['"company" (or, for unknown_owner rows, "ships") is required.']);
        }
        if (!row.status) row.status = row.region === "unknown_owner" ? "Óstaðfest" : "Ekki haft samband";
        if (row.sort_order === undefined) {
          const { data: last } = await supabase.from(TABLE).select("sort_order")
            .eq("region", row.region).order("sort_order", { ascending: false }).limit(1);
          row.sort_order = ((last && last[0]?.sort_order) ?? -1) + 1;
        }
        row.updated_by = EDITOR;
        const { data, error } = await supabase.from(TABLE).insert(row).select().single();
        if (error) return fail(500, "Database error.", error.message);
        return json(201, data);
      }
      return fail(405, "Method not allowed. Use GET or POST on /outreach.");
    }

    // ── single row ──
    if (req.method === "PATCH") {
      const { body, error: bodyErr } = await readJson(req);
      if (bodyErr) return bodyErr;
      const { patch, errors } = validate(body);
      if (errors) return fail(400, "Validation failed.", errors);
      if (!Object.keys(patch!).length) return fail(400, "No fields to update.");
      const { data, error } = await supabase.from(TABLE)
        .update({ ...patch, updated_by: EDITOR }).eq("id", id).select();
      if (error) return fail(500, "Database error.", error.message);
      if (!data?.length) return fail(404, "No row with that id.");
      return json(200, data[0]);
    }
    if (req.method === "DELETE") {
      const { data, error } = await supabase.from(TABLE).delete().eq("id", id).select("id");
      if (error) return fail(500, "Database error.", error.message);
      if (!data?.length) return fail(404, "No row with that id.");
      return json(200, { deleted: true, id });
    }
    if (req.method === "GET") {
      const { data, error } = await supabase.from(TABLE).select("*").eq("id", id).maybeSingle();
      if (error) return fail(500, "Database error.", error.message);
      if (!data) return fail(404, "No row with that id.");
      return json(200, data);
    }
    return fail(405, "Method not allowed. Use GET, PATCH or DELETE on /outreach/:id.");
  } catch (e) {
    return fail(500, "Internal error.", String((e as Error)?.message || e));
  }
});
