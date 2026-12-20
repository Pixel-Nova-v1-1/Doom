"""Field-team report endpoints for demonstration operations."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import SystemActivity
from app.schemas import StrictBase
from app.security import can, require_operator


class FieldReportRequest(StrictBase):
    report_type: str
    location: str
    crowd_size: int = 0
    verified_sos: bool = False
    details: str = ""


class FieldReportOut(StrictBase):
    message: str
    report_type: str
    location: str
    crowd_size: int
    verified_sos: bool


router = APIRouter(prefix="/api/field", tags=["Field Team"])


@router.post("/report", response_model=FieldReportOut)
def submit_field_report(
    payload: FieldReportRequest,
    db: Session = Depends(get_db),
    operator: dict = Depends(require_operator),
) -> FieldReportOut:
    if not can(str(operator["role"]), "field_report", "*"):
        raise HTTPException(status_code=403, detail="Role cannot submit field reports.")
    db.add(
        SystemActivity(
            event_type="FIELD_REPORT",
            actor=str(operator["sub"]),
            summary=f"{payload.report_type} at {payload.location}: {payload.details[:220]}",
            severity="WARNING" if payload.verified_sos else "INFO",
            created_at=datetime.now(UTC),
        )
    )
    db.commit()
    return FieldReportOut(
        message="Simulated field report logged.",
        report_type=payload.report_type,
        location=payload.location,
        crowd_size=payload.crowd_size,
        verified_sos=payload.verified_sos,
    )
