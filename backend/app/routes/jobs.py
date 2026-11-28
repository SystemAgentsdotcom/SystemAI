"""HTTP API for video jobs, revisions and versions."""
from __future__ import annotations

import hmac
import json
import shutil
import threading
import time
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.config import APP_PASSWORD, MAX_UPLOAD_MB, MAX_VIDEO_MB
from app.services import jobs, revise

AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
CHUNK = 1024 * 1024


def require_password(x_app_password: str = Header(default="")) -> None:
    if APP_PASSWORD and not hmac.compare_digest(x_app_password.encode(), APP_PASSWORD.encode()):
        raise HTTPException(status_code=401, detail="Wrong password.")


router = APIRouter(prefix="/api", dependencies=[Depends(require_password)])


async def save_upload(upload: UploadFile, dst: Path, max_mb: int = MAX_UPLOAD_MB) -> None:
    limit = max_mb * CHUNK
    size = 0
    with dst.open("wb") as f:
        while chunk := await upload.read(CHUNK):
            size += len(chunk)
            if size > limit:
                raise HTTPException(status_code=413, detail=f"{upload.filename} is larger than {max_mb} MB.")
            f.write(chunk)
    if size == 0:
        raise HTTPException(status_code=400, detail=f"{upload.filename} is empty.")


def _job_or_404(job_id: str) -> dict:
    job = jobs.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Video not found.")
    return job


@router.get("/auth/check")
def auth_check():
    return {"ok": True}


@router.get("/jobs")
def list_jobs():
    return jobs.list_jobs()


@router.post("/jobs", status_code=201)
async def create_job(
    mode: str = Form("voiceover"),
    audio: UploadFile | None = File(None),
    video: UploadFile | None = File(None),
    pdf: UploadFile | None = File(None),
    title: str = Form(""),
    template: str = Form("modern"),
    captions: bool = Form(True),
    cut_silences: bool = Form(True),
    sfx: bool = Form(True),
):
    """mode=voiceover needs `audio`; mode=talking_head needs `video` (the raw footage)."""
    if mode not in ("voiceover", "talking_head"):
        raise HTTPException(status_code=400, detail="Unknown mode.")
    if not jobs.valid_template(template):
        raise HTTPException(status_code=400, detail="Unknown style.")
    if pdf is not None and not pdf.filename:
        pdf = None
    if pdf is not None and Path(pdf.filename or "").suffix.lower() != ".pdf":
        raise HTTPException(status_code=400, detail="The data file must be a PDF.")
    main = video if mode == "talking_head" else audio
    if main is None or not main.filename:
        raise HTTPException(status_code=400, detail="Upload the talking-head video." if mode == "talking_head" else "Upload the voice-over.")
    ext = Path(main.filename).suffix.lower()
    if mode == "talking_head" and ext not in VIDEO_EXTS:
        raise HTTPException(status_code=400, detail="The video must be MP4, MOV, M4V, WEBM or MKV.")
    if mode == "voiceover" and ext not in AUDIO_EXTS:
        raise HTTPException(status_code=400, detail="Audio must be MP3, WAV, M4A, AAC, OGG or FLAC.")

    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    try:
        if pdf is not None:
            await save_upload(pdf, d / "input.pdf")
        if mode == "talking_head":
            await save_upload(main, d / f"input_video{ext}", MAX_VIDEO_MB)
        else:
            await save_upload(main, d / f"input_audio{ext}")
    except HTTPException:
        shutil.rmtree(d, ignore_errors=True)
        raise
    name = title.strip()[:120] or Path(main.filename).stem
    return jobs.create_job(job_id, name, template, pdf.filename if pdf else "", main.filename, captions, mode, cut_silences, sfx)


@router.get("/jobs/{job_id}")
def get_job(job_id: str):
    return _job_or_404(job_id)


@router.post("/jobs/{job_id}/retry")
def retry_job(job_id: str):
    job = jobs.retry_job(job_id)
    if not job:
        raise HTTPException(status_code=409, detail="Only failed videos can be retried.")
    return job


@router.delete("/jobs/{job_id}", status_code=204)
def delete_job(job_id: str):
    if not jobs.delete_job(job_id):
        raise HTTPException(status_code=409, detail="Video not found or still processing.")


