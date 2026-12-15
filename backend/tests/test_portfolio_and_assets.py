from datetime import datetime, timezone

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import Session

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


def test_section_ordering_persists_builtin_and_custom_and_preserves_archived(
    client: TestClient,
    admin_user: AdminUser,
) -> None:
    headers = _login_headers(client, admin_user)

    assert client.put("/api/admin/sections/order", json={"builtInSectionOrder": []}).status_code == 401

    assert client.put(
        "/api/admin/settings",
        headers=headers,
        json={
            "name": "Koppala Naveen",
            "archivedPortfolioSections": ["builtin:learning", "custom:sec-arch"],
        },
    ).status_code == 200

    for idx, (sid, title) in enumerate([
        ("section-a9e5bd43-7b7e-419b-be2d-f76dcfec1ff8", "Cerifications"),
        ("sec-honors", "Honors"),
        ("sec-arch", "Archived Section"),
    ]):
        res = client.post(
            "/api/admin/sections",
            headers=headers,
            json={
                "id": sid,
                "sectionKind": "custom",
                "title": title,
                "displayOrder": idx,
                "published": True,
            },
        )
        assert res.status_code == 200

    bad_builtin = client.put(
        "/api/admin/sections/order",
        headers=headers,
        json={"builtInSectionOrder": ["unknown-section"]},
    )
    assert bad_builtin.status_code == 400

    bad_custom = client.put(
        "/api/admin/sections/order",
        headers=headers,
        json={"builtInSectionOrder": [], "customSectionOrder": ["does-not-exist"]},
    )
    assert bad_custom.status_code == 400

    bad_key = client.put(
        "/api/admin/sections/order",
        headers=headers,
        json={"sectionOrder": ["custom:does-not-exist"]},
    )
    assert bad_key.status_code == 400

    # Default bundle places active Cerifications right after builtin:research (global pos 7, index 6)
    initial_public = client.get("/api/portfolio").json()
    assert initial_public["settings"]["sectionOrder"][:8] == [
        "builtin:hero",
        "builtin:about",
        "builtin:skills",
        "builtin:services",
        "builtin:projects",
        "builtin:research",
        "custom:section-a9e5bd43-7b7e-419b-be2d-f76dcfec1ff8",
        "custom:sec-honors",
    ]
    assert initial_public["settings"]["sectionOrder"][-1] == "builtin:learning"

    # Interleave custom sections around built-ins in unified global sectionOrder
    new_global_order = [
        "builtin:hero",
        "builtin:projects",
        "builtin:about",
        "builtin:skills",
        "builtin:services",
        "custom:sec-honors",
        "builtin:research",
        "builtin:experience",
        "custom:section-a9e5bd43-7b7e-419b-be2d-f76dcfec1ff8",
        "builtin:education",
        "builtin:resume",
        "builtin:contact",
        "builtin:footer",
        "builtin:learning",
        "custom:sec-arch",
    ]
    reorder_res = client.put(
        "/api/admin/sections/order",
        headers=headers,
        json={"sectionOrder": new_global_order},
    )
    assert reorder_res.status_code == 200
    body = reorder_res.json()
    assert body["sectionOrder"] == new_global_order
    assert body["builtInSectionOrder"][:3] == ["hero", "projects", "about"]
    assert body["builtInSectionOrder"][-1] == "learning"
    assert body["customSectionOrder"] == ["sec-honors", "section-a9e5bd43-7b7e-419b-be2d-f76dcfec1ff8"]

    public_bundle = client.get("/api/portfolio").json()
    # Public excludes archived custom:sec-arch while keeping exact interleaved global active positions
    assert public_bundle["settings"]["sectionOrder"][:13] == new_global_order[:13]
    assert public_bundle["settings"]["sectionOrder"][13] == "builtin:learning"
    assert [s["id"] for s in public_bundle["sections"]] == [
        "sec-honors",
        "section-a9e5bd43-7b7e-419b-be2d-f76dcfec1ff8",
    ]
    admin_bundle = client.get("/api/admin/portfolio", headers=headers).json()
    assert admin_bundle["settings"]["sectionOrder"] == new_global_order
    archived_row = next(s for s in admin_bundle["sections"] if s["id"] == "sec-arch")
    assert archived_row["displayOrder"] >= 2


