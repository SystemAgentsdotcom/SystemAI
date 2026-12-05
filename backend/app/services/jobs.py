"""Job store and the single background worker.

A job = one narration → video project. Every render (the first one and each revision) creates a
numbered version (scenes_vN.json + video_vN.mp4), so earlier versions can be restored.
"""
from __future__ import annotations

import json
import logging
import os
import queue
import shutil
import threading
import time
import traceback
import uuid
from pathlib import Path

from app.config import JOB_RETENTION_DAYS, JOBS_DIR, MAX_PAGES, RENDERER_DIR, THEME
from app.services import broll, checks, cuts, depth, face, media, presets, tour, trim, tts, video_tour
from app.services.beats import make_beats
from app.services.pdf_data import extract_data
from app.services.planner import plan_scenes, plan_talking_head
from app.services.render import build_props, build_th_props, internal_media_url, run_render, write_json
from app.services.transcribe import transcribe

log = logging.getLogger("jobs")

_lock = threading.RLock()
_jobs: dict[str, dict] = {}
_queue: "queue.Queue[tuple[str, str, dict]]" = queue.Queue()

# Progress ranges per pipeline step (first render).
STEPS = {
    "voice": (0, 8, "Recording the voice-over"),
    "pdf": (8, 9, "Reading PDF data"),
    "audio": (9, 10, "Preparing audio"),
    "transcribe": (10, 32, "Listening to the narration"),
    "plan": (32, 45, "AI is planning scenes & charts"),
    "render": (45, 98, "Animating"),
    "finish": (98, 100, "Finishing"),
}

# Talking-head mode (speaker footage).
TH_STEPS = {
    "pdf": (1, 3, "Reading PDF data"),
    "photos": (3, 5, "Preparing the property photos"),
    "audio": (5, 7, "Reading the video's audio"),
    "transcribe": (7, 22, "Listening to the speaker"),
    "video": (22, 34, "Framing & cleaning the footage"),
    "plan": (34, 44, "AI is planning the edit"),
    "render": (44, 96, "Editing & animating"),
    "check": (96, 99, "Checking the result"),
    "finish": (99, 100, "Finishing"),
}
TH_BEAT_SECONDS = 4.0

# Video tour mode (raw walkthrough footage).
VIDEO_TOUR_STEPS = {
    "analyse": (2, 25, "Watching the footage: shake, sharpness, light"),
    "music": (25, 28, "Finding the beat of the music"),
    "edit": (28, 98, "Stabilising, editing & cutting to the beat"),
    "join": (98, 99, "Finishing the tour"),
    "finish": (99, 100, "Finishing"),
}

# Property tour mode (listing photos).
TOUR_STEPS = {
    "photos": (2, 22, "Cleaning & upscaling the photos"),
    "depth": (22, 34, "AI is measuring depth in each photo"),
    "plan": (34, 36, "Planning the camera moves"),
    "render": (36, 98, "Filming the tour"),
    "finish": (98, 100, "Finishing"),
}


def job_dir(job_id: str) -> Path:
    return JOBS_DIR / job_id


def _save(job: dict) -> None:
    path = job_dir(job["id"]) / "job.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def _update(job_id: str, **fields) -> dict:
    with _lock:
        job = _jobs[job_id]
        job.update(fields)
        job["updated_at"] = time.time()
        _save(job)
        return dict(job)


def _step(job_id: str, step: str, fraction: float = 0.0, steps: dict = STEPS) -> None:
    lo, hi, label = steps[step]
    _update(job_id, stage=label, progress=round(lo + (hi - lo) * max(0.0, min(1.0, fraction)), 1))


def new_job_id() -> str:
    return uuid.uuid4().hex


# ---------- public API ----------

