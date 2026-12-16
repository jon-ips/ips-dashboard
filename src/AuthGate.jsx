import { useState, useCallback } from "react";
import ipsLogoWhite from "./assets/ips-logo-white.png";
import { signIn, roleFromSession, requestPasswordReset, updatePassword } from "./auth.js";

// ─── Auth Gate ──────────────────────────────────────────────────────────────
// Email + password sign-in against Supabase Auth. The access level comes from
// the JWT's app_metadata.role claim, set server-side per user:
//   • team — Market Intel, Workspace, Outreach
//   • ceo  — Everything, including Financials
//
// This replaced the old client-side PIN check: the PIN lived in the public JS
// bundle and the database accepted the bare anon key anyway. Now the database
// (via RLS) only answers to a signed-in user's token.
//
// Also here: "Forgot password?" (emails a reset link) and SetPassword, shown
// when someone arrives from that link or an invite, or picks "Change password".

const IPS_BLUE   = "#0C2C40";
const IPS_ACCENT = "#57B5C8";
const IPS_ACCENT2 = "#458CA7";
const SURFACE    = "#112F45";
const BORDER     = "#1A4A60";
const TEXT       = "#F6F7F7";
const TEXT_DIM   = "#B5BACB";
const IPS_DANGER = "#EF4444";
const IPS_SUCCESS = "#22C55E";

const MIN_PASSWORD = 8;

const inputStyle = (hasError) => ({
  width: "100%",
  padding: "14px 16px",
  borderRadius: 10,
  background: "rgba(255,255,255,0.04)",
  border: `1px solid ${hasError ? IPS_DANGER : BORDER}`,
  color: TEXT,
  fontSize: 14,
  fontFamily: "'Satoshi', 'Inter', sans-serif",
  outline: "none",
  transition: "border-color 0.2s",
  boxSizing: "border-box",
});

const primaryButton = (loading) => ({
  width: "100%",
  marginTop: 20,
  padding: "12px 0",
  borderRadius: 10,
  background: `linear-gradient(135deg, ${IPS_ACCENT}, ${IPS_ACCENT2})`,
  border: "none",
  color: "#fff",
  fontSize: 14,
  fontWeight: 600,
  cursor: loading ? "wait" : "pointer",
  opacity: loading ? 0.7 : 1,
  fontFamily: "'Satoshi', 'Inter', sans-serif",
  transition: "opacity 0.2s",
});

const linkButton = {
  background: "none",
  border: "none",
  color: IPS_ACCENT,
  fontSize: 12,
  cursor: "pointer",
  marginTop: 16,
  fontFamily: "'Satoshi', 'Inter', sans-serif",
};

// Shared full-screen card used by every auth screen.
function AuthCard({ title, subtitle, shake, children }) {
  return (
    <div style={{
      fontFamily: "'Satoshi', 'Inter', sans-serif",
      background: IPS_BLUE,
      color: TEXT,
      minHeight: "100vh",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    }}>
      <style>{`@import url('https://api.fontshare.com/v2/css?f[]=satoshi@300,400,500,600,700,800,900&display=swap');@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');
        @keyframes shake { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-8px)} 75%{transform:translateX(8px)} }
      `}</style>

      <div style={{
        background: SURFACE,
        border: `1px solid ${BORDER}`,
        borderRadius: 16,
        padding: "48px 40px",
        width: 380,
        maxWidth: "90vw",
        textAlign: "center",
        animation: shake ? "shake 0.3s ease-in-out" : "none",
      }}>
        <img src={ipsLogoWhite} alt="Iceland Port Services" style={{
          height: 48, margin: "0 auto 24px", display: "block",
        }} />

        <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>{title}</div>
        <div style={{ fontSize: 12, color: TEXT_DIM, marginBottom: 32 }}>{subtitle}</div>

        {children}

        <div style={{ fontSize: 10, color: TEXT_DIM, marginTop: 24 }}>
          Icelandic Port Services · Reykjavík
        </div>
      </div>
    </div>
  );
}

