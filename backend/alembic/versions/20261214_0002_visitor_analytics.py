"""Add privacy-conscious visitor analytics tables.

Revision ID: 20261214_0002
Revises: 20261213_0001
Create Date: 2026-12-14
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20261214_0002"
down_revision: Union[str, None] = "20261213_0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "analytics_visitors",
        sa.Column("visitor_id", sa.String(length=64), primary_key=True),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_visit_date", sa.String(length=10), nullable=False),
        sa.Column("visit_count", sa.Integer(), nullable=False, server_default="1"),
    )
    op.create_index("ix_analytics_visitors_first_seen_at", "analytics_visitors", ["first_seen_at"])
    op.create_index("ix_analytics_visitors_last_seen_at", "analytics_visitors", ["last_seen_at"])
    op.create_index("ix_analytics_visitors_last_visit_date", "analytics_visitors", ["last_visit_date"])

    op.create_table(
        "analytics_daily_stats",
        sa.Column("metric_date", sa.String(length=10), primary_key=True),
        sa.Column("page_views", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("unique_visitors", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("returning_visitors", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "analytics_daily_visitors",
        sa.Column("metric_date", sa.String(length=10), primary_key=True),
        sa.Column(
            "visitor_id",
            sa.String(length=64),
            sa.ForeignKey("analytics_visitors.visitor_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("is_returning", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("view_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("first_viewed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_viewed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_visit_token", sa.String(length=64), nullable=True),
    )
    op.create_index("ix_analytics_daily_visitors_visitor_id", "analytics_daily_visitors", ["visitor_id"])

    op.create_table(
        "analytics_section_stats",
        sa.Column("metric_date", sa.String(length=10), primary_key=True),
        sa.Column("target_key", sa.String(length=128), primary_key=True),
        sa.Column("event_type", sa.String(length=32), nullable=False, server_default="page_view"),
        sa.Column("view_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("analytics_section_stats")
    op.drop_index("ix_analytics_daily_visitors_visitor_id", table_name="analytics_daily_visitors")
    op.drop_table("analytics_daily_visitors")
    op.drop_table("analytics_daily_stats")
    op.drop_index("ix_analytics_visitors_last_visit_date", table_name="analytics_visitors")
    op.drop_index("ix_analytics_visitors_last_seen_at", table_name="analytics_visitors")
    op.drop_index("ix_analytics_visitors_first_seen_at", table_name="analytics_visitors")
    op.drop_table("analytics_visitors")
