"""Depth maps for photos (which parts are near, which are far), used for the 2.5D camera moves.

Model: MiDaS v2.1 small (MIT licence, Intel ISL), 66 MB ONNX, runs on CPU in about a second per photo.
It is downloaded once from the official GitHub release into MODELS_DIR. Without onnxruntime or the
model the tour still works, with flat 2D camera moves instead of parallax.
"""
from __future__ import annotations

import logging
import os
import threading
import urllib.request
from pathlib import Path

from app.config import MODELS_DIR

log = logging.getLogger("depth")

MODEL_URL = os.getenv("DEPTH_MODEL_URL", "https://github.com/isl-org/MiDaS/releases/download/v2_1/model-small.onnx")
MODEL_PATH = Path(os.getenv("DEPTH_MODEL_PATH", MODELS_DIR / "midas-small.onnx"))
ENABLED = os.getenv("DEPTH_ENABLED", "1") not in ("0", "false", "no")
SIZE = 256
MEAN = (0.485, 0.456, 0.406)
STD = (0.229, 0.224, 0.225)

_session = None
_lock = threading.Lock()
_failed = False


def _download() -> None:
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = MODEL_PATH.with_suffix(".part")
    log.info("Downloading the depth model (66 MB) from %s", MODEL_URL)
    with urllib.request.urlopen(MODEL_URL, timeout=120) as resp, tmp.open("wb") as f:
        while chunk := resp.read(1 << 20):
            f.write(chunk)
    if tmp.stat().st_size < 10_000_000:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("The depth model download was incomplete.")
    tmp.replace(MODEL_PATH)


def _get_session():
    """The ONNX session, or None when depth is unavailable (then camera moves are 2D)."""
    global _session, _failed
    with _lock:
        if _session is not None or _failed or not ENABLED:
            return _session
        try:
            import onnxruntime as ort

            if not MODEL_PATH.exists():
                _download()
            opts = ort.SessionOptions()
            opts.log_severity_level = 3
            _session = ort.InferenceSession(str(MODEL_PATH), opts, providers=["CPUExecutionProvider"])
        except Exception as exc:  # noqa: BLE001 - optional feature
            log.warning("Depth maps disabled: %s", exc)
            _failed = True
        return _session


def available() -> bool:
    return _get_session() is not None


def estimate(photo: Path, out: Path, max_side: int = 768) -> bool:
    """Writes a smoothed 8-bit grayscale depth map (white = near) next to the photo. False if unavailable."""
    session = _get_session()
    if session is None:
        return False
    import numpy as np
    from PIL import Image, ImageFilter

    img = Image.open(photo).convert("RGB")
    x = np.asarray(img.resize((SIZE, SIZE), Image.BICUBIC), dtype=np.float32) / 255.0
    x = (x - np.array(MEAN, dtype=np.float32)) / np.array(STD, dtype=np.float32)
    x = x.transpose(2, 0, 1)[None]
    inv_depth = session.run(None, {session.get_inputs()[0].name: x})[0][0]  # MiDaS: larger = nearer

    # Robust normalisation, so one very near or far spot does not flatten everything else.
    lo, hi = np.percentile(inv_depth, [2, 98])
    d = np.clip((inv_depth - lo) / max(hi - lo, 1e-6), 0, 1)
    w, h = img.size
    scale = min(1.0, max_side / max(w, h))
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    depth_img = Image.fromarray((d * 255).astype(np.uint8)).resize(size, Image.BICUBIC)
    # Soft edges hide stretching where near and far meet.
    depth_img = depth_img.filter(ImageFilter.GaussianBlur(radius=max(2, size[0] // 160)))
    out.parent.mkdir(parents=True, exist_ok=True)
    depth_img.save(out, optimize=True)
    return True
