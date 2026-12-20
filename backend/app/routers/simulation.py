"""Simulation tick, threat, auto-control, reset, and SSE endpoints."""

from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import SimAutoRequest, SimStateOut, SimThreatRequest
from app.services.simulation import (
    advance_simulation,
    get_sim_state,
    reset_simulation,
    set_auto_tick,
    set_threat_level,
)

router = APIRouter(prefix="/api/sim", tags=["Simulation"])
stream_router = APIRouter(prefix="/api", tags=["Simulation"])


@router.get("", response_model=SimStateOut)
def simulation_state(db: Session = Depends(get_db)) -> SimStateOut:
    return SimStateOut(**get_sim_state(db))


@router.post("/step", response_model=SimStateOut)
def simulation_step(db: Session = Depends(get_db)) -> SimStateOut:
    return SimStateOut(**advance_simulation(db))


@router.post("/threat", response_model=SimStateOut)
def simulation_threat(payload: SimThreatRequest, db: Session = Depends(get_db)) -> SimStateOut:
    return SimStateOut(**set_threat_level(db, payload.threat_level))


@router.post("/auto", response_model=SimStateOut)
def simulation_auto(payload: SimAutoRequest, db: Session = Depends(get_db)) -> SimStateOut:
    return SimStateOut(**set_auto_tick(db, payload.enabled))


@router.post("/reset", response_model=SimStateOut)
def simulation_reset(db: Session = Depends(get_db)) -> SimStateOut:
    return SimStateOut(**reset_simulation(db))


@router.get("/stream")
@stream_router.get("/stream")
async def simulation_stream(request: Request, db: Session = Depends(get_db)) -> StreamingResponse:
    async def event_stream():
        while True:
            if await request.is_disconnected():
                break
            snapshot = get_sim_state(db)
            snapshot["updated_at"] = snapshot["updated_at"].isoformat()
            yield f"data: {json.dumps(snapshot)}\n\n"
            await asyncio.sleep(3)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
