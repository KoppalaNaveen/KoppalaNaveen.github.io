from typing import Any, Optional
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.models.auth import AdminSession, AdminUser
from app.schemas.auth import MessageResponse
from app.schemas.migration import MigrationReport, MigrationRequest
from app.schemas.portfolio import (
    AssetOut,
    LearningPayload,
    PortfolioBundleResponse,
    ProjectPayload,
    ResumeMetadataPayload,
    SectionEntryPayload,
    SectionOrderUpdateRequest,
    SectionPayload,
)
from app.security.dependencies import get_current_admin
from app.services import migration_service, portfolio_service
from app.services.storage import StorageProvider, get_storage_provider

router = APIRouter(
    prefix="/api/admin",
    tags=["portfolio-admin"],
    dependencies=[Depends(get_current_admin)],
)


def storage_dependency(settings: Settings = Depends(get_settings)) -> StorageProvider:
    return get_storage_provider(settings)


@router.get("/portfolio", response_model=PortfolioBundleResponse)
def get_admin_portfolio(
    db: Session = Depends(get_db),
    _admin: tuple[AdminUser, AdminSession] = Depends(get_current_admin),
) -> PortfolioBundleResponse:
    return portfolio_service.get_portfolio_bundle(db, include_unpublished=True)


@router.post("/projects")
def create_project(payload: ProjectPayload, db: Session = Depends(get_db)) -> dict[str, Any]:
    return portfolio_service.upsert_project(db, payload)


@router.put("/projects/{project_id}")
def update_project(
    project_id: str,
    payload: ProjectPayload,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if payload.id != project_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Project ID mismatch.")
    return portfolio_service.upsert_project(db, payload)


@router.delete("/projects/{project_id}", response_model=MessageResponse)
def remove_project(
    project_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(storage_dependency),
) -> MessageResponse:
    portfolio_service.delete_project(db, storage, project_id, background_tasks=background_tasks)
    return MessageResponse(message="Project deleted.")


@router.post("/learning")
def create_learning(payload: LearningPayload, db: Session = Depends(get_db)) -> dict[str, Any]:
    return portfolio_service.upsert_learning_entry(db, payload)


@router.put("/learning/{entry_id}")
def update_learning(
    entry_id: str,
    payload: LearningPayload,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if payload.id != entry_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Learning entry ID mismatch.")
    return portfolio_service.upsert_learning_entry(db, payload)


@router.delete("/learning/{entry_id}", response_model=MessageResponse)
def remove_learning(entry_id: str, db: Session = Depends(get_db)) -> MessageResponse:
    portfolio_service.delete_learning_entry(db, entry_id)
    return MessageResponse(message="Learning entry deleted.")


@router.put("/sections/order")
def update_section_order(
    payload: SectionOrderUpdateRequest,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return portfolio_service.update_sections_order(db, payload)


@router.post("/sections")
def create_section(payload: SectionPayload, db: Session = Depends(get_db)) -> dict[str, Any]:
    return portfolio_service.upsert_section(db, payload)


@router.put("/sections/{section_id}")
def update_section(
    section_id: str,
    payload: SectionPayload,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if payload.id != section_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Section ID mismatch.")
    return portfolio_service.upsert_section(db, payload)


@router.delete("/sections/{section_id}", response_model=MessageResponse)
def remove_section(
    section_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(storage_dependency),
) -> MessageResponse:
    portfolio_service.delete_section(db, storage, section_id, background_tasks=background_tasks)
    return MessageResponse(message="Section deleted.")


@router.post("/section-entries")
def create_section_entry(payload: SectionEntryPayload, db: Session = Depends(get_db)) -> dict[str, Any]:
    return portfolio_service.upsert_section_entry(db, payload)


@router.put("/section-entries/{entry_id}")
def update_section_entry(
    entry_id: str,
    payload: SectionEntryPayload,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if payload.id != entry_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Section entry ID mismatch.")
    return portfolio_service.upsert_section_entry(db, payload)


@router.delete("/section-entries/{entry_id}", response_model=MessageResponse)
def remove_section_entry(
    entry_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(storage_dependency),
) -> MessageResponse:
    portfolio_service.delete_section_entry(db, storage, entry_id, background_tasks=background_tasks)
    return MessageResponse(message="Section entry deleted.")


@router.put("/settings")
def put_settings(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return portfolio_service.update_portfolio_settings(db, payload)


@router.put("/resume")
def put_resume(payload: ResumeMetadataPayload, db: Session = Depends(get_db)) -> dict[str, Any]:
    return portfolio_service.activate_resume(db, payload)


@router.delete("/resume", response_model=MessageResponse)
def remove_resume(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(storage_dependency),
) -> MessageResponse:
    portfolio_service.delete_resume(db, storage, background_tasks=background_tasks)
    return MessageResponse(message="Resume removed.")


@router.post("/assets", response_model=AssetOut)
async def upload_admin_asset(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    role: str = Form(...),
    asset_id: Optional[str] = Form(default=None),
    owner_id: Optional[str] = Form(default=None),
    activate_setting: Optional[str] = Form(default=None),
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(storage_dependency),
) -> AssetOut:
    data = await file.read()
    resolved_id = (asset_id or "").strip() or f"{role}-{uuid.uuid4()}"
    filename = file.filename or "asset"
    mime_type = (file.content_type or "application/octet-stream").strip().lower()
    asset_out, _ = portfolio_service.upload_asset(
        db,
        storage,
        asset_id=resolved_id,
        owner_id=(owner_id or "").strip() or None,
        role=role.strip(),
        filename=filename,
        mime_type=mime_type,
        data=data,
        activate_setting=(activate_setting or "").strip() or None,
        background_tasks=background_tasks,
    )
    return asset_out


@router.delete("/assets/{asset_id}", response_model=MessageResponse)
def remove_admin_asset(
    asset_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(storage_dependency),
) -> MessageResponse:
    portfolio_service.delete_asset(db, storage, asset_id, background_tasks=background_tasks)
    return MessageResponse(message="Asset deleted.")


@router.post("/migrate", response_model=MigrationReport)
def migrate_v5_backup(
    payload: MigrationRequest,
    db: Session = Depends(get_db),
    storage: StorageProvider = Depends(storage_dependency),
) -> MigrationReport:
    return migration_service.run_backup_migration(
        db,
        storage,
        backup=payload.backup,
        dry_run=payload.dryRun,
        conflict_strategy=payload.conflictStrategy,
    )
