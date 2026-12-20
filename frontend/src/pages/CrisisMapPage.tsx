import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, Layers, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import {
  ContextualIntelDrawer,
  type ContextualSelection,
} from "../components/ContextualIntelDrawer";
import { MapLibre3DCanvas, type MapLayersState } from "../components/MapLibre3DCanvas";
import { StatusBadge } from "../components/StatusBadge";
import type {
  DisasterIncident,
  PopulationOverlay,
  RescueRequest,
  SafeZone,
  Shelter,
} from "../types/haven";

interface CrisisMapPageProps {
  shelters: Shelter[];
  incidents: DisasterIncident[];
  safeZones: SafeZone[];
  overlays: PopulationOverlay[];
  rescueRequests?: RescueRequest[];
}

function LayerSwitchRow({
  dotColor,
  label,
  count,
  checked,
  onToggle,
}: {
  dotColor: string;
  label: string;
  count: number;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="clean-layer-row"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
    >
      <span style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
        <span className="layer-dot" style={{ background: checked ? dotColor : "rgba(168,176,173,0.28)" }} />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
        <span className="mono" style={{ fontSize: "10.5px", color: "var(--color-silver-dim)" }}>{count}</span>
      </span>
      <span className={`layer-switch ${checked ? "on" : ""}`}>
        <span className="layer-switch-thumb" />
      </span>
    </button>
  );
}

