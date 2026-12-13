from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    db_ok = False
    try:
        result = db.execute(text("SELECT 1")).scalar()
        db_ok = result == 1
    except Exception:
        db_ok = False

    return {
        "status": "ok" if db_ok else "degraded",
        "service": "koppala-naveen-portfolio-api",
        "environment": settings.environment,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "database": "ready" if db_ok else "unavailable",
        "storageConfigured": settings.supabase_storage_configured,
        "smtpConfigured": settings.smtp_configured,
    }
