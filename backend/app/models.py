"""Relational SQLAlchemy ORM models for HAVEN (including Operation Doomfall & Smart 911)."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(UTC)


class AppState(Base):
    """Singleton operational state (active scenario, demo version)."""

    __tablename__ = "app_state"

    key: Mapped[str] = mapped_column(String(48), primary_key=True)
    value: Mapped[str] = mapped_column(String(120), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class SimState(Base):
    """Persistent simulation clock and threat state for Operation Doomfall."""

    __tablename__ = "sim_state"

    id: Mapped[str] = mapped_column(String(24), primary_key=True, default="SIMULATION")
    tick: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    threat_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    auto_tick: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class RouteCache(Base):
    """Short-lived route plan cache keyed by origin, destination, and hazard version."""

    __tablename__ = "route_cache"

    key: Mapped[str] = mapped_column(String(160), primary_key=True)
    hazard_version: Mapped[str] = mapped_column(String(64), nullable=False)
    response_json: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class Shelter(Base):
    __tablename__ = "shelters"
    __table_args__ = (
        CheckConstraint("total_capacity > 0", name="ck_shelter_total_positive"),
        CheckConstraint("occupied_capacity >= 0", name="ck_shelter_occupied_nonneg"),
        CheckConstraint(
            "occupied_capacity <= total_capacity",
            name="ck_shelter_no_overcapacity",
        ),
        CheckConstraint(
            "status IN ('OPERATIONAL', 'LIMITED', 'FULL', 'STANDBY', 'CLOSED')",
            name="ck_shelter_status",
        ),
        Index("ix_shelters_status", "status"),
        Index("ix_shelters_district", "district"),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    district: Mapped[str] = mapped_column(String(64), nullable=False)
    address: Mapped[str] = mapped_column(String(200), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    total_capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    occupied_capacity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    facilities_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="OPERATIONAL")
    power_source: Mapped[str] = mapped_column(String(64), nullable=False, default="Backup Microgrid")
    contact_channel: Mapped[str] = mapped_column(String(64), nullable=False, default="VHF Ch 16")
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    registrations: Mapped[list[DisplacedRegistration]] = relationship(
        back_populates="shelter",
    )


class DisasterIncident(Base):
    __tablename__ = "disaster_incidents"
    __table_args__ = (
        CheckConstraint(
            "severity IN ('CRITICAL', 'HIGH', 'MODERATE', 'LOW')",
            name="ck_incident_severity",
        ),
        CheckConstraint(
            "status IN ('ACTIVE', 'CONTAINED', 'MONITORING', 'RESOLVED')",
            name="ck_incident_status",
        ),
        Index("ix_incidents_status_severity", "status", "severity"),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    code: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False)
    hazard_type: Mapped[str] = mapped_column(String(24), nullable=False, default="INFRASTRUCTURE")
    scenario_key: Mapped[str] = mapped_column(String(24), nullable=False, default="INFRASTRUCTURE")
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="ACTIVE")
    center_lat: Mapped[float] = mapped_column(Float, nullable=False)
    center_lon: Mapped[float] = mapped_column(Float, nullable=False)
    polygon_geojson: Mapped[str] = mapped_column(Text, nullable=False)
    affected_area_km2: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    estimated_affected_population: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    buffer_meters: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    depth_meters_sim: Mapped[str | None] = mapped_column(String(48), nullable=True)
    block_routing: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    summary: Mapped[str] = mapped_column(String(500), nullable=False)
    advisory: Mapped[str] = mapped_column(String(300), nullable=False)
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    reported_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class SafeZone(Base):
    __tablename__ = "safe_zones"
    __table_args__ = (
        CheckConstraint(
            "security_tier IN ('TIER_1', 'TIER_2', 'STAGING')",
            name="ck_safe_zone_tier",
        ),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    district: Mapped[str] = mapped_column(String(64), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    radius_meters: Mapped[int] = mapped_column(Integer, nullable=False, default=550)
    security_tier: Mapped[str] = mapped_column(String(16), nullable=False, default="TIER_1")
    description: Mapped[str] = mapped_column(String(300), nullable=False)
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class PopulationOverlay(Base):
    __tablename__ = "population_overlays"

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    estimated_displaced: Mapped[int] = mapped_column(Integer, nullable=False)
    density_level: Mapped[str] = mapped_column(String(16), nullable=False)
    radius_meters: Mapped[int] = mapped_column(Integer, nullable=False, default=900)
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class GatheringPoint(Base):
    __tablename__ = "gathering_points"

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    check_ins: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    scanner_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    detection_rate: Mapped[float] = mapped_column(Float, nullable=False, default=0.75)
    capacity: Mapped[int] = mapped_column(Integer, nullable=False, default=500)
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class EvacuationZone(Base):
    """Simulated population zone used by the whole-city evacuation planner."""

    __tablename__ = "evacuation_zones"

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    district: Mapped[str] = mapped_column(String(64), nullable=False)
    polygon_geojson: Mapped[str] = mapped_column(Text, nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    population: Mapped[int] = mapped_column(Integer, nullable=False)
    vulnerable_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="MONITOR")
    comms_reachable: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class EvacuationPlan(Base):
    __tablename__ = "evacuation_plans"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PROPOSED', 'ISSUED', 'SUPERSEDED', 'CANCELLED')",
            name="ck_evacuation_plan_status",
        ),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    zone_id: Mapped[str] = mapped_column(
        String(24), ForeignKey("evacuation_zones.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="PROPOSED")
    planned_flow_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    superseded_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    issued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PlanWave(Base):
    __tablename__ = "plan_waves"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PENDING', 'ISSUED', 'DEPARTED', 'CHECKED_IN', 'CANCELLED', 'EXPIRED')",
            name="ck_plan_wave_status",
        ),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    plan_id: Mapped[str] = mapped_column(
        String(24), ForeignKey("evacuation_plans.id", ondelete="CASCADE"), nullable=False
    )
    zone_id: Mapped[str] = mapped_column(
        String(24), ForeignKey("evacuation_zones.id", ondelete="RESTRICT"), nullable=False
    )
    shelter_id: Mapped[str] = mapped_column(
        String(24), ForeignKey("shelters.id", ondelete="RESTRICT"), nullable=False
    )
    registration_id: Mapped[str | None] = mapped_column(
        String(24), ForeignKey("displaced_registrations.id", ondelete="SET NULL"), nullable=True
    )
    wave_index: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    priority_group: Mapped[str] = mapped_column(String(24), nullable=False, default="GENERAL")
    people: Mapped[int] = mapped_column(Integer, nullable=False)
    depart_tick: Mapped[int] = mapped_column(Integer, nullable=False)
    eta_min: Mapped[int] = mapped_column(Integer, nullable=False)
    risk_score: Mapped[float] = mapped_column(Float, nullable=False)
    road_key: Mapped[str] = mapped_column(String(160), nullable=False, default="")
    route_geometry_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    explanation: Mapped[str] = mapped_column(String(500), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="PENDING")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class DisplacedRegistration(Base):
    __tablename__ = "displaced_registrations"
    __table_args__ = (
        CheckConstraint("group_size >= 1 AND group_size <= 250", name="ck_reg_group_size"),
        CheckConstraint(
            "status IN ('PENDING', 'IN_TRANSIT', 'CHECKED_IN', 'RELOCATED', 'CANCELLED')",
            name="ck_reg_status",
        ),
        Index("ix_registrations_shelter", "shelter_id"),
        Index("ix_registrations_status", "status"),
        Index("ix_registrations_created", "registered_at"),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    public_ref: Mapped[str] = mapped_column(String(20), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(100), nullable=False)
    is_anonymous: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    group_size: Mapped[int] = mapped_column(Integer, nullable=False)
    origin_location: Mapped[str] = mapped_column(String(160), nullable=False)
    shelter_id: Mapped[str] = mapped_column(
        String(24), ForeignKey("shelters.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="CHECKED_IN")
    priority_needs: Mapped[str] = mapped_column(String(200), nullable=False, default="General Shelter")
    capacity_held: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    registered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    shelter: Mapped[Shelter] = relationship(back_populates="registrations")


class EvacuationRoute(Base):
    __tablename__ = "evacuation_routes"
    __table_args__ = (
        CheckConstraint(
            "hazard_status IN ('NO_KNOWN_SIMULATED_HAZARDS', 'INTERSECTS_HAZARD', 'UNAVAILABLE')",
            name="ck_route_hazard_status",
        ),
        Index("ix_routes_created", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    origin_label: Mapped[str] = mapped_column(String(120), nullable=False)
    origin_lat: Mapped[float] = mapped_column(Float, nullable=False)
    origin_lon: Mapped[float] = mapped_column(Float, nullable=False)
    destination_shelter_id: Mapped[str] = mapped_column(
        String(24), ForeignKey("shelters.id", ondelete="RESTRICT"), nullable=False
    )
    destination_label: Mapped[str] = mapped_column(String(120), nullable=False)
    distance_km: Mapped[float] = mapped_column(Float, nullable=False)
    duration_minutes: Mapped[float] = mapped_column(Float, nullable=False)
    hazard_status: Mapped[str] = mapped_column(String(36), nullable=False)
    validation_status: Mapped[str] = mapped_column(String(24), nullable=False, default="VALID_CLEAR")
    rejection_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    intersecting_incidents_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    geometry_geojson: Mapped[str] = mapped_column(Text, nullable=False)
    routing_provider: Mapped[str] = mapped_column(String(32), nullable=False, default="OSRM")
    is_alternative: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_saved_corridor: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class EmergencyAlert(Base):
    __tablename__ = "emergency_alerts"
    __table_args__ = (
        CheckConstraint(
            "severity IN ('CRITICAL', 'WARNING', 'ADVISORY', 'INFO')",
            name="ck_alert_severity",
        ),
        Index("ix_alerts_issued", "issued_at"),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(String(140), nullable=False)
    message: Mapped[str] = mapped_column(String(600), nullable=False)
    sector: Mapped[str] = mapped_column(String(64), nullable=False)
    incident_id: Mapped[str | None] = mapped_column(
        String(24), ForeignKey("disaster_incidents.id", ondelete="SET NULL"), nullable=True
    )
    acknowledged: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    issued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class SystemActivity(Base):
    __tablename__ = "system_activity"
    __table_args__ = (Index("ix_activity_created", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    actor: Mapped[str] = mapped_column(String(64), nullable=False)
    summary: Mapped[str] = mapped_column(String(300), nullable=False)
    entity_ref: Mapped[str | None] = mapped_column(String(48), nullable=True)
    severity: Mapped[str] = mapped_column(String(16), nullable=False, default="INFO")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


# ---- Smart 911 & Rescue Dispatch Models ----

class ResourcePool(Base):
    """Atomic countable pools (personnel, emergency supply kits)."""

    __tablename__ = "resource_pools"
    __table_args__ = (
        CheckConstraint("total >= 0", name="ck_pool_total_nonneg"),
        CheckConstraint("allocated >= 0 AND allocated <= total", name="ck_pool_bounds"),
    )

    key: Mapped[str] = mapped_column(String(32), primary_key=True)
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    unit_label: Mapped[str] = mapped_column(String(32), nullable=False)
    total: Mapped[int] = mapped_column(Integer, nullable=False)
    allocated: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class RescueRequest(Base):
    __tablename__ = "rescue_requests"
    __table_args__ = (
        CheckConstraint("people_count >= 1 AND people_count <= 200", name="ck_rescue_people"),
        CheckConstraint(
            "severity IN ('CRITICAL', 'HIGH', 'MODERATE')",
            name="ck_rescue_severity",
        ),
        CheckConstraint(
            "status IN ('PENDING', 'SHORTAGE', 'DISPATCHED', 'ON_SCENE', 'COMPLETED', 'CANCELLED')",
            name="ck_rescue_status",
        ),
        Index("ix_rescue_req_status", "status"),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    public_ref: Mapped[str] = mapped_column(String(20), nullable=False, unique=True)
    caller_label: Mapped[str] = mapped_column(String(100), nullable=False)
    is_anonymous: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    emergency_type: Mapped[str] = mapped_column(String(32), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    people_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    location_label: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="PENDING")
    shortage_warning: Mapped[str | None] = mapped_column(String(300), nullable=True)
    notes: Mapped[str] = mapped_column(String(400), nullable=False, default="")
    scenario_key: Mapped[str] = mapped_column(String(24), nullable=False, default="INFRASTRUCTURE")
    is_simulated: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    injured: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    trapped: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    children: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    elderly: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    source_trust: Mapped[float] = mapped_column(Float, nullable=False, default=0.25)
    urgency_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    merged_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class RescueUnit(Base):
    __tablename__ = "rescue_units"
    __table_args__ = (
        CheckConstraint(
            "unit_type IN ('VEHICLE', 'MEDICAL_TEAM', 'BOAT')",
            name="ck_unit_type",
        ),
        CheckConstraint(
            "status IN ('AVAILABLE', 'DEPLOYED', 'MAINTENANCE', 'OFFLINE')",
            name="ck_unit_status",
        ),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    callsign: Mapped[str] = mapped_column(String(40), nullable=False)
    unit_type: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="AVAILABLE")
    base_district: Mapped[str] = mapped_column(String(64), nullable=False)
    current_lat: Mapped[float] = mapped_column(Float, nullable=False)
    current_lon: Mapped[float] = mapped_column(Float, nullable=False)
    assigned_request_id: Mapped[str | None] = mapped_column(
        String(24), ForeignKey("rescue_requests.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )


class DispatchAllocation(Base):
    """Immutable assignment & release audit history for Smart 911 resources."""

    __tablename__ = "dispatch_allocations"
    __table_args__ = (
        CheckConstraint("status IN ('ACTIVE', 'RELEASED')", name="ck_alloc_status"),
        Index("ix_alloc_request", "request_id"),
    )

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    request_id: Mapped[str] = mapped_column(
        String(24), ForeignKey("rescue_requests.id", ondelete="CASCADE"), nullable=False
    )
    unit_ids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    personnel_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    kits_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    assigned_by: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="ACTIVE")
    allocated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
