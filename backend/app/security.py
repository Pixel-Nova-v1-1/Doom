"""Security primitives: HMAC-signed sessions, PBKDF2 verify, rate limiting, safe escaping."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import threading
import time
from collections import defaultdict, deque
from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException, Request, status

from app.config import hash_password, settings

SESSION_COOKIE_NAME = "haven_session"


def verify_operator_credentials(username: str, password: str) -> bool:
    """Verify operator username and password using constant-time comparisons."""
    user_ok = hmac.compare_digest(username.encode("utf-8"), settings.operator_user.encode("utf-8"))
    candidate = hash_password(password, settings.operator_pw_salt)
    pw_ok = hmac.compare_digest(candidate, settings.operator_pw_hash)
    return user_ok and pw_ok


def verify_role_credentials(username: str, password: str) -> dict[str, str] | None:
    """Verify one of the four demo roles and return role plus optional shelter scope."""
    accounts = (
        (
            settings.operator_user,
            "commander",
            settings.operator_pw_salt,
            settings.operator_pw_hash,
            "*",
        ),
        (
            settings.shelter_user,
            "shelter_manager",
            settings.shelter_pw_salt,
            settings.shelter_pw_hash,
            "SHL-001",
        ),
        (
            settings.field_user,
            "field_team",
            settings.field_pw_salt,
            settings.field_pw_hash,
            "*",
        ),
        (
            settings.citizen_user,
            "citizen",
            settings.citizen_pw_salt,
            settings.citizen_pw_hash,
            "*",
        ),
    )
    for expected_user, role, salt, expected_hash, scope in accounts:
        if hmac.compare_digest(username.encode("utf-8"), expected_user.encode("utf-8")):
            candidate = hash_password(password, salt)
            if hmac.compare_digest(candidate, expected_hash):
                return {"role": role, "scope": scope}
    return None


def can(role: str | None, action: str, scope: str | None = None) -> bool:
    """Small permission table for the HAVEN hackathon demo."""
    if role == "commander":
        return True
    if role == "shelter_manager":
        return action in {"update_shelter", "update_registration", "view_shelter", "check_in"} and bool(scope)
    if role == "field_team":
        return action in {"field_report", "verify_sos", "view_shelter"}
    return action in {"view_public", "check_in"}


def create_session_token(username: str, role: str = "commander", scope: str = "*") -> tuple[str, datetime]:
    """Issue a compact HMAC-SHA256 signed token containing username, role, and expiry."""
    exp = int(time.time()) + settings.session_ttl_seconds
    payload = {"sub": username, "role": role, "scope": scope, "exp": exp}
    payload_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    payload_b64 = base64.urlsafe_b64encode(payload_bytes).rstrip(b"=")
    sig = hmac.new(settings.session_secret, payload_b64, hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=")
    token = f"{payload_b64.decode('ascii')}.{sig_b64.decode('ascii')}"
    return token, datetime.fromtimestamp(exp, tz=UTC)


def verify_session_token(token: str) -> dict[str, Any] | None:
    """Validate signature and expiry of a session token."""
    if not token or token.count(".") != 1:
        return None
    payload_b64_str, sig_b64_str = token.split(".", 1)
    if not payload_b64_str or not sig_b64_str:
        return None
    payload_b64 = payload_b64_str.encode("ascii", errors="ignore")
    expected_sig = hmac.new(settings.session_secret, payload_b64, hashlib.sha256).digest()
    expected_b64 = base64.urlsafe_b64encode(expected_sig).rstrip(b"=").decode("ascii")
    if not hmac.compare_digest(sig_b64_str, expected_b64):
        return None
    padded = payload_b64_str + "=" * (-len(payload_b64_str) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    exp = data.get("exp")
    if not isinstance(exp, int) or exp < int(time.time()):
        return None
    sub = data.get("sub")
    role = data.get("role")
    if not isinstance(sub, str) or role not in {
        "commander",
        "shelter_manager",
        "field_team",
        "citizen",
    }:
        return None
    scope = data.get("scope")
    data["scope"] = scope if isinstance(scope, str) else "*"
    return data


def _extract_token(request: Request) -> str | None:
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    auth_header = request.headers.get("Authorization") or ""
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        if token:
            return token
    return None


def get_optional_operator(request: Request) -> dict[str, Any] | None:
    token = _extract_token(request)
    if not token:
        return None
    return verify_session_token(token)


def require_operator(request: Request) -> dict[str, Any]:
    session = get_optional_operator(request)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Operator authentication required for this action.",
        )
    return session


def require_role(role_actions: dict[str, set[str]], action: str):
    """FastAPI dependency that checks role and action permissions."""

    def dependency(request: Request) -> dict[str, Any]:
        session = require_operator(request)
        role = str(session["role"])
        allowed_actions = role_actions.get(role, set())
        if action not in allowed_actions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{role}' cannot perform '{action}'.",
            )
        return session

    return dependency


def neutralize_display_text(value: str) -> str:
    """Strip ASCII control characters while preserving printable text (no HTML rendering)."""
    return "".join(ch for ch in value if ch >= " " or ch == "\t").strip()


def mask_display_name(name: str, is_anonymous: bool) -> str:
    """Mask personal names for unauthenticated public responses."""
    if is_anonymous or name.startswith("Anonymous Group"):
        return name
    parts = [p for p in name.split() if p]
    if not parts:
        return "Anonymous"
    if len(parts) == 1:
        token = parts[0]
        return f"{token[0]}{'*' * max(1, min(len(token) - 1, 5))}"
    return f"{parts[0][0]}. {parts[-1][0]}."


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window limiter (single-process prototype scope)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, limit: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            dq = self._buckets[key]
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= limit:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Retry shortly.",
                )
            dq.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def client_ip(request: Request) -> str:
    if request.client and request.client.host:
        return request.client.host
    return "unknown"
