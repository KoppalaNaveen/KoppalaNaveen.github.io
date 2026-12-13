"""Create the single centralized portfolio administrator account.

Usage (from backend/):
    python -m scripts.create_admin --email you@example.com
"""
import argparse
from datetime import datetime, timezone
import getpass
import uuid

from sqlalchemy import select

from app.config import get_settings
from app.database import get_session_factory, init_database
from app.models.auth import AdminUser
from app.security.password import hash_password


def main() -> None:
    parser = argparse.ArgumentParser(description="Create the centralized portfolio admin user.")
    parser.add_argument("--email", required=True, help="Admin email address")
    args = parser.parse_args()

    email = args.email.strip().lower()
    if "@" not in email:
        raise SystemExit("Provide a valid email address.")

    password = getpass.getpass("Admin password (min 12 chars): ")
    confirm = getpass.getpass("Confirm admin password: ")
    if len(password) < 12:
        raise SystemExit("Password must be at least 12 characters.")
    if password != confirm:
        raise SystemExit("Passwords do not match.")

    settings = get_settings()
    init_database(settings)
    session_factory = get_session_factory()

    with session_factory() as db:
        existing_count = len(list(db.scalars(select(AdminUser))))
        if existing_count > 0:
            raise SystemExit(
                "An admin account already exists in the database. "
                "Use Forgot Password in Admin Dashboard to change the password."
            )

        now = datetime.now(timezone.utc)
        admin = AdminUser(
            id=str(uuid.uuid4()),
            email=email,
            password_hash=hash_password(password),
            role="admin",
            token_version=1,
            created_at=now,
            updated_at=now,
        )
        db.add(admin)
        db.commit()
        print(f"Created admin account for {email} (id={admin.id}).")


if __name__ == "__main__":
    main()
