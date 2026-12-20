"""Environment-driven, fail-closed application configuration for HAVEN."""

from __future__ import annotations

import hashlib
import os
import secrets
import sys
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

ALLOWED_ENVS = {"development", "production", "test"}


def _parse_bool(raw: str | None, default: bool = False) -> bool:
    if raw is None or raw.strip() == "":
        return default
    lowered = raw.strip().lower()
    if lowered in {"true", "1", "yes"}:
        return True
    if lowered in {"false", "0", "no"}:
        return False
    raise RuntimeError(f"Invalid boolean configuration value: {raw!r}")


def _parse_int(raw: str | None, default: int, min_val: int, max_val: int, name: str) -> int:
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise RuntimeError(f"{name} must be an integer") from exc
    if value < min_val or value > max_val:
        raise RuntimeError(f"{name} must be between {min_val} and {max_val}")
    return value


def _parse_float(raw: str | None, default: float, min_val: float, max_val: float, name: str) -> float:
    if raw is None or raw.strip() == "":
        return default
    try:
        value = float(raw.strip())
    except ValueError as exc:
        raise RuntimeError(f"{name} must be a number") from exc
    if not (min_val <= value <= max_val):
        raise RuntimeError(f"{name} must be between {min_val} and {max_val}")
    return value


def _parse_origins(raw: str | None, env: str) -> list[str]:
    if raw is None or raw.strip() == "":
        if env == "production":
            raise RuntimeError("HAVEN_CORS_ORIGINS must be explicitly configured in production")
        return ["http://localhost:5173", "http://127.0.0.1:5173"]
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    if not origins:
        raise RuntimeError("HAVEN_CORS_ORIGINS cannot be empty")
    for origin in origins:
        if origin == "*":
            raise RuntimeError("Wildcard CORS origin '*' is forbidden when credentials are enabled")
        parsed = urlparse(origin)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise RuntimeError(f"Invalid CORS origin: {origin!r}")
    return origins


def _validate_osrm_url(raw: str | None) -> str:
    url = (raw or "https://router.project-osrm.org").strip().rstrip("/")
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise RuntimeError("HAVEN_OSRM_BASE_URL must be a valid HTTPS URL")
    return url


def hash_password(password: str, salt: bytes) -> bytes:
    """Derive a salted PBKDF2-HMAC-SHA256 digest."""
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 210_000)


@dataclass(frozen=True)
class Settings:
    env: str
    db_path: Path
    cors_origins: list[str]
    session_secret: bytes
    session_ttl_seconds: int
    cookie_secure: bool
    operator_user: str
    operator_pw_salt: bytes = field(repr=False)
    operator_pw_hash: bytes = field(repr=False)
    shelter_user: str
    shelter_pw_salt: bytes = field(repr=False)
    shelter_pw_hash: bytes = field(repr=False)
    field_user: str
    field_pw_salt: bytes = field(repr=False)
    field_pw_hash: bytes = field(repr=False)
    citizen_user: str
    citizen_pw_salt: bytes = field(repr=False)
    citizen_pw_hash: bytes = field(repr=False)
    ephemeral_demo_notice: bool
    osrm_base_url: str
    osrm_timeout_seconds: float
    llm_provider: str
    llm_api_key: str | None = field(default=None, repr=False)
    llm_model: str | None = None


