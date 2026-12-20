import type { RoutePlanResponse } from "../types/haven";

export const DOOMFALL_DEMO_TAG = "[DOOMFALL-DEMO]";
export const DOOMFALL_TOTAL_SECONDS = 160;

export interface CameraKeyframe {
  lat: number;
  lon: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

export const DEMO_ORIGIN = {
  label: "Capitol Hill Light Rail",
  lat: 47.6196,
  lon: -122.3204,
};

export const DEMO_SHELTER_ID = "SHL-001"; // Seattle Center Armory Emergency Hub

export const DEMO_REGISTRATION_PAYLOAD = {
  display_name: "Capitol Hill Evac Group (Demo)",
  anonymous: false,
  group_size: 6,
  origin_location: `Capitol Hill Light Rail ${DOOMFALL_DEMO_TAG}`,
  priority_needs: `Family Shelter & Medical Triage ${DOOMFALL_DEMO_TAG}`,
};

export const DEMO_SOS_PAYLOAD = {
  caller_label: "SOS-001 (Demo)",
  anonymous: false,
  emergency_type: "STRUCTURAL_COLLAPSE" as const,
  severity: "CRITICAL" as const,
  people_count: 4,
  latitude: 47.6062,
  longitude: -122.3315,
  location_label: `First Hill / 4th Ave Masonry Corridor ${DOOMFALL_DEMO_TAG}`,
  notes: "Simulated Operation Doomfall SOS-001: 4 civilians trapped near masonry facade; rescue vehicle and response team requested.",
};

export const DEMO_CAMERAS: Record<number, CameraKeyframe> = {
  // Stage 1: Wide Greater Seattle aerial overview
  1: { lat: 47.608, lon: -122.332, zoom: 12.1, pitch: 56, bearing: -18 },
  // Stage 2: Zoom into Downtown / First Hill seismic + waterfront tsunami theater
  2: { lat: 47.6055, lon: -122.3305, zoom: 14.3, pitch: 62, bearing: -28 },
  // Stage 3: Frame Capitol Hill -> Seattle Center corridor with blocked waterfront & clear inland detour
  3: { lat: 47.622, lon: -122.338, zoom: 13.4, pitch: 54, bearing: -12 },
  // Stage 4: Fly directly onto SHL-001 Seattle Center Armory Emergency Hub
  4: { lat: 47.6215, lon: -122.3509, zoom: 15.1, pitch: 60, bearing: 18 },
  // Stage 5: Focus on SOS-001 First Hill emergency coordinates & dispatch corridor
  5: { lat: 47.6062, lon: -122.3315, zoom: 15.0, pitch: 60, bearing: -35 },
  // Stage 6: Regional coordination view framing shelters + displaced population overlays
  6: { lat: 47.614, lon: -122.332, zoom: 12.7, pitch: 52, bearing: 10 },
  // Stage 7: Wide 3D city command reveal
  7: { lat: 47.608, lon: -122.332, zoom: 11.9, pitch: 58, bearing: -24 },
};

/**
 * Real previously validated OSRM road-route fixture for Capitol Hill -> SHL-001 in COMBINED scenario.
 * Used strictly as an honest, transparently labeled fallback ONLY when live OSRM is unreachable.
 */
export const PRECOMPUTED_FALLBACK_ROUTE_PLAN: RoutePlanResponse = {
  status: "OK",
  active_scenario: "COMBINED",
  routing_provider: "Precomputed OSRM Road Fixture (live router unreachable)",
  fallback_mode: true,
  disclaimer:
    "Precomputed road-route fixture previously validated against COMBINED simulated hazards (live OSRM temporarily unavailable).",
  origin_label: DEMO_ORIGIN.label,
  origin_lat: DEMO_ORIGIN.lat,
  origin_lon: DEMO_ORIGIN.lon,
  destination_shelter_id: DEMO_SHELTER_ID,
  destination_label: "Seattle Center Armory Emergency Hub",
  destination_lat: 47.6215,
  destination_lon: -122.3509,
  straight_line_reference_km: 2.3,
  recommended_route_id: "precomp-valid-1",
  routes: [
    {
      id: "precomp-valid-1",
      label: "Precomputed Clear Detour via Queen Anne / Mercer St",
      is_alternative: true,
      distance_km: 6.11,
      duration_minutes: 13.7,
      hazard_status: "NO_KNOWN_SIMULATED_HAZARDS",
      validation_status: "VALID_CLEAR",
      rejection_reason: null,
      hazard_note: "Precomputed road detour validated clear of SIM-TSU-01 (120m buffer) and SIM-EQK-01 (80m buffer).",
      intersecting_incidents: [],
      geometry: {
        type: "LineString",
        coordinates: [
          [-122.320088, 47.619603], [-122.321654, 47.619907], [-122.323192, 47.619856],
          [-122.324138, 47.619632], [-122.32509, 47.619096], [-122.325639, 47.618496],
          [-122.327988, 47.618498], [-122.330204, 47.61845], [-122.331663, 47.61852],
          [-122.33415, 47.618528], [-122.337207, 47.618564], [-122.33859, 47.618541],
          [-122.340341, 47.618549], [-122.342396, 47.618554], [-122.342403, 47.619732],
          [-122.342354, 47.620957], [-122.342364, 47.622068], [-122.342361, 47.62352],
          [-122.342584, 47.624533], [-122.346237, 47.625407], [-122.346238, 47.627509],
          [-122.346229, 47.629022], [-122.346268, 47.631467], [-122.347166, 47.632361],
          [-122.348967, 47.633159], [-122.349605, 47.633196], [-122.350287, 47.63232],
          [-122.352638, 47.630935], [-122.354061, 47.629764], [-122.355752, 47.629572],
          [-122.356691, 47.628589], [-122.356707, 47.626868], [-122.356717, 47.625579],
          [-122.356716, 47.623632], [-122.356731, 47.622109], [-122.356084, 47.620939],
          [-122.353849, 47.620924], [-122.352826, 47.620922],
        ],
      },
      routing_provider: "Precomputed OSRM Road Fixture",
      waypoints_used: [{ lat: 47.632, lon: -122.349 }],
      steps: [],
    },
  ],
  rejected_routes: [
    {
      id: "precomp-rej-1",
      label: "Direct Denny Way / Waterfront Approach",
      is_alternative: false,
      distance_km: 2.82,
      duration_minutes: 7.4,
      hazard_status: "INTERSECTS_HAZARD",
      validation_status: "REJECTED_HAZARD",
      rejection_reason:
        "Rejected: enters prohibited simulated hazard zone — SIM-TSU-01 (TSUNAMI, 120m buffer, 0.82 km overlap).",
      hazard_note: "Blocked by coastal tsunami surge exclusion buffer.",
      intersecting_incidents: [
        {
          incident_id: "TSU-001",
          code: "SIM-TSU-01",
          title: "Elliott Bay Waterfront Tsunami Inundation",
          hazard_type: "TSUNAMI",
          severity: "CRITICAL",
          buffer_meters: 120,
          overlap_km: 0.82,
        },
      ],
      geometry: {
        type: "LineString",
        coordinates: [
          [-122.320088, 47.619603], [-122.322102, 47.619904], [-122.323927, 47.619703],
          [-122.325639, 47.618496], [-122.328034, 47.618497], [-122.331068, 47.618518],
          [-122.334001, 47.618528], [-122.337207, 47.618564], [-122.339861, 47.618545],
          [-122.342225, 47.618553], [-122.345158, 47.618568], [-122.347988, 47.618578],
          [-122.350156, 47.618591], [-122.351946, 47.618587], [-122.352849, 47.619073],
          [-122.352826, 47.620922],
        ],
      },
      routing_provider: "Precomputed OSRM Road Fixture",
      waypoints_used: [],
      steps: [],
    },
  ],
  no_safe_route_reason: null,
  unavailable_reason: null,
};
