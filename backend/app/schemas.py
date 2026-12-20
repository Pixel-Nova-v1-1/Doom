"""Strict Pydantic v2 schemas for HAVEN REST API (extra='forbid' prevents mass assignment)."""

from __future__ import annotations

import math
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StrictBase(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _check_finite_lat(v: float) -> float:
    if not math.isfinite(v) or not (-90.0 <= v <= 90.0):
        raise ValueError("Latitude must be finite and between -90 and 90")
    return v


def _check_finite_lon(v: float) -> float:
    if not math.isfinite(v) or not (-180.0 <= v <= 180.0):
        raise ValueError("Longitude must be finite and between -180 and 180")
    return v


ShelterStatus = Literal["OPERATIONAL", "LIMITED", "FULL", "STANDBY", "CLOSED"]
RegistrationStatus = Literal["PENDING", "IN_TRANSIT", "CHECKED_IN", "RELOCATED", "CANCELLED"]
AlertSeverity = Literal["CRITICAL", "WARNING", "ADVISORY", "INFO"]
IncidentSeverity = Literal["CRITICAL", "HIGH", "MODERATE", "LOW"]
HazardType = Literal["TSUNAMI", "EARTHQUAKE", "WILDFIRE", "INFRASTRUCTURE"]
ScenarioKey = Literal["NORMAL", "INFRASTRUCTURE", "EARTHQUAKE", "TSUNAMI", "COMBINED"]
EmergencyType = Literal[
    "WATER_RESCUE",
    "STRUCTURAL_COLLAPSE",
    "WILDFIRE_EVAC",
    "MEDICAL_ASSIST",
    "SUPPLY_DROP",
    "STRANDED_GROUP",
]
RescueSeverity = Literal["CRITICAL", "HIGH", "MODERATE"]
RescueStatus = Literal["PENDING", "SHORTAGE", "DISPATCHED", "ON_SCENE", "COMPLETED", "CANCELLED"]
UnitType = Literal["VEHICLE", "MEDICAL_TEAM", "BOAT"]


# ---- Auth ----

class LoginRequest(StrictBase):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class AuthSessionOut(BaseModel):
    authenticated: bool
    username: str | None = None
    role: str | None = None
    expires_at: str | None = None
    auth_mode: str = "HMAC_SESSION_COOKIE"


# ---- Shelters ----

class ShelterOut(BaseModel):
    id: str
    name: str
    district: str
    address: str
    latitude: float
    longitude: float
    total_capacity: int
    occupied_capacity: int
    remaining_capacity: int
    occupancy_percent: float
    facilities: list[str]
    status: ShelterStatus
    power_source: str
    contact_channel: str
    is_simulated: bool
    updated_at: datetime


class ShelterRegisterRequest(StrictBase):
    display_name: str | None = Field(default=None, max_length=100)
    anonymous: bool = False
    group_size: int = Field(ge=1, le=50)
    origin_location: str = Field(min_length=2, max_length=160)
    priority_needs: str = Field(default="General Shelter", min_length=2, max_length=200)


class ShelterUpdateRequest(StrictBase):
    occupied_capacity: int | None = Field(default=None, ge=0, le=100_000)
    status: ShelterStatus | None = None
    notes: str | None = Field(default=None, max_length=240)


# ---- Incidents / Zones / Overlays ----

class IncidentOut(BaseModel):
    id: str
    code: str
    title: str
    category: str
    hazard_type: str
    scenario_key: str
    severity: IncidentSeverity
    status: str
    center_lat: float
    center_lon: float
    polygon: dict[str, Any]
    affected_area_km2: float
    estimated_affected_population: int
    buffer_meters: int
    depth_meters_sim: str | None = None
    block_routing: bool
    summary: str
    advisory: str
    is_simulated: bool
    reported_at: datetime
    updated_at: datetime


class SafeZoneOut(BaseModel):
    id: str
    name: str
    district: str
    latitude: float
    longitude: float
    radius_meters: int
    security_tier: str
    description: str
    is_simulated: bool


class PopulationOverlayOut(BaseModel):
    id: str
    label: str
    latitude: float
    longitude: float
    estimated_displaced: int
    density_level: str
    radius_meters: int
    is_simulated: bool


class EvacuationZoneOut(BaseModel):
    id: str
    name: str
    district: str
    polygon: dict[str, Any]
    latitude: float
    longitude: float
    population: int
    vulnerable_count: int
    status: str
    comms_reachable: bool
    is_simulated: bool


class PlanWaveOut(BaseModel):
    id: str
    plan_id: str
    zone_id: str
    shelter_id: str
    shelter_name: str
    registration_id: str | None
    wave_index: int
    priority_group: str
    people: int
    depart_tick: int
    eta_min: int
    risk_score: float
    road_key: str
    route_geometry: dict[str, Any]
    explanation: str
    status: str
    expires_at: datetime


class EvacuationPlanOut(BaseModel):
    id: str
    zone_id: str
    zone_name: str
    status: Literal["PROPOSED", "ISSUED", "SUPERSEDED", "CANCELLED"]
    planned_flow: dict[str, int]
    superseded_reason: str | None
    created_at: datetime
    issued_at: datetime | None
    waves: list[PlanWaveOut]


# ---- Registrations ----

class RegistrationCreateRequest(StrictBase):
    display_name: str | None = Field(default=None, max_length=100)
    anonymous: bool = False
    group_size: int = Field(ge=1, le=50)
    origin_location: str = Field(min_length=2, max_length=160)
    shelter_id: str = Field(min_length=3, max_length=24, pattern=r"^SHL-[0-9]{3,6}$")
    priority_needs: str = Field(default="General Shelter", min_length=2, max_length=200)


class RegistrationUpdateRequest(StrictBase):
    status: RegistrationStatus
    shelter_id: str | None = Field(default=None, pattern=r"^SHL-[0-9]{3,6}$")


class RegistrationOut(BaseModel):
    id: str
    public_ref: str
    display_name: str
    is_anonymous: bool
    is_masked: bool
    group_size: int
    origin_location: str
    shelter_id: str
    shelter_name: str
    status: RegistrationStatus
    priority_needs: str
    capacity_held: bool
    registered_at: datetime
    updated_at: datetime


class RegistrationCreateOut(BaseModel):
    registration: RegistrationOut
    shelter_remaining_capacity: int
    shelter_status: ShelterStatus
    message: str


# ---- Evacuation Routing (Strict Hazard-Aware Validation) ----

class RoutePlanRequest(StrictBase):
    origin_lat: float
    origin_lon: float
    origin_label: str = Field(default="Custom Origin", min_length=1, max_length=120)
    destination_shelter_id: str = Field(pattern=r"^SHL-[0-9]{3,6}$")
    avoid_hazards: bool = True
    save_corridor: bool = False

    @field_validator("origin_lat")
    @classmethod
    def validate_lat(cls, v: float) -> float:
        return _check_finite_lat(v)

    @field_validator("origin_lon")
    @classmethod
    def validate_lon(cls, v: float) -> float:
        return _check_finite_lon(v)


class HazardIntersection(BaseModel):
    incident_id: str
    code: str
    title: str
    hazard_type: str = "INFRASTRUCTURE"
    severity: str
    buffer_meters: int = 60
    overlap_km: float


class PlannedRouteOption(BaseModel):
    id: str
    label: str
    is_alternative: bool
    distance_km: float
    duration_minutes: float
    hazard_status: Literal["NO_KNOWN_SIMULATED_HAZARDS", "INTERSECTS_HAZARD"]
    validation_status: Literal["VALID_CLEAR", "REJECTED_HAZARD"]
    rejection_reason: str | None = None
    hazard_note: str
    intersecting_incidents: list[HazardIntersection]
    geometry: dict[str, Any]
    routing_provider: str
    waypoints_used: list[dict[str, float]] = Field(default_factory=list)
    steps: list[dict[str, Any]] = Field(default_factory=list)


class RoutePlanResponse(BaseModel):
    status: Literal["OK", "NO_SAFE_ROUTE", "UNAVAILABLE"]
    active_scenario: str = "INFRASTRUCTURE"
    routing_provider: str
    fallback_mode: bool
    disclaimer: str
    origin_label: str
    origin_lat: float
    origin_lon: float
    destination_shelter_id: str
    destination_label: str
    destination_lat: float
    destination_lon: float
    straight_line_reference_km: float | None = None
    recommended_route_id: str | None = None
    routes: list[PlannedRouteOption] = Field(default_factory=list)
    rejected_routes: list[PlannedRouteOption] = Field(default_factory=list)
    no_safe_route_reason: str | None = None
    unavailable_reason: str | None = None


class RouteOut(BaseModel):
    id: str
    label: str
    origin_label: str
    origin_lat: float
    origin_lon: float
    destination_shelter_id: str
    destination_label: str
    distance_km: float
    duration_minutes: float
    hazard_status: str
    validation_status: str
    rejection_reason: str | None = None
    intersecting_incidents: list[HazardIntersection]
    geometry: dict[str, Any]
    routing_provider: str
    is_alternative: bool
    is_saved_corridor: bool
    created_at: datetime


# ---- Alerts & Activity ----

class AlertOut(BaseModel):
    id: str
    severity: AlertSeverity
    title: str
    message: str
    sector: str
    incident_id: str | None
    acknowledged: bool
    is_simulated: bool
    issued_at: datetime


class ActivityOut(BaseModel):
    id: int
    event_type: str
    actor: str
    summary: str
    entity_ref: str | None
    severity: str
    created_at: datetime


# ---- Scenarios (Operation Doomfall) ----

class ScenarioDescriptor(BaseModel):
    key: ScenarioKey
    name: str
    tagline: str
    severity_level: str
    hazard_types: list[str]
    is_active: bool


class ScenarioActivateResponse(BaseModel):
    active_scenario: ScenarioKey
    name: str
    message: str
    active_incidents_count: int
    open_rescue_requests_count: int
    affected_population_total: int


class SimStateOut(BaseModel):
    tick: int
    threat_level: int
    auto_tick: bool
    active_scenario: str
    updated_at: datetime


class SimThreatRequest(StrictBase):
    threat_level: int = Field(ge=1, le=5)


class SimAutoRequest(StrictBase):
    enabled: bool


class GatheringPointOut(BaseModel):
    id: str
    name: str
    latitude: float
    longitude: float
    check_ins: int
    scanner_count: int
    detection_rate: float
    capacity: int
    crowd_estimate: dict[str, int]
    is_simulated: bool


# ---- Smart 911 & Rescue Dispatch ----

class RescueUnitOut(BaseModel):
    id: str
    callsign: str
    unit_type: UnitType
    status: str
    base_district: str
    current_lat: float
    current_lon: float
    assigned_request_id: str | None
    updated_at: datetime


class ResourcePoolOut(BaseModel):
    key: str
    label: str
    unit_label: str
    total: int
    allocated: int
    remaining: int


class DispatchAllocationOut(BaseModel):
    id: str
    request_id: str
    unit_ids: list[str]
    personnel_count: int
    kits_count: int
    assigned_by: str
    status: str
    allocated_at: datetime
    released_at: datetime | None


class RescueRequestCreate(StrictBase):
    caller_label: str | None = Field(default=None, max_length=100)
    anonymous: bool = True
    emergency_type: EmergencyType
    severity: RescueSeverity
    people_count: int = Field(ge=1, le=200)
    latitude: float
    longitude: float
    location_label: str = Field(min_length=2, max_length=160)
    notes: str = Field(default="", max_length=400)
    injured: int = Field(default=0, ge=0, le=200)
    trapped: int = Field(default=0, ge=0, le=200)
    children: int = Field(default=0, ge=0, le=200)
    elderly: int = Field(default=0, ge=0, le=200)
    source_trust: float = Field(default=0.25, ge=0.0, le=1.0)

    @field_validator("latitude")
    @classmethod
    def val_lat(cls, v: float) -> float:
        return _check_finite_lat(v)

    @field_validator("longitude")
    @classmethod
    def val_lon(cls, v: float) -> float:
        return _check_finite_lon(v)


class RescueAllocateRequest(StrictBase):
    unit_ids: list[str] = Field(default_factory=list, max_length=8)
    personnel_count: int = Field(default=0, ge=0, le=24)
    kits_count: int = Field(default=0, ge=0, le=150)


class RescueRequestOut(BaseModel):
    id: str
    public_ref: str
    caller_label: str
    is_anonymous: bool
    emergency_type: EmergencyType
    severity: RescueSeverity
    people_count: int
    latitude: float
    longitude: float
    location_label: str
    status: RescueStatus
    shortage_warning: str | None
    notes: str
    scenario_key: str
    is_simulated: bool
    injured: int
    trapped: int
    children: int
    elderly: int
    source_trust: float
    urgency_score: float
    merged_count: int
    allocations: list[DispatchAllocationOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class DispatchOverviewOut(BaseModel):
    disclaimer: str
    active_scenario: str
    units: list[RescueUnitOut]
    pools: list[ResourcePoolOut]
    requests: list[RescueRequestOut]
    available_vehicles: int
    available_medical_teams: int
    available_boats: int
    available_personnel: int
    available_kits: int


# ---- Dashboard ----

class DistrictCapacityItem(BaseModel):
    district: str
    total_capacity: int
    occupied_capacity: int
    remaining_capacity: int
    shelter_count: int


class DashboardSummaryOut(BaseModel):
    data_notice: str
    active_scenario: str = "INFRASTRUCTURE"
    crisis_level: str
    active_incidents_count: int
    critical_incidents_count: int
    affected_population_total: int = 0
    total_shelters: int
    operational_shelters: int
    total_capacity: int
    occupied_capacity: int
    remaining_capacity: int
    occupancy_percent: float
    displaced_registered_groups: int
    displaced_registered_people: int
    estimated_region_displaced: int
    active_evacuation_operations: int
    open_rescue_requests: int = 0
    available_rescue_units: int = 0
    unacknowledged_alerts: int
    district_breakdown: list[DistrictCapacityItem]
    recent_alerts: list[AlertOut]
    recent_activity: list[ActivityOut]
    shelters_snapshot: list[ShelterOut]
    generated_at: datetime


# ---- Assistant ----

class AssistantQueryRequest(StrictBase):
    message: str = Field(min_length=1, max_length=1000)
    origin_district: str | None = Field(default=None, max_length=64)


class AssistantResponseOut(BaseModel):
    reply: str
    engine_mode: Literal["RULE_BASED_LOCAL", "EXTERNAL_LLM"]
    engine_label: str
    disclaimer: str
    matched_topics: list[str]
    referenced_shelters: list[dict[str, Any]]
    referenced_incidents: list[dict[str, Any]]
    suggested_prompts: list[str]
