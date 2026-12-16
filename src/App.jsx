import { useState, useEffect, useMemo } from "react";
import { supabase, SUPABASE_CONFIGURED } from "./supabase.js";
import {
  SHIPS, IPS_BLUE, IPS_ACCENT, IPS_DANGER, IPS_SUCCESS,
  SURFACE, BORDER, TEXT, TEXT_DIM,
} from "./constants.js";
import { SHIPS_2027 } from "./ships2027.js";
import {
  IconChart, IconClipboard, IconLogout, IconMenu, IconX, IconFinance, IconTarget,
} from "./shared.jsx";
import ipsLogoWhite from "./assets/ips-logo-white.png";
import MarketIntel from "./MarketIntel.jsx";
import Workspace from "./Workspace.jsx";
import CFOWorkspace from "./CFOWorkspace.jsx";
import Outreach from "./Outreach.jsx";

// ═══════════════════════════════════════════════════════════════════════════════
// IPS DASHBOARD — THIN SHELL
// ═══════════════════════════════════════════════════════════════════════════════

export default function IPSDashboard({ accessLevel = "team", onLogout, onChangePassword }) {
  // ─── SUPABASE DATA LOADING ────────────────────────────────────────────────
  const [dbPortCalls, setDbPortCalls] = useState(null); // null = not loaded yet
  const [dbLoading, setDbLoading]     = useState(true);
  const [projections, setProjections] = useState([]);   // projection templates

  // Load port calls from Supabase on mount, fall back to hardcoded SHIPS
  useEffect(() => {
    if (!SUPABASE_CONFIGURED) { setDbLoading(false); return; }
    (async () => {
      try {
        const { data, error } = await supabase
          .from("port_calls")
          .select("id,date,end_date,turnaround,pax,status,ships(name,cruise_lines(name))")
          .order("date", { ascending: true });
        if (!error && data && data.length > 0) {
          const mapped = data.map(pc => ({
            id: pc.id,
            date: pc.date,
            endDate: pc.end_date,
            line: pc.ships?.cruise_lines?.name || "Unknown",
            ship: pc.ships?.name || "Unknown",
            turnaround: pc.turnaround,
            pax: pc.pax,
            status: ["Holland America", "Seabourn", "Princess Cruises", "Viking"].includes(pc.ships?.cruise_lines?.name) ? "contracted" : "other",
          }));
          setDbPortCalls(mapped);
        }
      } catch (e) { console.warn("Failed to load port calls from Supabase:", e); }
      finally { setDbLoading(false); }
    })();
  }, []);

  // Load projection templates — resources are joined so totals can be computed client-side
  useEffect(() => {
    if (!SUPABASE_CONFIGURED) return;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("projection_templates")
          .select("id,call_type,day_type,ships(name,cruise_lines(name)),cruise_lines(name),projection_resources(amount,time_units,unit_price_isk)");
        if (!error && data) {
          const mapped = data.map(t => {
            const total = (t.projection_resources || []).reduce(
              (sum, r) => sum + Number(r.amount) * Number(r.time_units) * Number(r.unit_price_isk),
              0
            );
            return {
              id: t.id,
              callType: t.call_type,
              dayType: t.day_type,
              ship: t.ships?.name || null,
              line: t.ships?.cruise_lines?.name || t.cruise_lines?.name || null,
              scope: t.ships ? "ship" : "line",
              totalIsk: total,
            };
          });
          setProjections(mapped);
        }
      } catch (e) { console.warn("Failed to load projections from Supabase:", e); }
    })();
  }, []);

  // The hardcoded SHIPS array is the authoritative call list — it has the
  // full season with berths, turnaround flags, and port codes that the DB
  // copy never caught up to. dbPortCalls is no longer consulted; if we
  // restart DB ingestion, we'd want a merge here rather than the override.
  const portCalls = SHIPS;

  // Market Intel year toggle. 2026 stays the default everywhere; only the
  // Market Intel module switches datasets. Workspace + CFO keep reading the
  // 2026 SHIPS array. 2027 rows may carry pax: null (undisclosed charter) —
  // Market Intel sums pax arithmetically, so normalize null to 0 here.
  const [marketYear, setMarketYear] = useState(2026);
  const marketCalls = useMemo(
    () => marketYear === 2027 ? SHIPS_2027.map(s => s.pax == null ? { ...s, pax: 0 } : s) : SHIPS,
    [marketYear]
  );

  // ─── NAVIGATION STATE ──────────────────────────────────────────────────────
  // The PWA home-screen icon opens "/?view=quicklog" so the phone lands
  // straight on the quick-log screen.
  const initialView = (() => { try { return new URLSearchParams(window.location.search).get("view"); } catch { return null; } })();
  const [activeModule, setActiveModule] = useState("workspace");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState("overview");
  const [wsView, setWsView] = useState(initialView === "quicklog" ? "quicklog" : "calendar");
  const [cfoView, setCfoView] = useState("dashboard");

  // ─── CHILD → PARENT CALLBACKS ──────────────────────────────────────────────
  const [draftCount, setDraftCount] = useState(0);
  const [cfoStats, setCfoStats] = useState({ activeContracts: 0, paydayConnected: null });

  // ─── SIDEBAR COMPONENTS ────────────────────────────────────────────────────
  const SidebarNav = ({ label, active, onClick, badge }) => (
    <button onClick={() => { onClick(); setSidebarOpen(false); }} className="sidebar-nav" style={{
      background: active ? "rgba(87,181,200,0.1)" : "transparent",
      borderTop: "none", borderRight: "none", borderBottom: "none",
      borderLeft: active ? `3px solid ${IPS_ACCENT}` : "3px solid transparent",
      borderRadius: "0 6px 6px 0", padding: "9px 14px", cursor: "pointer",
      color: active ? TEXT : TEXT_DIM, fontSize: 13, fontWeight: active ? 600 : 400,
      transition: "all 0.15s", fontFamily: "'Satoshi', 'Inter', sans-serif",
      width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 8, marginBottom: 1,
    }}>{label}{badge}</button>
  );

  const ModuleTab = ({ label, mod, icon }) => (
    <button onClick={() => { setActiveModule(mod); setSidebarOpen(false); }} className="sidebar-nav" style={{
      background: activeModule === mod ? "rgba(87,181,200,0.1)" : "transparent",
      borderTop: "none", borderRight: "none", borderBottom: "none",
      borderLeft: activeModule === mod ? `3px solid ${IPS_ACCENT}` : "3px solid transparent",
      borderRadius: "0 6px 6px 0", padding: "10px 14px", cursor: "pointer",
      color: activeModule === mod ? TEXT : TEXT_DIM,
      fontSize: 13, fontWeight: activeModule === mod ? 700 : 500, transition: "all 0.15s",
      fontFamily: "'Satoshi', 'Inter', sans-serif", display: "flex", alignItems: "center", gap: 8,
      width: "100%", textAlign: "left", marginBottom: 2,
    }}>{icon}{label}</button>
  );

  // ─── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div style={{ fontFamily: "'Satoshi', 'Inter', sans-serif", background: IPS_BLUE, color: TEXT, minHeight: "100vh", display: "flex" }}>
      <style>{`@import url('https://api.fontshare.com/v2/css?f[]=satoshi@300,400,500,600,700,800,900&display=swap');@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');::-webkit-scrollbar{width:6px}::-webkit-scrollbar-track{background:${IPS_BLUE}}::-webkit-scrollbar-thumb{background:${BORDER};border-radius:3px}*{box-sizing:border-box;margin:0;padding:0}.sidebar-nav:hover{background:rgba(87,181,200,0.06)!important}.card:hover{border-color:rgba(87,181,200,0.25)!important;box-shadow:0 4px 16px rgba(0,0,0,0.2)!important}button:active{transform:scale(0.98)}input[type="date"],input[type="time"]{cursor:pointer}input[type="date"]::-webkit-calendar-picker-indicator,input[type="time"]::-webkit-calendar-picker-indicator{position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;cursor:pointer}input[type="date"],input[type="time"]{position:relative}select option{background:#112F45;color:#F6F7F7}@media(max-width:768px){aside{position:fixed!important;left:-240px;transition:left 0.25s ease!important;z-index:200!important}aside.open{left:0!important}main{margin-left:0!important}.mobile-hamburger{display:flex!important}.mobile-close{display:flex!important}.mobile-overlay{display:block!important}.page-header{padding:16px 16px 12px!important}.page-content{padding:12px 16px!important}h1{font-size:18px!important}}`}</style>

      {/* Mobile overlay */}
      {sidebarOpen && <div onClick={() => setSidebarOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 199, display: "none" }} className="mobile-overlay" />}

      {/* SIDEBAR */}
      <aside className={sidebarOpen ? "open" : ""} style={{ width: 240, minWidth: 240, background: SURFACE, borderRight: `1px solid ${BORDER}`, display: "flex", flexDirection: "column", height: "100vh", position: "sticky", top: 0, zIndex: 200 }}>
        {/* Logo */}
        <div style={{ padding: "20px 20px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <img src={ipsLogoWhite} alt="Iceland Port Services" style={{ height: 28 }} />
          <button onClick={() => setSidebarOpen(false)} className="mobile-close" style={{ display: "none", background: "none", border: "none", color: TEXT_DIM, cursor: "pointer", padding: 4 }}><IconX /></button>
        </div>

        {/* Module selector */}
        <div style={{ padding: "0 0 0 0", marginBottom: 4 }}>
          <div style={{ fontSize: 9, textTransform: "uppercase", letterSpacing: 2, color: TEXT_DIM, fontFamily: "JetBrains Mono", padding: "4px 16px 6px", fontWeight: 500 }}>Modules</div>
          <ModuleTab label="Market Intel" mod="market" icon={<IconChart />} />
          <ModuleTab label="Workspace" mod="workspace" icon={<IconClipboard />} />
          <ModuleTab label="Outreach" mod="outreach" icon={<IconTarget />} />
          {accessLevel === "ceo" && <ModuleTab label="CFO Workspace" mod="cfo" icon={<IconFinance />} />}
        </div>

        {/* Divider */}
        <div style={{ height: 1, background: BORDER, margin: "8px 16px" }} />

        {/* Sub navigation */}
        <div style={{ flex: 1, overflowY: "auto", paddingBottom: 8 }}>
          <div style={{ fontSize: 9, textTransform: "uppercase", letterSpacing: 2, color: TEXT_DIM, fontFamily: "JetBrains Mono", padding: "8px 16px 6px", fontWeight: 500 }}>
            {activeModule === "market" ? "Views" : activeModule === "cfo" ? "Financial" : activeModule === "outreach" ? "Outreach" : "Workspace"}
          </div>
          {activeModule === "market" ? (<>
            <SidebarNav label="Overview" active={activeView === "overview"} onClick={() => setActiveView("overview")} />
            <SidebarNav label="Calendar" active={activeView === "calendar"} onClick={() => setActiveView("calendar")} />
            <SidebarNav label="Crunch Calendar" active={activeView === "crunch"} onClick={() => setActiveView("crunch")} />
<SidebarNav label="Port Calendar" active={activeView === "portcal"} onClick={() => setActiveView("portcal")} />
            <SidebarNav label="Equipment" active={activeView === "equipment"} onClick={() => setActiveView("equipment")} />
            <SidebarNav label="Operations" active={activeView === "operations"} onClick={() => setActiveView("operations")} />
            <SidebarNav label="Fleet Intel" active={activeView === "fleet"} onClick={() => setActiveView("fleet")} />
          </>) : activeModule === "cfo" ? (<>
            <SidebarNav label="Dashboard" active={cfoView === "dashboard"} onClick={() => setCfoView("dashboard")} />
            <SidebarNav label="Contracts" active={cfoView === "contracts"} onClick={() => setCfoView("contracts")} badge={cfoStats.activeContracts > 0 ? (<span style={{ background: IPS_SUCCESS, color: "#000", fontSize: 9, fontWeight: 700, borderRadius: 10, padding: "1px 6px", minWidth: 16, textAlign: "center", lineHeight: "14px", fontFamily: "JetBrains Mono" }}>{cfoStats.activeContracts}</span>) : null} />
            <SidebarNav label="Invoices" active={cfoView === "invoices"} onClick={() => setCfoView("invoices")} />
            <SidebarNav label="Expenses" active={cfoView === "expenses"} onClick={() => setCfoView("expenses")} />
            <SidebarNav label="Staff" active={cfoView === "staff"} onClick={() => setCfoView("staff")} />
            <SidebarNav label="Settings" active={cfoView === "payday"} onClick={() => setCfoView("payday")} badge={cfoStats.paydayConnected === true ? (<span style={{ width: 6, height: 6, borderRadius: "50%", background: IPS_SUCCESS, display: "inline-block" }} />) : cfoStats.paydayConnected === false ? (<span style={{ width: 6, height: 6, borderRadius: "50%", background: IPS_DANGER, display: "inline-block" }} />) : null} />
          </>) : activeModule === "outreach" ? (<>
            <SidebarNav label="Útgerðir" active onClick={() => {}} />
          </>) : (<>
            <SidebarNav label="⚡ Quick Log" active={wsView === "quicklog"} onClick={() => setWsView("quicklog")} />
            <SidebarNav label="Calendar" active={wsView === "calendar"} onClick={() => setWsView("calendar")} />
            <SidebarNav label="Jobs" active={wsView === "jobs"} onClick={() => setWsView("jobs")} />
            <SidebarNav label="Tasks" active={wsView === "tasks"} onClick={() => setWsView("tasks")} badge={draftCount > 0 ? (<span style={{ background: "#F59E0B", color: "#000", fontSize: 9, fontWeight: 700, borderRadius: 10, padding: "1px 6px", minWidth: 16, textAlign: "center", lineHeight: "14px", fontFamily: "JetBrains Mono" }}>{draftCount}</span>) : null} />
            <SidebarNav label="Dashboard" active={wsView === "dashboard"} onClick={() => setWsView("dashboard")} />
          </>)}
        </div>

        {/* Bottom: badge + sign out */}
        <div style={{ padding: "12px 16px", borderTop: `1px solid ${BORDER}` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: onLogout ? 10 : 0 }}>
            <div style={{ fontSize: 9, padding: "3px 8px", borderRadius: 4, background: accessLevel === "ceo" ? "rgba(239,68,68,0.15)" : "rgba(87,181,200,0.1)", color: accessLevel === "ceo" ? IPS_DANGER : IPS_ACCENT, fontFamily: "JetBrains Mono", fontWeight: 600, textTransform: "uppercase" }}>
              {accessLevel === "ceo" ? "CEO Access" : "Team Access"}
            </div>
            {onChangePassword && (
              <button onClick={onChangePassword} style={{ background: "none", border: "none", color: TEXT_DIM, fontSize: 10, cursor: "pointer", fontFamily: "JetBrains Mono", padding: 0 }}>Change password</button>
            )}
          </div>
          {onLogout && (
            <button onClick={onLogout} className="sidebar-nav" style={{ background: "rgba(255,255,255,0.03)", borderTop: "none", borderRight: "none", borderBottom: "none", borderLeft: "3px solid transparent", borderRadius: "0 6px 6px 0", padding: "8px 14px", cursor: "pointer", color: TEXT_DIM, fontSize: 12, fontFamily: "'Satoshi', 'Inter', sans-serif", width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 8 }}>
              <IconLogout /> Sign Out
            </button>
          )}
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main style={{ flex: 1, overflowY: "auto", height: "100vh" }}>
        {/* Page header */}
        <div className="page-header" style={{ padding: "20px 28px 16px", marginBottom: 4, display: "flex", alignItems: "flex-start", gap: 12, borderBottom: `1px solid ${BORDER}` }}>
          <button onClick={() => setSidebarOpen(true)} className="mobile-hamburger" style={{ display: "none", background: "none", border: "none", color: TEXT, cursor: "pointer", padding: 4, marginTop: 2 }}><IconMenu /></button>
          <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>{activeModule === "market" ? "MARKET INTELLIGENCE" : activeModule === "cfo" ? "CFO Workspace" : activeModule === "outreach" ? "Outreach" : "Workspace"}</h1>
          <div style={{ fontSize: 12, color: TEXT_DIM, fontFamily: "JetBrains Mono" }}>{activeModule === "market" ? `Reykjavík · ${marketYear} Season · ${marketCalls.length} port calls` : activeModule === "cfo" ? "Financial Management & Analysis" : activeModule === "outreach" ? "Botnþrif · Sala til útgerða" : "Task & Project Management"}</div>
          </div>
          {activeModule === "market" && (
            <div style={{ marginLeft: 8, display: "flex", gap: 4, alignSelf: "center" }}>
              {[2026, 2027].map(y => (
                <button key={y} onClick={() => setMarketYear(y)} style={{
                  padding: "6px 14px", borderRadius: 8, cursor: "pointer",
                  background: marketYear === y ? "rgba(87,181,200,0.15)" : "rgba(255,255,255,0.03)",
                  border: `1px solid ${marketYear === y ? IPS_ACCENT : BORDER}`,
                  color: marketYear === y ? IPS_ACCENT : TEXT_DIM,
                  fontSize: 13, fontWeight: 700, fontFamily: "JetBrains Mono",
                }}>{y}</button>
              ))}
            </div>
          )}
        </div>

        <div className="page-content" style={{ padding: "20px 28px", maxWidth: (activeModule === "market" || (activeModule === "workspace" && wsView === "calendar")) ? "none" : 1440 }}>

        {/* MODULE RENDERING */}
        {activeModule === "market" && (
          <MarketIntel portCalls={marketCalls} activeView={activeView} projections={projections} year={marketYear} />
        )}

        {activeModule === "workspace" && (
          <Workspace wsView={wsView} activeModule={activeModule} onDraftCountChange={setDraftCount} />
        )}

        {activeModule === "outreach" && <Outreach />}

        {activeModule === "cfo" && (
          <CFOWorkspace cfoView={cfoView} activeModule={activeModule} portCalls={portCalls} onStatsChange={setCfoStats} />
        )}

        {/* FOOTER */}
        <div style={{ marginTop: 24, padding: "16px 0", borderTop: `1px solid ${BORDER}`, display: "flex", justifyContent: "space-between", fontSize: 11, color: TEXT_DIM }}>
          <span>{activeModule === "market" ? "Source: DOKK portal · Corrected Feb 2026 · Tiered (T): <300p=1× · 300–600p=3× · 600–1200p=6× · 1200+p=11× · 🌙 = overnight" : activeModule === "cfo" ? "CEO-only · Financial data is confidential" : activeModule === "outreach" ? "IPS Outreach · Sameiginlegt fyrir Jón & Tristan" : "IPS Workspace · Shared task management for Jón & Tristan"}</span>
          <span style={{ fontFamily: "JetBrains Mono" }}>{activeModule === "market" ? "IPS Market Intelligence v3.0" : activeModule === "cfo" ? "IPS CFO Workspace v1.0" : activeModule === "outreach" ? "IPS Outreach v1.0" : "IPS Workspace v1.0"}</span>
        </div>
        </div>
      </main>
    </div>
  );
}
