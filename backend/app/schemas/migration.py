from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class BackupAssetInput(BaseModel):
    id: str = Field(min_length=1, max_length=128)
    ownerId: Optional[str] = None
    name: str = "managed-file"
    type: Literal["image/jpeg", "image/png", "image/webp", "application/pdf"]
    role: str = "project-image"
    data: str = Field(min_length=1)


class BackupPayloadInput(BaseModel):
    format: Literal["koppala-portfolio"]
    version: int = Field(ge=1, le=5)
    exportedAt: Optional[str] = None
    profilePhotoId: Optional[str] = None
    projects: list[dict[str, Any]] = Field(default_factory=list)
    learningEntries: list[dict[str, Any]] = Field(default_factory=list)
    sections: list[dict[str, Any]] = Field(default_factory=list)
    sectionEntries: list[dict[str, Any]] = Field(default_factory=list)
    resume: Optional[dict[str, Any]] = None
    research: Optional[dict[str, Any]] = None
    settings: Optional[dict[str, Any]] = None
    assets: list[BackupAssetInput] = Field(default_factory=list)


class MigrationRequest(BaseModel):
    backup: BackupPayloadInput
    dryRun: bool = True
    conflictStrategy: Literal["skip", "overwrite"] = "skip"


class MigrationReport(BaseModel):
    dryRun: bool
    conflictStrategy: str
    importedCounts: dict[str, int]
    updatedCounts: dict[str, int]
    skippedDuplicateCounts: dict[str, int]
    uploadedAssetsCount: int
    verifiedAssetsCount: int
    failedVerificationAssetIds: list[str]
    warnings: list[str]
    assetUrls: dict[str, str]
