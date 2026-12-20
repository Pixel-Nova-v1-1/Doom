export type ShelterStatus = "OPERATIONAL" | "LIMITED" | "FULL" | "STANDBY" | "CLOSED";
export type RegistrationStatus = "PENDING" | "IN_TRANSIT" | "CHECKED_IN" | "RELOCATED" | "CANCELLED";
export type SeverityLevel = "CRITICAL" | "HIGH" | "MODERATE" | "LOW" | "WARNING" | "ADVISORY" | "INFO";
export type HazardType = "TSUNAMI" | "EARTHQUAKE" | "WILDFIRE" | "INFRASTRUCTURE";
export type ScenarioKey = "NORMAL" | "INFRASTRUCTURE" | "EARTHQUAKE" | "TSUNAMI" | "COMBINED";
export type EmergencyType =
  | "WATER_RESCUE"
  | "STRUCTURAL_COLLAPSE"
  | "WILDFIRE_EVAC"
  | "MEDICAL_ASSIST"
  | "SUPPLY_DROP"
  | "STRANDED_GROUP";
export type RescueSeverity = "CRITICAL" | "HIGH" | "MODERATE";
export type RescueStatus = "PENDING" | "SHORTAGE" | "DISPATCHED" | "ON_SCENE" | "COMPLETED" | "CANCELLED";
export type UnitType = "VEHICLE" | "MEDICAL_TEAM" | "BOAT";

export interface AuthSession {
  authenticated: boolean;
  username: string | null;
  role: string | null;
  expires_at: string | null;
  auth_mode: string;
}

export interface Shelter {
  id: string;
  name: string;
  district: string;
  address: string;
  latitude: number;
  longitude: number;
  total_capacity: number;
  occupied_capacity: number;
  remaining_capacity: number;
  occupancy_percent: number;
  facilities: string[];
  status: ShelterStatus;
  power_source: string;
  contact_channel: string;
  is_simulated: boolean;
  updated_at: string;
}

export interface GeoJsonPolygon {
  type: "Polygon";
  coordinates: number[][][];
}

export interface GeoJsonLineString {
  type: "LineString";
  coordinates: number[][];
}

export interface DisasterIncident {
  id: string;
  code: string;
  title: string;
  category: string;
  hazard_type: string;
  scenario_key: string;
  severity: "CRITICAL" | "HIGH" | "MODERATE" | "LOW";
  status: string;
  center_lat: number;
  center_lon: number;
  polygon: GeoJsonPolygon;
  affected_area_km2: number;
  estimated_affected_population: number;
  buffer_meters: number;
  depth_meters_sim: string | null;
  block_routing: boolean;
  summary: string;
  advisory: string;
  is_simulated: boolean;
  reported_at: string;
  updated_at: string;
}

export interface SafeZone {
  id: string;
  name: string;
  district: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  security_tier: string;
  description: string;
  is_simulated: boolean;
}

export interface PopulationOverlay {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  estimated_displaced: number;
  density_level: string;
  radius_meters: number;
  is_simulated: boolean;
}

export interface Registration {
  id: string;
  public_ref: string;
  display_name: string;
  is_anonymous: boolean;
  is_masked: boolean;
  group_size: number;
  origin_location: string;
  shelter_id: string;
  shelter_name: string;
  status: RegistrationStatus;
  priority_needs: string;
  capacity_held: boolean;
  registered_at: string;
  updated_at: string;
}

export interface RegistrationCreateResponse {
  registration: Registration;
  shelter_remaining_capacity: number;
  shelter_status: ShelterStatus;
  message: string;
}

export interface HazardIntersection {
  incident_id: string;
  code: string;
  title: string;
  hazard_type: string;
  severity: string;
  buffer_meters: number;
  overlap_km: number;
}

export interface RouteStep {
  instruction: string;
  distance_m: number;
}

export interface PlannedRouteOption {
  id: string;
  label: string;
  is_alternative: boolean;
  distance_km: number;
  duration_minutes: number;
  hazard_status: "NO_KNOWN_SIMULATED_HAZARDS" | "INTERSECTS_HAZARD";
  validation_status: "VALID_CLEAR" | "REJECTED_HAZARD";
  rejection_reason: string | null;
  hazard_note: string;
  intersecting_incidents: HazardIntersection[];
  geometry: GeoJsonLineString;
  routing_provider: string;
  waypoints_used: Array<{ lat: number; lon: number }>;
  steps: RouteStep[];
}

export interface RoutePlanResponse {
  status: "OK" | "NO_SAFE_ROUTE" | "UNAVAILABLE";
  active_scenario: string;
  routing_provider: string;
  fallback_mode: boolean;
  disclaimer: string;
  origin_label: string;
  origin_lat: number;
  origin_lon: number;
  destination_shelter_id: string;
  destination_label: string;
  destination_lat: number;
  destination_lon: number;
  straight_line_reference_km: number | null;
  recommended_route_id: string | null;
  routes: PlannedRouteOption[];
  rejected_routes: PlannedRouteOption[];
  no_safe_route_reason: string | null;
  unavailable_reason: string | null;
}