def create_job(job_id: str, title: str, pdf_name: str, audio_name: str, captions: bool = True,
               mode: str = "voiceover", cut_silences: bool = True, tour_input: dict | None = None,
               th_options: dict | None = None, template: str | None = None, use_case: str = "auto",
               tts_options: dict | None = None, energy: str | None = None) -> dict:
    """mode: "voiceover" (audio → motion graphics), "talking_head" (speaker footage + overlays) or
    "property_tour" (listing photos → cinematic tour; tour_input = {photos, shots, settings}).
    For talking-head jobs audio_name is the uploaded video's file name."""
    now = time.time()
    job = {
        "id": job_id,
        "title": title,
        "mode": mode,
        "cut_silences": cut_silences,
        "seconds_removed": None,
        "template": presets.style_or_default(template),
        "energy": presets.energy_or_default(energy),
        "use_case": presets.use(use_case)["id"],
        "captions": captions,
        "status": "queued",
        "stage": "Waiting in queue",
        "progress": 0,
        "created_at": now,
        "updated_at": now,
        "pdf_name": pdf_name,
        "audio_name": audio_name,
        "error": None,
        "video_url": None,
        "thumbnail_url": None,
        "duration_seconds": None,
        "scenes": None,
        "planner": None,
        "language": None,
        "versions": [],
        "current_version": None,
        "pending_render": None,
    }
    if tour_input is not None and mode == "video_tour":
        job["video_input"] = tour_input
        job["clips"] = len(tour_input["clips"])
    elif tour_input is not None:
        job["tour_input"] = tour_input
        job["photos"] = len(tour_input["photos"])
    if th_options is not None:
        job["th_options"] = th_options
        job["photos"] = len(th_options["broll"])
    if tts_options is not None:
        job["tts_options"] = tts_options
    with _lock:
        _jobs[job_id] = job
        _save(job)
    _queue.put(("job", job_id, {}))
    return dict(job)


def list_jobs() -> list[dict]:
    with _lock:
        return sorted((dict(j) for j in _jobs.values()), key=lambda j: j["created_at"], reverse=True)


def get_job(job_id: str) -> dict | None:
    with _lock:
        job = _jobs.get(job_id)
        return dict(job) if job else None


def delete_job(job_id: str) -> bool:
    with _lock:
        job = _jobs.get(job_id)
        if not job or job["status"] == "processing":
            return False
        _jobs.pop(job_id)
    shutil.rmtree(job_dir(job_id), ignore_errors=True)
    return True


def retry_job(job_id: str) -> dict | None:
    with _lock:
        job = _jobs.get(job_id)
        if not job or job["status"] != "failed":
            return None
    if job.get("pending_render"):  # a failed revision: render it again
        job = _update(job_id, status="queued", stage="Waiting in queue", progress=0, error=None)
        _queue.put(("render", job_id, job["pending_render"]))
        return job
    if job.get("versions"):  # failed revision whose request was lost: just go back to the last good version
        return _update(job_id, status="done", stage="Ready", progress=100, error=None)
    job = _update(job_id, status="queued", stage="Waiting in queue", progress=0, error=None)
    _queue.put(("job", job_id, {}))
    return job


def plan_data(job_id: str) -> dict:
    """Beats, scenes of the current version, PDF data and look; used by the revision tools."""
    job = get_job(job_id)
    d = job_dir(job_id)
    plan = json.loads((d / "plan.json").read_text(encoding="utf-8"))
    current = json.loads((d / f"scenes_v{job['current_version']}.json").read_text(encoding="utf-8"))
    return {
        "beats": plan["beats"],
        "pdf_data": plan.get("pdf_data"),
        "scenes": current["scenes"],
        "look": {"template": current["template"], "captions": current["captions"],
                 "energy": current.get("energy") or job.get("energy") or presets.DEFAULT_ENERGY},
        "language": job.get("language"),
        "mode": job.get("mode", "voiceover"),
        "photos": plan.get("photos") or [],
    }


def tour_data(job_id: str) -> dict:
    """Photos, shots and settings of the current version of a property tour."""
    job = get_job(job_id)
    d = job_dir(job_id)
    plan = json.loads((d / "tour.json").read_text(encoding="utf-8"))
    current = json.loads((d / f"scenes_v{job['current_version']}.json").read_text(encoding="utf-8"))
    return {"photos": plan["photos"], "shots": current["shots"], "settings": current["settings"],
            "resolved": current.get("resolved") or [s["move"] for s in current["shots"]]}


def _queue_render(job_id: str, payload: dict) -> dict:
    """Queues a re-render. Check and update happen under one lock, so two quick clicks can't both
    queue a render of the same video."""
    with _lock:
        job = _jobs.get(job_id)
        if not job or job["status"] in ("queued", "processing"):
            raise RuntimeError("This video is still being processed. Wait until it is finished.")
        job = _update(job_id, status="queued", stage="Waiting in queue", progress=0, error=None, pending_render=payload)
    _queue.put(("render", job_id, payload))
    return job


def queue_tour_revision(job_id: str, shots: list[dict], settings: dict, note: str) -> dict:
    return _queue_render(job_id, {"shots": shots, "settings": settings, "note": note[:300]})


def queue_revision(job_id: str, scenes: list[dict], captions: bool, note: str, template: str | None = None,
                   energy: str | None = None) -> dict:
    job = get_job(job_id) or {}
    if template is None:
        template = job.get("template") or THEME
    if energy is None:
        energy = job.get("energy")
    return _queue_render(job_id, {"scenes": scenes, "template": presets.style_or_default(template), "captions": captions,
                                  "note": note[:300], "energy": presets.energy_or_default(energy)})


def restore_version(job_id: str, number: int) -> dict | None:
    job = get_job(job_id)
    if not job or job["status"] in ("queued", "processing"):
        return None
    v = next((v for v in job["versions"] if v["number"] == number), None)
    if not v:
        return None
    return _update(job_id, current_version=number, video_url=v["video_url"], thumbnail_url=v["thumbnail_url"],
                   template=v["template"], captions=v["captions"], scenes=v["scenes"], outputs=v.get("outputs"),
                   energy=v.get("energy") or job.get("energy"),
                   checks=v.get("checks"))


# ---------- rendering ----------

def _render_version(job_id: str, scenes: list[dict], template: str, captions: bool, note: str,
                    progress=None, energy: str | None = None) -> None:
    d = job_dir(job_id)
    job = get_job(job_id)
    energy = presets.energy_or_default(energy or job.get("energy"))
    plan = json.loads((d / "plan.json").read_text(encoding="utf-8"))
    words = json.loads((d / "transcript.json").read_text(encoding="utf-8"))
    number = max([v["number"] for v in job["versions"]], default=0) + 1
    write_json({"scenes": scenes, "template": template, "captions": captions, "note": note, "energy": energy}, d / f"scenes_v{number}.json")
    th = job.get("mode") == "talking_head"
    if th:
        opts = job.get("th_options") or {}
        music = {"src": opts["music"], "volume": opts.get("music_volume", 0.5)} if opts.get("music", "none") != "none" else None
        photos = [{"src": internal_media_url(job_id, p["file"]), "aspect": round(p["width"] / max(1, p["height"]), 4),
                   "label": p.get("label", "")} for p in plan.get("photos") or []]
        props = build_th_props(job_id, plan["beats"], scenes, words, job["duration_seconds"], job.get("language"),
                               captions, face_y=plan.get("face_y", 0.36), photos=photos, music=music,
                               caption_style=opts.get("caption_style", "phrase"), template=template,
                               jumps=cuts.jump_points(plan.get("cuts")))
    else:
        props = build_props(job_id, plan["beats"], scenes, words, job["duration_seconds"], job.get("language"),
                            captions, template, energy)
    write_json(props, d / f"props_v{number}.json")
    out = d / f"video_v{number}.mp4"
    out.unlink(missing_ok=True)
    run_render(d / f"props_v{number}.json", out, progress or (lambda f: _update(job_id, stage="Rendering revision", progress=round(5 + 90 * f, 1))))

    thumb_url = None
    try:
        media.make_thumbnail(out, d / f"thumb_v{number}.jpg", min(1.5, job["duration_seconds"] / 2))
        thumb_url = f"/media/{job_id}/thumb_v{number}.jpg"
    except Exception:  # noqa: BLE001 - optional
        pass
    report = None
    if th:
        _update(job_id, stage="Checking the result")
        try:
            report = checks.run(out, plan, scenes, words, job["duration_seconds"], job)
        except Exception:  # noqa: BLE001 - the report is a bonus, never a failure
            log.exception("Checks failed for %s", job_id)
    version = {"number": number, "created_at": time.time(), "note": note, "template": template, "captions": captions,
               "video_url": f"/media/{job_id}/video_v{number}.mp4", "thumbnail_url": thumb_url, "scenes": len(scenes),
               "checks": report, "energy": energy}
    _update(job_id, status="done", stage="Ready", progress=100, versions=job["versions"] + [version], current_version=number,
            video_url=version["video_url"], thumbnail_url=thumb_url, template=template, captions=captions,
            scenes=len(scenes), pending_render=None, checks=report, energy=energy)


def _process_talking_head(job_id: str) -> None:
    d = job_dir(job_id)
    job = get_job(job_id)
    step = lambda name, f=0.0: _step(job_id, name, f, TH_STEPS)  # noqa: E731

    step("pdf")
    pdf_data = extract_data(d / "input.pdf", MAX_PAGES) if (d / "input.pdf").exists() else None
    opts = job.get("th_options") or {}

    step("photos")
    photos = []
    for i, ph in enumerate(opts.get("broll") or []):
        width, height = tour.prepare_photo(d / ph["input"], d / f"broll_{i}.jpg", enhance=True)
        photos.append({"file": f"broll_{i}.jpg", "width": width, "height": height, "label": ph.get("label", ""),
                       "name": ph.get("name", "")})
        step("photos", (i + 1) / len(opts["broll"]))

    step("audio")
    src = next(d.glob("input_video.*"))
    info = media.probe_video(src)
    if not info["has_audio"]:
        raise RuntimeError("The video has no sound. Talking-head mode needs the speaker's voice.")
    speech = d / "speech_16k.wav"
    media.speech_wav(src, speech)

    step("transcribe")
    words, language = transcribe(speech, info["duration"], lambda f: step("transcribe", f),
                                 verbatim=opts.get("remove_stumbles", False))
    quiet = media.find_silences(speech)  # used to cut pauses (when on) and to find sounds without words
    speech.unlink(missing_ok=True)
    _update(job_id, language=language)

    step("video")
    found = face.detect(src, info["width"], info["height"], info["duration"])
    stumbles = opts.get("remove_stumbles", False)
    suggested: set[int] = set()
    ai_phrases = 0
    if stumbles:
        suggested = cuts.find_stumbles(words)
        ai_drop, ai_phrases = trim.find_unneeded(words, suggested)
        suggested |= ai_drop
    # Everything needed to cut the footage again later (Edit cuts): the original stays on disk too.
    write_json({"words": words, "suggested": sorted(suggested), "removed": sorted(suggested), "quiet": quiet,
                "sounds": cuts.untranscribed_sounds(words, quiet, info["duration"]), "removed_sounds": [],
                "duration": info["duration"], "width": info["width"], "height": info["height"], "face": found,
                "ai_phrases": ai_phrases}, d / "cuts.json")
    _cut_plan_render(job_id, sorted(suggested), "First version", step, pdf_data=pdf_data, photos=photos)


