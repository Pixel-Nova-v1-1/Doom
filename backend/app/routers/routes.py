"""Evacuation route history and real OSRM route-planning endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DisasterIncident, EvacuationRoute, Shelter
from app.schemas import RouteOut, RoutePlanRequest, RoutePlanResponse
from app.security import client_ip, rate_limiter
from app.services.routing import plan_evacuation_route
from app.services.serializers import serialize_route

router = APIRouter(prefix="/api/routes", tags=["Evacuation Routing"])


@router.get("", response_model=list[RouteOut])
def list_routes(
    limit: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
) -> list[RouteOut]:
    rows = db.scalars(
        select(EvacuationRoute).order_by(EvacuationRoute.created_at.desc()).limit(limit)
    )
    return [serialize_route(r) for r in rows]


@router.post("/plan", response_model=RoutePlanResponse)
def plan_route(
    payload: RoutePlanRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> RoutePlanResponse:
    rate_limiter.check(f"route_plan:{client_ip(request)}", limit=20, window_seconds=60)
    shelter = db.get(Shelter, payload.destination_shelter_id)
    if shelter is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Destination shelter {payload.destination_shelter_id} not found.",
        )

    incidents = list(
        db.scalars(
            select(DisasterIncident).where(DisasterIncident.status.in_(["ACTIVE", "MONITORING"]))
        )
    )
    return plan_evacuation_route(
        db,
        origin_lat=payload.origin_lat,
        origin_lon=payload.origin_lon,
        origin_label=payload.origin_label,
        shelter=shelter,
        incidents=incidents,
        avoid_hazards=payload.avoid_hazards,
        save_corridor=payload.save_corridor,
    )
