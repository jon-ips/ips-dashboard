import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import AuthGate, { SetPassword } from './AuthGate.jsx';
import IPSDashboard from './App.jsx';
import StevedoreView from './StevedoreView.jsx';
import { getInitialSession, roleFromSession, signOut, arrivedToSetPassword } from './auth.js';

// "?view=stevedore" is the stevedore's link: a read-only week overview with
// no sign-in, so he can open it straight from a home-screen bookmark. It
// renders before the auth gate on purpose — the view exposes no rates or
// billing. It has no table access: it reads and reports finish times through
// the stevedore_jobs / stevedore_report_finish functions, the only things
// the anon key may call (migration 20261216120000_lock_down_anon_access).
const urlView = (() => {
  try { return new URLSearchParams(window.location.search).get("view"); } catch { return null; }
})();

// The old PIN gate remembered the access level here; Supabase Auth replaces it.
try { localStorage.removeItem("ips:access"); } catch {}

function App() {
  const [accessLevel, setAccessLevel] = useState(null); // null | "team" | "ceo"
  const [restoring, setRestoring] = useState(true);
  // true after a reset/invite link, or when the user picks "Change password"
  const [settingPassword, setSettingPassword] = useState(arrivedToSetPassword);

  // Restore a persisted Supabase session so a page refresh (or every launch
  // of the phone quick-log PWA) doesn't ask to sign in again.
  useEffect(() => {
    getInitialSession().then((session) => {
      if (session) setAccessLevel(roleFromSession(session));
      setRestoring(false);
    });
  }, []);

  if (restoring) {
    return <div style={{ minHeight: '100vh', background: '#0C2C40' }} />;
  }

  if (!accessLevel) {
    return <AuthGate onAuth={setAccessLevel} />;
  }

  if (settingPassword) {
    return (
      <SetPassword
        onDone={() => {
          // drop the spent token from the address bar
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
          setSettingPassword(false);
        }}
        onCancel={arrivedToSetPassword ? null : () => setSettingPassword(false)}
      />
    );
  }

  return (
    <IPSDashboard
      accessLevel={accessLevel}
      onLogout={() => { signOut(); setAccessLevel(null); }}
      onChangePassword={() => setSettingPassword(true)}
    />
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {urlView === "stevedore" ? <StevedoreView /> : <App />}
  </React.StrictMode>
);