def test_public_portfolio_etag_revalidation_and_immediate_invalidation(
    client: TestClient,
    admin_user: AdminUser,
) -> None:
    headers = _login_headers(client, admin_user)
    res1 = client.get("/api/portfolio")
    assert res1.status_code == 200
    assert res1.headers.get("cache-control") == "public, max-age=0, must-revalidate"
    etag1 = res1.headers.get("etag")
    assert etag1 and etag1.startswith('"')

    res_304 = client.get("/api/portfolio", headers={"If-None-Match": etag1})
    assert res_304.status_code == 304
    assert res_304.headers.get("etag") == etag1
    assert res_304.headers.get("cache-control") == "public, max-age=0, must-revalidate"

    admin_res = client.get("/api/admin/portfolio", headers=headers)
    assert admin_res.status_code == 200
    assert "no-store" in admin_res.headers.get("cache-control", "")

    assert client.put(
        "/api/admin/settings",
        headers=headers,
        json={"name": "Koppala Naveen", "professionalTitle": "Updated Title"},
    ).status_code == 200

    res2 = client.get("/api/portfolio", headers={"If-None-Match": etag1})
    assert res2.status_code == 200
    assert res2.headers.get("etag") != etag1
    assert res2.json()["settings"]["professionalTitle"] == "Updated Title"


def test_profile_photo_upload_generates_webp_variant_and_preserves_original(
    client: TestClient,
    admin_user: AdminUser,
    mock_storage,
) -> None:
    import io
    from PIL import Image, ImageDraw

    img = Image.new("RGB", (1087, 1087), (28, 72, 140))
    draw = ImageDraw.Draw(img)
    draw.ellipse((120, 120, 960, 960), fill=(220, 235, 255))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    large_jpeg = buf.getvalue()

    headers = _login_headers(client, admin_user)
    upload1 = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "profile-photo",
            "asset_id": "profile-photo-hq-1",
            "owner_id": "profile",
            "activate_setting": "profilePhotoAssetId",
        },
        files={"file": ("portrait.jpg", large_jpeg, "image/jpeg")},
    )
    assert upload1.status_code == 200
    asset1 = upload1.json()
    assert asset1["url"].endswith("portrait.jpg")
    assert asset1["optimizedUrl"] and asset1["optimizedUrl"].endswith("display.webp")

    stored_keys = list(mock_storage.objects.keys())
    orig_key = next(k for k in stored_keys if k.endswith("portrait.jpg"))
    opt_key = next(k for k in stored_keys if k.endswith("display.webp"))
    assert mock_storage.objects[orig_key][0] == large_jpeg
    opt_bytes, opt_mime = mock_storage.objects[opt_key]
    assert opt_mime == "image/webp"
    assert len(opt_bytes) < len(large_jpeg)
    with Image.open(io.BytesIO(opt_bytes)) as opt_img:
        assert opt_img.format == "WEBP"
        assert max(opt_img.size) <= 560

    public_bundle = client.get("/api/portfolio").json()
    assert public_bundle["assets"]["profile-photo-hq-1"]["optimizedUrl"] == asset1["optimizedUrl"]
    assert public_bundle["assets"]["profile-photo-hq-1"]["url"] == asset1["url"]

    asset_meta = client.get("/api/assets/profile-photo-hq-1").json()
    assert asset_meta["optimizedUrl"] == asset1["optimizedUrl"]

    # Replacing profile photo removes previous original + WebP variant
    upload2 = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "profile-photo",
            "asset_id": "profile-photo-hq-2",
            "owner_id": "profile",
            "activate_setting": "profilePhotoAssetId",
        },
        files={"file": ("portrait2.png", PNG_BYTES, "image/png")},
    )
    assert upload2.status_code == 200
    assert orig_key not in mock_storage.objects
    assert opt_key not in mock_storage.objects


