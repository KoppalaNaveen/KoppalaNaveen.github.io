"""Non-destructive backfill script to generate optimized WebP display variants for existing Storage images."""

from __future__ import annotations

import argparse
from contextlib import nullcontext
from datetime import datetime, timezone
from pathlib import Path
import sys
from typing import Optional

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings
from app.database import get_session_factory
from app.models.portfolio import Asset, PortfolioSettings
from app.services.portfolio_service import _create_optimized_webp_variant, invalidate_public_bundle_cache
from app.services.storage import PDF_ROLES, StorageProvider, build_storage_key, get_storage_provider


def backfill_optimized_variants(
    *,
    dry_run: bool = True,
    db: Optional[Session] = None,
    storage: Optional[StorageProvider] = None,
    http_client: Optional[httpx.Client] = None,
) -> dict[str, int]:
    """Generates missing WebP display variants without mutating originals or orphaned profile refs."""
    settings = get_settings()
    resolved_storage = storage or get_storage_provider(settings)
    owns_db = db is None
    resolved_db = db or get_session_factory()()
    created = 0
    skipped = 0

    try:
        settings_row = resolved_db.get(PortfolioSettings, "portfolio")
        if settings_row is None:
            settings_row = PortfolioSettings(id="portfolio", created_at=datetime.now(timezone.utc).isoformat(), data={})
            if not dry_run:
                resolved_db.add(settings_row)

        next_data = dict(settings_row.data or {})
        variants = dict(next_data.get("optimizedImageVariants") or {})
        active_profile_id = settings_row.profile_photo_asset_id
        assets = list(resolved_db.scalars(select(Asset)))

        client_cm = (
            nullcontext(http_client)
            if http_client is not None
            else httpx.Client(timeout=20.0, follow_redirects=True)
        )
        with client_cm as http:
            for asset in assets:
                if asset.role in PDF_ROLES or asset.id in variants:
                    skipped += 1
                    continue
                if not asset.public_url:
                    skipped += 1
                    continue
                resp = http.get(asset.public_url)
                if resp.status_code != 200 or not resp.content:
                    skipped += 1
                    continue
                variant_bytes = _create_optimized_webp_variant(resp.content, role=asset.role)
                if variant_bytes is None:
                    skipped += 1
                    continue
                variant_key = build_storage_key(asset.role, asset.id, "display.webp")
                if not dry_run:
                    stored = resolved_storage.upload_bytes(
                        storage_key=variant_key,
                        data=variant_bytes,
                        content_type="image/webp",
                    )
                    variants[asset.id] = {"url": stored.public_url, "key": stored.storage_key}
                    if active_profile_id and asset.id == active_profile_id:
                        next_data["profilePhotoOptimizedAssetId"] = asset.id
                        next_data["profilePhotoOptimizedUrl"] = stored.public_url
                        next_data["profilePhotoOptimizedKey"] = stored.storage_key
                created += 1

        if not dry_run and created > 0:
            next_data["optimizedImageVariants"] = variants
            next_data["updatedAt"] = datetime.now(timezone.utc).isoformat()
            settings_row.data = next_data
            settings_row.updated_at = next_data["updatedAt"]
            resolved_db.commit()
            invalidate_public_bundle_cache()
    finally:
        if owns_db:
            resolved_db.close()

    return {"created": created, "skipped": skipped, "dry_run": int(dry_run)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Non-destructive backfill for optimized WebP image variants.")
    parser.add_argument("--apply", action="store_true", help="Write optimized variants to Storage and settings.")
    args = parser.parse_args()
    summary = backfill_optimized_variants(dry_run=not args.apply)
    print(summary)
