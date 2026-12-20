import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  Bell,
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Globe,
  LayoutDashboard,
  Lock,
  Menu,
  MapPinned,
  Radio,
  RotateCcw,
  ShieldCheck,
  Siren,
  Terminal,
  Users,
  X,
} from "lucide-react";
import { HavenCrest } from "./HavenCrest";
import type { AuthSession, ScenarioDescriptor, ScenarioKey } from "../types/haven";

interface AppShellProps {
  children: ReactNode;
  crisisLevel: string;
  activeScenario: string;
  scenarios: ScenarioDescriptor[];
  scenarioBusy: boolean;
  onSelectScenario: (key: ScenarioKey) => void;
  onResetScenario: () => void;
  unackAlerts: number;
  openRescueCount: number;
  session: AuthSession;
  onOpenOperatorModal: () => void;
}

const NAV_ITEMS = [
  { to: "/", label: "Command Center", icon: LayoutDashboard, exact: true },
  { to: "/map", label: "Crisis Intelligence", icon: Globe },
  { to: "/evacuation", label: "Evacuation Planner", icon: Compass },
  { to: "/dispatch", label: "Smart 911 Dispatch", icon: Siren },
  { to: "/shelters", label: "Shelter Network", icon: Building2 },
  { to: "/populations", label: "Displaced Registry", icon: Users },
  { to: "/shelter", label: "Shelter Manager", icon: Building2 },
  { to: "/field", label: "Field Team", icon: Radio },
  { to: "/zone/EVZ-01", label: "Public Zone Card", icon: MapPinned },
  { to: "/checkin/GP-01", label: "Check-In", icon: Users },
  { to: "/assistant", label: "Advisory Console", icon: Terminal },
];

export function AppShell({
  children,
  crisisLevel,
  activeScenario,
  scenarios,
  scenarioBusy,
  onSelectScenario,
  onResetScenario,
  unackAlerts,
  openRescueCount,
  session,
  onOpenOperatorModal,
}: AppShellProps) {
  const [clock, setClock] = useState(() => formatUtcClock());
  const [railExpanded, setRailExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const isTheaterMode =
    location.pathname === "/" ||
    location.pathname === "/map" ||
    location.pathname === "/evacuation";

  useEffect(() => {
    const id = window.setInterval(() => setClock(formatUtcClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const statusTone =
    crisisLevel === "CRITICAL" ? "critical" : crisisLevel === "ELEVATED" ? "amber" : "emerald";

  return (
    <div className="haven-shell">
      <header className="haven-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={17} /> : <Menu size={17} />}
          </button>

          <NavLink to="/" className="topbar-brand">
            <HavenCrest size={25} />
            <span className="topbar-wordmark">HAVEN</span>
          </NavLink>

          <span className="topbar-coords">47.606°N · 122.332°W</span>
        </div>

        {/* Operation Doomfall Scenario Switcher */}
        <div className="topbar-center">
          <label htmlFor="doomfall-scenario" className="sr-only">
            Active Operation Doomfall scenario
          </label>
          <select
            id="doomfall-scenario"
            className={`topbar-scenario-select ${
              activeScenario === "TSUNAMI"
                ? "scenario-tsunami"
                : activeScenario === "COMBINED"
                  ? "scenario-combined"
                  : ""
            }`}
            value={activeScenario}
            disabled={scenarioBusy}
            onChange={(e) => onSelectScenario(e.target.value as ScenarioKey)}
          >
            {scenarios.length > 0 ? (
              scenarios.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name}
                </option>
              ))
            ) : (
              <option value={activeScenario}>{activeScenario}</option>
            )}
          </select>
          <button
            type="button"
            className="btn btn-sm btn-ghost hide-mobile"
            style={{ minHeight: "28px", padding: "0 7px" }}
            onClick={onResetScenario}
            disabled={scenarioBusy}
            title="Reset demo scenario and rescue inventory"
            aria-label="Reset scenario"
          >
            <RotateCcw size={13} />
          </button>
          <span className={`status-blade ${statusTone} hide-mobile`}>
            <span className={`signal-dot ${statusTone === "emerald" ? "" : statusTone}`} />
            {crisisLevel || "ONLINE"}
          </span>
        </div>

        <div className="topbar-right">
          <span className="topbar-clock" aria-label="Current UTC time">
            {clock}
          </span>
          <NavLink
            to="/"
            className="status-blade"
            aria-label={`${unackAlerts} unacknowledged emergency alerts`}
            style={{ textDecoration: "none" }}
          >
            <Bell size={12} color={unackAlerts > 0 ? "#e86868" : "#a8b0ad"} />
            <span>{unackAlerts}</span>
          </NavLink>
          <button
            type="button"
            className={`btn btn-sm ${session.authenticated ? "btn-primary" : "btn-gold"}`}
            onClick={onOpenOperatorModal}
          >
            {session.authenticated ? <ShieldCheck size={13} /> : <Lock size={13} />}
            <span>{session.authenticated ? session.username : "Operator"}</span>
          </button>
        </div>
      </header>

      <aside
        className={`haven-rail ${railExpanded ? "expanded" : ""} ${mobileOpen ? "mobile-open" : ""}`}
        aria-label="Primary navigation"
      >
        <nav style={{ width: "100%" }}>
          <ul className="rail-nav-list">
            {NAV_ITEMS.map(({ to, label, icon: Icon, exact }) => (
              <li key={to} style={{ width: "100%", display: "flex", justifyContent: "center" }}>
                <NavLink
                  to={to}
                  end={exact}
                  title={!railExpanded ? label : undefined}
                  aria-label={label}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`}
                >
                  <Icon size={17} strokeWidth={1.7} style={{ flexShrink: 0 }} />
                  <span className="rail-label">{label}</span>
                  {to === "/dispatch" && openRescueCount > 0 && !railExpanded && (
                    <span className="rail-alert-dot" aria-hidden="true" />
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="rail-bottom">
          <div className="rail-sim-note">
            <strong className="mono" style={{ fontSize: "10px", color: "var(--color-amber-bright)", display: "block", marginBottom: 3 }}>
              SIMULATION NOTICE
            </strong>
            Operation Doomfall scenarios, tsunami depth, building damage, and Smart 911 calls are
            simulated demonstration records over real Seattle geometry.
          </div>
          <button
            type="button"
            className="rail-toggle-btn"
            onClick={() => setRailExpanded((v) => !v)}
            aria-label={railExpanded ? "Collapse navigation rail" : "Expand navigation rail"}
          >
            {railExpanded ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
          </button>
        </div>
      </aside>

      <main className={`haven-main ${isTheaterMode ? "theater-mode" : "page-mode"}`} id="main-content">
        {children}
      </main>
    </div>
  );
}

function formatUtcClock(): string {
  return new Date().toISOString().slice(11, 19) + " UTC";
}
