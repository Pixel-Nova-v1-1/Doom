"""Deterministic simulation clock, hazard growth, and plan adaptation engine."""

from __future__ import annotations

import json
import random
import secrets
from contextlib import suppress
from datetime import UTC, datetime

from fastapi import HTTPException
from shapely.geometry import shape
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    DisasterIncident,
    EmergencyAlert,
    EvacuationPlan,
    EvacuationZone,
    PlanWave,
    Shelter,
    SimState,
    SystemActivity,
)
from app.services.capacity import update_registration_atomic
from app.services.planning import expire_pending_reservations, propose_zone_plan
from app.services.scenarios import get_active_scenario


def get_sim_state(db: Session) -> dict:
    state = db.get(SimState, "SIMULATION")
    if state is None:
        state = SimState(id="SIMULATION", tick=0, threat_level=1, auto_tick=0)
        db.add(state)
        db.commit()
        db.refresh(state)
    return {
        "tick": state.tick,
        "threat_level": state.threat_level,
        "auto_tick": bool(state.auto_tick),
        "active_scenario": get_active_scenario(db),
        "updated_at": state.updated_at,
    }


def set_threat_level(db: Session, threat_level: int) -> dict:
    state = db.get(SimState, "SIMULATION")
    if state is None:
        state = SimState(id="SIMULATION", tick=0, threat_level=threat_level, auto_tick=0)
        db.add(state)
    else:
        state.threat_level = threat_level
        state.updated_at = datetime.now(UTC)
    db.commit()
    db.refresh(state)
    db.add(
        SystemActivity(
            event_type="THREAT_LEVEL_CHANGED",
            actor="SIM-CONTROL",
            summary=f"Simulated threat level changed to {threat_level}.",
            severity="WARNING" if threat_level >= 4 else "INFO",
            created_at=datetime.now(UTC),
        )
    )
    db.commit()
    return get_sim_state(db)


def set_auto_tick(db: Session, enabled: bool) -> dict:
    state = db.get(SimState, "SIMULATION")
    if state is None:
        state = SimState(id="SIMULATION", tick=0, threat_level=1, auto_tick=int(enabled))
        db.add(state)
    else:
        state.auto_tick = int(enabled)
        state.updated_at = datetime.now(UTC)
    db.commit()
    return get_sim_state(db)


def reset_simulation(db: Session) -> dict:
    state = db.get(SimState, "SIMULATION")
    if state is None:
        state = SimState(id="SIMULATION", tick=0, threat_level=1, auto_tick=0)
        db.add(state)
    else:
        state.tick = 0
        state.threat_level = 1
        state.auto_tick = 0
        state.updated_at = datetime.now(UTC)
    db.add(
        SystemActivity(
            event_type="SIM_RESET",
            actor="SIM-CONTROL",
            summary="Reset the deterministic simulation clock to tick 0.",
            severity="INFO",
            created_at=datetime.now(UTC),
        )
    )
    db.commit()
    return get_sim_state(db)


def _grow_hazards(db: Session, state: SimState) -> int:
    """Grow active polygon footprints using a small deterministic degree buffer."""
    changed = 0
    rng = random.Random(2026 * 1000 + state.tick)
    growth_per_tick = 0.00008 + (0.00004 * max(0, state.threat_level - 1))
    for incident in db.scalars(
        select(DisasterIncident).where(
            DisasterIncident.status.in_(["ACTIVE", "MONITORING"])
        )
    ):
        try:
            polygon = shape(json.loads(incident.polygon_geojson))
        except (json.JSONDecodeError, TypeError, ValueError):
            continue
        jitter = rng.uniform(0.85, 1.15)
        grown = polygon.buffer(growth_per_tick * jitter)
        incident.polygon_geojson = json.dumps(
            {
                "type": "Polygon",
                "coordinates": [
                    [[float(lon), float(lat)] for lon, lat in grown.exterior.coords]
                ],
            }
        )
        incident.affected_area_km2 = round(grown.area * 12321.0, 2)
        incident.updated_at = datetime.now(UTC)
        changed += 1
    return changed


def _spawn_threat_effect(db: Session, state: SimState) -> list[str]:
    """Spawn deterministic text and alert effects at higher threat levels."""
    effects: list[str] = []
    rng = random.Random(91000 + state.tick)
    if state.threat_level >= 1:
        effects.append("Infrastructure damage scan")
    if state.threat_level >= 3 and rng.random() < 0.75:
        effects.append("Anomaly surge patrol zone")
    if state.threat_level >= 4:
        effects.append("Comms blackout watch")
    if state.threat_level >= 5 and rng.random() < 0.80:
        effects.append("Disinformation screening alert")
        db.add(
            EmergencyAlert(
                id=f"ALT-{secrets.token_hex(3).upper()}",
                severity="WARNING",
                title="Simulated disinformation wave",
                message="Treat messages as simulated. Verify only through the HAVEN field channel.",
                sector="All simulated zones",
                acknowledged=0,
                is_simulated=1,
                issued_at=datetime.now(UTC),
            )
        )
    return effects


