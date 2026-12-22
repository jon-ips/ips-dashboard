// ─── Supabase Auth (email + password) ────────────────────────────────────────
//
// supabase-js is used ONLY for auth: session persistence (localStorage),
// automatic token refresh, and the sign-in/sign-out flows. All data access
// still goes through the thin REST wrapper in supabase.js — this module just
// keeps that wrapper's Authorization header pointed at the current user's
// access token (see setAccessToken).
//
// Access levels come from the JWT's app_metadata.role claim ("ceo" | "team"),
// which is set server-side and cannot be modified by the client.

import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, setAccessToken, setTokenProvider } from "./supabase.js";

// A password-reset or invite email lands here with "#...&type=recovery" (or
// type=invite) in the URL. Read it BEFORE createClient consumes the hash, so
// the app can ask for a new password instead of going straight in.
export const arrivedToSetPassword =
  typeof window !== "undefined" && /type=(recovery|invite)/.test(window.location.hash);

export const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

// Keep the REST wrapper's Authorization header in sync with the session —
// fires on sign-in, sign-out, and silent token refreshes.
authClient.auth.onAuthStateChange((_event, session) => {
  setAccessToken(session?.access_token || null);
});

// getSession() renews an expired token before returning it; concurrent calls
// share one refresh.
setTokenProvider(async ({ force = false } = {}) => {
  const { data } = force
    ? await authClient.auth.refreshSession()
    : await authClient.auth.getSession();
  return data?.session?.access_token || null;
});

export function roleFromSession(session) {
  return session?.user?.app_metadata?.role === "ceo" ? "ceo" : "team";
}

// Restore a persisted session on app load. Returns the session (or null).
export async function getInitialSession() {
  const { data: { session } } = await authClient.auth.getSession();
  setAccessToken(session?.access_token || null);
  return session;
}

export async function signIn(email, password) {
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });
  if (error) return { session: null, error };
  setAccessToken(data.session?.access_token || null);
  return { session: data.session, error: null };
}

export async function signOut() {
  await authClient.auth.signOut();
  setAccessToken(null);
}

// Emails a reset link that returns to this same site (localhost or prod).
// The URL must be in Supabase Auth → URL Configuration → Redirect URLs,
// otherwise Supabase falls back to the project's Site URL.
export async function requestPasswordReset(email) {
  const { error } = await authClient.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  });
  return { error };
}

// Sets a new password for the signed-in user (after a reset link, an invite,
// or from the "Change password" button).
export async function updatePassword(password) {
  const { data, error } = await authClient.auth.updateUser({ password });
  return { user: data?.user || null, error };
}
