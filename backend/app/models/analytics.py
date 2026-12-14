from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AnalyticsVisitor(Base):
    """Anonymous browser visitor record containing no PII or raw IP addresses."""

    __tablename__ = "analytics_visitors"

    visitor_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow, index=True)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow, index=True)
    last_visit_date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    visit_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class AnalyticsDailyStat(Base):
    """Daily aggregated portfolio page view and anonymous visitor counts (UTC date)."""

    __tablename__ = "analytics_daily_stats"

    metric_date: Mapped[str] = mapped_column(String(10), primary_key=True)
    page_views: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    unique_visitors: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    returning_visitors: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class AnalyticsDailyVisitor(Base):
    """Per-day deduplicated anonymous visitor attendance for accurate daily/returning rollups."""

    __tablename__ = "analytics_daily_visitors"

    metric_date: Mapped[str] = mapped_column(String(10), primary_key=True)
    visitor_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("analytics_visitors.visitor_id", ondelete="CASCADE"), primary_key=True
    )
    is_returning: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    view_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    first_viewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    last_viewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    last_visit_token: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)

    __table_args__ = (
        Index("ix_analytics_daily_visitors_visitor_id", "visitor_id"),
    )


class AnalyticsSectionStat(Base):
    """Aggregated daily view counts by public portfolio path or section key."""

    __tablename__ = "analytics_section_stats"

    metric_date: Mapped[str] = mapped_column(String(10), primary_key=True)
    target_key: Mapped[str] = mapped_column(String(128), primary_key=True)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False, default="page_view")
    view_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
