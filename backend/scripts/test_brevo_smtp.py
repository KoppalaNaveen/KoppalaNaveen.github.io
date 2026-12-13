"""Real Brevo SMTP connectivity and email delivery verification script.

Reads SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL, SMTP_FROM_NAME
from environment variables / .env and dispatches a real test email.

Usage (from backend/):
    python -m scripts.test_brevo_smtp --to recipient@example.com
"""
import argparse

from app.config import get_settings
from app.services.email_brevo import BrevoSmtpEmailSender


def main() -> None:
    parser = argparse.ArgumentParser(description="Test real Brevo SMTP delivery.")
    parser.add_argument("--to", required=True, help="Recipient email address")
    args = parser.parse_args()

    settings = get_settings()
    if not settings.smtp_configured:
        raise SystemExit(
            "Brevo SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USERNAME, "
            "SMTP_PASSWORD, SMTP_FROM_EMAIL, and SMTP_FROM_NAME in backend/.env first."
        )

    sender = BrevoSmtpEmailSender(settings)
    sender.send_otp_email(
        to_email=args.to.strip(),
        otp_code="000000",
        expires_minutes=settings.otp_expire_minutes,
    )
    print(f"Test Brevo SMTP email sent successfully to {args.to.strip()} via {settings.smtp_host}:{settings.smtp_port}.")


if __name__ == "__main__":
    main()
