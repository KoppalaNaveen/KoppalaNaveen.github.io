from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.portfolio import Asset
from app.schemas.portfolio import AssetOut, PortfolioBundleResponse
from app.services import portfolio_service

router = APIRouter(prefix="/api", tags=["portfolio-public"])


@router.get("/portfolio", response_model=PortfolioBundleResponse)
def get_public_portfolio(db: Session = Depends(get_db)) -> PortfolioBundleResponse:
    return portfolio_service.get_portfolio_bundle(db, include_unpublished=False)


@router.get("/assets/{asset_id}", response_model=AssetOut)
def get_public_asset_metadata(asset_id: str, db: Session = Depends(get_db)) -> AssetOut:
    asset = db.get(Asset, asset_id)
    if asset is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found.")
    return portfolio_service.serialize_asset(asset)
