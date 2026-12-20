"""Whole-city evacuation plan proposal and issue endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EvacuationPlan
from app.schemas import EvacuationPlanOut
from app.security import can, require_operator
from app.services.planning import expire_pending_reservations, issue_zone_plan, propose_zone_plan
from app.services.serializers import serialize_evacuation_plan

router = APIRouter(prefix="/api/plans", tags=["Evacuation Plans"])


@router.get("", response_model=list[EvacuationPlanOut])
def list_evacuation_plans(db: Session = Depends(get_db)) -> list[EvacuationPlanOut]:
    expire_pending_reservations(db)
    plans = db.scalars(select(EvacuationPlan).order_by(EvacuationPlan.created_at.desc()))
    return [serialize_evacuation_plan(db, plan) for plan in plans]


@router.post("/{zone_id}/propose", response_model=EvacuationPlanOut)
def propose_plan(zone_id: str, db: Session = Depends(get_db)) -> EvacuationPlanOut:
    plan = propose_zone_plan(db, zone_id)
    return serialize_evacuation_plan(db, plan)


@router.post("/{plan_id}/issue", response_model=EvacuationPlanOut)
def issue_plan(
    plan_id: str,
    db: Session = Depends(get_db),
    operator: dict = Depends(require_operator),
) -> EvacuationPlanOut:
    if not can(str(operator["role"]), "issue_plan", "*"):
        raise HTTPException(status_code=403, detail="Only commanders can issue evacuation plans.")
    plan = issue_zone_plan(db, plan_id, actor=str(operator["sub"]))
    return serialize_evacuation_plan(db, plan)
