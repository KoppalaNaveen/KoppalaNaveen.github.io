from dataclasses import dataclass
import hashlib
import re
from typing import Protocol
from urllib.parse import quote

import httpx
from fastapi import HTTPException, status

from app.config import Settings

ALLOWED_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_PDF_MIMES = {"application/pdf"}
MAX_IMAGE_BYTES = 12 * 1024 * 1024
MAX_PDF_BYTES = 25 * 1024 * 1024

ALLOWED_ASSET_ROLES = {
    "profile-photo",
    "contact-photo",
    "thumbnail",
    "screenshot",
    "project-image",
    "section-cover",
    "section-entry-cover",
    "section-entry-image",
    "section-entry-pdf",
    "research-cover-image",
    "research-paper-pdf",
    "research-supplement-pdf",
    "resume",
}

PDF_ROLES = {
    "resume",
    "section-entry-pdf",
    "research-paper-pdf",
    "research-supplement-pdf",
}


@dataclass(frozen=True)
class StoredObject:
    storage_key: str
    public_url: str
    size_bytes: int
    sha256: str


def sanitize_filename(filename: str) -> str:
    base = (filename or "asset").strip().replace("\\", "/").split("/")[-1] or "asset"
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", base).strip("-")
    return cleaned[:96] or "asset"


def validate_magic_bytes(data: bytes, mime_type: str) -> bool:
    if len(data) < 4:
        return False
    if mime_type == "application/pdf":
        return b"%PDF-" in data[:1024]
    if mime_type == "image/jpeg":
        return data[:3] == b"\xff\xd8\xff"
    if mime_type == "image/png":
        return data[:4] == b"\x89PNG"
    if mime_type == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False


def validate_asset_bytes(*, role: str, mime_type: str, data: bytes) -> None:
    if role not in ALLOWED_ASSET_ROLES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported asset role.")

    expects_pdf = role in PDF_ROLES
    if expects_pdf and mime_type not in ALLOWED_PDF_MIMES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This upload requires a PDF file.")
    if not expects_pdf and mime_type not in ALLOWED_IMAGE_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image type. Use JPEG, PNG, or WebP.",
        )

    max_bytes = MAX_PDF_BYTES if expects_pdf else MAX_IMAGE_BYTES
    if len(data) < 1 or len(data) > max_bytes:
        limit_label = "25 MB" if expects_pdf else "12 MB"
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File size must be between 1 byte and {limit_label}.",
        )

    if not validate_magic_bytes(data, mime_type):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File content does not match its declared MIME type.",
        )


def build_storage_key(role: str, asset_id: str, filename: str) -> str:
    safe_role = re.sub(r"[^a-zA-Z0-9_-]+", "-", role).strip("-") or "asset"
    safe_id = re.sub(r"[^a-zA-Z0-9._-]+", "-", asset_id).strip("-") or "item"
    safe_name = sanitize_filename(filename)
    return f"{safe_role}/{safe_id}-{safe_name}"


class StorageProvider(Protocol):
    def upload_bytes(self, *, storage_key: str, data: bytes, content_type: str) -> StoredObject:
        ...

    def delete_object(self, storage_key: str) -> None:
        ...

    def verify_object_exists(self, *, storage_key: str, public_url: str) -> bool:
        ...

    def get_public_url(self, storage_key: str) -> str:
        ...


import threading

_http_clients_lock = threading.Lock()
_http_clients: dict[str, httpx.Client] = {}


def _get_shared_http_client(base_url: str) -> httpx.Client:
    with _http_clients_lock:
        client = _http_clients.get(base_url)
        if client is None or client.is_closed:
            client = httpx.Client(
                timeout=httpx.Timeout(30.0, connect=10.0),
                limits=httpx.Limits(max_connections=10, max_keepalive_connections=5, keepalive_expiry=120.0),
            )
            _http_clients[base_url] = client
        return client


class SupabaseStorageProvider:
    """Persistent object storage backed by Supabase Storage REST API."""

    def __init__(self, settings: Settings) -> None:
        if not settings.supabase_storage_configured:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Persistent object storage is not configured.",
            )
        self.base_url = settings.supabase_url.strip().rstrip("/")
        self.service_role_key = settings.supabase_service_role_key.strip()
        self.bucket = settings.supabase_storage_bucket.strip()
        self.client = _get_shared_http_client(self.base_url)

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.service_role_key}",
            "apikey": self.service_role_key,
        }

    def get_public_url(self, storage_key: str) -> str:
        encoded_key = quote(storage_key, safe="/")
        return f"{self.base_url}/storage/v1/object/public/{self.bucket}/{encoded_key}"

    def upload_bytes(self, *, storage_key: str, data: bytes, content_type: str) -> StoredObject:
        encoded_key = quote(storage_key, safe="/")
        url = f"{self.base_url}/storage/v1/object/{self.bucket}/{encoded_key}"
        headers = {
            **self._headers(),
            "Content-Type": content_type,
            "x-upsert": "true",
            "cache-control": "31536000",
        }
        response = self.client.post(url, content=data, headers=headers)
        if response.status_code not in (200, 201):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to upload asset to persistent storage.",
            )

        digest = hashlib.sha256(data).hexdigest()
        return StoredObject(
            storage_key=storage_key,
            public_url=self.get_public_url(storage_key),
            size_bytes=len(data),
            sha256=digest,
        )

    def delete_object(self, storage_key: str) -> None:
        url = f"{self.base_url}/storage/v1/object/{self.bucket}"
        response = self.client.request(
            "DELETE",
            url,
            headers={**self._headers(), "Content-Type": "application/json"},
            json={"prefixes": [storage_key]},
        )
        if response.status_code not in (200, 204, 404):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to delete asset from persistent storage.",
            )

    def verify_object_exists(self, *, storage_key: str, public_url: str) -> bool:
        encoded_key = quote(storage_key, safe="/")
        info_url = f"{self.base_url}/storage/v1/object/info/{self.bucket}/{encoded_key}"
        head_resp = self.client.head(public_url)
        if head_resp.status_code == 200:
            return True
        info_resp = self.client.get(info_url, headers=self._headers())
        return info_resp.status_code == 200


class InMemoryStorageProvider:
    """In-memory storage provider used exclusively during automated unit/integration tests."""

    def __init__(self, base_url: str = "https://storage.test.local/portfolio-media") -> None:
        self.base_url = base_url.rstrip("/")
        self.objects: dict[str, tuple[bytes, str]] = {}

    def get_public_url(self, storage_key: str) -> str:
        return f"{self.base_url}/{quote(storage_key, safe='/')}"

    def upload_bytes(self, *, storage_key: str, data: bytes, content_type: str) -> StoredObject:
        self.objects[storage_key] = (bytes(data), content_type)
        return StoredObject(
            storage_key=storage_key,
            public_url=self.get_public_url(storage_key),
            size_bytes=len(data),
            sha256=hashlib.sha256(data).hexdigest(),
        )

    def delete_object(self, storage_key: str) -> None:
        self.objects.pop(storage_key, None)

    def verify_object_exists(self, *, storage_key: str, public_url: str) -> bool:
        return storage_key in self.objects


def get_storage_provider(settings: Settings) -> StorageProvider:
    return SupabaseStorageProvider(settings)
