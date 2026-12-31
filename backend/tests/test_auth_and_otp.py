from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.auth import AdminUser, PasswordResetOtp


def test_admin_login_success_and_me(client: TestClient, admin_user: AdminUser) -> None:
    response = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["refresh_token"]
    assert body["user"]["email"] == admin_user.email
    assert body["user"]["role"] == "admin"

    me_res = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == admin_user.email


def test_invalid_password_rejected_and_login_rate_limited(client: TestClient, admin_user: AdminUser) -> None:
    for _ in range(5):
        res = client.post(
            "/api/auth/login",
            json={"email": admin_user.email, "password": "WrongPassword!123"},
        )
        assert res.status_code == 401

    limited = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers


def test_logout_revokes_session_and_blocks_access_and_refresh(client: TestClient, admin_user: AdminUser) -> None:
    login_res = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    tokens = login_res.json()

    logout_res = client.post(
        "/api/auth/logout",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert logout_res.status_code == 200

    # Access token tied to revoked session must immediately fail.
    me_res = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert me_res.status_code == 401

    # Refresh token from revoked session must fail.
    refresh_res = client.post(
        "/api/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refresh_res.status_code == 401


def test_refresh_rotates_refresh_token(client: TestClient, admin_user: AdminUser) -> None:
    login_res = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    old_refresh = login_res.json()["refresh_token"]

    refresh_res = client.post("/api/auth/refresh", json={"refresh_token": old_refresh})
    assert refresh_res.status_code == 200
    new_refresh = refresh_res.json()["refresh_token"]
    assert new_refresh != old_refresh

    # Old rotated refresh token cannot be replayed.
    replay_res = client.post("/api/auth/refresh", json={"refresh_token": old_refresh})
    assert replay_res.status_code == 401


def test_forgot_password_otp_cooldown_verify_reset_and_session_revocation(
    client: TestClient,
    admin_user: AdminUser,
    mock_email_sender,
    db_session: Session,
) -> None:
    # Active session before reset
    login_res = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    old_access = login_res.json()["access_token"]

    # Unknown email returns same generic message without sending email
    unknown_res = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    assert unknown_res.status_code == 200
    assert len(mock_email_sender.sent) == 0

    # Registered email sends 6-digit OTP
    ok_res = client.post("/api/auth/forgot-password", json={"email": admin_user.email})
    assert ok_res.status_code == 200
    assert ok_res.json()["message"] == unknown_res.json()["message"]
    assert len(mock_email_sender.sent) == 1
    otp_code = str(mock_email_sender.sent[0]["otp_code"])
    assert len(otp_code) == 6 and otp_code.isdigit()

    # Immediate resend respects cooldown and does not dispatch a second email
    cooldown_res = client.post("/api/auth/forgot-password", json={"email": admin_user.email})
    assert cooldown_res.status_code == 200
    assert len(mock_email_sender.sent) == 1

    # Verify stored OTP is hashed, never plaintext
    otp_row = db_session.scalar(select(PasswordResetOtp).where(PasswordResetOtp.user_id == admin_user.id))
    assert otp_row is not None
    assert otp_row.otp_hash != otp_code
    assert otp_row.otp_hash.startswith("$argon2id$")

    # Wrong OTP is rejected
    wrong_otp = "000001" if otp_code != "000001" else "000002"
    bad_verify = client.post(
        "/api/auth/verify-otp",
        json={"email": admin_user.email, "otp": wrong_otp},
    )
    assert bad_verify.status_code == 400

    # Valid OTP succeeds and returns single-use reset_token
    good_verify = client.post(
        "/api/auth/verify-otp",
        json={"email": admin_user.email, "otp": otp_code},
    )
    assert good_verify.status_code == 200
    reset_token = good_verify.json()["reset_token"]

    # OTP cannot be reused (single-use enforcement)
    replay_otp = client.post(
        "/api/auth/verify-otp",
        json={"email": admin_user.email, "otp": otp_code},
    )
    assert replay_otp.status_code == 400

    # Reset password
    reset_res = client.post(
        "/api/auth/reset-password",
        json={"reset_token": reset_token, "new_password": "BrandNewSecurePassword!2026"},
    )
    assert reset_res.status_code == 200

    # Reset token cannot be reused
    replay_reset = client.post(
        "/api/auth/reset-password",
        json={"reset_token": reset_token, "new_password": "AnotherSecurePassword!2026"},
    )
    assert replay_reset.status_code == 400

    # Previous session must be invalidated
    me_after = client.get("/api/auth/me", headers={"Authorization": f"Bearer {old_access}"})
    assert me_after.status_code == 401

    # Old password fails, new password succeeds
    old_login = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "BrandNewSecurePassword!2026"},
    )
    assert new_login.status_code == 200


