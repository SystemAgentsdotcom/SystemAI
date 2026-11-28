"""B-roll for talking-head videos: listing photos shown full screen while the speaker talks about
that part of the property ("…the kitchen has an island…" → the kitchen photo).

Each photo has a short label (typed by the user, or taken from the file name). Labels and spoken
words are mapped to room tags in English and Indonesian, so "dapur.jpg" matches "the kitchen".
Matching is rule-based and deterministic; the user can change any shot in the scene editor.
Photos that are never named still appear on plain speaker beats, within a screen-time budget,
so a listing tour always shows the property.
"""
from __future__ import annotations

import re

MAX_PHOTOS = 20
BUDGET = 0.45          # at most this share of the video is B-roll
MIN_BEAT = 1.6         # seconds; shorter beats are too quick for a photo
MAX_USES = 2           # a photo is shown at most this often

# tag → words (lower case, Indonesian + English). Multi-word phrases are matched first.
ROOMS: dict[str, list[str]] = {
    "kitchen": ["dapur", "kitchen", "pantry", "kitchen set", "island", "kompor", "masak"],
    "dining": ["ruang makan", "meja makan", "dining", "makan"],
    "living": ["ruang tamu", "ruang keluarga", "living room", "living", "family room", "lounge", "sofa", "ruang santai"],
    "bedroom": ["kamar tidur", "kamar utama", "master bedroom", "bedroom", "kamar", "tidur", "walk in closet", "lemari"],
    "bathroom": ["kamar mandi", "bathroom", "toilet", "wc", "shower", "bathtub", "bathup", "wastafel", "jacuzzi"],
    "pool": ["kolam renang", "swimming pool", "pool", "kolam", "renang"],
    "garden": ["taman", "halaman", "garden", "backyard", "yard", "lawn", "kebun", "hijau"],
    "garage": ["garasi", "carport", "garage", "parkir", "parking", "mobil"],
    "facade": ["tampak depan", "fasad", "facade", "exterior", "eksterior", "depan rumah", "front", "bangunan", "gerbang", "pagar"],
    "outdoor": ["balkon", "teras", "rooftop", "balcony", "terrace", "porch", "patio", "gazebo"],
    "view": ["pemandangan", "view", "city view", "sunset", "laut", "ocean", "gunung", "mountain"],
    "office": ["ruang kerja", "home office", "office", "study", "ruang belajar"],
    "laundry": ["laundry", "ruang cuci", "jemur"],
    "stairs": ["tangga", "stairs", "staircase", "lantai dua", "lantai atas", "mezzanine"],
    "gym": ["gym", "fitness", "olahraga"],
    "area": ["lingkungan", "neighborhood", "neighbourhood", "lokasi", "location", "akses", "clubhouse", "cluster", "komplek", "kompleks"],
}
# Words that say "now look at the property" without naming a room.
GENERIC = {"rumah", "properti", "property", "house", "home", "unit", "listing", "hunian", "villa", "apartemen",
           "apartment", "interior", "desain", "design", "luas", "spacious", "modern", "mewah", "luxury"}
_STOP = {"the", "and", "with", "dengan", "yang", "dan", "ini", "itu", "foto", "photo", "image", "img", "dsc", "pic", "final", "edit"}

MOVES = ["push_in", "pan_right", "pull_out", "pan_left", "tilt_up", "push_in", "pan_left", "pull_out"]


def _clean(text: str) -> str:
    t = re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", text.lower().replace("_", " "))).strip()
    return re.sub(r"\b(\w{3,}?)nya\b", r"\1", t)  # Indonesian "-nya": dapurnya → dapur


def label_from_filename(name: str) -> str:
    """'kitchen_02.jpg' → 'Kitchen'; 'IMG_1234.JPG' → ''."""
    stem = re.sub(r"\.[^.]+$", "", name)
    words = [w for w in re.split(r"[\s_\-.]+", stem) if w and not re.search(r"\d", w) and w.lower() not in _STOP]
    return " ".join(words)[:40].strip().capitalize()


