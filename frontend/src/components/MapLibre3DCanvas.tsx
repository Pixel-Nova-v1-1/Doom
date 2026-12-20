import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, MapLayerMouseEvent, MapMouseEvent } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  Box,
  Compass,
  Maximize2,
  Minimize2,
  Minus,
  Mountain,
  Plus,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import type {
  DisasterIncident,
  PlannedRouteOption,
  PopulationOverlay,
  RescueRequest,
  SafeZone,
  Shelter,
} from "../types/haven";
import type { SelectedBuildingInfo } from "./ContextualIntelDrawer";

if (typeof maplibregl.setWorkerUrl === "function") {
  maplibregl.setWorkerUrl(maplibreWorkerUrl);
}

export interface MapLayersState {
  incidents: boolean;
  safeZones: boolean;
  shelters: boolean;
  population: boolean;
  routes: boolean;
  rescueCalls?: boolean;
}

interface PolygonGeom {
  type: "Polygon";
  coordinates: number[][][];
}

interface LineGeom {
  type: "LineString";
  coordinates: number[][];
}

interface FeatureItem {
  type: "Feature";
  properties: Record<string, unknown>;
  geometry: PolygonGeom | LineGeom;
}

interface MapLibre3DCanvasProps {
  shelters: Shelter[];
  incidents: DisasterIncident[];
  safeZones: SafeZone[];
  populationOverlays: PopulationOverlay[];
  rescueRequests?: RescueRequest[];
  layers: MapLayersState;
  routes?: PlannedRouteOption[];
  rejectedRoutes?: PlannedRouteOption[];
  showRejectedRoutes?: boolean;
  selectedRouteId?: string | null;
  originPin?: { lat: number; lon: number; label: string } | null;
  destinationShelterId?: string | null;
  focusTarget?: { lat: number; lon: number; zoom?: number; pitch?: number; bearing?: number } | null;
  initialCenter?: [number, number];
  initialZoom?: number;
  initialPitch?: number;
  initialBearing?: number;
  showCameraReadout?: boolean;
  controlsShifted?: boolean;
  readoutClass?: string;
  onMapPickOrigin?: (lat: number, lon: number) => void;
  onSelectShelter?: (shelter: Shelter) => void;
  onSelectIncident?: (incident: DisasterIncident) => void;
  onSelectBuilding?: (building: SelectedBuildingInfo) => void;
  onSelectRescue?: (req: RescueRequest) => void;
}

const DEFAULT_CENTER: [number, number] = [-122.332, 47.606];
const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
const TERRAIN_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

function createCirclePolygon(lon: number, lat: number, radiusMeters: number, steps = 44): PolygonGeom {
  const earthRadius = 6378137;
  const ring: number[][] = [];
  const latRad = (lat * Math.PI) / 180;
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    const dx = Math.cos(angle) * radiusMeters;
    const dy = Math.sin(angle) * radiusMeters;
    const dLat = (dy / earthRadius) * (180 / Math.PI);
    const dLon = (dx / (earthRadius * Math.cos(latRad))) * (180 / Math.PI);
    ring.push([lon + dLon, lat + dLat]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Generate wave-crest segments strictly clipped inside a tsunami polygon's bounding rings. */
function buildClippedWaveLines(tsunamiIncidents: DisasterIncident[], phase: number): FeatureItem[] {
  const out: FeatureItem[] = [];
  for (const inc of tsunamiIncidents) {
    const ring = inc.polygon?.coordinates?.[0];
    if (!ring || ring.length < 3) continue;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const [x, y] of ring) {
      if (x < minLon) minLon = x;
      if (x > maxLon) maxLon = x;
      if (y < minLat) minLat = y;
      if (y > maxLat) maxLat = y;
    }
    const width = maxLon - minLon;
    const bands = 5;
    const stepsLat = 26;
    for (let b = 0; b < bands; b++) {
      const frac = ((b / bands) + phase) % 1;
      const baseLon = minLon + frac * width;
      let seg: number[][] = [];
      for (let k = 0; k <= stepsLat; k++) {
        const lat = minLat + (k / stepsLat) * (maxLat - minLat);
        const ripple = Math.sin(k * 0.9 + phase * Math.PI * 2) * (width * 0.025);
        const lon = baseLon + ripple;
        if (pointInRing(lon, lat, ring)) {
          seg.push([lon, lat]);
        } else if (seg.length >= 2) {
          out.push({
            type: "Feature",
            properties: { id: `${inc.id}-w${b}`, opacity: 0.35 + 0.45 * Math.sin(frac * Math.PI) },
            geometry: { type: "LineString", coordinates: seg },
          });
          seg = [];
        } else {
          seg = [];
        }
      }
      if (seg.length >= 2) {
        out.push({
          type: "Feature",
          properties: { id: `${inc.id}-w${b}`, opacity: 0.35 + 0.45 * Math.sin(frac * Math.PI) },
          geometry: { type: "LineString", coordinates: seg },
        });
      }
    }
  }
  return out;
}

function buildPopupNode(
  title: string,
  meta: string,
  rows: string[],
  action?: { label: string; onClick: () => void },
): HTMLElement {
  const root = document.createElement("div");

  const t = document.createElement("div");
  t.className = "haven-popup-title";
  t.textContent = title;
  root.appendChild(t);

  const m = document.createElement("div");
  m.className = "haven-popup-meta";
  m.textContent = meta;
  root.appendChild(m);

  for (const rText of rows) {
    const r = document.createElement("div");
    r.className = "haven-popup-row";
    r.textContent = rText;
    root.appendChild(r);
  }

  if (action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-primary btn-sm";
    btn.style.marginTop = "8px";
    btn.style.width = "100%";
    btn.textContent = action.label;
    btn.addEventListener("click", action.onClick);
    root.appendChild(btn);
  }

  return root;
}

/** Vertical-stem architectural shelter beacon matching reference command visuals. */
function createShelterMarkerEl(status: string, isDest: boolean, label: string): HTMLElement {
  const wrap = document.createElement("button");
  wrap.type = "button";
  wrap.className = "haven-ml-stem-marker";
  wrap.setAttribute("aria-label", label);
  wrap.style.background = "transparent";
  wrap.style.border = "none";
  wrap.style.padding = "0";

  const color =
    status === "FULL" || status === "CLOSED"
      ? "#c83d3d"
      : status === "LIMITED"
        ? "#d5a342"
        : status === "STANDBY"
          ? "#8b9692"
          : "#22b383";
  const ring = isDest ? "#d4ba83" : color;

  const badge = document.createElement("div");
  badge.style.width = isDest ? "28px" : "22px";
  badge.style.height = isDest ? "28px" : "22px";
  badge.style.background = "#071410";
  badge.style.border = `2px solid ${ring}`;
  badge.style.borderRadius = "3px";
  badge.style.transform = "rotate(45deg)";
  badge.style.display = "flex";
  badge.style.alignItems = "center";
  badge.style.justifyContent = "center";
  badge.style.boxShadow = "0 4px 14px rgba(0,0,0,0.65)";

  const core = document.createElement("div");
  core.style.width = isDest ? "9px" : "7px";
  core.style.height = isDest ? "9px" : "7px";
  core.style.background = color;
  badge.appendChild(core);

  const stem = document.createElement("div");
  stem.style.width = "1.5px";
  stem.style.height = isDest ? "24px" : "16px";
  stem.style.background = `linear-gradient(to bottom, ${ring}, rgba(8,11,10,0.1))`;
  stem.style.margin = "0 auto";

  const anchorDot = document.createElement("div");
  anchorDot.style.width = "6px";
  anchorDot.style.height = "6px";
  anchorDot.style.borderRadius = "50%";
  anchorDot.style.background = color;
  anchorDot.style.border = "1px solid #080b0a";
  anchorDot.style.margin = "0 auto";

  wrap.appendChild(badge);
  wrap.appendChild(stem);
  wrap.appendChild(anchorDot);
  return wrap;
}

function createRescueBeaconEl(severity: string, label: string): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("aria-label", label);
  el.className = "haven-sos-marker";
  const col = severity === "CRITICAL" ? "#e86868" : "#e8be66";
  el.style.width = "20px";
  el.style.height = "20px";
  el.style.borderRadius = "50%";
  el.style.background = "rgba(200,61,61,0.28)";
  el.style.border = `2px solid ${col}`;
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.cursor = "pointer";

  const inner = document.createElement("div");
  inner.style.width = "6px";
  inner.style.height = "6px";
  inner.style.borderRadius = "50%";
  inner.style.background = col;
  el.appendChild(inner);
  return el;
}

