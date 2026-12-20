import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Check, Globe, Navigation, Play, RefreshCw, ShieldAlert } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ApiError, havenApi } from "../api/client";
import {
  ContextualIntelDrawer,
  type ContextualSelection,
} from "../components/ContextualIntelDrawer";
import { DemoModeOverlay } from "../components/DemoModeOverlay";
import { MapLibre3DCanvas } from "../components/MapLibre3DCanvas";
import { StatusBadge } from "../components/StatusBadge";
import { DEMO_ORIGIN, DEMO_SHELTER_ID } from "../demo/demoScenario";
import { useDoomfallSimulation } from "../demo/demoSimulationController";
import type {
  AuthSession,
  DashboardSummary,
  DisasterIncident,
  DispatchOverview,
  PopulationOverlay,
  RescueRequest,
  SafeZone,
} from "../types/haven";

interface CommandDashboardPageProps {
  dashboard: DashboardSummary | null;
  incidents: DisasterIncident[];
  safeZones: SafeZone[];
  overlays: PopulationOverlay[];
  rescueRequests?: RescueRequest[];
  dispatch?: DispatchOverview | null;
  loading: boolean;
  error: string | null;
  session: AuthSession;
  onRefresh: () => Promise<void>;
  onRequestAuth: () => void;
}

type IntelTab = "alerts" | "capacity" | "activity";

