import hashlib
import json

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.portfolio import Asset
from app.schemas.portfolio import AssetOut, PortfolioBundleResponse
from app.services import portfolio_service

router = APIRouter(prefix="/api", tags=["portfolio-public"])

PUBLIC_CACHE_CONTROL = "public, max-age=0, must-revalidate"


def _if_none_match_matches(header_value: str | None, etag: str) -> bool:
    if not header_value:
        return False
    target = etag.removeprefix("W/").strip()
    for candidate in header_value.split(","):
        cleaned = candidate.strip()
        if cleaned == "*" or cleaned.removeprefix("W/").strip() == target:
            return True
    return False


def _conditional_bytes_response(request: Request, *, etag: str, body_bytes: bytes) -> Response:
    headers = {
        "Cache-Control": PUBLIC_CACHE_CONTROL,
        "ETag": etag,
        "Vary": "Origin, Accept-Encoding",
    }
    if _if_none_match_matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(content=body_bytes, status_code=status.HTTP_200_OK, media_type="application/json", headers=headers)


def _conditional_json_response(request: Request, payload: dict | list | object, *, model_payload: dict) -> Response:
    body_bytes = json.dumps(model_payload, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode("utf-8")
    etag = f'"{hashlib.sha256(body_bytes).hexdigest()[:24]}"'
    return _conditional_bytes_response(request, etag=etag, body_bytes=body_bytes)


@router.get("/portfolio", response_model=PortfolioBundleResponse)
def get_public_portfolio(request: Request, db: Session = Depends(get_db)) -> Response:
    etag, body_bytes = portfolio_service.get_cached_public_portfolio_payload(db)
    return _conditional_bytes_response(request, etag=etag, body_bytes=body_bytes)


@router.get("/assets/{asset_id}", response_model=AssetOut)
def get_public_asset_metadata(asset_id: str, request: Request, db: Session = Depends(get_db)) -> Response:
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found.")
    serialized = portfolio_service.serialize_asset(asset, db=db)
    return _conditional_json_response(request, serialized, model_payload=serialized.model_dump(mode="json"))
