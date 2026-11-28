"""HTTP API for brand kits (the looks a video can use)."""
from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Response

from app.auth import require_password
from app.services import brands

router = APIRouter(prefix="/api/brands", dependencies=[Depends(require_password)])


@router.get("")
def list_brands():
    return brands.list_brands()


@router.post("", status_code=201)
def create_brand(data: dict = Body(...)):
    try:
        return brands.create(data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.put("/{brand_id}")
def update_brand(brand_id: str, data: dict = Body(...)):
    try:
        brand = brands.update(brand_id, data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not brand:
        raise HTTPException(status_code=404, detail="Brand kit not found.")
    return brand


@router.delete("/{brand_id}", status_code=204)
def delete_brand(brand_id: str):
    try:
        found = brands.delete(brand_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not found:
        raise HTTPException(status_code=404, detail="Brand kit not found.")
    return Response(status_code=204)
