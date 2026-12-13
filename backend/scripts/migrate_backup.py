"""Deliberate CLI workflow to validate, dry-run, or execute a Version-5 JSON backup migration.

Usage (from backend/):
    python -m scripts.migrate_backup --file ../koppala-portfolio-backup.json --dry-run
    python -m scripts.migrate_backup --file ../koppala-portfolio-backup.json --execute --conflict skip
"""
import argparse
import json
from pathlib import Path

from app.config import get_settings
from app.database import get_session_factory, init_database
from app.schemas.migration import BackupPayloadInput
from app.services.migration_service import run_backup_migration
from app.services.storage import get_storage_provider


def main() -> None:
    parser = argparse.ArgumentParser(description="Migrate Version-5 portfolio JSON backup to PostgreSQL & Storage.")
    parser.add_argument("--file", required=True, help="Path to exported koppala-portfolio-backup.json")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="Validate and report changes without writing")
    mode.add_argument("--execute", action="store_true", help="Perform migration into PostgreSQL and Supabase Storage")
    parser.add_argument("--conflict", choices=["skip", "overwrite"], default="skip")
    args = parser.parse_args()

    path = Path(args.file)
    if not path.is_file():
        raise SystemExit(f"Backup file not found: {path}")

    raw_json = json.loads(path.read_text(encoding="utf-8"))
    backup = BackupPayloadInput.model_validate(raw_json)

    settings = get_settings()
    init_database(settings)
    session_factory = get_session_factory()
    storage = get_storage_provider(settings)

    with session_factory() as db:
        report = run_backup_migration(
            db,
            storage,
            backup=backup,
            dry_run=bool(args.dry_run),
            conflict_strategy=args.conflict,
        )
    print(json.dumps(report.model_dump(), indent=2))


if __name__ == "__main__":
    main()
