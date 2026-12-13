import base64

from fastapi.testclient import TestClient

from app.config import Settings
from app.database import get_db
from app.main import create_app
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


def _sample_v5_backup() -> dict:
    return {
        "format": "koppala-portfolio",
        "version": 5,
        "exportedAt": "2026-12-13T10:00:00Z",
        "profilePhotoId": "profile-photo-legacy-1",
        "projects": [
            {
                "id": "fincell",
                "title": "FinCell",
                "categories": ["mobile"],
                "shortDescription": "Lost device tracker",
                "overview": "Flutter tracker",
                "status": "Implemented",
                "published": True,
                "featured": True,
                "displayOrder": 0,
                "technologies": {"languages": ["Dart"]},
                "details": {"objective": "Track devices"},
                "links": {"github": "", "demo": "", "documentation": ""},
                "media": {"thumbnailAssetId": "proj-thumb-1", "screenshotAssetIds": []},
            }
        ],
        "learningEntries": [
            {
                "id": "learn-1",
                "topic": "FastAPI",
                "category": "Backend",
                "date": "2026-12-01",
                "status": "Completed",
                "published": True,
                "displayOrder": 0,
                "technologies": ["Python", "FastAPI"],
                "codeUrl": "",
                "codeExamples": "",
            }
        ],
        "sections": [
            {
                "id": "sec-research",
                "sectionKind": "research",
                "title": "Research",
                "description": "Papers",
                "type": "Research",
                "displayOrder": 0,
                "published": True,
            }
        ],
        "sectionEntries": [
            {
                "id": "entry-paper-1",
                "sectionId": "sec-research",
                "title": "Federated Threat Intelligence",
                "shortDescription": "Paper abstract",
                "published": True,
                "displayOrder": 0,
                "pdfAssetId": "paper-pdf-1",
            }
        ],
        "resume": {
            "assetId": "resume-legacy-1",
            "filename": "Naveen_Resume.pdf",
            "mimeType": "application/pdf",
            "size": len(PDF_BYTES),
            "uploadedAt": "2026-12-01T00:00:00Z",
            "updatedAt": "2026-12-01T00:00:00Z",
        },
        "research": {"sectionIds": ["sec-research"], "entryIds": ["entry-paper-1"]},
        "settings": {
            "name": "Koppala Naveen",
            "profilePhotoAssetId": "profile-photo-legacy-1",
            "contactPhotoAssetId": "contact-photo-legacy-1",
            "contactPhotoWidthDesktop": 210,
            "academicProfiles": [],
        },
        "assets": [
            {
                "id": "profile-photo-legacy-1",
                "ownerId": "profile",
                "name": "profile.png",
                "type": "image/png",
                "role": "profile-photo",
                "data": base64.b64encode(PNG_BYTES).decode("ascii"),
            },
            {
                "id": "contact-photo-legacy-1",
                "ownerId": "contact",
                "name": "contact.png",
                "type": "image/png",
                "role": "contact-photo",
                "data": base64.b64encode(PNG_BYTES).decode("ascii"),
            },
            {
                "id": "proj-thumb-1",
                "ownerId": "fincell",
                "name": "thumb.png",
                "type": "image/png",
                "role": "thumbnail",
                "data": base64.b64encode(PNG_BYTES).decode("ascii"),
            },
            {
                "id": "paper-pdf-1",
                "ownerId": "entry-paper-1",
                "name": "paper.pdf",
                "type": "application/pdf",
                "role": "research-paper-pdf",
                "data": base64.b64encode(PDF_BYTES).decode("ascii"),
            },
            {
                "id": "resume-legacy-1",
                "ownerId": "resume",
                "name": "Naveen_Resume.pdf",
                "type": "application/pdf",
                "role": "resume",
                "data": base64.b64encode(PDF_BYTES).decode("ascii"),
            },
        ],
    }


