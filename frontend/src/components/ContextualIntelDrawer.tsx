import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Building2, Navigation, Siren, X } from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import type { DisasterIncident, RescueRequest, Shelter } from "../types/haven";

export interface SelectedBuildingInfo {
  name: string;
  height_m: number;
  min_height_m: number;
  levels?: string | number | null;
  lat: number;
  lon: number;
  hazard_code?: string | null;
  hazard_type?: string | null;
  severity?: string | null;
  depth_sim?: string | null;
  damage_class?: string | null;
}

export type ContextualSelection =
  | { kind: "shelter"; data: Shelter }
  | { kind: "incident"; data: DisasterIncident }
  | { kind: "building"; data: SelectedBuildingInfo }
  | { kind: "rescue"; data: RescueRequest }
  | null;

interface ContextualIntelDrawerProps {
  selection: ContextualSelection;
  onClose: () => void;
  onRouteToShelter: (shelterId: string) => void;
  onOpenDispatch: () => void;
}

export function ContextualIntelDrawer({
  selection,
  onClose,
  onRouteToShelter,
  onOpenDispatch,
}: ContextualIntelDrawerProps) {
  return (
    <AnimatePresence>
      {selection && (
        <motion.aside
          key={`${selection.kind}-${selection.kind === "building" ? `${selection.data.lat}-${selection.data.lon}` : selection.data.id}`}
          className="ctx-drawer-right"
          aria-label="Contextual intelligence details"
          initial={{ x: 24, opacity: 0.4 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 24, opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="drawer-header-clean">
            <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
              {selection.kind === "shelter" && <Building2 size={14} color="#19d3a2" />}
              {selection.kind === "incident" && <AlertTriangle size={14} color="#d94c4c" />}
              {selection.kind === "building" && <Building2 size={14} color="#19d3a2" />}
              {selection.kind === "rescue" && <Siren size={14} color="#d94c4c" />}
              <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-holo)" }}>
                {selection.kind === "shelter" && `${selection.data.id} · SHELTER`}
                {selection.kind === "incident" && `${selection.data.code} · SIMULATED`}
                {selection.kind === "building" && "OSM 3D STRUCTURE"}
                {selection.kind === "rescue" && `${selection.data.public_ref} · SIMULATED 911`}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ minHeight: "26px", padding: "0 6px" }}
              onClick={onClose}
              aria-label="Close contextual drawer"
            >
              <X size={15} />
            </button>
          </div>

          <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "14px" }}>
            {selection.kind === "shelter" && (
              <>
                <div>
                  <h2 className="serif" style={{ margin: 0, fontSize: "22px", lineHeight: 1.15 }}>
                    {selection.data.name}
                  </h2>
                  <p style={{ margin: "5px 0 0", fontSize: "12px", color: "var(--color-silver-muted)" }}>
                    {selection.data.address}
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <StatusBadge value={selection.data.status} />
                  <span className="mono" style={{ fontSize: "11px", color: "var(--color-silver-muted)" }}>
                    {selection.data.district}
                  </span>
                </div>
                <div className="ctx-meta-grid">
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Remaining</span>
                    <span className="ctx-meta-val" style={{ color: selection.data.remaining_capacity === 0 ? "var(--color-red-bright)" : "var(--color-holo)" }}>
                      {selection.data.remaining_capacity} open
                    </span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Occupancy</span>
                    <span className="ctx-meta-val">
                      {selection.data.occupied_capacity}/{selection.data.total_capacity} ({selection.data.occupancy_percent}%)
                    </span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Power source</span>
                    <span className="ctx-meta-val" style={{ fontFamily: "var(--font-sans)", fontSize: "11.5px" }}>
                      {selection.data.power_source}
                    </span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Comms</span>
                    <span className="ctx-meta-val">{selection.data.contact_channel}</span>
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: "11px", color: "var(--color-silver-dim)", marginBottom: "6px" }}>
                    Facilities
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                    {selection.data.facilities.map((f) => (
                      <span key={f} className="badge">{f}</span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onRouteToShelter(selection.data.id)}
                >
                  <Navigation size={14} />
                  Plan Evacuation Route
                </button>
              </>
            )}

            {selection.kind === "incident" && (
              <>
                <div>
                  <h2 className="serif" style={{ margin: 0, fontSize: "22px", lineHeight: 1.15 }}>
                    {selection.data.title}
                  </h2>
                  <p style={{ margin: "5px 0 0", fontSize: "12px", color: "var(--color-silver-muted)" }}>
                    {selection.data.category} · {selection.data.hazard_type}
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <StatusBadge value={selection.data.severity} />
                  <StatusBadge value="CANCELLED" label={selection.data.status} />
                </div>
                <div className="ctx-meta-grid">
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Affected area</span>
                    <span className="ctx-meta-val">{selection.data.affected_area_km2.toFixed(2)} km²</span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Est. affected</span>
                    <span className="ctx-meta-val">{selection.data.estimated_affected_population.toLocaleString()}</span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Routing buffer</span>
                    <span className="ctx-meta-val">{selection.data.buffer_meters} m</span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Updated</span>
                    <span className="ctx-meta-val">{new Date(selection.data.updated_at).toISOString().slice(11, 16)}Z</span>
                  </div>
                </div>
                {selection.data.depth_meters_sim && (
                  <div className="notice-banner" style={{ background: "rgba(37,142,208,0.14)", borderColor: "rgba(110,196,247,0.42)", color: "#8ee0ff" }}>
                    <div>
                      <strong>Simulated surge depth:</strong> {selection.data.depth_meters_sim}. Not a scientific flood forecast.
                    </div>
                  </div>
                )}
                <p style={{ margin: 0, fontSize: "12.5px", color: "var(--color-silver)", lineHeight: 1.5 }}>
                  {selection.data.summary}
                </p>
                <div className="notice-banner notice-amber">
                  <div>
                    <strong>Recommendation:</strong> {selection.data.advisory}
                  </div>
                </div>
              </>
            )}

            {selection.kind === "building" && (
              <>
                <div>
                  <h2 className="serif" style={{ margin: 0, fontSize: "22px", lineHeight: 1.15 }}>
                    {selection.data.name}
                  </h2>
                  <p className="mono" style={{ margin: "5px 0 0", fontSize: "11px", color: "var(--color-silver-muted)" }}>
                    {selection.data.lat.toFixed(5)}°N · {Math.abs(selection.data.lon).toFixed(5)}°W
                  </p>
                </div>
                <div className="ctx-meta-grid">
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Height</span>
                    <span className="ctx-meta-val">{selection.data.height_m.toFixed(1)} m</span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Base elevation</span>
                    <span className="ctx-meta-val">{selection.data.min_height_m.toFixed(1)} m</span>
                  </div>
                  {selection.data.levels && (
                    <div className="ctx-meta-cell">
                      <span className="ctx-meta-label">Levels</span>
                      <span className="ctx-meta-val">{String(selection.data.levels)}</span>
                    </div>
                  )}
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Zone status</span>
                    <span className="ctx-meta-val">{selection.data.hazard_code ?? "CLEAR"}</span>
                  </div>
                </div>
                {selection.data.hazard_code ? (
                  <div className="notice-banner notice-red">
                    <div>
                      Inside simulated hazard <strong>{selection.data.hazard_code}</strong> ({selection.data.hazard_type}).
                      {selection.data.depth_sim && ` Est. surge depth: ${selection.data.depth_sim}.`}
                      {selection.data.damage_class && ` Structural triage: ${selection.data.damage_class} (simulated).`}
                    </div>
                  </div>
                ) : (
                  <div className="notice-banner notice-emerald">
                    <div>Outside active simulated hazard polygons.</div>
                  </div>
                )}
              </>
            )}

            {selection.kind === "rescue" && (
              <>
                <div>
                  <h2 className="serif" style={{ margin: 0, fontSize: "22px", lineHeight: 1.15 }}>
                    {selection.data.emergency_type.replace(/_/g, " ")}
                  </h2>
                  <p style={{ margin: "5px 0 0", fontSize: "12px", color: "var(--color-silver-muted)" }}>
                    {selection.data.location_label}
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <StatusBadge value={selection.data.severity} />
                  <StatusBadge value={selection.data.status === "SHORTAGE" ? "FULL" : selection.data.status === "DISPATCHED" ? "OPERATIONAL" : "LIMITED"} label={selection.data.status} />
                </div>
                <div className="ctx-meta-grid">
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">People affected</span>
                    <span className="ctx-meta-val">{selection.data.people_count}</span>
                  </div>
                  <div className="ctx-meta-cell">
                    <span className="ctx-meta-label">Coords</span>
                    <span className="ctx-meta-val" style={{ fontSize: "10.5px" }}>
                      {selection.data.latitude.toFixed(3)}, {selection.data.longitude.toFixed(3)}
                    </span>
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: "12px", color: "var(--color-silver)" }}>
                  {selection.data.shortage_warning || selection.data.notes}
                </p>
                <button type="button" className="btn btn-gold" onClick={onOpenDispatch}>
                  <Siren size={14} />
                  Manage in Smart 911 Dispatch
                </button>
              </>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