export function CrisisMapPage({
  shelters,
  incidents,
  safeZones,
  overlays,
  rescueRequests = [],
}: CrisisMapPageProps) {
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [layersOpen, setLayersOpen] = useState(true);
  const [hazardsOpen, setHazardsOpen] = useState(true);

  const [layers, setLayers] = useState<MapLayersState>({
    incidents: true,
    safeZones: true,
    shelters: true,
    population: true,
    routes: true,
    rescueCalls: true,
  });
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<{ lat: number; lon: number; zoom?: number; pitch?: number } | null>(null);
  const [selection, setSelection] = useState<ContextualSelection>(null);

  const hasTsunami = incidents.some((i) => i.hazard_type === "TSUNAMI");
  const hasQuake = incidents.some((i) => i.hazard_type === "EARTHQUAKE");
  const hasWildfire = incidents.some((i) => i.hazard_type === "WILDFIRE");
  const openRescueCount = rescueRequests.filter((r) => r.status !== "COMPLETED" && r.status !== "CANCELLED").length;

  const sortedIncidents = useMemo(() => {
    const rank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MODERATE: 2, LOW: 3 };
    return [...incidents].sort(
      (a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9) || a.code.localeCompare(b.code),
    );
  }, [incidents]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: Array<{
      key: string;
      label: string;
      meta: string;
      lat: number;
      lon: number;
      onSelect: () => void;
    }> = [];
    for (const s of shelters) {
      if (s.name.toLowerCase().includes(q) || s.district.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)) {
        out.push({
          key: s.id,
          label: s.name,
          meta: `Shelter · ${s.remaining_capacity} open`,
          lat: s.latitude,
          lon: s.longitude,
          onSelect: () => setSelection({ kind: "shelter", data: s }),
        });
      }
    }
    for (const inc of incidents) {
      if (inc.title.toLowerCase().includes(q) || inc.code.toLowerCase().includes(q) || inc.hazard_type.toLowerCase().includes(q)) {
        out.push({
          key: inc.id,
          label: inc.title,
          meta: `${inc.code} · ${inc.severity}`,
          lat: inc.center_lat,
          lon: inc.center_lon,
          onSelect: () => setSelection({ kind: "incident", data: inc }),
        });
      }
    }
    for (const z of safeZones) {
      if (z.name.toLowerCase().includes(q) || z.district.toLowerCase().includes(q)) {
        out.push({ key: z.id, label: z.name, meta: `Safe Zone · ${z.security_tier}`, lat: z.latitude, lon: z.longitude, onSelect: () => setSelection(null) });
      }
    }
    return out.slice(0, 6);
  }, [query, shelters, incidents, safeZones]);

  function toggle(key: keyof MapLayersState) {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="crisis-workspace">
      <MapLibre3DCanvas
        shelters={shelters}
        incidents={incidents}
        safeZones={safeZones}
        populationOverlays={overlays}
        rescueRequests={rescueRequests}
        layers={layers}
        focusTarget={focus}
        controlsShifted={selection !== null}
        readoutClass={drawerOpen ? "" : "drawer-collapsed"}
        destinationShelterId={selection?.kind === "shelter" ? selection.data.id : null}
        initialCenter={[-122.332, 47.606]}
        initialZoom={13.0}
        initialPitch={58}
        initialBearing={-20}
        onSelectShelter={(s) => {
          setSelection({ kind: "shelter", data: s });
          setFocus({ lat: s.latitude, lon: s.longitude, zoom: 14.2, pitch: 58 });
        }}
        onSelectIncident={(partial) => {
          const full = incidents.find((i) => i.id === partial.id);
          if (full) setSelection({ kind: "incident", data: full });
        }}
        onSelectBuilding={(b) => setSelection({ kind: "building", data: b })}
        onSelectRescue={(r) => setSelection({ kind: "rescue", data: r })}
      />

      {/* Collapse / Expand trigger when left drawer is closed */}
      {!drawerOpen && (
        <button
          type="button"
          className="intel-drawer-expand-btn"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open intelligence drawer"
        >
          <PanelLeftOpen size={14} color="#19d3a2" />
          <span>Intelligence</span>
        </button>
      )}

      {/* Refined Box-Free Collapsible Left Intelligence Drawer */}
      <aside className={`intel-drawer-left ${drawerOpen ? "" : "collapsed"}`} aria-label="Crisis intelligence drawer">
        <div className="drawer-header-clean">
          <div>
            <h1 className="serif" style={{ margin: 0, fontSize: "21px", fontWeight: 600, lineHeight: 1.05 }}>
              Crisis Intelligence
            </h1>
            <span className="mono" style={{ fontSize: "10px", color: "var(--color-silver-dim)" }}>
              Seattle 3D Atlas · Simulated
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: "26px", padding: "0 6px" }}
            onClick={() => setDrawerOpen(false)}
            aria-label="Collapse intelligence drawer"
            title="Collapse drawer"
          >
            <PanelLeftClose size={15} />
          </button>
        </div>

        <div className="drawer-search-wrap">
          <label htmlFor="crisis-search" className="sr-only">
            Search shelters, hazards, or safe zones
          </label>
          <div style={{ position: "relative" }}>
            <Search size={13} style={{ position: "absolute", left: 9, top: 9.5, color: "var(--color-silver-dim)" }} />
            <input
              id="crisis-search"
              className="drawer-search-input"
              placeholder="Search Bellevue, I-5, Ballard..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {searchResults.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "2px", marginTop: "8px" }}>
              {searchResults.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="clean-item-row"
                  onClick={() => {
                    setFocus({ lat: item.lat, lon: item.lon, zoom: 14.2, pitch: 58 });
                    item.onSelect();
                    setQuery("");
                  }}
                >
                  <span style={{ fontSize: "12px", color: "var(--color-silver-bright)" }}>{item.label}</span>
                  <span className="mono" style={{ fontSize: "10px", color: "var(--color-gold-bright)" }}>{item.meta}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="drawer-scroll-body">
          {/* Collapsible Layers Section */}
          <div className="drawer-section">
            <button
              type="button"
              className="drawer-section-trigger"
              aria-expanded={layersOpen}
              onClick={() => setLayersOpen((v) => !v)}
            >
              <span style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                <Layers size={13} color="#19d3a2" />
                Layers
              </span>
              {layersOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {layersOpen && (
              <div className="drawer-section-content">
                <LayerSwitchRow dotColor="#d94c4c" label="Disaster Hazards" count={incidents.length} checked={layers.incidents} onToggle={() => toggle("incidents")} />
                <LayerSwitchRow dotColor="#19d3a2" label="Emergency Shelters" count={shelters.length} checked={layers.shelters} onToggle={() => toggle("shelters")} />
                <LayerSwitchRow dotColor="#0c3b30" label="Safe Perimeters" count={safeZones.length} checked={layers.safeZones} onToggle={() => toggle("safeZones")} />
                <LayerSwitchRow dotColor="#b69a62" label="Displaced Density" count={overlays.length} checked={layers.population} onToggle={() => toggle("population")} />
                <LayerSwitchRow dotColor="#d59b3e" label="Smart 911 Calls" count={openRescueCount} checked={Boolean(layers.rescueCalls)} onToggle={() => toggle("rescueCalls")} />
              </div>
            )}
          </div>

          {/* Collapsible Active Hazards Section */}
          <div className="drawer-section">
            <button
              type="button"
              className="drawer-section-trigger"
              aria-expanded={hazardsOpen}
              onClick={() => setHazardsOpen((v) => !v)}
            >
              <span>Active Hazards ({sortedIncidents.length})</span>
              {hazardsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {hazardsOpen && (
              <div className="drawer-section-content">
                {sortedIncidents.length === 0 ? (
                  <div style={{ padding: "8px", fontSize: "12px", color: "var(--color-silver-dim)" }}>
                    No active simulated hazards in this scenario.
                  </div>
                ) : (
                  sortedIncidents.map((inc) => {
                    const isActive = selection?.kind === "incident" && selection.data.id === inc.id;
                    return (
                      <button
                        key={inc.id}
                        type="button"
                        className={`clean-item-row ${isActive ? "active" : ""}`}
                        onClick={() => {
                          setSelection({ kind: "incident", data: inc });
                          setFocus({ lat: inc.center_lat, lon: inc.center_lon, zoom: inc.hazard_type === "EARTHQUAKE" ? 15.2 : 13.8, pitch: 58 });
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                          <span className="mono" style={{ fontSize: "10px", color: "var(--color-silver-muted)" }}>
                            {inc.code} · {inc.hazard_type}
                          </span>
                          <StatusBadge value={inc.severity} />
                        </div>
                        <span style={{ fontSize: "12px", color: "var(--color-silver-bright)" }}>{inc.title}</span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Right Contextual Intelligence Drawer (shown only on selection) */}
      <ContextualIntelDrawer
        selection={selection}
        onClose={() => setSelection(null)}
        onRouteToShelter={(id) => navigate(`/evacuation?shelter=${encodeURIComponent(id)}`)}
        onOpenDispatch={() => navigate("/dispatch")}
      />

      {/* Restrained Blueprint Legend (shifts smoothly when contextual drawer opens) */}
      <div className={`crisis-legend bp-corner-ticks ${selection ? "shifted" : ""}`} aria-label="Map legend">
        <div className="legend-row">
          <span className="legend-swatch" style={{ background: "#19d3a2" }} />
          <span>Shelter / Selected structure</span>
        </div>
        <div className="legend-row">
          <span className="legend-swatch" style={{ background: "rgba(217,76,76,0.18)", border: "1.5px solid #d94c4c" }} />
          <span>Hazard perimeter (sim)</span>
        </div>
        {hasQuake && (
          <div className="legend-row">
            <span className="legend-swatch" style={{ background: "#8f2c2c", border: "1px solid #d94c4c" }} />
            <span>Affected structures (sim)</span>
          </div>
        )}
        {hasWildfire && (
          <div className="legend-row">
            <span className="legend-swatch" style={{ background: "rgba(61,24,14,0.6)", border: "1.5px solid #d59b3e" }} />
            <span>Wildfire exclusion (sim)</span>
          </div>
        )}
        <div className="legend-row">
          <span className="legend-swatch" style={{ background: "rgba(217,76,76,0.28)", border: "1.5px solid #d94c4c", transform: "rotate(45deg)" }} />
          <span>Smart 911 request</span>
        </div>
        {hasTsunami && (
          <div style={{ paddingTop: "5px", borderTop: "1px solid var(--border-subtle)" }}>
            <div className="mono" style={{ fontSize: "9.5px", color: "#6ec4f7" }}>
              Surge depth (simulated)
            </div>
            <div className="depth-ramp" />
            <div className="mono" style={{ display: "flex", justifyContent: "space-between", fontSize: "9px", color: "var(--color-silver-dim)", marginTop: "2px" }}>
              <span>1.5m</span>
              <span>3.0m</span>
              <span>4.6m</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
