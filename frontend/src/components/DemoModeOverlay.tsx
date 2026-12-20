import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  Siren,
  Users,
  X,
} from "lucide-react";
import type { DoomfallSimulationState } from "../demo/demoSimulationController";
import { formatClockMMSS } from "../demo/demoTimeline";
import type { DashboardSummary, DisasterIncident, DispatchOverview } from "../types/haven";
import { DemoTimeline } from "./DemoTimeline";
import { HavenCrest } from "./HavenCrest";

interface DemoModeOverlayProps {
  sim: DoomfallSimulationState;
  dashboard: DashboardSummary;
  incidents: DisasterIncident[];
  dispatch: DispatchOverview | null;
}

const DISPATCH_STEPS = [
  "SOS RECEIVED",
  "LOCATION VERIFIED",
  "RESOURCE SEARCH COMPLETED",
  "UNIT ASSIGNED",
  "DISPATCH CONFIRMED",
];

export function DemoModeOverlay({
  sim,
  dashboard,
  incidents,
  dispatch,
}: DemoModeOverlayProps) {
  if (!sim.active) return null;

  const { currentStage, artifacts } = sim;
  const activeDispatch = artifacts.dispatchOverview || dispatch;
  const affectedDistrictsCount = new Set(
    dashboard.shelters_snapshot.filter((s) => s.occupancy_percent >= 50).map((s) => s.district),
  ).size;
  const totalAffectedArea = incidents.reduce((sum, i) => sum + i.affected_area_km2, 0);
  const totalAffectedPop = incidents.reduce((sum, i) => sum + i.estimated_affected_population, 0);

  const primaryRejected = artifacts.routePlan?.rejected_routes?.[0] ?? null;
  const primaryClear = artifacts.routePlan?.routes?.[0] ?? null;
  const activeShelter =
    artifacts.postShelterSnapshot ||
    artifacts.preShelterSnapshot ||
    dashboard.shelters_snapshot.find((s) => s.id === "SHL-001") ||
    null;

  return (
    <>
      {/* Top-Left Non-Obstructive Stage Intelligence Card */}
      {!sim.showBrandReveal && (
        <motion.section
          key={currentStage.id}
          className="demo-stage-hud bp-corner-ticks"
          aria-live="polite"
          aria-label="Operation Doomfall stage telemetry"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="demo-hud-kicker">
            <span className="demo-sim-pill">
              <span className="signal-dot critical" />
              SIMULATED DEMO · STAGE {currentStage.index}/7
            </span>
            <span className="mono" style={{ fontSize: "10px", color: "var(--color-silver-dim)" }}>
              {formatClockMMSS(currentStage.startSec)}–{formatClockMMSS(currentStage.endSec)}
            </span>
          </div>

          <h2 className="demo-hud-headline">{currentStage.headline}</h2>
          <div className="demo-hud-subheadline">{currentStage.subheadline}</div>
          <p className="demo-hud-desc">{currentStage.description}</p>

          {sim.busyStage === currentStage.index && (
            <div className="demo-hud-loading mono">Executing live backend operation...</div>
          )}

          {artifacts.lastError && (
            <div className="notice-banner notice-red" style={{ marginTop: "8px", padding: "6px 9px", fontSize: "11px" }}>
              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{artifacts.lastError}</span>
            </div>
          )}

          {/* Stage-Specific Live Backend Dossier */}
          {currentStage.index === 1 && (
            <div className="demo-dossier-grid">
              <div className="demo-dossier-cell">
                <span>Status</span>
                <strong className="mono" style={{ color: "var(--color-red-bright)" }}>
                  {dashboard.crisis_level}
                </strong>
              </div>
              <div className="demo-dossier-cell">
                <span>Active Hazards</span>
                <strong className="mono">{incidents.length} zones</strong>
              </div>
              <div className="demo-dossier-cell">
                <span>Est. Affected (Sim)</span>
                <strong className="mono" style={{ color: "var(--color-gold-bright)" }}>
                  {totalAffectedPop.toLocaleString()}
                </strong>
              </div>
            </div>
          )}

          {currentStage.index === 2 && (
            <div className="demo-dossier-stack">
              <div className="demo-dossier-grid">
                <div className="demo-dossier-cell">
                  <span>Affected Area (Sim)</span>
                  <strong className="mono">{totalAffectedArea.toFixed(1)} km²</strong>
                </div>
                <div className="demo-dossier-cell">
                  <span>Affected Districts</span>
                  <strong className="mono">{affectedDistrictsCount} sectors</strong>
                </div>
                <div className="demo-dossier-cell">
                  <span>Shelters Online</span>
                  <strong className="mono" style={{ color: "var(--color-holo)" }}>
                    {dashboard.operational_shelters}/{dashboard.total_shelters}
                  </strong>
                </div>
              </div>
              <div className="demo-hazard-chips">
                {incidents.slice(0, 4).map((inc) => (
                  <span key={inc.id} className="demo-chip">
                    <span className="mono" style={{ color: inc.hazard_type === "TSUNAMI" ? "#6ec4f7" : "var(--color-red-bright)" }}>
                      {inc.code}
                    </span>{" "}
                    {inc.hazard_type}
                  </span>
                ))}
              </div>
            </div>
          )}

          {currentStage.index === 3 && (
            <div className="demo-dossier-stack">
              {primaryRejected && sim.showRejectedRoute && (
                <div className="demo-route-box rejected">
                  <div className="demo-route-head">
                    <Ban size={13} color="#ee7474" />
                    <span className="mono">INITIAL ROUTE REJECTED ({primaryRejected.distance_km} km)</span>
                  </div>
                  <div className="demo-route-note">{primaryRejected.rejection_reason}</div>
                </div>
              )}
              {primaryClear && sim.showClearRoute && (
                <div className="demo-route-box valid">
                  <div className="demo-route-head">
                    <CheckCircle2 size={13} color="#19d3a2" />
                    <span className="mono">
                      ALTERNATIVE CLEAR · {primaryClear.distance_km} km · {primaryClear.duration_minutes} min
                    </span>
                  </div>
                  <div className="demo-route-note">
                    {artifacts.routeUsedPrecomputed
                      ? "Precomputed validated OSRM road-route fixture (live OSRM unreachable)."
                      : "Live OSRM road detour validated clear of configured hazard buffers."}
                  </div>
                </div>
              )}
            </div>
          )}

          {currentStage.index === 4 && activeShelter && (
            <div className="demo-dossier-stack">
              <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12px", fontWeight: 600 }}>
                <Building2 size={13} color="#19d3a2" />
                <span>{activeShelter.name}</span>
                <span className="mono" style={{ fontSize: "10px", color: "var(--color-gold-bright)" }}>
                  {activeShelter.id}
                </span>
              </div>
              <div className="demo-dossier-grid">
                <div className="demo-dossier-cell">
                  <span>Total Capacity</span>
                  <strong className="mono">{activeShelter.total_capacity}</strong>
                </div>
                <div className="demo-dossier-cell">
                  <span>Occupied</span>
                  <strong className="mono" style={{ color: "var(--color-gold-bright)" }}>
                    {activeShelter.occupied_capacity}
                  </strong>
                </div>
                <div className="demo-dossier-cell">
                  <span>Available</span>
                  <strong className="mono" style={{ color: "var(--color-holo)" }}>
                    {activeShelter.remaining_capacity}
                  </strong>
                </div>
              </div>
              {artifacts.registrationResult && (
                <div className="demo-route-box valid">
                  <div className="demo-route-head">
                    <CheckCircle2 size={13} color="#19d3a2" />
                    <span className="mono">
                      CONFIRMED · {artifacts.registrationResult.registration.public_ref} (+6 BEDS LOCKED)
                    </span>
                  </div>
                  <div className="demo-route-note">
                    Atomic SQLite transaction committed · Remaining at {activeShelter.id}:{" "}
                    {artifacts.registrationResult.shelter_remaining_capacity} beds.
                  </div>
                </div>
              )}
            </div>
          )}

          {currentStage.index === 5 && (
            <div className="demo-dossier-stack">
              <div className="demo-route-box rejected" style={{ marginBottom: "2px" }}>
                <div className="demo-route-head">
                  <Siren size={13} color="#ee7474" />
                  <span className="mono">
                    {artifacts.sosRequest?.public_ref || "SOS-001"} · CRITICAL · 4 PEOPLE (SIMULATED)
                  </span>
                </div>
                <div className="demo-route-note">
                  First Hill / 4th Ave · Structural Collapse · Not connected to real 911
                </div>
              </div>

              <div className="demo-dispatch-steps">
                {DISPATCH_STEPS.map((label, idx) => {
                  const stepNum = idx + 1;
                  const reached = sim.dispatchSequenceStep >= stepNum;
                  return (
                    <div key={label} className={`demo-dispatch-step ${reached ? "reached" : ""}`}>
                      <span className="demo-step-dot" />
                      <span className="mono">{label}</span>
                    </div>
                  );
                })}
              </div>

              {artifacts.sosShortageMessage ? (
                <div className="notice-banner notice-amber" style={{ padding: "6px 9px", fontSize: "11px" }}>
                  {artifacts.sosShortageMessage}
                </div>
              ) : (
                artifacts.sosAllocated &&
                activeDispatch && (
                  <div className="demo-route-box valid">
                    <div className="demo-route-head">
                      <CheckCircle2 size={13} color="#19d3a2" />
                      <span className="mono">
                        UNITS LOCKED ·{" "}
                        {artifacts.sosAllocated.allocations
                          .map((a) => `${a.unit_ids.join(" + ")} · ${a.personnel_count} staff · ${a.kits_count} kits`)
                          .join(" | ")}
                      </span>
                    </div>
                    <div className="demo-route-note">
                      Remaining fleet: {activeDispatch.available_vehicles} veh · {activeDispatch.available_medical_teams} med ·{" "}
                      {activeDispatch.available_personnel} staff · {activeDispatch.available_kits} kits
                    </div>
                  </div>
                )
              )}
            </div>
          )}

          {currentStage.index === 6 && (
            <div className="demo-dossier-stack">
              <div className="demo-dossier-grid">
                <div className="demo-dossier-cell">
                  <span>Open Shelter Beds</span>
                  <strong className="mono" style={{ color: "var(--color-holo)" }}>
                    {dashboard.remaining_capacity.toLocaleString()}
                  </strong>
                </div>
                <div className="demo-dossier-cell">
                  <span>Active 911 Calls</span>
                  <strong className="mono" style={{ color: "var(--color-red-bright)" }}>
                    {dashboard.open_rescue_requests}
                  </strong>
                </div>
                <div className="demo-dossier-cell">
                  <span>Fleet Available</span>
                  <strong className="mono">
                    {activeDispatch ? `${activeDispatch.available_vehicles}V / ${activeDispatch.available_boats}B` : "—"}
                  </strong>
                </div>
              </div>
              {artifacts.recentRegistrations.length > 0 && (
                <div className="demo-registry-preview">
                  <div className="mono" style={{ fontSize: "9.5px", color: "var(--color-silver-dim)", marginBottom: "4px", display: "flex", alignItems: "center", gap: "5px" }}>
                    <Users size={11} /> LATEST DISPLACED REGISTRY ENTRIES
                  </div>
                  {artifacts.recentRegistrations.slice(0, 3).map((reg) => {
                    const isDemo = reg.origin_location.includes("[DOOMFALL-DEMO]") || reg.priority_needs.includes("[DOOMFALL-DEMO]");
                    return (
                      <div key={reg.id} className={`demo-reg-row ${isDemo ? "highlight" : ""}`}>
                        <span className="mono" style={{ color: isDemo ? "var(--color-holo)" : "var(--color-gold-bright)" }}>
                          {reg.public_ref}
                        </span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {reg.shelter_name}
                        </span>
                        <span className="mono">{reg.group_size}p</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {currentStage.index === 7 && (
            <div className="demo-dossier-grid">
              <div className="demo-dossier-cell">
                <span>Hazards Tracked</span>
                <strong className="mono" style={{ color: "var(--color-red-bright)" }}>
                  {incidents.length}
                </strong>
              </div>
              <div className="demo-dossier-cell">
                <span>Beds Available</span>
                <strong className="mono" style={{ color: "var(--color-holo)" }}>
                  {dashboard.remaining_capacity.toLocaleString()}
                </strong>
              </div>
              <div className="demo-dossier-cell">
                <span>Rescue Ops</span>
                <strong className="mono" style={{ color: "var(--color-gold-bright)" }}>
                  {dashboard.open_rescue_requests} active
                </strong>
              </div>
            </div>
          )}
        </motion.section>
      )}

      {/* Full-Screen Final HAVEN Brand Presentation (152s–160s & Completed) */}
      <AnimatePresence>
        {sim.showBrandReveal && (
          <motion.div
            className="demo-brand-reveal"
            role="dialog"
            aria-label="HAVEN Operation Doomfall completion presentation"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55 }}
          >
            <div className="demo-brand-card bp-corner-ticks">
              <HavenCrest size={54} />
              <div className="mono" style={{ fontSize: "11px", letterSpacing: "0.22em", color: "var(--color-holo)" }}>
                HAVEN · OPERATIONAL STATUS VERIFIED
              </div>
              <h2 className="demo-brand-quote">
                “WHEN CIVILIZATION FALLS, FINDING SAFETY SHOULD NEVER BE LEFT TO CHANCE.”
              </h2>
              <div className="demo-brand-metrics">
                <div>
                  <span className="mono">{incidents.length}</span>
                  <small>Hazards Mapped</small>
                </div>
                <div>
                  <span className="mono">{dashboard.operational_shelters}/{dashboard.total_shelters}</span>
                  <small>Shelters Online</small>
                </div>
                <div>
                  <span className="mono">{dashboard.remaining_capacity.toLocaleString()}</span>
                  <small>Open Beds</small>
                </div>
                <div>
                  <span className="mono">{dashboard.open_rescue_requests}</span>
                  <small>Rescue Ops</small>
                </div>
              </div>
              <div style={{ display: "flex", gap: "10px", marginTop: "6px" }}>
                <button type="button" className="btn btn-primary" onClick={() => void sim.replay()}>
                  <Play size={14} />
                  Replay Operation Doomfall
                </button>
                <button type="button" className="btn" onClick={() => void sim.exit()}>
                  <RotateCcw size={14} />
                  Reset &amp; Exit Simulation
                </button>
              </div>
              <div className="mono" style={{ fontSize: "10px", color: "var(--color-silver-dim)" }}>
                SIMULATED DEMONSTRATION · HUMANITARIAN ASSISTANCE, VERIFICATION, EVACUATION &amp; NAVIGATION NETWORK
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Cinematic Playback & 7-Stage Timeline Dock */}
      <div className="demo-control-dock bp-corner-ticks" role="region" aria-label="Operation Doomfall playback controls">
        <div className="demo-dock-buttons">
          {sim.status === "RUNNING" ? (
            <button type="button" className="btn btn-sm btn-gold" onClick={sim.pause}>
              <Pause size={12} />
              Pause
            </button>
          ) : sim.status === "PAUSED" ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={sim.resume}>
              <Play size={12} />
              Resume
            </button>
          ) : (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void sim.replay()}>
              <Play size={12} />
              Replay
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={() => void sim.reset()} disabled={sim.busyStage === 0}>
            <RotateCcw size={12} />
            Reset
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void sim.exit()}>
            <X size={13} />
            Exit
          </button>
        </div>

        <DemoTimeline
          currentStage={currentStage}
          elapsedSec={sim.elapsedSec}
          remainingSec={sim.remainingSec}
          overallProgress={sim.overallProgress}
          stageProgress={sim.stageProgress}
          onJumpToStage={sim.jumpToStage}
        />
      </div>
    </>
  );
}
