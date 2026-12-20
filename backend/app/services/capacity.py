"""Atomic, concurrency-safe shelter capacity transactions and registration lifecycle."""

from __future__ import annotations

import secrets
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.models import DisplacedRegistration, EmergencyAlert, Shelter, SystemActivity
from app.security import neutralize_display_text

ACCEPTING_STATUSES = ("OPERATIONAL", "LIMITED")
CAPACITY_HOLDING_STATUSES = {"PENDING", "IN_TRANSIT", "CHECKED_IN"}


def _derive_status(occupied: int, total: int, current_status: str) -> str:
    if current_status in {"CLOSED", "STANDBY"}:
        return current_status
    if occupied >= total:
        return "FULL"
    if (occupied / total) >= 0.85:
        return "LIMITED"
    return "OPERATIONAL"


def _begin_immediate(db: Session) -> None:
    """Acquire SQLite RESERVED write lock immediately to prevent TOCTOU race conditions."""
    if db.in_transaction():
        db.commit()
    db.execute(text("BEGIN IMMEDIATE"))


def register_group_atomic(
    db: Session,
    *,
    shelter_id: str,
    group_size: int,
    origin_location: str,
    priority_needs: str,
    display_name: str | None,
    anonymous: bool,
    actor: str = "PUBLIC-PORTAL",
    initial_status: str = "CHECKED_IN",
) -> tuple[DisplacedRegistration, Shelter]:
    """Atomically reserve shelter capacity and insert a displaced registration record."""
    now = datetime.now(UTC)
    public_suffix = secrets.token_hex(2).upper()
    public_ref = f"HVN-{public_suffix}"
    reg_id = f"REG-{secrets.token_hex(4).upper()}"

    if anonymous or not display_name or not display_name.strip():
        is_anon = 1
        safe_name = f"Anonymous Group {public_suffix}"
    else:
        is_anon = 0
        safe_name = neutralize_display_text(display_name)[:100]

    safe_origin = neutralize_display_text(origin_location)[:160]
    safe_needs = neutralize_display_text(priority_needs)[:200] or "General Shelter"

    try:
        _begin_immediate(db)

        result = db.execute(
            update(Shelter)
            .where(
                Shelter.id == shelter_id,
                Shelter.status.in_(ACCEPTING_STATUSES),
                (Shelter.occupied_capacity + group_size) <= Shelter.total_capacity,
            )
            .values(
                occupied_capacity=Shelter.occupied_capacity + group_size,
                updated_at=now,
            )
        )

        if result.rowcount != 1:
            shelter = db.get(Shelter, shelter_id)
            db.rollback()
            if shelter is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Shelter {shelter_id} not found.",
                )
            remaining = max(0, shelter.total_capacity - shelter.occupied_capacity)
            if shelter.status not in ACCEPTING_STATUSES:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Shelter {shelter.name} is currently {shelter.status} and not accepting arrivals.",
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Insufficient capacity at {shelter.name}. Requested {group_size}, "
                    f"only {remaining} spot(s) remaining."
                ),
            )

        shelter = db.get(Shelter, shelter_id)
        assert shelter is not None

        new_status = _derive_status(shelter.occupied_capacity, shelter.total_capacity, shelter.status)
        if new_status != shelter.status:
            prev_status = shelter.status
            shelter.status = new_status
            if new_status == "FULL":
                alert = EmergencyAlert(
                    id=f"ALT-{secrets.token_hex(3).upper()}",
                    severity="WARNING",
                    title=f"{shelter.name} Reached Full Capacity",
                    message=(
                        f"{shelter.name} ({shelter.id}) is now at "
                        f"{shelter.occupied_capacity}/{shelter.total_capacity}. Redirect incoming arrivals."
                    ),
                    sector=shelter.district,
                    acknowledged=0,
                    is_simulated=1,
                    issued_at=now,
                )
                db.add(alert)
            db.add(
                SystemActivity(
                    event_type="SHELTER_STATUS_CHANGED",
                    actor="HAVEN-CORE",
                    summary=f"{shelter.id} transitioned {prev_status} -> {new_status} ({shelter.occupied_capacity}/{shelter.total_capacity}).",
                    entity_ref=shelter.id,
                    severity="WARNING" if new_status in {"FULL", "LIMITED"} else "INFO",
                    created_at=now,
                )
            )

        reg = DisplacedRegistration(
            id=reg_id,
            public_ref=public_ref,
            display_name=safe_name,
            is_anonymous=is_anon,
            group_size=group_size,
            origin_location=safe_origin,
            shelter_id=shelter_id,
            status=initial_status,
            priority_needs=safe_needs,
            capacity_held=1,
            registered_at=now,
            updated_at=now,
        )
        db.add(reg)
        db.add(
            SystemActivity(
                event_type="REGISTRATION_CREATED",
                actor=actor,
                summary=f"Registered group {public_ref} ({group_size} people) at {shelter_id}.",
                entity_ref=reg_id,
                severity="INFO",
                created_at=now,
            )
        )
        db.commit()
        db.refresh(reg)
        db.refresh(shelter)
        return reg, shelter
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise


def update_registration_atomic(
    db: Session,
    *,
    registration_id: str,
    new_status: str,
    new_shelter_id: str | None,
    actor: str,
) -> tuple[DisplacedRegistration, Shelter]:
    """Update registration status or reassign shelter while maintaining exact capacity counts."""
    now = datetime.now(UTC)
    try:
        _begin_immediate(db)
        reg = db.get(DisplacedRegistration, registration_id)
        if reg is None:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Registration {registration_id} not found.",
            )

        target_shelter_id = new_shelter_id or reg.shelter_id
        was_holding = bool(reg.capacity_held)
        should_hold = new_status in CAPACITY_HOLDING_STATUSES

        if target_shelter_id != reg.shelter_id:
            # Release from old shelter if held
            if was_holding:
                old_shelter = db.get(Shelter, reg.shelter_id)
                if old_shelter is not None:
                    old_shelter.occupied_capacity = max(0, old_shelter.occupied_capacity - reg.group_size)
                    old_shelter.status = _derive_status(
                        old_shelter.occupied_capacity, old_shelter.total_capacity, old_shelter.status
                    )
                    old_shelter.updated_at = now
            # Reserve at new shelter if new status holds capacity
            if should_hold:
                res = db.execute(
                    update(Shelter)
                    .where(
                        Shelter.id == target_shelter_id,
                        Shelter.status.in_(ACCEPTING_STATUSES),
                        (Shelter.occupied_capacity + reg.group_size) <= Shelter.total_capacity,
                    )
                    .values(
                        occupied_capacity=Shelter.occupied_capacity + reg.group_size,
                        updated_at=now,
                    )
                )
                if res.rowcount != 1:
                    db.rollback()
                    target = db.get(Shelter, target_shelter_id)
                    if target is None:
                        raise HTTPException(
                            status_code=status.HTTP_404_NOT_FOUND,
                            detail=f"Target shelter {target_shelter_id} not found.",
                        )
                    rem = max(0, target.total_capacity - target.occupied_capacity)
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Target shelter {target.name} cannot accept {reg.group_size} people ({rem} remaining, status {target.status}).",
                    )
                target_shelter = db.get(Shelter, target_shelter_id)
                assert target_shelter is not None
                target_shelter.status = _derive_status(
                    target_shelter.occupied_capacity, target_shelter.total_capacity, target_shelter.status
                )
            reg.shelter_id = target_shelter_id
            reg.capacity_held = 1 if should_hold else 0
        elif was_holding != should_hold:
            shelter = db.get(Shelter, reg.shelter_id)
            assert shelter is not None
            if was_holding and not should_hold:
                shelter.occupied_capacity = max(0, shelter.occupied_capacity - reg.group_size)
                shelter.status = _derive_status(
                    shelter.occupied_capacity, shelter.total_capacity, shelter.status
                )
                shelter.updated_at = now
                reg.capacity_held = 0
            else:
                res = db.execute(
                    update(Shelter)
                    .where(
                        Shelter.id == reg.shelter_id,
                        Shelter.status.in_(ACCEPTING_STATUSES),
                        (Shelter.occupied_capacity + reg.group_size) <= Shelter.total_capacity,
                    )
                    .values(
                        occupied_capacity=Shelter.occupied_capacity + reg.group_size,
                        updated_at=now,
                    )
                )
                if res.rowcount != 1:
                    db.rollback()
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="Cannot restore active status because shelter lacks sufficient capacity.",
                    )
                shelter.status = _derive_status(
                    shelter.occupied_capacity, shelter.total_capacity, shelter.status
                )
                reg.capacity_held = 1

        prev_status = reg.status
        reg.status = new_status
        reg.updated_at = now

        db.add(
            SystemActivity(
                event_type="REGISTRATION_UPDATED",
                actor=actor,
                summary=f"Group {reg.public_ref} status {prev_status} -> {new_status} (shelter {reg.shelter_id}).",
                entity_ref=reg.id,
                severity="INFO",
                created_at=now,
            )
        )
        db.commit()
        db.refresh(reg)
        shelter = db.scalar(select(Shelter).where(Shelter.id == reg.shelter_id))
        assert shelter is not None
        return reg, shelter
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise


def update_shelter_atomic(
    db: Session,
    *,
    shelter_id: str,
    occupied_capacity: int | None,
    new_status: str | None,
    notes: str | None,
    actor: str,
) -> Shelter:
    """Operator-only shelter occupancy/status adjustment with server-side bounds checking."""
    now = datetime.now(UTC)
    try:
        _begin_immediate(db)
        shelter = db.get(Shelter, shelter_id)
        if shelter is None:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Shelter {shelter_id} not found.",
            )
        changes: list[str] = []
        if occupied_capacity is not None:
            if occupied_capacity < 0 or occupied_capacity > shelter.total_capacity:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Occupied capacity must be between 0 and {shelter.total_capacity}.",
                )
            changes.append(f"occupancy {shelter.occupied_capacity}->{occupied_capacity}")
            shelter.occupied_capacity = occupied_capacity
        if new_status is not None:
            if new_status == "FULL" and shelter.occupied_capacity < shelter.total_capacity:
                # Allowed manually if intake is paused at gate; keep real occupancy honest
                pass
            changes.append(f"status {shelter.status}->{new_status}")
            shelter.status = new_status
        elif occupied_capacity is not None:
            shelter.status = _derive_status(
                shelter.occupied_capacity, shelter.total_capacity, shelter.status
            )
        shelter.updated_at = now
        note_suffix = f" ({neutralize_display_text(notes)[:120]})" if notes else ""
        summary = f"Operator updated {shelter.id}: {', '.join(changes) or 'no-op'}{note_suffix}."
        db.add(
            SystemActivity(
                event_type="SHELTER_UPDATED",
                actor=actor,
                summary=summary[:300],
                entity_ref=shelter.id,
                severity="INFO",
                created_at=now,
            )
        )
        db.commit()
        db.refresh(shelter)
        return shelter
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise
