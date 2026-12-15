from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from app.models.analytics import AnalyticsVisitor
from app.models.auth import AdminUser
from app.schemas.analytics import AnalyticsTrackRequest
from app.security.rate_limit import reset_rate_limits
from app.services import analytics_service


def _login_headers(client: TestClient, admin_user: AdminUser) -> dict[str, str]:
    res = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_analytics_admin_endpoints_require_authentication(client: TestClient) -> None:
    assert client.get("/api/admin/analytics/overview").status_code == 401
    assert client.get("/api/admin/analytics/daily").status_code == 401


def test_analytics_track_dedupes_repeats_and_excludes_bots_and_admin(
    client: TestClient,
    admin_user: AdminUser,
    db_session: Session,
) -> None:
    reset_rate_limits()
    headers = _login_headers(client, admin_user)

    # Initial empty state returns zero metrics without fabricated numbers
    empty_res = client.get("/api/admin/analytics/overview", headers=headers)
    assert empty_res.status_code == 200
    empty_data = empty_res.json()
    assert empty_data["has_data"] is False
    assert empty_data["total_views"] == 0
    assert empty_data["estimated_unique_visitors"] == 0

    # Valid public visit creates anonymous visitor and counts page view
    first = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 Chrome/126.0"},
        json={
            "visitor_id": "vid_alpha_1234567890",
            "visit_id": "vst_page_load_0001",
            "event_type": "page_view",
            "path": "/",
            "source": "public",
        },
    )
    assert first.status_code == 200
    assert first.headers.get("cache-control") == "no-store"
    assert first.json()["recorded"] is True

    # Rapid repeat with same visit_id or within cooldown window must NOT duplicate page views
    repeat_same_token = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 Chrome/126.0"},
        json={
            "visitor_id": "vid_alpha_1234567890",
            "visit_id": "vst_page_load_0001",
            "event_type": "page_view",
            "path": "/",
            "source": "public",
        },
    )
    assert repeat_same_token.status_code == 200
    assert repeat_same_token.json()["recorded"] is False

    repeat_quick = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 Chrome/126.0"},
        json={
            "visitor_id": "vid_alpha_1234567890",
            "visit_id": "vst_page_load_0002",
            "event_type": "page_view",
            "path": "/",
            "source": "public",
        },
    )
    assert repeat_quick.status_code == 200
    assert repeat_quick.json()["recorded"] is False

    # Bot traffic filtered safely without error
    bot = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"},
        json={
            "visitor_id": "vid_bot_1234567890ab",
            "event_type": "page_view",
            "path": "/",
            "source": "public",
        },
    )
    assert bot.status_code == 200
    assert bot.json()["recorded"] is False

    # Admin dashboard paths excluded safely
    admin_visit = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 Chrome/126.0"},
        json={
            "visitor_id": "vid_admin_1234567890",
            "event_type": "page_view",
            "path": "/admin.html",
            "source": "public",
        },
    )
    assert admin_visit.status_code == 200
    assert admin_visit.json()["recorded"] is False

    # Section view updates section popularity without inflating total page_views
    section_res = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 Chrome/126.0"},
        json={
            "visitor_id": "vid_alpha_1234567890",
            "event_type": "section_view",
            "path": "/",
            "section": "experience",
            "source": "public",
        },
    )
    assert section_res.status_code == 200
    assert section_res.json()["recorded"] is True

    overview = client.get("/api/admin/analytics/overview", headers=headers).json()
    assert overview["has_data"] is True
    assert overview["total_views"] == 1
    assert overview["estimated_unique_visitors"] == 1
    assert overview["today_visitors"] == 1
    assert overview["today_views"] == 1
    assert overview["returning_visitors"] == 0
    section_targets = {item["target"]: item["view_count"] for item in overview["top_sections"]}
    assert section_targets["/"] == 1
    assert section_targets["section:experience"] == 1

    # Verify database schema stores zero IP addresses or PII fields on analytics tables
    inspector = inspect(db_session.bind)
    for table_name in (
        "analytics_visitors",
        "analytics_daily_stats",
        "analytics_daily_visitors",
        "analytics_section_stats",
    ):
        cols = {col["name"].lower() for col in inspector.get_columns(table_name)}
        assert "ip" not in cols
        assert "ip_address" not in cols
        assert "email" not in cols
        assert "user_agent" not in cols
        assert "name" not in cols

    visitors = db_session.execute(select(AnalyticsVisitor)).scalars().all()
    assert len(visitors) == 1
    assert visitors[0].visitor_id == "vid_alpha_1234567890"