_PHRASES = sorted(((w, tag) for tag, words in ROOMS.items() for w in words), key=lambda x: -len(x[0].split()))


def tags_of(text: str) -> set[str]:
    """Room tags named in a text. Longer phrases win ("kamar mandi" is a bathroom, not a bedroom)."""
    t = f" {_clean(text)} "
    tags = set()
    for phrase, tag in _PHRASES:
        if f" {phrase} " in t:
            tags.add(tag)
            t = t.replace(f" {phrase} ", " | ")
    return tags


def _tokens(text: str) -> set[str]:
    return {w for w in _clean(text).split() if len(w) >= 4 and w not in _STOP}


def _score(photo: dict, text: str) -> int:
    score = 3 * len(photo["tags"] & tags_of(text))
    score += len(photo["tokens"] & _tokens(text))
    return score


def assign(scenes: list[dict], beats: list[dict], photos: list[dict]) -> list[dict]:
    """Sets layout "broll" + photo index + camera move on the beats that should show a photo.
    photos: [{label, width, height}] in upload order. Graphic beats (numbers, split screens,
    full-screen words) are left alone; the first and last beats stay on the speaker (hook and call to action)."""
    if not photos or not scenes:
        return scenes
    info = [{"tags": tags_of(p.get("label", "")), "tokens": _tokens(p.get("label", ""))} for p in photos]
    total = max(0.1, beats[-1]["end"] - beats[0]["start"])
    used_time = 0.0
    uses = [0] * len(photos)
    chosen: dict[int, int] = {}

    def free(i: int) -> bool:
        s, b = scenes[i], beats[i]
        return (0 < i < len(scenes) - 1 and s["layout"] in ("speaker", "speaker_icon") and b["end"] - b["start"] >= MIN_BEAT
                and used_time + (b["end"] - b["start"]) <= BUDGET * total
                and not (chosen.get(i - 1) is not None and chosen.get(i - 2) is not None))

    def take(i: int, p: int) -> None:
        nonlocal used_time
        chosen[i] = p
        uses[p] += 1
        used_time += beats[i]["end"] - beats[i]["start"]

    # 1) Beats that name a room or a photo's label.
    for i, b in enumerate(beats):
        if not free(i):
            continue
        best, best_score = None, 0
        for p, ph in enumerate(info):
            if uses[p] >= MAX_USES or chosen.get(i - 1) == p:
                continue
            sc = _score(ph, b["text"]) - uses[p]  # prefer photos not shown yet
            if sc > best_score:
                best, best_score = p, sc
        if best is not None and best_score >= 2:
            take(i, best)

    # 2) Photos nobody named: show them where the speaker talks about the property in general, then
    #    on other plain beats. Prefer a speaker shot between B-roll shots; never put a photo on a beat
    #    that names a room we have no photo of (it would show the wrong room).
    unused = [p for p in range(len(photos)) if uses[p] == 0]
    for generic_only, allow_near in ((True, False), (True, True), (False, False), (False, True)):
        for i, b in enumerate(beats):
            if not unused:
                break
            near = any(chosen.get(j) is not None for j in (i - 1, i + 1))
            if not free(i) or i in chosen or (near and not allow_near) or tags_of(b["text"]):
                continue
            if generic_only and not _tokens(b["text"]) & GENERIC:
                continue
            take(i, unused.pop(0))

    out = []
    for i, s in enumerate(scenes):
        if i in chosen:
            p = chosen[i]
            aspect = photos[p]["width"] / max(1, photos[p]["height"])
            move = MOVES[len([j for j in chosen if j < i]) % len(MOVES)]
            if aspect > 1.2 and move.startswith("tilt"):
                move = "pan_right"  # wide photos in a tall frame: pan across them
            s = {**s, "layout": "broll", "photo": p, "move": move, "accents": []}
        out.append(s)
    return out