def test_experience_long_description_roundtrip_without_truncation(
    client: TestClient,
    admin_user: AdminUser,
) -> None:
    paragraphs = [
        "## Full-Stack Development Intern — Infosys Springboard\n\n"
        "- Built REST APIs with **FastAPI** and Pydantic v2 validation.\n"
        "- Preserved Markdown `code`, bullets, and Unicode — · ✓ 🚀 中文 & < >.",
    ]
    paragraphs.extend(
        f"Paragraph {idx}: Delivered backend & frontend features without truncation.\n"
        f"- Task {idx}.1: Verified multi-line text persistence in PostgreSQL JSON."
        for idx in range(1, 55)
    )
    long_description = "\n\n".join(paragraphs)
    assert len(long_description) > 5500

    headers = _login_headers(client, admin_user)
    experience_record = {
        "id": "experience-long-desc-1",
        "role": "Full-Stack Development Intern",
        "organization": "Infosys Springboard",
        "startDate": "2026-06-29",
        "endDate": "2026-08-21",
        "description": long_description,
        "displayOrder": 0,
        "published": True,
    }

    save_res = client.put(
        "/api/admin/settings",
        headers=headers,
        json={"experience": [experience_record]},
    )
    assert save_res.status_code == 200
    saved_experience = save_res.json()["experience"][0]
    assert saved_experience["description"] == long_description
    assert len(saved_experience["description"]) == len(long_description)

    admin_get = client.get("/api/admin/portfolio", headers=headers)
    assert admin_get.status_code == 200
    assert admin_get.json()["settings"]["experience"][0]["description"] == long_description

    public_get = client.get("/api/portfolio")
    assert public_get.status_code == 200
    public_desc = public_get.json()["settings"]["experience"][0]["description"]
    assert public_desc == long_description
    assert len(public_desc) == len(long_description)


def test_research_section_never_duplicates_or_enters_custom_order(
    client: TestClient,
    admin_user: AdminUser,
) -> None:
    headers = _login_headers(client, admin_user)

    # Create Research section omitting sectionKind (legacy behavior) plus genuine custom section
    res_research = client.put(
        "/api/admin/sections/sec-research-main",
        headers=headers,
        json={
            "id": "sec-research-main",
            "title": "Research & Publications",
            "type": "Research",
            "displayOrder": 1,
            "published": True,
        },
    )
    assert res_research.status_code == 200
    assert res_research.json()["sectionKind"] == "builtin"

    res_cert = client.put(
        "/api/admin/sections/sec-cert-1",
        headers=headers,
        json={
            "id": "sec-cert-1",
            "sectionKind": "custom",
            "title": "Cerifications",
            "type": "Certification",
            "displayOrder": 0,
            "published": True,
        },
    )
    assert res_cert.status_code == 200
    assert res_cert.json()["sectionKind"] == "custom"

    # Save paper inside the Research section
    paper_res = client.put(
        "/api/admin/section-entries/paper-s2s",
        headers=headers,
        json={
            "id": "paper-s2s",
            "sectionId": "sec-research-main",
            "title": "Square2Sanctuary: Your Personalized House Plan Generator",
            "shortDescription": "Full abstract preserved intact.",
            "published": True,
            "displayOrder": 0,
        },
    )
    assert paper_res.status_code == 200

    # Reordering sections strips any stale custom:<research_id> while keeping Cerifications intact
    order_res = client.put(
        "/api/admin/sections/order",
        headers=headers,
        json={
            "sectionOrder": [
                "builtin:hero",
                "builtin:about",
                "builtin:skills",
                "builtin:services",
                "builtin:projects",
                "builtin:research",
                "custom:sec-cert-1",
                "custom:sec-research-main",
                "builtin:experience",
                "builtin:education",
                "builtin:resume",
                "builtin:contact",
                "builtin:footer",
                "builtin:learning",
            ],
            "builtInSectionOrder": [],
            "customSectionOrder": ["sec-cert-1"],
        },
    )
    assert order_res.status_code == 200
    body = order_res.json()
    assert "custom:sec-research-main" not in body["sectionOrder"]
    assert "custom:sec-cert-1" in body["sectionOrder"]
    assert body["customSectionOrder"] == ["sec-cert-1"]

    bundle = client.get("/api/portfolio").json()
    sec_kinds = {sec["id"]: sec["sectionKind"] for sec in bundle["sections"]}
    assert sec_kinds["sec-research-main"] == "builtin"
    assert sec_kinds["sec-cert-1"] == "custom"
    assert len(bundle["sectionEntries"]) == 1
    assert bundle["sectionEntries"][0]["title"] == "Square2Sanctuary: Your Personalized House Plan Generator"


