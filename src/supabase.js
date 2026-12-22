// ─── Supabase REST API thin wrapper (no SDK dependency) ──────────────────────

export const SUPABASE_URL = "https://hszrtbjewapkgetfxnrk.supabase.co";
export const SUPABASE_ANON_KEY =
  "sb_publishable_h-_YX9FOC5J3SRnk_dxqgA_DxpoM61H";

export const SUPABASE_CONFIGURED = !SUPABASE_URL.includes("YOUR_PROJECT");

export const supabaseHeaders = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  "Content-Type": "application/json",
};

// Called by auth.js whenever the session changes. With RLS enabled the anon
// key alone can't read or write anything — requests only succeed when the
// Authorization header carries a signed-in user's access token.
export function setAccessToken(token) {
  supabaseHeaders.Authorization = `Bearer ${token || SUPABASE_ANON_KEY}`;
}

// auth.js registers a function here that resolves to a currently valid access
// token (or null when signed out). supabase.js can't import auth.js itself:
// the stevedore page uses this module without any sign-in.
let tokenProvider = null;
export function setTokenProvider(fn) {
  tokenProvider = fn;
}

// fetch() for the REST API with a fresh Authorization header. Access tokens
// last an hour and the background refresh stops while a tab is hidden or the
// computer sleeps, so the token is checked before every request. A 401 (e.g.
// the computer's clock is off) forces one refresh and one retry; that is safe
// for writes too, because a 401 is rejected before anything runs.
export async function authFetch(url, options = {}) {
  const send = () => fetch(url, { ...options, headers: { ...supabaseHeaders, ...options.headers } });
  const token = tokenProvider ? await tokenProvider() : null;
  if (token) setAccessToken(token);
  const res = await send();
  if (res.status !== 401 || !token) return res;
  const renewed = await tokenProvider({ force: true });
  if (!renewed) return res;
  setAccessToken(renewed);
  return send();
}

// ─── Query-builder factory ───────────────────────────────────────────────────

function createQueryBuilder(table) {
  const state = {
    table,
    filters: [],     // e.g. ["status=eq.pending", "id=eq.5"]
    orderClause: null, // e.g. "created_at.desc"
    method: "GET",
    body: null,
    returnSingle: false,
    columns: null,
  };

  // Build the final URL from accumulated state
  function buildUrl() {
    const params = [];

    if (state.columns) {
      params.push(`select=${encodeURIComponent(state.columns)}`);
    }
    state.filters.forEach((f) => params.push(f));
    if (state.orderClause) {
      params.push(`order=${state.orderClause}`);
    }

    const qs = params.length ? `?${params.join("&")}` : "";
    return `${SUPABASE_URL}/rest/v1/${state.table}${qs}`;
  }

  // Execute the built-up query
  async function execute() {
    const url = buildUrl();
    const headers = {};

    // For insert/update/delete, ask Supabase to return the affected rows so
    // callers can detect silent zero-row matches (RLS, missing id) — a PATCH
    // or DELETE that touches nothing returns [] instead of looking successful.
    if (state.method === "POST" || state.method === "PATCH" || state.method === "DELETE") {
      headers["Prefer"] = "return=representation";
    }

    // For single-row responses, tell PostgREST to return an object
    if (state.returnSingle) {
      headers["Accept"] = "application/vnd.pgrst.object+json";
    }

    const options = { method: state.method, headers };
    if (state.body !== null) {
      options.body = JSON.stringify(state.body);
    }

    try {
      const res = await authFetch(url, options);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        return { data: null, error: errBody };
      }
      // DELETE with no content
      if (res.status === 204) {
        return { data: null, error: null };
      }
      const data = await res.json();
      return { data, error: null };
    } catch (err) {
      return { data: null, error: err };
    }
  }

  // The builder object — every method returns `builder` so calls can be chained.
  // It also exposes `.then()` so the chain is directly awaitable.
  const builder = {
    // ── Verb methods (pick one) ──────────────────────────────────────────

    select(columns = "*") {
      state.method = "GET";
      state.columns = columns;
      return builder;
    },

    insert(rows) {
      state.method = "POST";
      state.body = rows;
      return builder;
    },

    update(values) {
      state.method = "PATCH";
      state.body = values;
      return builder;
    },

    delete() {
      state.method = "DELETE";
      return builder;
    },

    // ── Filter / modifier methods ────────────────────────────────────────

    eq(column, value) {
      state.filters.push(`${encodeURIComponent(column)}=eq.${encodeURIComponent(value)}`);
      return builder;
    },

    gte(column, value) {
      state.filters.push(`${encodeURIComponent(column)}=gte.${encodeURIComponent(value)}`);
      return builder;
    },

    lte(column, value) {
      state.filters.push(`${encodeURIComponent(column)}=lte.${encodeURIComponent(value)}`);
      return builder;
    },

    neq(column, value) {
      state.filters.push(`${encodeURIComponent(column)}=neq.${encodeURIComponent(value)}`);
      return builder;
    },

    in_(column, values) {
      state.filters.push(`${encodeURIComponent(column)}=in.(${values.map(v => encodeURIComponent(v)).join(",")})`);
      return builder;
    },

    order(column, { ascending = true } = {}) {
      state.orderClause = `${encodeURIComponent(column)}.${ascending ? "asc" : "desc"}`;
      return builder;
    },

    single() {
      state.returnSingle = true;
      return builder;
    },

    // ── Thenable interface — makes the builder directly awaitable ─────

    then(resolve, reject) {
      return execute().then(resolve, reject);
    },
  };

  return builder;
}

// ─── Public helper object ────────────────────────────────────────────────────

export const supabase = {
  from(table) {
    return createQueryBuilder(table);
  },
};
