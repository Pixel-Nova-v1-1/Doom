"""Health, dashboard summary, alerts, and operational activity endpoints."""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    DisasterIncident,
    DisplacedRegistration,
    EmergencyAlert,
    PopulationOverlay,
    RescueRequest,
    RescueUnit,
    Shelter,
    SystemActivity,
)
from app.schemas import ActivityOut, AlertOut, DashboardSummaryOut, DistrictCapacityItem
from app.security import can, require_operator
from app.services.scenarios import get_active_scenario
from app.services.serializers import (
    serialize_activity,
    serialize_alert,
    serialize_shelter,
)

router = APIRouter(prefix="/api", tags=["Operations"])


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict[str, object]:
    db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "service": "HAVEN Crisis Intelligence API",
        "database": "connected",
        "mode": "SIMULATION",
        "timestamp": datetime.now(UTC).isoformat(),
    }


@router.get("/dashboard", response_model=DashboardSummaryOut)
def get_dashboard(db: Session = Depends(get_db)) -> DashboardSummaryOut:
    shelters = list(db.scalars(select(Shelter).order_by(Shelter.id)))
    incidents = list(db.scalars(select(DisasterIncident)))
    alerts = list(db.scalars(select(EmergencyAlert).order_by(EmergencyAlert.issued_at.desc()).limit(6)))
    activity = list(db.scalars(select(SystemActivity).order_by(SystemActivity.created_at.desc(), SystemActivity.id.desc()).limit(10)))

    total_cap = sum(s.total_capacity for s in shelters)
    occupied_cap = sum(s.occupied_capacity for s in shelters)
    remaining_cap = max(0, total_cap - occupied_cap)
    occ_pct = round((occupied_cap / total_cap) * 100.0, 1) if total_cap > 0 else 0.0
    operational_count = sum(1 for s in shelters if s.status in {"OPERATIONAL", "LIMITED"})

    active_inc = [i for i in incidents if i.status in {"ACTIVE", "MONITORING"}]
    critical_inc = [i for i in active_inc if i.severity == "CRITICAL"]

    reg_stats = db.execute(
        select(
            func.count(DisplacedRegistration.id),
            func.coalesce(func.sum(DisplacedRegistration.group_size), 0),
        ).where(DisplacedRegistration.status.in_(["PENDING", "IN_TRANSIT", "CHECKED_IN"]))
    ).one()
    in_transit_count = db.scalar(
        select(func.count(DisplacedRegistration.id)).where(
            DisplacedRegistration.status.in_(["PENDING", "IN_TRANSIT"])
        )
    ) or 0
    unack_alerts = db.scalar(
        select(func.count(EmergencyAlert.id)).where(EmergencyAlert.acknowledged == 0)
    ) or 0
    est_displaced = db.scalar(
        select(func.coalesce(func.sum(PopulationOverlay.estimated_displaced), 0))
    ) or 0
    open_rescue = db.scalar(
        select(func.count(RescueRequest.id)).where(
            RescueRequest.status.in_(["PENDING", "SHORTAGE", "DISPATCHED", "ON_SCENE"])
        )
    ) or 0
    avail_units = db.scalar(
        select(func.count(RescueUnit.id)).where(RescueUnit.status == "AVAILABLE")
    ) or 0
    active_scenario = get_active_scenario(db)
    affected_pop_total = sum(i.estimated_affected_population for i in active_inc)

    district_map: dict[str, dict[str, int]] = defaultdict(
        lambda: {"total": 0, "occupied": 0, "count": 0}
    )
    for s in shelters:
        bucket = district_map[s.district]
        bucket["total"] += s.total_capacity
        bucket["occupied"] += s.occupied_capacity
        bucket["count"] += 1

    district_breakdown = [
        DistrictCapacityItem(
            district=dist,
            total_capacity=vals["total"],
            occupied_capacity=vals["occupied"],
            remaining_capacity=max(0, vals["total"] - vals["occupied"]),
            shelter_count=vals["count"],
        )
        for dist, vals in sorted(district_map.items(), key=lambda kv: kv[1]["total"], reverse=True)
    ]

    if len(critical_inc) >= 2:
        crisis_level = "CRITICAL"
    elif active_inc:
        crisis_level = "ELEVATED"
    else:
        crisis_level = "NOMINAL"

    return DashboardSummaryOut(
        data_notice="All disaster zones, shelter counts, alerts, rescue units, and displacement estimates shown are SIMULATED demonstration data anchored to real Greater Seattle coordinates.",
        active_scenario=active_scenario,
        crisis_level=crisis_level,
        active_incidents_count=len(active_inc),
        critical_incidents_count=len(critical_inc),
        affected_population_total=affected_pop_total,
        total_shelters=len(shelters),
        operational_shelters=operational_count,
        total_capacity=total_cap,
        occupied_capacity=occupied_cap,
        remaining_capacity=remaining_cap,
        occupancy_percent=occ_pct,
        displaced_registered_groups=int(reg_stats[0] or 0),
        displaced_registered_people=int(reg_stats[1] or 0),
        estimated_region_displaced=int(est_displaced),
        active_evacuation_operations=int(in_transit_count) + len(active_inc),
        open_rescue_requests=int(open_rescue),
        available_rescue_units=int(avail_units),
        unacknowledged_alerts=int(unack_alerts),
        district_breakdown=district_breakdown,
        recent_alerts=[serialize_alert(a) for a in alerts],
        recent_activity=[serialize_activity(a) for a in activity],
        shelters_snapshot=[serialize_shelter(s) for s in shelters],
        generated_at=datetime.now(UTC),
    )


