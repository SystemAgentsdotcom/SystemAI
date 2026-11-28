"""Synthesises the sound effects used in videos (no samples, no licences).

Writes renderer/public/sfx/{whoosh,pop,tick,swish}.wav (44.1 kHz mono). Re-run to tweak:
    backend\\.venv\\Scripts\\python.exe scripts\\make_sfx.py
"""
from pathlib import Path
import wave

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parents[1] / "renderer" / "public" / "sfx"
rng = np.random.default_rng(7)


def write(name: str, x: np.ndarray, gain: float = 0.8) -> None:
    x = x / (np.max(np.abs(x)) + 1e-9) * gain
    fade = int(0.004 * SR)
    x[:fade] *= np.linspace(0, 1, fade)
    x[-fade:] *= np.linspace(1, 0, fade)
    OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())


def swept_noise(dur: float, f_from: float, f_to: float, peak: float, q: float = 0.12) -> np.ndarray:
    """Noise through a resonant band-pass whose centre sweeps f_from → f_to (state-variable filter)."""
    n = int(dur * SR)
    noise = rng.standard_normal(n)
    t = np.linspace(0, 1, n)
    fc = f_from * (f_to / f_from) ** t
    low = band = 0.0
    out = np.empty(n)
    for i in range(n):
        f = 2 * np.sin(np.pi * fc[i] / SR)
        high = noise[i] - low - q * band
        band += f * high
        low += f * band
        out[i] = band
    env = np.where(t < peak, (t / peak) ** 1.6, ((1 - t) / (1 - peak)) ** 2.2)
    return out * env


def whoosh() -> np.ndarray:
    return swept_noise(0.42, 350, 2600, peak=0.55, q=0.35) + 0.4 * swept_noise(0.42, 900, 5000, peak=0.6, q=0.6)


def swish() -> np.ndarray:  # shorter, brighter: small elements sliding in
    return swept_noise(0.22, 1500, 6000, peak=0.45, q=0.5)


def pop() -> np.ndarray:
    n = int(0.11 * SR)
    t = np.arange(n) / SR
    freq = 320 + 700 * np.exp(-t * 55)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    tone = np.sin(phase) * np.exp(-t * 38)
    click = rng.standard_normal(n) * np.exp(-t * 900) * 0.25
    return tone + click


def tick() -> np.ndarray:
    n = int(0.05 * SR)
    t = np.arange(n) / SR
    return (np.sin(2 * np.pi * 2400 * t) + 0.5 * np.sin(2 * np.pi * 3700 * t)) * np.exp(-t * 140)


if __name__ == "__main__":
    write("whoosh", whoosh(), 0.75)
    write("swish", swish(), 0.6)
    write("pop", pop(), 0.8)
    write("tick", tick(), 0.5)
    for f in sorted(OUT.glob("*.wav")):
        print(f.name, f.stat().st_size // 1024, "KB")
