"""Initial centralized portfolio and auth schema.

Revision ID: 20261213_0001
Revises:
Create Date: 2026-12-13
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261213_0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "admin_users",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("token_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_admin_users_email", "admin_users", ["email"], unique=True)

    op.create_table(
        "admin_sessions",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("user_id", sa.String(length=64), sa.ForeignKey("admin_users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("refresh_token_hash", sa.String(length=128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("user_agent", sa.String(length=512), nullable=True),
        sa.Column("ip_address", sa.String(length=128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_admin_sessions_user_id", "admin_sessions", ["user_id"])
    op.create_index("ix_admin_sessions_refresh_token_hash", "admin_sessions", ["refresh_token_hash"], unique=True)

    op.create_table(
        "password_reset_otps",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("user_id", sa.String(length=64), sa.ForeignKey("admin_users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("otp_hash", sa.Text(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reset_token_hash", sa.String(length=128), nullable=True),
        sa.Column("reset_token_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("request_ip", sa.String(length=128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_password_reset_otps_user_id", "password_reset_otps", ["user_id"])
    op.create_index("ix_password_reset_otps_reset_token_hash", "password_reset_otps", ["reset_token_hash"], unique=True)

    op.create_table(
        "rate_limit_buckets",
        sa.Column("rate_key", sa.String(length=256), primary_key=True),
        sa.Column("window_start_epoch", sa.Integer(), nullable=False),
        sa.Column("request_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "assets",
        sa.Column("id", sa.String(length=128), primary_key=True),
        sa.Column("owner_id", sa.String(length=128), nullable=True),
        sa.Column("role", sa.String(length=64), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("mime_type", sa.String(length=128), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("storage_key", sa.String(length=512), nullable=False),
        sa.Column("public_url", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_assets_owner_id", "assets", ["owner_id"])
    op.create_index("ix_assets_role", "assets", ["role"])
    op.create_index("ix_assets_storage_key", "assets", ["storage_key"], unique=True)

    op.create_table(
        "portfolio_settings",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("profile_photo_asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("contact_photo_asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("updated_at", sa.String(length=64), nullable=False, server_default=""),
    )

    op.create_table(
        "projects",
        sa.Column("id", sa.String(length=128), primary_key=True),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("status", sa.String(length=180), nullable=False, server_default=""),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("featured", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("categories", sa.JSON(), nullable=False),
        sa.Column("short_description", sa.Text(), nullable=False, server_default=""),
        sa.Column("overview", sa.Text(), nullable=False, server_default=""),
        sa.Column("start_date", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("completion_date", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("technologies", sa.JSON(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("links", sa.JSON(), nullable=False),
        sa.Column("media", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("updated_at", sa.String(length=64), nullable=False, server_default=""),
    )
    op.create_index("ix_projects_published", "projects", ["published"])
    op.create_index("ix_projects_display_order", "projects", ["display_order"])

    op.create_table(
        "learning_entries",
        sa.Column("id", sa.String(length=128), primary_key=True),
        sa.Column("topic", sa.String(length=240), nullable=False),
        sa.Column("category", sa.String(length=120), nullable=False, server_default="Uncategorized"),
        sa.Column("date", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="Started"),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("technologies", sa.JSON(), nullable=False),
        sa.Column("code_url", sa.Text(), nullable=False, server_default=""),
        sa.Column("code_examples", sa.Text(), nullable=False, server_default=""),
        sa.Column("extra_data", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("updated_at", sa.String(length=64), nullable=False, server_default=""),
    )
    op.create_index("ix_learning_entries_published", "learning_entries", ["published"])
    op.create_index("ix_learning_entries_display_order", "learning_entries", ["display_order"])

    op.create_table(
        "sections",
        sa.Column("id", sa.String(length=128), primary_key=True),
        sa.Column("section_kind", sa.String(length=32), nullable=False, server_default="custom"),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("heading", sa.String(length=240), nullable=False, server_default=""),
        sa.Column("introduction", sa.Text(), nullable=False, server_default=""),
        sa.Column("type", sa.String(length=64), nullable=False, server_default="Custom"),
        sa.Column("icon", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("cover_asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("extra_data", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("updated_at", sa.String(length=64), nullable=False, server_default=""),
    )
    op.create_index("ix_sections_published", "sections", ["published"])
    op.create_index("ix_sections_display_order", "sections", ["display_order"])

    op.create_table(
        "section_entries",
        sa.Column("id", sa.String(length=128), primary_key=True),
        sa.Column("section_id", sa.String(length=128), sa.ForeignKey("sections.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("short_description", sa.Text(), nullable=False, server_default=""),
        sa.Column("full_description", sa.Text(), nullable=False, server_default=""),
        sa.Column("tags", sa.JSON(), nullable=False),
        sa.Column("external_links", sa.JSON(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("cover_asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("image_asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("thumbnail_asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("pdf_asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("supplementary_asset_ids", sa.JSON(), nullable=False),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("updated_at", sa.String(length=64), nullable=False, server_default=""),
    )
    op.create_index("ix_section_entries_section_id", "section_entries", ["section_id"])
    op.create_index("ix_section_entries_published", "section_entries", ["published"])
    op.create_index("ix_section_entries_display_order", "section_entries", ["display_order"])

    op.create_table(
        "resume_metadata",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("asset_id", sa.String(length=128), sa.ForeignKey("assets.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("mime_type", sa.String(length=128), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("uploaded_at", sa.String(length=64), nullable=False),
        sa.Column("updated_at", sa.String(length=64), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("resume_metadata")
    op.drop_table("section_entries")
    op.drop_table("sections")
    op.drop_table("learning_entries")
    op.drop_table("projects")
    op.drop_table("portfolio_settings")
    op.drop_table("assets")
    op.drop_table("rate_limit_buckets")
    op.drop_table("password_reset_otps")
    op.drop_table("admin_sessions")
    op.drop_table("admin_users")
