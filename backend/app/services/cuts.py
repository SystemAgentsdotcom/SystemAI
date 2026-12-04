"""Talking-head cleanup based on Whisper word timings: pause removal, and dropping stumbles,
filler sounds and retakes (a sentence started, abandoned and said again: only the last take stays)."""
from __future__ import annotations

import re
from difflib import SequenceMatcher

# Tight, social-media pacing: only a breath stays between phrases. Every cut becomes a jump cut,
# which the renderer hides with a change of framing (see jump_points).
PAD_BEFORE = 0.08   # keep a little air before a word
PAD_AFTER = 0.12    # and after it
MERGE_GAP = 0.18    # shorter pauses stay (natural rhythm)
MIN_SAVING = 0.4    # don't bother cutting if it saves less than this
QUIET_MIN_CUT = 0.18  # a pause found in the sound is cut when this much remains after the air
MIN_SHOT = 0.8      # jump cuts closer together than this get no framing change (no flicker)

PHRASE_GAP = 0.35   # a pause this long (or a comma / full stop) ends a phrase
STUTTER_GAP = 0.5   # "the the" said within this time is a stutter
MAX_RETAKE_WORDS = 14  # longer phrases are real sentences, not abandoned starts
RETAKE_GAP = 6.0    # a retake can start this long after the abandoned try (a pause to think)
ONE_LETTER_WORDS = {"i", "a"}  # "I I think", "a a house": one-letter stutters
FILLERS = {"eh", "em", "emm", "ehm", "uh", "uhm", "um", "umm", "erm", "hmm", "mm", "mmm", "ah", "eee", "eeh"}


def _norm(text: str) -> str:
    return re.sub(r"[^\w]", "", text.lower())


def _phrases(words: list[dict]) -> list[list[int]]:
    """Indexes of words grouped into phrases (split on pauses and punctuation)."""
    out: list[list[int]] = []
    cur: list[int] = []
    for i, w in enumerate(words):
        if cur and w["start"] - words[cur[-1]]["end"] > PHRASE_GAP:
            out.append(cur)
            cur = []
        cur.append(i)
        if re.search(r"[.,!?;:…—-]$", w["text"]):
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out


# Words a take often starts with that the retry leaves out ("So the price is, the price is only…").
LEAD_INS = {"so", "and", "but", "okay", "ok", "well", "now", "like", "jadi", "nah", "terus", "dan"}


def _is_retake(a: list[str], b: list[str]) -> bool:
    """True when phrase a looks like an abandoned first try of phrase b."""
    if len(a) >= 3 and a[0] in LEAD_INS and (not b or b[0] != a[0]) and _is_retake(a[1:], b):
        return True
    if not a or len(b) < 2 or len(a) > MAX_RETAKE_WORDS:
        return False
    k = min(len(a), 3)
    if k >= 2 and b[:k] == a[:k]:
        return True
    if len(a) == 1:
        return a[0] == b[0] and len(a[0]) >= 2
    # Same start reworded a little ("rumah ini memiliki" → "rumah ini punya tiga kamar").
    return len(a) >= 3 and a[0] == b[0] and SequenceMatcher(None, a, b[: len(a)]).ratio() >= 0.75


def _cut_off(i: int, words: list[dict], tokens: list[str]) -> bool:
    """A word broken off and started again: "th- the", "bea- beautiful", "Thi— This"."""
    if i + 1 >= len(words) or not re.search(r"[-—–]$", words[i]["text"].strip()):
        return False
    t, nxt = tokens[i], tokens[i + 1]
    return bool(t) and not t.isdigit() and (nxt.startswith(t) or t.startswith(nxt)) \
        and words[i + 1]["start"] - words[i]["end"] < STUTTER_GAP * 2


