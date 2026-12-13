from collections.abc import Generator
from typing import Any, Optional

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import Settings, get_settings


class Base(DeclarativeBase):
    """Base SQLAlchemy declarative class."""


_engine: Optional[Engine] = None
_SessionLocal: Optional[sessionmaker[Session]] = None


def create_db_engine(database_url: str) -> Engine:
    if not database_url:
        raise RuntimeError("DATABASE_URL is not configured.")

    connect_args: dict[str, Any] = {}
    engine_kwargs: dict[str, Any] = {}

    if database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    else:
        # Disable auto-prepared statements for PgBouncer/Supabase pooler compatibility
        # and enable TCP keepalives so pooled connections stay healthy without per-request pre-pings.
        connect_args = {
            "prepare_threshold": None,
            "keepalives": 1,
            "keepalives_idle": 30,
            "keepalives_interval": 10,
            "keepalives_count": 3,
        }
        engine_kwargs = {
            "pool_size": 5,
            "max_overflow": 5,
            "pool_recycle": 180,
            "pool_pre_ping": False,
        }

    engine = create_engine(
        database_url,
        connect_args=connect_args,
        **engine_kwargs,
    )

    if database_url.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def init_database(settings: Optional[Settings] = None) -> None:
    global _engine, _SessionLocal
    cfg = settings or get_settings()
    db_url = cfg.normalized_database_url
    if not db_url:
        _engine = None
        _SessionLocal = None
        return
    _engine = create_db_engine(db_url)
    _SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_engine)


def get_engine() -> Optional[Engine]:
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    global _SessionLocal
    if _SessionLocal is None:
        init_database()
    if _SessionLocal is None:
        raise RuntimeError("Database connection is not configured (DATABASE_URL missing).")
    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    session_factory = get_session_factory()
    db = session_factory()
    try:
        yield db
    finally:
        db.close()
