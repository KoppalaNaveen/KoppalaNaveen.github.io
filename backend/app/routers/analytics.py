from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.auth import AdminSession, AdminUser
from app.schemas.analytics import (
    AnalyticsDailyResponse,
    AnalyticsOverviewResponse,
    AnalyticsPublicSummaryResponse,
    AnalyticsTrackRequest,
    AnalyticsTrackResponse,
)
from app.security.dependencies import get_current_admin
from app.security.rate_limit import enforce_rate_limit, get_client_ip
from app.services import analytics_service

router = APIRouter(tags=["analytics"])


@router.post("/api/analytics/track", response_model=AnalyticsTrackResponse)
def track_public_visit(
    payload: AnalyticsTrackRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AnalyticsTrackResponse:
    response.headers["Cache-Control"] = "no-store"
    try:
        rate_id = analytics_service.hash_rate_limit_identifier(get_client_ip(request))
        enforce_rate_limit(
            db,
            namespace="analytics-track",
            identifier=rate_id,
            max_requests=40,
            window_seconds=60,
        )
        return analytics_service.track_visit(
            db,
            payload,
            user_agent=request.headers.get("user-agent"),
        )
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Visitor analytics unavailable.",
        ) from exc


@router.get("/api/analytics/public-summary", response_model=AnalyticsPublicSummaryResponse)
def get_public_analytics_summary(
    response: Response,
    db: Session = Depends(get_db),
) -> AnalyticsPublicSummaryResponse:
    response.headers["Cache-Control"] = "public, max-age=15, must-revalidate"
    try:
        return analytics_service.get_public_visitor_summary(db)
    except HTTPException:
        raise
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Visitor analytics unavailable.",
        ) from exc


@router.get("/api/admin/analytics/overview", response_model=AnalyticsOverviewResponse)
def get_admin_analytics_overview(
    days: int = Query(default=30, ge=1, le=365),
    start_date: Optional[str] = Query(default=None, max_length=10),
    end_date: Optional[str] = Query(default=None, max_length=10),
    _admin: tuple[AdminUser, AdminSession] = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AnalyticsOverviewResponse:
    return analytics_service.get_analytics_overview(
        db,
        days=days,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/api/admin/analytics/daily", response_model=AnalyticsDailyResponse)
def get_admin_analytics_daily(
    days: int = Query(default=30, ge=1, le=365),
    start_date: Optional[str] = Query(default=None, max_length=10),
    end_date: Optional[str] = Query(default=None, max_length=10),
    _admin: tuple[AdminUser, AdminSession] = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> AnalyticsDailyResponse:
    return analytics_service.get_daily_analytics(
        db,
        days=days,
        start_date=start_date,
        end_date=end_date,
    )
