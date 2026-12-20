"""Shelter network REST endpoints with atomic registration and protected updates."""

from __future__ import annotations

import json
import math

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DisasterIncident, Shelter
from app.schemas import (
    RegistrationCreateOut,
    ShelterOut,
    ShelterRegisterRequest,
    ShelterUpdateRequest,
)
from app.security import (
    can,
    client_ip,
    get_optional_operator,
    rate_limiter,
    require_operator,
)
from app.services.capacity import register_group_atomic, update_shelter_atomic
from app.services.serializers import serialize_registration, serialize_shelter

router = APIRouter(prefix="/api/shelters", tags=["Shelters"])


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


@router.get("/settlement/ranking")
def settlement_ranking(db: Session = Depends(get_db)) -> list[dict]:
    shelters = list(db.scalars(select(Shelter).order_by(Shelter.id)))
    incidents = list(db.scalars(select(DisasterIncident).where(DisasterIncident.status.in_(["ACTIVE", "MONITORING"]))))
    ranking = []
    for shelter in shelters:
        try:
            facilities = {str(item).lower() for item in json.loads(shelter.facilities_json)}
        except json.JSONDecodeError:
            facilities = set()
        water = 1.0 if any("water" in item for item in facilities) else 0.35
        food = 1.0 if any("food" in item for item in facilities) else 0.45
        energy = 1.0 if any("power" in item or "microgrid" in item or "battery" in item for item in facilities) else 0.55
        hazard_distance = min(
            [_haversine_km(shelter.latitude, shelter.longitude, inc.center_lat, inc.center_lon) for inc in incidents],
            default=20.0,
        )
        hazard_score = min(1.0, hazard_distance / 8.0)
        expansion = (shelter.total_capacity - shelter.occupied_capacity) / shelter.total_capacity
        connectivity = 1.0 if any("comms" in item or "relay" in item for item in facilities) else 0.50
        score = round(
            100.0 * (
                0.20 * water
                + 0.15 * food
                + 0.15 * energy
                + 0.20 * hazard_score
                + 0.15 * expansion
                + 0.15 * connectivity
            ),
            1,
        )
        ranking.append(
            {
                "shelter_id": shelter.id,
                "name": shelter.name,
                "district": shelter.district,
                "latitude": shelter.latitude,
                "longitude": shelter.longitude,
                "score": score,
                "water": water,
                "food_access": food,
                "energy": energy,
                "hazard_distance_km": round(hazard_distance, 2),
                "expansion_room": round(expansion, 3),
                "connectivity": connectivity,
                "is_simulated": True,
            }
        )
    return sorted(ranking, key=lambda row: row["score"], reverse=True)


@router.get("", response_model=list[ShelterOut])
def list_shelters(
    search: str | None = Query(default=None, max_length=80),
    availability: str | None = Query(
        default=None, pattern=r"^(ALL|AVAILABLE|OPERATIONAL|LIMITED|FULL|CLOSED|STANDBY)$"
    ),
    min_remaining: int = Query(default=0, ge=0, le=5000),
    db: Session = Depends(get_db),
) -> list[ShelterOut]:
    stmt = select(Shelter).order_by(Shelter.id)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Shelter.id.ilike(pattern),
                Shelter.name.ilike(pattern),
                Shelter.district.ilike(pattern),
                Shelter.address.ilike(pattern),
                Shelter.facilities_json.ilike(pattern),
            )
        )
    if availability and availability != "ALL":
        if availability == "AVAILABLE":
            stmt = stmt.where(
                Shelter.status.in_(["OPERATIONAL", "LIMITED"]),
                Shelter.occupied_capacity < Shelter.total_capacity,
            )
        else:
            stmt = stmt.where(Shelter.status == availability)
    if min_remaining > 0:
        stmt = stmt.where((Shelter.total_capacity - Shelter.occupied_capacity) >= min_remaining)

    return [serialize_shelter(s) for s in db.scalars(stmt)]


@router.get("/{shelter_id}", response_model=ShelterOut)
def get_shelter(shelter_id: str, db: Session = Depends(get_db)) -> ShelterOut:
    shelter = db.get(Shelter, shelter_id)
    if shelter is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Shelter {shelter_id} not found.",
        )
    return serialize_shelter(shelter)


@router.post("/{shelter_id}/register", response_model=RegistrationCreateOut, status_code=status.HTTP_201_CREATED)
def register_at_shelter(
    shelter_id: str,
    payload: ShelterRegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> RegistrationCreateOut:
    rate_limiter.check(f"register:{client_ip(request)}", limit=30, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "PUBLIC-PORTAL"

    reg, shelter = register_group_atomic(
        db,
        shelter_id=shelter_id,
        group_size=payload.group_size,
        origin_location=payload.origin_location,
        priority_needs=payload.priority_needs,
        display_name=payload.display_name,
        anonymous=payload.anonymous,
        actor=actor,
    )
    rem = max(0, shelter.total_capacity - shelter.occupied_capacity)
    return RegistrationCreateOut(
        registration=serialize_registration(reg, shelter.name, reveal_pii=True),
        shelter_remaining_capacity=rem,
        shelter_status=shelter.status,  # type: ignore[arg-type]
        message=f"Reserved {payload.group_size} spot(s) at {shelter.name}. Save reference code {reg.public_ref}.",
    )


@router.patch("/{shelter_id}", response_model=ShelterOut)
def update_shelter(
    shelter_id: str,
    payload: ShelterUpdateRequest,
    db: Session = Depends(get_db),
    operator: dict = Depends(require_operator),
) -> ShelterOut:
    role = str(operator["role"])
    scope = str(operator.get("scope", "*"))
    if not can(role, "update_shelter", scope):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role cannot update this shelter.")
    if role == "shelter_manager" and scope != "*" and scope != shelter_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Shelter manager is scoped to another shelter.")
    shelter = update_shelter_atomic(
        db,
        shelter_id=shelter_id,
        occupied_capacity=payload.occupied_capacity,
        new_status=payload.status,
        notes=payload.notes,
        actor=str(operator["sub"]),
    )
    return serialize_shelter(shelter)
