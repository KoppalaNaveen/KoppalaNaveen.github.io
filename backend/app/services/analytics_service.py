from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import hashlib
import re
import secrets
import threading
import time
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError, OperationalError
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
MAX_TRACK_TX_RETRIES = 3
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


def _dialect_insert(db: Session, model):
    bind = db.get_bind()
    dialect_name = bind.dialect.name if bind is not None else ""
    if dialect_name == "postgresql":
        return pg_insert(model)
    if dialect_name == "sqlite":
        return sqlite_insert(model)
    raise RuntimeError(f"Unsupported database dialect for analytics upsert: {dialect_name or 'unknown'}")


def _ensure_daily_stat_row(db: Session, metric_date: str, now: datetime) -> None:
    stmt = (
        _dialect_insert(db, AnalyticsDailyStat)
        .values(
            metric_date=metric_date,
            page_views=0,
            unique_visitors=0,
            returning_visitors=0,
            updated_at=now,
        )
        .on_conflict_do_nothing(index_elements=["metric_date"])
    )
    db.execute(stmt)


def _increment_section_stat(
    db: Session,
    *,
    metric_date: str,
    target_key: str,
    event_type: str,
    now: datetime,
) -> None:
    stmt = (
        _dialect_insert(db, AnalyticsSectionStat)
        .values(
            metric_date=metric_date,
            target_key=target_key,
            event_type=event_type,
            view_count=1,
            updated_at=now,
        )
        .on_conflict_do_update(
            index_elements=["metric_date", "target_key"],
            set_={
                "view_count": AnalyticsSectionStat.view_count + 1,
                "updated_at": now,
            },
        )
    )
    db.execute(stmt)


