from datetime import datetime, timedelta, timezone
import logging
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import Settings
from app.models.auth import AdminSession, AdminUser, PasswordResetOtp
from app.schemas.auth import (
    ALLOWED_SESSION_TIMEOUT_MINUTES,
    AdminUserOut,
    ChangePasswordResponse,
    SessionTimeoutUpdateResponse,
    TokenResponse,
    VerifyOtpResponse,
)
from app.security.jwt import create_access_token
from app.security.password import hash_otp, hash_password, verify_otp_hash, verify_password
from app.security.tokens import generate_opaque_token, generate_six_digit_otp, sha256_hex
from app.services.email_brevo import EmailSender

logger = logging.getLogger(__name__)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _issue_session_tokens(
    db: Session,
    user: AdminUser,
    settings: Settings,
    *,
    session_timeout_minutes: int | None = None,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> TokenResponse:
    now = _utcnow()
    session_id = str(uuid.uuid4())
    refresh_token = generate_opaque_token(32)
    if session_timeout_minutes is not None:
        if session_timeout_minutes not in ALLOWED_SESSION_TIMEOUT_MINUTES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported session timeout duration.",
            )
        expires_at = now + timedelta(minutes=session_timeout_minutes)
    else:
        expires_at = now + timedelta(days=settings.refresh_token_expire_days)

    session = AdminSession(
        id=session_id,
        user_id=user.id,
        refresh_token_hash=sha256_hex(refresh_token),
        expires_at=expires_at,
        revoked_at=None,
        user_agent=(user_agent or "")[:512] or None,
        ip_address=(ip_address or "")[:128] or None,
        created_at=now,
        last_used_at=now,
    )
    db.add(session)
    db.commit()

    access_minutes = (
        min(settings.access_token_expire_minutes, session_timeout_minutes)
        if session_timeout_minutes is not None
        else settings.access_token_expire_minutes
    )
    access_token, expires_in = create_access_token(
        user_id=user.id,
        email=user.email,
        role=user.role,
        session_id=session_id,
        token_version=user.token_version,
        secret_key=settings.jwt_secret_key,
        expires_minutes=access_minutes,
    )
    expires_at_iso = _as_utc(expires_at).isoformat()
    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=expires_in,
        session_expires_at=expires_at_iso,
        session_timeout_minutes=session_timeout_minutes,
        user=AdminUserOut(
            id=user.id,
            email=user.email,
            role=user.role,
            session_expires_at=expires_at_iso,
        ),
    )


