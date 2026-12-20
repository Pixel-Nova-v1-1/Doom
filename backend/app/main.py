"""HAVEN FastAPI Application Entrypoint."""

from __future__ import annotations

import logging
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import SessionLocal, init_db
from app.routers import (
    assistant,
    auth,
    checkin,
    dashboard,
    dispatch,
    field,
    intelligence,
    plans,
    registrations,
    routes,
    scenarios,
    shelters,
    simulation,
    zones,
)
from app.seed import seed_database

logger = logging.getLogger("haven")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_database(db)
    logger.info("HAVEN API ready (env=%s, db=%s)", settings.env, settings.db_path.name)
    yield


app = FastAPI(
    title="HAVEN Crisis Intelligence API",
    description=(
        "Humanitarian Assistance, Verification, Evacuation & Navigation Network. "
        "Prototype emergency-response backend with simulated Greater Seattle data."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# Strict CORS allowlist — never wildcard with credentials.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "Accept"],
)


@app.middleware("http")
async def security_headers_and_correlation(request: Request, call_next):
    request_id = secrets.token_hex(6)
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(self)"
    response.headers["X-Request-ID"] = request_id
    if not request.url.path.startswith(("/docs", "/redoc")):
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": exc.status_code,
                "message": str(exc.detail),
                "request_id": getattr(request.state, "request_id", None),
            }
        },
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    fields = []
    for err in exc.errors()[:10]:
        loc = ".".join(str(x) for x in err.get("loc", []) if x != "body")
        fields.append({"field": loc or "request", "reason": err.get("msg", "Invalid value")})
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={
            "error": {
                "code": 422,
                "message": "Request validation failed.",
                "details": fields,
                "request_id": getattr(request.state, "request_id", None),
            }
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    req_id = getattr(request.state, "request_id", None)
    logger.exception("Unhandled error request_id=%s: %s", req_id, type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "error": {
                "code": 500,
                "message": "An internal server error occurred.",
                "request_id": req_id,
            }
        },
    )


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(shelters.router)
app.include_router(intelligence.router)
app.include_router(routes.router)
app.include_router(registrations.router)
app.include_router(dispatch.router)
app.include_router(scenarios.router)
app.include_router(assistant.router)
app.include_router(zones.router)
app.include_router(plans.router)
app.include_router(simulation.router)
app.include_router(simulation.stream_router)
app.include_router(checkin.router)
app.include_router(field.router)

# Serve the production React build from the same origin in packaged deployments.
# API routes above this block remain authoritative; missing frontend paths fall back to index.html.
frontend_dist = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if frontend_dist.is_dir():
    assets_dir = frontend_dist / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_frontend(full_path: str):
        if full_path == "api" or full_path.startswith(("api/", "docs", "redoc", "openapi")):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
        if not full_path:
            return FileResponse(frontend_dist / "index.html")
        requested = (frontend_dist / full_path).resolve()
        if frontend_dist.resolve() not in requested.parents:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
        if full_path and requested.is_file():
            return FileResponse(requested)
        return FileResponse(frontend_dist / "index.html")
