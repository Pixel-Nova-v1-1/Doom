"""Concurrency-safe Smart 911 rescue request intake & atomic resource allocation service."""

from __future__ import annotations

import json
import secrets
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.models import (
    DispatchAllocation,
    RescueRequest,
    RescueUnit,
    ResourcePool,
    SystemActivity,
)
from app.security import neutralize_display_text
from app.services.scenarios import get_active_scenario

RECOMMENDED_UNIT_TYPE: dict[str, str] = {
    "WATER_RESCUE": "BOAT",
    "STRUCTURAL_COLLAPSE": "MEDICAL_TEAM",
    "MEDICAL_ASSIST": "MEDICAL_TEAM",
    "WILDFIRE_EVAC": "VEHICLE",
    "SUPPLY_DROP": "VEHICLE",
    "STRANDED_GROUP": "VEHICLE",
}


def _begin_immediate(db: Session) -> None:
    if db.in_transaction():
        db.commit()
    db.execute(text("BEGIN IMMEDIATE"))


def create_rescue_request(
    db: Session,
    *,
    caller_label: str | None,
    anonymous: bool,
    emergency_type: str,
    severity: str,
    people_count: int,
    latitude: float,
    longitude: float,
    location_label: str,
    notes: str,
    actor: str = "SMART-911-PORTAL",
) -> RescueRequest:
    now = datetime.now(UTC)
    suffix = secrets.token_hex(2).upper()
    req_id = f"911-{secrets.token_hex(3).upper()}"
    public_ref = f"SOS-{suffix}"
    safe_caller = (
        f"Anonymous Caller {suffix}"
        if anonymous or not caller_label or not caller_label.strip()
        else neutralize_display_text(caller_label)[:100]
    )
    scenario = get_active_scenario(db)

    # Check if at least one recommended unit type is currently available -> emit honest shortage flag
    rec_type = RECOMMENDED_UNIT_TYPE.get(emergency_type, "VEHICLE")
    avail_count = len(
        list(
            db.scalars(
                select(RescueUnit.id).where(
                    RescueUnit.unit_type == rec_type,
                    RescueUnit.status == "AVAILABLE",
                )
            )
        )
    )
    shortage_warning: str | None = None
    initial_status = "PENDING"
    if avail_count == 0:
        initial_status = "SHORTAGE"
        shortage_warning = f"Resource shortage: 0 {rec_type.replace('_', ' ')} unit(s) currently available. Request queued for dispatch."

    req = RescueRequest(
        id=req_id,
        public_ref=public_ref,
        caller_label=safe_caller,
        is_anonymous=1 if (anonymous or not caller_label or not caller_label.strip()) else 0,
        emergency_type=emergency_type,
        severity=severity,
        people_count=people_count,
        latitude=latitude,
        longitude=longitude,
        location_label=neutralize_display_text(location_label)[:160],
        status=initial_status,
        shortage_warning=shortage_warning,
        notes=neutralize_display_text(notes)[:400],
        scenario_key=scenario,
        is_simulated=1,
        created_at=now,
        updated_at=now,
    )
    db.add(req)
    db.add(
        SystemActivity(
            event_type="RESCUE_REQUEST_CREATED",
            actor=actor,
            summary=f"Simulated Smart 911 request {public_ref} [{severity} {emergency_type}] for {people_count} person(s).",
            entity_ref=req_id,
            severity="WARNING" if initial_status == "SHORTAGE" else severity,
            created_at=now,
        )
    )
    db.commit()
    db.refresh(req)
    return req


