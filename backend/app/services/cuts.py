"""Silence removal for talking-head footage, based on Whisper word timings."""
from __future__ import annotations

PAD_BEFORE = 0.12   # keep a little air before a word
PAD_AFTER = 0.18    # and after it
MERGE_GAP = 0.40    # shorter pauses stay (natural rhythm)
MIN_SAVING = 0.6    # don't bother cutting if it saves less than this


def keep_intervals(words: list[dict], duration: float) -> list[tuple[float, float]] | None:
    """Intervals of the original video to keep, or None when cutting isn't worth it."""
    if not words:
        return None
    spans: list[list[float]] = []
    for w in words:
        a = max(0.0, w["start"] - PAD_BEFORE)
        b = min(duration, w["end"] + PAD_AFTER)
        if spans and a - spans[-1][1] <= MERGE_GAP:
            spans[-1][1] = max(spans[-1][1], b)
        else:
            spans.append([a, b])
    kept = sum(b - a for a, b in spans)
    if duration - kept < MIN_SAVING:
        return None
    return [(round(a, 3), round(b, 3)) for a, b in spans]


def remap_time(t: float, intervals: list[tuple[float, float]]) -> float:
    """Original time → time in the cut video."""
    offset = 0.0
    for a, b in intervals:
        if t < a:
            return offset
        if t <= b:
            return offset + (t - a)
        offset += b - a
    return offset


def remap_words(words: list[dict], intervals: list[tuple[float, float]]) -> list[dict]:
    out = []
    for w in words:
        s, e = remap_time(w["start"], intervals), remap_time(w["end"], intervals)
        out.append({**w, "start": round(s, 3), "end": round(max(e, s + 0.05), 3)})
    return out
