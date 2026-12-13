from functools import lru_cache
from typing import List
from urllib.parse import urlparse

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded exclusively from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    environment: str = Field(default="development")
    database_url: str = Field(default="")

    # Brevo SMTP configuration
    smtp_host: str = Field(default="smtp-relay.brevo.com")
    smtp_port: int = Field(default=587)
    smtp_username: str = Field(default="")
    smtp_password: str = Field(default="")
    smtp_from_email: str = Field(default="")
    smtp_from_name: str = Field(default="Koppala Naveen Portfolio")

    # Auth & JWT
    jwt_secret_key: str = Field(default="")
    access_token_expire_minutes: int = Field(default=15)
    refresh_token_expire_days: int = Field(default=14)

    # OTP recovery policy
    otp_expire_minutes: int = Field(default=10)
    otp_resend_cooldown_seconds: int = Field(default=60)
    otp_max_verify_attempts: int = Field(default=5)
    reset_token_expire_minutes: int = Field(default=5)

    # Persistent object storage (Supabase Storage)
    supabase_url: str = Field(default="")
    supabase_service_role_key: str = Field(default="")
    supabase_storage_bucket: str = Field(default="portfolio-media")

    # Strict CORS configuration
    frontend_origin: str = Field(default="https://koppalanaveen.github.io")
    local_cors_origins: str = Field(default="http://127.0.0.1:5500,http://localhost:5500")

    @property
    def is_production(self) -> bool:
        return self.environment.strip().lower() == "production"

    @property
    def normalized_database_url(self) -> str:
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and not url.startswith("postgresql+psycopg://"):
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @property
    def allowed_cors_origins(self) -> List[str]:
        origins: List[str] = []
        for candidate in [self.frontend_origin, *([] if self.is_production else self.local_cors_origins.split(","))]:
            cleaned = candidate.strip().rstrip("/")
            if not cleaned:
                continue
            parsed = urlparse(cleaned)
            if parsed.scheme in {"http", "https"} and parsed.netloc and cleaned not in origins:
                origins.append(cleaned)
        return origins

    @property
    def smtp_configured(self) -> bool:
        return bool(
            self.smtp_host.strip()
            and self.smtp_port > 0
            and self.smtp_username.strip()
            and not self.smtp_username.startswith("REPLACE_WITH_")
            and self.smtp_password.strip()
            and not self.smtp_password.startswith("REPLACE_WITH_")
            and "@" in self.smtp_from_email
            and not self.smtp_from_email.startswith("REPLACE_WITH_")
        )

    @property
    def supabase_storage_configured(self) -> bool:
        return bool(
            self.supabase_url.strip().startswith("https://")
            and not "REPLACE_WITH_" in self.supabase_url
            and self.supabase_service_role_key.strip()
            and not self.supabase_service_role_key.startswith("REPLACE_WITH_")
            and self.supabase_storage_bucket.strip()
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