def _cut_plan_render(job_id: str, removed: list[int], note: str, step, pdf_data=None, photos=None,
                     removed_sounds: list[int] | None = None) -> None:
    """Cuts the original footage (pauses + the `removed` words), prepares the working copy, plans the
    scenes for the new timing and renders a version. Used for the first version and for Edit cuts."""
    d = job_dir(job_id)
    job = get_job(job_id)
    opts = job.get("th_options") or {}
    data = json.loads((d / "cuts.json").read_text(encoding="utf-8"))
    src = next(d.glob("input_video.*"), None)
    if src is None:
        raise RuntimeError("The original video is no longer on the server, so the cuts cannot be changed.")
    if pdf_data is None or photos is None:
        old = json.loads((d / "plan.json").read_text(encoding="utf-8")) if (d / "plan.json").exists() else {}
        pdf_data = old.get("pdf_data") if pdf_data is None else pdf_data
        photos = (old.get("photos") or []) if photos is None else photos
    words_all, duration_in, found = data["words"], data["duration"], data.get("face")
    sounds = data.get("sounds") or []
    if removed_sounds is None:
        removed_sounds = data.get("removed_sounds") or []
    removed_sounds = sorted({i for i in removed_sounds if 0 <= i < len(sounds)})
    keep, words, dropped = cuts.cut_plan(words_all, duration_in, job.get("cut_silences", True), False,
                                         data.get("quiet"), extra_drop=set(removed),
                                         extra_spans=[sounds[i] for i in removed_sounds])
    media.make_proxy(src, d / "proxy.mp4", keep, lambda f: step("video", f),
                     crop_x=face.crop_x(found, data["width"], data["height"]), clean_voice=opts.get("clean_audio", False))
    if keep:
        words = cuts.remap_words(words, keep)
    duration = media.audio_duration(d / "proxy.mp4")
    (d / "transcript.json").write_text(json.dumps(words, ensure_ascii=False), encoding="utf-8")
    data["removed"] = sorted(removed)
    data["removed_sounds"] = removed_sounds
    write_json(data, d / "cuts.json")
    _update(job_id, duration_seconds=round(duration, 2), seconds_removed=round(duration_in - duration, 1) if keep else 0)

    step("plan")
    beats = make_beats(words, duration, target=TH_BEAT_SECONDS)
    scenes, planner = plan_talking_head(beats, pdf_data, job.get("language"), presets.use(job.get("use_case"))["brief"])
    scenes = broll.assign(scenes, beats, photos)
    write_json({"planner": planner, "beats": beats, "scenes": scenes, "pdf_data": pdf_data, "cuts": keep, "photos": photos,
                "face": found, "face_y": face.face_y_in_frame(found, data["width"], data["height"]),
                "stumbles_removed": dropped, "ai_phrases_removed": data.get("ai_phrases", 0) if note == "First version" else 0},
               d / "plan.json")
    _update(job_id, scenes=len(scenes), planner=planner)

    step("render")
    _render_version(job_id, scenes, job["template"], job.get("captions", True), note,
                    progress=lambda f: step("render", f))


def queue_recut(job_id: str, removed: list[int], removed_sounds: list[int] | None = None) -> dict:
    """Edit cuts: cut the original footage again with the user's choice of removed words and sounds."""
    return _queue_render(job_id, {"recut": sorted(set(removed)), "recut_sounds": sorted(set(removed_sounds or [])),
                                  "note": "Edited cuts"})


def cut_data(job_id: str) -> dict | None:
    """Words of the original footage with the current and the suggested cuts (None for older videos)."""
    d = job_dir(job_id)
    if not (d / "cuts.json").exists():
        return None
    data = json.loads((d / "cuts.json").read_text(encoding="utf-8"))
    src = next(d.glob("input_video.*"), None)
    return {"words": data["words"], "removed": data.get("removed", []), "suggested": data.get("suggested", []),
            "sounds": data.get("sounds") or [], "removed_sounds": data.get("removed_sounds") or [],
            "pauses_cut": bool((get_job(job_id) or {}).get("cut_silences", True)),
            "duration": data["duration"], "can_edit": src is not None,
            "video_url": f"/media/{job_id}/{src.name}" if src is not None else None}


