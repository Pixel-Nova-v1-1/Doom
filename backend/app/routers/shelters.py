"""Shelter network REST endpoints with atomic registration and protected updates."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Shelter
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
