"""Builds Remotion props for the motion-graphics composition and runs the Node renderer."""
from __future__ import annotations

import json
import re
import math
import os
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Callable

from app.auth import INTERNAL_TOKEN
from app.config import INTERNAL_BASE_URL, RENDER_TIMEOUT_MINUTES, RENDERER_DIR, THEME, VIDEO_FPS
from app.services.presets import STYLE_IDS

LOCALES = {"id": "id-ID", "en": "en-US", "ms": "ms-MY"}


def internal_media_url(job_id: str, name: str) -> str:
    """URL the headless renderer uses for a job file (works when the site is password protected)."""
    return f"{INTERNAL_BASE_URL}/media/{job_id}/{name}?internal={INTERNAL_TOKEN}"


def _norm(w: str) -> str:
    return re.sub(r"[^\w]", "", (w or "").lower())


def _word_frame(spoken: list[dict], wanted: str, fps: int) -> int | None:
    """Frame at which `wanted` is spoken among this scene's words (exact match, then prefix)."""
    target = _norm(wanted)
    if not target:
        return None
    for w in spoken:
        if _norm(w["text"]) == target:
            return round(w["start"] * fps)
    for w in spoken:
        n = _norm(w["text"])
        if len(target) >= 4 and len(n) >= 4 and (n.startswith(target[:5]) or target.startswith(n[:5])):
            return round(w["start"] * fps)
    return None


def _timed_scene(scene: dict, beat: dict, words: list[dict], start: int, dur: int, fps: int) -> dict:
    """Adds word-synced timing: cueFrame (when the scene's main element appears, e.g. on the spoken
    number) and a frame for every accent (on its trigger word)."""
    spoken = [w for w in words if beat["start"] - 0.05 <= w["start"] < beat["end"]]
    latest = start + int(dur * 0.6)  # never hold the main element back too long
    cue = start
    kind = scene.get("layout") or scene.get("type")
    if kind in ("speaker_stat",) or scene.get("type") in ("stat", "donut", "comparison"):
        f = next((round(w["start"] * fps) for w in spoken if re.search(r"\d", w["text"])), None)
        cue = f if f is not None else start
    elif kind == "speaker_icon" or scene.get("type") == "icon":
        icon_accent = next((a for a in scene.get("accents") or [] if a["kind"] == "icon"), None)
        f = _word_frame(spoken, icon_accent["word"] if icon_accent else scene.get("emphasis", ""), fps)
        cue = f if f is not None else start
    cue = max(start, min(cue - 2, latest))
    accents = []
    for a in scene.get("accents") or []:
        f = _word_frame(spoken, a["word"], fps)
        if f is not None:
            accents.append({**a, "frame": max(start, f - 2)})
    return {**scene, "cueFrame": cue, "accents": accents}


def build_props(job_id: str, beats: list[dict], scenes: list[dict], words: list[dict],
                duration: float, language: str | None, show_captions: bool, template: str = THEME,
                energy: str = "dynamic") -> dict:
    fps = VIDEO_FPS
    total = max(1, math.ceil(duration * fps))
    out_scenes = []
    for beat, scene in zip(beats, scenes):
        start = round(beat["start"] * fps)
        end = min(total, round(beat["end"] * fps))
        dur = max(1, end - start)
        out_scenes.append({**_timed_scene(scene, beat, words, start, dur, fps), "startFrame": start, "durationInFrames": dur})
    return {
        "fps": fps,
        "durationInFrames": total,
        "template": template if template in STYLE_IDS else THEME,
        "energy": energy,
        "locale": LOCALES.get(language or "", "en-US"),
        "audioSrc": internal_media_url(job_id, "audio.wav"),
        "showCaptions": show_captions,
        "scenes": out_scenes,
        "words": [
            {"text": w["text"], "startFrame": round(w["start"] * fps), "endFrame": max(round(w["end"] * fps), round(w["start"] * fps) + 1)}
            for w in words
        ],
    }


def build_th_props(job_id: str, beats: list[dict], scenes: list[dict], words: list[dict],
                   duration: float, language: str | None, show_captions: bool,
                   face_y: float = 0.36, photos: list[dict] | None = None,
                   music: dict | None = None, caption_style: str = "phrase", template: str = THEME,
                   jumps: list[float] | None = None) -> dict:
    """Props for the TalkingHead composition: same scenes/words as the voice-over mode plus the
    speaker footage (the prepared working copy) and a layout per scene."""
    props = build_props(job_id, beats, scenes, words, duration, language, show_captions, template)
    props.pop("audioSrc", None)
    photos = photos or []
    for sc in props["scenes"]:
        # A B-roll beat whose photo is gone (or never existed) falls back to the speaker.
        if sc.get("layout") == "broll" and not (isinstance(sc.get("photo"), int) and 0 <= sc["photo"] < len(photos)):
            sc["layout"] = "speaker"
    props.update({
        "composition": "TalkingHead",
        "videoSrc": internal_media_url(job_id, "proxy.mp4"),
        "faceY": face_y,
        "photos": photos,
        "music": music,
        "captionStyle": caption_style,
        # Jump cuts (seconds in the cut video): the speaker's framing changes at each one.
        "jumpFrames": [round(t * VIDEO_FPS) for t in (jumps or [])],
    })
    return props


def run_render(props_path: Path, out_path: Path, on_progress: Callable[[float], None]) -> None:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js was not found.")
    proc = subprocess.Popen(
        [node, str(RENDERER_DIR / "render.mjs"), str(props_path), str(out_path)],
        cwd=str(RENDERER_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        env={**os.environ},
    )
    err_lines: list[str] = []
    reader = threading.Thread(target=lambda: err_lines.extend(proc.stderr), daemon=True)
    reader.start()
    timed_out = threading.Event()

    def stop() -> None:
        timed_out.set()
        proc.kill()

    timer = threading.Timer(RENDER_TIMEOUT_MINUTES * 60, stop) if RENDER_TIMEOUT_MINUTES > 0 else None
    if timer:
        timer.daemon = True
        timer.start()
    for line in proc.stdout:
        line = line.strip()
        if line.startswith("PROGRESS "):
            try:
                on_progress(float(line.split()[1]))
            except ValueError:
                pass
    code = proc.wait()
    if timer:
        timer.cancel()
    reader.join(timeout=5)
    if timed_out.is_set():
        out_path.unlink(missing_ok=True)
        raise RuntimeError(f"Rendering took longer than {RENDER_TIMEOUT_MINUTES:g} minutes and was stopped. "
                           "Try a shorter video or set RENDER_TIMEOUT_MINUTES higher.")
    if code != 0 or not out_path.exists():
        raise RuntimeError(f"Rendering failed (code {code}). {_render_error(err_lines)}")


# Harmless warnings Remotion prints in containers; they hide the real error.
_NOISE = re.compile(r"Detected differing memory amounts|Memory reported by|inadvertently set the --memory|"
                    r"Using the lower amount of memory", re.I)


def _render_error(lines: list[str]) -> str:
    """The useful part of the renderer's error output: the first 'Error' line and what follows."""
    useful = [ln.rstrip() for ln in lines if ln.strip() and not _NOISE.search(ln)]
    start = next((i for i, ln in enumerate(useful) if re.match(r"\s*(\w*Error|error)\b", ln)), max(0, len(useful) - 12))
    return "\n".join(useful[start:start + 12])[-1500:].strip()


def write_json(data, path: Path) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
