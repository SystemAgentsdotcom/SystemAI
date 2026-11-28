"""Cuts the narration into short beats (one scene each), on sentence boundaries where possible."""
from __future__ import annotations


def make_beats(words: list[dict], duration: float, target: float = 6.5) -> list[dict]:
    """Returns [{start, end, text}] covering 0..duration.

    target: preferred beat length in seconds (a reference style with fast cuts lowers it).
    """
    min_len = max(1.8, target * 0.43)
    hard_max = target * 1.4
    if not words:
        n = max(1, round(duration / target))
        return [{"start": duration * i / n, "end": duration * (i + 1) / n, "text": ""} for i in range(n)]

    groups: list[list[dict]] = []
    cur: list[dict] = []
    for w in words:
        cur.append(w)
        length = cur[-1]["end"] - cur[0]["start"]
        t = w["text"]
        if (length >= min_len and t.endswith((".", "!", "?"))) \
                or (length >= target and t.endswith((",", ";", ":"))) \
                or length >= hard_max:
            groups.append(cur)
            cur = []
    if cur:
        groups.append(cur)
    # Fold a too-short tail into the previous beat.
    if len(groups) > 1 and groups[-1][-1]["end"] - groups[-1][0]["start"] < min_len:
        tail = groups.pop()
        groups[-1].extend(tail)

    beats = []
    for i, g in enumerate(groups):
        start = 0.0 if i == 0 else g[0]["start"]
        beats.append({"start": start, "text": " ".join(w["text"] for w in g)})
    for i, b in enumerate(beats):
        b["end"] = beats[i + 1]["start"] if i + 1 < len(beats) else duration
    return beats
