"""Consistent ORM-to-schema serialization with privacy masking."""

from __future__ import annotations

import json

from sqlalchemy import select

from app.models import (
    DisasterIncident,
    DispatchAllocation,
    DisplacedRegistration,
    EmergencyAlert,
    EvacuationPlan,
    EvacuationRoute,
    EvacuationZone,
    PlanWave,
    PopulationOverlay,
    RescueRequest,
    RescueUnit,
    ResourcePool,
    SafeZone,
    Shelter,
    SystemActivity,
)
from app.schemas import (
    ActivityOut,
    AlertOut,
    DispatchAllocationOut,
    EvacuationPlanOut,
    EvacuationZoneOut,
    HazardIntersection,
    IncidentOut,
    PlanWaveOut,
    PopulationOverlayOut,
    RegistrationOut,
    RescueRequestOut,
    RescueUnitOut,
    ResourcePoolOut,
    RouteOut,
    SafeZoneOut,
    ShelterOut,
)
from app.security import mask_display_name


def serialize_shelter(s: Shelter) -> ShelterOut:
    remaining = max(0, s.total_capacity - s.occupied_capacity)
    pct = round((s.occupied_capacity / s.total_capacity) * 100.0, 1) if s.total_capacity > 0 else 0.0
    try:
        facilities = json.loads(s.facilities_json)
        if not isinstance(facilities, list):
            facilities = []
    except json.JSONDecodeError:
        facilities = []
    return ShelterOut(
        id=s.id,
        name=s.name,
        district=s.district,
        address=s.address,
        latitude=s.latitude,
        longitude=s.longitude,
        total_capacity=s.total_capacity,
        occupied_capacity=s.occupied_capacity,
        remaining_capacity=remaining,
        occupancy_percent=pct,
        facilities=[str(f) for f in facilities],
        status=s.status,  # type: ignore[arg-type]
        power_source=s.power_source,
        contact_channel=s.contact_channel,
        is_simulated=bool(s.is_simulated),
        updated_at=s.updated_at,
    )


def serialize_incident(inc: DisasterIncident) -> IncidentOut:
    try:
        polygon = json.loads(inc.polygon_geojson)
    except json.JSONDecodeError:
        polygon = {"type": "Polygon", "coordinates": []}
    return IncidentOut(
        id=inc.id,
        code=inc.code,
        title=inc.title,
        category=inc.category,
        hazard_type=inc.hazard_type,
        scenario_key=inc.scenario_key,
        severity=inc.severity,  # type: ignore[arg-type]
        status=inc.status,
        center_lat=inc.center_lat,
        center_lon=inc.center_lon,
        polygon=polygon,
        affected_area_km2=inc.affected_area_km2,
        estimated_affected_population=inc.estimated_affected_population,
        buffer_meters=inc.buffer_meters,
        depth_meters_sim=inc.depth_meters_sim,
        block_routing=bool(inc.block_routing),
        summary=inc.summary,
        advisory=inc.advisory,
        is_simulated=bool(inc.is_simulated),
        reported_at=inc.reported_at,
        updated_at=inc.updated_at,
    )


def serialize_safe_zone(z: SafeZone) -> SafeZoneOut:
    return SafeZoneOut(
        id=z.id,
        name=z.name,
        district=z.district,
        latitude=z.latitude,
        longitude=z.longitude,
        radius_meters=z.radius_meters,
        security_tier=z.security_tier,
        description=z.description,
        is_simulated=bool(z.is_simulated),
    )


def serialize_overlay(o: PopulationOverlay) -> PopulationOverlayOut:
    return PopulationOverlayOut(
        id=o.id,
        label=o.label,
        latitude=o.latitude,
        longitude=o.longitude,
        estimated_displaced=o.estimated_displaced,
        density_level=o.density_level,
        radius_meters=o.radius_meters,
        is_simulated=bool(o.is_simulated),
    )


