from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import hashlib
import re
import secrets
import threading
import time
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.analytics import (
    AnalyticsDailyStat,
    AnalyticsDailyVisitor,
    AnalyticsSectionStat,
    AnalyticsVisitor,
)
from app.schemas.analytics import (
    AnalyticsDailyPoint,
    AnalyticsDailyResponse,
    AnalyticsMonthlyPoint,
    AnalyticsOverviewResponse,
    AnalyticsPublicSummaryResponse,
    AnalyticsSectionPoint,
    AnalyticsTrackRequest,
    AnalyticsTrackResponse,
)

PAGE_VIEW_DEDUPE_SECONDS = 10
PUBLIC_SUMMARY_CACHE_TTL_SECONDS = 15.0
_summary_cache_lock = threading.Lock()
_summary_cache: dict[str, tuple[int, float]] = {}
_summary_cache_generation: int = 0


def _summary_cache_key(db: Session) -> str:
    bind = db.get_bind()
    if bind is None:
        return "default"
    return f"{bind.dialect.name}:{id(bind)}"


def invalidate_public_analytics_cache() -> None:
    """Clears cached public visitor summary count after a new unique visitor commits."""
    global _summary_cache_generation
    with _summary_cache_lock:
        _summary_cache_generation += 1
        _summary_cache.clear()

BOT_UA_RE = re.compile(
    r"(bot|crawler|spider|slurp|mediapartners|bingpreview|facebookexternalhit|"
    r"linkedinbot|twitterbot|whatsapp|telegrambot|uptimerobot|pingdom|statuscake|"
    r"ahrefs|semrush|mj12bot|bytespider|gptbot|claudebot|anthropic-ai|"
    r"curl/|wget/|python-requests|python-urllib|go-http-client)",
    re.IGNORECASE,
)

EXCLUDED_PATH_PREFIXES = ("/admin", "/api/", "/health")

SECTION_LABELS = {
    "/": "Portfolio Home",
    "/index.html": "Portfolio Home",
    "section:home": "Hero / Home",
    "section:about": "About",
    "section:skills": "Skills & Toolkit",
    "section:services": "Services",
    "section:projects": "Projects",
    "section:learning": "Learning Through Practice",
    "section:experience": "Experience",
    "section:education": "Education",
    "section:research": "Research & Publications",
    "section:research-publications": "Research & Publications",
    "section:resume": "Resume",
    "section:contact": "Contact",
}


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def hash_rate_limit_identifier(client_ip: str) -> str:
    """One-way SHA-256 prefix for in-memory rate limiting; raw IP is never stored."""
    return hashlib.sha256((client_ip or "unknown").encode("utf-8")).hexdigest()[:32]


def is_bot_user_agent(user_agent: Optional[str]) -> bool:
    if not user_agent or not user_agent.strip():
        return True
    return bool(BOT_UA_RE.search(user_agent))


def is_excluded_path(path: str) -> bool:
    lowered = (path or "/").strip().lower()
    if lowered == "/api":
        return True
    return any(lowered.startswith(prefix) for prefix in EXCLUDED_PATH_PREFIXES)


def generate_anonymous_visitor_id() -> str:
    return f"vid_{secrets.token_hex(16)}"


def format_target_label(target_key: str) -> str:
    if target_key in SECTION_LABELS:
        return SECTION_LABELS[target_key]
    if target_key.startswith("section:"):
        raw = target_key.removeprefix("section:").replace("portfolio-section-", "")
        return raw.replace("-", " ").replace("_", " ").strip().title() or "Portfolio Section"
    return target_key


def _get_or_create_daily_stat(db: Session, metric_date: str, now: datetime) -> AnalyticsDailyStat:
    stat = db.get(AnalyticsDailyStat, metric_date)
    if stat is None:
        stat = AnalyticsDailyStat(
            metric_date=metric_date,
            page_views=0,
            unique_visitors=0,
            returning_visitors=0,
            updated_at=now,
        )
        db.add(stat)
    return stat


def _increment_section_stat(
    db: Session,
    *,
    metric_date: str,
    target_key: str,
    event_type: str,
    now: datetime,
) -> None:
    stat = db.get(AnalyticsSectionStat, (metric_date, target_key))
    if stat is None:
        stat = AnalyticsSectionStat(
            metric_date=metric_date,
            target_key=target_key,
            event_type=event_type,
            view_count=1,
            updated_at=now,
        )
        db.add(stat)
    else:
        stat.view_count += 1
        stat.updated_at = now


