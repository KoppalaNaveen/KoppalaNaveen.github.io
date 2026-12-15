from datetime import datetime, timezone
import hashlib
import io
import json
import re
import threading
import time
from typing import Any, Optional

from fastapi import BackgroundTasks, HTTPException, status
from PIL import Image, ImageOps
from sqlalchemy import select, text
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
from app.services.storage import PDF_ROLES, StorageProvider, build_storage_key, validate_asset_bytes

DEFAULT_BUILTIN_SECTION_ORDER: tuple[str, ...] = (
    "hero",
    "about",
    "skills",
    "services",
    "projects",
    "research",
    "learning",
    "experience",
    "education",
    "resume",
    "contact",
    "footer",
)
ALLOWED_BUILTIN_SECTION_IDS = set(DEFAULT_BUILTIN_SECTION_ORDER)


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_builtin_section_order(
    raw_order: Any,
    archived_keys: Optional[list[str]] = None,
) -> list[str]:
    archived_builtin = {
        key[len("builtin:") :]
        for key in (archived_keys or [])
        if isinstance(key, str) and key.startswith("builtin:")
    }
    seen: set[str] = set()
    ordered_valid: list[str] = []
    if isinstance(raw_order, list):
        for item in raw_order:
            if isinstance(item, str) and item in ALLOWED_BUILTIN_SECTION_IDS and item not in seen:
                seen.add(item)
                ordered_valid.append(item)
    for item in DEFAULT_BUILTIN_SECTION_ORDER:
        if item not in seen:
            seen.add(item)
            ordered_valid.append(item)

    active = [item for item in ordered_valid if item not in archived_builtin]
    archived = [item for item in ordered_valid if item in archived_builtin]
    return [*active, *archived]


RESEARCH_TITLE_RE = re.compile(r"\b(research|publication|publications)\b", re.IGNORECASE)
RESEARCH_SECTION_TYPES = {"research", "publication"}


def is_research_section_record(sec: Any) -> bool:
    if sec is None:
        return False
    sec_type = (sec.get("type") if isinstance(sec, dict) else sec.type) or ""
    sec_title = (sec.get("title") if isinstance(sec, dict) else sec.title) or ""
    if str(sec_type).strip().lower() in RESEARCH_SECTION_TYPES:
        return True
    return bool(RESEARCH_TITLE_RE.search(str(sec_title).strip()))


def is_custom_section_record(sec: Any) -> bool:
    if sec is None or is_research_section_record(sec):
        return False
    sec_kind = (sec.get("sectionKind") if isinstance(sec, dict) else sec.section_kind) or "custom"
    return sec_kind == "custom"


def normalize_global_section_order(
    raw_section_order: Any,
    raw_builtin_order: Any,
    custom_sections: list[dict[str, Any]] | list[Section],
    archived_keys: Optional[list[str]] = None,
) -> dict[str, list[str]]:
    """Computes one canonical global ordering across built-in and custom sections."""
    archived_set = {k for k in (archived_keys or []) if isinstance(k, str)}

    def _sec_id(sec: Any) -> str:
        return sec["id"] if isinstance(sec, dict) else sec.id

    def _sec_order(sec: Any) -> int:
        val = sec.get("displayOrder") if isinstance(sec, dict) else sec.display_order
        return int(val) if isinstance(val, int) else 0

    def _sec_title(sec: Any) -> str:
        val = sec.get("title") if isinstance(sec, dict) else sec.title
        return str(val or "")

    sorted_custom = sorted(
        [s for s in custom_sections if is_custom_section_record(s)],
        key=lambda s: (_sec_order(s), _sec_title(s)),
    )
    custom_ids = [_sec_id(s) for s in sorted_custom]
    allowed_custom_keys = {f"custom:{cid}" for cid in custom_ids}
    allowed_builtin_keys = {f"builtin:{bid}" for bid in DEFAULT_BUILTIN_SECTION_ORDER}
    allowed_keys = allowed_builtin_keys | allowed_custom_keys

    builtin_seq = normalize_builtin_section_order(raw_builtin_order, archived_keys)
    ordered_valid: list[str] = []
    seen: set[str] = set()

    if isinstance(raw_section_order, list):
        for key in raw_section_order:
            if isinstance(key, str) and key in allowed_keys and key not in seen:
                seen.add(key)
                ordered_valid.append(key)

    if not ordered_valid:
        for bid in builtin_seq:
            bkey = f"builtin:{bid}"
            if bkey not in seen:
                seen.add(bkey)
                ordered_valid.append(bkey)
            if bid == "research":
                for cid in custom_ids:
                    ckey = f"custom:{cid}"
                    if ckey not in seen:
                        seen.add(ckey)
                        ordered_valid.append(ckey)
    else:
        for bid in builtin_seq:
            bkey = f"builtin:{bid}"
            if bkey not in seen:
                seen.add(bkey)
                ordered_valid.append(bkey)

    missing_custom = [f"custom:{cid}" for cid in custom_ids if f"custom:{cid}" not in seen]
    if missing_custom:
        insert_idx = len(ordered_valid)
        last_custom_idx = -1
        research_idx = -1
        for idx, key in enumerate(ordered_valid):
            if key in allowed_custom_keys and key not in archived_set:
                last_custom_idx = idx
            elif key == "builtin:research":
                research_idx = idx
        if last_custom_idx >= 0:
            insert_idx = last_custom_idx + 1
        elif research_idx >= 0:
            insert_idx = research_idx + 1
        ordered_valid[insert_idx:insert_idx] = missing_custom
        seen.update(missing_custom)

    active = [key for key in ordered_valid if key not in archived_set]
    archived = [key for key in ordered_valid if key in archived_set]
    all_keys = [*active, *archived]
    return {
        "active": active,
        "archived": archived,
        "all": all_keys,
        "builtIn": [key[len("builtin:") :] for key in all_keys if key.startswith("builtin:")],
        "custom": [key[len("custom:") :] for key in all_keys if key.startswith("custom:")],
    }


ROLE_OPTIMIZED_MAX_EDGE: dict[str, int] = {
    "profile-photo": 520,
    "contact-photo": 720,
    "thumbnail": 960,
    "research-cover-image": 960,
    "section-cover": 960,
    "section-entry-cover": 960,
    "section-entry-image": 960,
    "screenshot": 1280,
    "project-image": 1280,
}

PUBLIC_BUNDLE_CACHE_TTL_SECONDS = 30.0
_public_bundle_cache_lock = threading.Lock()
_public_bundle_cache_fill_lock = threading.Lock()
_public_bundle_cache: dict[str, tuple[str, bytes, float]] = {}
_public_bundle_cache_generation: int = 0


def _cache_key_for_db(db: Session) -> str:
    bind = db.get_bind()
    if bind is None:
        return "default"
    return f"{bind.dialect.name}:{id(bind)}"


def invalidate_public_bundle_cache() -> None:
    """Clears the cached serialized public portfolio bundle and bumps generation after any mutation."""
    global _public_bundle_cache_generation
    with _public_bundle_cache_lock:
        _public_bundle_cache_generation += 1
        _public_bundle_cache.clear()


def get_cached_public_portfolio_payload(db: Session) -> tuple[str, bytes]:
    """Returns `(etag, utf8_json_bytes)` for `/api/portfolio`, preventing stale-write races across mutations."""
    cache_key = _cache_key_for_db(db)
    now = time.monotonic()
    with _public_bundle_cache_lock:
        cached = _public_bundle_cache.get(cache_key)
        if cached is not None and now < cached[2]:
            return cached[0], cached[1]

    with _public_bundle_cache_fill_lock:
        now = time.monotonic()
        with _public_bundle_cache_lock:
            cached = _public_bundle_cache.get(cache_key)
            if cached is not None and now < cached[2]:
                return cached[0], cached[1]
            start_generation = _public_bundle_cache_generation

        bundle = get_portfolio_bundle(db, include_unpublished=False)
        model_payload = bundle.model_dump(mode="json")
        body_bytes = json.dumps(model_payload, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode("utf-8")
        etag = f'"{hashlib.sha256(body_bytes).hexdigest()[:24]}"'
        expires_at = time.monotonic() + PUBLIC_BUNDLE_CACHE_TTL_SECONDS
        with _public_bundle_cache_lock:
            # Never store a snapshot whose generation was invalidated while querying/serializing
            if _public_bundle_cache_generation == start_generation:
                _public_bundle_cache[cache_key] = (etag, body_bytes, expires_at)
        return etag, body_bytes


def _create_optimized_webp_variant(
    data: bytes,
    *,
    role: str = "profile-photo",
    max_edge: Optional[int] = None,
    quality: Optional[int] = None,
) -> Optional[bytes]:
    """Builds an optimized WebP display variant without modifying the original asset bytes."""
    if role in PDF_ROLES:
        return None
    target_edge = max_edge or ROLE_OPTIMIZED_MAX_EDGE.get(role, 960)
    target_quality = quality if quality is not None else (84 if role in ("profile-photo", "contact-photo") else 82)
    try:
        with Image.open(io.BytesIO(data)) as source:
            img = ImageOps.exif_transpose(source)
            is_webp = (source.format or "").upper() == "WEBP"
            width, height = img.size
            if is_webp and max(width, height) <= target_edge and len(data) <= 45 * 1024:
                return None

            if max(width, height) > target_edge:
                scale = target_edge / float(max(width, height))
                target_size = (max(1, round(width * scale)), max(1, round(height * scale)))
                img = img.resize(target_size, Image.Resampling.LANCZOS)

            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA" if "A" in img.getbands() else "RGB")

            out = io.BytesIO()
            img.save(out, format="WEBP", quality=target_quality, method=6)
            variant_bytes = out.getvalue()
            if not variant_bytes:
                return None
            # Never replace an already tiny file with a larger WebP encoding of the same dimensions
            if max(width, height) <= target_edge and len(variant_bytes) >= len(data):
                return None
            return variant_bytes
    except Exception:
        return None


def _create_profile_webp_variant(
    data: bytes,
    *,
    max_edge: int = 520,
    quality: int = 84,
) -> Optional[bytes]:
    return _create_optimized_webp_variant(data, role="profile-photo", max_edge=max_edge, quality=quality)


def _resolve_optimized_url_from_settings(
    asset_id: str,
    asset_role: str,
    settings_data: Optional[dict[str, Any]],
) -> Optional[str]:
    if not isinstance(settings_data, dict):
        return None
    variants = settings_data.get("optimizedImageVariants")
    if isinstance(variants, dict):
        entry = variants.get(asset_id)
        if isinstance(entry, dict):
            candidate = entry.get("url")
            if isinstance(candidate, str) and candidate.strip():
                return candidate.strip()
        elif isinstance(entry, str) and entry.strip():
            return entry.strip()
    if asset_role == "profile-photo" and settings_data.get("profilePhotoOptimizedAssetId") == asset_id:
        candidate = settings_data.get("profilePhotoOptimizedUrl")
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()
    return None


def serialize_asset(
    asset: Asset,
    *,
    db: Optional[Session] = None,
    optimized_url: Optional[str] = None,
) -> AssetOut:
    resolved_optimized = optimized_url
    if resolved_optimized is None and db is not None and asset.role not in PDF_ROLES:
        settings_row = db.get(PortfolioSettings, "portfolio")
        data = (settings_row.data or {}) if settings_row else {}
        resolved_optimized = _resolve_optimized_url_from_settings(asset.id, asset.role, data)

    return AssetOut(
        id=asset.id,
        ownerId=asset.owner_id,
        role=asset.role,
        name=asset.filename,
        type=asset.mime_type,
        size=asset.size_bytes,
        url=asset.public_url,
        optimizedUrl=resolved_optimized,
    )


def serialize_project(project: Project) -> dict[str, Any]:
    return {
        "id": project.id,
        "title": project.title,
        "categories": project.categories or [],
        "shortDescription": project.short_description,
        "overview": project.overview,
        "status": project.status,
        "startDate": project.start_date,
        "completionDate": project.completion_date,
        "technologies": project.technologies or {},
        "details": project.details or {},
        "links": project.links or {},
        "media": project.media or {"thumbnailAssetId": None, "screenshotAssetIds": []},
        "featured": bool(project.featured),
        "published": bool(project.published),
        "displayOrder": project.display_order,
        "createdAt": project.created_at,
        "updatedAt": project.updated_at,
    }


def serialize_learning(entry: LearningEntry) -> dict[str, Any]:
    return {
        **(entry.extra_data or {}),
        "id": entry.id,
        "topic": entry.topic,
        "category": entry.category,
        "date": entry.date,
        "status": entry.status,
        "published": bool(entry.published),
        "displayOrder": entry.display_order,
        "technologies": entry.technologies or [],
        "codeUrl": entry.code_url,
        "codeExamples": entry.code_examples,
        "createdAt": entry.created_at,
        "updatedAt": entry.updated_at,
    }


def serialize_section(section: Section) -> dict[str, Any]:
    effective_kind = "builtin" if is_research_section_record(section) else section.section_kind
    return {
        **(section.extra_data or {}),
        "id": section.id,
        "sectionKind": effective_kind,
        "title": section.title,
        "description": section.description,
        "heading": section.heading,
        "introduction": section.introduction,
        "type": section.type,
        "icon": section.icon,
        "coverAssetId": section.cover_asset_id,
        "displayOrder": section.display_order,
        "published": bool(section.published),
        "createdAt": section.created_at,
        "updatedAt": section.updated_at,
    }


def serialize_section_entry(entry: SectionEntry) -> dict[str, Any]:
    return {
        "id": entry.id,
        "sectionId": entry.section_id,
        "title": entry.title,
        "shortDescription": entry.short_description,
        "fullDescription": entry.full_description,
        "tags": entry.tags or [],
        "externalLinks": entry.external_links or [],
        "details": entry.details or {},
        "coverAssetId": entry.cover_asset_id,
        "imageAssetId": entry.image_asset_id,
        "thumbnailAssetId": entry.thumbnail_asset_id,
        "pdfAssetId": entry.pdf_asset_id,
        "supplementaryAssetIds": entry.supplementary_asset_ids or [],
        "displayOrder": entry.display_order,
        "published": bool(entry.published),
        "createdAt": entry.created_at,
        "updatedAt": entry.updated_at,
    }


def serialize_resume(resume: Optional[ResumeMetadata]) -> Optional[dict[str, Any]]:
    if resume is None:
        return None
    return {
        "assetId": resume.asset_id,
        "filename": resume.filename,
        "mimeType": resume.mime_type,
        "size": resume.size_bytes,
        "uploadedAt": resume.uploaded_at,
        "updatedAt": resume.updated_at,
    }


def _collect_asset_ids_from_bundle(
    projects: list[dict[str, Any]],
    sections: list[dict[str, Any]],
    section_entries: list[dict[str, Any]],
    settings_data: Optional[dict[str, Any]],
    resume: Optional[dict[str, Any]],
    profile_photo_id: Optional[str],
    contact_photo_id: Optional[str],
) -> set[str]:
    ids: set[str] = set()
    if profile_photo_id:
        ids.add(profile_photo_id)
    if contact_photo_id:
        ids.add(contact_photo_id)
    if settings_data:
        for key in ("profilePhotoAssetId", "contactPhotoAssetId"):
            val = settings_data.get(key)
            if isinstance(val, str) and val:
                ids.add(val)
    if resume and isinstance(resume.get("assetId"), str):
        ids.add(resume["assetId"])
    for proj in projects:
        media = proj.get("media") or {}
        thumb = media.get("thumbnailAssetId")
        if isinstance(thumb, str) and thumb:
            ids.add(thumb)
        for sid in media.get("screenshotAssetIds") or []:
            if isinstance(sid, str) and sid:
                ids.add(sid)
    for sec in sections:
        cid = sec.get("coverAssetId")
        if isinstance(cid, str) and cid:
            ids.add(cid)
    for entry in section_entries:
        for key in ("coverAssetId", "imageAssetId", "thumbnailAssetId", "pdfAssetId"):
            val = entry.get(key)
            if isinstance(val, str) and val:
                ids.add(val)
        for sid in entry.get("supplementaryAssetIds") or []:
            if isinstance(sid, str) and sid:
                ids.add(sid)
    return ids


def _get_postgres_bundle_raw(db: Session, *, include_unpublished: bool) -> dict[str, Any]:
    if include_unpublished:
        sql = text(
            """
            SELECT json_build_object(
              'projects', COALESCE((
                SELECT json_agg(json_build_object(
                  'id', p.id, 'title', p.title, 'categories', p.categories,
                  'shortDescription', p.short_description, 'overview', p.overview,
                  'status', p.status, 'startDate', p.start_date, 'completionDate', p.completion_date,
                  'technologies', p.technologies, 'details', p.details, 'links', p.links,
                  'media', p.media, 'featured', p.featured, 'published', p.published,
                  'displayOrder', p.display_order, 'createdAt', p.created_at, 'updatedAt', p.updated_at
                ) ORDER BY p.display_order ASC) FROM projects p
              ), '[]'::json),
              'learningEntries', COALESCE((
                SELECT json_agg(row_to_json(l.*) ORDER BY l.display_order ASC) FROM learning_entries l
              ), '[]'::json),
              'sections', COALESCE((
                SELECT json_agg(row_to_json(s.*) ORDER BY s.display_order ASC, s.title ASC) FROM sections s
              ), '[]'::json),
              'sectionEntries', COALESCE((
                SELECT json_agg(json_build_object(
                  'id', e.id, 'sectionId', e.section_id, 'title', e.title,
                  'shortDescription', e.short_description, 'fullDescription', e.full_description,
                  'tags', e.tags, 'externalLinks', e.external_links, 'details', e.details,
                  'coverAssetId', e.cover_asset_id, 'imageAssetId', e.image_asset_id,
                  'thumbnailAssetId', e.thumbnail_asset_id, 'pdfAssetId', e.pdf_asset_id,
                  'supplementaryAssetIds', e.supplementary_asset_ids, 'displayOrder', e.display_order,
                  'published', e.published, 'createdAt', e.created_at, 'updatedAt', e.updated_at
                ) ORDER BY e.display_order ASC) FROM section_entries e
              ), '[]'::json),
              'settingsRow', (
                SELECT json_build_object(
                  'data', ps.data,
                  'profilePhotoAssetId', ps.profile_photo_asset_id,
                  'contactPhotoAssetId', ps.contact_photo_asset_id
                ) FROM portfolio_settings ps WHERE ps.id = 'portfolio'
              ),
              'resumeRow', (
                SELECT json_build_object(
                  'assetId', rm.asset_id, 'filename', rm.filename, 'mimeType', rm.mime_type,
                  'size', rm.size_bytes, 'uploadedAt', rm.uploaded_at, 'updatedAt', rm.updated_at
                ) FROM resume_metadata rm WHERE rm.id = 'resume-pdf'
              ),
              'assets', COALESCE((
                SELECT json_agg(json_build_object(
                  'id', a.id, 'ownerId', a.owner_id, 'role', a.role,
                  'name', a.filename, 'type', a.mime_type, 'size', a.size_bytes, 'url', a.public_url
                )) FROM assets a
              ), '[]'::json)
            ) AS bundle
            """
        )
    else:
        sql = text(
            """
            SELECT json_build_object(
              'projects', COALESCE((
                SELECT json_agg(json_build_object(
                  'id', p.id, 'title', p.title, 'categories', p.categories,
                  'shortDescription', p.short_description, 'overview', p.overview,
                  'status', p.status, 'startDate', p.start_date, 'completionDate', p.completion_date,
                  'technologies', p.technologies, 'details', p.details, 'links', p.links,
                  'media', p.media, 'featured', p.featured, 'published', p.published,
                  'displayOrder', p.display_order, 'createdAt', p.created_at, 'updatedAt', p.updated_at
                ) ORDER BY p.display_order ASC) FROM projects p WHERE p.published IS TRUE
              ), '[]'::json),
              'learningEntries', COALESCE((
                SELECT json_agg(row_to_json(l.*) ORDER BY l.display_order ASC) FROM learning_entries l WHERE l.published IS TRUE
              ), '[]'::json),
              'sections', COALESCE((
                SELECT json_agg(row_to_json(s.*) ORDER BY s.display_order ASC, s.title ASC) FROM sections s WHERE s.published IS TRUE
              ), '[]'::json),
              'sectionEntries', COALESCE((
                SELECT json_agg(json_build_object(
                  'id', e.id, 'sectionId', e.section_id, 'title', e.title,
                  'shortDescription', e.short_description, 'fullDescription', e.full_description,
                  'tags', e.tags, 'externalLinks', e.external_links, 'details', e.details,
                  'coverAssetId', e.cover_asset_id, 'imageAssetId', e.image_asset_id,
                  'thumbnailAssetId', e.thumbnail_asset_id, 'pdfAssetId', e.pdf_asset_id,
                  'supplementaryAssetIds', e.supplementary_asset_ids, 'displayOrder', e.display_order,
                  'published', e.published, 'createdAt', e.created_at, 'updatedAt', e.updated_at
                ) ORDER BY e.display_order ASC) FROM section_entries e WHERE e.published IS TRUE
              ), '[]'::json),
              'settingsRow', (
                SELECT json_build_object(
                  'data', ps.data,
                  'profilePhotoAssetId', ps.profile_photo_asset_id,
                  'contactPhotoAssetId', ps.contact_photo_asset_id
                ) FROM portfolio_settings ps WHERE ps.id = 'portfolio'
              ),
              'resumeRow', (
                SELECT json_build_object(
                  'assetId', rm.asset_id, 'filename', rm.filename, 'mimeType', rm.mime_type,
                  'size', rm.size_bytes, 'uploadedAt', rm.uploaded_at, 'updatedAt', rm.updated_at
                ) FROM resume_metadata rm WHERE rm.id = 'resume-pdf'
              ),
              'assets', COALESCE((
                SELECT json_agg(json_build_object(
                  'id', a.id, 'ownerId', a.owner_id, 'role', a.role,
                  'name', a.filename, 'type', a.mime_type, 'size', a.size_bytes, 'url', a.public_url
                )) FROM assets a
              ), '[]'::json)
            ) AS bundle
            """
        )
    return db.execute(sql).scalar() or {}


def get_portfolio_bundle(db: Session, *, include_unpublished: bool) -> PortfolioBundleResponse:
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        raw = _get_postgres_bundle_raw(db, include_unpublished=include_unpublished)
        projects = list(raw.get("projects") or [])
        learning = [
            {
                **(row.get("extra_data") or {}),
                "id": row["id"],
                "topic": row["topic"],
                "category": row["category"],
                "date": row["date"],
                "status": row["status"],
                "published": bool(row["published"]),
                "displayOrder": row["display_order"],
                "technologies": row.get("technologies") or [],
                "codeUrl": row.get("code_url") or "",
                "codeExamples": row.get("code_examples") or "",
                "createdAt": row.get("created_at") or "",
                "updatedAt": row.get("updated_at") or "",
            }
            for row in (raw.get("learningEntries") or [])
        ]
        sections = [
            {
                **(row.get("extra_data") or {}),
                "id": row["id"],
                "sectionKind": "builtin" if is_research_section_record(row) else (row.get("section_kind") or "custom"),
                "title": row["title"],
                "description": row.get("description") or "",
                "heading": row.get("heading") or "",
                "introduction": row.get("introduction") or "",
                "type": row.get("type") or "Custom",
                "icon": row.get("icon") or "",
                "coverAssetId": row.get("cover_asset_id"),
                "displayOrder": row["display_order"],
                "published": bool(row["published"]),
                "createdAt": row.get("created_at") or "",
                "updatedAt": row.get("updated_at") or "",
            }
            for row in (raw.get("sections") or [])
        ]
        section_entries = list(raw.get("sectionEntries") or [])
        settings_row = raw.get("settingsRow")
        settings_data = dict(settings_row["data"]) if settings_row and settings_row.get("data") else None
        profile_photo_id = settings_row.get("profilePhotoAssetId") if settings_row else None
        contact_photo_id = settings_row.get("contactPhotoAssetId") if settings_row else None
        if settings_data is not None:
            if profile_photo_id:
                settings_data["profilePhotoAssetId"] = profile_photo_id
            if contact_photo_id:
                settings_data["contactPhotoAssetId"] = contact_photo_id
            global_order = normalize_global_section_order(
                settings_data.get("sectionOrder"),
                settings_data.get("builtInSectionOrder"),
                sections,
                settings_data.get("archivedPortfolioSections"),
            )
            settings_data["sectionOrder"] = global_order["all"]
            settings_data["builtInSectionOrder"] = global_order["builtIn"]
        if not include_unpublished:
            archived = set((settings_data or {}).get("archivedPortfolioSections") or [])
            published_section_ids = {
                sec["id"]
                for sec in sections
                if (
                    "builtin:research" not in archived
                    if is_research_section_record(sec)
                    else f"custom:{sec['id']}" not in archived
                )
            }
            sections = [sec for sec in sections if sec["id"] in published_section_ids]
            section_entries = [entry for entry in section_entries if entry["sectionId"] in published_section_ids]
        resume = raw.get("resumeRow")
        raw_assets = list(raw.get("assets") or [])
        if include_unpublished:
            assets_map = {
                item["id"]: AssetOut(
                    **item,
                    optimizedUrl=_resolve_optimized_url_from_settings(item["id"], item["role"], settings_data),
                )
                for item in raw_assets
            }
        else:
            referenced_ids = _collect_asset_ids_from_bundle(
                projects, sections, section_entries, settings_data, resume, profile_photo_id, contact_photo_id
            )
            assets_map = {
                item["id"]: AssetOut(
                    **item,
                    optimizedUrl=_resolve_optimized_url_from_settings(item["id"], item["role"], settings_data),
                )
                for item in raw_assets
                if item["id"] in referenced_ids
            }
        return PortfolioBundleResponse(
            projects=projects,
            learningEntries=learning,
            sections=sections,
            sectionEntries=section_entries,
            settings=settings_data,
            resume=resume,
            profilePhotoId=profile_photo_id,
            contactPhotoId=contact_photo_id,
            assets=assets_map,
        )

    proj_stmt = select(Project).order_by(Project.display_order.asc())
    learn_stmt = select(LearningEntry).order_by(LearningEntry.display_order.asc())
    sec_stmt = select(Section).order_by(Section.display_order.asc(), Section.title.asc())
    entry_stmt = select(SectionEntry).order_by(SectionEntry.display_order.asc())

    if not include_unpublished:
        proj_stmt = proj_stmt.where(Project.published.is_(True))
        learn_stmt = learn_stmt.where(LearningEntry.published.is_(True))
        sec_stmt = sec_stmt.where(Section.published.is_(True))
        entry_stmt = entry_stmt.where(SectionEntry.published.is_(True))

    projects_rows = list(db.scalars(proj_stmt))
    learning_rows = list(db.scalars(learn_stmt))
    section_rows = list(db.scalars(sec_stmt))
    entry_rows = list(db.scalars(entry_stmt))

    settings_row = db.get(PortfolioSettings, "portfolio")
    settings_data = dict(settings_row.data) if settings_row and settings_row.data else None
    profile_photo_id = settings_row.profile_photo_asset_id if settings_row else None
    contact_photo_id = settings_row.contact_photo_asset_id if settings_row else None
    if settings_data is not None:
        if profile_photo_id:
            settings_data["profilePhotoAssetId"] = profile_photo_id
        if contact_photo_id:
            settings_data["contactPhotoAssetId"] = contact_photo_id
        global_order = normalize_global_section_order(
            settings_data.get("sectionOrder"),
            settings_data.get("builtInSectionOrder"),
            section_rows,
            settings_data.get("archivedPortfolioSections"),
        )
        settings_data["sectionOrder"] = global_order["all"]
        settings_data["builtInSectionOrder"] = global_order["builtIn"]

    if not include_unpublished:
        archived = set((settings_data or {}).get("archivedPortfolioSections") or [])
        published_section_ids = {
            sec.id
            for sec in section_rows
            if (
                "builtin:research" not in archived
                if is_research_section_record(sec)
                else f"custom:{sec.id}" not in archived
            )
        }
        section_rows = [sec for sec in section_rows if sec.id in published_section_ids]
        entry_rows = [entry for entry in entry_rows if entry.section_id in published_section_ids]

    projects = [serialize_project(item) for item in projects_rows]
    learning = [serialize_learning(item) for item in learning_rows]
    sections = [serialize_section(item) for item in section_rows]
    section_entries = [serialize_section_entry(item) for item in entry_rows]
    resume_row = db.get(ResumeMetadata, "resume-pdf")
    resume = serialize_resume(resume_row)

    if include_unpublished:
        all_assets = list(db.scalars(select(Asset)))
    else:
        referenced_ids = _collect_asset_ids_from_bundle(
            projects, sections, section_entries, settings_data, resume, profile_photo_id, contact_photo_id
        )
        all_assets = list(db.scalars(select(Asset).where(Asset.id.in_(referenced_ids)))) if referenced_ids else []

    assets_map = {
        asset.id: serialize_asset(
            asset,
            optimized_url=_resolve_optimized_url_from_settings(asset.id, asset.role, settings_data),
        )
        for asset in all_assets
    }

    return PortfolioBundleResponse(
        projects=projects,
        learningEntries=learning,
        sections=sections,
        sectionEntries=section_entries,
        settings=settings_data,
        resume=resume,
        profilePhotoId=profile_photo_id,
        contactPhotoId=contact_photo_id,
        assets=assets_map,
    )


def upsert_project(db: Session, payload: ProjectPayload) -> dict[str, Any]:
    now = _iso_now()
    existing = db.get(Project, payload.id)
    if existing is None:
        existing = Project(id=payload.id, created_at=payload.createdAt or now)
        db.add(existing)

    existing.title = payload.title.strip()
    existing.status = payload.status.strip()
    existing.published = bool(payload.published)
    existing.featured = bool(payload.featured)
    existing.display_order = payload.displayOrder
    existing.categories = list(payload.categories)
    existing.short_description = payload.shortDescription
    existing.overview = payload.overview
    existing.start_date = payload.startDate
    existing.completion_date = payload.completionDate
    existing.technologies = payload.technologies
    existing.details = payload.details
    existing.links = payload.links
    existing.media = payload.media.model_dump()
    existing.updated_at = payload.updatedAt or now
    db.commit()
    invalidate_public_bundle_cache()
    return serialize_project(existing)


def _safe_delete_storage_object(storage: StorageProvider, storage_key: str) -> None:
    try:
        storage.delete_object(storage_key)
    except Exception:
        pass


def _enqueue_or_delete_storage_keys(
    storage: StorageProvider,
    keys_to_delete: list[str],
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    unique_keys = list(
        dict.fromkeys(
            key.strip()
            for key in keys_to_delete
            if isinstance(key, str) and key.strip()
        )
    )
    for key in unique_keys:
        if background_tasks is not None:
            background_tasks.add_task(_safe_delete_storage_object, storage, key)
        else:
            _safe_delete_storage_object(storage, key)


def _collect_variant_keys_and_prune_settings(
    db: Session,
    assets: list[Asset],
) -> list[str]:
    if not assets:
        return []
    settings_row = db.get(PortfolioSettings, "portfolio")
    if settings_row is None or not isinstance(settings_row.data, dict):
        return []
    next_data = dict(settings_row.data)
    variants = dict(next_data.get("optimizedImageVariants") or {})
    variant_keys_to_delete: list[str] = []
    changed = False
    for asset in assets:
        removed = variants.pop(asset.id, None)
        if removed is not None:
            changed = True
            opt_key = removed.get("key") if isinstance(removed, dict) else None
            if isinstance(opt_key, str) and opt_key.strip() and opt_key.strip() != asset.storage_key:
                variant_keys_to_delete.append(opt_key.strip())
    if changed:
        next_data["optimizedImageVariants"] = variants
        settings_row.data = next_data
        settings_row.updated_at = _iso_now()
    return variant_keys_to_delete


def delete_project(
    db: Session,
    storage: StorageProvider,
    project_id: str,
    *,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    owned_assets = list(db.scalars(select(Asset).where(Asset.owner_id == project_id)))
    keys_to_delete = _collect_variant_keys_and_prune_settings(db, owned_assets)
    for asset in owned_assets:
        keys_to_delete.append(asset.storage_key)
        db.delete(asset)
    db.delete(project)
    db.commit()
    invalidate_public_bundle_cache()
    _enqueue_or_delete_storage_keys(storage, keys_to_delete, background_tasks)


def upsert_learning_entry(db: Session, payload: LearningPayload) -> dict[str, Any]:
    now = _iso_now()
    existing = db.get(LearningEntry, payload.id)
    if existing is None:
        existing = LearningEntry(id=payload.id, created_at=payload.createdAt or now)
        db.add(existing)

    known_keys = {
        "id",
        "topic",
        "category",
        "date",
        "status",
        "published",
        "displayOrder",
        "technologies",
        "codeUrl",
        "codeExamples",
        "createdAt",
        "updatedAt",
    }
    raw = payload.model_dump()
    extra = {k: v for k, v in raw.items() if k not in known_keys}

    existing.topic = payload.topic.strip()
    existing.category = payload.category.strip() or "Uncategorized"
    existing.date = payload.date
    existing.status = payload.status
    existing.published = bool(payload.published)
    existing.display_order = payload.displayOrder
    existing.technologies = list(payload.technologies)
    existing.code_url = payload.codeUrl
    existing.code_examples = payload.codeExamples
    existing.extra_data = extra
    existing.updated_at = now
    db.commit()
    invalidate_public_bundle_cache()
    return serialize_learning(existing)


def delete_learning_entry(db: Session, entry_id: str) -> None:
    entry = db.get(LearningEntry, entry_id)
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Learning entry not found.")
    db.delete(entry)
    db.commit()
    invalidate_public_bundle_cache()


def upsert_section(db: Session, payload: SectionPayload) -> dict[str, Any]:
    now = _iso_now()
    existing = db.get(Section, payload.id)
    if existing is None:
        existing = Section(id=payload.id, created_at=payload.createdAt or now)
        db.add(existing)

    known_keys = {
        "id",
        "sectionKind",
        "title",
        "description",
        "heading",
        "introduction",
        "type",
        "icon",
        "coverAssetId",
        "displayOrder",
        "published",
        "createdAt",
        "updatedAt",
    }
    raw = payload.model_dump()
    extra = {k: v for k, v in raw.items() if k not in known_keys}

    existing.section_kind = (
        "builtin"
        if is_research_section_record({"type": payload.type, "title": payload.title})
        else (payload.sectionKind or "custom")
    )
    existing.title = payload.title.strip()
    existing.description = payload.description
    existing.heading = payload.heading
    existing.introduction = payload.introduction
    existing.type = payload.type
    existing.icon = payload.icon
    existing.cover_asset_id = payload.coverAssetId
    existing.display_order = payload.displayOrder
    existing.published = bool(payload.published)
    existing.extra_data = extra
    existing.updated_at = payload.updatedAt or now
    db.commit()
    invalidate_public_bundle_cache()
    return serialize_section(existing)


def delete_section(
    db: Session,
    storage: StorageProvider,
    section_id: str,
    *,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    section = db.get(Section, section_id)
    if section is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section not found.")

    entries = list(db.scalars(select(SectionEntry).where(SectionEntry.section_id == section_id)))
    owner_ids = [section_id, *[entry.id for entry in entries]]
    owned_assets = list(db.scalars(select(Asset).where(Asset.owner_id.in_(owner_ids))))
    keys_to_delete = _collect_variant_keys_and_prune_settings(db, owned_assets)
    for asset in owned_assets:
        keys_to_delete.append(asset.storage_key)
        db.delete(asset)
    db.delete(section)
    db.commit()
    invalidate_public_bundle_cache()
    _enqueue_or_delete_storage_keys(storage, keys_to_delete, background_tasks)


def update_sections_order(db: Session, payload: SectionOrderUpdateRequest) -> dict[str, Any]:
    """Atomically persists unified global section ordering across built-in and custom sections."""
    now = _iso_now()
    settings_row = db.get(PortfolioSettings, "portfolio")
    if settings_row is None:
        settings_row = PortfolioSettings(id="portfolio", created_at=now, data={})
        db.add(settings_row)

    next_data = dict(settings_row.data or {})
    next_data["id"] = "portfolio"
    archived_list = list(next_data.get("archivedPortfolioSections") or [])
    archived_custom = {
        key[len("custom:") :]
        for key in archived_list
        if isinstance(key, str) and key.startswith("custom:")
    }

    all_sections = list(db.scalars(select(Section).order_by(Section.display_order.asc(), Section.title.asc())))
    research_section_ids = {sec.id for sec in all_sections if is_research_section_record(sec)}
    custom_sections_by_id = {sec.id: sec for sec in all_sections if is_custom_section_record(sec)}

    for section_id in payload.builtInSectionOrder:
        if section_id not in ALLOWED_BUILTIN_SECTION_IDS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown built-in section ID: {section_id}",
            )
    for custom_id in payload.customSectionOrder:
        if custom_id not in custom_sections_by_id:
            if custom_id in research_section_ids:
                continue
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown custom section ID: {custom_id}",
            )

    raw_unified: list[str] = []
    if payload.sectionOrder:
        for key in payload.sectionOrder:
            if not isinstance(key, str):
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid section key.")
            if key.startswith("builtin:"):
                bid = key[len("builtin:") :]
                if bid not in ALLOWED_BUILTIN_SECTION_IDS:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Unknown built-in section ID: {bid}",
                    )
            elif key.startswith("custom:"):
                cid = key[len("custom:") :]
                if cid not in custom_sections_by_id:
                    if cid in research_section_ids:
                        continue
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Unknown custom section ID: {cid}",
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid section key format: {key}",
                )
            raw_unified.append(key)
    else:
        existing_global = list(next_data.get("sectionOrder") or [])
        if existing_global and not payload.customSectionOrder and payload.builtInSectionOrder:
            # Replace built-in slots in-place preserving existing relative custom positions
            b_iter = iter(payload.builtInSectionOrder)
            for key in existing_global:
                if isinstance(key, str) and key.startswith("builtin:"):
                    nxt = next(b_iter, None)
                    if nxt:
                        raw_unified.append(f"builtin:{nxt}")
                elif isinstance(key, str):
                    raw_unified.append(key)
            for rem in b_iter:
                raw_unified.append(f"builtin:{rem}")

    ordered_custom_source = list(all_sections)
    if payload.customSectionOrder:
        custom_rank = {cid: idx for idx, cid in enumerate(payload.customSectionOrder)}
        ordered_custom_source.sort(key=lambda s: (custom_rank.get(s.id, len(custom_rank) + s.display_order), s.title))

    global_order = normalize_global_section_order(
        raw_unified if raw_unified else None,
        payload.builtInSectionOrder or next_data.get("builtInSectionOrder"),
        ordered_custom_source,
        archived_list,
    )

    next_data["sectionOrder"] = global_order["all"]
    next_data["builtInSectionOrder"] = global_order["builtIn"]
    next_data["updatedAt"] = now
    settings_row.data = next_data
    settings_row.updated_at = now

    active_custom_ids = [
        key[len("custom:") :]
        for key in global_order["active"]
        if key.startswith("custom:") and key[len("custom:") :] not in archived_custom
    ]
    for index, custom_id in enumerate(active_custom_ids):
        sec = custom_sections_by_id.get(custom_id)
        if sec is not None:
            sec.display_order = index
            sec.updated_at = now

    archived_start = len(active_custom_ids)
    archived_offset = 0
    for sec in all_sections:
        if sec.id in custom_sections_by_id and sec.id in archived_custom:
            if sec.display_order < archived_start:
                sec.display_order = archived_start + archived_offset
                sec.updated_at = now
            archived_offset += 1

    db.commit()
    invalidate_public_bundle_cache()
    return {
        "sectionOrder": global_order["all"],
        "builtInSectionOrder": global_order["builtIn"],
        "customSectionOrder": active_custom_ids,
        "updatedAt": now,
    }