export interface SavedRoute {
  id: string;
  label: string;
  origin_label: string;
  origin_lat: number;
  origin_lon: number;
  destination_shelter_id: string;
  destination_label: string;
  distance_km: number;
  duration_minutes: number;
  hazard_status: string;
  validation_status: string;
  rejection_reason: string | null;
  intersecting_incidents: HazardIntersection[];
  geometry: GeoJsonLineString;
  routing_provider: string;
  is_alternative: boolean;
  is_saved_corridor: boolean;
  created_at: string;
}

export interface EmergencyAlert {
  id: string;
  severity: "CRITICAL" | "WARNING" | "ADVISORY" | "INFO";
  title: string;
  message: string;
  sector: string;
  incident_id: string | null;
  acknowledged: boolean;
  is_simulated: boolean;
  issued_at: string;
}

export interface ActivityEvent {
  id: number;
  event_type: string;
  actor: string;
  summary: string;
  entity_ref: string | null;
  severity: string;
  created_at: string;
}

export interface ScenarioDescriptor {
  key: ScenarioKey;
  name: string;
  tagline: string;
  severity_level: string;
  hazard_types: string[];
  is_active: boolean;
}

export interface ScenarioActivateResponse {
  active_scenario: ScenarioKey;
  name: string;
  message: string;
  active_incidents_count: number;
  open_rescue_requests_count: number;
  affected_population_total: number;
}

export interface RescueUnit {
  id: string;
  callsign: string;
  unit_type: UnitType;
  status: string;
  base_district: string;
  current_lat: number;
  current_lon: number;
  assigned_request_id: string | null;
  updated_at: string;
}

export interface ResourcePool {
  key: string;
  label: string;
  unit_label: string;
  total: number;
  allocated: number;
  remaining: number;
}

export interface DispatchAllocation {
  id: string;
  request_id: string;
  unit_ids: string[];
  personnel_count: number;
  kits_count: number;
  assigned_by: string;
  status: string;
  allocated_at: string;
  released_at: string | null;
}

export interface RescueRequest {
  id: string;
  public_ref: string;
  caller_label: string;
  is_anonymous: boolean;
  emergency_type: EmergencyType;
  severity: RescueSeverity;
  people_count: number;
  latitude: number;
  longitude: number;
  location_label: string;
  status: RescueStatus;
  shortage_warning: string | null;
  notes: string;
  scenario_key: string;
  is_simulated: boolean;
  allocations: DispatchAllocation[];
  created_at: string;
  updated_at: string;
}

export interface DispatchOverview {
  disclaimer: string;
  active_scenario: string;
  units: RescueUnit[];
  pools: ResourcePool[];
  requests: RescueRequest[];
  available_vehicles: number;
  available_medical_teams: number;
  available_boats: number;
  available_personnel: number;
  available_kits: number;
}

export interface DistrictCapacityItem {
  district: string;
  total_capacity: number;
  occupied_capacity: number;
  remaining_capacity: number;
  shelter_count: number;
}

export interface DashboardSummary {
  data_notice: string;
  active_scenario: string;
  crisis_level: string;
  active_incidents_count: number;
  critical_incidents_count: number;
  affected_population_total: number;
  total_shelters: number;
  operational_shelters: number;
  total_capacity: number;
  occupied_capacity: number;
  remaining_capacity: number;
  occupancy_percent: number;
  displaced_registered_groups: number;
  displaced_registered_people: number;
  estimated_region_displaced: number;
  active_evacuation_operations: number;
  open_rescue_requests: number;
  available_rescue_units: number;
  unacknowledged_alerts: number;
  district_breakdown: DistrictCapacityItem[];
  recent_alerts: EmergencyAlert[];
  recent_activity: ActivityEvent[];
  shelters_snapshot: Shelter[];
  generated_at: string;
}

export interface AssistantResponse {
  reply: string;
  engine_mode: "RULE_BASED_LOCAL" | "EXTERNAL_LLM";
  engine_label: string;
  disclaimer: string;
  matched_topics: string[];
  referenced_shelters: Array<{ id: string; name: string; remaining: number; status: string }>;
  referenced_incidents: Array<{ id: string; code: string; title: string; severity: string }>;
  suggested_prompts: string[];
}

export interface EvacuationZone {
  id: string;
  name: string;
  district: string;
  polygon: { type: "Polygon"; coordinates: number[][][] };
  latitude: number;
  longitude: number;
  population: number;
  vulnerable_count: number;
  status: string;
  comms_reachable: boolean;
  is_simulated: boolean;
}

export interface GatheringPoint {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  check_ins: number;
  scanner_count: number;
  detection_rate: number;
  capacity: number;
  crowd_estimate: { value: number; low: number; high: number };
  is_simulated: boolean;
}

export interface TriageIncident {
  id: string;
  public_ref: string;
  merged_count: number;
  people_count: number;
  urgency_score: number;
  source_trust: number;
  injured: number;
  trapped: number;
  children: number;
  elderly: number;
  latitude: number;
  longitude: number;
  is_simulated: boolean;
}

export interface SettlementRanking {
  shelter_id: string;
  name: string;
  district: string;
  latitude: number;
  longitude: number;
  score: number;
  water: number;
  food_access: number;
  energy: number;
  hazard_distance_km: number;
  expansion_room: number;
  connectivity: number;
  is_simulated: boolean;
}