def track_visit(
    db: Session,
    payload: AnalyticsTrackRequest,
    *,
    user_agent: Optional[str],
    now_override: Optional[datetime] = None,
) -> AnalyticsTrackResponse:
    visitor_id = payload.visitor_id or generate_anonymous_visitor_id()

    if is_excluded_path(payload.path):
        return AnalyticsTrackResponse(recorded=False, visitor_id=visitor_id, reason="excluded_path")

    if is_bot_user_agent(user_agent):
        return AnalyticsTrackResponse(recorded=False, visitor_id=visitor_id, reason="filtered_agent")

    now = _as_utc(now_override) if now_override else utcnow()
    metric_date = now.strftime("%Y-%m-%d")

    visitor = db.get(AnalyticsVisitor, visitor_id)
    is_new_visitor = visitor is None
    if visitor is None:
        visitor = AnalyticsVisitor(
            visitor_id=visitor_id,
            first_seen_at=now,
            last_seen_at=now,
            last_visit_date=metric_date,
            visit_count=0,
        )
        db.add(visitor)
        db.flush()

    first_seen_date = _as_utc(visitor.first_seen_at).strftime("%Y-%m-%d")
    is_returning = (not is_new_visitor) and (first_seen_date < metric_date)

    daily_visitor = db.get(AnalyticsDailyVisitor, (metric_date, visitor_id))
    daily_stat = _get_or_create_daily_stat(db, metric_date, now)

    if payload.event_type == "section_view":
        target_key = f"section:{payload.section}"
        if daily_visitor is None:
            daily_visitor = AnalyticsDailyVisitor(
                metric_date=metric_date,
                visitor_id=visitor_id,
                is_returning=is_returning,
                view_count=0,
                first_viewed_at=now,
                last_viewed_at=now,
                last_visit_token=None,
            )
            db.add(daily_visitor)
            daily_stat.unique_visitors += 1
            if is_returning:
                daily_stat.returning_visitors += 1
            daily_stat.updated_at = now

        visitor.last_seen_at = now
        visitor.last_visit_date = metric_date
        _increment_section_stat(
            db,
            metric_date=metric_date,
            target_key=target_key,
            event_type="section_view",
            now=now,
        )
        db.commit()
        if is_new_visitor:
            invalidate_public_analytics_cache()
        return AnalyticsTrackResponse(recorded=True, visitor_id=visitor_id)

    # Page view handling with duplicate / rapid-repeat guard
    if daily_visitor is not None:
        if payload.visit_id and daily_visitor.last_visit_token == payload.visit_id:
            return AnalyticsTrackResponse(recorded=False, visitor_id=visitor_id, reason="duplicate")
        elapsed = (now - _as_utc(daily_visitor.last_viewed_at)).total_seconds()
        if daily_visitor.view_count > 0 and 0 <= elapsed < PAGE_VIEW_DEDUPE_SECONDS:
            return AnalyticsTrackResponse(recorded=False, visitor_id=visitor_id, reason="duplicate")

        if daily_visitor.view_count == 0 and is_returning and not daily_visitor.is_returning:
            daily_visitor.is_returning = True
        daily_visitor.view_count += 1
        daily_visitor.last_viewed_at = now
        if payload.visit_id:
            daily_visitor.last_visit_token = payload.visit_id
    else:
        daily_visitor = AnalyticsDailyVisitor(
            metric_date=metric_date,
            visitor_id=visitor_id,
            is_returning=is_returning,
            view_count=1,
            first_viewed_at=now,
            last_viewed_at=now,
            last_visit_token=payload.visit_id,
        )
        db.add(daily_visitor)
        daily_stat.unique_visitors += 1
        if is_returning:
            daily_stat.returning_visitors += 1

    visitor.visit_count += 1
    visitor.last_seen_at = now
    visitor.last_visit_date = metric_date
    daily_stat.page_views += 1
    daily_stat.updated_at = now

    normalized_path = "/" if payload.path in ("", "/index.html") else payload.path
    _increment_section_stat(
        db,
        metric_date=metric_date,
        target_key=normalized_path,
        event_type="page_view",
        now=now,
    )
    db.commit()
    if is_new_visitor:
        invalidate_public_analytics_cache()
    return AnalyticsTrackResponse(recorded=True, visitor_id=visitor_id)