def find_stumbles(words: list[dict]) -> set[int]:
    """Indexes of words to drop: filler sounds, stutters, broken-off words and abandoned takes."""
    drop: set[int] = set()
    tokens = [_norm(w["text"]) for w in words]
    for i, t in enumerate(tokens):
        if t in FILLERS:
            drop.add(i)
        elif _cut_off(i, words, tokens):
            drop.add(i)
        elif (i + 1 < len(words) and t and t == tokens[i + 1] and (len(t) >= 2 or t in ONE_LETTER_WORDS)
              and not t.isdigit()
              and not re.search(r"[.!?]$", words[i]["text"])
              and words[i + 1]["start"] - words[i]["end"] < STUTTER_GAP):
            drop.add(i)
    phrases = [[i for i in p if i not in drop] for p in _phrases(words)]
    phrases = [p for p in phrases if p]
    # Compare each phrase with the next one that is kept; walk backwards so chains of retakes
    # ("rumah ini… rumah ini pu… rumah ini punya tiga kamar") all point at the final take.
    nxt: list[int] | None = None
    for p in reversed(phrases):
        if nxt is not None and _is_retake([tokens[i] for i in p], [tokens[i] for i in nxt]) \
                and words[nxt[0]]["start"] - words[p[-1]]["end"] < RETAKE_GAP:
            drop.update(p)
            continue
        nxt = p
    return drop


WORD_GUARD = 0.3     # the first part of every word is never cut, even when it sounds quiet


def _unguarded(quiet: list[tuple[float, float]], words: list[dict]) -> list[tuple[float, float]]:
    """The quiet stretches minus the start of each word: a softly spoken word is not a pause."""
    guards = sorted((w["start"], w["start"] + min(WORD_GUARD, w["end"] - w["start"])) for w in words)
    out = []
    for qa, qb in quiet:
        pieces = [(qa, qb)]
        for ga, gb in guards:
            if gb <= qa or ga >= qb:
                continue
            nxt = []
            for a, b in pieces:
                if gb <= a or ga >= b:
                    nxt.append((a, b))
                    continue
                if ga > a:
                    nxt.append((a, ga))
                if gb < b:
                    nxt.append((gb, b))
            pieces = nxt
        out.extend(pieces)
    return out


def _subtract(spans: list[list[float]], quiet: list[tuple[float, float]]) -> list[list[float]]:
    """Cuts the quiet stretches (minus a little air on both sides) out of the spans."""
    for qa, qb in quiet:
        a, b = qa + PAD_AFTER, qb - PAD_BEFORE
        if b - a < QUIET_MIN_CUT:
            continue
        out = []
        for sa, sb in spans:
            if b <= sa or a >= sb:
                out.append([sa, sb])
                continue
            if a - sa > 0:
                out.append([sa, a])
            if sb - b > 0:
                out.append([b, sb])
        spans = out
    return [s for s in spans if s[1] - s[0] >= 0.1]


def keep_intervals(words: list[dict], duration: float, removed: list[dict] | None = None,
                   silences: bool = True, quiet: list[tuple[float, float]] | None = None
                   ) -> list[tuple[float, float]] | None:
    """Intervals of the original video to keep, or None when cutting isn't worth it.
    silences=True also removes pauses: the gaps between words, and the `quiet` stretches found in
    the sound (pauses Whisper hid inside a word's timing); `removed` words (stumbles) are always cut out."""
    removed = sorted(removed or [], key=lambda w: w["start"])
    if not words:
        return None
    if silences:
        spans: list[list[float]] = []
        for w in words:
            a = max(0.0, w["start"] - PAD_BEFORE)
            b = min(duration, w["end"] + PAD_AFTER)
            # Pads never reach into a removed word, and spans never bridge one.
            for r in removed:
                if r["end"] <= w["start"] and r["end"] > a:
                    a = r["end"]
                if r["start"] >= w["end"] and r["start"] < b:
                    b = r["start"]
            bridged = spans and any(spans[-1][1] <= r["start"] and r["end"] <= a + 1e-6 for r in removed)
            if spans and a - spans[-1][1] <= MERGE_GAP and not bridged:
                spans[-1][1] = max(spans[-1][1], b)
            else:
                spans.append([a, b])
        if quiet:
            spans = _subtract(spans, _unguarded(quiet, words))
    else:
        # Keep everything except the removed words (and the short pause right after each).
        spans, t = [], 0.0
        for r in removed:
            if r["start"] > t:
                spans.append([t, r["start"]])
            t = max(t, r["end"])
        if t < duration:
            spans.append([t, duration])
        # Slivers between two removed words are just breath; drop them too.
        spans = [s for s in spans if s[1] - s[0] > 0.15 or s[1] >= duration]
    kept = sum(b - a for a, b in spans)
    if duration - kept < MIN_SAVING and not removed:
        return None
    return [(round(a, 3), round(b, 3)) for a, b in spans]


