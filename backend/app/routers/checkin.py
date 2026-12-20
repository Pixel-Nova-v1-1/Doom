"""Public simulated gathering-point check-in endpoints."""

from __future__ import annotations

import math
import secrets
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EmergencyAlert, GatheringPoint, SystemActivity
from app.schemas import GatheringPointOut, StrictBase
from app.security import client_ip, rate_limiter

router = APIRouter(prefix="/api/checkin", tags=["Gathering Check-In"])


class SurgeRequest(StrictBase):
    simulated_scanner_delta: int = Field(default=0, ge=0, le=5000)
    checkin_delta: int = Field(default=0, ge=0, le=5000)


def _estimate(point: GatheringPoint) -> dict[str, int]:
    rate = max(0.05, min(1.0, float(point.detection_rate)))
    scanner_estimate = math.ceil(point.scanner_count / rate)
    value = max(point.check_ins, scanner_estimate)
    return {
        "value": value,
        "low": max(point.check_ins, math.floor(value * 0.85)),
        "high": math.ceil(value * 1.15),
    }


def _raise_overflow_alert(db: Session, point: GatheringPoint) -> None:
    estimate = _estimate(point)
    if estimate["high"] <= point.capacity * 0.85:
        return
    existing = db.scalar(
        select(EmergencyAlert).where(
            EmergencyAlert.title == f"Simulated crowd alert: {point.name}",
            EmergencyAlert.acknowledged == 0,
        )
    )
    if existing is not None:
        return
    now = datetime.now(UTC)
    db.add(
        EmergencyAlert(
            id=f"ALT-{secrets.token_hex(3).upper()}",
            severity="WARNING",
            title=f"Simulated crowd alert: {point.name}",
            message=(
                f"{point.name}: estimated crowd {estimate['low']}-{estimate['high']}. "
                "Route the next arriving group to an overflow gathering point."
            ),
            sector=point.name,
            acknowledged=0,
            is_simulated=1,
            issued_at=now,
        )
    )
    db.add(
        SystemActivity(
            event_type="CROWD_OVERFLOW_ALERT",
            actor="CROWD-ESTIMATOR",
            summary=f"Suggested overflow plan for {point.id}; estimated {estimate['value']} people.",
            entity_ref=point.id,
            severity="WARNING",
            created_at=now,
        )
    )


def _serialize(point: GatheringPoint) -> GatheringPointOut:
    return GatheringPointOut(
        id=point.id,
        name=point.name,
        latitude=point.latitude,
        longitude=point.longitude,
        check_ins=point.check_ins,
        scanner_count=point.scanner_count,
        detection_rate=point.detection_rate,
        capacity=point.capacity,
        crowd_estimate=_estimate(point),
        is_simulated=bool(point.is_simulated),
    )


@router.get("/{point_id}", response_model=GatheringPointOut)
def get_checkin_point(point_id: str, db: Session = Depends(get_db)) -> GatheringPointOut:
    point = db.get(GatheringPoint, point_id)
    if point is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gathering point not found.")
    return _serialize(point)


@router.get("/{point_id}/estimate", response_model=GatheringPointOut)
def estimate_checkin_point(point_id: str, db: Session = Depends(get_db)) -> GatheringPointOut:
    point = db.get(GatheringPoint, point_id)
    if point is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gathering point not found.")
    return _serialize(point)


@router.post("/{point_id}/surge", response_model=GatheringPointOut)
def simulate_surge(
    point_id: str,
    payload: SurgeRequest,
    db: Session = Depends(get_db),
) -> GatheringPointOut:
    point = db.get(GatheringPoint, point_id)
    if point is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gathering point not found.")
    point.scanner_count = min(100_000, point.scanner_count + payload.simulated_scanner_delta)
    point.check_ins = min(point.capacity, point.check_ins + payload.checkin_delta)
    _raise_overflow_alert(db, point)
    db.commit()
    db.refresh(point)
    return _serialize(point)


@router.post("/{point_id}", response_model=GatheringPointOut)
def check_in(point_id: str, request: Request, db: Session = Depends(get_db)) -> GatheringPointOut:
    rate_limiter.check(f"checkin:{client_ip(request)}:{point_id}", limit=60, window_seconds=60)
    point = db.get(GatheringPoint, point_id)
    if point is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gathering point not found.")
    point.check_ins = min(point.capacity, point.check_ins + 1)
    _raise_overflow_alert(db, point)
    db.commit()
    db.refresh(point)
    return _serialize(point)
