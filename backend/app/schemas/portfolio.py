from typing import Any, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class AssetOut(BaseModel):
    id: str
    ownerId: Optional[str] = None
    role: str
    name: str
    type: str
    size: int
    url: str
    optimizedUrl: Optional[str] = None


class ProjectMedia(BaseModel):
    thumbnailAssetId: Optional[str] = None
    screenshotAssetIds: list[str] = Field(default_factory=list)


class ProjectLinks(BaseModel):
    github: str = ""
    demo: str = ""
    documentation: str = ""


class ProjectPayload(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=240)
    categories: list[str] = Field(default_factory=list)
    shortDescription: str = ""
    overview: str = ""
    status: str = ""
    startDate: str = ""
    completionDate: str = ""
    technologies: dict[str, list[str]] = Field(default_factory=dict)
    details: dict[str, Any] = Field(default_factory=dict)
    links: dict[str, str] = Field(default_factory=dict)
    media: ProjectMedia = Field(default_factory=ProjectMedia)
    featured: bool = False
    published: bool = False
    displayOrder: int = Field(default=0, ge=0)
    createdAt: str = ""
    updatedAt: str = ""


class LearningPayload(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=128)
    topic: str = Field(min_length=1, max_length=240)
    category: str = Field(default="Uncategorized", max_length=120)
    date: str = ""
    status: Literal["Started", "In Progress", "Practiced", "Completed"] = "Started"
    published: bool = True
    displayOrder: int = Field(default=0, ge=0)
    technologies: list[str] = Field(default_factory=list)
    codeUrl: str = ""
    codeExamples: str = ""
    createdAt: str = ""
    updatedAt: str = ""


class SectionPayload(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=128)
    sectionKind: str = "custom"
    title: str = Field(min_length=1, max_length=240)
    description: str = ""
    heading: str = ""
    introduction: str = ""
    type: str = "Custom"
    icon: str = ""
    coverAssetId: Optional[str] = None
    displayOrder: int = Field(default=0, ge=0)
    published: bool = False
    createdAt: str = ""
    updatedAt: str = ""


class SectionEntryPayload(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=128)
    sectionId: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=240)
    shortDescription: str = ""
    fullDescription: str = ""
    tags: list[str] = Field(default_factory=list)
    externalLinks: list[dict[str, str]] = Field(default_factory=list)
    details: dict[str, Any] = Field(default_factory=dict)
    coverAssetId: Optional[str] = None
    imageAssetId: Optional[str] = None
    thumbnailAssetId: Optional[str] = None
    pdfAssetId: Optional[str] = None
    supplementaryAssetIds: list[str] = Field(default_factory=list)
    displayOrder: int = Field(default=0, ge=0)
    published: bool = False
    createdAt: str = ""
    updatedAt: str = ""


class ResumeMetadataPayload(BaseModel):
    assetId: str = Field(min_length=1, max_length=128)
    filename: str = Field(min_length=1, max_length=255)
    mimeType: Literal["application/pdf"] = "application/pdf"
    size: int = Field(ge=1)
    uploadedAt: str
    updatedAt: str


class SectionOrderUpdateRequest(BaseModel):
    sectionOrder: list[str] = Field(default_factory=list)
    builtInSectionOrder: list[str] = Field(default_factory=list)
    customSectionOrder: list[str] = Field(default_factory=list)


class PortfolioBundleResponse(BaseModel):
    projects: list[dict[str, Any]]
    learningEntries: list[dict[str, Any]]
    sections: list[dict[str, Any]]
    sectionEntries: list[dict[str, Any]]
    settings: Optional[dict[str, Any]] = None
    resume: Optional[dict[str, Any]] = None
    profilePhotoId: Optional[str] = None
    contactPhotoId: Optional[str] = None
    assets: dict[str, AssetOut] = Field(default_factory=dict)
