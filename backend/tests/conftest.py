from collections.abc import Generator
from datetime import datetime, timezone
from pathlib import Path
import sys
import uuid

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import Settings, get_settings
from app.database import Base, get_db
from app.main import create_app
from app.models.auth import AdminUser
from app.routers.auth import email_sender_dependency
from app.routers.portfolio_admin import storage_dependency
from app.security.password import hash_password
from app.security.rate_limit import reset_rate_limits
from app.services.analytics_service import invalidate_public_analytics_cache
from app.services.portfolio_service import invalidate_public_bundle_cache
from app.services.storage import InMemoryStorageProvider


@pytest.fixture(autouse=True)
def _clear_rate_limits() -> None:
    reset_rate_limits()
    invalidate_public_analytics_cache()
    invalidate_public_bundle_cache()


class MockEmailSender:
    def __init__(self) -> None:
        self.sent: list[dict[str, object]] = []

    def send_otp_email(self, *, to_email: str, otp_code: str, expires_minutes: int) -> None:
        self.sent.append({
            "to_email": to_email,
            "otp_code": otp_code,
            "expires_minutes": expires_minutes,
        })


@pytest.fixture()
def test_settings() -> Settings:
    return Settings(
        environment="development",
        database_url="sqlite:///:memory:",
        jwt_secret_key="test-jwt-secret-key-at-least-32-characters-long",
        smtp_host="smtp-relay.brevo.com",
        smtp_port=587,
        smtp_username="test-smtp-user",
        smtp_password="test-smtp-password",
        smtp_from_email="noreply@example.org",
        smtp_from_name="Portfolio Test",
        frontend_origin="https://koppalanaveen.github.io",
        local_cors_origins="http://localhost:5500",
        otp_expire_minutes=10,
        otp_resend_cooldown_seconds=60,
        otp_max_verify_attempts=5,
        reset_token_expire_minutes=5,
        supabase_url="https://example-project.supabase.co",
        supabase_service_role_key="test-service-role-key",
        supabase_storage_bucket="portfolio-media",
    )


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


@pytest.fixture()
def admin_user(db_session: Session) -> AdminUser:
    now = datetime.now(timezone.utc)
    user = AdminUser(
        id=str(uuid.uuid4()),
        email="naveen.admin@example.com",
        password_hash=hash_password("InitialAdminPassphrase!2026"),
        role="admin",
        token_version=1,
        created_at=now,
        updated_at=now,
    )
    db_session.add(user)
    db_session.commit()
    return user


@pytest.fixture()
def mock_email_sender() -> MockEmailSender:
    return MockEmailSender()


@pytest.fixture()
def mock_storage() -> InMemoryStorageProvider:
    return InMemoryStorageProvider()


@pytest.fixture()
def client(
    db_session: Session,
    test_settings: Settings,
    mock_email_sender: MockEmailSender,
    mock_storage: InMemoryStorageProvider,
) -> Generator[TestClient, None, None]:
    app = create_app(test_settings)

    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: test_settings
    app.dependency_overrides[email_sender_dependency] = lambda: mock_email_sender
    app.dependency_overrides[storage_dependency] = lambda: mock_storage

    with TestClient(app) as test_client:
        yield test_client
