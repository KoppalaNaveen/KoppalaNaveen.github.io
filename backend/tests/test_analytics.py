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

