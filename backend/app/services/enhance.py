"""Photo enhancement for property tours: AI upscaling and a gentle clean-up, all free and on the CPU.

Listing photos are often small, noisy or heavily compressed (copied from a portal, shot on an old phone).
The tour zooms into them, which shows every flaw. Each photo is:

1. measured: noise level and size,
2. denoised when noisy (OpenCV non-local means, strength from the measured noise),
3. upscaled with Real-ESRGAN (realesr-general-x4v3, BSD-3-Clause, Xintao Wang; converted to ONNX by
   scripts/convert_upscaler.py with denoise strength 0.5) when it is smaller than the tour needs,
   processed in tiles so memory stays small,
4. finished with a light touch: white balance, levels, local contrast, a little sharpening.

Every step is mild and blended with the original, so a good photo stays as it was. If anything fails the
photo is used as it is (a tour never fails because of this step).
"""
from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

MODEL_PATH = Path(os.getenv("UPSCALER_MODEL_PATH", Path(__file__).resolve().parents[1] / "data" / "models" / "realesr-general-x4v3-dn05.onnx"))
# Largest input (megapixels) given to the upscaler: ~15 s per photo on a 4-core CPU.
MAX_INPUT_MP = float(os.getenv("UPSCALE_MAX_INPUT_MP", "1.2"))
TILE = 256
PAD = 12

_session = None
_lock = threading.Lock()


def available() -> bool:
    try:
        import onnxruntime  # noqa: F401
    except ImportError:
        return False
    return MODEL_PATH.exists()


def _model():
    global _session
    with _lock:
        if _session is None:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = max(1, (os.cpu_count() or 2))
            _session = ort.InferenceSession(str(MODEL_PATH), opts, providers=["CPUExecutionProvider"])
        return _session


def noise_level(rgb: np.ndarray) -> float:
    """Estimated noise sigma (0-255 scale): Immerkær's fast method, measured in the smoothest parts of the
    photo only (walls, sky, ceilings), so texture such as wood grain or fabric is not taken for noise."""
    import cv2

    grey = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    kernel = np.array([[1, -2, 1], [-2, 4, -2], [1, -2, 1]], np.float32)
    conv = np.abs(cv2.filter2D(grey, -1, kernel)[1:-1, 1:-1])
    b = 16
    h, w = (conv.shape[0] // b) * b, (conv.shape[1] // b) * b
    if h == 0 or w == 0:
        return 0.0
    blocks = conv[:h, :w].reshape(h // b, b, w // b, b).mean(axis=(1, 3)).ravel()
    smooth = np.percentile(blocks, 15)
    return float(np.sqrt(np.pi / 2) * smooth / 6)


def upscale4(rgb: np.ndarray) -> np.ndarray:
    """4x super-resolution in overlapping tiles (uint8 RGB in, uint8 RGB out)."""
    session = _model()
    h, w, _ = rgb.shape
    img = rgb.astype(np.float32).transpose(2, 0, 1)[None] / 255.0
    out = np.zeros((3, h * 4, w * 4), np.float32)
    for y in range(0, h, TILE):
        for x in range(0, w, TILE):
            y0, x0 = max(0, y - PAD), max(0, x - PAD)
            y1, x1 = min(h, y + TILE + PAD), min(w, x + TILE + PAD)
            res = session.run(None, {"image": img[:, :, y0:y1, x0:x1]})[0][0]
            ty, tx = (y - y0) * 4, (x - x0) * 4
            th, tw = (min(h, y + TILE) - y) * 4, (min(w, x + TILE) - x) * 4
            out[:, y * 4: y * 4 + th, x * 4: x * 4 + tw] = res[:, ty: ty + th, tx: tx + tw]
    return (np.clip(out, 0, 1).transpose(1, 2, 0) * 255 + 0.5).astype(np.uint8)


def _finish(rgb: np.ndarray, sharpen: float) -> np.ndarray:
    """Gentle global fixes, each blended with the input so good photos are barely touched."""
    import cv2

    img = rgb.astype(np.float32)
    # White balance (grey world) only for a clear colour cast: warm interiors are often warm on purpose.
    means = img.reshape(-1, 3).mean(0) + 1e-3
    gains = np.clip(means.mean() / means, 0.85, 1.15)
    if np.abs(gains - 1).max() > 0.1:
        img *= 1 + (gains - 1) * 0.4
    # Levels: stretch the luminance between its 0.4 and 99.6 percentiles, 60% strength.
    lum = img @ np.array([0.299, 0.587, 0.114], np.float32)
    lo, hi = np.percentile(lum, [0.4, 99.6])
    if hi - lo > 40:
        stretched = (img - lo) * (255.0 / (hi - lo))
        img = img * 0.4 + stretched * 0.6
    img = np.clip(img, 0, 255).astype(np.uint8)
    # Local contrast (CLAHE on lightness), mild: brings out dull rooms without an "HDR" look.
    lab = cv2.cvtColor(img, cv2.COLOR_RGB2LAB)
    l_chan = lab[:, :, 0]
    clahe = cv2.createCLAHE(clipLimit=1.6, tileGridSize=(8, 8)).apply(l_chan)
    # Dark scenes (dusk, night) keep their mood: less local contrast there.
    mix = 0.35 if l_chan.mean() > 70 else 0.15
    lab[:, :, 0] = cv2.addWeighted(l_chan, 1 - mix, clahe, mix, 0)
    img = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB)
    # A little vibrance: dull colours more than already saturated ones.
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV).astype(np.float32)
    s = hsv[:, :, 1] / 255.0
    hsv[:, :, 1] = np.clip((s + 0.12 * s * (1 - s)) * 255, 0, 255)
    img = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)
    if sharpen > 0:
        blur = cv2.GaussianBlur(img, (0, 0), 1.2)
        img = cv2.addWeighted(img, 1 + sharpen, blur, -sharpen, 0)
    return img


