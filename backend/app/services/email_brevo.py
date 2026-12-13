from email.message import EmailMessage
from email.utils import formataddr
import logging
import smtplib
import ssl
from typing import Protocol

from app.config import Settings

logger = logging.getLogger(__name__)


class EmailSender(Protocol):
    def send_otp_email(self, *, to_email: str, otp_code: str, expires_minutes: int) -> None:
        """Deliver a one-time verification code to the recipient."""


class BrevoSmtpEmailSender:
    """Transactional email sender using Brevo SMTP relay (STARTTLS on port 587)."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def send_otp_email(self, *, to_email: str, otp_code: str, expires_minutes: int) -> None:
        if not self.settings.smtp_configured:
            raise RuntimeError("Brevo SMTP credentials are not configured.")

        message = EmailMessage()
        message["Subject"] = "Your Portfolio Admin Password Reset Code"
        message["From"] = formataddr((self.settings.smtp_from_name, self.settings.smtp_from_email))
        message["To"] = to_email

        plain_body = (
            "A password reset was requested for your Portfolio Admin account.\n\n"
            f"Your one-time verification code is: {otp_code}\n\n"
            f"This code expires in {expires_minutes} minutes and can only be used once.\n"
            "If you did not request a password reset, you can safely ignore this email.\n"
        )
        html_body = (
            '<div style="font-family: system-ui, -apple-system, sans-serif; color: #111827; max-width: 520px; line-height: 1.6;">'
            '<h2 style="margin-bottom: 12px;">Portfolio Admin Password Reset</h2>'
            "<p>A password reset was requested for your Portfolio Admin account.</p>"
            "<p>Use this single-use verification code to continue:</p>"
            f'<div style="margin: 18px 0; padding: 14px 18px; background: #f3f4f6; border-radius: 8px; '
            f'font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 6px; text-align: center;">'
            f"{otp_code}</div>"
            f"<p>This code expires in <strong>{expires_minutes} minutes</strong> and can only be used once.</p>"
            '<p style="font-size: 13px; color: #4b5563;">If you did not request this reset, you can safely ignore this email.</p>'
            "</div>"
        )

        message.set_content(plain_body)
        message.add_alternative(html_body, subtype="html")

        context = ssl.create_default_context()
        with smtplib.SMTP(self.settings.smtp_host, self.settings.smtp_port, timeout=15) as server:
            server.ehlo()
            server.starttls(context=context)
            server.ehlo()
            server.login(self.settings.smtp_username, self.settings.smtp_password)
            server.send_message(message)

        logger.info("Brevo SMTP password reset OTP dispatched.")


def get_email_sender(settings: Settings) -> EmailSender:
    return BrevoSmtpEmailSender(settings)