def test_public_bundle_cache_avoids_repeat_db_queries_and_generates_webp_for_all_image_roles(
    client: TestClient,
    admin_user: AdminUser,
    mock_storage,
    monkeypatch,
) -> None:
    import io
    from PIL import Image
    from app.services import portfolio_service

    headers = _login_headers(client, admin_user)

    img = Image.new("RGB", (1400, 1400), (35, 90, 160))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    large_jpeg = buf.getvalue()

    for aid, role, activate in [
        ("contact-photo-opt-1", "contact-photo", "contactPhotoAssetId"),
        ("thumb-opt-1", "thumbnail", ""),
        ("research-cover-opt-1", "research-cover-image", ""),
    ]:
        upload = client.post(
            "/api/admin/assets",
            headers=headers,
            data={
                "role": role,
                "asset_id": aid,
                "owner_id": "proj-1" if role == "thumbnail" else "contact",
                **({"activate_setting": activate} if activate else {}),
            },
            files={"file": (f"{role}.jpg", large_jpeg, "image/jpeg")},
        )
        assert upload.status_code == 200
        body = upload.json()
        assert body["url"].endswith(f"{role}.jpg")
        assert body["optimizedUrl"] and body["optimizedUrl"].endswith("display.webp")
        assert client.get(f"/api/assets/{aid}").json()["optimizedUrl"] == body["optimizedUrl"]

    # First call populates the public bundle cache
    res1 = client.get("/api/portfolio")
    assert res1.status_code == 200
    etag1 = res1.headers["etag"]

    # Subsequent calls (both 200 and 304) must serve from cache without calling get_portfolio_bundle again
    def _fail_if_db_queried(*_args, **_kwargs):
        raise AssertionError("Cached /api/portfolio request should not re-query database.")

    monkeypatch.setattr(portfolio_service, "get_portfolio_bundle", _fail_if_db_queried)

    cached_200 = client.get("/api/portfolio")
    assert cached_200.status_code == 200
    assert cached_200.headers["etag"] == etag1
    assert cached_200.json()["assets"]["contact-photo-opt-1"]["optimizedUrl"].endswith("display.webp")

    cached_304 = client.get("/api/portfolio", headers={"If-None-Match": f"W/{etag1}"})
    assert cached_304.status_code == 304
    assert cached_304.headers["etag"] == etag1

    # Deleting thumbnail cleans up both original and optimized WebP object from storage
    assert len([k for k in mock_storage.objects if "thumb-opt-1" in k]) == 2
    assert client.delete("/api/admin/assets/thumb-opt-1", headers=headers).status_code == 200
    assert len([k for k in mock_storage.objects if "thumb-opt-1" in k]) == 0


def test_analytics_track_graceful_503_with_cors_when_db_unavailable(
    client: TestClient,
    monkeypatch,
) -> None:
    from sqlalchemy.exc import OperationalError
    from app.services import analytics_service

    def _raise_sql_error(*_args, **_kwargs):
        raise OperationalError("SELECT 1", {}, Exception("table missing"))

    monkeypatch.setattr(analytics_service, "track_visit", _raise_sql_error)
    res = client.post(
        "/api/analytics/track",
        headers={
            "Origin": "https://koppalanaveen.github.io",
            "User-Agent": "Mozilla/5.0",
        },
        json={
            "visitor_id": "vid_graceful_503_test",
            "visit_id": "vst_graceful_503_test",
            "event_type": "page_view",
            "path": "/",
            "source": "public",
        },
    )
    assert res.status_code == 503
    assert res.headers.get("access-control-allow-origin") == "https://koppalanaveen.github.io"


