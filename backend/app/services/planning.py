"""Whole-city evacuation planning using deterministic wave scoring and atomic reservations."""

from __future__ import annotations

import json
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    DisasterIncident,
    EmergencyAlert,
    EvacuationPlan,
    EvacuationZone,
    PlanWave,
    Shelter,
    SystemActivity,
)
from app.services.capacity import register_group_atomic, update_registration_atomic
from app.services.routing import haversine_km, plan_evacuation_route
from app.services.scenarios import get_active_scenario

WAVE_SIZE = 250
WAVE_TICK_STEP = 2
RESERVATION_GRACE_MINUTES = 15


def _straight_route_geometry(zone: EvacuationZone, shelter: Shelter) -> dict:
    return {
        "type": "LineString",
        "coordinates": [
            [zone.longitude, zone.latitude],
            [shelter.longitude, shelter.latitude],
        ],
    }


def expire_pending_reservations(db: Session) -> int:
    """Release PENDING plan reservations that passed ETA plus the grace period."""
    now = datetime.now(UTC)
    expired = 0
    waves = list(
        db.scalars(
            select(PlanWave).where(
                PlanWave.status == "PENDING",
                PlanWave.expires_at <= now,
            )
        )
    )
    for wave in waves:
        if wave.registration_id:
            try:
                update_registration_atomic(
                    db,
                    registration_id=wave.registration_id,
                    new_status="CANCELLED",
                    new_shelter_id=None,
                    actor="PLAN-EXPIRY",
                )
            except HTTPException:
                continue
        wave.status = "EXPIRED"
        expired += 1
        db.add(
            SystemActivity(
                event_type="PLAN_RESERVATION_EXPIRED",
                actor="PLAN-EXPIRY",
                summary=f"Released {wave.people} pending seats for wave {wave.id}.",
                entity_ref=wave.id,
                severity="WARNING",
                created_at=now,
            )
        )
    if expired:
        db.commit()
    return expired


def _needs_match(shelter: Shelter, priority_group: str) -> float:
    facilities = set(
        item.lower()
        for item in json.loads(shelter.facilities_json)
        if isinstance(item, str)
    ) if shelter.facilities_json else set()
    if priority_group == "VULNERABLE":
        if any("medical" in item or "accessible" in item or "ada" in item for item in facilities):
            return 1.0
        return 0.35
    return 0.65