export function CommandDashboardPage({
  dashboard,
  incidents,
  safeZones,
  overlays,
  rescueRequests = [],
  dispatch = null,
  loading,
  error,
  session,
  onRefresh,
  onRequestAuth,
}: CommandDashboardPageProps) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<IntelTab>("alerts");
  const [ackBusy, setAckBusy] = useState<string | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);
  const [selection, setSelection] = useState<ContextualSelection>(null);

  const sim = useDoomfallSimulation({
    currentScenario: dashboard?.active_scenario ?? "INFRASTRUCTURE",
    onRefreshApp: onRefresh,
  });

  async function handleAcknowledge(alertId: string) {
    if (!session.authenticated) {
      onRequestAuth();
      return;
    }
    setAckBusy(alertId);
    setAckError(null);
    try {
      await havenApi.acknowledgeAlert(alertId);
      onRefresh();
    } catch (err) {
      setAckError(err instanceof ApiError ? err.message : "Failed to acknowledge alert.");
    } finally {
      setAckBusy(null);
    }
  }

  if (loading && !dashboard) {
    return (
      <div className="state-box" style={{ paddingTop: "120px" }}>
        <div className="mono">Synchronizing Greater Seattle 3D sector...</div>
      </div>
    );
  }

  if (error && !dashboard) {
    return (
      <div style={{ padding: "24px" }}>
        <div className="notice-banner notice-red">
          <AlertTriangle size={16} />
          <div>
            <strong>Unable to load command center:</strong> {error}
          </div>
        </div>
      </div>
    );
  }

  if (!dashboard) return null;

  const chartData = dashboard.district_breakdown.slice(0, 8).map((d) => ({
    district: d.district
      .replace("University District", "UW Dist.")
      .replace("Mercer Island", "Mercer Isl.")
      .replace("Rainier Beach", "Rainier Bch.")
      .replace("West Seattle", "W. Seattle"),
    Occupied: d.occupied_capacity,
    Available: d.remaining_capacity,
  }));

  const totalCap = Math.max(1, dashboard.total_capacity);
  const occupiedPct = Math.round(((dashboard.total_capacity - dashboard.remaining_capacity) / totalCap) * 100);

  const activeRoutes = sim.showClearRoute && sim.artifacts.routePlan ? sim.artifacts.routePlan.routes : [];
  const activeRejectedRoutes =
    sim.showRejectedRoute && sim.artifacts.routePlan ? sim.artifacts.routePlan.rejected_routes : [];

  return (
    <div className="theater-grid">
      {/* Unobstructed 3D Architectural Digital Twin Stage (Single MapLibre Instance) */}
      <section className="theater-stage" aria-label="3D sector geospatial theater">
        <MapLibre3DCanvas
          shelters={dashboard.shelters_snapshot}
          incidents={incidents}
          safeZones={safeZones}
          populationOverlays={overlays}
          rescueRequests={rescueRequests}
          layers={{
            incidents: true,
            safeZones: true,
            shelters: true,
            population: !sim.active || sim.currentStage.index >= 2,
            routes: sim.active && sim.currentStage.index >= 3,
            rescueCalls: !sim.active || sim.currentStage.index >= 5 || sim.currentStage.index === 1,
          }}
          routes={activeRoutes}
          rejectedRoutes={activeRejectedRoutes}
          showRejectedRoutes={sim.showRejectedRoute}
          selectedRouteId={sim.artifacts.routePlan?.recommended_route_id ?? null}
          originPin={sim.active && sim.currentStage.index >= 3 ? DEMO_ORIGIN : null}
          destinationShelterId={sim.active && sim.currentStage.index >= 3 ? DEMO_SHELTER_ID : null}
          focusTarget={sim.active ? sim.cameraTarget : null}
          controlsShifted={selection !== null}
          initialCenter={[-122.332, 47.606]}
          initialZoom={12.9}
          initialPitch={58}
          initialBearing={-22}
          showCameraReadout={false}
          onSelectShelter={(s) => setSelection({ kind: "shelter", data: s })}
          onSelectIncident={(partial) => {
            const full = incidents.find((i) => i.id === partial.id);
            if (full) setSelection({ kind: "incident", data: full });
          }}
          onSelectBuilding={(b) => setSelection({ kind: "building", data: b })}
          onSelectRescue={(r) => setSelection({ kind: "rescue", data: r })}
        />

        {/* Quiet Blueprint Sector Datum Plate (hidden during active Operation Doomfall HUD) */}
        {!sim.active && (
          <div className="stage-datum-strip bp-corner-ticks" aria-hidden="true">
            <span className="stage-datum-title">Greater Seattle</span>
            <span className="stage-datum-meta">3D DIGITAL TWIN · SIMULATED</span>
          </div>
        )}

        {/* Cinematic Operation Doomfall Simulation Overlay */}
        <DemoModeOverlay
          sim={sim}
          dashboard={dashboard}
          incidents={incidents}
          dispatch={dispatch}
        />

        {/* Contextual slide-in drawer over map stage ONLY on selection */}
        <ContextualIntelDrawer
          selection={selection}
          onClose={() => setSelection(null)}
          onRouteToShelter={(id) => navigate(`/evacuation?shelter=${encodeURIComponent(id)}`)}
          onOpenDispatch={() => navigate("/dispatch")}
        />

        {/* Compact Single-Row Architectural Telemetry Datum Bar (hidden when demo playback dock is active) */}
        {!sim.active && (
          <div className="compact-telemetry-bar bp-corner-ticks" aria-label="Key sector telemetry">
            <div className="telemetry-inline-item">
              <span className="telemetry-inline-k">Hazards</span>
              <span className="telemetry-inline-v critical">{dashboard.active_incidents_count}</span>
            </div>
            <div className="telemetry-inline-item">
              <span className="telemetry-inline-k">Shelters</span>
              <span className="telemetry-inline-v">
                {dashboard.operational_shelters}/{dashboard.total_shelters}
              </span>
            </div>
            <div className="telemetry-inline-item">
              <span className="telemetry-inline-k">Capacity</span>
              <span className="telemetry-inline-v emerald">{dashboard.remaining_capacity.toLocaleString()}</span>
            </div>
            <div className="telemetry-inline-item">
              <span className="telemetry-inline-k">Affected</span>
              <span className="telemetry-inline-v gold">
                {(dashboard.affected_population_total || dashboard.estimated_region_displaced).toLocaleString()}
              </span>
            </div>
            <div className="telemetry-inline-item">
              <span className="telemetry-inline-k">Rescue</span>
              <span className="telemetry-inline-v critical">{dashboard.open_rescue_requests}</span>
            </div>
          </div>
        )}
      </section>

      {/* Bauhaus × Blueprint Right Command Console */}
      <aside className="theater-intel-rail" aria-label="Sector operational feed">
        <div className="rail-editorial-head">
          <div>
            <h1 className="rail-editorial-title">Command Sector</h1>
            <div className="rail-editorial-sub">
              <span>{dashboard.active_scenario || "NORMAL"}</span>
              <span>·</span>
              <span>{dashboard.unacknowledged_alerts} unread alerts</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void onRefresh()}
            aria-label="Refresh operational data"
            style={{ minHeight: "26px", padding: "0 7px" }}
          >
            <RefreshCw size={13} />
          </button>
        </div>

        {/* One-Click OPERATION DOOMFALL Entry Point */}
        <div className="doomfall-trigger-wrap">
          <button
            type="button"
            className={`doomfall-launch-btn bp-corner-ticks ${sim.active ? "running" : ""}`}
            onClick={() => {
              if (sim.active) void sim.exit();
              else {
                setSelection(null);
                void sim.start();
              }
            }}
            aria-label={sim.active ? "Exit Operation Doomfall simulation" : "Initialize Operation Doomfall 160-second simulation"}
          >
            <div className="doomfall-launch-top">
              <span className="doomfall-launch-badge">
                <ShieldAlert size={13} />
                OPERATION DOOMFALL
              </span>
              <span className="mono doomfall-duration-tag">
                {sim.active ? "ACTIVE · 7 STAGES" : "02:40 · 7 STAGES"}
              </span>
            </div>
            <div className="doomfall-launch-cta">
              <Play size={13} />
              <span>{sim.active ? "EXIT SIMULATION & RESTORE" : "INITIALIZE SIMULATION"}</span>
            </div>
            <div className="doomfall-launch-note">
              Simulated one-click emergency response demo over real Seattle data.
            </div>
          </button>
        </div>

        <div className="rail-kpi-band" aria-label="Sector summary metrics">
          <div className="rail-kpi-cell">
            <span className="rail-kpi-label">Occupancy</span>
            <span className="rail-kpi-num" style={{ color: occupiedPct >= 85 ? "var(--color-red-bright)" : "var(--color-gold-bright)" }}>
              {occupiedPct}%
            </span>
          </div>
          <div className="rail-kpi-cell">
            <span className="rail-kpi-label">Open Beds</span>
            <span className="rail-kpi-num" style={{ color: "var(--color-holo)" }}>
              {dashboard.remaining_capacity.toLocaleString()}
            </span>
          </div>
          <div className="rail-kpi-cell">
            <span className="rail-kpi-label">911 Queue</span>
            <span className="rail-kpi-num" style={{ color: dashboard.open_rescue_requests > 0 ? "var(--color-red-bright)" : "var(--color-silver-bright)" }}>
              {dashboard.open_rescue_requests}
            </span>
          </div>
        </div>

        <div className="intel-tabs" role="tablist" aria-label="Intelligence tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "alerts"}
            data-active={activeTab === "alerts"}
            className={`intel-tab ${activeTab === "alerts" ? "active" : ""}`}
            onClick={() => setActiveTab("alerts")}
          >
            Alert Outbox ({dashboard.unacknowledged_alerts})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "capacity"}
            data-active={activeTab === "capacity"}
            className={`intel-tab ${activeTab === "capacity" ? "active" : ""}`}
            onClick={() => setActiveTab("capacity")}
          >
            Capacity
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "activity"}
            data-active={activeTab === "activity"}
            className={`intel-tab ${activeTab === "activity" ? "active" : ""}`}
            onClick={() => setActiveTab("activity")}
          >
            Activity
          </button>
        </div>

        <div className="intel-scroll">
          {activeTab === "alerts" && (
            <>
              {ackError && (
                <div style={{ padding: "10px 12px" }}>
                  <div className="notice-banner notice-red">{ackError}</div>
                </div>
              )}
              {dashboard.recent_alerts.map((alert) => (
                <article key={alert.id} className="ledger-item">
                  <div className="ledger-top">
                    <StatusBadge value={alert.severity} />
                    {!alert.acknowledged ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ minHeight: "22px", padding: "0 6px", fontSize: "11px" }}
                        disabled={ackBusy === alert.id}
                        onClick={() => handleAcknowledge(alert.id)}
                      >
                        <Check size={12} />
                        {ackBusy === alert.id ? "..." : "Ack"}
                      </button>
                    ) : (
                      <span className="mono" style={{ fontSize: "10px", color: "var(--color-silver-dim)" }}>
                        ACK
                      </span>
                    )}
                  </div>
                  <div className="ledger-title">{alert.title}</div>
                  <div className="ledger-body">{alert.message}</div>
                  <div className="ledger-meta">
                    {alert.id} · {alert.sector} · {new Date(alert.issued_at).toISOString().slice(11, 16)}Z
                  </div>
                </article>
              ))}
            </>
          )}

          {activeTab === "capacity" && (
            <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: "14px" }}>
              <div style={{ height: "260px", width: "100%" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} layout="vertical" margin={{ top: 2, right: 10, left: 0, bottom: 2 }}>
                    <CartesianGrid stroke="rgba(25,211,162,0.08)" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fill: "#7f9089", fontSize: 10, fontFamily: "IBM Plex Mono" }}
                      axisLine={{ stroke: "rgba(25,211,162,0.18)" }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="district"
                      width={84}
                      tick={{ fill: "#aab8b2", fontSize: 10.5 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#060a09",
                        border: "1px solid rgba(25,211,162,0.38)",
                        borderRadius: "1px",
                        fontSize: "11.5px",
                        color: "#e8efec",
                      }}
                    />
                    <Bar dataKey="Occupied" stackId="cap" fill="#b69a62" isAnimationActive={false} />
                    <Bar dataKey="Available" stackId="cap" fill="#19d3a2" radius={[0, 1, 1, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mono" style={{ display: "flex", justifyContent: "space-between", fontSize: "10.5px", color: "var(--color-silver-dim)" }}>
                <span>Gold: Occupied</span>
                <span>Emerald: Open</span>
              </div>
              <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "8px", display: "flex", flexDirection: "column", gap: "2px" }}>
                <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--color-silver-muted)", padding: "2px 6px 6px" }}>
                  Top available shelters
                </div>
                {[...dashboard.shelters_snapshot]
                  .sort((a, b) => b.remaining_capacity - a.remaining_capacity)
                  .slice(0, 4)
                  .map((s) => (
                    <Link
                      key={s.id}
                      to={`/evacuation?shelter=${encodeURIComponent(s.id)}`}
                      className="clean-item-row"
                      style={{ textDecoration: "none" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-gold-bright)" }}>
                          {s.id}
                        </span>
                        <span className="mono" style={{ fontSize: "11px", color: "var(--color-holo)" }}>
                          {s.remaining_capacity} open
                        </span>
                      </div>
                      <span style={{ fontSize: "12px", color: "var(--color-silver-bright)" }}>{s.name}</span>
                    </Link>
                  ))}
              </div>
            </div>
          )}

          {activeTab === "activity" && (
            <>
              {dashboard.recent_activity.map((act) => (
                <div key={act.id} className="ledger-item">
                  <div className="ledger-top">
                    <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-gold-bright)" }}>
                      {act.actor}
                    </span>
                    <span className="mono" style={{ fontSize: "10px", color: "var(--color-silver-dim)" }}>
                      {new Date(act.created_at).toISOString().slice(11, 19)}Z
                    </span>
                  </div>
                  <div className="ledger-body" style={{ color: "var(--color-silver-bright)" }}>
                    {act.summary}
                  </div>
                  {act.entity_ref && <div className="ledger-meta">REF: {act.entity_ref}</div>}
                </div>
              ))}
            </>
          )}
        </div>

        <div className="intel-actions-bar">
          <Link to="/map" className="btn btn-sm">
            <Globe size={13} />
            3D Atlas
          </Link>
          <Link to="/evacuation" className="btn btn-primary btn-sm">
            <Navigation size={13} />
            Plan Route
          </Link>
        </div>
      </aside>
    </div>
  );
}
