"""Geospatial intelligence endpoints: disaster incidents, safe zones, population overlays."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DisasterIncident, PopulationOverlay, SafeZone
from app.schemas import IncidentOut, PopulationOverlayOut, SafeZoneOut
from app.services.serializers import (
    serialize_incident,
    serialize_overlay,
    serialize_safe_zone,
)

router = APIRouter(prefix="/api", tags=["Intelligence"])


@router.get("/incidents", response_model=list[IncidentOut])
def list_incidents(
    severity: str | None = Query(default=None, pattern=r"^(CRITICAL|HIGH|MODERATE|LOW)$"),
    status_filter: str | None = Query(
        default=None, alias="status", pattern=r"^(ACTIVE|CONTAINED|MONITORING|RESOLVED)$"
    ),
    db: Session = Depends(get_db),
) -> list[IncidentOut]:
    stmt = select(DisasterIncident).order_by(DisasterIncident.reported_at.desc())
    if severity:
        stmt = stmt.where(DisasterIncident.severity == severity)
    if status_filter:
        stmt = stmt.where(DisasterIncident.status == status_filter)
    return [serialize_incident(inc) for inc in db.scalars(stmt)]


@router.get("/safe-zones", response_model=list[SafeZoneOut])
def list_safe_zones(db: Session = Depends(get_db)) -> list[SafeZoneOut]:
    return [serialize_safe_zone(z) for z in db.scalars(select(SafeZone).order_by(SafeZone.id))]


@router.get("/population-overlays", response_model=list[PopulationOverlayOut])
def list_population_overlays(db: Session = Depends(get_db)) -> list[PopulationOverlayOut]:
    return [
        serialize_overlay(o)
        for o in db.scalars(select(PopulationOverlay).order_by(PopulationOverlay.estimated_displaced.desc()))
    ]