def propose_zone_plan(db: Session, zone_id: str) -> EvacuationPlan:
    """Propose a scored whole-zone evacuation plan and atomically reserve PENDING seats."""
    expire_pending_reservations(db)
    zone = db.get(EvacuationZone, zone_id)
    if zone is None:
        raise HTTPException(status_code=404, detail=f"Evacuation zone {zone_id} not found.")

    plan_id = f"EVP-{secrets.token_hex(4).upper()}"
    plan = EvacuationPlan(
        id=plan_id,
        zone_id=zone.id,
        status="PROPOSED",
        planned_flow_json="{}",
        created_at=datetime.now(UTC),
    )
    db.add(plan)
    db.flush()

    vulnerable_remaining = max(0, zone.vulnerable_count)
    general_remaining = max(0, zone.population - vulnerable_remaining)
    waves: list[tuple[str, int]] = []
    while vulnerable_remaining > 0:
        people = min(WAVE_SIZE, vulnerable_remaining)
        waves.append(("VULNERABLE", people))
        vulnerable_remaining -= people
    while general_remaining > 0:
        people = min(WAVE_SIZE, general_remaining)
        waves.append(("GENERAL", people))
        general_remaining -= people

    incidents = list(
        db.scalars(
            select(DisasterIncident).where(
                DisasterIncident.status.in_(["ACTIVE", "MONITORING"])
            )
        )
    )
    active_scenario = get_active_scenario(db)
    planned_flow: dict[str, int] = {}
    current_tick = 1
    now = datetime.now(UTC)

    for wave_index, (priority_group, people) in enumerate(waves, start=1):
        candidates = [
            shelter
            for shelter in db.scalars(select(Shelter).order_by(Shelter.id))
            if shelter.status in {"OPERATIONAL", "LIMITED"}
            and shelter.total_capacity > shelter.occupied_capacity
        ]
        candidates.sort(
            key=lambda shelter: haversine_km(
                zone.latitude,
                zone.longitude,
                shelter.latitude,
                shelter.longitude,
            )
        )
        candidates = candidates[:3]
        scored: list[tuple[float, Shelter, float, int, dict]] = []

        for shelter in candidates:
            route = plan_evacuation_route(
                db,
                origin_lat=zone.latitude,
                origin_lon=zone.longitude,
                origin_label=f"{zone.name} ({zone.id})",
                shelter=shelter,
                incidents=incidents,
                avoid_hazards=True,
                save_corridor=False,
            )
            eta = (
                int(route.routes[0].duration_minutes)
                if route.status == "OK" and route.routes
                else int(haversine_km(zone.latitude, zone.longitude, shelter.latitude, shelter.longitude) * 3.0)
            )
            if route.status == "NO_SAFE_ROUTE":
                risk = 1.0
                geometry = route.rejected_routes[0].geometry if route.rejected_routes else {}
            elif route.status == "UNAVAILABLE":
                risk = 0.55
                geometry = _straight_route_geometry(zone, shelter)
            elif route.routes:
                selected = route.routes[0]
                risk = 0.15 if not selected.intersecting_incidents else 0.75
                geometry = selected.geometry
            else:
                risk = 1.0
                geometry = {}

            available = max(0, shelter.total_capacity - shelter.occupied_capacity)
            available_ratio = available / shelter.total_capacity
            normalized_eta = min(1.0, eta / 60.0)
            projected_load = min(
                1.0,
                (shelter.occupied_capacity + people) / shelter.total_capacity,
            )
            needs_match = _needs_match(shelter, priority_group)

            # Scoring formula: availability and needs are gains; risk, ETA, and load are costs.
            score = (
                0.35 * available_ratio
                - 0.30 * risk
                - 0.15 * normalized_eta
                - 0.10 * projected_load
                + 0.10 * needs_match
            )
            scored.append((score, shelter, risk, eta, geometry))

        scored.sort(key=lambda item: item[0], reverse=True)
        reserved = False
        for _score, shelter, risk, eta, geometry in scored:
            try:
                reg, _shelter = register_group_atomic(
                    db,
                    shelter_id=shelter.id,
                    group_size=people,
                    origin_location=f"{zone.name} ({zone.district})",
                    priority_needs="Medical Triage, Accessible Entry" if priority_group == "VULNERABLE" else "General Shelter",
                    display_name=None,
                    anonymous=True,
                    actor=f"EVAC-PLAN:{plan_id}",
                    initial_status="PENDING",
                )
            except HTTPException:
                continue

            depart_tick = current_tick
            road_key = f"{zone.district}->{shelter.district}"
            planned_flow[road_key] = planned_flow.get(road_key, 0) + people
            expires_at = now + timedelta(minutes=eta + RESERVATION_GRACE_MINUTES)
            explanation = (
                f"{shelter.name} chosen: "
                f"{round(max(0, _shelter.total_capacity - _shelter.occupied_capacity) / _shelter.total_capacity * 100)}% free, "
                f"route risk {'low' if risk < 0.30 else 'moderate' if risk < 0.70 else 'high'}, "
                f"{eta} min."
            )
            wave = PlanWave(
                id=f"WAV-{secrets.token_hex(4).upper()}",
                plan_id=plan.id,
                zone_id=zone.id,
                shelter_id=shelter.id,
                registration_id=reg.id,
                wave_index=wave_index,
                priority_group=priority_group,
                people=people,
                depart_tick=depart_tick,
                eta_min=eta,
                risk_score=round(risk, 3),
                road_key=road_key,
                route_geometry_json=json.dumps(geometry),
                explanation=explanation,
                status="PENDING",
                expires_at=expires_at,
            )
            db.add(wave)
            reserved = True
            current_tick += WAVE_TICK_STEP
            break

        if not reserved:
            db.add(
                SystemActivity(
                    event_type="EVAC_WAVE_UNPLACED",
                    actor="EVAC-PLANNER",
                    summary=f"No open shelter could reserve {people} {priority_group.lower()} places for {zone.id}.",
                    entity_ref=plan.id,
                    severity="WARNING",
                    created_at=now,
                )
            )

    plan.planned_flow_json = json.dumps(planned_flow)
    db.commit()
    db.refresh(plan)
    db.add(
        SystemActivity(
            event_type="EVAC_PLAN_PROPOSED",
            actor="EVAC-PLANNER",
            summary=f"Proposed {zone.id} evacuation plan {plan.id} for scenario {active_scenario}.",
            entity_ref=plan.id,
            severity="INFO",
            created_at=now,
        )
    )
    db.commit()
    return plan


def issue_zone_plan(db: Session, plan_id: str, actor: str) -> EvacuationPlan:
    expire_pending_reservations(db)
    plan = db.get(EvacuationPlan, plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail=f"Evacuation plan {plan_id} not found.")
    if plan.status != "PROPOSED":
        raise HTTPException(status_code=409, detail=f"Evacuation plan is already {plan.status}.")

    zone = db.get(EvacuationZone, plan.zone_id)
    if zone is None:
        raise HTTPException(status_code=404, detail="Evacuation zone not found.")

    plan.status = "ISSUED"
    plan.issued_at = datetime.now(UTC)
    wave_count = 0
    for wave in db.scalars(select(PlanWave).where(PlanWave.plan_id == plan.id)):
        if wave.status == "PENDING":
            wave.status = "ISSUED"
            wave_count += 1

    if zone.comms_reachable:
        issued_waves = list(db.scalars(select(PlanWave).where(PlanWave.plan_id == plan.id)))
        first_tick = min((wave.depart_tick for wave in issued_waves), default=1)
        alert_message = (
            f"{zone.name}: leave at simulation tick {first_tick}, "
            "follow the issued shelter route, and report arrival at the check-in point."
        )
        db.add(
            EmergencyAlert(
                id=f"ALT-{secrets.token_hex(3).upper()}",
                severity="WARNING",
                title=f"Simulated evacuation order: {zone.name}",
                message=alert_message,
                sector=zone.district,
                acknowledged=0,
                is_simulated=1,
                issued_at=datetime.now(UTC),
            )
        )
    else:
        db.add(
            SystemActivity(
                event_type="FIELD_TEAM_ASSIGNMENT",
                actor=actor,
                summary=f"Comms unreachable for {zone.id}; assign field team to issue evacuation instructions.",
                entity_ref=zone.id,
                severity="WARNING",
                created_at=datetime.now(UTC),
            )
        )

    db.add(
        SystemActivity(
            event_type="EVAC_PLAN_ISSUED",
            actor=actor,
            summary=f"Issued {plan.id} for {zone.id} with {wave_count} planned wave(s).",
            entity_ref=plan.id,
            severity="WARNING",
            created_at=datetime.now(UTC),
        )
    )
    db.commit()
    db.refresh(plan)
    return plan
