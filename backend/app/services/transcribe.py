"""Speech-to-text with word timestamps using faster-whisper (runs locally, free)."""
from __future__ import annotations

import re
import threading
from pathlib import Path
from typing import Callable

from app.config import MODELS_DIR, WHISPER_LANGUAGE, WHISPER_MODEL

_model = None
_lock = threading.Lock()


def get_model():
    global _model
    with _lock:
        if _model is None:
            from faster_whisper import WhisperModel

            _model = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8", download_root=str(MODELS_DIR))
        return _model


def _load_wav_16k(path: Path):
    """Reads a 16 kHz mono 16-bit WAV into float32 samples (avoids faster-whisper's PyAV decoder)."""
    import wave

    import numpy as np

    with wave.open(str(path), "rb") as w:
        if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise RuntimeError("Whisper input must be a 16 kHz mono WAV.")
        data = w.readframes(w.getnframes())
    return np.frombuffer(data, dtype=np.int16).astype(np.float32) / 32768.0


# Whisper leaves out filler sounds ("um", "eh") unless the prompt shows them: these example lines
# make it write them down, so talking-head clean-up can cut them.
VERBATIM_PROMPTS = {
    # Also shows repeated and broken-off words ("I- I", "th- the"), which cuts.py removes.
    "en": "Umm, let me think like, hmm... Okay, I- I mean, th- the house is, uh, here's what I'm, like, thinking.",
    "id": "Eh, jadi, em... ya, gini, eee, rumah ini, hmm, punya tiga kamar.",
}


def transcribe(audio_16k: Path, duration: float, on_progress: Callable[[float], None] | None = None,
               verbatim: bool = False) -> tuple[list[dict], str]:
    """Takes a 16 kHz mono WAV. Returns ([{text, start, end}], detected_language).
    The spoken language is the server setting (WHISPER_LANGUAGE; None = detect it).
    verbatim=True also writes down filler sounds (for removing them from talking-head footage)."""
    model = get_model()
    lang = WHISPER_LANGUAGE
    segments, info = model.transcribe(
        _load_wav_16k(audio_16k),
        language=lang,
        word_timestamps=True,
        vad_filter=True,
        beam_size=5,
        initial_prompt=VERBATIM_PROMPTS.get(lang or "") if verbatim else None,
    )
    words: list[dict] = []
    for seg in segments:
        for w in seg.words or []:
            text = w.word.strip()
            if not text:
                continue
            # Whisper sometimes splits decimals ("$12" + ".4", "4" + ",6"): glue them back together.
            if words and re.match(r"^[.,]\d", text) and re.search(r"\d$", words[-1]["text"]):
                words[-1]["text"] += text
                words[-1]["end"] = float(w.end)
                continue
            words.append({"text": text, "start": float(w.start), "end": float(w.end)})
        if on_progress and duration > 0:
            on_progress(min(1.0, seg.end / duration))
    return words, info.language
