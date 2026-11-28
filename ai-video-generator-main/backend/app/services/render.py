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

from app.config import INTERNAL_BASE_URL, RENDERER_DIR, VIDEO_FPS

LOCALES = {"id": "id-ID", "en": "en-US", "ms": "ms-MY"}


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


def build_props(job_id: str, template: str, beats: list[dict], scenes: list[dict], words: list[dict],
                duration: float, language: str | None, show_captions: bool, style: dict | None = None,
                sfx: bool = True) -> dict:
    fps = VIDEO_FPS
    total = max(1, math.ceil(duration * fps))
    out_scenes = []
    for beat, scene in zip(beats, scenes):
        start = round(beat["start"] * fps)
        end = min(total, round(beat["end"] * fps))
        dur = max(1, end - start)
        out_scenes.append({**_timed_scene(scene, beat, words, start, dur, fps), "startFrame": start, "durationInFrames": dur})
    return {
        "sfx": sfx,
        "fps": fps,
        "durationInFrames": total,
        "template": template if not template.startswith("style:") else "modern",
        "style": style,
        "locale": LOCALES.get(language or "", "en-US"),
        "audioSrc": f"{INTERNAL_BASE_URL}/media/{job_id}/audio.wav",
        "showCaptions": show_captions,
        "scenes": out_scenes,
        "words": [
            {"text": w["text"], "startFrame": round(w["start"] * fps), "endFrame": max(round(w["end"] * fps), round(w["start"] * fps) + 1)}
            for w in words
        ],
    }


def build_th_props(job_id: str, template: str, beats: list[dict], scenes: list[dict], words: list[dict],
                   duration: float, language: str | None, show_captions: bool, style: dict | None = None,
                   face_y: float = 0.36, sfx: bool = True) -> dict:
    """Props for the TalkingHead composition: same scenes/words as the voice-over mode plus the
    speaker footage (the prepared working copy) and a layout per scene."""
    props = build_props(job_id, template, beats, scenes, words, duration, language, show_captions, style, sfx=sfx)
    props.pop("audioSrc", None)
    props.update({
        "composition": "TalkingHead",
        "videoSrc": f"{INTERNAL_BASE_URL}/media/{job_id}/proxy.mp4",
        "faceY": face_y,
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
    for line in proc.stdout:
        line = line.strip()
        if line.startswith("PROGRESS "):
            try:
                on_progress(float(line.split()[1]))
            except ValueError:
                pass
    code = proc.wait()
    reader.join(timeout=5)
    if code != 0 or not out_path.exists():
        tail = "".join(err_lines)[-1500:].strip()
        raise RuntimeError(f"Rendering failed (code {code}). {tail}")


def write_json(data, path: Path) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
