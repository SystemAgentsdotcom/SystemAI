"""AI Cinematic Property Tour: listing photos → a cinematic tour video.

Pipeline: photos are prepared (EXIF rotation, size), a depth model estimates near/far for each photo,
every photo gets its own camera move (or the one the user picked), and the PropertyTour Remotion
composition renders the camera moves, transitions, colour grade, titles and music, in vertical
(9:16) and/or horizontal (16:9) format.

Camera ("motion"):
  photo  the default: every frame is the original photo, filmed with smooth gimbal-like moves
         (pan, push in, glide) and walk-through transitions; nothing in the room is changed or invented.
  depth  2.5D: pixels are shifted by the AI depth map (parallax), at "depth_strength".
"""
from __future__ import annotations

import math
import re
from pathlib import Path

from app.config import RENDERER_DIR, VIDEO_FPS

MOVES = ["push_in", "pull_out", "pan_left", "pan_right", "tilt_up", "tilt_down",
         "orbit_left", "orbit_right", "crane_up", "dolly_diagonal", "fly_in", "spin_in", "spin_out"]
# classic: smooth cinematic tour; reel: fast social-media cut (speed ramps, motion blur, bolder moves).
STYLES = ["classic", "reel"]
# walk: the camera steps forward into the next room (the room tour transition).
TRANSITIONS = ["walk", "crossfade", "whip", "dip_black", "zoom", "cut"]
MOTIONS = ["photo", "depth"]
LOOKS = ["natural", "warm", "cinematic", "bright"]
FORMATS = {"vertical": (1080, 1920), "horizontal": (1920, 1080)}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_PHOTOS = 40
MAX_SIDE = 2560

DEFAULT_SETTINGS = {
    "style": "classic",
    "motion": "photo",
    # How strong the 3D parallax is in "depth" motion (1 = the original, strong effect).
    "depth_strength": 0.5,
    "formats": ["vertical"],
    "transition": "crossfade",
    "transition_seconds": 0.6,
    "look": "cinematic",
    "grain": True,
    "letterbox": False,
    # AI upscaling and clean-up of small or noisy photos (services/enhance.py); applied when the photos are prepared.
    "enhance": True,
    "music": "builtin:warm-ambient",
    "music_volume": 0.7,
    "title": "",
    "subtitle": "",
    "outro": "",
}
DEFAULT_DURATION = 3.5


def music_tracks() -> list[str]:
    """Built-in music beds shipped with the renderer (renderer/public/music/*.mp3)."""
    return sorted(p.stem for p in (RENDERER_DIR / "public" / "music").glob("*.mp3"))


# ---------- validation ----------

def _num(value, default: float, lo: float, hi: float) -> float:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return default
    return default if math.isnan(v) else min(hi, max(lo, v))


def _text(value, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def clean_settings(raw: dict | None, has_music_upload: bool = False) -> dict:
    raw = raw or {}
    s = dict(DEFAULT_SETTINGS)
    formats = [f for f in (raw.get("formats") or []) if f in FORMATS]
    s["formats"] = list(dict.fromkeys(formats)) or ["vertical"]
    s["style"] = raw.get("style") if raw.get("style") in STYLES else s["style"]
    s["motion"] = raw.get("motion") if raw.get("motion") in MOTIONS else s["motion"]
    s["depth_strength"] = round(_num(raw.get("depth_strength"), s["depth_strength"], 0.2, 1.0), 2)
    s["transition"] = raw.get("transition") if raw.get("transition") in TRANSITIONS else s["transition"]
    s["transition_seconds"] = _num(raw.get("transition_seconds"), s["transition_seconds"], 0.2, 1.5)
    s["look"] = raw.get("look") if raw.get("look") in LOOKS else s["look"]
    for key in ("grain", "letterbox", "enhance"):
        if key in raw:
            s[key] = bool(raw[key])
    music = str(raw.get("music") or s["music"])
    if music == "upload" and not has_music_upload:
        music = "none"
    if music.startswith("builtin:") and music[8:] not in music_tracks():
        music = f"builtin:{music_tracks()[0]}" if music_tracks() else "none"
    s["music"] = music if music in ("none", "upload") or music.startswith("builtin:") else "none"
    s["music_volume"] = _num(raw.get("music_volume"), 0.7, 0.0, 1.0)
    s["title"] = _text(raw.get("title"), 80)
    s["subtitle"] = _text(raw.get("subtitle"), 80)
    s["outro"] = str(raw.get("outro") or "").strip()[:120]
    return s


def clean_shots(raw: list | None, photo_count: int) -> list[dict]:
    """[{photo, move ("auto" allowed), duration, intensity}] in play order. Unknown photos are dropped."""
    shots = []
    for item in raw or []:
        if not isinstance(item, dict):
            continue
        try:
            photo = int(item.get("photo"))
        except (TypeError, ValueError):
            continue
        if not 0 <= photo < photo_count:
            continue
        move = item.get("move") if item.get("move") in MOVES else "auto"
        shots.append({
            "photo": photo,
            "move": move,
            "duration": round(_num(item.get("duration"), DEFAULT_DURATION, 1.5, 10.0), 2),
            "intensity": round(_num(item.get("intensity"), 1.0, 0.3, 1.5), 2),
        })
    if not shots:
        shots = [{"photo": i, "move": "auto", "duration": DEFAULT_DURATION, "intensity": 1.0} for i in range(photo_count)]
    return shots


# ---------- photos ----------

def prepare_photo(src: Path, dst: Path, enhance: bool = False, report: dict | None = None) -> tuple[int, int]:
    """Upright (EXIF), RGB, at most MAX_SIDE px, JPEG. Returns (width, height).
    enhance=True: small or noisy photos are cleaned and AI-upscaled toward MAX_SIDE (services/enhance.py);
    what was done goes into `report`."""
    from PIL import Image, ImageOps

    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode != "RGB":
            background = Image.new("RGB", im.size, (0, 0, 0))
            im = im.convert("RGBA")
            background.paste(im, mask=im.getchannel("A"))
            im = background
        if enhance:
            try:
                import numpy as np

                from app.services import enhance as enhancer

                out, info = enhancer.enhance(np.asarray(im), MAX_SIDE)
                if report is not None:
                    report.update(info)
                im = Image.fromarray(out)
                im.save(dst, "JPEG", quality=93, optimize=True)
                return im.size
            except Exception:  # noqa: BLE001 - never fail a tour because of the enhancement
                import logging
                logging.getLogger(__name__).exception("Photo enhancement failed for %s", src.name)
        scale = min(1.0, MAX_SIDE / max(im.size))
        if scale < 1:
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        im.save(dst, "JPEG", quality=90, optimize=True)
        return im.size


# ---------- camera planning ----------

# Order of moves for photos that fit the frame well; neighbours never get the same move.
_CYCLE = ["orbit_right", "dolly_diagonal", "push_in", "orbit_left", "crane_up", "pan_right", "pull_out", "tilt_up"]
# Social reel: mostly forward energy (flying into each room), with banking spins and sweeps between.
_REEL_CYCLE = ["fly_in", "spin_in", "orbit_right", "crane_up", "fly_in", "spin_out", "orbit_left", "dolly_diagonal"]
# Real-photo room tour: mostly walking forward into each room, with a look around in between.
_WALK_CYCLE = ["push_in", "pan_right", "dolly_diagonal", "push_in", "pan_left", "push_in", "tilt_up"]


def auto_move(index: int, count: int, photo_aspect: float, frame_aspect: float, recent: list[str],
              style: str = "classic", motion: str = "depth") -> str:
    """A camera move that suits the photo's shape and position in the tour, avoiding recent moves."""
    ratio = photo_aspect / frame_aspect
    reel = style == "reel"
    walk = motion == "photo" and not reel
    cycle = _REEL_CYCLE if reel else _WALK_CYCLE if walk else _CYCLE
    if walk and 0 < index < count - 1 and 0.75 <= ratio <= 1.3:
        # Walk forward often, but never the same move twice in a row.
        options = cycle[index % len(cycle):] + cycle[:index % len(cycle)]
        return next(m for m in options if not recent or m != recent[-1])
    if index == 0:
        options = ["fly_in"] if reel else ["push_in"]  # establishing shot: toward the house / into the room
    elif index == count - 1 and count > 2:
        options = ["spin_out"] if reel else ["pull_out"]  # closing shot: reveal and leave
    elif ratio > 1.3:
        options = ["orbit_right", "pan_right", "orbit_left"] if reel else ["pan_right", "pan_left", "orbit_right"]  # much wider than the frame: travel across it
    elif ratio < 0.75:
        options = ["crane_up", "tilt_up", "tilt_down"] if reel else ["tilt_up", "crane_up", "tilt_down"]  # much taller: travel along it
    else:
        options = cycle[index % len(cycle):] + cycle[:index % len(cycle)]
    previous = recent[-1] if recent else None
    for avoid in (recent[-2:] if reel else recent[-4:], recent[-1:]):
        for move in options:
            if move not in avoid:
                return move
    return next(m for m in cycle if m != previous)


def resolve_moves(shots: list[dict], photos: list[dict], frame_aspect: float, style: str = "classic",
                  motion: str = "depth") -> list[dict]:
    """Replaces "auto" with a concrete move for this frame shape (vertical and horizontal can differ)."""
    out, recent = [], []
    for i, shot in enumerate(shots):
        p = photos[shot["photo"]]
        move = shot["move"] if shot["move"] in MOVES else auto_move(i, len(shots), p["width"] / p["height"], frame_aspect, recent, style, motion)
        out.append({**shot, "move": move})
        recent.append(move)
    return out


# ---------- renderer props ----------

def overlaps(transition: str) -> bool:
    return transition in ("walk", "crossfade", "whip", "zoom")


def timeline(shots: list[dict], settings: dict, fps: int = VIDEO_FPS) -> tuple[list[tuple[int, int]], int, int]:
    """[(startFrame, durationInFrames)], total frames and transition frames."""
    trans = max(4, round(settings["transition_seconds"] * fps))
    if settings["transition"] == "whip":
        trans = min(trans, 12)  # a whip pan is quick by nature
    overlap = trans if overlaps(settings["transition"]) else 0
    spans, start = [], 0
    for shot in shots:
        dur = max(round(shot["duration"] * fps), 2 * trans + 6)
        spans.append((start, dur))
        start += dur - overlap
    total = spans[-1][0] + spans[-1][1] if spans else 1
    return spans, total, trans


def build_props(shots: list[dict], photos: list[dict], settings: dict, fmt: str, url) -> dict:
    """url(name) gives the renderer's address of a job file."""
    width, height = FORMATS[fmt]
    motion = settings.get("motion", "depth")
    resolved = resolve_moves(shots, photos, width / height, settings.get("style", "classic"), motion)
    spans, total, trans = timeline(resolved, settings)
    out_shots = []
    for shot, (start, dur) in zip(resolved, spans):
        p = photos[shot["photo"]]
        out_shots.append({
            "src": url(p["file"]),
            # Real-photo motion never uses the depth map: the photo is only moved and scaled, never warped.
            "depthSrc": url(p["depth"]) if p.get("depth") and motion == "depth" else None,
            "width": p["width"],
            "height": p["height"],
            "move": shot["move"],
            "startFrame": start,
            "durationInFrames": dur,
            "intensity": shot["intensity"],
        })
    music = None
    if settings["music"] == "upload" and settings.get("music_file"):
        music = {"src": url(settings["music_file"]), "volume": settings["music_volume"]}
    elif settings["music"].startswith("builtin:"):
        music = {"src": settings["music"], "volume": settings["music_volume"]}
    return {
        "composition": "PropertyTour",
        "fps": VIDEO_FPS,
        "width": width,
        "height": height,
        "durationInFrames": total,
        "shots": out_shots,
        "style": settings.get("style", "classic"),
        "motion": motion,
        "depthStrength": settings.get("depth_strength", 1.0) if motion == "depth" else 0,
        "transition": settings["transition"],
        "transitionFrames": trans,
        "look": settings["look"],
        "grain": settings["grain"],
        "letterbox": settings["letterbox"],
        "music": music,
        "title": settings["title"],
        "subtitle": settings["subtitle"],
        "outro": settings["outro"],
    }
