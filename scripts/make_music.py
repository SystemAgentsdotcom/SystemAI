"""Generates the built-in background music for property tours (renderer/public/music/*.mp3).

The tracks are synthesised from scratch here (no samples, no third-party recordings), so they are free
to use commercially. Each one loops seamlessly; the renderer repeats it for longer tours.
Run from the project root:  python scripts/make_music.py   (needs numpy and FFmpeg)
"""
from __future__ import annotations

import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parents[1] / "renderer" / "public" / "music"


def note(name: str) -> float:
    names = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}
    pitch, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[pitch] + 12 * (octave + 1) - 69) / 12)


def envelope(n: int, attack: float, release: float) -> np.ndarray:
    a, r = int(attack * SR), int(release * SR)
    env = np.ones(n)
    env[:a] = np.linspace(0, 1, a) ** 2 if a else 1
    if r:
        env[-r:] *= np.linspace(1, 0, r) ** 2
    return env


def pad(freq: float, seconds: float, bright: float = 0.25) -> np.ndarray:
    """Soft detuned saw-ish pad: a few partials on three slightly detuned voices."""
    t = np.arange(int(seconds * SR)) / SR
    out = np.zeros_like(t)
    for detune in (-0.004, 0.0, 0.0045):
        f = freq * (1 + detune)
        for k in range(1, 7):
            out += (bright ** (k - 1)) / k * np.sin(2 * np.pi * f * k * t + k * 0.7)
    return out / 3


def pluck(freq: float, seconds: float) -> np.ndarray:
    t = np.arange(int(seconds * SR)) / SR
    tone = np.sin(2 * np.pi * freq * t) + 0.3 * np.sin(2 * np.pi * 2 * freq * t) + 0.1 * np.sin(2 * np.pi * 3 * freq * t)
    return tone * np.exp(-t * 3.2) * envelope(len(t), 0.004, 0.05)


def reverb(x: np.ndarray, mix: float = 0.35) -> np.ndarray:
    """Cheap stereo-ish reverb: a handful of feedback delays (Schroeder-style)."""
    out = x.copy()
    for delay, gain in ((0.0297, 0.72), (0.0371, 0.7), (0.0411, 0.68), (0.0437, 0.66), (0.113, 0.4), (0.211, 0.3)):
        d = int(delay * SR)
        y = np.zeros(len(x) + d * 12)
        y[: len(x)] = x
        for i in range(1, 12):
            y[d * i: d * i + len(x)] += x * gain ** i
        out = out + mix / 6 * y[: len(x)]
    return out


def loop_seamless(x: np.ndarray, length: int, fade: int) -> np.ndarray:
    """Folds the tail past `length` back onto the start so the loop has no click or gap."""
    body = x[:length].copy()
    tail = x[length: length + fade]
    ramp = np.linspace(1, 0, len(tail))
    body[: len(tail)] = body[: len(tail)] * (1 - ramp) + tail * ramp
    return body


def render(chords: list[list[str]], bar: float, arpeggio: bool, bright: float) -> np.ndarray:
    length = int(len(chords) * bar * SR)
    total = length + int(4 * SR)
    mix = np.zeros(total)
    for i, chord in enumerate(chords):
        start = int(i * bar * SR)
        for n in chord:
            p = pad(note(n), bar + 1.6, bright) * envelope(int((bar + 1.6) * SR), 1.2, 1.6)
            mix[start: start + len(p)] += 0.16 * p
        bass = pad(note(chord[0][:-1] + "2"), bar + 1.0, 0.1) * envelope(int((bar + 1.0) * SR), 0.6, 1.0)
        mix[start: start + len(bass)] += 0.22 * bass
        if arpeggio:
            step = bar / 8
            seq = chord[1:] + [chord[1][:-1] + str(int(chord[1][-1]) + 1)]
            for k in range(8):
                f = note(seq[[0, 1, 2, 1, 3, 2, 1, 2][k] % len(seq)])
                s = start + int(k * step * SR)
                pl = pluck(f * 2, 1.2) * (0.09 if k % 2 == 0 else 0.06)
                mix[s: s + len(pl)] += pl[: max(0, min(len(pl), total - s))]
    mix = reverb(mix)
    looped = loop_seamless(mix, length, int(4 * SR))
    looped /= np.max(np.abs(looped)) + 1e-9
    return looped * 0.8


TRACKS = {
    # Slow, warm and spacious: interiors, luxury listings.
    "warm-ambient": dict(chords=[["C3", "E4", "G4", "B4"], ["A2", "C4", "E4", "G4"], ["F2", "A3", "C4", "E4"], ["G2", "B3", "D4", "E4"]] * 2,
                         bar=4.0, arpeggio=False, bright=0.22),
    # Gentle pulse with a plucked arpeggio: modern homes, upbeat tours.
    "elegant-pulse": dict(chords=[["D3", "F#4", "A4", "C#5"], ["B2", "D4", "F#4", "A4"], ["G2", "B3", "D4", "F#4"], ["A2", "C#4", "E4", "A4"]] * 2,
                          bar=2.666, arpeggio=True, bright=0.3),
    # Brighter, hopeful: exteriors and family homes.
    "bright-horizon": dict(chords=[["F3", "A4", "C5", "E5"], ["C3", "G4", "C5", "E5"], ["D3", "F4", "A4", "C5"], ["A#2", "D4", "F4", "A4"]] * 2,
                           bar=3.0, arpeggio=True, bright=0.35),
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, spec in TRACKS.items():
        mono = render(**spec)
        # Slightly different reverb tail per side for width.
        right = np.roll(mono, int(0.011 * SR))
        stereo = np.stack([mono, 0.92 * right + 0.08 * mono], axis=1)
        pcm = (np.clip(stereo, -1, 1) * 32767).astype(np.int16)
        wav = OUT / f"{name}.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(pcm.tobytes())
        mp3 = OUT / f"{name}.mp3"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-af", "loudnorm=I=-18:TP=-1.5:LRA=11",
                        "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", str(mp3)], check=True)
        wav.unlink()
        print(f"{mp3.name}: {len(mono) / SR:.1f} s")


if __name__ == "__main__":
    sys.exit(main())
