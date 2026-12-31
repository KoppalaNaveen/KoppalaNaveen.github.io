from typing import Literal, Optional

from pydantic import BaseModel, EmailStr, Field

ALLOWED_SESSION_TIMEOUT_MINUTES = (15, 30, 60, 120, 240, 480, 1440)
SessionTimeoutMinutes = Literal[15, 30, 60, 120, 240, 480, 1440]


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)
    session_timeout_minutes: Optional[SessionTimeoutMinutes] = None


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=16, max_length=512)


class SessionTimeoutUpdateRequest(BaseModel):
    session_timeout_minutes: SessionTimeoutMinutes


class SessionTimeoutUpdateResponse(BaseModel):
    session_timeout_minutes: SessionTimeoutMinutes
    session_expires_at: str
    message: str


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=12, max_length=256)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class VerifyOtpRequest(BaseModel):
    email: EmailStr
    otp: str = Field(pattern=r"^\d{6}$")


class ResetPasswordRequest(BaseModel):
    reset_token: str = Field(min_length=16, max_length=512)
    new_password: str = Field(min_length=12, max_length=256)


class AdminUserOut(BaseModel):
    id: str
    email: EmailStr
    role: str
    session_expires_at: Optional[str] = None


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    session_expires_at: Optional[str] = None
    session_timeout_minutes: Optional[int] = None
    user: AdminUserOut


class ChangePasswordResponse(TokenResponse):
    message: str


class VerifyOtpResponse(BaseModel):
    verified: bool
    reset_token: str
    expires_in: int


class MessageResponse(BaseModel):
    message: str
