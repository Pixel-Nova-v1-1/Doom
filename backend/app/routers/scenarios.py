"""Operation Doomfall deterministic scenario management endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import ScenarioActivateResponse, ScenarioDescriptor
from app.security import client_ip, get_optional_operator, rate_limiter
from app.services.scenarios import (
    DEFAULT_SCENARIO,
    SCENARIO_META,
    activate_scenario,
    get_active_scenario,
    init_doomfall_demo,
    reset_doomfall_demo,
)

router = APIRouter(prefix="/api/scenarios", tags=["Operation Doomfall Scenarios"])


@router.get("", response_model=list[ScenarioDescriptor])
def list_scenarios(db: Session = Depends(get_db)) -> list[ScenarioDescriptor]:
    active = get_active_scenario(db)
    order = ["NORMAL", "TSUNAMI", "EARTHQUAKE", "INFRASTRUCTURE", "COMBINED"]
    return [
        ScenarioDescriptor(
            key=k,  # type: ignore[arg-type]
            name=SCENARIO_META[k]["name"],
            tagline=SCENARIO_META[k]["tagline"],
            severity_level=SCENARIO_META[k]["severity_level"],
            hazard_types=SCENARIO_META[k]["hazard_types"],
            is_active=(k == active),
        )
        for k in order
    ]


@router.post("/reset", response_model=ScenarioActivateResponse)
def reset_scenario(
    request: Request,
    db: Session = Depends(get_db),
) -> ScenarioActivateResponse:
    rate_limiter.check(f"scenario:{client_ip(request)}", limit=20, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "DEMO-CTRL"
    result = activate_scenario(db, DEFAULT_SCENARIO, actor=actor)
    return ScenarioActivateResponse(**result)


@router.post("/doomfall-demo/init", response_model=ScenarioActivateResponse)
def init_doomfall_demo_endpoint(
    request: Request,
    db: Session = Depends(get_db),
) -> ScenarioActivateResponse:
    rate_limiter.check(f"scenario:{client_ip(request)}", limit=30, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "DOOMFALL-DEMO"
    result = init_doomfall_demo(db, actor=actor)
    return ScenarioActivateResponse(**result)


@router.post("/doomfall-demo/reset", response_model=ScenarioActivateResponse)
def reset_doomfall_demo_endpoint(
    request: Request,
    restore_scenario: str = Query(default=DEFAULT_SCENARIO),
    db: Session = Depends(get_db),
) -> ScenarioActivateResponse:
    rate_limiter.check(f"scenario:{client_ip(request)}", limit=30, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "DOOMFALL-DEMO"
    result = reset_doomfall_demo(db, restore_scenario=restore_scenario.upper(), actor=actor)
    return ScenarioActivateResponse(**result)


@router.post("/{scenario_key}/activate", response_model=ScenarioActivateResponse)
def activate_scenario_endpoint(
    scenario_key: str,
    request: Request,
    db: Session = Depends(get_db),
) -> ScenarioActivateResponse:
    rate_limiter.check(f"scenario:{client_ip(request)}", limit=20, window_seconds=60)
    op = get_optional_operator(request)
    actor = str(op["sub"]) if op else "DEMO-CTRL"
    result = activate_scenario(db, scenario_key.upper(), actor=actor)
    return ScenarioActivateResponse(**result)