function createOriginMarkerEl(): HTMLElement {
  const el = document.createElement("div");
  el.style.width = "16px";
  el.style.height = "16px";
  el.style.borderRadius = "50%";
  el.style.background = "#d4ba83";
  el.style.border = "3px solid #080b0a";
  el.style.boxShadow = "0 0 0 2px rgba(212,186,131,0.75)";
  return el;
}

function retuneBaseStyle(map: maplibregl.Map): void {
  const style = map.getStyle();
  if (!style?.layers) return;

  for (const layer of style.layers) {
    const id = layer.id;
    try {
      if (layer.type === "background") {
        map.setPaintProperty(id, "background-color", "#080d0c");
      } else if (id === "water" && layer.type === "fill") {
        map.setPaintProperty(id, "fill-color", "#07211d");
      } else if (id === "waterway" && layer.type === "line") {
        map.setPaintProperty(id, "line-color", "#0c352d");
      } else if (id.includes("park") && layer.type === "fill") {
        map.setPaintProperty(id, "fill-color", "#0d291f");
      } else if (id === "highway_motorway_inner" && layer.type === "line") {
        map.setPaintProperty(id, "line-color", "#6e877e");
      } else if (id === "highway_major_inner" && layer.type === "line") {
        map.setPaintProperty(id, "line-color", "#4a635a");
      } else if (id === "highway_minor" && layer.type === "line") {
        map.setPaintProperty(id, "line-color", "#2c3d37");
      } else if (id === "building" && layer.type === "fill") {
        map.setPaintProperty(id, "fill-color", "#13241f");
      } else if (layer.type === "symbol" && (id.includes("ferry") || id.includes("transit") || id.includes("poi"))) {
        // Remove competing ferry / POI clutter
        map.setLayoutProperty(id, "visibility", "none");
      } else if (layer.type === "symbol" && id === "highway_name_other") {
        // Show local street names only at high zoom with restrained opacity
        map.setLayerZoomRange(id, 13.8, 22);
        map.setPaintProperty(id, "text-color", "#9eada8");
        map.setPaintProperty(id, "text-opacity", 0.72);
        map.setPaintProperty(id, "text-halo-color", "#060908");
        map.setPaintProperty(id, "text-halo-width", 1.8);
      } else if (layer.type === "symbol" && id === "highway_name_motorway") {
        map.setPaintProperty(id, "text-color", "#c3cfcb");
        map.setPaintProperty(id, "text-opacity", 0.85);
        map.setPaintProperty(id, "text-halo-color", "#060908");
        map.setPaintProperty(id, "text-halo-width", 1.8);
      } else if (layer.type === "symbol" && id.includes("place_suburb")) {
        map.setLayerZoomRange(id, 11.8, 22);
        map.setPaintProperty(id, "text-color", "#c9d4d0");
        map.setPaintProperty(id, "text-opacity", 0.82);
        map.setPaintProperty(id, "text-halo-color", "#060908");
        map.setPaintProperty(id, "text-halo-width", 1.8);
      } else if (layer.type === "symbol" && id.includes("place")) {
        map.setPaintProperty(id, "text-color", "#dce5e2");
        map.setPaintProperty(id, "text-halo-color", "#060908");
        map.setPaintProperty(id, "text-halo-width", 1.8);
      } else if (layer.type === "symbol" && id.includes("water_name")) {
        map.setPaintProperty(id, "text-color", "#5f8c86");
        map.setPaintProperty(id, "text-opacity", 0.7);
      }
    } catch {
      // Ignore unsupported paint properties
    }
  }
}

export function MapLibre3DCanvas({
  shelters,
  incidents,
  safeZones,
  populationOverlays,
  rescueRequests = [],
  layers,
  routes = [],
  rejectedRoutes = [],
  showRejectedRoutes = true,
  selectedRouteId = null,
  originPin = null,
  destinationShelterId = null,
  focusTarget = null,
  initialCenter = DEFAULT_CENTER,
  initialZoom = 13.0,
  initialPitch = 60,
  initialBearing = -22,
  showCameraReadout = true,
  controlsShifted = false,
  readoutClass = "plain",
  onMapPickOrigin,
  onSelectShelter,
  onSelectIncident,
  onSelectBuilding,
  onSelectRescue,
}: MapLibre3DCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const rescueMarkersRef = useRef<maplibregl.Marker[]>([]);
  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const activePopupRef = useRef<maplibregl.Popup | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const quakeIdleRef = useRef<(() => void) | null>(null);
  const incidentsRef = useRef<DisasterIncident[]>(incidents);

  const [is3D, setIs3D] = useState(initialPitch > 10);
  const [terrainEnabled, setTerrainEnabled] = useState(true);
  const [buildingsEnabled, setBuildingsEnabled] = useState(true);
  const [terrainNotice, setTerrainNotice] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [camReadout, setCamReadout] = useState({
    lat: initialCenter[1],
    lon: initialCenter[0],
    zoom: initialZoom,
    pitch: initialPitch,
    bearing: initialBearing,
  });

  const callbacksRef = useRef({
    onMapPickOrigin,
    onSelectShelter,
    onSelectIncident,
    onSelectBuilding,
    onSelectRescue,
  });
  useEffect(() => {
    callbacksRef.current = {
      onMapPickOrigin,
      onSelectShelter,
      onSelectIncident,
      onSelectBuilding,
      onSelectRescue,
    };
  }, [onMapPickOrigin, onSelectShelter, onSelectIncident, onSelectBuilding, onSelectRescue]);

  useEffect(() => {
    incidentsRef.current = incidents;
  }, [incidents]);

  // Initialize MapLibre GL JS
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let terrainErrors = 0;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: initialCenter,
      zoom: initialZoom,
      pitch: initialPitch,
      bearing: initialBearing,
      maxPitch: 78,
      canvasContextAttributes: { antialias: true },
      attributionControl: { compact: true },
    });

    map.on("error", (ev: { error?: { message?: string } }) => {
      const msg = String(ev?.error?.message ?? "");
      if (msg.includes("terrarium") || msg.includes("elevation-tiles")) {
        terrainErrors += 1;
        if (terrainErrors >= 3) {
          try {
            map.setTerrain(null);
          } catch {
            // noop
          }
          setTerrainEnabled(false);
          setTerrainNotice("Elevation tiles unavailable — 3D buildings and perspective active.");
        }
      }
    });

    map.on("move", () => {
      const c = map.getCenter();
      setCamReadout({
        lat: c.lat,
        lon: c.lng,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      });
    });

    map.on("style.load", () => {
      retuneBaseStyle(map);

      try {
        map.setLight({
          anchor: "viewport",
          color: "#f2e7cc",
          intensity: 0.65,
          position: [1.5, 200, 38],
        });
      } catch {
        // optional
      }

      try {
        map.setSky({
          "sky-color": "#061b15",
          "horizon-color": "#0c2b22",
          "fog-color": "#080b0a",
          "atmosphere-blend": 0.42,
        });
      } catch {
        // optional
      }

      // Real AWS Terrarium 3D DEM Terrain
      if (!map.getSource("haven-terrain-dem")) {
        map.addSource("haven-terrain-dem", {
          type: "raster-dem",
          tiles: [TERRAIN_TILES],
          tileSize: 256,
          encoding: "terrarium",
          maxzoom: 15,
        });
        try {
          map.setTerrain({ source: "haven-terrain-dem", exaggeration: 1.35 });
        } catch {
          setTerrainEnabled(false);
        }
      }

      const styleLayers = map.getStyle()?.layers ?? [];
      const firstRoad = styleLayers.find((l: { id: string }) => l.id.startsWith("highway_"))?.id;
      const firstLabel = styleLayers.find(
        (l: { id: string; type: string; layout?: unknown }) =>
          l.type === "symbol" && (l.layout as Record<string, unknown> | undefined)?.["text-field"],
      )?.id;

      map.addLayer(
        {
          id: "haven-hillshade",
          type: "hillshade",
          source: "haven-terrain-dem",
          paint: {
            "hillshade-exaggeration": 0.5,
            "hillshade-shadow-color": "#030705",
            "hillshade-highlight-color": "#3c584e",
            "hillshade-accent-color": "#0d261d",
          },
        },
        firstRoad,
      );

      // Detailed 3D Extruded Buildings (brighter architectural silver-slate crowns!)
      if (map.getSource("openmaptiles")) {
        map.addLayer(
          {
            id: "haven-3d-buildings",
            source: "openmaptiles",
            "source-layer": "building",
            type: "fill-extrusion",
            minzoom: 10.6,
            paint: {
              "fill-extrusion-vertical-gradient": true,
              "fill-extrusion-color": [
                "interpolate",
                ["linear"],
                ["coalesce", ["get", "render_height"], 10],
                0, "#152b24",
                14, "#1e3a32",
                32, "#2f4d44",
                70, "#4c635d",
                130, "#758884",
                220, "#a8b6b3",
              ],
              "fill-extrusion-height": [
                "interpolate",
                ["linear"],
                ["zoom"],
                10.6, 0,
                11.6, ["coalesce", ["get", "render_height"], 10],
              ],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-opacity": 0.92,
            },
          },
          firstLabel,
        );
      }

      // Dynamic GeoJSON overlay sources (including real OSM 3D buildings classified for Earthquake damage!)
      const emptyFc = { type: "FeatureCollection" as const, features: [] };
      map.addSource("haven-safe-zones", { type: "geojson", data: emptyFc });
      map.addSource("haven-population", { type: "geojson", data: emptyFc });
      map.addSource("haven-infra-hazards", { type: "geojson", data: emptyFc });
      map.addSource("haven-tsunami-zones", { type: "geojson", data: emptyFc });
      map.addSource("haven-tsunami-waves", { type: "geojson", data: emptyFc });
      map.addSource("haven-quake-zones", { type: "geojson", data: emptyFc });
      map.addSource("haven-quake-buildings-src", { type: "geojson", data: emptyFc });
      map.addSource("haven-wildfire-zones", { type: "geojson", data: emptyFc });
      map.addSource("haven-rejected-routes", { type: "geojson", data: emptyFc });
      map.addSource("haven-routes", { type: "geojson", data: emptyFc });

      // Classified Earthquake 3D buildings extracted directly from loaded OpenFreeMap building tiles
      map.addLayer(
        {
          id: "haven-quake-buildings-layer",
          type: "fill-extrusion",
          source: "haven-quake-buildings-src",
          paint: {
            "fill-extrusion-vertical-gradient": true,
            "fill-extrusion-color": [
              "match",
              ["get", "damage_class"],
              "SEVERE", "#c83d3d",
              "MODERATE", "#e0712c",
              "MINOR", "#e0b341",
              "#229975",
            ],
            "fill-extrusion-height": ["coalesce", ["get", "height"], 14],
            "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
            "fill-extrusion-opacity": 0.94,
          },
        },
        firstLabel,
      );

      // Population density
      map.addLayer({
        id: "haven-population-fill",
        type: "fill",
        source: "haven-population",
        paint: {
          "fill-color": "#b69a62",
          "fill-opacity": ["match", ["get", "density_level"], "HIGH", 0.22, "MEDIUM", 0.14, 0.08],
        },
      }, firstLabel);
      map.addLayer({
        id: "haven-population-line",
        type: "line",
        source: "haven-population",
        paint: { "line-color": "#b69a62", "line-width": 1, "line-dasharray": [4, 4], "line-opacity": 0.5 },
      }, firstLabel);

      // Safe Zones
      map.addLayer({
        id: "haven-safe-fill",
        type: "fill",
        source: "haven-safe-zones",
        paint: { "fill-color": "#063d2e", "fill-opacity": 0.34 },
      }, firstLabel);
      map.addLayer({
        id: "haven-safe-line",
        type: "line",
        source: "haven-safe-zones",
        paint: { "line-color": "#22b383", "line-width": 2, "line-dasharray": [6, 4], "line-opacity": 0.9 },
      }, firstLabel);

      // Selected 3D building highlight source & gold architectural outline
      map.addSource("haven-selected-building-src", { type: "geojson", data: emptyFc });
      map.addLayer(
        {
          id: "haven-selected-building-fill",
          type: "fill-extrusion",
          source: "haven-selected-building-src",
          paint: {
            "fill-extrusion-color": "#d4ba83",
            "fill-extrusion-height": ["coalesce", ["get", "height"], 18],
            "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
            "fill-extrusion-opacity": 0.65,
          },
        },
        firstLabel,
      );

      // INFRASTRUCTURE hazards — refined low-opacity containment footprint + sharp perimeter curtain
      map.addLayer({
        id: "haven-infra-extrusion",
        type: "fill-extrusion",
        source: "haven-infra-hazards",
        paint: {
          "fill-extrusion-color": ["match", ["get", "severity"], "CRITICAL", "#c83d3d", "HIGH", "#d5a342", "#b69a62"],
          "fill-extrusion-height": ["match", ["get", "severity"], "CRITICAL", 44, "HIGH", 28, 18],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.11,
        },
      }, firstLabel);
      map.addLayer({
        id: "haven-infra-fill",
        type: "fill",
        source: "haven-infra-hazards",
        paint: {
          "fill-color": ["match", ["get", "severity"], "CRITICAL", "#c83d3d", "HIGH", "#d5a342", "#b69a62"],
          "fill-opacity": 0.09,
        },
      }, firstLabel);
      map.addLayer({
        id: "haven-infra-outline",
        type: "line",
        source: "haven-infra-hazards",
        paint: {
          "line-color": ["match", ["get", "severity"], "CRITICAL", "#e86b6b", "#e8be66"],
          "line-width": 2.2,
          "line-opacity": 0.88,
        },
      }, firstLabel);

      // TSUNAMI inundation water sheet (crisp translucent azure so submerged streets remain visible!)
      map.addLayer({
        id: "haven-tsunami-water",
        type: "fill-extrusion",
        source: "haven-tsunami-zones",
        paint: {
          "fill-extrusion-color": "#1380c4",
          "fill-extrusion-height": 11,
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.34,
        },
      }, firstLabel);
      map.addLayer({
        id: "haven-tsunami-base",
        type: "fill",
        source: "haven-tsunami-zones",
        paint: { "fill-color": "#2b9ad6", "fill-opacity": 0.2 },
      }, firstLabel);
      map.addLayer({
        id: "haven-tsunami-boundary",
        type: "line",
        source: "haven-tsunami-zones",
        paint: { "line-color": "#67cbff", "line-width": 2.5, "line-opacity": 0.92 },
      }, firstLabel);
      map.addLayer({
        id: "haven-tsunami-waves-layer",
        type: "line",
        source: "haven-tsunami-waves",
        paint: {
          "line-color": "#9be7ff",
          "line-width": 2.5,
          "line-blur": 1.2,
          "line-opacity": ["coalesce", ["get", "opacity"], 0.65],
        },
      }, firstLabel);

      // EARTHQUAKE hazard zones (amber/red fault footprint + dashed boundary)
      map.addLayer({
        id: "haven-quake-fill",
        type: "fill",
        source: "haven-quake-zones",
        paint: { "fill-color": "#d5a342", "fill-opacity": 0.16 },
      }, firstLabel);
      map.addLayer({
        id: "haven-quake-outline",
        type: "line",
        source: "haven-quake-zones",
        paint: {
          "line-color": ["match", ["get", "severity"], "CRITICAL", "#e86868", "#e8be66"],
          "line-width": 2.6,
          "line-dasharray": [5, 3],
          "line-opacity": 0.94,
        },
      }, firstLabel);

      // WILDFIRE ember perimeter (smoky scar + glowing orange-amber firefront)
      map.addLayer({
        id: "haven-wildfire-fill",
        type: "fill",
        source: "haven-wildfire-zones",
        paint: { "fill-color": "#4f1a10", "fill-opacity": 0.44 },
      }, firstLabel);
      map.addLayer({
        id: "haven-wildfire-glow",
        type: "line",
        source: "haven-wildfire-zones",
        paint: { "line-color": "#d95324", "line-width": 8, "line-blur": 5, "line-opacity": 0.72 },
      }, firstLabel);
      map.addLayer({
        id: "haven-wildfire-core",
        type: "line",
        source: "haven-wildfire-zones",
        paint: { "line-color": "#f5b041", "line-width": 2.2, "line-opacity": 0.96 },
      }, firstLabel);

      // Rejected Unsafe Routes (optional dashed crimson explanation line — NOT recommended!)
      map.addLayer({
        id: "haven-rejected-routes-layer",
        type: "line",
        source: "haven-rejected-routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#e86868",
          "line-width": 3.4,
          "line-dasharray": [4, 4],
          "line-opacity": 0.78,
        },
      });

      // Valid Clear Evacuation Routes (casing + solid emerald + animated white flow!)
      map.addLayer({
        id: "haven-routes-casing",
        type: "line",
        source: "haven-routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#060a09",
          "line-width": ["case", ["get", "selected"], 10, 6],
          "line-opacity": 0.88,
        },
      });
      map.addLayer({
        id: "haven-routes-core",
        type: "line",
        source: "haven-routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": ["case", ["get", "selected"], "#22b383", "#b69a62"],
          "line-width": ["case", ["get", "selected"], 5.2, 3.2],
          "line-opacity": ["case", ["get", "selected"], 0.96, 0.65],
        },
      });
      map.addLayer({
        id: "haven-routes-flow",
        type: "line",
        source: "haven-routes",
        filter: ["==", ["get", "selected"], true],
        layout: { "line-join": "round", "line-cap": "butt" },
        paint: {
          "line-color": "#e9eeec",
          "line-width": 2.3,
          "line-dasharray": [0, 3, 2, 3],
          "line-opacity": 0.92,
        },
      });

      // Hazard click handler (routes into Contextual Drawer if provided, else DOM-safe popup)
      const hazardLayers = [
        "haven-infra-extrusion",
        "haven-infra-fill",
        "haven-tsunami-water",
        "haven-quake-fill",
        "haven-wildfire-fill",
      ];
      for (const hl of hazardLayers) {
        map.on("click", hl, (e: MapLayerMouseEvent) => {
          const p = e.features?.[0]?.properties;
          if (!p) return;
          if (callbacksRef.current.onSelectIncident && p.id) {
            activePopupRef.current?.remove();
            callbacksRef.current.onSelectIncident({ id: String(p.id) } as DisasterIncident);
            return;
          }
          const rows = [
            `Type: ${String(p.hazard_type ?? "")} · ${String(p.category ?? "")}`,
            `Area: ${Number(p.area_km2 ?? 0).toFixed(2)} km² · Est. pop: ${Number(p.est_pop ?? 0).toLocaleString()}`,
            `Routing buffer: ${String(p.buffer_meters ?? 0)}m`,
          ];
          if (p.depth_meters_sim) rows.push(`Water depth: ${String(p.depth_meters_sim)}`);
          rows.push(String(p.summary ?? ""));
          rows.push(`Advisory: ${String(p.advisory ?? "")}`);

          activePopupRef.current?.remove();
          activePopupRef.current = new maplibregl.Popup({ offset: 12 })
            .setLngLat(e.lngLat)
            .setDOMContent(
              buildPopupNode(
                String(p.title ?? "Hazard Zone"),
                `${String(p.code ?? "")} | ${String(p.severity ?? "")} | SIMULATED`,
                rows,
              ),
            )
            .addTo(map);
        });
        map.on("mouseenter", hl, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", hl, () => {
          map.getCanvas().style.cursor = callbacksRef.current.onMapPickOrigin ? "crosshair" : "";
        });
      }

      // 3D Building Selection + Highlight (routes to Contextual Drawer if provided)
      map.on("click", "haven-3d-buildings", (e: MapLayerMouseEvent) => {
        if (callbacksRef.current.onMapPickOrigin) return;
        const feat = e.features?.[0];
        if (!feat) return;
        const props = feat.properties ?? {};
        const height = Number(props.render_height ?? props.height ?? 10);
        const minHeight = Number(props.render_min_height ?? 0);
        const levels = props.levels ?? props["building:levels"] ?? null;
        const { lng, lat } = e.lngLat;

        // Highlight selected building footprint in muted gold
        if (feat.geometry && (feat.geometry.type === "Polygon" || feat.geometry.type === "MultiPolygon")) {
          (map.getSource("haven-selected-building-src") as GeoJSONSource | undefined)?.setData({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { height: height + 0.9, min_height: minHeight },
                geometry: feat.geometry,
              },
            ],
          } as unknown as Parameters<GeoJSONSource["setData"]>[0]);
        }

        const matchingInc = incidentsRef.current.find((inc) => {
          const ring = inc.polygon?.coordinates?.[0];
          return ring ? pointInRing(lng, lat, ring) : false;
        });

        let dmgClass: string | null = null;
        if (matchingInc?.hazard_type === "EARTHQUAKE") {
          const h = Math.abs(Math.round(lng * 100000) + Math.round(lat * 100000)) % 10;
          dmgClass = h < 2 ? "SEVERE" : h < 4 ? "MODERATE" : h < 7 ? "MINOR" : "INTACT";
        }

        if (callbacksRef.current.onSelectBuilding) {
          activePopupRef.current?.remove();
          callbacksRef.current.onSelectBuilding({
            name: String(props.name ?? "OSM 3D Structure"),
            height_m: height,
            min_height_m: minHeight,
            levels: levels as string | number | null,
            lat,
            lon: lng,
            hazard_code: matchingInc?.code ?? null,
            hazard_type: matchingInc?.hazard_type ?? null,
            severity: matchingInc?.severity ?? null,
            depth_sim: matchingInc?.depth_meters_sim ?? null,
            damage_class: dmgClass,
          });
          return;
        }

        const rows = [
          `Height: ${height.toFixed(1)} m (base ${minHeight.toFixed(1)} m)${levels ? ` · ${levels} floors` : ""}`,
          `Coords: ${lat.toFixed(5)}°N, ${Math.abs(lng).toFixed(5)}°W`,
        ];
        if (matchingInc) {
          rows.push(`Zone: ${matchingInc.code} (${matchingInc.hazard_type}, SIMULATED)`);
          if (matchingInc.depth_meters_sim) rows.push(`Surge depth: ${matchingInc.depth_meters_sim}`);
          if (dmgClass) rows.push(`Damage triage: ${dmgClass} (simulated)`);
        }
        activePopupRef.current?.remove();
        activePopupRef.current = new maplibregl.Popup({ offset: 10 })
          .setLngLat(e.lngLat)
          .setDOMContent(
            buildPopupNode(
              String(props.name ?? "OSM 3D Structure"),
              `OPENFREEMAP BUILDING · ${matchingInc ? matchingInc.severity : "CLEAR"}`,
              rows,
            ),
          )
          .addTo(map);
      });

      map.on("click", (e: MapMouseEvent) => {
        if (callbacksRef.current.onMapPickOrigin) {
          callbacksRef.current.onMapPickOrigin(e.lngLat.lat, e.lngLat.lng);
        }
      });

      readyRef.current = true;
      map.triggerRepaint();
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);

    const onFsChange = () => setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener("fullscreenchange", onFsChange);

    mapRef.current = map;

    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      if (quakeIdleRef.current) map.off("idle", quakeIdleRef.current);
      document.removeEventListener("fullscreenchange", onFsChange);
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      rescueMarkersRef.current.forEach((m) => m.remove());
      originMarkerRef.current?.remove();
      activePopupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync terrain & buildings toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    try {
      map.setTerrain(terrainEnabled && is3D ? { source: "haven-terrain-dem", exaggeration: 1.35 } : null);
      if (map.getLayer("haven-hillshade")) {
        map.setLayoutProperty("haven-hillshade", "visibility", terrainEnabled ? "visible" : "none");
      }
    } catch {
      // noop
    }
  }, [terrainEnabled, is3D]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current || !map.getLayer("haven-3d-buildings")) return;
    map.setLayoutProperty("haven-3d-buildings", "visibility", buildingsEnabled && is3D ? "visible" : "none");
    if (map.getLayer("building")) {
      map.setLayoutProperty("building", "visibility", buildingsEnabled && is3D ? "none" : "visible");
    }
  }, [buildingsEnabled, is3D]);

  // Sync all scenario-driven GeoJSON layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const sync = () => {
      const toFeat = (inc: DisasterIncident): FeatureItem => ({
        type: "Feature",
        properties: {
          id: inc.id,
          code: inc.code,
          title: inc.title,
          category: inc.category,
          hazard_type: inc.hazard_type,
          severity: inc.severity,
          status: inc.status,
          summary: inc.summary,
          advisory: inc.advisory,
          area_km2: inc.affected_area_km2,
          est_pop: inc.estimated_affected_population,
          buffer_meters: inc.buffer_meters,
          depth_meters_sim: inc.depth_meters_sim ?? "",
        },
        geometry: inc.polygon,
      });

      const activeInc = layers.incidents ? incidents : [];
      const infra = activeInc.filter((i) => i.hazard_type === "INFRASTRUCTURE").map(toFeat);
      const tsunami = activeInc.filter((i) => i.hazard_type === "TSUNAMI").map(toFeat);
      const quake = activeInc.filter((i) => i.hazard_type === "EARTHQUAKE").map(toFeat);
      const wildfire = activeInc.filter((i) => i.hazard_type === "WILDFIRE").map(toFeat);

      (map.getSource("haven-infra-hazards") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: infra });
      (map.getSource("haven-tsunami-zones") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: tsunami });
      (map.getSource("haven-quake-zones") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: quake });
      (map.getSource("haven-wildfire-zones") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: wildfire });

      // Rebuild real OSM 3D building damage overlay for active Earthquake polygons
      const rebuildQuakeBuildings = () => {
        const qSrc = map.getSource("haven-quake-buildings-src") as GeoJSONSource | undefined;
        if (!qSrc) return;
        const quakeList = layers.incidents ? incidentsRef.current.filter((i) => i.hazard_type === "EARTHQUAKE") : [];
        if (quakeList.length === 0 || !buildingsEnabled || !is3D) {
          qSrc.setData({ type: "FeatureCollection", features: [] });
          return;
        }
        const raw = map.querySourceFeatures("openmaptiles", { sourceLayer: "building" });
        const outFeats: Array<{
          type: "Feature";
          properties: Record<string, unknown>;
          geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown };
        }> = [];
        const seen = new Set<string>();
        for (const f of raw) {
          const g = f.geometry;
          if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) continue;
          const firstPt =
            g.type === "Polygon"
              ? (g.coordinates as number[][][])[0]?.[0]
              : (g.coordinates as number[][][][])[0]?.[0]?.[0];
          if (!firstPt || firstPt.length < 2) continue;
          const [lon, lat] = firstPt;
          const inside = quakeList.some((q) => {
            const ring = q.polygon?.coordinates?.[0];
            return ring ? pointInRing(lon, lat, ring) : false;
          });
          if (!inside) continue;
          const dedupKey = `${Math.round(lon * 20000)}:${Math.round(lat * 20000)}`;
          if (seen.has(dedupKey)) continue;
          seen.add(dedupKey);
          const hash = Math.abs(Math.round(lon * 100000) + Math.round(lat * 100000)) % 10;
          const dmg =
            hash < 2 ? "SEVERE" : hash < 4 ? "MODERATE" : hash < 7 ? "MINOR" : "INTACT";
          const props = f.properties ?? {};
          outFeats.push({
            type: "Feature",
            properties: {
              damage_class: dmg,
              height: Number(props.render_height ?? props.height ?? 14) + 0.6,
              min_height: Number(props.render_min_height ?? 0),
            },
            geometry: { type: g.type, coordinates: g.coordinates },
          });
          if (outFeats.length >= 1600) break;
        }
        qSrc.setData({ type: "FeatureCollection", features: outFeats as unknown as FeatureItem[] });
      };

      rebuildQuakeBuildings();
      if (quakeIdleRef.current) map.off("idle", quakeIdleRef.current);
      quakeIdleRef.current = rebuildQuakeBuildings;
      map.on("idle", rebuildQuakeBuildings);

      // Safe zones & population
      (map.getSource("haven-safe-zones") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: layers.safeZones
          ? safeZones.map((z) => ({
              type: "Feature",
              properties: { id: z.id, name: z.name, tier: z.security_tier },
              geometry: createCirclePolygon(z.longitude, z.latitude, z.radius_meters),
            }))
          : [],
      });
      (map.getSource("haven-population") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: layers.population
          ? populationOverlays.map((o) => ({
              type: "Feature",
              properties: { id: o.id, label: o.label, density_level: o.density_level },
              geometry: createCirclePolygon(o.longitude, o.latitude, o.radius_meters),
            }))
          : [],
      });

      // Valid clear routes & optional rejected unsafe routes
      (map.getSource("haven-routes") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: layers.routes
          ? routes.map((r) => ({
              type: "Feature",
              properties: {
                id: r.id,
                selected: selectedRouteId ? r.id === selectedRouteId : !r.is_alternative,
              },
              geometry: r.geometry,
            }))
          : [],
      });
      (map.getSource("haven-rejected-routes") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features:
          layers.routes && showRejectedRoutes
            ? rejectedRoutes.map((r) => ({
                type: "Feature",
                properties: { id: r.id },
                geometry: r.geometry,
              }))
            : [],
      });

      if (layers.routes && (routes.length > 0 || (showRejectedRoutes && rejectedRoutes.length > 0))) {
        const focusList = routes.length > 0 ? routes : rejectedRoutes;
        const target = focusList.find((r) => r.id === selectedRouteId) || focusList[0];
        if (target && target.geometry.coordinates.length > 1) {
          const bounds = new maplibregl.LngLatBounds();
          target.geometry.coordinates.forEach(([lon, lat]) => bounds.extend([lon, lat]));
          map.fitBounds(bounds, { padding: { top: 72, bottom: 96, left: 72, right: 72 }, maxZoom: 14, duration: 680 });
        }
      }
    };

    if (readyRef.current) sync();
    else map.once("style.load", sync);
  }, [
    incidents, safeZones, populationOverlays, routes, rejectedRoutes,
    showRejectedRoutes, selectedRouteId, layers, buildingsEnabled, is3D,
  ]);

  // Combined performant RAF animation for clipped Tsunami wavefront bands + active route dashes + wildfire pulse
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tsunamiIncs = layers.incidents ? incidents.filter((i) => i.hazard_type === "TSUNAMI") : [];
    const hasWaves = tsunamiIncs.length > 0;
    const hasRoute = layers.routes && routes.length > 0;
    const hasFire = layers.incidents && incidents.some((i) => i.hazard_type === "WILDFIRE");

    // Draw initial static frame even under reduced motion
    const drawWaves = (phase: number) => {
      if (!readyRef.current) return;
      (map.getSource("haven-tsunami-waves") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: hasWaves ? buildClippedWaveLines(tsunamiIncs, phase) : [],
      });
    };
    if (readyRef.current) drawWaves(0.2);

    if (reduced || (!hasWaves && !hasRoute && !hasFire)) return;

    const dashSeq = [
      [0, 3, 2, 3], [0.5, 3, 2, 2.5], [1, 3, 2, 2], [1.5, 3, 2, 1.5],
      [2, 3, 2, 1], [2.5, 3, 2, 0.5], [0, 0.5, 2, 3], [0, 1, 2, 3],
      [0, 1.5, 2, 3], [0, 2, 2, 3], [0, 2.5, 2, 3],
    ];
    let step = 0;
    let last = 0;
    let phase = 0;
    const tick = (ts: number) => {
      if (readyRef.current && ts - last >= 95) {
        last = ts;
        step = (step + 1) % dashSeq.length;
        phase = (phase + 0.018) % 1;
        if (hasWaves) drawWaves(phase);
        if (hasRoute && map.getLayer("haven-routes-flow")) {
          map.setPaintProperty("haven-routes-flow", "line-dasharray", dashSeq[step]);
        }
        if (hasFire && map.getLayer("haven-wildfire-glow")) {
          const op = 0.55 + 0.25 * Math.sin(phase * Math.PI * 2);
          map.setPaintProperty("haven-wildfire-glow", "line-opacity", op);
        }
      }
      animFrameRef.current = requestAnimationFrame(tick);
    };
    animFrameRef.current = requestAnimationFrame(tick);
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
    };
  }, [incidents, layers.incidents, layers.routes, routes.length]);

  // Shelter vertical-stem markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    if (!layers.shelters) return;

    for (const shl of shelters) {
      const isDest = shl.id === destinationShelterId;
      const el = createShelterMarkerEl(shl.status, isDest, `${shl.name} — ${shl.remaining_capacity} open`);
      const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([shl.longitude, shl.latitude])
        .addTo(map);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        activePopupRef.current?.remove();
        activePopupRef.current = new maplibregl.Popup({ offset: 36 })
          .setLngLat([shl.longitude, shl.latitude])
          .setDOMContent(
            buildPopupNode(
              shl.name,
              `${shl.id} | ${shl.status} | ${shl.district}`,
              [
                `Capacity: ${shl.occupied_capacity}/${shl.total_capacity} (${shl.remaining_capacity} open, ${shl.occupancy_percent}%)`,
                `Facilities: ${shl.facilities.slice(0, 4).join(", ")}`,
                `Channel: ${shl.contact_channel}`,
              ],
              callbacksRef.current.onSelectShelter
                ? { label: "Inspect shelter", onClick: () => callbacksRef.current.onSelectShelter?.(shl) }
                : undefined,
            ),
          )
          .addTo(map);
        callbacksRef.current.onSelectShelter?.(shl);
      });
      markersRef.current.push(marker);
    }
  }, [shelters, layers.shelters, destinationShelterId]);

  // Smart 911 Rescue Call markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    rescueMarkersRef.current.forEach((m) => m.remove());
    rescueMarkersRef.current = [];
    if (!layers.rescueCalls || rescueRequests.length === 0) return;

    for (const req of rescueRequests) {
      if (req.status === "COMPLETED" || req.status === "CANCELLED") continue;
      const el = createRescueBeaconEl(req.severity, `Smart 911 ${req.public_ref}`);
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([req.longitude, req.latitude])
        .addTo(map);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (callbacksRef.current.onSelectRescue) {
          activePopupRef.current?.remove();
          callbacksRef.current.onSelectRescue(req);
          return;
        }
        activePopupRef.current?.remove();
        activePopupRef.current = new maplibregl.Popup({ offset: 14 })
          .setLngLat([req.longitude, req.latitude])
          .setDOMContent(
            buildPopupNode(
              `SOS ${req.public_ref} — ${req.emergency_type.replace(/_/g, " ")}`,
              `${req.severity} | ${req.status} | SIMULATED 911`,
              [
                `Location: ${req.location_label}`,
                `People needing help: ${req.people_count}`,
                req.shortage_warning || req.notes,
              ],
            ),
          )
          .addTo(map);
      });
      rescueMarkersRef.current.push(marker);
    }
  }, [rescueRequests, layers.rescueCalls]);

  // Origin pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    originMarkerRef.current?.remove();
    originMarkerRef.current = null;
    if (!originPin) return;
    originMarkerRef.current = new maplibregl.Marker({ element: createOriginMarkerEl(), anchor: "center" })
      .setLngLat([originPin.lon, originPin.lat])
      .addTo(map);
  }, [originPin]);

  // Fly to focus target
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo({
      center: [focusTarget.lon, focusTarget.lat],
      zoom: focusTarget.zoom ?? 13.8,
      pitch: focusTarget.pitch ?? (is3D ? 60 : 0),
      ...(focusTarget.bearing !== undefined ? { bearing: focusTarget.bearing } : {}),
      duration: 850,
    });
  }, [focusTarget, is3D]);

  function toggle3D() {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({ pitch: next ? 60 : 0, bearing: next ? -22 : 0, duration: 600 });
  }

  function resetCamera() {
    setIs3D(initialPitch > 10);
    mapRef.current?.flyTo({
      center: initialCenter,
      zoom: initialZoom,
      pitch: initialPitch,
      bearing: initialBearing,
      duration: 650,
    });
  }

  function toggleFullscreen() {
    const el = wrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen().catch(() => {});
  }

  return (
    <div ref={wrapperRef} className="map3d-root">
      <div ref={containerRef} className="map3d-canvas" aria-label="Interactive 3D geospatial crisis map" />

      {terrainNotice && (
        <div className="map3d-fallback-banner" role="status">
          {terrainNotice}
        </div>
      )}

      <div className={`map3d-controls-dock ${controlsShifted ? "shifted" : ""}`} aria-label="3D map camera and layer controls">
        <button
          type="button"
          className={`map-ctrl-btn ${is3D ? "active" : ""}`}
          onClick={toggle3D}
          aria-pressed={is3D}
          title="Toggle 2D overhead / 3D perspective"
        >
          {is3D ? "3D" : "2D"}
        </button>
        <button
          type="button"
          className={`map-ctrl-btn ${terrainEnabled && is3D ? "active" : ""}`}
          onClick={() => setTerrainEnabled((v) => !v)}
          aria-label="Toggle 3D terrain"
          aria-pressed={terrainEnabled}
          title="Toggle terrain elevation"
        >
          <Mountain size={14} />
        </button>
        <button
          type="button"
          className={`map-ctrl-btn ${buildingsEnabled && is3D ? "active" : ""}`}
          onClick={() => setBuildingsEnabled((v) => !v)}
          aria-label="Toggle 3D buildings"
          aria-pressed={buildingsEnabled}
          title="Toggle 3D extruded buildings"
        >
          <Box size={14} />
        </button>

        <div className="map-ctrl-sep" />

        <button type="button" className="map-ctrl-btn" onClick={() => mapRef.current?.zoomIn({ duration: 240 })} aria-label="Zoom in">
          <Plus size={14} />
        </button>
        <button type="button" className="map-ctrl-btn" onClick={() => mapRef.current?.zoomOut({ duration: 240 })} aria-label="Zoom out">
          <Minus size={14} />
        </button>
        <button type="button" className="map-ctrl-btn" onClick={() => mapRef.current?.easeTo({ bearing: mapRef.current.getBearing() - 45, duration: 350 })} aria-label="Rotate camera counter-clockwise">
          <RotateCcw size={13} />
        </button>
        <button type="button" className="map-ctrl-btn" onClick={() => mapRef.current?.easeTo({ bearing: mapRef.current.getBearing() + 45, duration: 350 })} aria-label="Rotate camera clockwise">
          <RotateCw size={13} />
        </button>
        <button type="button" className="map-ctrl-btn" onClick={resetCamera} aria-label="Reset camera view">
          <Compass size={14} />
        </button>

        <div className="map-ctrl-sep" />

        <button type="button" className="map-ctrl-btn" onClick={toggleFullscreen} aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}>
          {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        </button>
      </div>

      {showCameraReadout && (
        <div className={`map3d-camera-readout ${readoutClass}`} aria-hidden="true">
          <span>{camReadout.lat.toFixed(4)}°N</span>
          <span>{Math.abs(camReadout.lon).toFixed(4)}°W</span>
          <span>Z{camReadout.zoom.toFixed(1)}</span>
          <span>P{Math.round(camReadout.pitch)}°</span>
          <span>B{Math.round(((camReadout.bearing % 360) + 360) % 360)}°</span>
        </div>
      )}
    </div>
  );
}