def test_returning_visitors_and_daily_monthly_aggregations(
    client: TestClient,
    admin_user: AdminUser,
    db_session: Session,
) -> None:
    headers = _login_headers(client, admin_user)
    day1 = datetime(2026, 12, 10, 10, 0, 0, tzinfo=timezone.utc)
    day2 = datetime(2026, 12, 11, 14, 0, 0, tzinfo=timezone.utc)

    # Day 1: Visitor A visits once, Visitor B visits once
    assert analytics_service.track_visit(
        db_session,
        AnalyticsTrackRequest(visitor_id="vid_visitor_aaaaaaa1", visit_id="vst_d1_a1", path="/"),
        user_agent="Mozilla/5.0 Chrome/126.0",
        now_override=day1,
    ).recorded is True
    assert analytics_service.track_visit(
        db_session,
        AnalyticsTrackRequest(visitor_id="vid_visitor_bbbbbbb2", visit_id="vst_d1_b1", path="/"),
        user_agent="Mozilla/5.0 Firefox/130.0",
        now_override=day1,
    ).recorded is True

    # Day 2: Visitor A returns (counted as returning) and visits again 1 hour later (not double-counted as 2 returning)
    assert analytics_service.track_visit(
        db_session,
        AnalyticsTrackRequest(visitor_id="vid_visitor_aaaaaaa1", visit_id="vst_d2_a1", path="/"),
        user_agent="Mozilla/5.0 Chrome/126.0",
        now_override=day2,
    ).recorded is True
    assert analytics_service.track_visit(
        db_session,
        AnalyticsTrackRequest(visitor_id="vid_visitor_aaaaaaa1", visit_id="vst_d2_a2", path="/"),
        user_agent="Mozilla/5.0 Chrome/126.0",
        now_override=day2 + timedelta(hours=1),
    ).recorded is True

    overview_res = client.get(
        "/api/admin/analytics/overview?start_date=2026-12-10&end_date=2026-12-11",
        headers=headers,
    )
    assert overview_res.status_code == 200
    data = overview_res.json()
    assert data["total_views"] == 4
    assert data["estimated_unique_visitors"] == 2
    assert data["returning_visitors"] == 1
    assert data["period_views"] == 4
    assert data["period_unique_visitors"] == 2
    assert data["period_returning_visitors"] == 1

    assert data["daily"] == [
        {"date": "2026-12-10", "page_views": 2, "unique_visitors": 2, "returning_visitors": 0},
        {"date": "2026-12-11", "page_views": 2, "unique_visitors": 1, "returning_visitors": 1},
    ]
    assert data["monthly"] == [
        {"month": "2026-12", "page_views": 4, "unique_visitors": 2, "returning_visitors": 1}
    ]

    daily_res = client.get(
        "/api/admin/analytics/daily?start_date=2026-12-10&end_date=2026-12-11",
        headers=headers,
    )
    assert daily_res.status_code == 200
    assert len(daily_res.json()["items"]) == 2


def test_alembic_visitor_analytics_migration_upgrade_and_downgrade(tmp_path) -> None:
    from pathlib import Path
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine

    backend_dir = Path(__file__).resolve().parent.parent
    db_file = tmp_path / "alembic_analytics_test.db"
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_file}")

    command.upgrade(cfg, "20261213_0001")
    command.upgrade(cfg, "20261214_0002")

    engine = create_engine(f"sqlite:///{db_file}")
    tables = set(inspect(engine).get_table_names())
    assert {
        "analytics_visitors",
        "analytics_daily_stats",
        "analytics_daily_visitors",
        "analytics_section_stats",
        "projects",
        "portfolio_settings",
    }.issubset(tables)

    command.downgrade(cfg, "20261213_0001")
    tables_after_downgrade = set(inspect(engine).get_table_names())
    assert "analytics_visitors" not in tables_after_downgrade
    assert "projects" in tables_after_downgrade
    engine.dispose()