export default function AuthGate({ onAuth }) {
  const [mode, setMode]         = useState("signin"); // signin | forgot | sent
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [error, setError]       = useState("");
  const [loading, setLoading]   = useState(false);
  const [shake, setShake]       = useState(false);

  const fail = (msg) => {
    setError(msg);
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  const submit = useCallback(async () => {
    if (loading) return;
    if (!email.trim() || !password) {
      setError("Enter your email and password");
      return;
    }
    setLoading(true);
    setError("");
    const { session, error: err } = await signIn(email.trim(), password);
    setLoading(false);
    if (err || !session) {
      fail(err?.message === "Invalid login credentials" ? "Invalid email or password" : err?.message || "Sign-in failed");
      return;
    }
    onAuth(roleFromSession(session));
  }, [email, password, loading, onAuth]);

  const sendReset = useCallback(async () => {
    if (loading) return;
    if (!email.trim()) { setError("Enter your email"); return; }
    setLoading(true);
    setError("");
    const { error: err } = await requestPasswordReset(email.trim());
    setLoading(false);
    if (err) { fail(err.message || "Could not send the email"); return; }
    setMode("sent");
  }, [email, loading]);

  if (mode === "sent") {
    return (
      <AuthCard title="Check your email" subtitle={`If ${email.trim()} has an account, a reset link is on its way.`}>
        <div style={{ fontSize: 13, color: TEXT_DIM, lineHeight: 1.6 }}>
          Open the link in the email to choose a new password. It can take a minute or two to arrive.
        </div>
        <button onClick={() => { setMode("signin"); setPassword(""); }} style={linkButton}>Back to sign in</button>
      </AuthCard>
    );
  }

  if (mode === "forgot") {
    return (
      <AuthCard title="Reset password" subtitle="We'll email you a link to choose a new one" shake={shake}>
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setError(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") sendReset(); }}
          autoFocus
          autoComplete="username"
          style={inputStyle(!!error)}
        />
        {error && <div style={{ color: IPS_DANGER, fontSize: 12, marginTop: 10 }}>{error}</div>}
        <button onClick={sendReset} disabled={loading} style={primaryButton(loading)}>
          {loading ? "Sending..." : "Send reset link"}
        </button>
        <button onClick={() => { setMode("signin"); setError(""); }} style={linkButton}>Back to sign in</button>
      </AuthCard>
    );
  }

  const handleKey = (e) => {
    if (e.key === "Enter") submit();
  };

  return (
    <AuthCard title="IPS Workspace" subtitle="Sign in to continue" shake={shake}>
      <input
        type="email"
        placeholder="Email"
        value={email}
        onChange={(e) => { setEmail(e.target.value); setError(""); }}
        onKeyDown={handleKey}
        autoFocus
        autoComplete="username"
        style={inputStyle(!!error)}
      />

      <input
        type="password"
        placeholder="Password"
        value={password}
        onChange={(e) => { setPassword(e.target.value); setError(""); }}
        onKeyDown={handleKey}
        autoComplete="current-password"
        style={{ ...inputStyle(!!error), marginTop: 12 }}
      />

      {error && (
        <div style={{ color: IPS_DANGER, fontSize: 12, marginTop: 10 }}>
          {error}
        </div>
      )}

      <button onClick={submit} disabled={loading} style={primaryButton(loading)}>
        {loading ? "Signing in..." : "Sign In"}
      </button>

      <button onClick={() => { setMode("forgot"); setError(""); }} style={linkButton}>Forgot password?</button>
    </AuthCard>
  );
}

// Choose a new password for the already signed-in user. Used after a reset or
// invite link (the link itself signs the user in) and for "Change password".
export function SetPassword({ onDone, onCancel }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm]   = useState("");
  const [error, setError]       = useState("");
  const [loading, setLoading]   = useState(false);
  const [done, setDone]         = useState(false);

  const save = async () => {
    if (loading) return;
    if (password.length < MIN_PASSWORD) { setError(`Use at least ${MIN_PASSWORD} characters`); return; }
    if (password !== confirm) { setError("The passwords don't match"); return; }
    setLoading(true);
    setError("");
    const { error: err } = await updatePassword(password);
    setLoading(false);
    if (err) { setError(err.message || "Could not save the password"); return; }
    setDone(true);
    setTimeout(onDone, 900);
  };

  const handleKey = (e) => { if (e.key === "Enter") save(); };

  return (
    <AuthCard title="Choose a new password" subtitle={`At least ${MIN_PASSWORD} characters`}>
      <input
        type="password"
        placeholder="New password"
        value={password}
        onChange={(e) => { setPassword(e.target.value); setError(""); }}
        onKeyDown={handleKey}
        autoFocus
        autoComplete="new-password"
        style={inputStyle(!!error)}
      />
      <input
        type="password"
        placeholder="Repeat new password"
        value={confirm}
        onChange={(e) => { setConfirm(e.target.value); setError(""); }}
        onKeyDown={handleKey}
        autoComplete="new-password"
        style={{ ...inputStyle(!!error), marginTop: 12 }}
      />
      {error && <div style={{ color: IPS_DANGER, fontSize: 12, marginTop: 10 }}>{error}</div>}
      {done && <div style={{ color: IPS_SUCCESS, fontSize: 12, marginTop: 10 }}>Password saved</div>}
      <button onClick={save} disabled={loading || done} style={primaryButton(loading)}>
        {loading ? "Saving..." : "Save password"}
      </button>
      {onCancel && <button onClick={onCancel} style={linkButton}>Cancel</button>}
    </AuthCard>
  );
}
