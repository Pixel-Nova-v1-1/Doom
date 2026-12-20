"""SQLAlchemy 2.x database setup with SQLite WAL, foreign keys, and safe schema upgrades."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


class Base(DeclarativeBase):
    """Shared SQLAlchemy declarative base."""


def create_sqlite_engine(db_path: Path) -> Engine:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 15.0},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _configure_sqlite(dbapi_connection: Any, _connection_record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA synchronous=NORMAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.execute("PRAGMA busy_timeout=5000;")
        cursor.close()

    return engine


engine = create_sqlite_engine(settings.db_path)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_sqlite_columns(conn: Any, table: str, column_defs: list[tuple[str, str]]) -> None:
    """Idempotently add new columns when upgrading an existing v1 SQLite database."""
    existing = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))}
    for col_name, col_sql in column_defs:
        if col_name not in existing:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_sql}"))


def init_db() -> None:
    from app import models  # noqa: F401 — ensure models are registered on Base.metadata

    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        _ensure_sqlite_columns(
            conn,
            "disaster_incidents",
            [
                ("hazard_type", "VARCHAR(24) NOT NULL DEFAULT 'INFRASTRUCTURE'"),
                ("scenario_key", "VARCHAR(24) NOT NULL DEFAULT 'INFRASTRUCTURE'"),
                ("affected_area_km2", "FLOAT NOT NULL DEFAULT 0.0"),
                ("estimated_affected_population", "INTEGER NOT NULL DEFAULT 0"),
                ("buffer_meters", "INTEGER NOT NULL DEFAULT 60"),
                ("depth_meters_sim", "VARCHAR(48)"),
                ("block_routing", "INTEGER NOT NULL DEFAULT 1"),
            ],
        )
        _ensure_sqlite_columns(
            conn,
            "evacuation_routes",
            [
                ("validation_status", "VARCHAR(24) NOT NULL DEFAULT 'VALID_CLEAR'"),
                ("rejection_reason", "VARCHAR(300)"),
            ],
        )
        _ensure_sqlite_columns(
            conn,
            "gathering_points",
            [
                ("scanner_count", "INTEGER NOT NULL DEFAULT 0"),
                ("detection_rate", "FLOAT NOT NULL DEFAULT 0.75"),
            ],
        )
        _ensure_sqlite_columns(
            conn,
            "rescue_requests",
            [
                ("injured", "INTEGER NOT NULL DEFAULT 0"),
                ("trapped", "INTEGER NOT NULL DEFAULT 0"),
                ("children", "INTEGER NOT NULL DEFAULT 0"),
                ("elderly", "INTEGER NOT NULL DEFAULT 0"),
                ("source_trust", "FLOAT NOT NULL DEFAULT 0.25"),
                ("urgency_score", "FLOAT NOT NULL DEFAULT 0.0"),
                ("merged_count", "INTEGER NOT NULL DEFAULT 1"),
            ],
        )