def serialize_evacuation_zone(zone: EvacuationZone) -> EvacuationZoneOut:
    try:
        polygon = json.loads(zone.polygon_geojson)
    except json.JSONDecodeError:
        polygon = {"type": "Polygon", "coordinates": []}
    return EvacuationZoneOut(
        id=zone.id,
        name=zone.name,
        district=zone.district,
        polygon=polygon,
        latitude=zone.latitude,
        longitude=zone.longitude,
        population=zone.population,
        vulnerable_count=zone.vulnerable_count,
        status=zone.status,
        comms_reachable=bool(zone.comms_reachable),
        is_simulated=bool(zone.is_simulated),
    )


def serialize_plan_wave(wave: PlanWave, shelter_name: str) -> PlanWaveOut:
    try:
        geometry = json.loads(wave.route_geometry_json)
    except json.JSONDecodeError:
        geometry = {}
    return PlanWaveOut(
        id=wave.id,
        plan_id=wave.plan_id,
        zone_id=wave.zone_id,
        shelter_id=wave.shelter_id,
        shelter_name=shelter_name,
        registration_id=wave.registration_id,
        wave_index=wave.wave_index,
        priority_group=wave.priority_group,
        people=wave.people,
        depart_tick=wave.depart_tick,
        eta_min=wave.eta_min,
        risk_score=wave.risk_score,
        road_key=wave.road_key,
        route_geometry=geometry,
        explanation=wave.explanation,
        status=wave.status,
        expires_at=wave.expires_at,
    )


def serialize_evacuation_plan(
    db,
    plan: EvacuationPlan,
) -> EvacuationPlanOut:
    zone = db.get(EvacuationZone, plan.zone_id)
    try:
        planned_flow = json.loads(plan.planned_flow_json)
        if not isinstance(planned_flow, dict):
            planned_flow = {}
    except json.JSONDecodeError:
        planned_flow = {}
    waves = []
    for wave in db.scalars(
        select(PlanWave).where(PlanWave.plan_id == plan.id).order_by(PlanWave.wave_index)
    ):
        shelter = db.get(Shelter, wave.shelter_id)
        waves.append(serialize_plan_wave(wave, shelter.name if shelter else wave.shelter_id))
    return EvacuationPlanOut(
        id=plan.id,
        zone_id=plan.zone_id,
        zone_name=zone.name if zone else plan.zone_id,
        status=plan.status,
        planned_flow={str(key): int(value) for key, value in planned_flow.items()},
        superseded_reason=plan.superseded_reason,
        created_at=plan.created_at,
        issued_at=plan.issued_at,
        waves=waves,
    )


def serialize_registration(
    reg: DisplacedRegistration,
    shelter_name: str,
    reveal_pii: bool,
) -> RegistrationOut:
    masked = not reveal_pii and not bool(reg.is_anonymous)
    name = reg.display_name if (reveal_pii or reg.is_anonymous) else mask_display_name(reg.display_name, False)
    return RegistrationOut(
        id=reg.id,
        public_ref=reg.public_ref,
        display_name=name,
        is_anonymous=bool(reg.is_anonymous),
        is_masked=masked,
        group_size=reg.group_size,
        origin_location=reg.origin_location,
        shelter_id=reg.shelter_id,
        shelter_name=shelter_name,
        status=reg.status,  # type: ignore[arg-type]
        priority_needs=reg.priority_needs,
        capacity_held=bool(reg.capacity_held),
        registered_at=reg.registered_at,
        updated_at=reg.updated_at,
    )