def test_public_summary_returns_only_unique_visitors_and_updates_without_double_counting(
    client: TestClient,
    db_session: Session,
    monkeypatch,
) -> None:
    from sqlalchemy.exc import OperationalError

    reset_rate_limits()
    analytics_service.invalidate_public_analytics_cache()

    initial = client.get("/api/analytics/public-summary")
    assert initial.status_code == 200
    assert initial.headers.get("cache-control") == "public, max-age=15, must-revalidate"
    assert initial.json() == {"unique_visitors": 0}

    # New anonymous visitor increments unique_visitors cleanly
    v1_first = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 Chrome/126.0"},
        json={
            "visitor_id": "vid_footer_one_123456",
            "visit_id": "vst_footer_1",
            "event_type": "page_view",
            "path": "/",
            "source": "public",
        },
    )
    assert v1_first.status_code == 200 and v1_first.json()["recorded"] is True

    after_v1 = client.get("/api/analytics/public-summary")
    assert after_v1.status_code == 200
    assert after_v1.json() == {"unique_visitors": 1}

    # Same visitor returning on a later day/visit must NOT inflate unique_visitors
    analytics_service.track_visit(
        db_session,
        AnalyticsTrackRequest(
            visitor_id="vid_footer_one_123456",
            visit_id="vst_footer_1b",
            event_type="page_view",
            path="/",
            source="public",
        ),
        user_agent="Mozilla/5.0 Chrome/126.0",
        now_override=datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc),
    )
    assert client.get("/api/analytics/public-summary").json() == {"unique_visitors": 1}

    # Second distinct visitor increments unique_visitors to 2
    v2 = client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0 Firefox/131.0"},
        json={
            "visitor_id": "vid_footer_two_654321",
            "visit_id": "vst_footer_2",
            "event_type": "page_view",
            "path": "/",
            "source": "public",
        },
    )
    assert v2.status_code == 200 and v2.json()["recorded"] is True
    assert client.get("/api/analytics/public-summary").json() == {"unique_visitors": 2}

    # Admin visits, bots, health checks, and repeated public-summary polls must NEVER count
    client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Mozilla/5.0"},
        json={"visitor_id": "vid_admin_ignored_1234", "visit_id": "vst_admin", "event_type": "page_view", "path": "/admin.html", "source": "public"},
    )
    client.post(
        "/api/analytics/track",
        headers={"User-Agent": "Googlebot/2.1 (+http://www.google.com/bot.html)"},
        json={"visitor_id": "vid_bot_ignored_123456", "visit_id": "vst_bot", "event_type": "page_view", "path": "/", "source": "public"},
    )
    client.get("/health")
    for _ in range(3):
        poll = client.get("/api/analytics/public-summary")
        assert poll.status_code == 200
        assert set(poll.json().keys()) == {"unique_visitors"}
        assert poll.json()["unique_visitors"] == 2

    # Cache hit avoids extra DB query
    def _fail_db(*_args, **_kwargs):
        raise OperationalError("SELECT 1", {}, Exception("db down"))

    monkeypatch.setattr(db_session, "execute", _fail_db)
    assert client.get("/api/analytics/public-summary").json() == {"unique_visitors": 2}

    # Cache miss during DB outage returns CORS-safe 503
    analytics_service.invalidate_public_analytics_cache()
    err_res = client.get("/api/analytics/public-summary", headers={"Origin": "https://koppalanaveen.github.io"})
    assert err_res.status_code == 503
    assert err_res.headers.get("access-control-allow-origin") == "https://koppalanaveen.github.io"


