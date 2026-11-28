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


def normalize_audio(src: Path, dst: Path) -> None:
    """Converts any input audio to 44.1 kHz stereo WAV, used by both Whisper and the renderer."""
    _run([_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
          "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", str(dst)])


def speech_wav(src: Path, dst: Path) -> None:
    """16 kHz mono WAV, the format Whisper expects."""
    _run([_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
          "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dst)])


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
    af = (CLEAN_VOICE + ",aresample=48000") if clean_voice else "aresample=48000"
    total = None
    if keep:
        expr = "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in keep)
        vf = f"select='{expr}',setpts=N/FRAME_RATE/TB," + vf
        af = f"aselect='{expr}',asetpts=N/SR/TB," + af
        total = sum(b - a for a, b in keep)
    total = total or probe_video(src)["duration"]
    args = [_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
            "-vf", vf, "-af", af, "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-g", "15",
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