def get_public_visitor_summary(db: Session) -> AnalyticsPublicSummaryResponse:
    """Returns estimated cumulative unique visitors without exposing visitor IDs or personal info."""
    cache_key = _summary_cache_key(db)
    now = time.monotonic()
    with _summary_cache_lock:
        cached = _summary_cache.get(cache_key)
        if cached is not None and now < cached[1]:
            return AnalyticsPublicSummaryResponse(unique_visitors=cached[0])
        start_generation = _summary_cache_generation

    unique_visitors = int(
        db.execute(select(func.count(AnalyticsVisitor.visitor_id))).scalar_one() or 0
    )
    expires_at = time.monotonic() + PUBLIC_SUMMARY_CACHE_TTL_SECONDS
    with _summary_cache_lock:
        if _summary_cache_generation == start_generation:
            _summary_cache[cache_key] = (unique_visitors, expires_at)
    return AnalyticsPublicSummaryResponse(unique_visitors=unique_visitors)


def _parse_iso_date(raw: str, field_name: str) -> date:
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid {field_name}; expected YYYY-MM-DD.",
        ) from exc


def resolve_date_window(
    *,
    days: int = 30,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    today_override: Optional[date] = None,
) -> tuple[date, date]:
    today = today_override or utcnow().date()
    end = _parse_iso_date(end_date, "end_date") if end_date else today
    start = _parse_iso_date(start_date, "start_date") if start_date else (end - timedelta(days=days - 1))
    if start > end:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="start_date cannot be later than end_date.",
        )
    if (end - start).days > 365:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Date range cannot exceed 366 days.",
        )
    return start, end


def get_daily_analytics(
    db: Session,
    *,
    days: int = 30,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    today_override: Optional[date] = None,
) -> AnalyticsDailyResponse:
    start, end = resolve_date_window(
        days=days,
        start_date=start_date,
        end_date=end_date,
        today_override=today_override,
    )
    start_str = start.isoformat()
    end_str = end.isoformat()
    rows = db.execute(
        select(AnalyticsDailyStat)
        .where(AnalyticsDailyStat.metric_date >= start_str, AnalyticsDailyStat.metric_date <= end_str)
        .order_by(AnalyticsDailyStat.metric_date.asc())
    ).scalars().all()
    by_date = {row.metric_date: row for row in rows}

    items: list[AnalyticsDailyPoint] = []
    cursor = start
    while cursor <= end:
        key = cursor.isoformat()
        row = by_date.get(key)
        items.append(
            AnalyticsDailyPoint(
                date=key,
                page_views=row.page_views if row else 0,
                unique_visitors=row.unique_visitors if row else 0,
                returning_visitors=row.returning_visitors if row else 0,
            )
        )
        cursor += timedelta(days=1)

    return AnalyticsDailyResponse(start_date=start_str, end_date=end_str, items=items)