def test_expired_otp_rejected_and_max_attempts_enforced(
    client: TestClient,
    admin_user: AdminUser,
    mock_email_sender,
    db_session: Session,
) -> None:
    client.post("/api/auth/forgot-password", json={"email": admin_user.email})
    otp_code = str(mock_email_sender.sent[0]["otp_code"])

    otp_row = db_session.scalar(select(PasswordResetOtp).where(PasswordResetOtp.user_id == admin_user.id))
    assert otp_row is not None
    otp_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db_session.commit()

    expired_res = client.post(
        "/api/auth/verify-otp",
        json={"email": admin_user.email, "otp": otp_code},
    )
    assert expired_res.status_code == 400

    # Allow resend by moving last_sent_at back, then test 5 wrong attempts locking the OTP
    otp_row.last_sent_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    db_session.commit()

    client.post("/api/auth/forgot-password", json={"email": admin_user.email})
    latest_otp = str(mock_email_sender.sent[1]["otp_code"])
    wrong_otp = "111111" if latest_otp != "111111" else "222222"

    for _ in range(5):
        res = client.post(
            "/api/auth/verify-otp",
            json={"email": admin_user.email, "otp": wrong_otp},
        )
        assert res.status_code == 400

    # Even the correct OTP is now locked out after 5 failed attempts
    locked_res = client.post(
        "/api/auth/verify-otp",
        json={"email": admin_user.email, "otp": latest_otp},
    )
    assert locked_res.status_code == 400


def test_custom_session_timeout_preserved_on_refresh_and_updatable(
    client: TestClient,
    admin_user: AdminUser,
    db_session: Session,
) -> None:
    from app.models.auth import AdminSession

    login_res = client.post(
        "/api/auth/login",
        json={
            "email": admin_user.email,
            "password": "InitialAdminPassphrase!2026",
            "session_timeout_minutes": 30,
        },
    )
    assert login_res.status_code == 200
    body = login_res.json()
    assert body["session_timeout_minutes"] == 30
    assert body["session_expires_at"]
    initial_exp = datetime.fromisoformat(body["session_expires_at"].replace("Z", "+00:00"))
    now = datetime.now(timezone.utc)
    delta_minutes = (initial_exp - now).total_seconds() / 60
    assert 28 <= delta_minutes <= 31

    # Refreshing preserves the custom 30-minute expiration window instead of extending to 14 days
    refresh_res = client.post("/api/auth/refresh", json={"refresh_token": body["refresh_token"]})
    assert refresh_res.status_code == 200
    refreshed = refresh_res.json()
    refreshed_exp = datetime.fromisoformat(refreshed["session_expires_at"].replace("Z", "+00:00"))
    assert abs((refreshed_exp - initial_exp).total_seconds()) < 2

    # Updating session timeout to 4 hours (240 min) updates DB immediately
    update_res = client.put(
        "/api/auth/session-timeout",
        headers={"Authorization": f"Bearer {refreshed['access_token']}"},
        json={"session_timeout_minutes": 240},
    )
    assert update_res.status_code == 200
    updated_body = update_res.json()
    assert updated_body["session_timeout_minutes"] == 240
    updated_exp = datetime.fromisoformat(updated_body["session_expires_at"].replace("Z", "+00:00"))
    assert 238 <= (updated_exp - datetime.now(timezone.utc)).total_seconds() / 60 <= 241

    # Invalid timeout rejected with 422
    bad_res = client.put(
        "/api/auth/session-timeout",
        headers={"Authorization": f"Bearer {refreshed['access_token']}"},
        json={"session_timeout_minutes": 7},
    )
    assert bad_res.status_code == 422

    # Once expires_at passes, /api/auth/me rejects immediately
    session_row = db_session.scalar(select(AdminSession).where(AdminSession.user_id == admin_user.id))
    assert session_row is not None
    session_row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
    db_session.commit()
    expired_me = client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {refreshed['access_token']}"},
    )
    assert expired_me.status_code == 401


def test_change_password_from_authenticated_admin_rotates_tokens_and_revokes_other_sessions(
    client: TestClient,
    admin_user: AdminUser,
) -> None:
    session_one = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    ).json()
    session_two = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    ).json()

    # Wrong current password returns 400 (not 401)
    wrong_res = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {session_one['access_token']}"},
        json={"current_password": "WrongPassword!999", "new_password": "UpdatedStrongPassword!2026"},
    )
    assert wrong_res.status_code == 400

    # Same password rejected
    same_res = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {session_one['access_token']}"},
        json={"current_password": "InitialAdminPassphrase!2026", "new_password": "InitialAdminPassphrase!2026"},
    )
    assert same_res.status_code == 400

    # Valid password update succeeds and issues fresh tokens for current session
    ok_res = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {session_one['access_token']}"},
        json={"current_password": "InitialAdminPassphrase!2026", "new_password": "UpdatedStrongPassword!2026"},
    )
    assert ok_res.status_code == 200
    updated = ok_res.json()
    assert updated["access_token"] != session_one["access_token"]
    assert updated["refresh_token"] != session_one["refresh_token"]

    # Current session remains active with the fresh token
    me_current = client.get("/api/auth/me", headers={"Authorization": f"Bearer {updated['access_token']}"})
    assert me_current.status_code == 200

    # Old access token and other device session are immediately revoked
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {session_one['access_token']}"}).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {session_two['access_token']}"}).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": session_two["refresh_token"]}).status_code == 401

    # Old password fails on login, new password works
    assert client.post("/api/auth/login", json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": admin_user.email, "password": "UpdatedStrongPassword!2026"}).status_code == 200