def test_cache_generation_prevents_stale_fill_during_concurrent_mutation_and_reads(
    client: TestClient,
    admin_user: AdminUser,
    db_session: Session,
    monkeypatch,
) -> None:
    import threading
    from app.services import portfolio_service

    headers = _login_headers(client, admin_user)
    assert client.put(
        "/api/admin/settings",
        headers=headers,
        json={"name": "Koppala Naveen", "professionalTitle": "Initial Title"},
    ).status_code == 200

    portfolio_service.invalidate_public_bundle_cache()
    orig_get_bundle = portfolio_service.get_portfolio_bundle
    entered_read = threading.Event()
    allow_read_finish = threading.Event()
    db_calls = 0

    def _delayed_get_bundle(db, *, include_unpublished: bool):
        nonlocal db_calls
        db_calls += 1
        res = orig_get_bundle(db, include_unpublished=include_unpublished)
        if db_calls == 1:
            entered_read.set()
            assert allow_read_finish.wait(timeout=5.0)
        return res

    monkeypatch.setattr(portfolio_service, "get_portfolio_bundle", _delayed_get_bundle)

    stale_result: list[str] = []

    def _reader() -> None:
        _etag, body = portfolio_service.get_cached_public_portfolio_payload(db_session)
        stale_result.append(body.decode("utf-8"))

    t = threading.Thread(target=_reader)
    t.start()
    assert entered_read.wait(timeout=5.0)

    # Admin mutation commits and bumps generation while reader holds T0 snapshot
    assert client.put(
        "/api/admin/settings",
        headers=headers,
        json={"name": "Koppala Naveen", "professionalTitle": "Updated Title After Race"},
    ).status_code == 200

    allow_read_finish.set()
    t.join(timeout=5.0)
    assert "Initial Title" in stale_result[0]

    # Cache must NOT have been poisoned by stale T0; next public GET reads fresh DB T1
    fresh_res = client.get("/api/portfolio")
    assert fresh_res.status_code == 200
    assert fresh_res.json()["settings"]["professionalTitle"] == "Updated Title After Race"

    # Concurrent misses serialize cleanly without extra DB hits
    portfolio_service.invalidate_public_bundle_cache()
    calls_before = db_calls
    barrier = threading.Barrier(4)
    concurrent_etags: list[str] = []

    def _concurrent_reader() -> None:
        barrier.wait(timeout=5.0)
        etag, _body = portfolio_service.get_cached_public_portfolio_payload(db_session)
        concurrent_etags.append(etag)

    threads = [threading.Thread(target=_concurrent_reader) for _ in range(4)]
    for th in threads:
        th.start()
    for th in threads:
        th.join(timeout=5.0)

    assert len(set(concurrent_etags)) == 1
    assert db_calls == calls_before + 1