def upsert_section_entry(db: Session, payload: SectionEntryPayload) -> dict[str, Any]:
    parent_section = db.get(Section, payload.sectionId)
    if parent_section is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent section not found.")

    now = _iso_now()
    existing = db.get(SectionEntry, payload.id)
    if existing is None:
        existing = SectionEntry(id=payload.id, created_at=payload.createdAt or now)
        db.add(existing)

    existing.section_id = payload.sectionId
    existing.title = payload.title.strip()
    existing.short_description = payload.shortDescription
    existing.full_description = payload.fullDescription
    existing.tags = list(payload.tags)
    existing.external_links = list(payload.externalLinks)
    existing.details = dict(payload.details)
    existing.cover_asset_id = payload.coverAssetId
    existing.image_asset_id = payload.imageAssetId
    existing.thumbnail_asset_id = payload.thumbnailAssetId
    existing.pdf_asset_id = payload.pdfAssetId
    existing.supplementary_asset_ids = list(payload.supplementaryAssetIds)
    existing.display_order = payload.displayOrder
    existing.published = bool(payload.published)
    existing.updated_at = payload.updatedAt or now
    db.commit()
    invalidate_public_bundle_cache()
    return serialize_section_entry(existing)


def delete_section_entry(
    db: Session,
    storage: StorageProvider,
    entry_id: str,
    *,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    entry = db.get(SectionEntry, entry_id)
    if entry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section entry not found.")

    owned_assets = list(db.scalars(select(Asset).where(Asset.owner_id == entry_id)))
    keys_to_delete = _collect_variant_keys_and_prune_settings(db, owned_assets)
    for asset in owned_assets:
        keys_to_delete.append(asset.storage_key)
        db.delete(asset)
    db.delete(entry)
    db.commit()
    invalidate_public_bundle_cache()
    _enqueue_or_delete_storage_keys(storage, keys_to_delete, background_tasks)


def update_portfolio_settings(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    now = _iso_now()
    row = db.get(PortfolioSettings, "portfolio")
    if row is None:
        row = PortfolioSettings(id="portfolio", created_at=now, data={})
        db.add(row)

    prev_data = dict(row.data or {})
    merged = dict(payload)
    merged["id"] = "portfolio"
    merged["createdAt"] = row.created_at or now
    merged["updatedAt"] = now

    if "optimizedImageVariants" not in merged and isinstance(prev_data.get("optimizedImageVariants"), dict):
        merged["optimizedImageVariants"] = prev_data["optimizedImageVariants"]

    if (
        merged.get("profilePhotoAssetId")
        and merged.get("profilePhotoAssetId") == row.profile_photo_asset_id
    ):
        for opt_key in (
            "profilePhotoOptimizedUrl",
            "profilePhotoOptimizedKey",
            "profilePhotoOptimizedAssetId",
        ):
            if opt_key not in merged and opt_key in prev_data:
                merged[opt_key] = prev_data[opt_key]
    elif merged.get("profilePhotoAssetId") != row.profile_photo_asset_id:
        for opt_key in (
            "profilePhotoOptimizedUrl",
            "profilePhotoOptimizedKey",
            "profilePhotoOptimizedAssetId",
        ):
            merged.pop(opt_key, None)

    if "builtInSectionOrder" not in merged and "builtInSectionOrder" in prev_data:
        merged["builtInSectionOrder"] = prev_data["builtInSectionOrder"]
    if "sectionOrder" not in merged and "sectionOrder" in prev_data:
        merged["sectionOrder"] = prev_data["sectionOrder"]
    all_sections_for_settings = list(db.scalars(select(Section).order_by(Section.display_order.asc(), Section.title.asc())))
    global_order = normalize_global_section_order(
        merged.get("sectionOrder"),
        merged.get("builtInSectionOrder"),
        all_sections_for_settings,
        merged.get("archivedPortfolioSections"),
    )
    merged["sectionOrder"] = global_order["all"]
    merged["builtInSectionOrder"] = global_order["builtIn"]

    row.data = merged
    row.profile_photo_asset_id = merged.get("profilePhotoAssetId") or None
    row.contact_photo_asset_id = merged.get("contactPhotoAssetId") or None
    row.updated_at = now
    db.commit()
    invalidate_public_bundle_cache()
    return merged


def _generate_and_upload_variant(
    storage: StorageProvider,
    *,
    data: bytes,
    role: str,
    asset_id: str,
    storage_key: str,
    fallback_public_url: str,
    activate_setting: Optional[str],
) -> tuple[Optional[str], Optional[str]]:
    if role in PDF_ROLES:
        return None, None
    variant_bytes = _create_optimized_webp_variant(data, role=role)
    if variant_bytes is not None:
        variant_key = build_storage_key(role, asset_id, "display.webp")
        if variant_key != storage_key:
            stored_variant = storage.upload_bytes(
                storage_key=variant_key,
                data=variant_bytes,
                content_type="image/webp",
            )
            return stored_variant.public_url, stored_variant.storage_key
        return fallback_public_url, None
    if role == "profile-photo" and activate_setting == "profilePhotoAssetId":
        return fallback_public_url, None
    return None, None


def _persist_asset_variant_settings(
    db: Session,
    *,
    asset: Asset,
    now_iso: str,
    new_optimized_url: Optional[str],
    new_optimized_key: Optional[str],
    activate_setting: Optional[str],
) -> list[str]:
    """Updates optimizedImageVariants / active photo pointers and returns obsolete Storage keys."""
    settings_row = db.get(PortfolioSettings, "portfolio")
    if settings_row is None:
        settings_row = PortfolioSettings(id="portfolio", created_at=now_iso, data={})
        db.add(settings_row)

    next_data = dict(settings_row.data or {})
    next_data["id"] = "portfolio"
    next_data["updatedAt"] = now_iso
    variants_map = dict(next_data.get("optimizedImageVariants") or {})
    old_variant_entry = variants_map.get(asset.id)
    old_variant_key = old_variant_entry.get("key") if isinstance(old_variant_entry, dict) else None

    obsolete_keys: list[str] = []
    if new_optimized_url:
        variants_map[asset.id] = {
            "url": new_optimized_url,
            **({"key": new_optimized_key} if new_optimized_key else {}),
        }
        next_data["optimizedImageVariants"] = variants_map
    elif asset.role not in PDF_ROLES and asset.id in variants_map:
        variants_map.pop(asset.id, None)
        next_data["optimizedImageVariants"] = variants_map

    if isinstance(old_variant_key, str) and old_variant_key.strip():
        cleaned_old = old_variant_key.strip()
        if cleaned_old != new_optimized_key and cleaned_old != asset.storage_key:
            obsolete_keys.append(cleaned_old)

    if activate_setting in ("profilePhotoAssetId", "contactPhotoAssetId"):
        next_data[activate_setting] = asset.id
    if activate_setting == "profilePhotoAssetId":
        settings_row.profile_photo_asset_id = asset.id
        if new_optimized_url:
            next_data["profilePhotoOptimizedUrl"] = new_optimized_url
            next_data["profilePhotoOptimizedAssetId"] = asset.id
        else:
            next_data.pop("profilePhotoOptimizedUrl", None)
            next_data.pop("profilePhotoOptimizedAssetId", None)
        if new_optimized_key:
            next_data["profilePhotoOptimizedKey"] = new_optimized_key
        else:
            next_data.pop("profilePhotoOptimizedKey", None)
    elif activate_setting == "contactPhotoAssetId":
        settings_row.contact_photo_asset_id = asset.id

    settings_row.data = next_data
    settings_row.updated_at = now_iso
    return obsolete_keys


def upload_asset(
    db: Session,
    storage: StorageProvider,
    *,
    asset_id: str,
    owner_id: Optional[str],
    role: str,
    filename: str,
    mime_type: str,
    data: bytes,
    activate_setting: Optional[str] = None,
    background_tasks: Optional[BackgroundTasks] = None,
) -> tuple[AssetOut, Optional[str]]:
    validate_asset_bytes(role=role, mime_type=mime_type, data=data)
    incoming_sha256 = hashlib.sha256(data).hexdigest()
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    obsolete_keys: list[str] = []
    replaced_storage_key: Optional[str] = None
    is_image_asset = role not in PDF_ROLES

    settings_row = db.get(PortfolioSettings, "portfolio")
    previous_data = dict(settings_row.data or {}) if settings_row is not None else {}
    previous_asset_id: Optional[str] = None
    previous_optimized_key: Optional[str] = None
    if settings_row is not None and activate_setting in ("profilePhotoAssetId", "contactPhotoAssetId"):
        previous_asset_id = (
            settings_row.profile_photo_asset_id
            if activate_setting == "profilePhotoAssetId"
            else settings_row.contact_photo_asset_id
        )
        if activate_setting == "profilePhotoAssetId":
            candidate_key = previous_data.get("profilePhotoOptimizedKey")
            if isinstance(candidate_key, str) and candidate_key.strip():
                previous_optimized_key = candidate_key.strip()

    # Check identical SHA-256 against either currently active photo asset or same asset_id
    matching_asset: Optional[Asset] = None
    if previous_asset_id:
        prev_candidate = db.get(Asset, previous_asset_id)
        if prev_candidate is not None and prev_candidate.sha256 == incoming_sha256:
            matching_asset = prev_candidate
    if matching_asset is None:
        same_id_asset = db.get(Asset, asset_id)
        if same_id_asset is not None and same_id_asset.role == role and same_id_asset.sha256 == incoming_sha256:
            matching_asset = same_id_asset

    if matching_asset is not None:
        existing_opt_url = _resolve_optimized_url_from_settings(
            matching_asset.id, matching_asset.role, previous_data
        )
        variants_map = previous_data.get("optimizedImageVariants")
        has_variant_entry = isinstance(variants_map, dict) and matching_asset.id in variants_map
        if not is_image_asset or (existing_opt_url and (has_variant_entry or activate_setting == "profilePhotoAssetId")):
            return serialize_asset(matching_asset, optimized_url=existing_opt_url), None

        # Original bytes already stored; generate missing WebP display variant without re-uploading original
        new_opt_url, new_opt_key = _generate_and_upload_variant(
            storage,
            data=data,
            role=matching_asset.role,
            asset_id=matching_asset.id,
            storage_key=matching_asset.storage_key,
            fallback_public_url=matching_asset.public_url,
            activate_setting=activate_setting,
        )
        # Ensure variants map persists an entry even if fallback_public_url equals original (e.g. tiny WebP)
        persisted_url = new_opt_url or matching_asset.public_url
        backfill_obsolete = _persist_asset_variant_settings(
            db,
            asset=matching_asset,
            now_iso=now_iso,
            new_optimized_url=persisted_url,
            new_optimized_key=new_opt_key,
            activate_setting=activate_setting,
        )
        db.commit()
        invalidate_public_bundle_cache()
        _enqueue_or_delete_storage_keys(storage, backfill_obsolete, background_tasks)
        return serialize_asset(matching_asset, optimized_url=persisted_url), None

    storage_key = build_storage_key(role, asset_id, filename)
    stored = storage.upload_bytes(storage_key=storage_key, data=data, content_type=mime_type)

    new_optimized_url, new_optimized_key = _generate_and_upload_variant(
        storage,
        data=data,
        role=role,
        asset_id=asset_id,
        storage_key=storage_key,
        fallback_public_url=stored.public_url,
        activate_setting=activate_setting,
    )

    existing = db.get(Asset, asset_id)
    if existing is None:
        existing = Asset(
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
        db.add(existing)
    else:
        if existing.storage_key != stored.storage_key:
            replaced_storage_key = existing.storage_key
            obsolete_keys.append(existing.storage_key)
        existing.owner_id = owner_id
        existing.role = role
        existing.filename = filename
        existing.mime_type = mime_type
        existing.size_bytes = stored.size_bytes
        existing.storage_key = stored.storage_key
        existing.public_url = stored.public_url
        existing.sha256 = stored.sha256
        existing.updated_at = now_dt

    if is_image_asset or activate_setting in ("profilePhotoAssetId", "contactPhotoAssetId"):
        db.flush()
        variant_obsolete = _persist_asset_variant_settings(
            db,
            asset=existing,
            now_iso=now_iso,
            new_optimized_url=new_optimized_url,
            new_optimized_key=new_optimized_key,
            activate_setting=activate_setting,
        )
        obsolete_keys.extend(variant_obsolete)

        if previous_optimized_key and previous_optimized_key != new_optimized_key and previous_optimized_key != stored.storage_key:
            obsolete_keys.append(previous_optimized_key)

        if previous_asset_id and previous_asset_id != existing.id:
            settings_row_refreshed = db.get(PortfolioSettings, "portfolio")
            if settings_row_refreshed is not None and isinstance(settings_row_refreshed.data, dict):
                next_data = dict(settings_row_refreshed.data)
                variants_map = dict(next_data.get("optimizedImageVariants") or {})
                prev_entry = variants_map.pop(previous_asset_id, None)
                if prev_entry is not None:
                    next_data["optimizedImageVariants"] = variants_map
                    settings_row_refreshed.data = next_data
                    prev_entry_key = prev_entry.get("key") if isinstance(prev_entry, dict) else None
                    if isinstance(prev_entry_key, str) and prev_entry_key.strip():
                        cleaned_prev = prev_entry_key.strip()
                        if cleaned_prev != new_optimized_key and cleaned_prev != stored.storage_key:
                            obsolete_keys.append(cleaned_prev)
            old_asset = db.get(Asset, previous_asset_id)
            if old_asset is not None:
                if old_asset.storage_key != stored.storage_key:
                    replaced_storage_key = old_asset.storage_key
                    obsolete_keys.append(old_asset.storage_key)
                db.delete(old_asset)

    db.commit()
    invalidate_public_bundle_cache()
    _enqueue_or_delete_storage_keys(storage, obsolete_keys, background_tasks)
    return serialize_asset(existing, optimized_url=new_optimized_url), (None if background_tasks is not None else replaced_storage_key)


def delete_asset(
    db: Session,
    storage: StorageProvider,
    asset_id: str,
    *,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found.")

    resume = db.get(ResumeMetadata, "resume-pdf")
    if resume is not None and resume.asset_id == asset_id:
        db.delete(resume)

    keys_to_delete: list[str] = [asset.storage_key]
    settings_row = db.get(PortfolioSettings, "portfolio")
    if settings_row is not None:
        updated_data = dict(settings_row.data or {})
        changed = False
        if settings_row.profile_photo_asset_id == asset_id:
            settings_row.profile_photo_asset_id = None
            updated_data.pop("profilePhotoAssetId", None)
            opt_key = updated_data.pop("profilePhotoOptimizedKey", None)
            updated_data.pop("profilePhotoOptimizedUrl", None)
            updated_data.pop("profilePhotoOptimizedAssetId", None)
            if isinstance(opt_key, str) and opt_key.strip() and opt_key.strip() != asset.storage_key:
                keys_to_delete.append(opt_key.strip())
            changed = True
        variants = dict(updated_data.get("optimizedImageVariants") or {})
        removed_variant = variants.pop(asset_id, None)
        if removed_variant is not None:
            updated_data["optimizedImageVariants"] = variants
            variant_key = removed_variant.get("key") if isinstance(removed_variant, dict) else None
            if isinstance(variant_key, str) and variant_key.strip() and variant_key.strip() != asset.storage_key:
                keys_to_delete.append(variant_key.strip())
            changed = True
        if settings_row.contact_photo_asset_id == asset_id:
            settings_row.contact_photo_asset_id = None
            updated_data.pop("contactPhotoAssetId", None)
            changed = True
        if changed:
            settings_row.data = updated_data
            settings_row.updated_at = _iso_now()

    db.delete(asset)
    db.commit()
    invalidate_public_bundle_cache()
    _enqueue_or_delete_storage_keys(storage, keys_to_delete, background_tasks)


def activate_resume(db: Session, payload: ResumeMetadataPayload) -> dict[str, Any]:
    asset = db.get(Asset, payload.assetId)
    if asset is None or asset.role != "resume" or asset.mime_type != "application/pdf":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Referenced resume asset does not exist or is not a valid PDF.",
        )

    existing = db.get(ResumeMetadata, "resume-pdf")
    if existing is None:
        existing = ResumeMetadata(
            id="resume-pdf",
            asset_id=payload.assetId,
            filename=payload.filename,
            mime_type=payload.mimeType,
            size_bytes=payload.size,
            uploaded_at=payload.uploadedAt,
            updated_at=payload.updatedAt,
        )
        db.add(existing)
    else:
        existing.asset_id = payload.assetId
        existing.filename = payload.filename
        existing.mime_type = payload.mimeType
        existing.size_bytes = payload.size
        existing.uploaded_at = payload.uploadedAt
        existing.updated_at = payload.updatedAt

    db.commit()
    invalidate_public_bundle_cache()
    return serialize_resume(existing) or {}


def delete_resume(
    db: Session,
    storage: StorageProvider,
    *,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    existing = db.get(ResumeMetadata, "resume-pdf")
    if existing is None:
        return
    asset_id = existing.asset_id
    db.delete(existing)
    db.flush()
    keys_to_delete: list[str] = []
    asset = db.get(Asset, asset_id)
    if asset is not None and asset.role == "resume":
        keys_to_delete.append(asset.storage_key)
        db.delete(asset)
    db.commit()
    invalidate_public_bundle_cache()
    _enqueue_or_delete_storage_keys(storage, keys_to_delete, background_tasks)
