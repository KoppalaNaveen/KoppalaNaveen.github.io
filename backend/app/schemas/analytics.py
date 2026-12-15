import re
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

VISITOR_ID_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
VISIT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
SECTION_SLUG_RE = re.compile(r"^[a-z0-9_-]{1,64}$")
PUBLIC_PATH_RE = re.compile(r"^/[A-Za-z0-9_./-]{0,119}$")


class AnalyticsTrackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    visitor_id: Optional[str] = Field(default=None, max_length=64)
    visit_id: Optional[str] = Field(default=None, max_length=64)
    event_type: Literal["page_view", "section_view"] = "page_view"
    path: str = Field(default="/", max_length=120)
    section: Optional[str] = Field(default=None, max_length=64)
    source: Literal["public"] = "public"

    @field_validator("visitor_id")
    @classmethod
    def validate_visitor_id(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not VISITOR_ID_RE.match(cleaned):
            raise ValueError("Invalid visitor_id format.")
        return cleaned

    @field_validator("visit_id")
    @classmethod
    def validate_visit_id(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not VISIT_ID_RE.match(cleaned):
            raise ValueError("Invalid visit_id format.")
        return cleaned

    @field_validator("path")
    @classmethod
    def validate_path(cls, value: str) -> str:
        cleaned = value.strip().split("?", 1)[0].split("#", 1)[0]
        if not cleaned:
            cleaned = "/"
        if not cleaned.startswith("/"):
            cleaned = f"/{cleaned}"
        if not PUBLIC_PATH_RE.match(cleaned):
            raise ValueError("Invalid path format.")
        return cleaned

    @field_validator("section")
    @classmethod
    def validate_section(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip().lower()
        if not cleaned:
            return None
        if not SECTION_SLUG_RE.match(cleaned):
            raise ValueError("Invalid section format.")
        return cleaned

    @model_validator(mode="after")
    def check_section_requirement(self) -> "AnalyticsTrackRequest":
        if self.event_type == "section_view" and not self.section:
            raise ValueError("Section identifier is required for section_view events.")
        return self


class AnalyticsTrackResponse(BaseModel):
    recorded: bool
    visitor_id: str
    reason: Optional[str] = None


class AnalyticsPublicSummaryResponse(BaseModel):
    unique_visitors: int


class AnalyticsDailyPoint(BaseModel):
    date: str
    page_views: int
    unique_visitors: int
    returning_visitors: int


class AnalyticsMonthlyPoint(BaseModel):
    month: str
    page_views: int
    unique_visitors: int
    returning_visitors: int


class AnalyticsSectionPoint(BaseModel):
    target: str
    label: str
    event_type: str
    view_count: int


class AnalyticsDailyResponse(BaseModel):
    start_date: str
    end_date: str
    items: list[AnalyticsDailyPoint]


class AnalyticsOverviewResponse(BaseModel):
    total_views: int
    estimated_unique_visitors: int
    today_visitors: int
    today_views: int
    month_visitors: int
    month_views: int
    returning_visitors: int
    period_views: int
    period_unique_visitors: int
    period_returning_visitors: int
    start_date: str
    end_date: str
    has_data: bool
    tracking_window_note: str
    daily: list[AnalyticsDailyPoint]
    monthly: list[AnalyticsMonthlyPoint]
    top_sections: list[AnalyticsSectionPoint]