def _track_visit_once(
    db: Session,
    *,
    visitor_id: str,
    payload: AnalyticsTrackRequest,
    now: datetime,
) -> AnalyticsTrackResponse:
    metric_date = now.strftime("%Y-%m-%d")
    bind = db.get_bind()
    is_postgres = bind is not None and bind.dialect.name == "postgresql"

    # 1. Atomically create visitor row if absent (ON CONFLICT DO NOTHING avoids concurrent insert failures).
    visitor_insert = (
        _dialect_insert(db, AnalyticsVisitor)
        .values(
            visitor_id=visitor_id,
            first_seen_at=now,
            last_seen_at=now,
            last_visit_date=metric_date,
            visit_count=0,
        )
        .on_conflict_do_nothing(index_elements=["visitor_id"])
        .returning(AnalyticsVisitor.visitor_id)
    )
    inserted_visitor_id = db.execute(visitor_insert).scalar_one_or_none()
    is_new_visitor = inserted_visitor_id is not None

    if is_new_visitor:
        first_seen_at = now
    else:
        first_seen_at = db.execute(
            select(AnalyticsVisitor.first_seen_at).where(AnalyticsVisitor.visitor_id == visitor_id)
        ).scalar_one_or_none()
        if first_seen_at is None:
            raise IntegrityError("AnalyticsVisitor row missing after upsert", {}, Exception("visitor_missing"))

    first_seen_date = _as_utc(first_seen_at).strftime("%Y-%m-%d")
    is_returning = (not is_new_visitor) and (first_seen_date < metric_date)

    # 2. Ensure daily aggregate and per-day attendance rows exist in deterministic table order.
    _ensure_daily_stat_row(db, metric_date, now)

    daily_visitor_insert = (
        _dialect_insert(db, AnalyticsDailyVisitor)
        .values(
            metric_date=metric_date,
            visitor_id=visitor_id,
            is_returning=is_returning,
            view_count=0,
            first_viewed_at=now,
            last_viewed_at=now,
            last_visit_token=None,
        )
        .on_conflict_do_nothing(index_elements=["metric_date", "visitor_id"])
        .returning(AnalyticsDailyVisitor.visitor_id)
    )
    created_daily_visitor = db.execute(daily_visitor_insert).scalar_one_or_none() is not None

    if payload.event_type == "section_view":
        target_key = f"section:{payload.section}"
        db.execute(
            update(AnalyticsVisitor)
            .where(AnalyticsVisitor.visitor_id == visitor_id)
            .values(last_seen_at=now, last_visit_date=metric_date)
        )
        if created_daily_visitor:
            db.execute(
                update(AnalyticsDailyStat)
                .where(AnalyticsDailyStat.metric_date == metric_date)
                .values(
                    unique_visitors=AnalyticsDailyStat.unique_visitors + 1,
                    returning_visitors=AnalyticsDailyStat.returning_visitors + (1 if is_returning else 0),
                    updated_at=now,
                )
            )

        _increment_section_stat(
            db,
            metric_date=metric_date,
            target_key=target_key,
            event_type="section_view",
            now=now,
        )
        db.commit()
        db.expire_all()
        if is_new_visitor:
            invalidate_public_analytics_cache()
        return AnalyticsTrackResponse(recorded=True, visitor_id=visitor_id)

    # 3. Page view deduplication (FOR UPDATE serializes simultaneous page_view retries in PostgreSQL).
    daily_select = select(
        AnalyticsDailyVisitor.view_count,
        AnalyticsDailyVisitor.last_viewed_at,
        AnalyticsDailyVisitor.last_visit_token,
        AnalyticsDailyVisitor.is_returning,
    ).where(
        AnalyticsDailyVisitor.metric_date == metric_date,
        AnalyticsDailyVisitor.visitor_id == visitor_id,
    )
    if is_postgres:
        daily_select = daily_select.with_for_update()

    dv_row = db.execute(daily_select).one()
    elapsed = (now - _as_utc(dv_row.last_viewed_at)).total_seconds()
    is_dup_token = bool(payload.visit_id and dv_row.last_visit_token == payload.visit_id)
    is_dup_window = bool(dv_row.view_count > 0 and 0 <= elapsed < PAGE_VIEW_DEDUPE_SECONDS)
    if is_dup_token or is_dup_window:
        db.rollback()
        return AnalyticsTrackResponse(recorded=False, visitor_id=visitor_id, reason="duplicate")

    dv_update_values: dict[str, object] = {
        "view_count": AnalyticsDailyVisitor.view_count + 1,
        "last_viewed_at": now,
    }
    if payload.visit_id:
        dv_update_values["last_visit_token"] = payload.visit_id
    if dv_row.view_count == 0 and is_returning and not dv_row.is_returning:
        dv_update_values["is_returning"] = True

    db.execute(
        update(AnalyticsDailyVisitor)
        .where(
            AnalyticsDailyVisitor.metric_date == metric_date,
            AnalyticsDailyVisitor.visitor_id == visitor_id,
        )
        .values(**dv_update_values)
    )
    db.execute(
        update(AnalyticsVisitor)
        .where(AnalyticsVisitor.visitor_id == visitor_id)
        .values(
            visit_count=AnalyticsVisitor.visit_count + 1,
            last_seen_at=now,
            last_visit_date=metric_date,
        )
    )
    db.execute(
        update(AnalyticsDailyStat)
        .where(AnalyticsDailyStat.metric_date == metric_date)
        .values(
            page_views=AnalyticsDailyStat.page_views + 1,
            unique_visitors=AnalyticsDailyStat.unique_visitors + (1 if created_daily_visitor else 0),
            returning_visitors=AnalyticsDailyStat.returning_visitors + (1 if (created_daily_visitor and is_returning) else 0),
            updated_at=now,
        )
    )

    normalized_path = "/" if payload.path in ("", "/index.html") else payload.path
    _increment_section_stat(
        db,
        metric_date=metric_date,
        target_key=normalized_path,
        event_type="page_view",
        now=now,
    )
    db.commit()
    db.expire_all()
    if is_new_visitor:
        invalidate_public_analytics_cache()
    return AnalyticsTrackResponse(recorded=True, visitor_id=visitor_id)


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

    for attempt in range(MAX_TRACK_TX_RETRIES):
        try:
            return _track_visit_once(
                db,
                visitor_id=visitor_id,
                payload=payload,
                now=now,
            )
        except (IntegrityError, OperationalError):
            db.rollback()
            if attempt == MAX_TRACK_TX_RETRIES - 1:
                raise
            time.sleep(0.015 * (attempt + 1))

    raise RuntimeError("Unreachable analytics retry termination")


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