def enhance(rgb: np.ndarray, target_long: int) -> tuple[np.ndarray, dict]:
    """Enhanced photo with its long side at most `target_long` (upscaled toward it when smaller),
    plus a short report of what was done."""
    import cv2

    h, w, _ = rgb.shape
    long_side = max(h, w)
    report = {"noise": round(noise_level(rgb), 1), "upscaled": False, "denoised": False, "source": [w, h]}
    img = rgb
    # 1. Denoise noisy photos before anything else (the upscaler would otherwise sharpen the noise).
    if report["noise"] > 3.0:
        strength = float(min(12.0, 1.5 + report["noise"] * 1.2))
        img = cv2.fastNlMeansDenoisingColored(img, None, strength, strength, 7, 21)
        report["denoised"] = True
    # 2. Upscale when the photo is clearly smaller than the tour needs.
    if long_side < target_long * 0.85 and available():
        scale_in = min(1.0, (MAX_INPUT_MP * 1e6 / (h * w)) ** 0.5)
        src = img if scale_in >= 1 else cv2.resize(img, (round(w * scale_in), round(h * scale_in)), interpolation=cv2.INTER_AREA)
        try:
            img = upscale4(src)
            report["upscaled"] = True
        except Exception:  # noqa: BLE001 - fall back to a plain resize
            log.exception("Upscaling failed, using the photo as it is")
    # 3. Bring to the target size: down when larger; up (smoothly) when a small photo is still short of it.
    hh, ww = img.shape[:2]
    f = target_long / max(hh, ww)
    if f < 1:
        img = cv2.resize(img, (round(ww * f), round(hh * f)), interpolation=cv2.INTER_AREA)
    elif max(hh, ww) < target_long * 0.85:
        img = cv2.resize(img, (round(ww * f), round(hh * f)), interpolation=cv2.INTER_LANCZOS4)
    # 4. Gentle finish; less sharpening after the upscaler (it already restored the edges).
    img = _finish(img, sharpen=0.15 if report["upscaled"] else 0.35)
    report["size"] = [img.shape[1], img.shape[0]]
    return img, report
