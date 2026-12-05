"""HTTP API for video jobs, revisions and versions."""
from __future__ import annotations

import json
import shutil
import threading
import time
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app import auth
from app.auth import require_password
from app.config import APP_PASSWORD, MAX_UPLOAD_MB, MAX_VIDEO_MB, MIN_FREE_DISK_MB
from app.routes.uploads import StagedUpload
from app.services import broll, jobs, presets, revise, tour, tts, video_tour

AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
CHUNK = 1024 * 1024


router = APIRouter(prefix="/api", dependencies=[Depends(require_password)])
# Routes that must work without being signed in.
public = APIRouter(prefix="/api")


def _disk_full(path: Path) -> bool:
    return MIN_FREE_DISK_MB > 0 and shutil.disk_usage(path).free < MIN_FREE_DISK_MB * CHUNK


async def save_upload(upload: UploadFile, dst: Path, max_mb: int = MAX_UPLOAD_MB) -> None:
    limit = max_mb * CHUNK
    size = 0
    chunks = 0
    with dst.open("wb") as f:
        while chunk := await upload.read(CHUNK):
            size += len(chunk)
            chunks += 1
            if size > limit:
                raise HTTPException(status_code=413, detail=f"{upload.filename} is larger than {max_mb} MB.")
            if chunks % 64 == 0 and _disk_full(dst.parent):  # check about every 64 MB
                raise HTTPException(status_code=507, detail="The server's disk is almost full. Delete old videos and try again.")
            f.write(chunk)
    if size == 0:
        raise HTTPException(status_code=400, detail=f"{upload.filename} is empty.")


def _job_or_404(job_id: str) -> dict:
    job = jobs.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Video not found.")
    return job


@router.get("/auth/check")
def auth_check(request: Request, response: Response):
    """Confirms the password and gives the browser a session cookie, so video players, thumbnails
    and download links (which cannot send headers) work too."""
    if APP_PASSWORD:
        value, max_age = auth.make_session()
        response.set_cookie(auth.COOKIE_NAME, value, max_age=max_age, httponly=True, samesite="lax",
                            secure=request.url.scheme == "https", path="/")
        auth.clear_failures(auth.client_ip(request))
    return {"ok": True}


