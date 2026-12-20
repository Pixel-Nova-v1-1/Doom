import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Check, Globe, Navigation, RefreshCw } from "lucide-react";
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
import { MapLibre3DCanvas } from "../components/MapLibre3DCanvas";
import { StatusBadge } from "../components/StatusBadge";
import type {
  AuthSession,
  DashboardSummary,
  DisasterIncident,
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
  loading: boolean;
  error: string | null;
  session: AuthSession;
  onRefresh: () => void;
  onRequestAuth: () => void;
}

type IntelTab = "alerts" | "capacity" | "activity";

export function CommandDashboardPage({
  dashboard,
  incidents,
  safeZones,
  overlays,
  rescueRequests = [],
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
      .replace("Rainier Beach", "Rainier Bch."),
    Occupied: d.occupied_capacity,
    Available: d.remaining_capacity,
  }));

  return (
    <div className="theater-grid">
      {/* Unobstructed 3D Geospatial Stage (no oversized floating title card!) */}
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
            population: true,
            routes: false,
            rescueCalls: true,
          }}
          controlsShifted={selection !== null}
          initialCenter={[-122.332, 47.606]}
          initialZoom={12.8}
          initialPitch={58}
          initialBearing={-20}
          showCameraReadout={false}
          onSelectShelter={(s) => setSelection({ kind: "shelter", data: s })}
          onSelectIncident={(partial) => {
            const full = incidents.find((i) => i.id === partial.id);
            if (full) setSelection({ kind: "incident", data: full });
          }}
          onSelectBuilding={(b) => setSelection({ kind: "building", data: b })}
          onSelectRescue={(r) => setSelection({ kind: "rescue", data: r })}
        />

        {/* Contextual slide-in drawer over map stage ONLY on selection */}
        <ContextualIntelDrawer
          selection={selection}
          onClose={() => setSelection(null)}
          onRouteToShelter={(id) => navigate(`/evacuation?shelter=${encodeURIComponent(id)}`)}
          onOpenDispatch={() => navigate("/dispatch")}
        />

        {/* Compact Single-Row Operational Telemetry Strip */}
        <div className="compact-telemetry-bar" aria-label="Key sector telemetry">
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
      </section>

      {/* Slim Hairline-Ruled Right Intelligence Feed */}
      <aside className="theater-intel-rail" aria-label="Sector operational feed">
        <div className="drawer-header-clean" style={{ padding: "10px 14px" }}>
          <h1 className="serif" style={{ margin: 0, fontSize: "20px", fontWeight: 600, lineHeight: 1.05 }}>
            Sector Feed
          </h1>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onRefresh}
            aria-label="Refresh operational data"
            style={{ minHeight: "26px", padding: "0 7px" }}
          >
            <RefreshCw size={13} />
          </button>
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
                    <CartesianGrid stroke="rgba(168,176,173,0.08)" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fill: "#8b9692", fontSize: 10, fontFamily: "IBM Plex Mono" }}
                      axisLine={{ stroke: "rgba(168,176,173,0.16)" }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="district"
                      width={78}
                      tick={{ fill: "#a8b0ad", fontSize: 10.5 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#060908",
                        border: "1px solid rgba(182,154,98,0.4)",
                        borderRadius: "2px",
                        fontSize: "11.5px",
                        color: "#e9eeec",
                      }}
                    />
                    <Bar dataKey="Occupied" stackId="cap" fill="#b69a62" isAnimationActive={false} />
                    <Bar dataKey="Available" stackId="cap" fill="#087a55" radius={[0, 2, 2, 0]} isAnimationActive={false} />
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
                        <span className="mono" style={{ fontSize: "11px", color: "#54d9ab" }}>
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