def serialize_route(r: EvacuationRoute) -> RouteOut:
    try:
        incidents = [HazardIntersection(**item) for item in json.loads(r.intersecting_incidents_json)]
    except (json.JSONDecodeError, TypeError, ValueError):
        incidents = []
    try:
        geom = json.loads(r.geometry_geojson)
    except json.JSONDecodeError:
        geom = {"type": "LineString", "coordinates": []}
    return RouteOut(
        id=r.id,
        label=r.label,
        origin_label=r.origin_label,
        origin_lat=r.origin_lat,
        origin_lon=r.origin_lon,
        destination_shelter_id=r.destination_shelter_id,
        destination_label=r.destination_label,
        distance_km=r.distance_km,
        duration_minutes=r.duration_minutes,
        hazard_status=r.hazard_status,
        validation_status=r.validation_status,
        rejection_reason=r.rejection_reason,
        intersecting_incidents=incidents,
        geometry=geom,
        routing_provider=r.routing_provider,
        is_alternative=bool(r.is_alternative),
        is_saved_corridor=bool(r.is_saved_corridor),
        created_at=r.created_at,
    )


def serialize_alert(a: EmergencyAlert) -> AlertOut:
    return AlertOut(
        id=a.id,
        severity=a.severity,  # type: ignore[arg-type]
        title=a.title,
        message=a.message,
        sector=a.sector,
        incident_id=a.incident_id,
        acknowledged=bool(a.acknowledged),
        is_simulated=bool(a.is_simulated),
        issued_at=a.issued_at,
    )


def serialize_activity(act: SystemActivity) -> ActivityOut:
    return ActivityOut(
        id=act.id,
        event_type=act.event_type,
        actor=act.actor,
        summary=act.summary,
        entity_ref=act.entity_ref,
        severity=act.severity,
        created_at=act.created_at,
    )


def serialize_unit(u: RescueUnit) -> RescueUnitOut:
    return RescueUnitOut(
        id=u.id,
        callsign=u.callsign,
        unit_type=u.unit_type,  # type: ignore[arg-type]
        status=u.status,
        base_district=u.base_district,
        current_lat=u.current_lat,
        current_lon=u.current_lon,
        assigned_request_id=u.assigned_request_id,
        updated_at=u.updated_at,
    )


def serialize_pool(p: ResourcePool) -> ResourcePoolOut:
    return ResourcePoolOut(
        key=p.key,
        label=p.label,
        unit_label=p.unit_label,
        total=p.total,
        allocated=p.allocated,
        remaining=max(0, p.total - p.allocated),
    )


def serialize_allocation(a: DispatchAllocation) -> DispatchAllocationOut:
    try:
        unit_ids = [str(x) for x in json.loads(a.unit_ids_json)]
    except json.JSONDecodeError:
        unit_ids = []
    return DispatchAllocationOut(
        id=a.id,
        request_id=a.request_id,
        unit_ids=unit_ids,
        personnel_count=a.personnel_count,
        kits_count=a.kits_count,
        assigned_by=a.assigned_by,
        status=a.status,
        allocated_at=a.allocated_at,
        released_at=a.released_at,
    )


def serialize_rescue_request(
    r: RescueRequest,
    allocations: list[DispatchAllocation],
) -> RescueRequestOut:
    return RescueRequestOut(
        id=r.id,
        public_ref=r.public_ref,
        caller_label=r.caller_label,
        is_anonymous=bool(r.is_anonymous),
        emergency_type=r.emergency_type,  # type: ignore[arg-type]
        severity=r.severity,  # type: ignore[arg-type]
        people_count=r.people_count,
        latitude=r.latitude,
        longitude=r.longitude,
        location_label=r.location_label,
        status=r.status,  # type: ignore[arg-type]
        shortage_warning=r.shortage_warning,
        notes=r.notes,
        scenario_key=r.scenario_key,
        is_simulated=bool(r.is_simulated),
        injured=r.injured,
        trapped=r.trapped,
        children=r.children,
        elderly=r.elderly,
        source_trust=r.source_trust,
        urgency_score=r.urgency_score,
        merged_count=r.merged_count,
        allocations=[serialize_allocation(a) for a in allocations],
        created_at=r.created_at,
        updated_at=r.updated_at,
    )