def _render_tour_version(job_id: str, shots: list[dict], settings: dict, note: str, progress=None) -> None:
    """Renders every requested format (vertical / horizontal) as one numbered version."""
    d = job_dir(job_id)
    job = get_job(job_id)
    plan = json.loads((d / "tour.json").read_text(encoding="utf-8"))
    photos = plan["photos"]
    number = max([v["number"] for v in job["versions"]], default=0) + 1
    report = progress or (lambda f: _update(job_id, stage="Rendering revision", progress=round(5 + 90 * f, 1)))
    # "auto" moves are chosen per format; the editor also sees what the main format used.
    primary = tour.FORMATS[settings["formats"][0]]
    resolved = tour.resolve_moves(shots, photos, primary[0] / primary[1], settings.get("style", "classic"))
    # Settings saved by an older or newer version (e.g. the removed "walk" transition) fall back to defaults.
    settings = {**tour.clean_settings(settings, bool(plan.get("music_file"))), "music_file": plan.get("music_file")}
    write_json({"shots": shots, "resolved": [s["move"] for s in resolved], "settings": settings, "note": note},
               d / f"scenes_v{number}.json")

    url = lambda name: internal_media_url(job_id, name)  # noqa: E731
    outputs, files = {}, {}
    formats = settings["formats"]
    duration = 0.0
    for i, fmt in enumerate(formats):
        props = tour.build_props(shots, photos, settings, fmt, url)
        duration = props["durationInFrames"] / props["fps"]
        write_json(props, d / f"props_v{number}_{fmt}.json")
        name = f"video_v{number}.mp4" if i == 0 else f"video_v{number}_{fmt}.mp4"
        out = d / name
        out.unlink(missing_ok=True)
        run_render(d / f"props_v{number}_{fmt}.json", out, lambda f, i=i: report((i + f) / len(formats)))
        outputs[fmt] = f"/media/{job_id}/{name}"
        files[fmt] = name

    thumb_url = None
    try:
        media.make_thumbnail(d / files[formats[0]], d / f"thumb_v{number}.jpg", min(1.5, duration / 2))
        thumb_url = f"/media/{job_id}/thumb_v{number}.jpg"
    except Exception:  # noqa: BLE001 - optional
        pass
    version = {"number": number, "created_at": time.time(), "note": note, "template": job["template"], "captions": False,
               "video_url": outputs[formats[0]], "thumbnail_url": thumb_url, "scenes": len(shots),
               "outputs": outputs, "files": files}
    _update(job_id, status="done", stage="Ready", progress=100, versions=job["versions"] + [version], current_version=number,
            video_url=version["video_url"], thumbnail_url=thumb_url, scenes=len(shots), outputs=outputs,
            duration_seconds=round(duration, 2), pending_render=None)


def _process_video_tour(job_id: str) -> None:
    d = job_dir(job_id)
    job = get_job(job_id)
    data = job["video_input"]
    settings = data["settings"]
    step = lambda name, f=0.0: _step(job_id, name, f, VIDEO_TOUR_STEPS)  # noqa: E731
    music = None
    if settings["music"] == "upload" and data.get("music_file"):
        music = d / data["music_file"]
    elif settings["music"].startswith("builtin:"):
        music = RENDERER_DIR / "public" / "music" / f"{settings['music'][8:]}.mp3"
        music = music if music.exists() else None
    number = 1
    files = {fmt: (f"video_v{number}.mp4" if i == 0 else f"video_v{number}_{fmt}.mp4")
             for i, fmt in enumerate(settings["formats"])}
    result = video_tour.make([d / c for c in data["clips"]], settings, music, d / "work",
                             {fmt: d / name for fmt, name in files.items()}, step)
    write_json({**result, "settings": settings}, d / "video_tour.json")
    outputs = {fmt: f"/media/{job_id}/{name}" for fmt, name in files.items()}
    first = settings["formats"][0]
    thumb_url = None
    try:
        media.make_thumbnail(d / files[first], d / f"thumb_v{number}.jpg", min(1.5, result["duration"] / 2))
        thumb_url = f"/media/{job_id}/thumb_v{number}.jpg"
    except Exception:  # noqa: BLE001 - optional
        pass
    shutil.rmtree(d / "work", ignore_errors=True)
    version = {"number": number, "created_at": time.time(), "note": "First version", "template": job["template"],
               "captions": False, "video_url": outputs[first], "thumbnail_url": thumb_url,
               "scenes": len(result["cuts"]), "outputs": outputs, "files": files}
    _update(job_id, status="done", stage="Ready", progress=100, versions=[version], current_version=number,
            video_url=outputs[first], thumbnail_url=thumb_url, scenes=len(result["cuts"]), outputs=outputs,
            duration_seconds=result["duration"], pending_render=None)