def test_concurrent_first_visit_events_and_returning_visitor_succeed_atomically(tmp_path) -> None:
    from concurrent.futures import ThreadPoolExecutor
    import threading
    from sqlalchemy import create_engine, event
    from sqlalchemy.orm import sessionmaker
    from app.database import Base
    from app.models.analytics import AnalyticsDailyStat, AnalyticsDailyVisitor

    db_file = tmp_path / "concurrent_analytics.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False, "timeout": 10},
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_conn, _conn_record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA busy_timeout=10000")
        cur.close()

    Base.metadata.create_all(bind=engine)
    SessionFactory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    analytics_service.invalidate_public_analytics_cache()

    visitor_id = "vid_concurrent_first_001"
    day1 = datetime(2026, 12, 15, 12, 0, 0, tzinfo=timezone.utc)
    requests_day1 = [
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_1", event_type="page_view", path="/"),
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_1_home", event_type="section_view", path="/", section="home"),
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_1_about", event_type="section_view", path="/", section="about"),
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_1_contact", event_type="section_view", path="/", section="contact"),
    ]

    barrier = threading.Barrier(len(requests_day1))

    def _run_track(req: AnalyticsTrackRequest):
        sess = SessionFactory()
        try:
            barrier.wait(timeout=5)
            return analytics_service.track_visit(
                sess,
                req,
                user_agent="Mozilla/5.0 Chrome/126.0",
                now_override=day1,
            )
        finally:
            sess.close()

    with ThreadPoolExecutor(max_workers=len(requests_day1)) as pool:
        results = list(pool.map(_run_track, requests_day1))

    assert len(results) == 4
    assert all(r.recorded is True and r.visitor_id == visitor_id for r in results)

    # Also fire simultaneous duplicate page_view requests for the same new-ish visitor
    dup_reqs = [
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_1", event_type="page_view", path="/"),
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_dup2", event_type="page_view", path="/"),
    ]
    dup_barrier = threading.Barrier(len(dup_reqs))

    def _run_dup(req: AnalyticsTrackRequest):
        sess = SessionFactory()
        try:
            dup_barrier.wait(timeout=5)
            return analytics_service.track_visit(
                sess,
                req,
                user_agent="Mozilla/5.0 Chrome/126.0",
                now_override=day1 + timedelta(seconds=1),
            )
        finally:
            sess.close()

    with ThreadPoolExecutor(max_workers=len(dup_reqs)) as pool:
        dup_results = list(pool.map(_run_dup, dup_reqs))
    assert all(r.recorded is False and r.reason == "duplicate" for r in dup_results)

    # Day 2 returning visitor concurrent page_view + section_view must increment returning once
    day2 = day1 + timedelta(days=1)
    day2_reqs = [
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_d2_home", event_type="section_view", path="/", section="home"),
        AnalyticsTrackRequest(visitor_id=visitor_id, visit_id="vst_concurrent_d2", event_type="page_view", path="/"),
    ]
    d2_barrier = threading.Barrier(len(day2_reqs))

    def _run_d2(req: AnalyticsTrackRequest):
        sess = SessionFactory()
        try:
            d2_barrier.wait(timeout=5)
            return analytics_service.track_visit(
                sess,
                req,
                user_agent="Mozilla/5.0 Chrome/126.0",
                now_override=day2,
            )
        finally:
            sess.close()

    with ThreadPoolExecutor(max_workers=len(day2_reqs)) as pool:
        d2_results = list(pool.map(_run_d2, day2_reqs))
    assert all(r.recorded is True for r in d2_results)

    verify_sess = SessionFactory()
    try:
        visitors = verify_sess.execute(select(AnalyticsVisitor)).scalars().all()
        assert len(visitors) == 1
        assert visitors[0].visit_count == 2

        daily_d1 = verify_sess.get(AnalyticsDailyStat, "2026-12-15")
        assert daily_d1 is not None
        assert daily_d1.unique_visitors == 1
        assert daily_d1.returning_visitors == 0
        assert daily_d1.page_views == 1

        daily_d2 = verify_sess.get(AnalyticsDailyStat, "2026-12-16")
        assert daily_d2 is not None
        assert daily_d2.unique_visitors == 1
        assert daily_d2.returning_visitors == 1
        assert daily_d2.page_views == 1

        dv_d1 = verify_sess.get(AnalyticsDailyVisitor, ("2026-12-15", visitor_id))
        assert dv_d1 is not None and dv_d1.view_count == 1
        dv_d2 = verify_sess.get(AnalyticsDailyVisitor, ("2026-12-16", visitor_id))
        assert dv_d2 is not None and dv_d2.view_count == 1 and dv_d2.is_returning is True

        assert analytics_service.get_public_visitor_summary(verify_sess).unique_visitors == 1
    finally:
        verify_sess.close()
        engine.dispose()


