"""Automatic checks after a talking-head render: a short report shown with the video.

Most problems are already prevented before rendering (voice levelled to -14 LUFS, framing on the
face, captions placed away from the face, B-roll budget); these checks confirm it and point out
what the user may want to fix by hand.
"""
from __future__ import annotations

from pathlib import Path

from app.services import media

LONG_PAUSE = 1.5
REELS_MAX = 90


def _item(level: str, text: str) -> dict:
    return {"level": level, "text": text}


def run(video: Path, plan: dict, scenes: list[dict], words: list[dict], duration: float, job: dict) -> list[dict]:
    out: list[dict] = []
    opts = job.get("th_options") or {}

    lufs = media.loudness(video)
    if lufs is not None:
        if lufs < -20:
            out.append(_item("warn", f"The sound is quiet ({lufs:.0f} LUFS). Turn on “Clean up voice” or record closer to the mic."))
        elif lufs > -9:
            out.append(_item("warn", f"The sound is very loud ({lufs:.0f} LUFS) and may distort on phones."))
        else:
            out.append(_item("ok", f"Sound level {lufs:.0f} LUFS (social media aim for about -14)."))

    face = plan.get("face")
    if face is None:
        out.append(_item("warn", "No face was found, so the footage is centre-cropped and captions use the default position."))
    else:
        where = "above" if plan.get("face_y", 0.36) > 0.5 else "below"
        out.append(_item("ok", f"Face found in {round(face['coverage'] * 100)}% of the footage; framing follows it and captions sit {where} it."))
        if face.get("spread", 0) > 0.12:
            out.append(_item("warn", "The speaker moves a lot from side to side; the framing uses their average position."))

    photos = plan.get("photos") or []
    if photos:
        used = {s.get("photo") for s in scenes if s.get("layout") == "broll"}
        shown = sum(1 for i in range(len(photos)) if i in used)
        out.append(_item("ok" if shown else "warn", f"{shown} of {len(photos)} property photos are used as B-roll."))
        missing = [p["label"] or p.get("name", f"photo {i + 1}") for i, p in enumerate(photos) if i not in used]
        if missing:
            out.append(_item("warn", "Not shown: " + ", ".join(missing[:6]) + ("…" if len(missing) > 6 else "")
                             + ". Mention the room in the video or pick the photo in Edit scenes."))

    if opts.get("remove_stumbles") and plan.get("stumbles_removed"):
        out.append(_item("ok", f"Removed {plan['stumbles_removed']} words from stumbles, fillers and retakes."))
    if opts.get("remove_stumbles") and plan.get("ai_phrases_removed"):
        out.append(_item("ok", f"The AI editor cut {plan['ai_phrases_removed']} unneeded phrases (repeats, filler phrases, asides)."))

    if not job.get("cut_silences", True):
        gaps = sum(1 for a, b in zip(words, words[1:]) if b["start"] - a["end"] > LONG_PAUSE)
        if gaps:
            out.append(_item("warn", f"{gaps} pauses longer than {LONG_PAUSE:g} s remain. Turn on “Remove pauses” for a tighter edit."))

    if duration > REELS_MAX:
        out.append(_item("warn", f"The video is {duration:.0f} s long; Reels and Shorts work best under {REELS_MAX} s."))
    return out