def _process_tour(job_id: str) -> None:
    d = job_dir(job_id)
    job = get_job(job_id)
    data = job["tour_input"]
    step = lambda name, f=0.0: _step(job_id, name, f, TOUR_STEPS)  # noqa: E731

    step("photos")
    photos = []
    enhance_on = (data.get("settings") or {}).get("enhance", True)
    for i, name in enumerate(data["photos"]):
        info: dict = {}
        width, height = tour.prepare_photo(d / name, d / f"photo_{i}.jpg", enhance=enhance_on, report=info)
        photos.append({"file": f"photo_{i}.jpg", "depth": None, "width": width, "height": height, "name": name,
                       "enhanced": {k: info[k] for k in ("upscaled", "denoised", "source") if k in info} or None})
        step("photos", (i + 1) / len(data["photos"]))

    step("depth")
    for i, p in enumerate(photos):
        if depth.estimate(d / p["file"], d / f"depth_{i}.png"):
            p["depth"] = f"depth_{i}.png"
        step("depth", (i + 1) / len(photos))

    step("plan")
    write_json({"photos": photos, "music_file": data.get("music_file"),
                "depth_model": "midas-v2.1-small" if any(p["depth"] for p in photos) else None}, d / "tour.json")
    _update(job_id, scenes=len(data["shots"]), planner="depth" if any(p["depth"] for p in photos) else "flat")

    step("render")
    _render_tour_version(job_id, data["shots"], data["settings"], "First version", progress=lambda f: step("render", f))


# Uploads that are only needed to make the first version; later versions use the prepared copies
# (proxy.mp4, audio.wav, photo_N.jpg, broll_N.jpg). A phone video can be 2 GB, so they are removed
# once the first version exists.
_ORIGINALS = ("input_video.*", "input_audio.*", "input_photo_*", "input_broll_*", "input_clip_*")
KEEP_TH_ORIGINAL = os.getenv("KEEP_TALKING_HEAD_ORIGINAL", "1").strip().lower() not in ("0", "false", "no", "off")


def _drop_originals(job_id: str) -> None:
    d = job_dir(job_id)
    keep = set()
    # Talking head: the original footage stays, so the cuts can be edited later (Edit cuts).
    if (get_job(job_id) or {}).get("mode") == "talking_head" and KEEP_TH_ORIGINAL:
        keep.add("input_video.*")
    for pattern in _ORIGINALS:
        if pattern in keep:
            continue
        for path in d.glob(pattern):
            path.unlink(missing_ok=True)


def _process(job_id: str) -> None:
    _process_mode(job_id)
    if (get_job(job_id) or {}).get("status") == "done":
        _drop_originals(job_id)


def _process_mode(job_id: str) -> None:
    d = job_dir(job_id)
    job = get_job(job_id)
    _update(job_id, status="processing", error=None)
    if job.get("mode") == "talking_head":
        _process_talking_head(job_id)
        return
    if job.get("mode") == "property_tour":
        _process_tour(job_id)
        return
    if job.get("mode") == "video_tour":
        _process_video_tour(job_id)
        return

    # Typed script: the voice is generated here, and the words and their times come with it.
    tts_opts = job.get("tts_options")
    script_words = None
    if tts_opts:
        _step(job_id, "voice")
        script = (d / "script.txt").read_text(encoding="utf-8")
        _, script_words = tts.synthesize(script, d / "input_audio.wav", tts_opts.get("voice", tts.DEFAULT_VOICE),
                                         tts_opts.get("speed", "normal"), progress=lambda f: _step(job_id, "voice", f))

    _step(job_id, "pdf")
    pdf_data = extract_data(d / "input.pdf", MAX_PAGES) if (d / "input.pdf").exists() else None

    _step(job_id, "audio")
    audio_src = next(d.glob("input_audio.*"))
    wav = d / "audio.wav"
    media.normalize_audio(audio_src, wav)
    speech = d / "speech_16k.wav"
    media.speech_wav(wav, speech)
    duration = media.audio_duration(wav)
    _update(job_id, duration_seconds=round(duration, 2))

    _step(job_id, "transcribe")
    if script_words is not None:
        words, language = script_words, "en"
    else:
        words, language = transcribe(speech, duration, lambda f: _step(job_id, "transcribe", f))
    speech.unlink(missing_ok=True)
    (d / "transcript.json").write_text(json.dumps(words, ensure_ascii=False), encoding="utf-8")
    _update(job_id, language=language)

    _step(job_id, "plan")
    beats = make_beats(words, duration, target=6.5)
    scenes, planner = plan_scenes(beats, pdf_data, language, presets.use(job.get("use_case"))["brief"],
                                  presets.energy_or_default(job.get("energy")))
    write_json({"planner": planner, "beats": beats, "scenes": scenes, "pdf_data": pdf_data}, d / "plan.json")
    _update(job_id, scenes=len(scenes), planner=planner)

    _step(job_id, "render")
    _render_version(job_id, scenes, job["template"], job.get("captions", True), "First version",
                    progress=lambda f: _step(job_id, "render", f))


