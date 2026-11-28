"""HTTP API for reference styles."""
from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.routes.jobs import require_password, save_upload
from app.services import jobs, style as styles

router = APIRouter(prefix="/api/styles", dependencies=[Depends(require_password)])


@router.get("")
def list_styles():
    return styles.list_styles()


@router.post("", status_code=201)
async def create_style(video: UploadFile = File(...), name: str = Form("")):
    ext = Path(video.filename or "").suffix.lower()
    if ext not in styles.VIDEO_EXTS:
        raise HTTPException(status_code=400, detail="The reference must be a video (MP4, MOV, WEBM or MKV).")
    label = name.strip()[:60] or Path(video.filename or "Reference").stem[:60]
    s = styles.create(label, video.filename or "")
    try:
        await save_upload(video, styles.save_upload_path(s["id"], ext))
    except HTTPException:
        shutil.rmtree(styles.style_dir(s["id"]), ignore_errors=True)
        raise
    jobs.queue_style(s["id"])
    return s


@router.get("/{style_id}")
def get_style(style_id: str):
    s = styles.load(style_id)
    if not s:
        raise HTTPException(status_code=404, detail="Style not found.")
    return s


@router.delete("/{style_id}", status_code=204)
def delete_style(style_id: str):
    s = styles.load(style_id)
    if not s or s.get("status") in ("queued", "processing"):
        raise HTTPException(status_code=409, detail="Style not found or still being analysed.")
    styles.delete(style_id)
