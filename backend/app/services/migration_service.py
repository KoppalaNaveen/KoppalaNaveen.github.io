import base64
from datetime import datetime, timezone
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.portfolio import (
    Asset,
    LearningEntry,
    PortfolioSettings,
    Project,
    ResumeMetadata,
    Section,
    SectionEntry,
)
from app.schemas.migration import BackupPayloadInput, MigrationReport
from app.services.portfolio_service import invalidate_public_bundle_cache
from app.services.storage import StorageProvider, build_storage_key, validate_asset_bytes


def _decode_backup_asset_bytes(encoded: str, asset_id: str) -> bytes:
    try:
        return base64.b64decode(encoded, validate=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Backup asset '{asset_id}' contains invalid base64 data.",
        ) from exc


def run_backup_migration(
    db: Session,
    storage: StorageProvider,
    *,
    backup: BackupPayloadInput,
    dry_run: bool,
    conflict_strategy: Literal["skip", "overwrite"] = "skip",
) -> MigrationReport:
    if backup.format != "koppala-portfolio" or backup.version not in (1, 2, 3, 4, 5):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported backup format or version.")

    warnings: list[str] = []
    imported_counts = {
        "assets": 0,
        "projects": 0,
        "learningEntries": 0,
        "sections": 0,
        "sectionEntries": 0,
        "settings": 0,
        "resume": 0,
    }
    updated_counts = {
        "assets": 0,
        "projects": 0,
        "learningEntries": 0,
        "sections": 0,
        "sectionEntries": 0,
        "settings": 0,
        "resume": 0,
    }
    skipped_counts = {
        "assets": 0,
        "projects": 0,
        "learningEntries": 0,
        "sections": 0,
        "sectionEntries": 0,
        "settings": 0,
        "resume": 0,
    }

    # Validate all assets upfront before any DB or storage mutation.
    decoded_assets: list[tuple[str, str | None, str, str, str, bytes]] = []
    seen_asset_ids: set[str] = set()
    for asset_item in backup.assets:
        if asset_item.id in seen_asset_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate asset ID '{asset_item.id}' in backup.",
            )
        seen_asset_ids.add(asset_item.id)
        raw_bytes = _decode_backup_asset_bytes(asset_item.data, asset_item.id)
        validate_asset_bytes(role=asset_item.role, mime_type=asset_item.type, data=raw_bytes)
        decoded_assets.append(
            (asset_item.id, asset_item.ownerId, asset_item.role, asset_item.name, asset_item.type, raw_bytes)
        )

    asset_urls: dict[str, str] = {}
    uploaded_assets_count = 0
    verified_assets_count = 0
    failed_verification_ids: list[str] = []

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()

    # 1. Assets
    for asset_id, owner_id, role, filename, mime_type, raw_bytes in decoded_assets:
        existing_asset = db.get(Asset, asset_id)
        if existing_asset is not None and conflict_strategy == "skip":
            skipped_counts["assets"] += 1
            asset_urls[asset_id] = existing_asset.public_url
            if not dry_run:
                if storage.verify_object_exists(
                    storage_key=existing_asset.storage_key, public_url=existing_asset.public_url
                ):
                    verified_assets_count += 1
                else:
                    failed_verification_ids.append(asset_id)
            continue

        storage_key = build_storage_key(role, asset_id, filename)
        if dry_run:
            asset_urls[asset_id] = storage.get_public_url(storage_key)
            if existing_asset is None:
                imported_counts["assets"] += 1
            else:
                updated_counts["assets"] += 1
            continue

        stored = storage.upload_bytes(storage_key=storage_key, data=raw_bytes, content_type=mime_type)
        uploaded_assets_count += 1
        asset_urls[asset_id] = stored.public_url

        if existing_asset is None:
            db.add(
                Asset(
                    id=asset_id,
                    owner_id=owner_id,
                    role=role,
                    filename=filename,
                    mime_type=mime_type,
                    size_bytes=stored.size_bytes,
                    storage_key=stored.storage_key,
                    public_url=stored.public_url,
                    sha256=stored.sha256,
                    created_at=now_dt,
                    updated_at=now_dt,
                )
            )
            imported_counts["assets"] += 1
        else:
            if existing_asset.storage_key != stored.storage_key:
                storage.delete_object(existing_asset.storage_key)
            existing_asset.owner_id = owner_id
            existing_asset.role = role
            existing_asset.filename = filename
            existing_asset.mime_type = mime_type
            existing_asset.size_bytes = stored.size_bytes
            existing_asset.storage_key = stored.storage_key
            existing_asset.public_url = stored.public_url
            existing_asset.sha256 = stored.sha256
            existing_asset.updated_at = now_dt
            updated_counts["assets"] += 1

        if storage.verify_object_exists(storage_key=stored.storage_key, public_url=stored.public_url):
            verified_assets_count += 1
        else:
            failed_verification_ids.append(asset_id)

    # 2. Projects
    for index, proj in enumerate(backup.projects):
        proj_id = str(proj.get("id") or "").strip()
        if not proj_id:
            continue
        existing = db.get(Project, proj_id)
        if existing is not None and conflict_strategy == "skip":
            skipped_counts["projects"] += 1
            continue
        if dry_run:
            if existing is None:
                imported_counts["projects"] += 1
            else:
                updated_counts["projects"] += 1
            continue

        if existing is None:
            existing = Project(id=proj_id, created_at=str(proj.get("createdAt") or now_iso))
            db.add(existing)
            imported_counts["projects"] += 1
        else:
            updated_counts["projects"] += 1

        existing.title = str(proj.get("title") or "").strip()
        existing.status = str(proj.get("status") or "")
        existing.published = bool(proj.get("published", False))
        existing.featured = bool(proj.get("featured", False))
        existing.display_order = int(proj.get("displayOrder", index))
        existing.categories = list(proj.get("categories") or [])
        existing.short_description = str(proj.get("shortDescription") or "")
        existing.overview = str(proj.get("overview") or "")
        existing.start_date = str(proj.get("startDate") or "")
        existing.completion_date = str(proj.get("completionDate") or "")
        existing.technologies = dict(proj.get("technologies") or {})
        existing.details = dict(proj.get("details") or {})
        existing.links = dict(proj.get("links") or {})
        existing.media = dict(proj.get("media") or {"thumbnailAssetId": None, "screenshotAssetIds": []})
        existing.updated_at = str(proj.get("updatedAt") or now_iso)

    # 3. Learning entries
    for index, entry in enumerate(backup.learningEntries):
        entry_id = str(entry.get("id") or "").strip()
        if not entry_id:
            continue
        existing = db.get(LearningEntry, entry_id)
        if existing is not None and conflict_strategy == "skip":
            skipped_counts["learningEntries"] += 1
            continue
        if dry_run:
            if existing is None:
                imported_counts["learningEntries"] += 1
            else:
                updated_counts["learningEntries"] += 1
            continue

        if existing is None:
            existing = LearningEntry(id=entry_id, created_at=str(entry.get("createdAt") or now_iso))
            db.add(existing)
            imported_counts["learningEntries"] += 1
        else:
            updated_counts["learningEntries"] += 1

        known = {
            "id", "topic", "category", "date", "status", "published", "displayOrder",
            "technologies", "codeUrl", "codeExamples", "createdAt", "updatedAt",
        }
        existing.topic = str(entry.get("topic") or "").strip()
        existing.category = str(entry.get("category") or "Uncategorized")
        existing.date = str(entry.get("date") or "")
        existing.status = str(entry.get("status") or "Started")
        existing.published = bool(entry.get("published", True))
        existing.display_order = int(entry.get("displayOrder", index))
        existing.technologies = list(entry.get("technologies") or [])
        existing.code_url = str(entry.get("codeUrl") or "")
        existing.code_examples = str(entry.get("codeExamples") or "")
        existing.extra_data = {k: v for k, v in entry.items() if k not in known}
        existing.updated_at = str(entry.get("updatedAt") or now_iso)

    # 4. Sections
    for index, sec in enumerate(backup.sections):
        sec_id = str(sec.get("id") or "").strip()
        if not sec_id:
            continue
        existing = db.get(Section, sec_id)
        if existing is not None and conflict_strategy == "skip":
            skipped_counts["sections"] += 1
            continue
        if dry_run:
            if existing is None:
                imported_counts["sections"] += 1
            else:
                updated_counts["sections"] += 1
            continue

        if existing is None:
            existing = Section(id=sec_id, created_at=str(sec.get("createdAt") or now_iso))
            db.add(existing)
            imported_counts["sections"] += 1
        else:
            updated_counts["sections"] += 1

        known = {
            "id", "sectionKind", "title", "description", "heading", "introduction",
            "type", "icon", "coverAssetId", "displayOrder", "published", "createdAt", "updatedAt",
        }
        existing.section_kind = str(sec.get("sectionKind") or "custom")
        existing.title = str(sec.get("title") or "").strip()
        existing.description = str(sec.get("description") or "")
        existing.heading = str(sec.get("heading") or "")
        existing.introduction = str(sec.get("introduction") or "")
        existing.type = str(sec.get("type") or "Custom")
        existing.icon = str(sec.get("icon") or "")
        existing.cover_asset_id = sec.get("coverAssetId") or None
        existing.display_order = int(sec.get("displayOrder", index))
        existing.published = bool(sec.get("published", False))
        existing.extra_data = {k: v for k, v in sec.items() if k not in known}
        existing.updated_at = str(sec.get("updatedAt") or now_iso)

    # 5. Section entries
    for index, entry in enumerate(backup.sectionEntries):
        entry_id = str(entry.get("id") or "").strip()
        if not entry_id:
            continue
        existing = db.get(SectionEntry, entry_id)
        if existing is not None and conflict_strategy == "skip":
            skipped_counts["sectionEntries"] += 1
            continue
        if dry_run:
            if existing is None:
                imported_counts["sectionEntries"] += 1
            else:
                updated_counts["sectionEntries"] += 1
            continue

        if existing is None:
            existing = SectionEntry(id=entry_id, created_at=str(entry.get("createdAt") or now_iso))
            db.add(existing)
            imported_counts["sectionEntries"] += 1
        else:
            updated_counts["sectionEntries"] += 1

        existing.section_id = str(entry.get("sectionId") or "")
        existing.title = str(entry.get("title") or "").strip()
        existing.short_description = str(entry.get("shortDescription") or "")
        existing.full_description = str(entry.get("fullDescription") or "")
        existing.tags = list(entry.get("tags") or [])
        existing.external_links = list(entry.get("externalLinks") or [])
        existing.details = dict(entry.get("details") or {})
        existing.cover_asset_id = entry.get("coverAssetId") or None
        existing.image_asset_id = entry.get("imageAssetId") or None
        existing.thumbnail_asset_id = entry.get("thumbnailAssetId") or None
        existing.pdf_asset_id = entry.get("pdfAssetId") or None
        existing.supplementary_asset_ids = list(entry.get("supplementaryAssetIds") or [])
        existing.display_order = int(entry.get("displayOrder", index))
        existing.published = bool(entry.get("published", False))
        existing.updated_at = str(entry.get("updatedAt") or now_iso)

    # 6. Settings (including profilePhotoAssetId & contactPhotoAssetId + all image dimensions/positions)
    if backup.settings is not None:
        settings_payload = dict(backup.settings)
        profile_photo_id = backup.profilePhotoId or settings_payload.get("profilePhotoAssetId") or None
        contact_photo_id = settings_payload.get("contactPhotoAssetId") or None
        if profile_photo_id:
            settings_payload["profilePhotoAssetId"] = profile_photo_id
        if contact_photo_id:
            settings_payload["contactPhotoAssetId"] = contact_photo_id

        existing_settings = db.get(PortfolioSettings, "portfolio")
        if existing_settings is not None and conflict_strategy == "skip":
            skipped_counts["settings"] += 1
        elif dry_run:
            if existing_settings is None:
                imported_counts["settings"] += 1
            else:
                updated_counts["settings"] += 1
        else:
            if existing_settings is None:
                existing_settings = PortfolioSettings(
                    id="portfolio",
                    created_at=str(settings_payload.get("createdAt") or now_iso),
                    data={},
                )
                db.add(existing_settings)
                imported_counts["settings"] += 1
            else:
                updated_counts["settings"] += 1

            existing_settings.data = settings_payload
            existing_settings.profile_photo_asset_id = profile_photo_id
            existing_settings.contact_photo_asset_id = contact_photo_id
            existing_settings.updated_at = str(settings_payload.get("updatedAt") or now_iso)

    # 7. Resume metadata
    if backup.resume is not None:
        resume = backup.resume
        existing_resume = db.get(ResumeMetadata, "resume-pdf")
        if existing_resume is not None and conflict_strategy == "skip":
            skipped_counts["resume"] += 1
        elif dry_run:
            if existing_resume is None:
                imported_counts["resume"] += 1
            else:
                updated_counts["resume"] += 1
        else:
            resume_asset_id = str(resume.get("assetId") or "")
            if resume_asset_id not in seen_asset_ids and db.get(Asset, resume_asset_id) is None:
                warnings.append(f"Resume references missing asset ID '{resume_asset_id}'; skipped resume.")
            else:
                if existing_resume is None:
                    existing_resume = ResumeMetadata(
                        id="resume-pdf",
                        asset_id=resume_asset_id,
                        filename=str(resume.get("filename") or "resume.pdf"),
                        mime_type="application/pdf",
                        size_bytes=int(resume.get("size") or 1),
                        uploaded_at=str(resume.get("uploadedAt") or now_iso),
                        updated_at=str(resume.get("updatedAt") or now_iso),
                    )
                    db.add(existing_resume)
                    imported_counts["resume"] += 1
                else:
                    existing_resume.asset_id = resume_asset_id
                    existing_resume.filename = str(resume.get("filename") or "resume.pdf")
                    existing_resume.mime_type = "application/pdf"
                    existing_resume.size_bytes = int(resume.get("size") or 1)
                    existing_resume.uploaded_at = str(resume.get("uploadedAt") or now_iso)
                    existing_resume.updated_at = str(resume.get("updatedAt") or now_iso)
                    updated_counts["resume"] += 1

    if not dry_run:
        db.commit()
        invalidate_public_bundle_cache()

    return MigrationReport(
        dryRun=dry_run,
        conflictStrategy=conflict_strategy,
        importedCounts=imported_counts,
        updatedCounts=updated_counts,
        skippedDuplicateCounts=skipped_counts,
        uploadedAssetsCount=uploaded_assets_count,
        verifiedAssetsCount=verified_assets_count,
        failedVerificationAssetIds=failed_verification_ids,
        warnings=warnings,
        assetUrls=asset_urls,
    )
