"""Public simulated evacuation zone endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EvacuationZone
from app.schemas import EvacuationZoneOut
from app.services.serializers import serialize_evacuation_zone

router = APIRouter(prefix="/api/zones", tags=["Evacuation Zones"])


@router.get("", response_model=list[EvacuationZoneOut])
def list_evacuation_zones(db: Session = Depends(get_db)) -> list[EvacuationZoneOut]:
    zones = db.scalars(select(EvacuationZone).order_by(EvacuationZone.id))
    return [serialize_evacuation_zone(zone) for zone in zones]
