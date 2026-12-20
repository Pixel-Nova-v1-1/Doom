"""Operator authentication endpoints using HMAC-signed HttpOnly session cookies."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, Response, status

from app.config import settings
from app.schemas import AuthSessionOut, LoginRequest
from app.security import (
    SESSION_COOKIE_NAME,
    client_ip,
    create_session_token,
    get_optional_operator,
    rate_limiter,
    verify_operator_credentials,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.get("/session", response_model=AuthSessionOut)
def get_session(request: Request) -> AuthSessionOut:
    session = get_optional_operator(request)
    if session is None:
        return AuthSessionOut(authenticated=False)
    exp = datetime.fromtimestamp(session["exp"], tz=UTC).isoformat()
    return AuthSessionOut(
        authenticated=True,
        username=session["sub"],
        role=session["role"],
        expires_at=exp,
    )


@router.post("/login", response_model=AuthSessionOut)
def login(payload: LoginRequest, request: Request, response: Response) -> AuthSessionOut:
    rate_limiter.check(f"login:{client_ip(request)}", limit=10, window_seconds=60)
    if not verify_operator_credentials(payload.username, payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid operator credentials.",
        )
    token, expires_at = create_session_token(payload.username, role="operator")
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.session_ttl_seconds,
        path="/",
    )
    return AuthSessionOut(
        authenticated=True,
        username=payload.username,
        role="operator",
        expires_at=expires_at.isoformat(),
    )


@router.post("/logout", response_model=AuthSessionOut)
def logout(response: Response) -> AuthSessionOut:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    return AuthSessionOut(authenticated=False)
