"""Chunked uploads for large files (talking-head footage, long voice-overs).

Some hosts put a proxy in front of the app that rejects big requests with HTTP 413 (GitHub Codespaces
port forwarding does). The website therefore sends large files in small pieces:

    POST /api/uploads            {"filename": "...", "size": 123}  -> {"id": "...", "received": 0}
    PUT  /api/uploads/{id}?offset=N   raw bytes of the next piece    -> {"received": N + len}
    (then)  POST /api/jobs  with  video_upload=<id>  or  audio_upload=<id>  instead of the file

A piece sent at the wrong offset gets 409 with the number of bytes already received, so an
interrupted upload can continue where it stopped. Unused uploads are removed after a day.
"""
from __future__ import annotations

import json
import re
import shutil
import time
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.auth import require_password
from app.config import MAX_VIDEO_MB, MIN_FREE_DISK_MB, STORAGE_DIR

UPLOADS_DIR = STORAGE_DIR / "uploads"
MAX_PIECE_MB = 16
STALE_SECONDS = 24 * 3600
_ID = re.compile(r"^[0-9a-f]{32}$")
MB = 1024 * 1024

router = APIRouter(prefix="/api", dependencies=[Depends(require_password)])


class StartUpload(BaseModel):
    filename: str
    size: int


def _paths(upload_id: str) -> tuple[Path, Path]:
    if not _ID.match(upload_id or ""):
        raise HTTPException(status_code=404, detail="Upload not found. Please choose the file again.")
    return UPLOADS_DIR / f"{upload_id}.part", UPLOADS_DIR / f"{upload_id}.json"


def _meta(upload_id: str) -> tuple[Path, dict]:
    data, meta = _paths(upload_id)
    if not meta.exists() or not data.exists():
        raise HTTPException(status_code=404, detail="Upload not found. Please choose the file again.")
    return data, json.loads(meta.read_text())


def _remove_stale() -> None:
    if not UPLOADS_DIR.exists():
        return
    cutoff = time.time() - STALE_SECONDS
    for p in UPLOADS_DIR.iterdir():
        try:
            if p.stat().st_mtime < cutoff:
                p.unlink()
        except OSError:
            pass


@router.post("/uploads", status_code=201)
def start_upload(body: StartUpload):
    if body.size <= 0:
        raise HTTPException(status_code=400, detail=f"{body.filename} is empty.")
    if body.size > MAX_VIDEO_MB * MB:
        raise HTTPException(status_code=413, detail=f"{body.filename} is larger than {MAX_VIDEO_MB} MB.")
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    _remove_stale()
    if MIN_FREE_DISK_MB > 0 and shutil.disk_usage(UPLOADS_DIR).free < body.size + MIN_FREE_DISK_MB * MB:
        raise HTTPException(status_code=507, detail="The server's disk is almost full. Delete old videos and try again.")
    upload_id = uuid.uuid4().hex
    data, meta = _paths(upload_id)
    data.touch()
    meta.write_text(json.dumps({"filename": Path(body.filename).name[:200], "size": body.size}))
    return {"id": upload_id, "received": 0}


@router.put("/uploads/{upload_id}")
async def upload_piece(upload_id: str, offset: int, request: Request):
    data, meta = _meta(upload_id)
    received = data.stat().st_size
    if offset != received:
        raise HTTPException(status_code=409, detail=f"received={received}")
    limit = MAX_PIECE_MB * MB
    added = 0
    with data.open("ab") as f:
        async for piece in request.stream():
            added += len(piece)
            if added > limit or received + added > meta["size"]:
                f.truncate(received)
                raise HTTPException(status_code=413, detail="Upload piece too large.")
            f.write(piece)
    return {"received": received + added}


class StagedUpload:
    """A finished chunked upload, read like a FastAPI UploadFile by save_upload()."""

    def __init__(self, upload_id: str):
        self.path, meta = _meta(upload_id)
        self.meta_path = _paths(upload_id)[1]
        self.filename = meta["filename"]
        if self.path.stat().st_size != meta["size"]:
            raise HTTPException(status_code=400, detail=f"The upload of {self.filename} is incomplete. Please try again.")
        self._f = None

    async def read(self, n: int = -1) -> bytes:
        if self._f is None:
            self._f = self.path.open("rb")
        return self._f.read(n)

    def discard(self) -> None:
        if self._f is not None:
            self._f.close()
        for p in (self.path, self.meta_path):
            p.unlink(missing_ok=True)
