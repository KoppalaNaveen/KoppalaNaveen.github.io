from fastapi.testclient import TestClient

from app.models.auth import AdminUser


PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00\x00\x04\x00\x01"
    b"\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
)
PDF_BYTES = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF"


def _login_headers(client: TestClient, admin_user: AdminUser) -> dict[str, str]:
    res = client.post(
        "/api/auth/login",
        json={"email": admin_user.email, "password": "InitialAdminPassphrase!2026"},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_unauthorized_admin_endpoints_rejected(client: TestClient) -> None:
    assert client.get("/api/admin/portfolio").status_code == 401
    assert client.put("/api/admin/settings", json={"name": "Hacker"}).status_code == 401
    assert client.post("/api/admin/projects", json={"id": "p1", "title": "Hack"}).status_code == 401
    assert client.delete("/api/admin/assets/a1").status_code == 401


def test_upload_retrieve_and_delete_assets_and_public_portfolio(
    client: TestClient,
    admin_user: AdminUser,
) -> None:
    headers = _login_headers(client, admin_user)

    # Reject mismatched MIME/magic bytes
    bad_upload = client.post(
        "/api/admin/assets",
        headers=headers,
        data={"role": "profile-photo", "asset_id": "profile-photo-1", "owner_id": "profile"},
        files={"file": ("fake.png", b"not-a-png", "image/png")},
    )
    assert bad_upload.status_code == 400

    # Upload profile photo
    profile_upload = client.post(
        "/api/admin/assets",
        headers=headers,
        data={"role": "profile-photo", "asset_id": "profile-photo-1", "owner_id": "profile"},
        files={"file": ("profile.png", PNG_BYTES, "image/png")},
    )
    assert profile_upload.status_code == 200
    profile_asset = profile_upload.json()
    assert profile_asset["url"].startswith("https://storage.test.local/portfolio-media/")

    # Upload contact photo
    contact_upload = client.post(
        "/api/admin/assets",
        headers=headers,
        data={"role": "contact-photo", "asset_id": "contact-photo-1", "owner_id": "contact"},
        files={"file": ("contact.png", PNG_BYTES, "image/png")},
    )
    assert contact_upload.status_code == 200

    # Save settings referencing both photos
    settings_res = client.put(
        "/api/admin/settings",
        headers=headers,
        json={
            "name": "Koppala Naveen",
            "profilePhotoAssetId": "profile-photo-1",
            "contactPhotoAssetId": "contact-photo-1",
            "heroPhotoSizeDesktop": 180,
            "contactPhotoPosXDesktop": 45,
        },
    )
    assert settings_res.status_code == 200

    # Create one published project and one unpublished draft
    pub_proj = client.post(
        "/api/admin/projects",
        headers=headers,
        json={
            "id": "proj-1",
            "title": "Published App",
            "published": True,
            "featured": True,
            "displayOrder": 0,
            "categories": ["web"],
            "shortDescription": "Public project",
            "overview": "Public overview",
            "status": "Completed",
            "media": {"thumbnailAssetId": None, "screenshotAssetIds": []},
        },
    )
    assert pub_proj.status_code == 200

    draft_proj = client.post(
        "/api/admin/projects",
        headers=headers,
        json={
            "id": "proj-draft",
            "title": "Hidden Draft",
            "published": False,
            "displayOrder": 1,
            "categories": ["ai"],
            "shortDescription": "Draft",
            "overview": "Draft",
            "status": "Draft",
        },
    )
    assert draft_proj.status_code == 200

    # Upload & activate Resume PDF
    resume_upload = client.post(
        "/api/admin/assets",
        headers=headers,
        data={"role": "resume", "asset_id": "resume-asset-1", "owner_id": "resume"},
        files={"file": ("Koppala_Naveen_Resume.pdf", PDF_BYTES, "application/pdf")},
    )
    assert resume_upload.status_code == 200

    resume_activate = client.put(
        "/api/admin/resume",
        headers=headers,
        json={
            "assetId": "resume-asset-1",
            "filename": "Koppala_Naveen_Resume.pdf",
            "mimeType": "application/pdf",
            "size": len(PDF_BYTES),
            "uploadedAt": "2026-12-13T12:00:00Z",
            "updatedAt": "2026-12-13T12:00:00Z",
        },
    )
    assert resume_activate.status_code == 200

    # Public portfolio exposes published items, settings, photos, and resume — never drafts
    public_res = client.get("/api/portfolio")
    assert public_res.status_code == 200
    bundle = public_res.json()
    assert [p["id"] for p in bundle["projects"]] == ["proj-1"]
    assert bundle["profilePhotoId"] == "profile-photo-1"
    assert bundle["contactPhotoId"] == "contact-photo-1"
    assert "profile-photo-1" in bundle["assets"]
    assert "contact-photo-1" in bundle["assets"]
    assert "resume-asset-1" in bundle["assets"]
    assert bundle["settings"]["heroPhotoSizeDesktop"] == 180

    # Asset metadata endpoint
    asset_meta = client.get("/api/assets/profile-photo-1")
    assert asset_meta.status_code == 200
    assert asset_meta.json()["url"] == profile_asset["url"]

    # Delete contact photo and verify settings reference cleared
    del_res = client.delete("/api/admin/assets/contact-photo-1", headers=headers)
    assert del_res.status_code == 200
    after_bundle = client.get("/api/portfolio").json()
    assert after_bundle["contactPhotoId"] is None
    assert "contact-photo-1" not in after_bundle["assets"]

    # Single-request activate_setting photo upload + SHA-256 duplicate skip
    png_bytes_2 = PNG_BYTES + b"\x00"
    new_profile = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "profile-photo",
            "asset_id": "profile-photo-2",
            "owner_id": "profile",
            "activate_setting": "profilePhotoAssetId",
        },
        files={"file": ("profile2.png", png_bytes_2, "image/png")},
    )
    assert new_profile.status_code == 200
    assert new_profile.json()["id"] == "profile-photo-2"
    # Re-uploading identical bytes skips creating a duplicate asset and returns existing ID
    dup_profile = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "profile-photo",
            "asset_id": "profile-photo-3",
            "owner_id": "profile",
            "activate_setting": "profilePhotoAssetId",
        },
        files={"file": ("profile2.png", png_bytes_2, "image/png")},
    )
    assert dup_profile.status_code == 200
    assert dup_profile.json()["id"] == "profile-photo-2"