SOUND_MIN = 0.35  # a sound between words shorter than this is not worth showing


def untranscribed_sounds(words: list[dict], quiet: list[tuple[float, float]] | None, duration: float) -> list[dict]:
    """Stretches between words where something is heard but no word was written down (a long "ehh",
    a mumble, a loud breath, a cough). Found as the not-quiet parts of the gaps between words.
    Without a usable quiet map (very noisy audio) nothing is reported, rather than guessing."""
    if not quiet or not words:
        return []
    gaps = [(0.0, words[0]["start"])] + [(a["end"], b["start"]) for a, b in zip(words, words[1:])] + [(words[-1]["end"], duration)]
    out = []
    for g0, g1 in gaps:
        if g1 - g0 < SOUND_MIN:
            continue
        pieces = [(g0, g1)]
        for q0, q1 in quiet:
            nxt = []
            for a, b in pieces:
                if q1 <= a or q0 >= b:
                    nxt.append((a, b))
                    continue
                if q0 > a:
                    nxt.append((a, q0))
                if q1 < b:
                    nxt.append((q1, b))
            pieces = nxt
        out += [{"start": round(a, 3), "end": round(b, 3)} for a, b in pieces if b - a >= SOUND_MIN]
    return out


def cut_plan(words: list[dict], duration: float, silences: bool, stumbles: bool,
             quiet: list[tuple[float, float]] | None = None, extra_drop: set[int] | None = None,
             extra_spans: list[dict] | None = None
             ) -> tuple[list[tuple[float, float]] | None, list[dict], int]:
    """(intervals to keep or None, the words that stay, number of words dropped as stumbles).
    quiet = pauses found in the sound (media.find_silences), used when silences=True.
    extra_drop = more word indexes to cut (phrases the AI editor marked as not needed, see trim.py).
    extra_spans = stretches without words to cut too ({start, end}: sounds the user marked in Edit cuts)."""
    drop = (find_stumbles(words) if stumbles else set()) | set(extra_drop or ())
    kept = [w for i, w in enumerate(words) if i not in drop]
    removed = [w for i, w in enumerate(words) if i in drop]
    spans = [{"start": float(s["start"]), "end": float(s["end"])} for s in extra_spans or [] if s["end"] > s["start"]]
    if not silences and not removed and not spans:
        return None, words, 0
    return keep_intervals(kept, duration, removed + spans, silences, quiet if silences else None), kept, len(removed)


def jump_points(intervals: list[tuple[float, float]] | None) -> list[float]:
    """Times in the cut video where a piece was removed (each one is a visible jump cut), leaving out
    cuts that come sooner than MIN_SHOT after the previous one."""
    out: list[float] = []
    t = 0.0
    for (a, b), nxt in zip(intervals or [], (intervals or [])[1:]):
        t += b - a
        if nxt[0] - b > 0.05 and (not out or t - out[-1] >= MIN_SHOT) and t >= MIN_SHOT:
            out.append(round(t, 3))
    return out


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