def _cancel_and_replan(db: Session, reason: str) -> int:
    """Cancel not-departed waves, release seats, supersede plans, and propose replacements."""
    replanned = 0
    zone_ids: set[str] = set()

    for wave in db.scalars(
        select(PlanWave).where(
            PlanWave.status.in_(["PENDING", "ISSUED"])
        )
    ):
        zone_ids.add(wave.zone_id)
        if wave.registration_id:
            with suppress(HTTPException):
                update_registration_atomic(
                    db,
                    registration_id=wave.registration_id,
                    new_status="CANCELLED",
                    new_shelter_id=None,
                    actor="SIM-REPLAN",
                )
        wave.status = "CANCELLED"

    for plan in db.scalars(
        select(EvacuationPlan).where(
            EvacuationPlan.status.in_(["PROPOSED", "ISSUED"])
        )
    ):
        if plan.zone_id in zone_ids:
            plan.status = "SUPERSEDED"
            plan.superseded_reason = reason

    db.commit()

    for zone_id in sorted(zone_ids):
        propose_zone_plan(db, zone_id)
        replanned += 1
        db.add(
            SystemActivity(
                event_type="EVAC_PLAN_REPLANNED",
                actor="SIM-REPLAN",
                summary=f"Superseded and replanned {zone_id}: {reason}",
                entity_ref=zone_id,
                severity="WARNING",
                created_at=datetime.now(UTC),
            )
        )
    if replanned:
        db.commit()
    return replanned


def _replan_trigger(db: Session) -> str | None:
    """Check shelter fill, route geometry, and hazard reach against zone polygons."""
    if any(s.status == "FULL" for s in db.scalars(select(Shelter))):
        return "A shelter is full"

    incidents = list(
        db.scalars(
            select(DisasterIncident).where(
                DisasterIncident.status.in_(["ACTIVE", "MONITORING"])
            )
        )
    )
    for zone in db.scalars(select(EvacuationZone)):
        try:
            zone_poly = shape(json.loads(zone.polygon_geojson))
        except (json.JSONDecodeError, TypeError, ValueError):
            continue
        for incident in incidents:
            try:
                incident_poly = shape(json.loads(incident.polygon_geojson))
            except (json.JSONDecodeError, TypeError, ValueError):
                continue
            if incident_poly.intersects(zone_poly):
                return f"Simulated hazard reaches {zone.id}"

    for wave in db.scalars(
        select(PlanWave).where(
            PlanWave.status.in_(["PENDING", "ISSUED"])
        )
    ):
        try:
            geometry = json.loads(wave.route_geometry_json)
            route = shape(geometry)
        except (json.JSONDecodeError, TypeError, ValueError):
            continue
        for incident in incidents:
            try:
                hazard = shape(json.loads(incident.polygon_geojson)).buffer(
                    incident.buffer_meters / 111320.0
                )
            except (json.JSONDecodeError, TypeError, ValueError):
                continue
            if route.intersects(hazard):
                return f"Planned route for {wave.id} intersects a hazard buffer"
    return None


def advance_simulation(db: Session) -> dict:
    """Advance one deterministic tick and trigger adaptation."""
    state = db.get(SimState, "SIMULATION")
    if state is None:
        state = SimState(id="SIMULATION", tick=0, threat_level=1, auto_tick=0)
        db.add(state)
        db.flush()

    state.tick += 1
    state.updated_at = datetime.now(UTC)
    grown = _grow_hazards(db, state)
    effects = _spawn_threat_effect(db, state)
    expire_pending_reservations(db)
    trigger = _replan_trigger(db)
    replanned = 0
    if trigger:
        replanned = _cancel_and_replan(db, trigger)

    db.add(
        SystemActivity(
            event_type="SIM_TICK",
            actor="SIM-CONTROL",
            summary=(
                f"Advanced deterministic tick {state.tick}; "
                f"grew {grown} hazard(s); effects: {', '.join(effects)}."
            ),
            entity_ref=f"TICK-{state.tick}",
            severity="WARNING" if replanned else "INFO",
            created_at=datetime.now(UTC),
        )
    )
    db.commit()
    return get_sim_state(db)