def test_backfill_preserves_active_profile_photo_and_ignores_orphaned_profile_assets(
    db_session: Session,
    mock_storage,
) -> None:
    import io
    from PIL import Image
    import httpx
    from scripts.optimize_existing_images import backfill_optimized_variants
    from app.models.portfolio import Asset, PortfolioSettings

    def _make_jpeg(color: tuple[int, int, int]) -> bytes:
        img = Image.new("RGB", (900, 900), color)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=90)
        return buf.getvalue()

    active_bytes = _make_jpeg((15, 65, 135))
    orphan_bytes = _make_jpeg((180, 40, 40))
    active_stored = mock_storage.upload_bytes(
        storage_key="profile-photo/active-profile-orig.jpg",
        data=active_bytes,
        content_type="image/jpeg",
    )
    orphan_stored = mock_storage.upload_bytes(
        storage_key="profile-photo/orphan-profile-orig.jpg",
        data=orphan_bytes,
        content_type="image/jpeg",
    )
    now_dt = datetime.now(timezone.utc)
    db_session.add_all([
        Asset(
            id="profile-active-1",
            owner_id="profile",
            role="profile-photo",
            filename="active.jpg",
            mime_type="image/jpeg",
            size_bytes=len(active_bytes),
            storage_key=active_stored.storage_key,
            public_url=active_stored.public_url,
            sha256=active_stored.sha256,
            created_at=now_dt,
            updated_at=now_dt,
        ),
        Asset(
            id="profile-orphan-z",
            owner_id="profile",
            role="profile-photo",
            filename="orphan.jpg",
            mime_type="image/jpeg",
            size_bytes=len(orphan_bytes),
            storage_key=orphan_stored.storage_key,
            public_url=orphan_stored.public_url,
            sha256=orphan_stored.sha256,
            created_at=now_dt,
            updated_at=now_dt,
        ),
        PortfolioSettings(
            id="portfolio",
            profile_photo_asset_id="profile-active-1",
            created_at=now_dt.isoformat(),
            updated_at=now_dt.isoformat(),
            data={"id": "portfolio", "profilePhotoAssetId": "profile-active-1"},
        ),
    ])
    db_session.commit()

    def _handler(request: httpx.Request) -> httpx.Response:
        if "orphan" in str(request.url):
            return httpx.Response(200, content=orphan_bytes)
        return httpx.Response(200, content=active_bytes)

    http_client = httpx.Client(transport=httpx.MockTransport(_handler))

    dry_summary = backfill_optimized_variants(
        dry_run=True, db=db_session, storage=mock_storage, http_client=http_client
    )
    assert dry_summary == {"created": 2, "skipped": 0, "dry_run": 1}
    assert len(mock_storage.objects) == 2

    apply_summary = backfill_optimized_variants(
        dry_run=False, db=db_session, storage=mock_storage, http_client=http_client
    )
    assert apply_summary == {"created": 2, "skipped": 0, "dry_run": 0}
    settings_row = db_session.get(PortfolioSettings, "portfolio")
    assert settings_row.data["profilePhotoOptimizedAssetId"] == "profile-active-1"
    assert "profile-active-1" in settings_row.data["profilePhotoOptimizedUrl"]
    assert "orphan" not in settings_row.data["profilePhotoOptimizedUrl"]

    # If no active profile asset is configured, orphan must NEVER populate profilePhotoOptimized*
    settings_row.profile_photo_asset_id = None
    settings_row.data = {"id": "portfolio"}
    db_session.commit()
    backfill_optimized_variants(dry_run=False, db=db_session, storage=mock_storage, http_client=http_client)
    settings_after = db_session.get(PortfolioSettings, "portfolio")
    assert "profilePhotoOptimizedAssetId" not in settings_after.data


def test_upload_replacement_preserves_old_storage_if_commit_fails_and_cleans_up_on_success(
    client: TestClient,
    admin_user: AdminUser,
    db_session: Session,
    mock_storage,
    monkeypatch,
) -> None:
    import io
    from PIL import Image

    def _make_img(color: tuple[int, int, int]) -> bytes:
        img = Image.new("RGB", (900, 900), color)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=90)
        return buf.getvalue()

    headers = _login_headers(client, admin_user)
    res1 = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "profile-photo",
            "asset_id": "profile-commit-1",
            "owner_id": "profile",
            "activate_setting": "profilePhotoAssetId",
        },
        files={"file": ("v1.jpg", _make_img((10, 20, 30)), "image/jpeg")},
    )
    assert res1.status_code == 200
    v1_keys = sorted(k for k in mock_storage.objects if "profile-commit-1" in k)
    assert len(v1_keys) == 2

    # Simulate commit failure during replacement upload -> old Storage objects MUST remain intact
    orig_commit = db_session.commit

    def _failing_commit():
        raise RuntimeError("Simulated commit failure")

    monkeypatch.setattr(db_session, "commit", _failing_commit)
    with pytest.raises(RuntimeError, match="Simulated commit failure"):
        client.post(
            "/api/admin/assets",
            headers=headers,
            data={
                "role": "profile-photo",
                "asset_id": "profile-commit-2",
                "owner_id": "profile",
                "activate_setting": "profilePhotoAssetId",
            },
            files={"file": ("v2.jpg", _make_img((40, 80, 120)), "image/jpeg")},
        )
    monkeypatch.setattr(db_session, "commit", orig_commit)
    db_session.rollback()

    for old_key in v1_keys:
        assert old_key in mock_storage.objects
    # Newly uploaded bytes are also preserved when DB commit fails
    assert "profile-photo/profile-commit-2-v2.jpg" in mock_storage.objects

    # Successful replacement removes old original and old WebP variant cleanly
    res2 = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "profile-photo",
            "asset_id": "profile-commit-2",
            "owner_id": "profile",
            "activate_setting": "profilePhotoAssetId",
        },
        files={"file": ("v2-final.jpg", _make_img((60, 100, 140)), "image/jpeg")},
    )
    assert res2.status_code == 200
    for old_key in v1_keys:
        assert old_key not in mock_storage.objects
    assert res2.json()["url"].endswith("profile-commit-2-v2-final.jpg")
    assert res2.json()["optimizedUrl"].endswith("profile-commit-2-display.webp")
    assert "profile-photo/profile-commit-2-v2-final.jpg" in mock_storage.objects
    assert "profile-photo/profile-commit-2-display.webp" in mock_storage.objects


