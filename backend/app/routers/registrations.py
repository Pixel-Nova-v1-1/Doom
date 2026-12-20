"""Displaced population registration endpoints with privacy masking and atomic capacity checks."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DisplacedRegistration, Shelter
from app.schemas import (
    RegistrationCreateOut,
    RegistrationCreateRequest,
    RegistrationOut,
    RegistrationUpdateRequest,
)
from app.security import (
    can,
    client_ip,
    get_optional_operator,
    rate_limiter,
    require_operator,
)
from app.services.capacity import register_group_atomic, update_registration_atomic
from app.services.serializers import serialize_registration

router = APIRouter(prefix="/api/registrations", tags=["Displaced Population"])


@router.get("", response_model=list[RegistrationOut])
def list_registrations(
    request: Request,
    status_filter: str | None = Query(
        default=None,
        alias="status",
        pattern=r"^(PENDING|IN_TRANSIT|CHECKED_IN|RELOCATED|CANCELLED)$",
    ),
    shelter_id: str | None = Query(default=None, pattern=r"^SHL-[0-9]{3,6}$"),
    db: Session = Depends(get_db),
) -> list[RegistrationOut]:
    is_operator = get_optional_operator(request) is not None
    stmt = (
        select(DisplacedRegistration, Shelter.name)
        .join(Shelter, Shelter.id == DisplacedRegistration.shelter_id)
        .order_by(DisplacedRegistration.registered_at.desc())
    )
    if status_filter:
        stmt = stmt.where(DisplacedRegistration.status == status_filter)
    if shelter_id:
        stmt = stmt.where(DisplacedRegistration.shelter_id == shelter_id)

    rows = db.execute(stmt).all()
    return [serialize_registration(reg, shelter_name, reveal_pii=is_operator) for reg, shelter_name in rows]


@router.post("", response_model=RegistrationCreateOut, status_code=status.HTTP_201_CREATED)
def create_registration(
    payload: RegistrationCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> RegistrationCreateOut:
    rate_limiter.check(f"register:{client_ip(request)}", limit=30, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "PUBLIC-PORTAL"

    reg, shelter = register_group_atomic(
        db,
        shelter_id=payload.shelter_id,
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
        message=f"Registration confirmed ({reg.public_ref}). Reserved {payload.group_size} spot(s) at {shelter.name}.",
    )


@router.patch("/{registration_id}", response_model=RegistrationOut)
def update_registration(
    registration_id: str,
    payload: RegistrationUpdateRequest,
    db: Session = Depends(get_db),
    operator: dict = Depends(require_operator),
) -> RegistrationOut:
    role = str(operator["role"])
    scope = str(operator.get("scope", "*"))
    existing = db.get(DisplacedRegistration, registration_id)
    target_id = payload.shelter_id or (existing.shelter_id if existing else None)
    if not can(role, "update_registration", scope):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role cannot update registrations.")
    if role == "shelter_manager" and scope != "*" and target_id != scope:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Registration belongs to another shelter.")
    reg, shelter = update_registration_atomic(
        db,
        registration_id=registration_id,
        new_status=payload.status,
        new_shelter_id=payload.shelter_id,
        actor=str(operator["sub"]),
    )
    return serialize_registration(reg, shelter.name, reveal_pii=True)