def login_admin(
    db: Session,
    settings: Settings,
    *,
    email: str,
    password: str,
    session_timeout_minutes: int | None = None,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> TokenResponse:
    normalized_email = email.strip().lower()
    user = db.scalar(select(AdminUser).where(AdminUser.email == normalized_email))
    if user is None or not verify_password(password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator role required.",
        )
    return _issue_session_tokens(
        db,
        user,
        settings,
        session_timeout_minutes=session_timeout_minutes,
        user_agent=user_agent,
        ip_address=ip_address,
    )


def refresh_admin_session(
    db: Session,
    settings: Settings,
    *,
    refresh_token: str,
) -> TokenResponse:
    token_hash = sha256_hex(refresh_token.strip())
    session = db.scalar(select(AdminSession).where(AdminSession.refresh_token_hash == token_hash))
    now = _utcnow()
    if (
        session is None
        or session.revoked_at is not None
        or _as_utc(session.expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh session is invalid or expired.",
        )

    user = db.get(AdminUser, session.user_id)
    if user is None or user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is no longer active.",
        )

    # Rotate refresh token so stolen refresh tokens cannot be reused after refresh.
    # Preserve explicit custom session timeouts (shorter than default refresh lifetime).
    new_refresh = generate_opaque_token(32)
    session.refresh_token_hash = sha256_hex(new_refresh)
    session.last_used_at = now
    default_lifetime = timedelta(days=settings.refresh_token_expire_days)
    current_expires = _as_utc(session.expires_at)
    current_created = _as_utc(session.created_at)
    if (current_expires - current_created) >= (default_lifetime - timedelta(minutes=1)):
        session.expires_at = now + default_lifetime
    db.commit()

    expires_at_utc = _as_utc(session.expires_at)
    remaining_minutes = max(1, int((expires_at_utc - now).total_seconds() // 60) or 1)
    access_minutes = min(settings.access_token_expire_minutes, remaining_minutes)
    access_token, expires_in = create_access_token(
        user_id=user.id,
        email=user.email,
        role=user.role,
        session_id=session.id,
        token_version=user.token_version,
        secret_key=settings.jwt_secret_key,
        expires_minutes=access_minutes,
    )
    expires_at_iso = expires_at_utc.isoformat()
    return TokenResponse(
        access_token=access_token,
        refresh_token=new_refresh,
        expires_in=expires_in,
        session_expires_at=expires_at_iso,
        user=AdminUserOut(
            id=user.id,
            email=user.email,
            role=user.role,
            session_expires_at=expires_at_iso,
        ),
    )


def update_admin_session_timeout(
    db: Session,
    session: AdminSession,
    *,
    session_timeout_minutes: int,
) -> SessionTimeoutUpdateResponse:
    if session_timeout_minutes not in ALLOWED_SESSION_TIMEOUT_MINUTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported session timeout duration.",
        )
    now = _utcnow()
    new_expires_at = now + timedelta(minutes=session_timeout_minutes)
    session.expires_at = new_expires_at
    session.last_used_at = now
    db.commit()
    expires_at_iso = _as_utc(new_expires_at).isoformat()
    label = (
        f"{session_timeout_minutes // 60} hour"
        + ("" if session_timeout_minutes == 60 else "s")
        if session_timeout_minutes >= 60
        else f"{session_timeout_minutes} minutes"
    )
    return SessionTimeoutUpdateResponse(
        session_timeout_minutes=session_timeout_minutes,
        session_expires_at=expires_at_iso,
        message=f"Session timeout updated to {label}.",
    )


def change_admin_password(
    db: Session,
    settings: Settings,
    *,
    user: AdminUser,
    current_session: AdminSession,
    current_password: str,
    new_password: str,
) -> ChangePasswordResponse:
    if not verify_password(current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    if len(new_password) < 12:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be at least 12 characters long.",
        )
    if new_password == current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password.",
        )

    now = _utcnow()
    user.password_hash = hash_password(new_password)
    user.token_version += 1
    user.updated_at = now

    # Revoke every other active session across other devices/tabs.
    db.execute(
        update(AdminSession)
        .where(
            AdminSession.user_id == user.id,
            AdminSession.id != current_session.id,
            AdminSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )

    # Rotate the current session's refresh token and mint a fresh access token with the new token_version.
    new_refresh = generate_opaque_token(32)
    current_session.refresh_token_hash = sha256_hex(new_refresh)
    current_session.last_used_at = now
    db.commit()

    expires_at_utc = _as_utc(current_session.expires_at)
    remaining_minutes = max(1, int((expires_at_utc - now).total_seconds() // 60) or 1)
    access_minutes = min(settings.access_token_expire_minutes, remaining_minutes)
    access_token, expires_in = create_access_token(
        user_id=user.id,
        email=user.email,
        role=user.role,
        session_id=current_session.id,
        token_version=user.token_version,
        secret_key=settings.jwt_secret_key,
        expires_minutes=access_minutes,
    )
    expires_at_iso = expires_at_utc.isoformat()
    return ChangePasswordResponse(
        message="Password updated successfully. Other active sessions have been signed out.",
        access_token=access_token,
        refresh_token=new_refresh,
        expires_in=expires_in,
        session_expires_at=expires_at_iso,
        user=AdminUserOut(
            id=user.id,
            email=user.email,
            role=user.role,
            session_expires_at=expires_at_iso,
        ),
    )


def logout_admin_session(db: Session, session: AdminSession) -> None:
    if session.revoked_at is None:
        session.revoked_at = _utcnow()
        db.commit()


def request_password_reset_otp(
    db: Session,
    settings: Settings,
    email_sender: EmailSender,
    *,
    email: str,
    request_ip: str | None = None,
) -> str:
    generic_message = "If an account is registered for that email address, a 6-digit verification code has been sent."
    normalized_email = email.strip().lower()
    user = db.scalar(select(AdminUser).where(AdminUser.email == normalized_email))
    if user is None:
        return generic_message

    now = _utcnow()
    latest = db.scalar(
        select(PasswordResetOtp)
        .where(PasswordResetOtp.user_id == user.id)
        .order_by(PasswordResetOtp.created_at.desc())
        .limit(1)
    )
    if latest is not None:
        seconds_since_last = (now - _as_utc(latest.last_sent_at)).total_seconds()
        if seconds_since_last < settings.otp_resend_cooldown_seconds:
            # Silent cooldown respects anti-enumeration while preventing spam.
            return generic_message

    # Invalidate any previously unconsumed OTPs for this account.
    db.execute(
        update(PasswordResetOtp)
        .where(PasswordResetOtp.user_id == user.id, PasswordResetOtp.used_at.is_(None))
        .values(used_at=now)
    )

    otp_code = generate_six_digit_otp()
    otp_record = PasswordResetOtp(
        id=str(uuid.uuid4()),
        user_id=user.id,
        otp_hash=hash_otp(otp_code),
        attempts=0,
        max_attempts=settings.otp_max_verify_attempts,
        expires_at=now + timedelta(minutes=settings.otp_expire_minutes),
        last_sent_at=now,
        request_ip=(request_ip or "")[:128] or None,
        created_at=now,
    )
    db.add(otp_record)
    db.commit()

    try:
        email_sender.send_otp_email(
            to_email=user.email,
            otp_code=otp_code,
            expires_minutes=settings.otp_expire_minutes,
        )
    except Exception as exc:
        # Roll back unused OTP so the admin isn't locked behind a failed send cooldown.
        db.delete(otp_record)
        db.commit()
        logger.error("Failed to dispatch password reset OTP email: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email delivery is temporarily unavailable. Please try again shortly.",
        ) from exc

    return generic_message


def verify_password_reset_otp(
    db: Session,
    settings: Settings,
    *,
    email: str,
    otp: str,
) -> VerifyOtpResponse:
    normalized_email = email.strip().lower()
    user = db.scalar(select(AdminUser).where(AdminUser.email == normalized_email))
    invalid_error = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Invalid or expired verification code.",
    )
    if user is None:
        raise invalid_error

    now = _utcnow()
    otp_record = db.scalar(
        select(PasswordResetOtp)
        .where(
            PasswordResetOtp.user_id == user.id,
            PasswordResetOtp.used_at.is_(None),
            PasswordResetOtp.verified_at.is_(None),
        )
        .order_by(PasswordResetOtp.created_at.desc())
        .limit(1)
    )
    if otp_record is None:
        raise invalid_error

    if _as_utc(otp_record.expires_at) <= now or otp_record.attempts >= otp_record.max_attempts:
        otp_record.used_at = now
        db.commit()
        raise invalid_error

    otp_record.attempts += 1
    if not verify_otp_hash(otp.strip(), otp_record.otp_hash):
        if otp_record.attempts >= otp_record.max_attempts:
            otp_record.used_at = now
        db.commit()
        raise invalid_error

    reset_token = generate_opaque_token(32)
    otp_record.verified_at = now
    otp_record.used_at = now
    otp_record.reset_token_hash = sha256_hex(reset_token)
    otp_record.reset_token_expires_at = now + timedelta(minutes=settings.reset_token_expire_minutes)
    db.commit()

    return VerifyOtpResponse(
        verified=True,
        reset_token=reset_token,
        expires_in=settings.reset_token_expire_minutes * 60,
    )


def reset_password_with_token(
    db: Session,
    *,
    reset_token: str,
    new_password: str,
) -> None:
    if len(new_password) < 12:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be at least 12 characters long.",
        )

    token_hash = sha256_hex(reset_token.strip())
    otp_record = db.scalar(
        select(PasswordResetOtp).where(PasswordResetOtp.reset_token_hash == token_hash)
    )
    now = _utcnow()
    if (
        otp_record is None
        or otp_record.verified_at is None
        or otp_record.reset_token_expires_at is None
        or _as_utc(otp_record.reset_token_expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password reset authorization is invalid or expired.",
        )

    user = db.get(AdminUser, otp_record.user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account could not be found.",
        )

    # Consume the reset token permanently, update Argon2id hash, and revoke all active sessions.
    otp_record.reset_token_hash = None
    otp_record.reset_token_expires_at = None

    user.password_hash = hash_password(new_password)
    user.token_version += 1
    user.updated_at = now

    db.execute(
        update(AdminSession)
        .where(AdminSession.user_id == user.id, AdminSession.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    db.commit()