def test_identical_contact_photo_upload_generates_missing_webp_without_reuploading_original(
    client: TestClient,
    admin_user: AdminUser,
    db_session: Session,
    mock_storage,
) -> None:
    import hashlib
    import io
    from PIL import Image
    from app.models.portfolio import Asset, PortfolioSettings

    img = Image.new("RGB", (960, 960), (24, 54, 112))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    contact_bytes = buf.getvalue()

    orig_stored = mock_storage.upload_bytes(
        storage_key="contact-photo/contact-prewebp-1-orig.jpg",
        data=contact_bytes,
        content_type="image/jpeg",
    )
    now_dt = datetime.now(timezone.utc)
    db_session.add_all([
        Asset(
            id="contact-prewebp-1",
            owner_id="contact",
            role="contact-photo",
            filename="orig.jpg",
            mime_type="image/jpeg",
            size_bytes=len(contact_bytes),
            storage_key=orig_stored.storage_key,
            public_url=orig_stored.public_url,
            sha256=hashlib.sha256(contact_bytes).hexdigest(),
            created_at=now_dt,
            updated_at=now_dt,
        ),
        PortfolioSettings(
            id="portfolio",
            contact_photo_asset_id="contact-prewebp-1",
            created_at=now_dt.isoformat(),
            updated_at=now_dt.isoformat(),
            data={"id": "portfolio", "contactPhotoAssetId": "contact-prewebp-1"},
        ),
    ])
    db_session.commit()

    upload_calls: list[str] = []
    orig_upload_bytes = mock_storage.upload_bytes

    def _tracking_upload(*, storage_key: str, data: bytes, content_type: str):
        upload_calls.append(storage_key)
        return orig_upload_bytes(storage_key=storage_key, data=data, content_type=content_type)

    mock_storage.upload_bytes = _tracking_upload
    headers = _login_headers(client, admin_user)

    # First identical upload must NOT re-upload original, ONLY generate/upload display.webp
    first = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "contact-photo",
            "asset_id": "contact-new-ignored",
            "owner_id": "contact",
            "activate_setting": "contactPhotoAssetId",
        },
        files={"file": ("orig.jpg", contact_bytes, "image/jpeg")},
    )
    assert first.status_code == 200
    assert first.json()["id"] == "contact-prewebp-1"
    assert first.json()["optimizedUrl"].endswith("display.webp")
    assert upload_calls == ["contact-photo/contact-prewebp-1-display.webp"]

    # Second identical upload now skips ALL Storage uploads
    upload_calls.clear()
    second = client.post(
        "/api/admin/assets",
        headers=headers,
        data={
            "role": "contact-photo",
            "asset_id": "contact-new-ignored-2",
            "owner_id": "contact",
            "activate_setting": "contactPhotoAssetId",
        },
        files={"file": ("orig.jpg", contact_bytes, "image/jpeg")},
    )
    assert second.status_code == 200
    assert second.json()["optimizedUrl"] == first.json()["optimizedUrl"]
    assert upload_calls == []