@router.get("/alerts", response_model=list[AlertOut])
def list_alerts(
    severity: str | None = Query(default=None, pattern=r"^(CRITICAL|WARNING|ADVISORY|INFO)$"),
    db: Session = Depends(get_db),
) -> list[AlertOut]:
    stmt = select(EmergencyAlert).order_by(EmergencyAlert.issued_at.desc())
    if severity:
        stmt = stmt.where(EmergencyAlert.severity == severity)
    return [serialize_alert(a) for a in db.scalars(stmt)]


@router.get("/alerts/outbox", response_model=list[AlertOut])
def get_alert_outbox(db: Session = Depends(get_db)) -> list[AlertOut]:
    alerts = db.scalars(
        select(EmergencyAlert)
        .where(EmergencyAlert.acknowledged == 0)
        .order_by(EmergencyAlert.issued_at.desc())
    )
    return [serialize_alert(alert) for alert in alerts]


@router.patch("/alerts/{alert_id}/acknowledge", response_model=AlertOut)
def acknowledge_alert(
    alert_id: str,
    db: Session = Depends(get_db),
    operator: dict = Depends(require_operator),
) -> AlertOut:
    if not can(str(operator["role"]), "acknowledge_alert", "*"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role cannot acknowledge alerts.")
    alert = db.get(EmergencyAlert, alert_id)
    if alert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found.")
    alert.acknowledged = 1
    db.add(
        SystemActivity(
            event_type="ALERT_ACK",
            actor=str(operator["sub"]),
            summary=f"Operator acknowledged alert {alert.id} ({alert.title}).",
            entity_ref=alert.id,
            severity="INFO",
            created_at=datetime.now(UTC),
        )
    )
    db.commit()
    db.refresh(alert)
    return serialize_alert(alert)


@router.get("/activity", response_model=list[ActivityOut])
def list_activity(
    limit: int = Query(default=25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[ActivityOut]:
    rows = db.scalars(
        select(SystemActivity)
        .order_by(SystemActivity.created_at.desc(), SystemActivity.id.desc())
        .limit(limit)
    )
    return [serialize_activity(a) for a in rows]
