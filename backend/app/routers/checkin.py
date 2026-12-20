"""Public simulated gathering-point check-in endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import GatheringPoint
from app.schemas import GatheringPointOut
from app.security import client_ip, rate_limiter

router = APIRouter(prefix="/api/checkin", tags=["Gathering Check-In"])


def _serialize(point: GatheringPoint) -> GatheringPointOut:
    return GatheringPointOut(
        id=point.id,
        name=point.name,
        latitude=point.latitude,
        longitude=point.longitude,
        check_ins=point.check_ins,
        capacity=point.capacity,
        is_simulated=bool(point.is_simulated),
    )


@router.get("/{point_id}", response_model=GatheringPointOut)
def get_checkin_point(point_id: str, db: Session = Depends(get_db)) -> GatheringPointOut:
    point = db.get(GatheringPoint, point_id)
    if point is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gathering point not found.")
    return _serialize(point)


@router.post("/{point_id}", response_model=GatheringPointOut)
def check_in(point_id: str, request: Request, db: Session = Depends(get_db)) -> GatheringPointOut:
    rate_limiter.check(f"checkin:{client_ip(request)}:{point_id}", limit=60, window_seconds=60)
    point = db.get(GatheringPoint, point_id)
    if point is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gathering point not found.")
    point.check_ins = min(point.capacity, point.check_ins + 1)
    db.commit()
    db.refresh(point)
    return _serialize(point)