def allocate_resources_atomic(
    db: Session,
    *,
    request_id: str,
    unit_ids: list[str],
    personnel_count: int,
    kits_count: int,
    actor: str = "DISPATCH-CMD",
) -> tuple[RescueRequest, DispatchAllocation]:
    """Atomically reserve specific units, personnel, and supply kits (prevents double allocation)."""
    unique_units = list(dict.fromkeys(u.strip().upper() for u in unit_ids if u.strip()))
    if not unique_units and personnel_count == 0 and kits_count == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select at least one rescue unit, personnel count, or supply kit allocation.",
        )

    now = datetime.now(UTC)
    try:
        _begin_immediate(db)

        req = db.get(RescueRequest, request_id)
        if req is None:
            db.rollback()
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rescue request not found.")
        if req.status in {"COMPLETED", "CANCELLED"}:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot dispatch resources to a {req.status} request.",
            )

        # 1. Atomically reserve every requested unit (prevents double allocation!)
        reserved_units: list[str] = []
        for uid in unique_units:
            res = db.execute(
                update(RescueUnit)
                .where(
                    RescueUnit.id == uid,
                    RescueUnit.status == "AVAILABLE",
                )
                .values(
                    status="DEPLOYED",
                    assigned_request_id=request_id,
                    updated_at=now,
                )
            )
            if res.rowcount != 1:
                unit = db.get(RescueUnit, uid)
                db.rollback()
                if unit is None:
                    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Rescue unit {uid} not found.")
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Unit {unit.id} ({unit.callsign}) is already {unit.status} and cannot be double-allocated.",
                )
            reserved_units.append(uid)

        # 2. Atomically reserve personnel pool
        if personnel_count > 0:
            pres = db.execute(
                update(ResourcePool)
                .where(
                    ResourcePool.key == "personnel",
                    (ResourcePool.allocated + personnel_count) <= ResourcePool.total,
                )
                .values(allocated=ResourcePool.allocated + personnel_count, updated_at=now)
            )
            if pres.rowcount != 1:
                pool = db.get(ResourcePool, "personnel")
                rem = max(0, pool.total - pool.allocated) if pool else 0
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Resource shortage: requested {personnel_count} personnel, only {rem} available.",
                )

        # 3. Atomically reserve supply kits pool
        if kits_count > 0:
            kres = db.execute(
                update(ResourcePool)
                .where(
                    ResourcePool.key == "supply_kits",
                    (ResourcePool.allocated + kits_count) <= ResourcePool.total,
                )
                .values(allocated=ResourcePool.allocated + kits_count, updated_at=now)
            )
            if kres.rowcount != 1:
                pool = db.get(ResourcePool, "supply_kits")
                rem = max(0, pool.total - pool.allocated) if pool else 0
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Resource shortage: requested {kits_count} supply kits, only {rem} remaining.",
                )

        alloc = DispatchAllocation(
            id=f"ALC-{secrets.token_hex(3).upper()}",
            request_id=request_id,
            unit_ids_json=json.dumps(reserved_units),
            personnel_count=personnel_count,
            kits_count=kits_count,
            assigned_by=actor,
            status="ACTIVE",
            allocated_at=now,
        )
        db.add(alloc)

        req.status = "DISPATCHED"
        req.shortage_warning = None
        req.updated_at = now

        db.add(
            SystemActivity(
                event_type="RESCUE_DISPATCHED",
                actor=actor,
                summary=(
                    f"Dispatched {reserved_units or 'team'} + {personnel_count} personnel + "
                    f"{kits_count} kits to {req.public_ref}."
                )[:300],
                entity_ref=req.id,
                severity="INFO",
                created_at=now,
            )
        )
        db.commit()
        db.refresh(req)
        db.refresh(alloc)
        return req, alloc
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise


def complete_request_and_release_atomic(
    db: Session,
    *,
    request_id: str,
    restore_kits: bool = False,
    actor: str = "DISPATCH-CMD",
) -> RescueRequest:
    """Complete a rescue request and atomically return deployed units & personnel to pool."""
    now = datetime.now(UTC)
    try:
        _begin_immediate(db)
        req = db.get(RescueRequest, request_id)
        if req is None:
            db.rollback()
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rescue request not found.")
        if req.status == "COMPLETED":
            db.rollback()
            return req

        active_allocs = list(
            db.scalars(
                select(DispatchAllocation).where(
                    DispatchAllocation.request_id == request_id,
                    DispatchAllocation.status == "ACTIVE",
                )
            )
        )
        released_personnel = 0
        released_kits = 0
        released_unit_ids: list[str] = []

        for alloc in active_allocs:
            try:
                uids = json.loads(alloc.unit_ids_json)
            except json.JSONDecodeError:
                uids = []
            for uid in uids:
                u = db.get(RescueUnit, uid)
                if u is not None and u.assigned_request_id == request_id:
                    u.status = "AVAILABLE"
                    u.assigned_request_id = None
                    u.updated_at = now
                    released_unit_ids.append(uid)
            released_personnel += alloc.personnel_count
            if restore_kits:
                released_kits += alloc.kits_count
            alloc.status = "RELEASED"
            alloc.released_at = now

        if released_personnel > 0:
            pp = db.get(ResourcePool, "personnel")
            if pp is not None:
                pp.allocated = max(0, pp.allocated - released_personnel)
                pp.updated_at = now
        if restore_kits and released_kits > 0:
            kp = db.get(ResourcePool, "supply_kits")
            if kp is not None:
                kp.allocated = max(0, kp.allocated - released_kits)
                kp.updated_at = now

        req.status = "COMPLETED"
        req.shortage_warning = None
        req.updated_at = now
        db.add(
            SystemActivity(
                event_type="RESCUE_COMPLETED",
                actor=actor,
                summary=(
                    f"Completed {req.public_ref}; released {len(released_unit_ids)} unit(s) "
                    f"and {released_personnel} personnel."
                ),
                entity_ref=req.id,
                severity="INFO",
                created_at=now,
            )
        )
        db.commit()
        db.refresh(req)
        return req
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise
