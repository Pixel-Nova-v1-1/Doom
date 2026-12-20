import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  Bell,
  Building2,
  ChevronDown,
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
  UserCheck,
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

const CORE_NAV = [
  { to: "/", label: "Command Center", icon: LayoutDashboard, exact: true },
  { to: "/map", label: "Crisis Intelligence", icon: Globe },
  { to: "/evacuation", label: "Evacuation Planner", icon: Compass },
  { to: "/dispatch", label: "Smart 911 Dispatch", icon: Siren },
];

const NETWORK_NAV = [
  { to: "/shelters", label: "Shelter Network", icon: Building2 },
  { to: "/populations", label: "Displaced Registry", icon: Users },
  { to: "/assistant", label: "Advisory Console", icon: Terminal },
];

const FIELD_NAV = [
  { to: "/shelter", label: "Shelter Manager", icon: ShieldCheck },
  { to: "/field", label: "Field Team", icon: Radio },
  { to: "/zone/EVZ-01", label: "Public Zone Card", icon: MapPinned },
  { to: "/checkin/GP-01", label: "Check-In", icon: UserCheck },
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
  const [fieldOpen, setFieldOpen] = useState(false);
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
    crisisLevel === "CRITICAL" || crisisLevel === "OFFLINE"
      ? "critical"
      : crisisLevel === "ELEVATED" || crisisLevel === "SYNCING"
        ? "amber"
        : "emerald";

  const isFieldRouteActive = FIELD_NAV.some((item) => location.pathname.startsWith(item.to.split("/")[1] ? `/${item.to.split("/")[1]}` : item.to));
  const showFieldItems = !railExpanded || fieldOpen || isFieldRouteActive;

  return (
    <div className={`haven-shell ${railExpanded ? "rail-expanded" : ""}`}>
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
            <HavenCrest size={24} />
            <span className="topbar-wordmark">HAVEN</span>
          </NavLink>

          <div className="topbar-datum" aria-label="Sector geographic datum">
            <span>SEA-01</span>
            <span className="topbar-datum-sep" aria-hidden="true" />
            <span className="topbar-coords">47.606°N · 122.332°W</span>
          </div>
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
            <Bell size={12} color={unackAlerts > 0 ? "#d94c4c" : "#aab8b2"} />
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
        <nav className="rail-scroll-nav">
          <div className="rail-group">
            <span className="rail-group-label">Operations</span>
            <ul className="rail-nav-list">
              {CORE_NAV.map(({ to, label, icon: Icon, exact }) => (
                <li key={to} style={{ width: "100%", display: "flex", justifyContent: "center" }}>
                  <NavLink
                    to={to}
                    end={exact}
                    title={!railExpanded ? label : undefined}
                    aria-label={label}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`}
                  >
                    <Icon size={16} strokeWidth={1.7} style={{ flexShrink: 0 }} />
                    <span className="rail-label">{label}</span>
                    {to === "/dispatch" && openRescueCount > 0 && !railExpanded && (
                      <span className="rail-alert-dot" aria-hidden="true" />
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>

          <div className="rail-group-divider" aria-hidden="true" />

          <div className="rail-group">
            <span className="rail-group-label">Coordination</span>
            <ul className="rail-nav-list">
              {NETWORK_NAV.map(({ to, label, icon: Icon }) => (
                <li key={to} style={{ width: "100%", display: "flex", justifyContent: "center" }}>
                  <NavLink
                    to={to}
                    title={!railExpanded ? label : undefined}
                    aria-label={label}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`}
                  >
                    <Icon size={16} strokeWidth={1.7} style={{ flexShrink: 0 }} />
                    <span className="rail-label">{label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>

          <div className="rail-group-divider" aria-hidden="true" />

          <div className="rail-group">
            <button
              type="button"
              className="rail-group-toggle"
              aria-expanded={showFieldItems}
              onClick={() => setFieldOpen((v) => !v)}
            >
              <span>Field Views</span>
              {showFieldItems ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
            {showFieldItems && (
              <ul className="rail-nav-list">
                {FIELD_NAV.map(({ to, label, icon: Icon }) => (
                  <li key={to} style={{ width: "100%", display: "flex", justifyContent: "center" }}>
                    <NavLink
                      to={to}
                      title={!railExpanded ? label : undefined}
                      aria-label={label}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) => `rail-link ${isActive ? "active" : ""}`}
                    >
                      <Icon size={16} strokeWidth={1.7} style={{ flexShrink: 0 }} />
                      <span className="rail-label">{label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </nav>

        <div className="rail-bottom">
          <div className="rail-sim-note">
            <strong
              className="mono"
              style={{ fontSize: "9.5px", color: "var(--color-gold-bright)", display: "block", marginBottom: 3 }}
            >
              SIMULATED DATASET
            </strong>
            Operation Doomfall scenarios, surge depth, building triage, and Smart 911 calls are
            simulated over real Seattle OSM geometry.
          </div>
          <button
            type="button"
            className="rail-toggle-btn"
            onClick={() => setRailExpanded((v) => !v)}
            aria-label={railExpanded ? "Collapse navigation rail" : "Expand navigation rail"}
          >
            {railExpanded ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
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
