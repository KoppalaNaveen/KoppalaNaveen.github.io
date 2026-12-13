from datetime import datetime, timedelta, timezone
from typing import Any
import uuid

import jwt
from jwt import InvalidTokenError

ALGORITHM = "HS256"


def _require_secret(secret_key: str) -> str:
    cleaned = (secret_key or "").strip()
    if len(cleaned) < 32:
        raise RuntimeError("JWT_SECRET_KEY must be configured with at least 32 characters.")
    return cleaned


def create_access_token(
    *,
    user_id: str,
    email: str,
    role: str,
    session_id: str,
    token_version: int,
    secret_key: str,
    expires_minutes: int = 15,
) -> tuple[str, int]:
    secret = _require_secret(secret_key)
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=expires_minutes)
    payload: dict[str, Any] = {
        "sub": user_id,
        "email": email,
        "role": role,
        "sid": session_id,
        "tv": token_version,
        "jti": str(uuid.uuid4()),
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    token = jwt.encode(payload, secret, algorithm=ALGORITHM)
    return token, expires_minutes * 60


def decode_access_token(token: str, secret_key: str) -> dict[str, Any]:
    secret = _require_secret(secret_key)
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=[ALGORITHM],
            options={"require": ["sub", "email", "role", "sid", "tv", "exp", "iat"]},
        )
    except InvalidTokenError as exc:
        raise ValueError("Invalid or expired access token.") from exc
    return payload
