import { useState, useEffect, useMemo, useRef } from "react";
import { supabase, SUPABASE_CONFIGURED } from "./supabase.js";
import {
  IPS_ACCENT, IPS_WARN, IPS_DANGER, IPS_SUCCESS,
  SURFACE, BORDER, TEXT, TEXT_DIM, WS_TEAM,
} from "./constants.js";
import { Card, SL, FilterPill, IconPlus, IconChevron, IconSync } from "./shared.jsx";

// ═══════════════════════════════════════════════════════════════════════════════
// OUTREACH TRACKER — ÚTGERÐIR (hull-cleaning sales outreach)
// Table: public.outreach_companies (see supabase/migrations/20261216000000_*)
// ═══════════════════════════════════════════════════════════════════════════════

const TABLE = "outreach_companies";

// Order here is the "Raða eftir: staða" order (closest to a deal first).
export const OUTREACH_STATUSES = [
  { key: "Viðskiptavinur",    color: IPS_SUCCESS },
  { key: "Í viðræðum",        color: IPS_ACCENT },
  { key: "Tilboð sent",       color: "#A78BFA" },
  { key: "Haft samband",      color: IPS_WARN },
  { key: "Ekki haft samband", color: TEXT_DIM },
  { key: "Óstaðfest",         color: "#64748B" },
  { key: "Ekki áhugi",        color: IPS_DANGER },
];
const STATUS_COLOR = Object.fromEntries(OUTREACH_STATUSES.map(s => [s.key, s.color]));
const STATUS_RANK  = Object.fromEntries(OUTREACH_STATUSES.map((s, i) => [s.key, i]));

const SORTS = {
  status:       { label: "Staða" },
  company:      { label: "Útgerð" },
  last_contact: { label: "Síðasta samskipti" },
  next_window:  { label: "Næsti gluggi" },
};

const COLUMNS = [
  { key: "company",      label: "Útgerð",            width: 170 },
  { key: "ships",        label: "Skip",              width: 220 },
  { key: "ports",        label: "Hafnir",            width: 120 },
  { key: "contact",      label: "Tengiliður",        width: 220 },
  { key: "status",       label: "Staða",             width: 150 },
  { key: "last_contact", label: "Síðasta samskipti", width: 130 },
  { key: "next_step",    label: "Næsta skref",       width: 220 },
  { key: "next_window",  label: "Næsti gluggi",      width: 210 },
  { key: "notes",        label: "Athugasemdir",      width: 240 },
  { key: "owner",        label: "Ábyrgð",            width: 90 },
];

