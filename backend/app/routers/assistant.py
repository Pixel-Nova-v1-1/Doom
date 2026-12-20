"""Contextual survival assistant endpoint (honest rule-based engine grounded in live DB)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import AssistantQueryRequest, AssistantResponseOut
from app.security import client_ip, rate_limiter
from app.services.assistant import answer_query

router = APIRouter(prefix="/api/assistant", tags=["Survival Assistant"])


@router.post("/query", response_model=AssistantResponseOut)
def query_assistant(
    payload: AssistantQueryRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> AssistantResponseOut:
    rate_limiter.check(f"assistant:{client_ip(request)}", limit=40, window_seconds=60)
    return answer_query(db, payload.message, origin_district=payload.origin_district)