def test_v5_backup_dry_run_execute_duplicate_skip_and_verification(
    client: TestClient,
    admin_user: AdminUser,
) -> None:
    headers = _login_headers(client, admin_user)
    backup = _sample_v5_backup()

    # 1. Dry-run writes nothing
    dry_res = client.post(
        "/api/admin/migrate",
        headers=headers,
        json={"backup": backup, "dryRun": True, "conflictStrategy": "skip"},
    )
    assert dry_res.status_code == 200
    dry_report = dry_res.json()
    assert dry_report["dryRun"] is True
    assert dry_report["importedCounts"]["assets"] == 5
    assert dry_report["importedCounts"]["projects"] == 1
    assert dry_report["uploadedAssetsCount"] == 0
    assert client.get("/api/portfolio").json()["projects"] == []

    # 2. Execute migration
    exec_res = client.post(
        "/api/admin/migrate",
        headers=headers,
        json={"backup": backup, "dryRun": False, "conflictStrategy": "skip"},
    )
    assert exec_res.status_code == 200
    report = exec_res.json()
    assert report["dryRun"] is False
    assert report["importedCounts"]["assets"] == 5
    assert report["importedCounts"]["projects"] == 1
    assert report["importedCounts"]["learningEntries"] == 1
    assert report["importedCounts"]["sections"] == 1
    assert report["importedCounts"]["sectionEntries"] == 1
    assert report["importedCounts"]["settings"] == 1
    assert report["importedCounts"]["resume"] == 1
    assert report["uploadedAssetsCount"] == 5
    assert report["verifiedAssetsCount"] == 5
    assert report["failedVerificationAssetIds"] == []

    # 3. Re-running with skip detects duplicates safely
    dup_res = client.post(
        "/api/admin/migrate",
        headers=headers,
        json={"backup": backup, "dryRun": False, "conflictStrategy": "skip"},
    )
    assert dup_res.status_code == 200
    dup_report = dup_res.json()
    assert dup_report["skippedDuplicateCounts"]["assets"] == 5
    assert dup_report["skippedDuplicateCounts"]["projects"] == 1
    assert dup_report["verifiedAssetsCount"] == 5

    # 4. Verify portfolio retrieval matches migrated IDs
    portfolio = client.get("/api/portfolio").json()
    assert portfolio["profilePhotoId"] == "profile-photo-legacy-1"
    assert portfolio["contactPhotoId"] == "contact-photo-legacy-1"
    assert portfolio["settings"]["contactPhotoWidthDesktop"] == 210
    assert portfolio["resume"]["assetId"] == "resume-legacy-1"


def test_cors_and_health_endpoint(client: TestClient) -> None:
    health_res = client.get(
        "/health",
        headers={"Origin": "https://koppalanaveen.github.io"},
    )
    assert health_res.status_code == 200
    assert health_res.headers.get("access-control-allow-origin") == "https://koppalanaveen.github.io"
    assert health_res.json()["database"] == "ready"

    evil_res = client.get(
        "/health",
        headers={"Origin": "https://evil.example"},
    )
    assert evil_res.status_code == 200
    assert evil_res.headers.get("access-control-allow-origin") is None


def test_docs_and_openapi_enabled_in_development_and_disabled_in_production(
    client: TestClient,
    db_session,
    test_settings: Settings,
) -> None:
    # Development mode (default test_settings) exposes /docs, /redoc, and /openapi.json
    assert client.get("/docs").status_code == 200
    assert client.get("/redoc").status_code == 200
    assert client.get("/openapi.json").status_code == 200

    # Production mode disables /docs, /redoc, and /openapi.json while keeping /health active
    prod_settings = test_settings.model_copy(update={"environment": "production"})
    prod_app = create_app(prod_settings)
    prod_app.dependency_overrides[get_db] = lambda: db_session
    with TestClient(prod_app) as prod_client:
        assert prod_client.get("/docs").status_code == 404
        assert prod_client.get("/redoc").status_code == 404
        assert prod_client.get("/openapi.json").status_code == 404
        assert prod_client.get("/health").status_code == 200
