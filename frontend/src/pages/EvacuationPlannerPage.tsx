import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Ban, CheckCircle2, MapPin, Navigation } from "lucide-react";
import { ApiError, havenApi, SEATTLE_ORIGIN_PRESETS } from "../api/client";
import { MapLibre3DCanvas } from "../components/MapLibre3DCanvas";
import { StatusBadge } from "../components/StatusBadge";
import type {
  DisasterIncident,
  PopulationOverlay,
  RescueRequest,
  RoutePlanResponse,
  SafeZone,
  SavedRoute,
  Shelter,
} from "../types/haven";

interface EvacuationPlannerPageProps {
  shelters: Shelter[];
  incidents: DisasterIncident[];
  safeZones: SafeZone[];
  overlays: PopulationOverlay[];
  rescueRequests?: RescueRequest[];
}

export function EvacuationPlannerPage({
  shelters,
  incidents,
  safeZones,
  overlays,
  rescueRequests = [],
}: EvacuationPlannerPageProps) {
  const [searchParams] = useSearchParams();
  const initialShelter = searchParams.get("shelter") || "SHL-001";

  const [originLat, setOriginLat] = useState(SEATTLE_ORIGIN_PRESETS[0].lat);
  const [originLon, setOriginLon] = useState(SEATTLE_ORIGIN_PRESETS[0].lon);
  const [originLabel, setOriginLabel] = useState(SEATTLE_ORIGIN_PRESETS[0].label);
  const [shelterId, setShelterId] = useState(initialShelter);
  const [avoidHazards, setAvoidHazards] = useState(true);
  const [showRejected, setShowRejected] = useState(true);
  const [pickOnMap, setPickOnMap] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<RoutePlanResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [history, setHistory] = useState<SavedRoute[]>([]);

  useEffect(() => {
    havenApi.getRoutes().then(setHistory).catch(() => {});
  }, [incidents.length]);

  const effectiveShelterId =
    shelters.length === 0 || shelters.some((s) => s.id === shelterId)
      ? shelterId
      : (shelters.find((s) => s.remaining_capacity > 0) || shelters[0]).id;

  const targetShelter = shelters.find((s) => s.id === effectiveShelterId) || null;
  const activeRoute = plan?.routes.find((r) => r.id === selectedRouteId) || plan?.routes[0] || null;

  function applyPreset(label: string) {
    const preset = SEATTLE_ORIGIN_PRESETS.find((p) => p.label === label);
    if (!preset) return;
    setOriginLabel(preset.label);
    setOriginLat(preset.lat);
    setOriginLon(preset.lon);
  }

  async function handlePlan(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await havenApi.planRoute({
        origin_lat: originLat,
        origin_lon: originLon,
        origin_label: originLabel.trim() || "Custom Origin",
        destination_shelter_id: effectiveShelterId,
        avoid_hazards: avoidHazards,
        save_corridor: true,
      });
      setPlan(result);
      setSelectedRouteId(result.recommended_route_id || null);
      havenApi.getRoutes().then(setHistory).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Route calculation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="evac-workspace">
      <aside className="evac-sidebar" aria-label="Hazard-aware evacuation route configuration">
        <div style={{ borderBottom: "1px solid var(--border-subtle)", paddingBottom: "12px" }}>
          <h1 className="serif" style={{ margin: 0, fontSize: "28px", fontWeight: 600, lineHeight: 1.05 }}>
            Evacuation Planner
          </h1>
          <p style={{ margin: "5px 0 0", fontSize: "12px", color: "var(--color-silver-muted)" }}>
            Strict hazard-aware routing: any path crossing buffered disaster zones is rejected and
            never recommended.
          </p>
        </div>

        <form onSubmit={handlePlan} style={{ display: "flex", flexDirection: "column", gap: "11px" }}>
          <div className="field-group">
            <label htmlFor="origin-preset" className="field-label">Origin</label>
            <select
              id="origin-preset"
              className="field-select"
              value={SEATTLE_ORIGIN_PRESETS.some((p) => p.label === originLabel) ? originLabel : ""}
              onChange={(e) => applyPreset(e.target.value)}
            >
              <option value="" disabled>Click 3D map to drop origin pin...</option>
              {SEATTLE_ORIGIN_PRESETS.map((p) => (
                <option key={p.label} value={p.label}>{p.label}</option>
              ))}
            </select>
            <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-silver-dim)" }}>
              <MapPin size={10} style={{ verticalAlign: "middle", marginRight: 4 }} />
              {originLat.toFixed(5)}, {originLon.toFixed(5)}
            </span>
          </div>

          <div className="field-group">
            <label htmlFor="dest-shelter" className="field-label">Destination shelter</label>
            <select
              id="dest-shelter"
              className="field-select"
              value={effectiveShelterId}
              onChange={(e) => setShelterId(e.target.value)}
              required
            >
              {shelters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} — {s.name} ({s.remaining_capacity} open)
                </option>
              ))}
            </select>
            {targetShelter?.status === "FULL" && (
              <span className="field-hint" style={{ color: "var(--color-red-bright)" }}>
                Warning: selected shelter is FULL (0 remaining spots).
              </span>
            )}
          </div>

          <label className="toggle-row">
            <span>Click 3D map to relocate origin</span>
            <input type="checkbox" checked={pickOnMap} onChange={(e) => setPickOnMap(e.target.checked)} />
          </label>
          <label className="toggle-row">
            <span>Calculate avoidance detours</span>
            <input type="checkbox" checked={avoidHazards} onChange={(e) => setAvoidHazards(e.target.checked)} />
          </label>
          <label className="toggle-row">
            <span>Show rejected unsafe paths (operator only)</span>
            <input type="checkbox" checked={showRejected} onChange={(e) => setShowRejected(e.target.checked)} />
          </label>

          {error && <div className="notice-banner notice-red">{error}</div>}

          <button type="submit" className="btn btn-primary" disabled={busy || !effectiveShelterId}>
            <Navigation size={14} />
            {busy ? "Validating road corridors..." : "Plan Hazard-Aware Route"}
          </button>
        </form>

        {plan && (
          <section aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: "9px", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "12px", fontWeight: 600 }}>Validation Result</span>
              <StatusBadge
                value={plan.status === "OK" ? "OPERATIONAL" : plan.status === "NO_SAFE_ROUTE" ? "FULL" : "WARNING"}
                label={plan.status === "OK" ? "CLEAR CORRIDOR" : plan.status === "NO_SAFE_ROUTE" ? "NO SAFE ROUTE" : "UNAVAILABLE"}
              />
            </div>

            {plan.status === "UNAVAILABLE" && (
              <div className="notice-banner notice-amber">
                <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>{plan.unavailable_reason}</div>
              </div>
            )}

            {plan.status === "NO_SAFE_ROUTE" && (
              <div className="notice-banner notice-red">
                <Ban size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>No verified safe road route found.</strong> {plan.no_safe_route_reason}
                </div>
              </div>
            )}

            {plan.routes.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                <div className="mono" style={{ fontSize: "10px", color: "var(--color-emerald-signal)" }}>
                  VALID RECOMMENDED ROUTE(S) ({plan.routes.length})
                </div>
                {plan.routes.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`route-option-btn ${selectedRouteId === opt.id ? "selected" : ""}`}
                    onClick={() => setSelectedRouteId(opt.id)}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                      <strong style={{ fontSize: "12.5px", color: "var(--color-silver-bright)" }}>{opt.label}</strong>
                      <StatusBadge value="OPERATIONAL" label="VALID · CLEAR" />
                    </div>
                    <div className="mono" style={{ fontSize: "11.5px", color: "var(--color-gold-bright)" }}>
                      {opt.distance_km} km · ~{opt.duration_minutes} min
                    </div>
                    <div style={{ fontSize: "11px", color: "var(--color-silver)" }}>{opt.hazard_note}</div>
                  </button>
                ))}
              </div>
            )}

            {plan.rejected_routes.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "4px" }}>
                <div className="mono" style={{ fontSize: "10px", color: "var(--color-red-bright)" }}>
                  REJECTED UNSAFE PATHS ({plan.rejected_routes.length}) — NOT RECOMMENDED
                </div>
                {plan.rejected_routes.map((rej) => (
                  <div
                    key={rej.id}
                    style={{
                      padding: "9px 11px",
                      border: "1px dashed rgba(200,61,61,0.55)",
                      borderRadius: "2px",
                      background: "rgba(200,61,61,0.08)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                      <span style={{ fontSize: "12px", fontWeight: 600, color: "#f39595" }}>{rej.label}</span>
                      <StatusBadge value="FULL" label="REJECTED" />
                    </div>
                    <div className="mono" style={{ fontSize: "11px", color: "var(--color-silver-muted)" }}>
                      {rej.distance_km} km · ~{rej.duration_minutes} min (blocked)
                    </div>
                    <div style={{ fontSize: "11px", color: "#f39595" }}>{rej.rejection_reason}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="notice-banner notice-emerald" style={{ fontSize: "10.5px" }}>
              <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>{plan.disclaimer}</div>
            </div>
          </section>
        )}

        {activeRoute && activeRoute.steps.length > 0 && (
          <section style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
            <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: "8px" }}>
              Road Maneuvers ({activeRoute.label})
            </div>
            <ol style={{ margin: 0, paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "5px", fontSize: "11.5px", color: "var(--color-silver)" }}>
              {activeRoute.steps.map((st, idx) => (
                <li key={`${idx}-${st.instruction}`}>
                  <span style={{ color: "var(--color-silver-bright)" }}>{st.instruction}</span>{" "}
                  <span className="mono" style={{ fontSize: "10px", color: "var(--color-silver-dim)" }}>
                    ({st.distance_m} m)
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {history.length > 0 && (
          <section style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
            <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: "6px" }}>
              Validated Corridor History
            </div>
            {history.slice(0, 4).map((rt) => (
              <div
                key={rt.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: "11px",
                  padding: "6px 0",
                  borderBottom: "1px solid var(--border-subtle)",
                  gap: "6px",
                }}
              >
                <span style={{ color: "var(--color-silver)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {rt.origin_label} → {rt.destination_shelter_id}
                </span>
                <span className="mono" style={{ color: "var(--color-emerald-signal)", flexShrink: 0 }}>
                  {rt.distance_km}km
                </span>
              </div>
            ))}
          </section>
        )}
      </aside>

      <section className="evac-map-stage" aria-label="3D evacuation corridor map">
        <MapLibre3DCanvas
          shelters={shelters}
          incidents={incidents}
          safeZones={safeZones}
          populationOverlays={overlays}
          rescueRequests={rescueRequests}
          layers={{
            incidents: true,
            safeZones: true,
            shelters: true,
            population: false,
            routes: true,
            rescueCalls: true,
          }}
          routes={plan?.routes ?? []}
          rejectedRoutes={plan?.rejected_routes ?? []}
          showRejectedRoutes={showRejected}
          selectedRouteId={selectedRouteId}
          originPin={{ lat: originLat, lon: originLon, label: originLabel }}
          destinationShelterId={effectiveShelterId}
          initialCenter={[-122.318, 47.606]}
          initialZoom={12.4}
          initialPitch={55}
          initialBearing={-16}
          onMapPickOrigin={
            pickOnMap
              ? (lat, lon) => {
                  setOriginLat(lat);
                  setOriginLon(lon);
                  setOriginLabel(`Map Pin (${lat.toFixed(3)}, ${lon.toFixed(3)})`);
                }
              : undefined
          }
        />
      </section>
    </div>
  );
}
