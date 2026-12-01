"""Video tour: raw walkthrough footage of a property → a short, edited tour video.

Pipeline (all FFmpeg + OpenCV on the CPU, no AI service):
1. analyse   every clip is sampled at a few frames per second: camera shake (jitter of the frame-to-frame
             motion), sharpness, exposure and how smoothly the camera travels.
2. select    the best-looking windows, spread over each clip and kept in filming order (shaky, blurry,
             dark or blown-out parts are skipped).
3. music     the tempo of the music is measured so every cut lands on a beat.
4. segments  each window is stabilised (vidstab, or deshake when FFmpeg lacks it), sped up (Social reel:
             a speed ramp that bursts in and settles), reframed to 9:16 / 16:9, colour graded.
5. assemble  hard cuts (Social reel) or short crossfades (Cinematic), then the music bed with fades.
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Callable

from app.config import RENDERER_DIR

VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
MAX_CLIPS = 12
STYLES = ["classic", "reel"]
LOOKS = ["natural", "warm", "cinematic", "bright"]
FORMATS = {"vertical": (1080, 1920), "horizontal": (1920, 1080)}
LENGTHS = [15, 30, 45, 60]
FPS = 30

DEFAULT_SETTINGS = {
    "style": "reel",
    "formats": ["vertical"],
    "length": 30,
    "look": "cinematic",
    "stabilize": True,
    "music": "builtin:warm-ambient",
    "music_volume": 0.8,
}

# Per style: seconds per cut (rounded to whole beats), playback speed and speed-ramp curve.
# ramp p: output time = O·(input fraction)^p, so p > 1 plays the start faster and settles at the end.
STYLE_TIMING = {
    "reel": {"seconds": 1.9, "speed": 1.9, "ramp": 1.6, "crossfade": 0.0},
    "classic": {"seconds": 3.4, "speed": 1.15, "ramp": 1.0, "crossfade": 0.4},
}

# Colour looks, matching the photo tour's (renderer/src/tour/DepthPhoto.tsx GRADES).
GRADES = {
    "natural": "eq=contrast=1.04:saturation=1.04,vignette=angle=0.35",
    "warm": "eq=contrast=1.06:saturation=1.08:gamma=1.02,colorbalance=rs=0.04:bs=-0.05:rm=0.03:bm=-0.03,vignette=angle=0.4",
    "cinematic": "eq=contrast=1.12:saturation=0.9:gamma=0.98,colorbalance=rs=0.02:bs=0.03:rh=0.04:bh=-0.04,vignette=angle=0.5",
    "bright": "eq=contrast=1.0:saturation=1.1:brightness=0.03:gamma=1.05,vignette=angle=0.25",
}


def _bin(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise RuntimeError(f"{name} was not found. Install FFmpeg.")
    return path


def _run(args: list[str], what: str) -> subprocess.CompletedProcess:
    proc = subprocess.run(args, capture_output=True, text=True, errors="replace")
    if proc.returncode != 0:
        raise RuntimeError(f"{what} failed: {proc.stderr.strip()[-600:]}")
    return proc


@lru_cache(maxsize=1)
def has_vidstab() -> bool:
    proc = subprocess.run([_bin("ffmpeg"), "-hide_banner", "-filters"], capture_output=True, text=True, errors="replace")
    return "vidstabdetect" in proc.stdout


# ---------- settings ----------

def music_tracks() -> list[str]:
    return sorted(p.stem for p in (RENDERER_DIR / "public" / "music").glob("*.mp3"))


def clean_settings(raw: dict | None, has_music_upload: bool = False) -> dict:
    raw = raw or {}
    s = dict(DEFAULT_SETTINGS)
    s["style"] = raw.get("style") if raw.get("style") in STYLES else s["style"]
    formats = [f for f in (raw.get("formats") or []) if f in FORMATS]
    s["formats"] = list(dict.fromkeys(formats)) or ["vertical"]
    try:
        length = int(raw.get("length", s["length"]))
    except (TypeError, ValueError):
        length = s["length"]
    s["length"] = min(LENGTHS, key=lambda v: abs(v - length))
    s["look"] = raw.get("look") if raw.get("look") in LOOKS else s["look"]
    s["stabilize"] = bool(raw.get("stabilize", True))
    music = str(raw.get("music") or s["music"])
    if music == "upload" and not has_music_upload:
        music = "none"
    if music.startswith("builtin:") and music[8:] not in music_tracks():
        music = f"builtin:{music_tracks()[0]}" if music_tracks() else "none"
    s["music"] = music if music in ("none", "upload") or music.startswith("builtin:") else "none"
    try:
        vol = float(raw.get("music_volume", s["music_volume"]))
    except (TypeError, ValueError):
        vol = s["music_volume"]
    s["music_volume"] = round(min(1.0, max(0.0, vol)), 2) if not math.isnan(vol) else s["music_volume"]
    return s


# ---------- probing ----------

def probe(path: Path) -> dict:
    """{width, height, duration, fps} as the video is displayed (phone rotation applied)."""
    out = _run([_bin("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_entries",
                "stream=width,height,avg_frame_rate:stream_side_data=rotation:stream_tags=rotate:format=duration",
                "-of", "json", str(path)], "Reading the video")
    info = json.loads(out.stdout)
    streams = info.get("streams") or []
    if not streams:
        raise RuntimeError(f"{path.name} has no video.")
    st = streams[0]
    rotation = 0
    for sd in st.get("side_data_list") or []:
        if "rotation" in sd:
            rotation = int(float(sd["rotation"]))
    rotation = rotation or int(float((st.get("tags") or {}).get("rotate", 0) or 0))
    w, h = int(st["width"]), int(st["height"])
    if abs(rotation) % 180 == 90:
        w, h = h, w
    num, _, den = str(st.get("avg_frame_rate", "30/1")).partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 30.0
    duration = float((info.get("format") or {}).get("duration") or 0)
    if duration <= 0:
        raise RuntimeError(f"{path.name} has no valid duration.")
    return {"width": w, "height": h, "duration": duration, "fps": fps if 1 < fps < 241 else 30.0}


# ---------- 1. analysis ----------

SAMPLE_FPS = 5
ANALYSIS_WIDTH = 320


def analyse(path: Path, info: dict) -> list[dict]:
    """One entry per sample (SAMPLE_FPS per second):
    {t, sharp, bright, dx, dy} where dx/dy is the motion from the previous sample in analysis pixels."""
    import cv2
    import numpy as np

    w = ANALYSIS_WIDTH
    h = max(2, round(info["height"] * w / info["width"] / 2) * 2)
    proc = subprocess.Popen([_bin("ffmpeg"), "-v", "error", "-i", str(path), "-vf",
                             f"fps={SAMPLE_FPS},scale={w}:{h},format=gray", "-f", "rawvideo", "-"],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    size = w * h
    samples, prev, i = [], None, 0
    window = cv2.createHanningWindow((w, h), cv2.CV_32F)
    while True:
        buf = proc.stdout.read(size)
        if len(buf) < size:
            break
        frame = np.frombuffer(buf, np.uint8).reshape(h, w)
        f32 = frame.astype(np.float32)
        dx = dy = 0.0
        if prev is not None:
            (dx, dy), _ = cv2.phaseCorrelate(prev, f32, window)
        samples.append({
            "t": i / SAMPLE_FPS,
            "sharp": float(cv2.Laplacian(frame, cv2.CV_64F).var()),
            "bright": float(frame.mean()),
            "dx": float(dx),
            "dy": float(dy),
        })
        prev, i = f32, i + 1
    proc.wait()
    if not samples:
        raise RuntimeError(f"{path.name} could not be read.")
    if len(samples) > 1:  # the first sample has no previous frame: assume it moves like the next one
        samples[0]["dx"], samples[0]["dy"] = samples[1]["dx"], samples[1]["dy"]
    return samples


def score_samples(samples: list[dict]) -> list[float]:
    """Quality of each sample, roughly -3 (unusable) … 1.5 (great)."""
    import numpy as np

    dx = np.array([s["dx"] for s in samples])
    dy = np.array([s["dy"] for s in samples])
    k = 5  # ~1 s: the camera's intended path
    kernel = np.ones(k) / k
    pad = lambda a: np.pad(a, k // 2, mode="edge")  # noqa: E731 - so the first/last second is not misread as shake
    sx = np.convolve(pad(dx), kernel, mode="valid")
    sy = np.convolve(pad(dy), kernel, mode="valid")
    jitter = np.hypot(dx - sx, dy - sy)  # shake: motion that is not part of the smooth path
    speed = np.hypot(sx, sy)
    sharp = np.array([s["sharp"] for s in samples])
    ref = float(np.percentile(sharp, 75)) or 1.0
    bright = np.array([s["bright"] for s in samples])
    out = []
    for i in range(len(samples)):
        score = min(1.2, sharp[i] / ref)  # detail
        score -= 0.35 * jitter[i]  # shake
        score -= 0.06 * max(0.0, speed[i] - 12)  # whip pans blur and disorient
        score += 0.25 if 0.6 <= speed[i] <= 8 else 0  # a gently travelling camera looks filmed on purpose
        score -= 1.5 if bright[i] < 40 else 0.0  # too dark
        score -= 1.0 if bright[i] > 225 else 0.0  # blown out
        out.append(float(score))
    return out


# ---------- 2. selection ----------

# Windows scoring below this are shaky, blurry or badly exposed: a shorter tour is better than using them.
MIN_SCORE = -0.8


@dataclass
class Window:
    clip: int
    start: float
    length: float
    score: float


def pick_windows(clips: list[dict], count: int, src_length: float) -> list[Window]:
    """`count` windows of `src_length` seconds of footage: the best ones, spread over the clips in proportion
    to their length, never overlapping, returned in filming order (clip order, then time)."""
    edge = 0.4  # skip the very start / end of a clip (the button press, the hand lowering the phone)
    cands: list[Window] = []
    for ci, clip in enumerate(clips):
        scores, dur = clip["scores"], clip["duration"]
        lo = edge if dur > 2 * edge + 0.5 else 0.0
        hi = dur - lo  # usable footage: [lo, hi]
        length = min(src_length, hi - lo)
        if length < 0.5:
            continue
        t = lo
        while t + length <= hi + 1e-6:
            a = int(t * SAMPLE_FPS)
            b = max(a + 1, int((t + length) * SAMPLE_FPS))
            part = scores[a:b] or [scores[-1]]
            # the worst moment matters most: one big shake ruins a cut
            score = 0.6 * (sum(part) / len(part)) + 0.4 * min(part)
            cands.append(Window(ci, round(t, 2), round(length, 2), score))
            t += 0.4

    total = sum(c["duration"] for c in clips) or 1.0
    quota = {ci: max(1, round(count * c["duration"] / total)) for ci, c in enumerate(clips)}
    chosen: list[Window] = []

    def free(w: Window) -> bool:
        return all(o.clip != w.clip or w.start >= o.start + o.length + 0.3 or o.start >= w.start + w.length + 0.3 for o in chosen)

    good = sorted((w for w in cands if w.score >= MIN_SCORE), key=lambda w: -w.score)
    for w in good:
        if len(chosen) >= count:
            break
        if quota.get(w.clip, 0) > 0 and free(w):
            chosen.append(w)
            quota[w.clip] -= 1
    for w in good:  # quotas used up but time left: take the best remaining
        if len(chosen) >= count:
            break
        if w not in chosen and free(w):
            chosen.append(w)
    if not chosen and cands:  # nothing is good: still make a video from the least bad part
        chosen.append(max(cands, key=lambda w: w.score))
    return sorted(chosen, key=lambda w: (w.clip, w.start))


# ---------- 3. music tempo ----------

def beat_grid(audio: Path) -> tuple[float, float] | None:
    """(seconds per beat, time of the first beat) of a music file, or None if no steady beat is found."""
    import numpy as np

    sr = 11025
    proc = subprocess.run([_bin("ffmpeg"), "-v", "error", "-t", "90", "-i", str(audio), "-ac", "1", "-ar", str(sr),
                           "-f", "f32le", "-"], capture_output=True)
    x = np.frombuffer(proc.stdout, np.float32)
    if len(x) < sr * 4:
        return None
    hop = 256
    n = len(x) // hop
    energy = np.sqrt(np.add.reduceat(x[: n * hop] ** 2, np.arange(0, n * hop, hop)) / hop)
    onset = np.maximum(0.0, np.diff(np.log1p(energy * 100)))
    onset = onset - onset.mean()
    rate = sr / hop  # onset frames per second
    ac = np.correlate(onset, onset, mode="full")[len(onset) - 1:]
    lo, hi = int(rate * 60 / 160), int(rate * 60 / 70)  # 70–160 BPM
    if hi >= len(ac) or lo < 1:
        return None
    lag = lo + int(np.argmax(ac[lo:hi]))
    if ac[lag] <= 0:
        return None
    period = lag / rate
    phases = [onset[p::lag][: len(onset[::lag])].sum() for p in range(lag)]
    offset = int(np.argmax(phases)) / rate
    return period, offset


# ---------- 4. segments ----------

def _reframe(w: int, h: int, src_w: int, src_h: int) -> str:
    """Fill a w×h frame. A vertical frame is always filled (cropped), like Reels/TikTok editors do; a horizontal
    frame with vertical footage shows the whole picture on a blurred, enlarged copy of itself."""
    ratio = (src_w / src_h) / (w / h)
    if h >= w or ratio > 0.62:
        return f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}"
    return (f"split=2[bg][fg];[bg]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},boxblur=30:3,"
            f"eq=brightness=-0.08[bgb];[fg]scale={w}:{h}:force_original_aspect_ratio=decrease[fgs];"
            f"[bgb][fgs]overlay=(W-w)/2:(H-h)/2")


def render_segment(src: Path, info: dict, win: Window, out_seconds: float, fmt: str, settings: dict,
                   work: Path, index: int) -> Path:
    """One cut: stabilised, speed-ramped, reframed and graded, as a silent 30 fps H.264 file."""
    w, h = FORMATS[fmt]
    timing = STYLE_TIMING[settings["style"]]
    ss = ["-ss", f"{win.start:.3f}", "-t", f"{win.length:.3f}"]
    # Work at output size from the start (phone footage is often 4K): much faster stabilising and grading.
    # Both stabiliser passes must see the same pixels, so the detect pass gets the same scaling.
    factor = max(w / info["width"], h / info["height"])  # scale at which the footage just covers the frame
    pre = "" if factor >= 1 else \
        f"scale={round(info['width'] * factor / 2) * 2}:{round(info['height'] * factor / 2) * 2}:flags=bicubic,"
    stab = ""
    if settings.get("stabilize", True):
        if has_vidstab():
            trf = work / f"seg_{fmt}_{index}.trf"
            if not trf.exists():
                _run([_bin("ffmpeg"), "-v", "error", "-y", *ss, "-i", str(src), "-vf",
                      f"{pre}vidstabdetect=shakiness=6:accuracy=12:result={trf}", "-f", "null", "-"], "Measuring camera shake")
            stab = f"vidstabtransform=input={trf}:smoothing=18:optzoom=1:zoomspeed=0.2:interpol=bicubic,"
        else:
            stab = "deshake=rx=32:ry=32,"
    p = timing["ramp"]
    # Output time of a frame shown at input time T (from 0): O·(T/L)^p. p > 1: fast start, settling end.
    pts = f"setpts='({out_seconds:.4f}*pow(T/{win.length:.4f},{p}))/TB'" if p != 1 else \
        f"setpts=PTS*{out_seconds / win.length:.5f}"
    speed = win.length / out_seconds
    blur = "tmix=frames=3:weights='1 2 1'," if speed >= 1.7 else ""  # fast playback: a touch of motion blur
    vf = (f"{pre}{stab}setpts=PTS-STARTPTS,{blur}{pts},fps={FPS},{_reframe(w, h, info['width'], info['height'])},"
          f"{GRADES[settings['look']]},format=yuv420p")
    out = work / f"seg_{fmt}_{index:02d}.mp4"
    _run([_bin("ffmpeg"), "-v", "error", "-y", *ss, "-i", str(src), "-an", "-filter_complex", vf,
          "-t", f"{out_seconds:.3f}", "-r", str(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
          "-pix_fmt", "yuv420p", str(out)], f"Editing cut {index + 1}")
    return out


# ---------- 5. assembly ----------

def assemble(segments: list[Path], seconds: list[float], crossfade: float, music: Path | None, music_start: float,
             volume: float, out: Path) -> float:
    """Joins the cuts (hard cuts, or crossfades of `crossfade` seconds) and lays the music under them.
    Returns the length of the result in seconds."""
    inputs: list[str] = []
    filters: list[str] = []
    fade = crossfade > 0 and len(segments) > 1
    if fade:
        for seg in segments:
            inputs += ["-i", str(seg)]
        last, t = "[0:v]", seconds[0]
        for i in range(1, len(segments)):
            filters.append(f"{last}[{i}:v]xfade=transition=fade:duration={crossfade:.3f}:offset={t - crossfade:.3f}[x{i}]")
            last, t = f"[x{i}]", t + seconds[i] - crossfade
        total, video_map, music_index = t, last, len(segments)
    else:
        listing = out.with_name(out.stem + "_cuts.txt")
        listing.write_text("".join(f"file '{seg.as_posix()}'\n" for seg in segments), encoding="utf-8")
        inputs += ["-f", "concat", "-safe", "0", "-i", str(listing)]
        total, video_map, music_index = sum(seconds), "0:v", 1
    maps = ["-map", video_map]
    if music is not None:
        # Loop the music if the tour is longer, start it on the first beat, fade in and out.
        inputs += ["-stream_loop", "-1", "-ss", f"{music_start:.3f}", "-i", str(music)]
        fade_out = max(0.0, total - 1.8)
        filters.append(f"[{music_index}:a]atrim=0:{total:.3f},asetpts=PTS-STARTPTS,volume={volume:.2f},"
                       f"afade=t=in:d=0.3,afade=t=out:st={fade_out:.3f}:d=1.8,aresample=48000,"
                       f"aformat=channel_layouts=stereo[a]")
        maps += ["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]
    args = [_bin("ffmpeg"), "-v", "error", "-y", *inputs]
    if filters:
        args += ["-filter_complex", ";".join(filters)]
    args += [*maps, "-t", f"{total:.3f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
             "-pix_fmt", "yuv420p", "-r", str(FPS), "-movflags", "+faststart", str(out)]
    _run(args, "Joining the cuts")
    if not fade:
        listing.unlink(missing_ok=True)
    return total


# ---------- whole pipeline ----------

def make(clips: list[Path], settings: dict, music: Path | None, work: Path, outputs: dict[str, Path],
         step: Callable[[str, float], None]) -> dict:
    """Builds every requested format. Returns {duration, cuts, beat (s per beat or None), stabilizer, clips}."""
    work.mkdir(parents=True, exist_ok=True)
    timing = STYLE_TIMING[settings["style"]]

    step("analyse", 0.0)
    infos = []
    for i, c in enumerate(clips):
        info = probe(c)
        samples = analyse(c, info)
        infos.append({**info, "scores": score_samples(samples)})
        step("analyse", (i + 1) / len(clips))

    step("music", 0.0)
    grid = beat_grid(music) if music is not None else None
    beat = grid[0] if grid else None
    if beat:
        per = max(1, round(timing["seconds"] / beat))
        out_seconds = per * beat
        music_start = grid[1]
    else:
        out_seconds, music_start = timing["seconds"], 0.0
    src_length = out_seconds * timing["speed"]
    total_footage = sum(i["duration"] for i in infos)
    count = max(1, round(settings["length"] / max(0.5, out_seconds - timing["crossfade"])))
    count = min(count, max(1, int(total_footage / (src_length + 0.3))))
    windows = pick_windows(infos, count, src_length)
    if not windows:
        raise RuntimeError("The videos are too short to make a tour.")
    # A window shorter than wanted (a short clip) plays at the same speed, so its cut is shorter too.
    seconds = [round(min(out_seconds, w.length / timing["speed"]) * FPS) / FPS for w in windows]
    seconds = [max(0.6, s) for s in seconds]
    step("music", 1.0)

    result_duration = 0.0
    jobs_total = len(windows) * len(outputs)
    done = 0
    for fmt, out_path in outputs.items():
        segs = []
        for i, (w, secs) in enumerate(zip(windows, seconds)):
            segs.append(render_segment(clips[w.clip], infos[w.clip], w, secs, fmt, settings, work, i))
            done += 1
            step("edit", done / jobs_total)
        result_duration = assemble(segs, seconds, timing["crossfade"], music, music_start,
                                   settings["music_volume"], out_path)
        for s in segs:
            s.unlink(missing_ok=True)
    step("join", 1.0)
    for trf in work.glob("seg*.trf"):
        trf.unlink(missing_ok=True)
    return {
        "duration": round(result_duration, 2),
        "cuts": [{"clip": w.clip, "start": w.start, "length": w.length, "seconds": s, "score": round(w.score, 2)}
                 for w, s in zip(windows, seconds)],
        "beat": round(beat, 4) if beat else None,
        "stabilizer": ("vidstab" if has_vidstab() else "deshake") if settings.get("stabilize", True) else None,
        "clips": [{"width": i["width"], "height": i["height"], "duration": round(i["duration"], 2)} for i in infos],
    }