def load_settings() -> Settings:
    env = (os.getenv("HAVEN_ENV") or "development").strip().lower()
    if env not in ALLOWED_ENVS:
        raise RuntimeError(f"HAVEN_ENV must be one of {sorted(ALLOWED_ENVS)}, got {env!r}")

    db_raw = (os.getenv("HAVEN_DB_PATH") or "haven.db").strip()
    db_path = Path(db_raw)
    if not db_path.is_absolute():
        db_path = (BASE_DIR / db_path).resolve()

    cors_origins = _parse_origins(os.getenv("HAVEN_CORS_ORIGINS"), env)

    secret_raw = os.getenv("HAVEN_SESSION_SECRET") or ""
    if secret_raw:
        if env == "production" and len(secret_raw) < 32:
            raise RuntimeError("HAVEN_SESSION_SECRET must be at least 32 characters in production")
        session_secret = secret_raw.encode("utf-8")
    elif env == "production":
        raise RuntimeError("HAVEN_SESSION_SECRET is required in production (fail-closed)")
    else:
        # Ephemeral random secret per process in development/test — never a hardcoded string.
        session_secret = secrets.token_bytes(32)

    session_ttl = _parse_int(
        os.getenv("HAVEN_SESSION_TTL_SECONDS"),
        default=7200,
        min_val=60,
        max_val=86400,
        name="HAVEN_SESSION_TTL_SECONDS",
    )

    cookie_secure = _parse_bool(
        os.getenv("HAVEN_COOKIE_SECURE"),
        default=(env == "production"),
    )

    operator_user = (os.getenv("HAVEN_OPERATOR_USER") or "commander").strip()
    if not operator_user or len(operator_user) > 64:
        raise RuntimeError("HAVEN_OPERATOR_USER must be 1..64 characters")

    operator_password = os.getenv("HAVEN_OPERATOR_PASSWORD") or ""
    ephemeral_demo_notice = False
    if operator_password:
        if env == "production" and len(operator_password) < 12:
            raise RuntimeError("HAVEN_OPERATOR_PASSWORD must be at least 12 characters in production")
    elif env == "production":
        raise RuntimeError("HAVEN_OPERATOR_PASSWORD is required in production (fail-closed)")
    else:
        # Generate a strong random per-run password in dev/test; never hardcode a weak fallback.
        operator_password = secrets.token_urlsafe(12)
        ephemeral_demo_notice = True
        if env == "development":
            print(
                f"[HAVEN DEV] Generated ephemeral operator passcode for user '{operator_user}': "
                f"{operator_password}",
                file=sys.stderr,
                flush=True,
            )

    salt = secrets.token_bytes(16)
    pw_hash = hash_password(operator_password, salt)

    shelter_user = (os.getenv("HAVEN_SHELTER_USER") or "shelter_mgr").strip()
    shelter_password = os.getenv("HAVEN_SHELTER_PASSWORD") or ""
    field_user = (os.getenv("HAVEN_FIELD_USER") or "field_team").strip()
    field_password = os.getenv("HAVEN_FIELD_PASSWORD") or ""
    citizen_user = "citizen"
    citizen_password = os.getenv("HAVEN_CITIZEN_PASSWORD") or ""

    if env in {"development", "test"}:
        shelter_password = shelter_password or (operator_password if env == "test" else secrets.token_urlsafe(12))
        field_password = field_password or (operator_password if env == "test" else secrets.token_urlsafe(12))
        citizen_password = citizen_password or (operator_password if env == "test" else secrets.token_urlsafe(12))
        if env == "development":
            print(
                "[HAVEN DEV] Demo role passcodes "
                f"({shelter_user}=shelter manager, {field_user}=field team, "
                f"{citizen_user}=citizen)",
                file=sys.stderr,
                flush=True,
            )
    else:
        for name, value in (
            ("HAVEN_SHELTER_PASSWORD", shelter_password),
            ("HAVEN_FIELD_PASSWORD", field_password),
            ("HAVEN_CITIZEN_PASSWORD", citizen_password),
        ):
            if len(value) < 12:
                raise RuntimeError(f"{name} must be at least 12 characters in production")

    shelter_salt = secrets.token_bytes(16)
    shelter_pw_hash = hash_password(shelter_password, shelter_salt)
    field_salt = secrets.token_bytes(16)
    field_pw_hash = hash_password(field_password, field_salt)
    citizen_salt = secrets.token_bytes(16)
    citizen_pw_hash = hash_password(citizen_password, citizen_salt)

    osrm_base_url = _validate_osrm_url(os.getenv("HAVEN_OSRM_BASE_URL"))
    osrm_timeout = _parse_float(
        os.getenv("HAVEN_OSRM_TIMEOUT_SECONDS"),
        default=8.0,
        min_val=1.0,
        max_val=30.0,
        name="HAVEN_OSRM_TIMEOUT_SECONDS",
    )

    llm_provider = (os.getenv("HAVEN_LLM_PROVIDER") or "none").strip().lower()
    if llm_provider not in {"none", "openai", "gemini"}:
        raise RuntimeError("HAVEN_LLM_PROVIDER must be one of: none, openai, gemini")
    llm_api_key = (os.getenv("HAVEN_LLM_API_KEY") or "").strip() or None
    llm_model = (os.getenv("HAVEN_LLM_MODEL") or "").strip() or None
    if llm_provider != "none" and not llm_api_key:
        llm_provider = "none"

    return Settings(
        env=env,
        db_path=db_path,
        cors_origins=cors_origins,
        session_secret=session_secret,
        session_ttl_seconds=session_ttl,
        cookie_secure=cookie_secure,
        operator_user=operator_user,
        operator_pw_salt=salt,
        operator_pw_hash=pw_hash,
        shelter_user=shelter_user,
        shelter_pw_salt=shelter_salt,
        shelter_pw_hash=shelter_pw_hash,
        field_user=field_user,
        field_pw_salt=field_salt,
        field_pw_hash=field_pw_hash,
        citizen_user=citizen_user,
        citizen_pw_salt=citizen_salt,
        citizen_pw_hash=citizen_pw_hash,
        ephemeral_demo_notice=ephemeral_demo_notice,
        osrm_base_url=osrm_base_url,
        osrm_timeout_seconds=osrm_timeout,
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_model=llm_model,
    )


settings = load_settings()
