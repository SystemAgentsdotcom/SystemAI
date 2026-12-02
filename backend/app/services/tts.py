"""Script → voice-over, so users can type (or paste) what should be said instead of recording it.

Engine: Kokoro 82M (Apache 2.0) through kokoro-onnx, free and on this server's CPU (about 0.6 s of
work per second of speech). The model (310 MB) and voices (28 MB) are downloaded once from the
official kokoro-onnx GitHub release into MODELS_DIR, like the depth model.
"""
from __future__ import annotations

import logging
import os
import re
import threading
import urllib.request
import wave
from pathlib import Path

from app.config import MODELS_DIR

log = logging.getLogger("tts")

RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
MODEL_PATH = Path(os.getenv("TTS_MODEL_PATH", MODELS_DIR / "kokoro-v1.0.onnx"))
VOICES_PATH = Path(os.getenv("TTS_VOICES_PATH", MODELS_DIR / "kokoro-voices-v1.0.bin"))
PREVIEW_DIR = MODELS_DIR / "voice_previews"
MAX_SCRIPT_CHARS = int(os.getenv("MAX_SCRIPT_CHARS", "4000"))  # about 4-5 minutes of speech

# The voices offered on the website: id → (name, description, Kokoro language code).
VOICES = {
    "af_heart": ("Hannah", "Warm, friendly woman · US", "en-us"),
    "af_bella": ("Bella", "Bright, energetic woman · US", "en-us"),
    "am_michael": ("Michael", "Calm, confident man · US", "en-us"),
    "am_puck": ("Parker", "Upbeat, lively man · US", "en-us"),
    "bf_emma": ("Emma", "Clear, polished woman · UK", "en-gb"),
    "bm_george": ("George", "Deep, trustworthy man · UK", "en-gb"),
}
DEFAULT_VOICE = "af_heart"
SPEEDS = {"slow": 0.9, "normal": 1.0, "fast": 1.12}
PREVIEW_TEXT = "Hi! This is how your video will sound. Clear, natural, and ready in minutes."

_engine = None
_lock = threading.Lock()


def voice_list() -> list[dict]:
    return [{"id": k, "name": v[0], "description": v[1]} for k, v in VOICES.items()]


def _download(url: str, dst: Path, min_bytes: int) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".part")
    log.info("Downloading %s", url)
    with urllib.request.urlopen(url, timeout=300) as resp, tmp.open("wb") as f:
        while chunk := resp.read(1 << 20):
            f.write(chunk)
    if tmp.stat().st_size < min_bytes:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("The voice model download was incomplete. Try again.")
    tmp.replace(dst)


def _get_engine():
    global _engine
    with _lock:
        if _engine is None:
            try:
                from kokoro_onnx import Kokoro
            except ImportError as exc:
                raise RuntimeError("The voice generator is not installed (pip install kokoro-onnx).") from exc
            if not MODEL_PATH.exists():
                _download(f"{RELEASE}/kokoro-v1.0.onnx", MODEL_PATH, 300_000_000)
            if not VOICES_PATH.exists():
                _download(f"{RELEASE}/voices-v1.0.bin", VOICES_PATH, 20_000_000)
            _engine = Kokoro(str(MODEL_PATH), str(VOICES_PATH))
        return _engine


def clean_script(text: str) -> str:
    """Plain spoken text: no markdown, no stage directions in brackets, tidy spacing."""
    text = re.sub(r"\[[^\]]*\]|\([^)]*(?:pause|music|beat)[^)]*\)", " ", text or "", flags=re.I)
    text = re.sub(r"[*_#>`~]+", " ", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{2,}", "\n", text)
    return text.strip()


def chunks(text: str, limit: int = 220) -> list[str]:
    """One piece per sentence (very long sentences are split at a comma or space). Each piece is
    spoken separately, so its exact start and end in the audio are known for the captions."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?…])\s+|\n+", text) if s.strip()]
    out: list[str] = []
    for s in sentences:
        while len(s) > limit:
            cut = s.rfind(",", 0, limit)
            cut = cut if cut > 40 else s.rfind(" ", 0, limit)
            cut = cut if cut > 40 else limit
            out.append(s[:cut + 1].strip())
            s = s[cut + 1:].strip()
        if s:
            out.append(s)
    return out


def _spoken_weight(word: str) -> float:
    """Roughly how long a written word takes to say: "18%" is said as "eighteen percent"."""
    letters = len(re.sub(r"[^A-Za-z]", "", word))
    digits = len(re.sub(r"\D", "", word))
    extra = 7 * word.count("%") + 5 * word.count("$") + (3 if re.search(r"[,;:]$", word) else 0)
    return letters + 4 * digits + extra + 2


def _word_times(piece: str, start: float, end: float) -> list[dict]:
    """Spreads the words of one spoken piece over its time span, longer words and words before a
    comma taking longer (close enough for word-by-word captions; the piece edges are exact)."""
    words = piece.split()
    weights = [_spoken_weight(w) for w in words]
    total = sum(weights) or 1
    out, t = [], start
    for w, wt in zip(words, weights):
        d = (end - start) * wt / total
        out.append({"text": w, "start": round(t, 3), "end": round(t + d * 0.92, 3)})
        t += d
    return out


def _write_wav(samples, rate: int, dst: Path) -> None:
    import numpy as np

    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2")
    with wave.open(str(dst), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


def synthesize(text: str, dst: Path, voice: str = DEFAULT_VOICE, speed: str = "normal",
               progress=None) -> tuple[float, list[dict]]:
    """Writes the spoken script to dst (WAV). Returns (length in seconds, words with times), so no
    speech recognition is needed afterwards and the captions show exactly what was written."""
    import numpy as np

    text = clean_script(text)
    if len(text) < 10:
        raise RuntimeError("The script is too short.")
    if voice not in VOICES:
        voice = DEFAULT_VOICE
    lang = VOICES[voice][2]
    engine = _get_engine()
    parts = chunks(text)
    audio, words, rate, pos = [], [], 24000, 0
    lead = np.zeros(int(rate * 0.25), dtype=np.float32)  # a breath before the first word
    audio.append(lead)
    pos += len(lead)
    for i, part in enumerate(parts):
        samples, rate = engine.create(part, voice=voice, speed=SPEEDS.get(speed, 1.0), lang=lang)
        words += _word_times(part, pos / rate, (pos + len(samples)) / rate)
        audio.append(samples)
        pos += len(samples)
        gap = np.zeros(int(rate * (0.35 if part.endswith((".", "!", "?", "…")) else 0.2)), dtype=np.float32)
        audio.append(gap)
        pos += len(gap)
        if progress:
            progress((i + 1) / len(parts))
    full = np.concatenate(audio)
    _write_wav(full, rate, dst)
    return len(full) / rate, words


def preview(voice: str) -> Path:
    """A short sample of a voice (made once, then cached)."""
    if voice not in VOICES:
        raise KeyError(voice)
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    path = PREVIEW_DIR / f"{voice}.wav"
    if not path.exists():
        synthesize(PREVIEW_TEXT, path, voice)
    return path