def _worker() -> None:
    while True:
        kind, item_id, payload = _queue.get()
        try:
            if get_job(item_id):
                if kind == "job":
                    _process(item_id)
                else:
                    _update(item_id, status="processing", stage="Rendering revision", progress=2)
                    if "recut" in payload:
                        step = lambda name, f=0.0, jid=item_id: _step(jid, name, f, TH_STEPS)  # noqa: E731
                        step("video")
                        _cut_plan_render(item_id, payload["recut"], payload.get("note") or "Edited cuts", step,
                                         removed_sounds=payload.get("recut_sounds"))
                    elif get_job(item_id).get("mode") == "property_tour":
                        _render_tour_version(item_id, payload["shots"], payload["settings"], payload["note"])
                    else:
                        _render_version(item_id, payload["scenes"], payload["template"], payload["captions"], payload["note"],
                                        energy=payload.get("energy"))
        except Exception as exc:  # noqa: BLE001
            log.error("%s %s failed:\n%s", kind, item_id, traceback.format_exc())
            if get_job(item_id):
                _update(item_id, status="failed", stage="Failed", error=str(exc)[:1500])
        finally:
            _queue.task_done()


def cleanup_old_jobs(max_age_days: float = JOB_RETENTION_DAYS) -> list[str]:
    """Deletes finished/failed videos not updated for max_age_days (0 = keep forever). Returns their ids."""
    if max_age_days <= 0:
        return []
    cutoff = time.time() - max_age_days * 86400
    with _lock:
        old = [j["id"] for j in _jobs.values()
               if j["status"] in ("done", "failed") and j.get("updated_at", j["created_at"]) < cutoff]
    removed = [job_id for job_id in old if delete_job(job_id)]
    if removed:
        log.info("Deleted %d video(s) older than %g days", len(removed), max_age_days)
    return removed


def _janitor() -> None:
    while True:
        try:
            cleanup_old_jobs()
        except Exception:  # noqa: BLE001
            log.error("Cleanup failed:\n%s", traceback.format_exc())
        time.sleep(3600)


def start() -> None:
    """Loads saved jobs and starts the worker. Work interrupted by a restart is re-queued."""
    for path in sorted(JOBS_DIR.glob("*/job.json")):
        try:
            job = json.loads(path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            continue
        job.setdefault("versions", [])
        job.setdefault("current_version", None)
        job.setdefault("pending_render", None)
        _jobs[job["id"]] = job
        if job["status"] in ("queued", "processing"):
            job.update(status="queued", stage="Waiting in queue", progress=0)
            _save(job)
            if job.get("pending_render"):
                _queue.put(("render", job["id"], job["pending_render"]))
            else:
                _queue.put(("job", job["id"], {}))
    threading.Thread(target=_worker, name="render-worker", daemon=True).start()
    if JOB_RETENTION_DAYS > 0:
        threading.Thread(target=_janitor, name="cleanup", daemon=True).start()