@router.get("/jobs/{job_id}/download")
def download(job_id: str):
    job = _job_or_404(job_id)
    path = jobs.job_dir(job_id) / f"video_v{job.get('current_version')}.mp4"
    if job["status"] != "done" or not path.exists():
        raise HTTPException(status_code=404, detail="The video is not ready yet.")
    safe = "".join(c for c in job["title"] if c.isalnum() or c in " -_").strip() or "video"
    return FileResponse(path, media_type="video/mp4", filename=f"{safe} v{job['current_version']}.mp4")


# ---------- scenes & revisions ----------

@router.get("/jobs/{job_id}/plan")
def get_plan(job_id: str):
    job = _job_or_404(job_id)
    if not job.get("current_version"):
        raise HTTPException(status_code=409, detail="The first version is not finished yet.")
    data = jobs.plan_data(job_id)
    return {
        "beats": [{"start": round(b["start"], 2), "end": round(b["end"], 2), "text": b["text"]} for b in data["beats"]],
        "scenes": data["scenes"],
        "look": data["look"],
        "templates": jobs.template_names(),
        "mode": data["mode"],
    }


_proposals: dict[str, dict] = {}
_proposal_lock = threading.Lock()


class ReviseRequest(BaseModel):
    instruction: str


def _run_proposal(job_id: str, instruction: str) -> None:
    try:
        data = jobs.plan_data(job_id)
        result = revise.propose(instruction, data["beats"], data["scenes"], data["look"], data["pdf_data"],
                                data["language"], jobs.template_names(), data["mode"])
        state = {"status": "ready", **result}
    except Exception as exc:  # noqa: BLE001
        state = {"status": "failed", "error": str(exc)[:500], "instruction": instruction}
    state["finished_at"] = time.time()
    with _proposal_lock:
        _proposals[job_id] = state


@router.post("/jobs/{job_id}/revise", status_code=202)
def start_revision(job_id: str, body: ReviseRequest):
    job = _job_or_404(job_id)
    if job["status"] != "done":
        raise HTTPException(status_code=409, detail="Wait until the video is finished before revising it.")
    instruction = body.instruction.strip()
    if len(instruction) < 3:
        raise HTTPException(status_code=400, detail="Describe what should change.")
    with _proposal_lock:
        if _proposals.get(job_id, {}).get("status") == "thinking":
            raise HTTPException(status_code=409, detail="A revision is already being prepared.")
        _proposals[job_id] = {"status": "thinking", "instruction": instruction[:1000], "started_at": time.time()}
    threading.Thread(target=_run_proposal, args=(job_id, instruction[:1000]), daemon=True).start()
    return _proposals[job_id]


@router.get("/jobs/{job_id}/revise")
def get_revision(job_id: str):
    _job_or_404(job_id)
    with _proposal_lock:
        return _proposals.get(job_id, {"status": "none"})


@router.delete("/jobs/{job_id}/revise", status_code=204)
def discard_revision(job_id: str):
    with _proposal_lock:
        _proposals.pop(job_id, None)


class VersionRequest(BaseModel):
    from_proposal: bool = False
    scenes: list[dict] | None = None
    template: str | None = None
    captions: bool | None = None
    note: str = ""


@router.post("/jobs/{job_id}/versions", status_code=202)
def create_version(job_id: str, body: VersionRequest):
    _job_or_404(job_id)
    data = jobs.plan_data(job_id)
    if body.from_proposal:
        with _proposal_lock:
            prop = _proposals.get(job_id)
        if not prop or prop.get("status") != "ready":
            raise HTTPException(status_code=409, detail="There is no prepared revision to apply.")
        scenes, template, captions, note = prop["scenes"], prop["template"], prop["captions"], prop["instruction"]
    else:
        if body.scenes is None or len(body.scenes) != len(data["beats"]):
            raise HTTPException(status_code=400, detail="The scene list does not match this video.")
        scenes = revise.clean_scenes(body.scenes, data["beats"], [], data["mode"], original=data["scenes"])
        template = body.template or data["look"]["template"]
        captions = data["look"]["captions"] if body.captions is None else body.captions
        note = body.note or "Manual edit"
    if not jobs.valid_template(template):
        raise HTTPException(status_code=400, detail="Unknown style.")
    try:
        job = jobs.queue_revision(job_id, scenes, template, captions, note)
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    with _proposal_lock:
        _proposals.pop(job_id, None)
    return job


@router.post("/jobs/{job_id}/versions/{number}/restore")
def restore(job_id: str, number: int):
    job = jobs.restore_version(job_id, number)
    if not job:
        raise HTTPException(status_code=409, detail="That version cannot be restored right now.")
    return job