@public.post("/auth/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(auth.COOKIE_NAME, path="/")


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
    captions: bool = Form(True),
    cut_silences: bool = Form(True),
    photos: list[UploadFile] | None = File(None),
    music: UploadFile | None = File(None),
    tour_options: str = Form(""),
    remove_stumbles: bool = Form(True),
    clean_audio: bool = Form(True),
    music_track: str = Form("none"),
    music_volume: float = Form(0.5),
    photo_labels: str = Form(""),
    video_upload: str = Form(""),
    audio_upload: str = Form(""),
    clip_uploads: str = Form(""),
    caption_style: str = Form("word"),
    template: str = Form(""),
    use_case: str = Form("auto"),
    script: str = Form(""),
    voice: str = Form(tts.DEFAULT_VOICE),
    voice_speed: str = Form("normal"),
    energy: str = Form("dynamic"),
):
    """mode=voiceover needs `audio`; mode=talking_head needs `video` (the raw footage), with optional
    listing `photos` for B-roll (+ `photo_labels` = JSON list of short labels, one per photo),
    `remove_stumbles`, `clean_audio`, `music_track` ("none" or "builtin:<track>") and `music_volume`;
    mode=property_tour needs `photos` (in upload order), optional `music`, and `tour_options`
    = JSON {"shots": [{photo, move, duration, intensity}], "settings": {...}}.
    voiceover / talking_head also take `template` (a look from /api/presets) and `use_case` (a video type);
    voiceover can take a typed `script` (+ `voice`, `voice_speed`) instead of an audio file."""
    if mode == "property_tour":
        return await _create_tour(title, photos or [], music, tour_options)
    if mode == "video_tour":
        return await _create_video_tour(title, clip_uploads, music, tour_options)
    if mode not in ("voiceover", "talking_head"):
        raise HTTPException(status_code=400, detail="Unknown mode.")
    if pdf is not None and not pdf.filename:
        pdf = None
    if pdf is not None and Path(pdf.filename or "").suffix.lower() != ".pdf":
        raise HTTPException(status_code=400, detail="The data file must be a PDF.")
    # Large files arrive as a finished chunked upload (see routes/uploads.py) instead of in this request.
    staged = None
    staged_id = video_upload if mode == "talking_head" else audio_upload
    if staged_id:
        staged = StagedUpload(staged_id)
    main = staged or (video if mode == "talking_head" else audio)
    script = tts.clean_script(script)
    if mode == "voiceover" and (main is None or not main.filename) and script:
        return await _create_from_script(title, script, voice, voice_speed, pdf, captions, template, use_case, energy)
    if main is None or not main.filename:
        raise HTTPException(status_code=400, detail="Upload the talking-head video." if mode == "talking_head" else "Upload the voice-over.")
    ext = Path(main.filename).suffix.lower()
    broll_photos = [p for p in (photos or []) if p.filename] if mode == "talking_head" else []
    if len(broll_photos) > broll.MAX_PHOTOS:
        raise HTTPException(status_code=400, detail=f"Upload at most {broll.MAX_PHOTOS} property photos.")
    for p in broll_photos:
        if Path(p.filename).suffix.lower() not in tour.IMAGE_EXTS:
            raise HTTPException(status_code=400, detail=f"{p.filename}: photos must be JPG, PNG or WEBP.")
    try:
        labels = json.loads(photo_labels) if photo_labels.strip() else []
        if not isinstance(labels, list):
            raise ValueError
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid photo labels.") from exc
    track = music_track if music_track == "none" or (
        music_track.startswith("builtin:") and music_track[8:] in tour.music_tracks()) else None
    if track is None:
        raise HTTPException(status_code=400, detail="Unknown music track.")
    if mode == "talking_head" and ext not in VIDEO_EXTS:
        raise HTTPException(status_code=400, detail="The video must be MP4, MOV, M4V, WEBM or MKV.")
    if mode == "voiceover" and ext not in AUDIO_EXTS:
        raise HTTPException(status_code=400, detail="Audio must be MP3, WAV, M4A, AAC, OGG or FLAC.")

    if _disk_full(jobs.JOBS_DIR):
        raise HTTPException(status_code=507, detail="The server's disk is almost full. Delete old videos and try again.")
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    try:
        if pdf is not None:
            await save_upload(pdf, d / "input.pdf")
        if mode == "talking_head":
            await save_upload(main, d / f"input_video{ext}", MAX_VIDEO_MB)
            for i, p in enumerate(broll_photos):
                dst = d / f"input_broll_{i}{Path(p.filename).suffix.lower()}"
                await save_upload(p, dst)
                _check_image(dst, p.filename)
        else:
            await save_upload(main, d / f"input_audio{ext}")
    except HTTPException:
        shutil.rmtree(d, ignore_errors=True)
        raise
    finally:
        if staged is not None:
            staged.discard()
    name = title.strip()[:120] or Path(main.filename).stem
    th_options = None
    if mode == "talking_head":
        th_options = {
            "remove_stumbles": remove_stumbles,
            # "word": one word at a time + big greeting / sign-off + stacked titles; "phrase": building phrases.
            "caption_style": caption_style if caption_style in ("word", "phrase") else "word",
            "clean_audio": clean_audio,
            "music": track,
            "music_volume": round(min(1.0, max(0.05, music_volume)), 2),
            "broll": [{"input": f"input_broll_{i}{Path(p.filename).suffix.lower()}", "name": p.filename,
                       "label": (str(labels[i]).strip()[:40] if i < len(labels) and str(labels[i]).strip()
                                 else broll.label_from_filename(p.filename))}
                      for i, p in enumerate(broll_photos)],
        }
    return jobs.create_job(job_id, name, pdf.filename if pdf else "", main.filename, captions, mode, cut_silences,
                           th_options=th_options, template=template, use_case=use_case, energy=energy)


async def _create_from_script(title: str, script: str, voice: str, speed: str, pdf: UploadFile | None, captions: bool,
                              template: str, use_case: str, energy: str = "dynamic") -> dict:
    """Voice-over video from a typed script: the voice is generated on the server (services/tts.py)."""
    if len(script) < 20:
        raise HTTPException(status_code=400, detail="The script is too short. Write at least a sentence or two.")
    if len(script) > tts.MAX_SCRIPT_CHARS:
        raise HTTPException(status_code=400, detail=f"The script is too long (max {tts.MAX_SCRIPT_CHARS} characters).")
    if _disk_full(jobs.JOBS_DIR):
        raise HTTPException(status_code=507, detail="The server's disk is almost full. Delete old videos and try again.")
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    try:
        if pdf is not None:
            await save_upload(pdf, d / "input.pdf")
    except HTTPException:
        shutil.rmtree(d, ignore_errors=True)
        raise
    (d / "script.txt").write_text(script, encoding="utf-8")
    name = title.strip()[:120] or " ".join(script.split()[:6])
    return jobs.create_job(job_id, name, pdf.filename if pdf else "", "Typed script", captions, "voiceover", False,
                           template=template, use_case=use_case, energy=energy,
                           tts_options={"voice": voice if voice in tts.VOICES else tts.DEFAULT_VOICE,
                                        "speed": speed if speed in tts.SPEEDS else "normal"})


@router.get("/presets")
def get_presets():
    """Looks, video types, voices and one-click changes for the website."""
    return presets.options(tts.voice_list())


@router.get("/voices/{voice_id}/preview")
def voice_preview(voice_id: str):
    try:
        path = tts.preview(voice_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Unknown voice.") from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"The voice preview is not available: {exc}") from exc
    return FileResponse(path, media_type="audio/wav")


MUSIC_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg"}
# Modes without scenes: no scene editor, no "Ask AI" revisions.
TOUR_MODES = ("property_tour", "video_tour")


def _check_image(path: Path, filename: str) -> None:
    """Pillow must be able to open the photo (catches renamed or broken files before the job starts)."""
    try:
        from PIL import Image
        with Image.open(path) as im:
            im.verify()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"{filename} is not a readable image.") from exc


async def _create_tour(title: str, photos: list[UploadFile], music: UploadFile | None, options: str) -> dict:
    photos = [p for p in photos if p.filename]
    if not photos:
        raise HTTPException(status_code=400, detail="Upload at least one photo.")
    if len(photos) > tour.MAX_PHOTOS:
        raise HTTPException(status_code=400, detail=f"Upload at most {tour.MAX_PHOTOS} photos.")
    for p in photos:
        if Path(p.filename).suffix.lower() not in tour.IMAGE_EXTS:
            raise HTTPException(status_code=400, detail=f"{p.filename}: photos must be JPG, PNG or WEBP.")
    if music is not None and not music.filename:
        music = None
    if music is not None and Path(music.filename).suffix.lower() not in MUSIC_EXTS:
        raise HTTPException(status_code=400, detail="Music must be MP3, WAV, M4A, AAC or OGG.")
    try:
        opts = json.loads(options) if options.strip() else {}
        if not isinstance(opts, dict):
            raise ValueError
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid tour settings.") from exc
    if _disk_full(jobs.JOBS_DIR):
        raise HTTPException(status_code=507, detail="The server's disk is almost full. Delete old videos and try again.")

    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    names = []
    try:
        for i, p in enumerate(photos):
            name = f"input_photo_{i}{Path(p.filename).suffix.lower()}"
            await save_upload(p, d / name)
            names.append(name)
        music_file = None
        if music is not None:
            music_file = f"input_music{Path(music.filename).suffix.lower()}"
            await save_upload(music, d / music_file)
        for name, p in zip(names, photos):
            _check_image(d / name, p.filename)
    except HTTPException:
        shutil.rmtree(d, ignore_errors=True)
        raise
    settings = tour.clean_settings(opts.get("settings"), has_music_upload=music_file is not None)
    shots = tour.clean_shots(opts.get("shots"), len(names))
    tour_input = {"photos": names, "shots": shots, "settings": settings, "music_file": music_file}
    name = title.strip()[:120] or "Property tour"
    return jobs.create_job(job_id, name, "", photos[0].filename, False, "property_tour", False,
                           tour_input=tour_input)


async def _create_video_tour(title: str, clip_uploads: str, music: UploadFile | None, options: str) -> dict:
    """Walkthrough clips arrive as finished chunked uploads (clip_uploads = JSON list of upload ids, in
    play order); settings in tour_options = JSON {"settings": {...}}."""
    try:
        ids = json.loads(clip_uploads) if clip_uploads.strip() else []
        opts = json.loads(options) if options.strip() else {}
        if not isinstance(ids, list) or not isinstance(opts, dict):
            raise ValueError
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid video tour settings.") from exc
    if not ids:
        raise HTTPException(status_code=400, detail="Upload at least one video of the property.")
    if len(ids) > video_tour.MAX_CLIPS:
        raise HTTPException(status_code=400, detail=f"Upload at most {video_tour.MAX_CLIPS} videos.")
    staged = [StagedUpload(str(i)) for i in ids]
    for s in staged:
        if Path(s.filename).suffix.lower() not in video_tour.VIDEO_EXTS:
            for x in staged:
                x.discard()
            raise HTTPException(status_code=400, detail=f"{s.filename}: videos must be MP4, MOV, M4V, WEBM or MKV.")
    if music is not None and not music.filename:
        music = None
    if music is not None and Path(music.filename).suffix.lower() not in MUSIC_EXTS:
        raise HTTPException(status_code=400, detail="Music must be MP3, WAV, M4A, AAC or OGG.")
    if _disk_full(jobs.JOBS_DIR):
        raise HTTPException(status_code=507, detail="The server's disk is almost full. Delete old videos and try again.")

    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    names = []
    try:
        for i, s in enumerate(staged):
            name = f"input_clip_{i}{Path(s.filename).suffix.lower()}"
            await save_upload(s, d / name, MAX_VIDEO_MB)
            names.append(name)
            try:
                video_tour.probe(d / name)
            except RuntimeError as exc:
                raise HTTPException(status_code=400, detail=f"{s.filename}: this is not a video that can be read.") from exc
        music_file = None
        if music is not None:
            music_file = f"input_music{Path(music.filename).suffix.lower()}"
            await save_upload(music, d / music_file)
    except HTTPException:
        shutil.rmtree(d, ignore_errors=True)
        raise
    finally:
        for s in staged:
            s.discard()
    settings = video_tour.clean_settings(opts.get("settings"), has_music_upload=music_file is not None)
    name = title.strip()[:120] or "Video tour"
    video_input = {"clips": names, "settings": settings, "music_file": music_file}
    return jobs.create_job(job_id, name, "", staged[0].filename, False, "video_tour", False, tour_input=video_input)


@router.get("/video-tour/options")
def video_tour_options():
    return {"music": video_tour.music_tracks(), "lengths": video_tour.LENGTHS, "max_clips": video_tour.MAX_CLIPS,
            "defaults": video_tour.DEFAULT_SETTINGS}


@router.get("/tour/options")
def tour_options():
    return {"moves": tour.MOVES, "transitions": tour.TRANSITIONS, "looks": tour.LOOKS, "formats": list(tour.FORMATS),
            "motions": tour.MOTIONS,
            "music": tour.music_tracks(), "max_photos": tour.MAX_PHOTOS, "defaults": tour.DEFAULT_SETTINGS}


class TourEdit(BaseModel):
    shots: list[dict]
    settings: dict
    note: str = ""


@router.get("/jobs/{job_id}/tour")
def get_tour(job_id: str):
    job = _job_or_404(job_id)
    if job.get("mode") != "property_tour":
        raise HTTPException(status_code=409, detail="This video is not a property tour.")
    if not job.get("current_version"):
        raise HTTPException(status_code=409, detail="The first version is not finished yet.")
    data = jobs.tour_data(job_id)
    photos = [{"index": i, "url": f"/media/{job_id}/{p['file']}", "width": p["width"], "height": p["height"],
               "depth": bool(p.get("depth")), "name": p.get("name", "")} for i, p in enumerate(data["photos"])]
    settings = {k: v for k, v in data["settings"].items() if k != "music_file"}
    # Tours made before the real-photo camera existed keep their full 3D look when they are edited.
    if "motion" not in settings:
        settings.update(motion="depth", depth_strength=1.0)
    return {"photos": photos, "shots": data["shots"], "resolved": data["resolved"], "settings": settings,
            "has_music_upload": bool(data["settings"].get("music_file"))}


@router.post("/jobs/{job_id}/tour", status_code=202)
def edit_tour(job_id: str, body: TourEdit):
    job = _job_or_404(job_id)
    if job.get("mode") != "property_tour" or not job.get("current_version"):
        raise HTTPException(status_code=409, detail="This video cannot be edited as a tour yet.")
    data = jobs.tour_data(job_id)
    shots = tour.clean_shots(body.shots, len(data["photos"]))
    settings = tour.clean_settings(body.settings, has_music_upload=bool(data["settings"].get("music_file")))
    try:
        return jobs.queue_tour_revision(job_id, shots, settings, body.note or "Tour edit")
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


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
def download(job_id: str, format: str = ""):
    """format: "vertical" / "horizontal" for property tours rendered in both; empty = main video."""
    job = _job_or_404(job_id)
    name = f"video_v{job.get('current_version')}.mp4"
    version = next((v for v in job.get("versions", []) if v["number"] == job.get("current_version")), None)
    if format and version and format in (version.get("files") or {}):
        name = version["files"][format]
    path = jobs.job_dir(job_id) / name
    if job["status"] != "done" or not path.exists():
        raise HTTPException(status_code=404, detail="The video is not ready yet.")
    safe = "".join(c for c in job["title"] if c.isalnum() or c in " -_").strip() or "video"
    suffix = f" {format}" if format and version and format in (version.get("files") or {}) else ""
    return FileResponse(path, media_type="video/mp4", filename=f"{safe} v{job['current_version']}{suffix}.mp4")


# ---------- Edit cuts (talking head) ----------

@router.get("/jobs/{job_id}/cuts")
def get_cuts(job_id: str):
    """Every word of the original footage, the words cut now and the ones the clean-up suggested."""
    job = _job_or_404(job_id)
    data = jobs.cut_data(job_id) if job.get("mode") == "talking_head" else None
    if data is None:
        raise HTTPException(status_code=409, detail="Cuts can be edited for talking-head videos made after this feature was added.")
    return data


class CutsRequest(BaseModel):
    removed: list[int]
    removed_sounds: list[int] = []


@router.post("/jobs/{job_id}/cuts", status_code=202)
def set_cuts(job_id: str, body: CutsRequest):
    job = _job_or_404(job_id)
    data = jobs.cut_data(job_id) if job.get("mode") == "talking_head" else None
    if data is None:
        raise HTTPException(status_code=409, detail="Cuts can be edited for talking-head videos made after this feature was added.")
    if not data["can_edit"]:
        raise HTTPException(status_code=409, detail="The original video is no longer on the server, so the cuts cannot be changed.")
    n = len(data["words"])
    removed = sorted({i for i in body.removed if 0 <= i < n})
    if n and len(removed) >= n:
        raise HTTPException(status_code=400, detail="Keep at least a few words.")
    try:
        sounds = sorted({i for i in body.removed_sounds if 0 <= i < len(data["sounds"])})
        return jobs.queue_recut(job_id, removed, sounds)
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


