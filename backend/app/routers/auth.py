from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.models.auth import AdminSession, AdminUser
from app.schemas.auth import (
    AdminUserOut,
    ChangePasswordRequest,
    ChangePasswordResponse,
    ForgotPasswordRequest,
    LoginRequest,
    MessageResponse,
    RefreshRequest,
    ResetPasswordRequest,
    SessionTimeoutUpdateRequest,
    SessionTimeoutUpdateResponse,
    TokenResponse,
    VerifyOtpRequest,
    VerifyOtpResponse,
)
from app.security.dependencies import get_current_admin
from app.security.rate_limit import enforce_rate_limit, get_client_ip
from app.services import auth_service
from app.services.email_brevo import EmailSender, get_email_sender

router = APIRouter(prefix="/api/auth", tags=["auth"])


def email_sender_dependency(settings: Settings = Depends(get_settings)) -> EmailSender:
    return get_email_sender(settings)


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenResponse:
    client_ip = get_client_ip(request)
    enforce_rate_limit(
        db,
        namespace="auth-login",
        identifier=client_ip,
        max_requests=5,
        window_seconds=900,
    )
    return auth_service.login_admin(
        db,
        settings,
        email=payload.email,
        password=payload.password,
        session_timeout_minutes=payload.session_timeout_minutes,
        user_agent=request.headers.get("user-agent"),
        ip_address=client_ip,
    )


@router.post("/refresh", response_model=TokenResponse)
def refresh(
    payload: RefreshRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenResponse:
    enforce_rate_limit(
        db,
        namespace="auth-refresh",
        identifier=get_client_ip(request),
        max_requests=20,
        window_seconds=300,
    )
    return auth_service.refresh_admin_session(db, settings, refresh_token=payload.refresh_token)


@router.post("/logout", response_model=MessageResponse)
def logout(
    admin_ctx: tuple[AdminUser, AdminSession] = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> MessageResponse:
    _, session = admin_ctx
    auth_service.logout_admin_session(db, session)
    return MessageResponse(message="Logged out successfully.")


@router.get("/me", response_model=AdminUserOut)
def get_me(
    admin_ctx: tuple[AdminUser, AdminSession] = Depends(get_current_admin),
) -> AdminUserOut:
    user, session = admin_ctx
    expires_at = session.expires_at
    if expires_at.tzinfo is None:
        expires_at_iso = expires_at.isoformat() + "Z"
    else:
        expires_at_iso = expires_at.isoformat()
    return AdminUserOut(
        id=user.id,
        email=user.email,
        role=user.role,
        session_expires_at=expires_at_iso,
    )


@router.put("/session-timeout", response_model=SessionTimeoutUpdateResponse)
def update_session_timeout(
    payload: SessionTimeoutUpdateRequest,
    admin_ctx: tuple[AdminUser, AdminSession] = Depends(get_current_admin),
    db: Session = Depends(get_db),
) -> SessionTimeoutUpdateResponse:
    _, session = admin_ctx
    return auth_service.update_admin_session_timeout(
        db,
        session,
        session_timeout_minutes=payload.session_timeout_minutes,
    )


@router.post("/change-password", response_model=ChangePasswordResponse)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    admin_ctx: tuple[AdminUser, AdminSession] = Depends(get_current_admin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ChangePasswordResponse:
    enforce_rate_limit(
        db,
        namespace="auth-change-password",
        identifier=get_client_ip(request),
        max_requests=5,
        window_seconds=900,
    )
    user, session = admin_ctx
    return auth_service.change_admin_password(
        db,
        settings,
        user=user,
        current_session=session,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )


@router.post("/forgot-password", response_model=MessageResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    email_sender: EmailSender = Depends(email_sender_dependency),
) -> MessageResponse:
    client_ip = get_client_ip(request)
    enforce_rate_limit(
        db,
        namespace="auth-forgot-password",
        identifier=client_ip,
        max_requests=5,
        window_seconds=900,
    )
    message = auth_service.request_password_reset_otp(
        db,
        settings,
        email_sender,
        email=payload.email,
        request_ip=client_ip,
    )
    return MessageResponse(message=message)


@router.post("/verify-otp", response_model=VerifyOtpResponse)
def verify_otp(
    payload: VerifyOtpRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> VerifyOtpResponse:
    enforce_rate_limit(
        db,
        namespace="auth-verify-otp",
        identifier=get_client_ip(request),
        max_requests=10,
        window_seconds=900,
    )
    return auth_service.verify_password_reset_otp(
        db,
        settings,
        email=payload.email,
        otp=payload.otp,
    )


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    enforce_rate_limit(
        db,
        namespace="auth-reset-password",
        identifier=get_client_ip(request),
        max_requests=5,
        window_seconds=900,
    )
    auth_service.reset_password_with_token(
        db,
        reset_token=payload.reset_token,
        new_password=payload.new_password,
    )
    return MessageResponse(message="Password has been reset. Please log in with your new password.")
