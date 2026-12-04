"""FFmpeg helpers: audio prep, durations, thumbnails and the talking-head working copy."""
import json
import re
import shutil
import subprocess
from pathlib import Path
from typing import Callable


def _bin(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise RuntimeError(f"{name} was not found. Make sure FFmpeg is installed and on PATH.")
    return path


def _run(args: list[str]) -> subprocess.CompletedProcess:
    result = subprocess.run(args, capture_output=True, text=True, errors="replace")
    if result.returncode != 0:
        raise RuntimeError(f"{Path(args[0]).name} failed: {result.stderr.strip()[-600:]}")
    return result


def _audio_input(src: Path) -> tuple[list[str], str]:
    """Which audio track to use and how to bring it to plain mono/stereo.

    Phone videos can hold several audio tracks (iPhone: stereo plus a 4-channel "spatial audio"
    track) or tracks with an unusual or unknown channel layout. FFmpeg picks the track with the most
    channels by default, and some FFmpeg versions then fail with "Cannot select channel layout".
    So: use the first track with 1-2 channels (else the first track), and fold anything with more
    channels down to its first channel (the omni/front channel, which carries the speech).
    Returns (["-map", "0:a:N"], filter prefix ending in "," or "")."""
    try:
        out = _run([_bin("ffprobe"), "-v", "error", "-select_streams", "a", "-show_entries", "stream=channels",
                    "-of", "json", str(src)])
        channels = [int(s.get("channels") or 0) for s in json.loads(out.stdout).get("streams", [])]
    except (RuntimeError, ValueError):
        channels = []
    if not channels:
        return [], ""
    index = next((i for i, c in enumerate(channels) if 1 <= c <= 2), 0)
    prefix = "pan=mono|c0=c0," if channels[index] > 2 else ""
    return ["-map", f"0:a:{index}"], prefix


def normalize_audio(src: Path, dst: Path) -> None:
    """Converts any input audio to 44.1 kHz stereo WAV, used by both Whisper and the renderer."""
    maps, prefix = _audio_input(src)
    _run([_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), *maps,
          "-vn", "-af", prefix + "aresample=44100,aformat=sample_rates=44100:channel_layouts=stereo",
          "-c:a", "pcm_s16le", str(dst)])


def speech_wav(src: Path, dst: Path) -> None:
    """16 kHz mono WAV, the format Whisper expects."""
    maps, prefix = _audio_input(src)
    _run([_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), *maps,
          "-vn", "-af", prefix + "aresample=16000,aformat=sample_rates=16000:channel_layouts=mono",
          "-c:a", "pcm_s16le", str(dst)])


def audio_duration(path: Path) -> float:
    out = _run([_bin("ffprobe"), "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)])
    duration = float(json.loads(out.stdout)["format"]["duration"])
    if duration <= 0:
        raise RuntimeError("The file has no valid duration.")
    return duration


def probe_video(path: Path) -> dict:
    """{width, height, duration, has_audio} or a RuntimeError for files without a video stream."""
    out = _run([_bin("ffprobe"), "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration",
                "-of", "json", str(path)])
    info = json.loads(out.stdout)
    video = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), None)
    if not video:
        raise RuntimeError("The uploaded file has no video.")
    return {
        "width": int(video["width"]),
        "height": int(video["height"]),
        "duration": float(info["format"]["duration"]),
        "has_audio": any(s.get("codec_type") == "audio" for s in info["streams"]),
    }


# Voice clean-up for phone recordings on location: cut rumble, reduce steady noise (wind, hum,
# air-con, traffic), then even out the level to about -14 LUFS (what Reels/TikTok play at).
# Fade at each cut (seconds): long enough to remove clicks, short enough not to be heard as a fade.
CUT_FADE = 0.025
CLEAN_VOICE = "highpass=f=75,afftdn=nr=12:nf=-30:tn=1,loudnorm=I=-14:TP=-1.5:LRA=11"


def make_proxy(src: Path, dst: Path, keep: list[tuple[float, float]] | None, on_progress: Callable[[float], None],
               crop_x: float | None = None, clean_voice: bool = False) -> None:
    """Working copy for the renderer: 1080×1920 (cropped to 9:16), 30 fps, H.264 with short GOPs
    for fast frame access, AAC audio. `keep` = intervals to keep (pause removal).
    crop_x = horizontal centre of the 9:16 window (0..1 of the source width), None = centre."""
    if crop_x is None:
        vf = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p"
    else:
        vf = (f"scale=-2:1920,crop=1080:1920:'max(0,min(iw-1080,iw*{crop_x:.4f}-540))':0,"
              "fps=30,format=yuv420p")
    maps, prefix = _audio_input(src)
    # End on a layout every AAC encoder accepts (the source can be mono, stereo or something odd).
    af = prefix + ((CLEAN_VOICE + ",") if clean_voice else "") + \
        "aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo"
    total = None
    if keep and maps:
        # Video: keep the frames inside the intervals. Audio: every kept piece gets a very short fade in and
        # out, so a cut never lands mid-waveform (that is heard as a click or pop), then the pieces are joined.
        expr = "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in keep)
        n = len(keep)
        graph = [f"[0:v:0]select='{expr}',setpts=N/FRAME_RATE/TB,{vf}[vout]",
                 f"[{maps[1]}]{prefix}asplit={n}" + "".join(f"[s{i}]" for i in range(n))]
        for i, (a, b) in enumerate(keep):
            length = b - a
            fade = min(CUT_FADE, length / 3)
            graph.append(f"[s{i}]atrim=start={a:.3f}:end={b:.3f},asetpts=PTS-STARTPTS,"
                         f"afade=t=in:st=0:d={fade:.3f},afade=t=out:st={max(0.0, length - fade):.3f}:d={fade:.3f}[p{i}]")
        tail = af[len(prefix):]  # the prefix (channel fold-down) was applied before the split
        graph.append("".join(f"[p{i}]" for i in range(n)) + f"concat=n={n}:v=0:a=1,{tail}[aout]")
        total = sum(b - a for a, b in keep)
        streams = ["-filter_complex", ";".join(graph), "-map", "[vout]", "-map", "[aout]"]
    else:
        if keep:  # no audio track: cut the video only
            expr = "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in keep)
            vf = f"select='{expr}',setpts=N/FRAME_RATE/TB," + vf
            total = sum(b - a for a, b in keep)
        streams = ["-map", "0:v:0", *maps, "-vf", vf, *(["-af", af] if maps else [])]
    total = total or probe_video(src)["duration"]
    args = [_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), *streams,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-g", "15",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", str(dst)]
    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    for line in proc.stdout:
        if line.startswith("out_time_us="):
            try:
                on_progress(min(1.0, int(line.split("=")[1]) / 1e6 / total))
            except ValueError:
                pass
    err = proc.stderr.read()
    if proc.wait() != 0 or not dst.exists():
        raise RuntimeError(f"Preparing the video failed: {err.strip()[-600:]}")


def loudness(path: Path) -> float | None:
    """Integrated loudness in LUFS of a file's audio, or None if it can't be measured."""
    proc = subprocess.run([_bin("ffmpeg"), "-hide_banner", "-nostats", "-i", str(path), "-vn", "-af", "ebur128", "-f", "null", "-"],
                          capture_output=True, text=True, errors="replace")
    found = re.findall(r"I:\s+(-?[\d.]+) LUFS", proc.stderr)
    return float(found[-1]) if found else None


def make_thumbnail(video: Path, dst: Path, at_seconds: float = 1.5) -> None:
    _run([_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{at_seconds:.2f}",
          "-i", str(video), "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", str(dst)])


def find_silences(wav_16k: Path, min_length: float = 0.25) -> list[tuple[float, float]]:
    """Quiet stretches of a 16 kHz mono WAV, as (start, end) seconds, at least `min_length` long.

    Whisper often stretches a word's timing over the pause after it, so pauses are also found in the
    sound itself. The threshold adapts to the recording: between its noise floor and its speech level,
    so room noise, wind or a quiet voice don't need a fixed dB setting."""
    import wave

    import numpy as np

    with wave.open(str(wav_16k), "rb") as w:
        rate = w.getframerate()
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    hop = int(rate * 0.02)  # 20 ms frames
    n = len(samples) // hop
    if n < 10:
        return []
    frames = samples[: n * hop].reshape(n, hop)
    db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-9)
    floor, speech = np.percentile(db, 10), np.percentile(db, 90)
    contrast = speech - floor
    if contrast < 6:  # no clear difference between talking and silence: don't guess
        return []
    # A clean recording: well above the noise floor. A noisy one (room tone, air conditioning): halfway,
    # so soft speech is not taken for a pause (word starts are also protected, see cuts.WORD_GUARD).
    quiet = db < floor + (max(6.0, 0.3 * contrast) if contrast >= 10 else 0.5 * contrast)
    out: list[tuple[float, float]] = []
    start = None
    for i, q in enumerate(np.append(quiet, False)):
        if q and start is None:
            start = i
        elif not q and start is not None:
            if (i - start) * 0.02 >= min_length:
                out.append((round(start * 0.02, 3), round(i * 0.02, 3)))
            start = None
    return out