# ---------- scenes & revisions ----------

@router.get("/jobs/{job_id}/plan")
def get_plan(job_id: str):
    job = _job_or_404(job_id)
    if job.get("mode") in TOUR_MODES:
        raise HTTPException(status_code=409, detail="Tours are edited with the tour editor.")
    if not job.get("current_version"):
        raise HTTPException(status_code=409, detail="The first version is not finished yet.")
    data = jobs.plan_data(job_id)
    return {
        "beats": [{"start": round(b["start"], 2), "end": round(b["end"], 2), "text": b["text"]} for b in data["beats"]],
        "scenes": data["scenes"],
        "look": data["look"],
        "mode": data["mode"],
        # B-roll photos of a talking-head video (for the scene editor's photo picker).
        "photos": [{"url": f"/media/{job_id}/{p['file']}", "label": p.get("label", "")} for p in data["photos"]],
    }


# Prepared "Ask AI" revisions, one per job. Kept in memory and in proposal.json so a restart
# does not lose a revision that is ready to apply.
_proposals: dict[str, dict] = {}
_proposal_lock = threading.Lock()


def _proposal_file(job_id: str) -> Path:
    return jobs.job_dir(job_id) / "proposal.json"


def _get_proposal(job_id: str) -> dict | None:
    """Call with _proposal_lock held."""
    if job_id in _proposals:
        return _proposals[job_id]
    path = _proposal_file(job_id)
    if not path.exists():
        return None
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return None
    if state.get("status") == "thinking":  # the server restarted while the AI was working
        state = {"status": "failed", "error": "The server restarted. Send the request again.",
                 "instruction": state.get("instruction", "")}
    _proposals[job_id] = state
    return state


def _set_proposal(job_id: str, state: dict | None) -> None:
    """Call with _proposal_lock held. None removes it."""
    path = _proposal_file(job_id)
    if state is None:
        _proposals.pop(job_id, None)
        path.unlink(missing_ok=True)
        return
    _proposals[job_id] = state
    if path.parent.exists():
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
        tmp.replace(path)


class ReviseRequest(BaseModel):
    instruction: str = ""
    action: str = ""          # a one-click change from presets.QUICK_ACTIONS (kind "ai"), or "scene"
    scene: int | None = None  # 1-based scene number for action "scene" (try another look for that scene)


def _run_proposal(job_id: str, instruction: str, label: str = "") -> None:
    try:
        data = jobs.plan_data(job_id)
        result = revise.propose(instruction, data["beats"], data["scenes"], data["look"], data["pdf_data"],
                                data["language"], data["mode"])
        state = {"status": "ready", **result}
    except Exception as exc:  # noqa: BLE001
        state = {"status": "failed", "error": str(exc)[:500], "instruction": instruction}
    state["label"] = label
    state["finished_at"] = time.time()
    with _proposal_lock:
        _set_proposal(job_id, state)