def get_analytics_overview(
    db: Session,
    *,
    days: int = 30,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    today_override: Optional[date] = None,
) -> AnalyticsOverviewResponse:
    today = today_override or utcnow().date()
    today_str = today.isoformat()
    month_prefix = f"{today.strftime('%Y-%m')}-"

    daily_res = get_daily_analytics(
        db,
        days=days,
        start_date=start_date,
        end_date=end_date,
        today_override=today,
    )

    total_views = int(
        db.execute(select(func.coalesce(func.sum(AnalyticsDailyStat.page_views), 0))).scalar_one() or 0
    )
    estimated_unique = int(
        db.execute(select(func.count(AnalyticsVisitor.visitor_id))).scalar_one() or 0
    )

    today_row = db.get(AnalyticsDailyStat, today_str)
    today_views = today_row.page_views if today_row else 0
    today_visitors = today_row.unique_visitors if today_row else 0

    month_views = int(
        db.execute(
            select(func.coalesce(func.sum(AnalyticsDailyStat.page_views), 0)).where(
                AnalyticsDailyStat.metric_date.like(f"{month_prefix}%")
            )
        ).scalar_one()
        or 0
    )
    month_visitors = int(
        db.execute(
            select(func.count(func.distinct(AnalyticsDailyVisitor.visitor_id))).where(
                AnalyticsDailyVisitor.metric_date.like(f"{month_prefix}%")
            )
        ).scalar_one()
        or 0
    )
    returning_visitors = int(
        db.execute(
            select(func.count(func.distinct(AnalyticsDailyVisitor.visitor_id))).where(
                AnalyticsDailyVisitor.is_returning.is_(True)
            )
        ).scalar_one()
        or 0
    )

    period_views = sum(point.page_views for point in daily_res.items)
    period_unique = int(
        db.execute(
            select(func.count(func.distinct(AnalyticsDailyVisitor.visitor_id))).where(
                AnalyticsDailyVisitor.metric_date >= daily_res.start_date,
                AnalyticsDailyVisitor.metric_date <= daily_res.end_date,
            )
        ).scalar_one()
        or 0
    )
    period_returning = int(
        db.execute(
            select(func.count(func.distinct(AnalyticsDailyVisitor.visitor_id))).where(
                AnalyticsDailyVisitor.metric_date >= daily_res.start_date,
                AnalyticsDailyVisitor.metric_date <= daily_res.end_date,
                AnalyticsDailyVisitor.is_returning.is_(True),
            )
        ).scalar_one()
        or 0
    )

    # Monthly summary across all recorded daily stats (grouped in Python for SQLite/PostgreSQL parity)
    all_daily = db.execute(
        select(AnalyticsDailyStat).order_by(AnalyticsDailyStat.metric_date.desc())
    ).scalars().all()
    monthly_views_map: dict[str, int] = defaultdict(int)
    for stat in all_daily:
        monthly_views_map[stat.metric_date[:7]] += stat.page_views

    month_unique_rows = db.execute(
        select(AnalyticsDailyVisitor.metric_date, AnalyticsDailyVisitor.visitor_id, AnalyticsDailyVisitor.is_returning)
    ).all()
    monthly_unique_sets: dict[str, set[str]] = defaultdict(set)
    monthly_returning_sets: dict[str, set[str]] = defaultdict(set)
    for m_date, vid, is_ret in month_unique_rows:
        month_key = m_date[:7]
        monthly_unique_sets[month_key].add(vid)
        if is_ret:
            monthly_returning_sets[month_key].add(vid)

    monthly_keys = sorted(monthly_views_map.keys(), reverse=True)[:12]
    monthly = [
        AnalyticsMonthlyPoint(
            month=key,
            page_views=monthly_views_map[key],
            unique_visitors=len(monthly_unique_sets[key]),
            returning_visitors=len(monthly_returning_sets[key]),
        )
        for key in monthly_keys
    ]

    section_rows = db.execute(
        select(
            AnalyticsSectionStat.target_key,
            AnalyticsSectionStat.event_type,
            func.sum(AnalyticsSectionStat.view_count).label("total"),
        )
        .where(
            AnalyticsSectionStat.metric_date >= daily_res.start_date,
            AnalyticsSectionStat.metric_date <= daily_res.end_date,
        )
        .group_by(AnalyticsSectionStat.target_key, AnalyticsSectionStat.event_type)
        .order_by(func.sum(AnalyticsSectionStat.view_count).desc())
        .limit(12)
    ).all()
    top_sections = [
        AnalyticsSectionPoint(
            target=target_key,
            label=format_target_label(target_key),
            event_type=event_type,
            view_count=int(total or 0),
        )
        for target_key, event_type, total in section_rows
    ]

    return AnalyticsOverviewResponse(
        total_views=total_views,
        estimated_unique_visitors=estimated_unique,
        today_visitors=today_visitors,
        today_views=today_views,
        month_visitors=month_visitors,
        month_views=month_views,
        returning_visitors=returning_visitors,
        period_views=period_views,
        period_unique_visitors=period_unique,
        period_returning_visitors=period_returning,
        start_date=daily_res.start_date,
        end_date=daily_res.end_date,
        has_data=total_views > 0,
        tracking_window_note=(
            "Unique visitors count distinct anonymous first-party browser IDs per UTC calendar day; "
            "returning visitors were first seen on an earlier UTC date. No raw IPs or personal data are stored."
        ),
        daily=daily_res.items,
        monthly=monthly,
        top_sections=top_sections,
    )