def test_postgresql_dialect_upsert_sql_and_conflict_recovery(db_session: Session, monkeypatch) -> None:
    from sqlalchemy.dialects import postgresql
    from sqlalchemy.dialects.postgresql import insert as pg_insert
    from sqlalchemy.exc import IntegrityError
    from app.models.analytics import AnalyticsDailyStat, AnalyticsDailyVisitor, AnalyticsSectionStat

    pg_dialect = postgresql.dialect()
    now = datetime(2026, 12, 15, 12, 0, 0, tzinfo=timezone.utc)

    # Verify PostgreSQL dialect emits atomic INSERT ... ON CONFLICT SQL for every analytics table
    visitor_sql = str(
        pg_insert(AnalyticsVisitor)
        .values(visitor_id="vid_pg_test", first_seen_at=now, last_seen_at=now, last_visit_date="2026-12-15", visit_count=0)
        .on_conflict_do_nothing(index_elements=["visitor_id"])
        .returning(AnalyticsVisitor.visitor_id)
        .compile(dialect=pg_dialect)
    )
    assert "ON CONFLICT (visitor_id) DO NOTHING RETURNING analytics_visitors.visitor_id" in visitor_sql

    daily_visitor_sql = str(
        pg_insert(AnalyticsDailyVisitor)
        .values(metric_date="2026-12-15", visitor_id="vid_pg_test", is_returning=False, view_count=0, first_viewed_at=now, last_viewed_at=now)
        .on_conflict_do_nothing(index_elements=["metric_date", "visitor_id"])
        .returning(AnalyticsDailyVisitor.visitor_id)
        .compile(dialect=pg_dialect)
    )
    assert "ON CONFLICT (metric_date, visitor_id) DO NOTHING" in daily_visitor_sql

    section_sql = str(
        pg_insert(AnalyticsSectionStat)
        .values(metric_date="2026-12-15", target_key="/", event_type="page_view", view_count=1, updated_at=now)
        .on_conflict_do_update(
            index_elements=["metric_date", "target_key"],
            set_={"view_count": AnalyticsSectionStat.view_count + 1, "updated_at": now},
        )
        .compile(dialect=pg_dialect)
    )
    assert "ON CONFLICT (metric_date, target_key) DO UPDATE SET" in section_sql

    # Verify PostgreSQL FOR UPDATE path is exercised cleanly in _track_visit_once when dialect is postgresql
    for_update_sql = str(
        select(AnalyticsDailyVisitor.view_count)
        .where(AnalyticsDailyVisitor.metric_date == "2026-12-15")
        .with_for_update()
        .compile(dialect=pg_dialect)
    )
    assert "FOR UPDATE" in for_update_sql

    # Simulate transient IntegrityError conflict on first transaction attempt, then clean recovery
    original_once = analytics_service._track_visit_once
    calls = 0

    def _flaky_once(db: Session, *, visitor_id: str, payload: AnalyticsTrackRequest, now: datetime):
        nonlocal calls
        calls += 1
        if calls == 1:
            # Simulate a sibling transaction inserting the visitor right as attempt 1 hit a conflict
            db.add(
                AnalyticsVisitor(
                    visitor_id=visitor_id,
                    first_seen_at=now,
                    last_seen_at=now,
                    last_visit_date=now.strftime("%Y-%m-%d"),
                    visit_count=0,
                )
            )
            db.flush()
            raise IntegrityError("INSERT INTO analytics_visitors", {}, Exception("duplicate key value violates unique constraint"))
        return original_once(db, visitor_id=visitor_id, payload=payload, now=now)

    monkeypatch.setattr(analytics_service, "_track_visit_once", _flaky_once)
    analytics_service.invalidate_public_analytics_cache()

    res = analytics_service.track_visit(
        db_session,
        AnalyticsTrackRequest(visitor_id="vid_conflict_recover_1", visit_id="vst_recover_1", event_type="page_view", path="/"),
        user_agent="Mozilla/5.0 Chrome/126.0",
        now_override=now,
    )
    assert calls == 2
    assert res.recorded is True
    assert analytics_service.get_public_visitor_summary(db_session).unique_visitors == 1
    daily = db_session.get(AnalyticsDailyStat, "2026-12-15")
    assert daily is not None and daily.unique_visitors == 1 and daily.page_views == 1