@router.post("/jobs/{job_id}/revise", status_code=202)
def start_revision(job_id: str, body: ReviseRequest):
    job = _job_or_404(job_id)
    if job.get("mode") in TOUR_MODES:
        raise HTTPException(status_code=409, detail="Tours are edited with the tour editor.")
    if job["status"] != "done":
        raise HTTPException(status_code=409, detail="Wait until the video is finished before revising it.")
    instruction = body.instruction.strip()
    label = ""
    if body.action == "scene":
        if not body.scene or body.scene < 1:
            raise HTTPException(status_code=400, detail="Pick a scene.")
        instruction, label = presets.scene_instruction(body.scene), f"New look for scene {body.scene}"
    elif body.action:
        act = presets.QUICK_BY_ID.get(body.action)
        if not act or act["kind"] != "ai" or job.get("mode") not in act["modes"]:
            raise HTTPException(status_code=400, detail="Unknown change.")
        instruction, label = act["instruction"], act["label"]
    if len(instruction) < 3:
        raise HTTPException(status_code=400, detail="Describe what should change.")
    with _proposal_lock:
        if (_get_proposal(job_id) or {}).get("status") == "thinking":
            raise HTTPException(status_code=409, detail="A revision is already being prepared.")
        state = {"status": "thinking", "instruction": instruction[:1000], "label": label, "started_at": time.time()}
        _set_proposal(job_id, state)
    threading.Thread(target=_run_proposal, args=(job_id, instruction[:1000], label), daemon=True).start()
    return state


@router.get("/jobs/{job_id}/revise")
def get_revision(job_id: str):
    _job_or_404(job_id)
    with _proposal_lock:
        return _get_proposal(job_id) or {"status": "none"}


@router.delete("/jobs/{job_id}/revise", status_code=204)
def discard_revision(job_id: str):
    _job_or_404(job_id)
    with _proposal_lock:
        _set_proposal(job_id, None)


class VersionRequest(BaseModel):
    from_proposal: bool = False
    scenes: list[dict] | None = None
    captions: bool | None = None
    template: str | None = None  # a look id: re-render the current scenes in another style
    energy: str | None = None    # "calm" / "dynamic" / "hype": re-render the current scenes with other motion
    note: str = ""


@router.post("/jobs/{job_id}/versions", status_code=202)
def create_version(job_id: str, body: VersionRequest):
    if _job_or_404(job_id).get("mode") in TOUR_MODES:
        raise HTTPException(status_code=409, detail="Tours are edited with the tour editor.")
    data = jobs.plan_data(job_id)
    if body.from_proposal:
        with _proposal_lock:
            prop = _get_proposal(job_id)
        if not prop or prop.get("status") != "ready":
            raise HTTPException(status_code=409, detail="There is no prepared revision to apply.")
        scenes, captions, note = prop["scenes"], prop["captions"], prop.get("label") or prop["instruction"]
    elif body.scenes is None and (body.template is not None or body.captions is not None or body.energy is not None):
        # One-click look, energy or subtitle change: same scenes, new style / motion / subtitles.
        if body.template is not None and body.template not in presets.STYLE_IDS:
            raise HTTPException(status_code=400, detail="Unknown style.")
        if body.energy is not None and body.energy not in presets.ENERGY_IDS:
            raise HTTPException(status_code=400, detail="Unknown energy.")
        scenes = data["scenes"]
        captions = data["look"]["captions"] if body.captions is None else body.captions
        name = next((s["name"] for s in presets.STYLES if s["id"] == body.template), "")
        energy_name = next((e["name"] for e in presets.ENERGIES if e["id"] == body.energy), "")
        note = body.note or (f"Style: {name}" if body.template else f"Energy: {energy_name}" if body.energy
                             else ("Subtitles on" if captions else "Subtitles off"))
    else:
        if body.scenes is None or len(body.scenes) != len(data["beats"]):
            raise HTTPException(status_code=400, detail="The scene list does not match this video.")
        scenes = revise.clean_scenes(body.scenes, data["beats"], [], data["mode"], original=data["scenes"])
        captions = data["look"]["captions"] if body.captions is None else body.captions
        note = body.note or "Manual edit"
    try:
        job = jobs.queue_revision(job_id, scenes, captions, note, body.template, body.energy)
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    with _proposal_lock:
        _set_proposal(job_id, None)
    return job


@router.post("/jobs/{job_id}/versions/{number}/restore")
def restore(job_id: str, number: int):
    job = jobs.restore_version(job_id, number)
    if not job:
        raise HTTPException(status_code=409, detail="That version cannot be restored right now.")
    return job
