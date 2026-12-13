from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Asset(Base):
    __tablename__ = "assets"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    owner_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    role: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(128), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), unique=True, nullable=False)
    public_url: Mapped[str] = mapped_column(Text, nullable=False)
    sha256: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class PortfolioSettings(Base):
    __tablename__ = "portfolio_settings"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default="portfolio")
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    profile_photo_asset_id: Mapped[Optional[str]] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    contact_photo_asset_id: Mapped[Optional[str]] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    status: Mapped[str] = mapped_column(String(180), nullable=False, default="")
    published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    featured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)
    categories: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    short_description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    overview: Mapped[str] = mapped_column(Text, nullable=False, default="")
    start_date: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    completion_date: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    technologies: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    links: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    media: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class LearningEntry(Base):
    __tablename__ = "learning_entries"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    topic: Mapped[str] = mapped_column(String(240), nullable=False)
    category: Mapped[str] = mapped_column(String(120), nullable=False, default="Uncategorized")
    date: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="Started")
    published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)
    technologies: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    code_url: Mapped[str] = mapped_column(Text, nullable=False, default="")
    code_examples: Mapped[str] = mapped_column(Text, nullable=False, default="")
    extra_data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class Section(Base):
    __tablename__ = "sections"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    section_kind: Mapped[str] = mapped_column(String(32), nullable=False, default="custom")
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    heading: Mapped[str] = mapped_column(String(240), nullable=False, default="")
    introduction: Mapped[str] = mapped_column(Text, nullable=False, default="")
    type: Mapped[str] = mapped_column(String(64), nullable=False, default="Custom")
    icon: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    cover_asset_id: Mapped[Optional[str]] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)
    published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    extra_data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class SectionEntry(Base):
    __tablename__ = "section_entries"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    section_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("sections.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    short_description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    full_description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tags: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    external_links: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    cover_asset_id: Mapped[Optional[str]] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    image_asset_id: Mapped[Optional[str]] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    thumbnail_asset_id: Mapped[Optional[str]] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    pdf_asset_id: Mapped[Optional[str]] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    supplementary_asset_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)
    published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class ResumeMetadata(Base):
    __tablename__ = "resume_metadata"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default="resume-pdf")
    asset_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("assets.id", ondelete="RESTRICT"), nullable=False
    )
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(128), nullable=False, default="application/pdf")
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    uploaded_at: Mapped[str] = mapped_column(String(64), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False)
