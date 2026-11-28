"""Where is the speaker's face? Used to frame horizontal footage in 9:16 (instead of a blind
centre crop), to anchor zooms on the face and to keep captions off it.

Frames are sampled with FFmpeg (2 per second, small and grey) and searched with OpenCV's built-in
face detector. OpenCV is optional: without it the footage is centre-cropped as before.
"""
from __future__ import annotations

import logging
import shutil
import statistics
import subprocess
from pathlib import Path

log = logging.getLogger("face")
SAMPLE_FPS = 2
SAMPLE_W = 480
MAX_SAMPLES = 240  # about 2 minutes of samples is plenty for a static camera


def detect(video: Path, width: int, height: int, duration: float) -> dict | None:
    """{x, y, size, coverage} in 0..1 of the original frame (face centre, face height, share of
    sampled frames with a face), or None when OpenCV is missing or no face was found."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        log.info("OpenCV is not installed; using a centre crop")
        return None
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or width <= 0 or height <= 0:
        return None
    w = SAMPLE_W
    h = max(2, round(height * w / width / 2) * 2)
    fps = min(SAMPLE_FPS, MAX_SAMPLES / max(1.0, duration))
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-i", str(video), "-vf", f"fps={fps:.4f},scale={w}:{h},format=gray",
         "-f", "rawvideo", "-"], capture_output=True)
    if proc.returncode != 0 or not proc.stdout:
        return None
    frames = np.frombuffer(proc.stdout, dtype=np.uint8)
    n = len(frames) // (w * h)
    if n == 0:
        return None
    frames = frames[: n * w * h].reshape(n, h, w)
    cascade = cv2.CascadeClassifier(str(Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"))
    xs, ys, sizes = [], [], []
    for f in frames:
        faces = cascade.detectMultiScale(f, scaleFactor=1.1, minNeighbors=6, minSize=(max(24, w // 20), max(24, w // 20)))
        if len(faces) == 0:
            continue
        x, y, fw, fh = max(faces, key=lambda r: r[2] * r[3])  # the biggest face is the speaker
        xs.append((x + fw / 2) / w)
        ys.append((y + fh / 2) / h)
        sizes.append(fh / h)
    if len(xs) < max(2, n * 0.2):
        return None
    # Plain floats (not numpy), so the result can be saved as JSON.
    return {"x": round(float(statistics.median(xs)), 4), "y": round(float(statistics.median(ys)), 4),
            "size": round(float(statistics.median(sizes)), 4), "coverage": round(len(xs) / n, 3),
            "spread": round(float(statistics.pstdev(xs)), 4)}


def crop_x(face: dict | None, width: int, height: int) -> float | None:
    """Horizontal centre (0..1 of the source width) of a 9:16 window that keeps the face in frame,
    or None for a centre crop (vertical footage, or no face)."""
    if not face or width / height <= 9 / 16 + 0.01:
        return None
    window = (9 / 16) * height / width  # window width as a share of the source width
    # Leave the speaker a little toward the middle rather than glued to the window edge.
    half = window / 2
    return round(min(1 - half, max(half, face["x"])), 4)


def face_y_in_frame(face: dict | None, width: int, height: int) -> float:
    """Vertical face position in the 1080×1920 output (0 = top). Default for unknown: 0.36."""
    if not face:
        return 0.36
    src_aspect = width / height
    if src_aspect >= 9 / 16:
        y = face["y"]  # full height is kept
    else:
        # Taller than 9:16: the top and bottom are cropped evenly.
        visible = (9 / 16) / src_aspect
        y = (face["y"] - (1 - visible) / 2) / visible
    return round(min(0.75, max(0.15, y)), 4)
