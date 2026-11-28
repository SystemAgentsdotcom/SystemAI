"""Reference styles: analyse an uploaded reference video and turn it into a reusable look.

What is measured:
- colours: k-means on downscaled frames → background, accent, text colours
- pacing: scene-cut detection → preferred scene length
- design: a local vision model describes sampled frames (background, typography, elements)
The result drives the renderer theme and nudges the scene planner. It imitates the style; it does
not copy the reference's exact animations.
"""
from __future__ import annotations

import base64
import colorsys
import json
import logging
import re
import shutil
import subprocess
import time
import uuid
from collections import Counter
from pathlib import Path
from typing import Callable

import numpy as np

from app.config import STORAGE_DIR, VISION_MODELS
from app.services import media
from app.services.planner import call_ollama, ollama_models

log = logging.getLogger("style")
STYLES_DIR = STORAGE_DIR / "styles"
STYLES_DIR.mkdir(parents=True, exist_ok=True)
VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
VISION_FRAMES = 5

FRAME_SCHEMA = {
    "type": "object",
    "properties": {
        "background": {"type": "string", "enum": ["solid_dark", "solid_light", "gradient", "light_rays", "camera_footage", "pattern"]},
        "text_position": {"type": "string", "enum": ["top", "center", "bottom", "none"]},
        "text_case": {"type": "string", "enum": ["normal", "uppercase"]},
        "font_style": {"type": "string", "enum": ["clean_sans", "bold_sans", "serif", "sans_with_serif_italic_accents", "condensed", "rounded"]},
        "elements": {"type": "array", "items": {"type": "string", "enum": [
            "big_text", "word_by_word_captions", "icons", "ui_cards", "charts", "big_numbers", "person_on_camera",
            "phone_mockup", "photos", "split_screen", "lists", "arrows_or_lines"]}},
        "mood": {"type": "string", "enum": ["calm", "energetic", "corporate", "playful", "luxury", "techy"]},
    },
    "required": ["background", "text_position", "text_case", "font_style", "elements", "mood"],
}

FRAME_PROMPT = (
    "This image is a 2x2 grid of four frames from one vertical social-media video. Describe the video's overall visual design "
    "so the style can be recreated: the most common graphic background, where text usually sits, the text case, the font style, "
    "which design elements appear, and the mood. Answer only with the JSON fields."
)


# ---------- storage ----------

def style_dir(style_id: str) -> Path:
    return STYLES_DIR / style_id


def save(style: dict) -> None:
    path = style_dir(style["id"]) / "style.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(style, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def load(style_id: str) -> dict | None:
    path = style_dir(style_id) / "style.json"
    if not re.fullmatch(r"[0-9a-f]{32}", style_id) or not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def list_styles() -> list[dict]:
    out = []
    for p in STYLES_DIR.glob("*/style.json"):
        try:
            out.append(json.loads(p.read_text(encoding="utf-8")))
        except Exception:  # noqa: BLE001
            continue
    return sorted(out, key=lambda s: s["created_at"], reverse=True)


def create(name: str, filename: str) -> dict:
    sid = uuid.uuid4().hex
    style_dir(sid).mkdir(parents=True)
    style = {"id": sid, "name": name, "source_name": filename, "created_at": time.time(), "status": "queued",
             "stage": "Waiting in queue", "progress": 0, "error": None}
    save(style)
    return style


def delete(style_id: str) -> bool:
    if not load(style_id):
        return False
    shutil.rmtree(style_dir(style_id), ignore_errors=True)
    return True


# ---------- measuring ----------

def _ffmpeg() -> str:
    return shutil.which("ffmpeg") or "ffmpeg"


def detect_changes(video: Path) -> list[float]:
    """Times of visual change events: cuts AND graphics/text changing over the same shot.

    Compares small grayscale frames 4× per second; an event is a spike well above the video's own
    normal motion (a talking person moves all the time, so a fixed threshold would count everything).
    """
    w, h, fps = 64, 114, 4
    raw = subprocess.run([_ffmpeg(), "-hide_banner", "-loglevel", "error", "-i", str(video), "-vf", f"fps={fps},scale={w}:{h},format=gray",
                          "-f", "rawvideo", "-"], capture_output=True).stdout
    frames = np.frombuffer(raw, dtype=np.uint8)
    frames = frames[: len(frames) // (w * h) * (w * h)].reshape(-1, h, w).astype(np.float32)
    if len(frames) < 3:
        return []
    changed = (np.abs(np.diff(frames, axis=0)) > 25).mean(axis=(1, 2))
    threshold = max(0.04, float(np.median(changed)) * 2.5)
    events, last = [], -10.0
    for i, c in enumerate(changed):
        t = (i + 1) / fps
        if c > threshold and t - last >= 0.75:
            events.append(t)
            last = t
    return events


def sample_frames(video: Path, out_dir: Path, duration: float, count: int) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    frames = []
    for k in range(count):
        t = duration * (0.06 + 0.88 * k / max(1, count - 1))
        out = out_dir / f"frame_{k}.jpg"
        subprocess.run([_ffmpeg(), "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", str(video),
                        "-frames:v", "1", "-vf", "scale=512:-2", "-q:v", "3", str(out)], capture_output=True)
        if out.exists():
            frames.append(out)
    return frames


def palette(video: Path) -> list[tuple[tuple[int, int, int], float]]:
    """Dominant colours with their share of the picture, most common first."""
    proc = subprocess.run([_ffmpeg(), "-hide_banner", "-loglevel", "error", "-i", str(video), "-vf", "fps=1,scale=48:-2",
                           "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True)
    px = np.frombuffer(proc.stdout, dtype=np.uint8).reshape(-1, 3).astype(np.float32)
    if len(px) < 50:
        raise RuntimeError("Could not read frames from the reference video.")
    rng = np.random.default_rng(0)
    px = px[rng.choice(len(px), min(len(px), 40000), replace=False)]
    k = 7
    centers = px[rng.choice(len(px), k, replace=False)]
    for _ in range(15):
        labels = ((px[:, None, :] - centers[None]) ** 2).sum(-1).argmin(1)
        for j in range(k):
            members = px[labels == j]
            if len(members):
                centers[j] = members.mean(0)
    counts = np.bincount(labels, minlength=k) / len(px)
    order = np.argsort(-counts)
    return [(tuple(int(v) for v in centers[j]), float(counts[j])) for j in order]


# ---------- colour helpers ----------

def _hex(c: tuple[int, int, int]) -> str:
    return "#%02X%02X%02X" % tuple(max(0, min(255, int(v))) for v in c)


def _hsv(c):
    return colorsys.rgb_to_hsv(*(v / 255 for v in c))


def _lum(c) -> float:
    r, g, b = (v / 255 for v in c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _mix(a, b, t: float):
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3))


def _vivid(c, min_s: float = 0.55, min_v: float = 0.6):
    """Same hue, pushed to a usable accent saturation/brightness."""
    h, s, v = _hsv(c)
    r, g, b = colorsys.hsv_to_rgb(h, max(s, min_s), max(v, min_v))
    return (int(r * 255), int(g * 255), int(b * 255))


def build_colors(pal: list[tuple[tuple[int, int, int], float]], background_hint: str) -> dict:
    bg = pal[0][0]
    if background_hint == "solid_light" and _lum(bg) < 0.5:
        light = [c for c, _ in pal if _lum(c) > 0.7]
        bg = light[0] if light else (245, 244, 240)
    dark = _lum(bg) < 0.5
    # Accent: the most colourful frequent colour that stands apart from the background.
    candidates = [(c, share) for c, share in pal if share > 0.015 and sum(abs(c[i] - bg[i]) for i in range(3)) > 70]
    scored = sorted(candidates, key=lambda cs: _hsv(cs[0])[1] * (cs[1] ** 0.35) * (0.4 + _hsv(cs[0])[2]), reverse=True)
    accent = _vivid(scored[0][0]) if scored and _hsv(scored[0][0])[1] > 0.2 else (59, 130, 246)
    h1 = _hsv(accent)[0]
    second = [c for c, _ in scored[1:] if _hsv(c)[1] > 0.25 and min(abs(_hsv(c)[0] - h1), 1 - abs(_hsv(c)[0] - h1)) > 0.08]
    accent2 = _vivid(second[0]) if second else _mix(accent, (255, 255, 255), 0.45)
    # An accent that barely differs from the background (e.g. blue on blue) would make charts
    # invisible: switch to a near-white (dark looks) or near-black (light looks) accent instead.
    if abs(_lum(accent) - _lum(bg)) < 0.18 and abs(_hsv(accent)[0] - _hsv(bg)[0]) < 0.08:
        accent = _mix(bg, (255, 255, 255), 0.9) if dark else _mix(bg, (0, 0, 0), 0.85)
        accent2 = _mix(bg, (255, 255, 255), 0.55) if dark else _mix(bg, (0, 0, 0), 0.5)
    text = (247, 247, 250) if dark else (24, 24, 27)
    bg2 = _mix(bg, accent, 0.18) if dark else _mix(bg, (0, 0, 0), 0.05)
    return {
        "bg": _hex(bg),
        "bg2": _hex(bg2),
        "text": _hex(text),
        "muted": _hex(_mix(text, bg, 0.42)),
        "accent": _hex(accent),
        "accent2": _hex(accent2),
        "card": _hex(_mix(bg, text, 0.07)) if dark else "#FFFFFF",
        "cardBorder": _hex(_mix(bg, text, 0.16)),
        "dark": dark,
    }


# ---------- vision ----------

def vision_model() -> str | None:
    installed = ollama_models()
    for m in VISION_MODELS:
        if any(n == m or n.startswith(m + ":") for n in installed):
            return m
    return None


def make_grid(frames: list[Path], out: Path) -> Path:
    """2×2 contact sheet (small) so one vision call sees four moments of the video."""
    picks = (frames * 4)[:4] if len(frames) < 4 else [frames[i] for i in (0, len(frames) // 3, 2 * len(frames) // 3, len(frames) - 1)]
    args = [_ffmpeg(), "-y", "-hide_banner", "-loglevel", "error"]
    for f in picks:
        args += ["-i", str(f)]
    args += ["-filter_complex", "[0]scale=256:-2[a];[1]scale=256:-2[b];[2]scale=256:-2[c];[3]scale=256:-2[d];[a][b][c][d]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0",
             "-q:v", "3", str(out)]
    subprocess.run(args, capture_output=True)
    return out


def describe_frames(frames: list[Path], model: str, on_progress: Callable[[float], None]) -> list[dict]:
    """One vision call on a 2×2 grid of frames (a single frame takes minutes on a laptop CPU)."""
    grid = make_grid(frames, frames[0].parent / "grid.jpg")
    if not grid.exists():
        return []
    on_progress(0.1)
    try:
        img = base64.b64encode(grid.read_bytes()).decode()
        result = call_ollama(FRAME_PROMPT, FRAME_SCHEMA, model=model, images=[img], temperature=0.1, timeout=1200)
    except Exception:  # noqa: BLE001
        log.exception("vision call failed")
        return []
    on_progress(1.0)
    return [result]


def _majority(values: list[str], default: str) -> str:
    values = [v for v in values if v]
    return Counter(values).most_common(1)[0][0] if values else default


# ---------- analysis ----------

def analyze(style_id: str, on_progress: Callable[[str, float], None]) -> dict:
    d = style_dir(style_id)
    video = next(p for p in d.iterdir() if p.stem == "reference")
    duration = media.audio_duration(video)

    on_progress("Measuring pacing", 0.05)
    cuts = detect_changes(video)
    avg_shot = duration / (len(cuts) + 1)

    on_progress("Reading colours", 0.15)
    pal = palette(video)

    on_progress("Sampling frames", 0.25)
    frames = sample_frames(video, d / "frames", duration, VISION_FRAMES)
    if frames:
        shutil.copy(frames[min(1, len(frames) - 1)], d / "thumb.jpg")

    model = vision_model()
    described: list[dict] = []
    if model and frames:
        described = describe_frames(frames, model, lambda f: on_progress("AI is studying the design", 0.3 + 0.6 * f))

    background = _majority([x.get("background") for x in described], "gradient")
    # Footage of a person is not reproducible; use the graphic backgrounds the video cuts to.
    graphic_bgs = [x.get("background") for x in described if x.get("background") != "camera_footage"]
    background_graphic = _majority(graphic_bgs, "gradient" if background == "camera_footage" else background)
    font_style = _majority([x.get("font_style") for x in described], "bold_sans")
    text_case = _majority([x.get("text_case") for x in described], "normal")
    text_pos = _majority([x.get("text_position") for x in described if x.get("text_position") != "none"], "center")
    mood = _majority([x.get("mood") for x in described], "calm")
    elem_counts = Counter(e for x in described for e in set(x.get("elements") or []))
    elements = [e for e, c in elem_counts.most_common() if c >= max(1, len(described) * 0.3)]
    # Cut-heavy videos with lots of on-screen words read as kinetic captions even when the model misses it.
    if avg_shot < 3.5 and "big_text" not in elements:
        elements.append("big_text")

    colors = build_colors(pal, background_graphic)
    fonts = {
        "clean_sans": ("inter", "inter", "color"),
        "bold_sans": ("montserrat", "inter", "color"),
        "serif": ("fraunces", "dmsans", "color"),
        "sans_with_serif_italic_accents": ("inter", "inter", "serif_italic"),
        "condensed": ("oswald", "inter", "color"),
        "rounded": ("manrope", "manrope", "color"),
    }[font_style]
    # A scene holds a bit longer than one visual change (scenes animate internally too).
    beat_seconds = round(min(7.0, max(2.8, avg_shot * 1.3)), 1)

    hints = []
    if "big_text" in elements or "word_by_word_captions" in elements:
        hints.append("Favour kinetic text scenes with short, punchy phrases.")
    if "icons" in elements:
        hints.append("Use icon scenes often.")
    if "charts" in elements or "big_numbers" in elements:
        hints.append("Prefer data scenes (stat, charts) whenever numbers are mentioned.")
    if "lists" in elements or "ui_cards" in elements:
        hints.append("Use list scenes for steps or several points.")
    if mood in ("calm", "luxury", "corporate"):
        hints.append("Keep wording minimal and elegant.")

    style = load(style_id) or {}
    style.update({
        "status": "done", "stage": "Ready", "progress": 100, "error": None,
        "source": {"duration": round(duration, 1), "cuts": len(cuts), "avg_shot": round(avg_shot, 1)},
        "palette": [_hex(c) for c, share in pal if share > 0.02][:6],
        "colors": colors,
        "fonts": {"title": fonts[0], "body": fonts[1], "emphasis": fonts[2]},
        # Small vision models over-report uppercase; only trust it for bold/condensed lettering.
        "uppercase": text_case == "uppercase" and font_style in ("bold_sans", "condensed"),
        # A flat coloured background looks lifeless in motion; only near-neutral solid backgrounds stay plain.
        "backdrop": "rays" if background_graphic == "light_rays" else (
            "plain" if background_graphic.startswith("solid") and _hsv(tuple(int(colors["bg"][i:i + 2], 16) for i in (1, 3, 5)))[1] < 0.25 else "glow"),
        "vision_raw": described,
        "caption_position": text_pos,
        "captions_default": "word_by_word_captions" in elements,
        "beat_seconds": beat_seconds,
        "elements": elements,
        "mood": mood,
        "hint": " ".join(hints),
        "vision_model": model,
        "frames_analysed": len(described),
        "thumbnail_url": f"/styles-media/{style_id}/thumb.jpg" if (d / "thumb.jpg").exists() else None,
    })
    style["summary"] = summarize(style)
    return style


def summarize(s: dict) -> str:
    font_names = {"inter": "clean sans", "montserrat": "bold sans", "fraunces": "serif", "oswald": "condensed", "manrope": "rounded"}
    parts = [
        f"{'Dark' if s['colors']['dark'] else 'Light'} look",
        {"rays": "light-ray background", "plain": "solid background", "glow": "soft gradient background"}[s["backdrop"]],
        font_names.get(s["fonts"]["title"], "sans") + (" with serif-italic accents" if s["fonts"]["emphasis"] == "serif_italic" else "") + " type",
        f"a new scene every ~{s['beat_seconds']}s",
        f"{s['mood']} mood",
    ]
    if s["elements"]:
        parts.append("uses " + ", ".join(e.replace("_", " ") for e in s["elements"][:4]))
    return ", ".join(parts) + "."


def render_style(s: dict) -> dict:
    """The subset the renderer needs (props.style)."""
    c = s["colors"]
    return {
        "name": s["name"],
        "bg": c["bg"], "bg2": c["bg2"], "text": c["text"], "muted": c["muted"],
        "accent": c["accent"], "accent2": c["accent2"], "card": c["card"], "cardBorder": c["cardBorder"],
        "dark": c["dark"],
        "titleFont": s["fonts"]["title"], "bodyFont": s["fonts"]["body"], "emphasis": s["fonts"]["emphasis"],
        "uppercase": s["uppercase"], "backdrop": s["backdrop"],
    }


def save_upload_path(style_id: str, ext: str) -> Path:
    return style_dir(style_id) / f"reference{ext}"