// Browsers often lack is-IS month names, so format by hand.
const IS_MONTHS = ["jan.", "feb.", "mar.", "apr.", "maí", "jún.", "júl.", "ág.", "sep.", "okt.", "nóv.", "des."];
const fmtStamp = (ts) => {
  if (!ts) return "";
  const d = new Date(ts);
  const hm = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${d.getDate()}. ${IS_MONTHS[d.getMonth()]} ${hm}`;
};
const editorName = (email) => {
  if (!email) return null;
  const local = email.split("@")[0].toLowerCase();
  const member = Object.entries(WS_TEAM).find(([k]) => local.startsWith(k));
  return member ? member[1].name : local;
};

// Nulls always last, whatever the direction.
const cmpNullable = (a, b, dir = 1) => {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a < b ? -dir : a > b ? dir : 0;
};

const cellBase = {
  width: "100%", background: "transparent", border: "1px solid transparent", borderRadius: 6,
  color: TEXT, fontSize: 12, lineHeight: 1.45, fontFamily: "'Satoshi', 'Inter', sans-serif",
  padding: "6px 8px", outline: "none",
};

// Click-to-edit text cell: shows wrapped text, becomes a textarea on focus, saves on blur.
function TextCell({ value, onSave, placeholder, bold, autoFocus }) {
  const [editing, setEditing] = useState(!!autoFocus);
  const [draft, setDraft] = useState(value || "");
  const ref = useRef(null);
  useEffect(() => { if (!editing) setDraft(value || ""); }, [value, editing]);
  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      ref.current.style.height = "auto";
      ref.current.style.height = ref.current.scrollHeight + 2 + "px";
    }
  }, [editing]);

  const commit = () => {
    setEditing(false);
    const next = draft.trim();
    if (next !== (value || "").trim()) onSave(next || null);
  };

  if (editing) {
    return (
      <textarea
        ref={ref}
        value={draft}
        onChange={e => { setDraft(e.target.value); e.target.style.height = "auto"; e.target.style.height = e.target.scrollHeight + 2 + "px"; }}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === "Escape") { setDraft(value || ""); setEditing(false); }
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commit(); }
        }}
        style={{ ...cellBase, border: `1px solid ${IPS_ACCENT}`, background: "rgba(255,255,255,0.04)", resize: "none", overflow: "hidden", fontWeight: bold ? 700 : 400 }}
      />
    );
  }
  return (
    <div
      tabIndex={0}
      onClick={() => setEditing(true)}
      onFocus={() => setEditing(true)}
      className="outreach-cell"
      style={{ ...cellBase, cursor: "text", whiteSpace: "pre-wrap", wordBreak: "break-word", minHeight: 30, fontWeight: bold ? 700 : 400, color: value ? TEXT : "rgba(181,186,203,0.4)" }}
    >{value || placeholder || "—"}</div>
  );
}

function StatusSelect({ value, onSave }) {
  const color = STATUS_COLOR[value] || TEXT_DIM;
  return (
    <select value={value} onChange={e => onSave(e.target.value)} style={{
      width: "100%", padding: "5px 8px", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 700,
      fontFamily: "'Satoshi', 'Inter', sans-serif", background: `${color}1A`, border: `1px solid ${color}66`,
      color, colorScheme: "dark", appearance: "auto",
    }}>
      {OUTREACH_STATUSES.map(s => <option key={s.key} value={s.key}>{s.key}</option>)}
    </select>
  );
}

const dateInput = {
  ...cellBase, padding: "5px 8px", border: `1px solid ${BORDER}`, background: "rgba(255,255,255,0.03)",
  colorScheme: "dark", fontFamily: "JetBrains Mono", fontSize: 11,
};

function OwnerSelect({ value, onSave }) {
  const m = WS_TEAM[value];
  return (
    <select value={value || ""} onChange={e => onSave(e.target.value || null)} style={{
      width: "100%", padding: "5px 6px", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 700,
      fontFamily: "JetBrains Mono", background: m ? `${m.color}1A` : "rgba(255,255,255,0.03)",
      border: `1px solid ${m ? m.color + "66" : BORDER}`, color: m ? m.color : TEXT_DIM, colorScheme: "dark", appearance: "auto",
    }}>
      <option value="">—</option>
      {Object.entries(WS_TEAM).map(([k, v]) => <option key={k} value={k}>{v.initials}</option>)}
    </select>
  );
}

function OutreachTable({ rows, onSave, onDelete, onAdd, addLabel, newId }) {
  return (
    <div style={{ overflowX: "auto", margin: "0 -20px", padding: "0 20px" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", minWidth: COLUMNS.reduce((s, c) => s + c.width, 40), tableLayout: "fixed" }}>
        <colgroup>
          {COLUMNS.map(c => <col key={c.key} style={{ width: c.width }} />)}
          <col style={{ width: 40 }} />
        </colgroup>
        <thead>
          <tr>
            {COLUMNS.map(c => (
              <th key={c.key} style={{ textAlign: "left", fontSize: 9, textTransform: "uppercase", letterSpacing: 1.5, color: TEXT_DIM, fontFamily: "JetBrains Mono", fontWeight: 500, padding: "8px 8px", borderBottom: `1px solid ${BORDER}` }}>{c.label}</th>
            ))}
            <th style={{ borderBottom: `1px solid ${BORDER}` }} />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={COLUMNS.length + 1} style={{ padding: "18px 8px", fontSize: 12, color: TEXT_DIM, textAlign: "center" }}>Engar útgerðir passa við síuna.</td></tr>
          )}
          {rows.map(r => {
            const save = (field) => (val) => onSave(r.id, { [field]: val });
            const who = editorName(r.updated_by);
            return (
              <tr key={r.id} className="outreach-row" style={{ borderBottom: `1px solid ${BORDER}`, verticalAlign: "top" }}>
                <td style={{ padding: "6px 2px" }}>
                  <TextCell value={r.company} onSave={save("company")} placeholder="Nafn útgerðar" bold autoFocus={r.id === newId} />
                  {(who || r.updated_at) && (
                    <div title={r.updated_by || ""} style={{ fontSize: 9, color: TEXT_DIM, fontFamily: "JetBrains Mono", padding: "2px 8px 0", opacity: 0.75 }}>
                      {who ? `${who} · ` : ""}{fmtStamp(r.updated_at)}
                    </div>
                  )}
                </td>
                <td style={{ padding: "6px 2px" }}><TextCell value={r.ships} onSave={save("ships")} /></td>
                <td style={{ padding: "6px 2px" }}><TextCell value={r.ports} onSave={save("ports")} /></td>
                <td style={{ padding: "6px 2px" }}><TextCell value={r.contact} onSave={save("contact")} /></td>
                <td style={{ padding: "8px 4px" }}><StatusSelect value={r.status} onSave={save("status")} /></td>
                <td style={{ padding: "8px 4px" }}>
                  <input type="date" value={r.last_contact || ""} onChange={e => onSave(r.id, { last_contact: e.target.value || null })} style={dateInput} />
                </td>
                <td style={{ padding: "6px 2px" }}><TextCell value={r.next_step} onSave={save("next_step")} /></td>
                <td style={{ padding: "6px 2px" }}>
                  <TextCell value={r.next_window} onSave={save("next_window")} />
                  <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 6px 0" }}>
                    <span style={{ fontSize: 9, color: TEXT_DIM, fontFamily: "JetBrains Mono", whiteSpace: "nowrap" }} title="Fyrsti dagur gluggans, notaður til að raða">Hefst</span>
                    <input type="date" value={r.next_window_date || ""} onChange={e => onSave(r.id, { next_window_date: e.target.value || null })} style={{ ...dateInput, padding: "3px 6px", fontSize: 10 }} />
                  </div>
                </td>
                <td style={{ padding: "6px 2px" }}><TextCell value={r.notes} onSave={save("notes")} /></td>
                <td style={{ padding: "8px 4px" }}><OwnerSelect value={r.owner} onSave={save("owner")} /></td>
                <td style={{ padding: "8px 4px", textAlign: "center" }}>
                  <button
                    onClick={() => { if (window.confirm(`Eyða „${r.company || r.ships || "línu"}“?`)) onDelete(r.id); }}
                    title="Eyða línu"
                    className="outreach-del"
                    style={{ background: "none", border: "none", color: TEXT_DIM, cursor: "pointer", fontSize: 16, lineHeight: 1, padding: 4, opacity: 0.5 }}
                  >×</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button onClick={onAdd} style={{
        marginTop: 12, display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(87,181,200,0.08)",
        border: `1px dashed ${IPS_ACCENT}66`, borderRadius: 6, padding: "6px 12px", cursor: "pointer",
        color: IPS_ACCENT, fontSize: 11, fontWeight: 600, fontFamily: "'Satoshi', 'Inter', sans-serif",
      }}><IconPlus /> {addLabel}</button>
    </div>
  );
}

export default function Outreach() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("status");
  const [unknownOpen, setUnknownOpen] = useState(false);
  const [newId, setNewId] = useState(null); // just-added row: shown first and focused

  const load = async () => {
    if (!SUPABASE_CONFIGURED) { setLoading(false); return; }
    setLoading(true);
    const { data, error: err } = await supabase.from(TABLE).select("*").order("sort_order", { ascending: true });
    if (err) setError("Gat ekki sótt gögn. " + (err.message || ""));
    else { setRows(data || []); setError(null); }
    setLoading(false);
  };
  // Reload when the tab comes back into view, so rows changed by the other
  // person or through the JSON API (supabase/functions/outreach) show up
  // without pressing sync.
  useEffect(() => {
    load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Optimistic update; on failure show the error and reload the server's copy.
  const saveRow = async (id, patch) => {
    setRows(rs => rs.map(r => r.id === id ? { ...r, ...patch } : r));
    const { data, error: err } = await supabase.from(TABLE).update(patch).eq("id", id);
    if (err) { setError("Breyting vistaðist ekki. " + (err.message || "")); load(); return; }
    const fresh = Array.isArray(data) ? data[0] : null;
    if (fresh) setRows(rs => rs.map(r => r.id === id ? fresh : r));
  };

  const deleteRow = async (id) => {
    const prev = rows;
    setRows(rs => rs.filter(r => r.id !== id));
    const { error: err } = await supabase.from(TABLE).delete().eq("id", id);
    if (err) { setError("Gat ekki eytt línu. " + (err.message || "")); setRows(prev); }
  };

  const addRow = async (region) => {
    const maxOrder = rows.filter(r => r.region === region).reduce((m, r) => Math.max(m, r.sort_order || 0), -1);
    const { data, error: err } = await supabase.from(TABLE).insert({
      region, company: "", status: region === "unknown_owner" ? "Óstaðfest" : "Ekki haft samband", sort_order: maxOrder + 1,
    });
    if (err) { setError("Gat ekki bætt við línu. " + (err.message || "")); return; }
    const created = Array.isArray(data) ? data[0] : null;
    if (created) {
      setRows(rs => [...rs, created]);
      setNewId(created.id);
      if (region === "unknown_owner") setUnknownOpen(true);
      if (statusFilter !== "all" && statusFilter !== created.status) setStatusFilter("all");
    }
  };

  const counts = useMemo(() => {
    const c = { all: rows.length };
    OUTREACH_STATUSES.forEach(s => { c[s.key] = 0; });
    rows.forEach(r => { c[r.status] = (c[r.status] || 0) + 1; });
    return c;
  }, [rows]);

  const sorted = useMemo(() => {
    const list = statusFilter === "all" ? [...rows] : rows.filter(r => r.status === statusFilter);
    const byName = (a, b) => (a.company || "").localeCompare(b.company || "", "is");
    list.sort((a, b) => {
      if (a.id === newId) return -1;
      if (b.id === newId) return 1;
      let d = 0;
      if (sortBy === "status")       d = (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99);
      if (sortBy === "company")      d = byName(a, b);
      if (sortBy === "last_contact") d = cmpNullable(a.last_contact, b.last_contact, -1); // newest first
      if (sortBy === "next_window")  d = cmpNullable(a.next_window_date, b.next_window_date, 1); // soonest first
      return d || (a.sort_order - b.sort_order);
    });
    return list;
  }, [rows, statusFilter, sortBy, newId]);

  const byRegion = (region) => sorted.filter(r => r.region === region);
  const tableProps = { onSave: saveRow, onDelete: deleteRow, newId };
  const unknownRows = byRegion("unknown_owner");

  return (
    <div>
      <style>{`.outreach-cell:hover{border-color:${BORDER}!important;background:rgba(255,255,255,0.02)!important}.outreach-row:hover .outreach-del{opacity:1!important}.outreach-del:hover{color:${IPS_DANGER}!important}`}</style>

      <div style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>Outreach tracker: útgerðir</h2>
        <div style={{ fontSize: 12, color: TEXT_DIM }}>Sala á botnþrifum til útgerða. Smelltu á reit til að breyta; breytingar vistast strax og sjást hjá báðum.</div>
      </div>

      {error && (
        <div style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 8, background: "rgba(239,68,68,0.1)", border: `1px solid ${IPS_DANGER}55`, color: IPS_DANGER, fontSize: 12, display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span>{error}</span>
          <button onClick={() => setError(null)} style={{ background: "none", border: "none", color: IPS_DANGER, cursor: "pointer" }}>×</button>
        </div>
      )}

      {/* Filters + sort */}
      <Card style={{ marginBottom: 16, padding: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <FilterPill label={`Allar · ${counts.all}`} active={statusFilter === "all"} onClick={() => setStatusFilter("all")} />
            {OUTREACH_STATUSES.map(s => (
              <FilterPill key={s.key} label={`${s.key} · ${counts[s.key] || 0}`} color={s.color} active={statusFilter === s.key} onClick={() => setStatusFilter(statusFilter === s.key ? "all" : s.key)} />
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: 1.5, color: TEXT_DIM, fontFamily: "JetBrains Mono" }}>Raða eftir</label>
            <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{ padding: "5px 10px", borderRadius: 6, cursor: "pointer", fontSize: 11, fontWeight: 600, background: "rgba(255,255,255,0.03)", border: `1px solid ${BORDER}`, color: TEXT, colorScheme: "dark", fontFamily: "'Satoshi', 'Inter', sans-serif" }}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <button onClick={load} title="Sækja nýjustu gögn" style={{ display: "flex", alignItems: "center", background: "rgba(255,255,255,0.03)", border: `1px solid ${BORDER}`, borderRadius: 6, padding: "5px 8px", cursor: "pointer", color: TEXT_DIM }}><IconSync /></button>
          </div>
        </div>
      </Card>

      {loading && rows.length === 0 ? (
        <Card><div style={{ fontSize: 12, color: TEXT_DIM }}>Sæki gögn…</div></Card>
      ) : (<>
        <Card style={{ marginBottom: 16 }}>
          <SL>Íslenskar útgerðir · {byRegion("is").length}</SL>
          <OutreachTable rows={byRegion("is")} {...tableProps} onAdd={() => addRow("is")} addLabel="Bæta við útgerð" />
        </Card>

        <Card style={{ marginBottom: 16 }}>
          <SL>Erlendar útgerðir · {byRegion("foreign").length}</SL>
          <OutreachTable rows={byRegion("foreign")} {...tableProps} onAdd={() => addRow("foreign")} addLabel="Bæta við erlendri útgerð" />
        </Card>

        <Card style={{ marginBottom: 16 }}>
          <button onClick={() => setUnknownOpen(o => !o)} style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", cursor: "pointer", color: TEXT_DIM, padding: 0, fontSize: 10, textTransform: "uppercase", letterSpacing: 2, fontFamily: "JetBrains Mono", fontWeight: 500 }}>
            <IconChevron down={unknownOpen} /> Skip í Hafnarfirði, eigandi óþekktur · {unknownRows.length}
          </button>
          {!unknownOpen && unknownRows.length > 0 && (
            <div style={{ fontSize: 12, color: TEXT_DIM, marginTop: 8 }}>{unknownRows.map(r => r.ships).filter(Boolean).join(", ")}</div>
          )}
          {unknownOpen && (
            <div style={{ marginTop: 16 }}>
              <OutreachTable rows={unknownRows} {...tableProps} onAdd={() => addRow("unknown_owner")} addLabel="Bæta við skipi" />
            </div>
          )}
        </Card>
      </>)}
    </div>
  );
}
