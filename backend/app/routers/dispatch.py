"""Simulated Smart 911 emergency request & concurrency-safe rescue resource dispatch API."""

from __future__ import annotations

from collections import defaultdict

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DispatchAllocation, RescueRequest, RescueUnit, ResourcePool
from app.schemas import (
    DispatchOverviewOut,
    RescueAllocateRequest,
    RescueRequestCreate,
    RescueRequestOut,
)
from app.security import client_ip, get_optional_operator, rate_limiter
from app.services.dispatch import (
    allocate_resources_atomic,
    complete_request_and_release_atomic,
    create_rescue_request,
    merge_nearby_requests,
)
from app.services.scenarios import get_active_scenario
from app.services.serializers import (
    serialize_pool,
    serialize_rescue_request,
    serialize_unit,
)

router = APIRouter(prefix="/api/dispatch", tags=["Smart 911 Dispatch"])

DISPATCH_DISCLAIMER = (
    "SIMULATED SMART 911 PROTOTYPE — NOT connected to real 911 operators or emergency services. "
    "All resource units, personnel, and emergency calls are demonstration records."
)


@router.get("/triage")
def get_triage(db: Session = Depends(get_db)) -> list[dict]:
    requests = list(
        db.scalars(
            select(RescueRequest)
            .where(RescueRequest.status.in_(["PENDING", "SHORTAGE", "DISPATCHED"]))
            .order_by(RescueRequest.urgency_score.desc())
        )
    )
    return [
        {
            "id": req.id,
            "public_ref": req.public_ref,
            "merged_count": req.merged_count,
            "people_count": req.people_count,
            "urgency_score": req.urgency_score,
            "source_trust": req.source_trust,
            "injured": req.injured,
            "trapped": req.trapped,
            "children": req.children,
            "elderly": req.elderly,
            "latitude": req.latitude,
            "longitude": req.longitude,
            "is_simulated": True,
        }
        for req in requests
    ]


@router.post("/spam-burst")
def spam_burst(request: Request, db: Session = Depends(get_db)) -> dict:
    rate_limiter.check(f"dispatch_burst:{client_ip(request)}", limit=3, window_seconds=60)
    created = 0
    hubs = (
        (47.6092, -122.3408),
        (47.6245, -122.3182),
        (47.5415, -122.3208),
    )
    for i in range(1000):
        lat, lon = hubs[i % len(hubs)]
        lat += ((i % 7) - 3) * 0.0002
        lon += ((i // 7) % 7 - 3) * 0.0002
        req = create_rescue_request(
            db,
            caller_label=None,
            anonymous=True,
            emergency_type=("WATER_RESCUE", "MEDICAL_ASSIST", "STRANDED_GROUP")[i % 3],
            severity=("MODERATE", "HIGH", "CRITICAL")[i % 5 % 3],
            people_count=(i % 8) + 1,
            latitude=lat,
            longitude=lon,
            location_label=f"Simulated burst source {i}",
            notes="Spam-burst demo record.",
            actor="SPAM-BURST-DEMO",
            injured=i % 4,
            trapped=i % 3,
            children=i % 5,
            elderly=i % 4,
            source_trust=0.15 + (i % 4) * 0.15,
        )
        merge_nearby_requests(db, req)
        created += 1
    ranked = get_triage(db)
    return {
        "created": created,
        "collapsed_incidents": len(ranked),
        "ranked_incidents": ranked[:10],
        "disclaimer": "SIMULATED SPAM-BURST DEMO — no real emergency reports.",
    }


@router.get("/overview", response_model=DispatchOverviewOut)
def get_dispatch_overview(db: Session = Depends(get_db)) -> DispatchOverviewOut:
    scenario = get_active_scenario(db)
    units = list(db.scalars(select(RescueUnit).order_by(RescueUnit.id)))
    pools = list(db.scalars(select(ResourcePool).order_by(ResourcePool.key)))
    requests = list(
        db.scalars(select(RescueRequest).order_by(RescueRequest.created_at.desc()))
    )
    allocs = list(
        db.scalars(select(DispatchAllocation).order_by(DispatchAllocation.allocated_at.desc()))
    )
    alloc_by_req: dict[str, list[DispatchAllocation]] = defaultdict(list)
    for a in allocs:
        alloc_by_req[a.request_id].append(a)

    pool_map = {p.key: max(0, p.total - p.allocated) for p in pools}
    return DispatchOverviewOut(
        disclaimer=DISPATCH_DISCLAIMER,
        active_scenario=scenario,
        units=[serialize_unit(u) for u in units],
        pools=[serialize_pool(p) for p in pools],
        requests=[serialize_rescue_request(r, alloc_by_req[r.id]) for r in requests],
        available_vehicles=sum(1 for u in units if u.unit_type == "VEHICLE" and u.status == "AVAILABLE"),
        available_medical_teams=sum(1 for u in units if u.unit_type == "MEDICAL_TEAM" and u.status == "AVAILABLE"),
        available_boats=sum(1 for u in units if u.unit_type == "BOAT" and u.status == "AVAILABLE"),
        available_personnel=pool_map.get("personnel", 0),
        available_kits=pool_map.get("supply_kits", 0),
    )


@router.post("/requests", response_model=RescueRequestOut, status_code=status.HTTP_201_CREATED)
def submit_rescue_request(
    payload: RescueRequestCreate,
    request: Request,
    db: Session = Depends(get_db),
) -> RescueRequestOut:
    rate_limiter.check(f"dispatch_req:{client_ip(request)}", limit=30, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "SMART-911-PORTAL"
    req = create_rescue_request(
        db,
        caller_label=payload.caller_label,
        anonymous=payload.anonymous,
        emergency_type=payload.emergency_type,
        severity=payload.severity,
        people_count=payload.people_count,
        latitude=payload.latitude,
        longitude=payload.longitude,
        location_label=payload.location_label,
        notes=payload.notes,
        actor=actor,
        injured=payload.injured,
        trapped=payload.trapped,
        children=payload.children,
        elderly=payload.elderly,
        source_trust=payload.source_trust,
    )
    merged = merge_nearby_requests(db, req)
    return serialize_rescue_request(merged, [])


@router.post("/requests/{request_id}/allocate", response_model=RescueRequestOut)
def allocate_rescue_resources(
    request_id: str,
    payload: RescueAllocateRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> RescueRequestOut:
    rate_limiter.check(f"dispatch_alloc:{client_ip(request)}", limit=40, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "DISPATCH-CMD"
    req, _ = allocate_resources_atomic(
        db,
        request_id=request_id,
        unit_ids=payload.unit_ids,
        personnel_count=payload.personnel_count,
        kits_count=payload.kits_count,
        actor=actor,
    )
    allocs = list(
        db.scalars(
            select(DispatchAllocation)
            .where(DispatchAllocation.request_id == request_id)
            .order_by(DispatchAllocation.allocated_at.desc())
        )
    )
    return serialize_rescue_request(req, allocs)


@router.post("/requests/{request_id}/complete", response_model=RescueRequestOut)
def complete_rescue_request(
    request_id: str,
    request: Request,
    restore_kits: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> RescueRequestOut:
    rate_limiter.check(f"dispatch_done:{client_ip(request)}", limit=40, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "DISPATCH-CMD"
    req = complete_request_and_release_atomic(
        db,
        request_id=request_id,
        restore_kits=restore_kits,
        actor=actor,
    )
    allocs = list(
        db.scalars(
            select(DispatchAllocation)
            .where(DispatchAllocation.request_id == request_id)
            .order_by(DispatchAllocation.allocated_at.desc())
        )
    )
    return serialize_rescue_request(req, allocs)
