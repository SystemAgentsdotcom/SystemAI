"""AI editor for talking-head footage: marks phrases that are not needed (false starts, repeated
sentences, empty filler phrases, rambling asides), so they are cut like stumbles (see cuts.py).

The rule-based clean-up in cuts.py only sees patterns it can match ("the the", "um", a sentence started
twice). This step reads the whole transcript like an editor would. It is optional: it runs only with a
cloud AI key (one request per video), and any problem just means no extra cuts.
"""
from __future__ import annotations

import logging
import os

from app.services import cuts, llm

log = logging.getLogger(__name__)

# Never cut more than this share of the words: a bigger cut means the AI misunderstood the video.
MAX_SHARE = float(os.getenv("AI_TRIM_MAX_SHARE", "0.3"))
ENABLED = os.getenv("AI_TRIM", "1").strip().lower() not in ("0", "false", "no", "off")
MIN_PHRASES = 4

SCHEMA = {
    "type": "object",
    "properties": {
        "remove": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"phrase": {"type": "integer"}, "reason": {"type": "string"}},
                "required": ["phrase"],
            },
        }
    },
    "required": ["remove"],
}

PROMPT = """You are the editor of a short talking-head video for social media. Below is the transcript, split into
numbered phrases in the order they were spoken. Mark the phrases to CUT so the video is tight and clear:

- false starts and abandoned sentences (the speaker stops and starts again: keep the last, complete take)
- a sentence or idea said twice: keep the better, usually the last, version
- empty filler phrases with no meaning: "you know", "I mean", "like", "so yeah", "basically", "kind of", "okay so"
- off-topic asides or rambling that add nothing ("wait, let me check", "sorry", "where was I")

Never cut: real information (names, numbers, prices, features, places), the opening greeting or hook,
the closing call to action or sign-off, or a phrase the next phrase depends on to make sense.
When unsure, keep the phrase. Cut at most {max_pct}% of the words.

Answer with JSON: {{"remove": [{{"phrase": <number>, "reason": "<a few words>"}}]}}. An empty list is fine.

Transcript:
{lines}"""


def find_unneeded(words: list[dict], already: set[int] | None = None) -> tuple[set[int], int]:
    """(indexes of words to cut, number of phrases cut). `already` = words cuts.find_stumbles drops."""
    if not ENABLED or not llm.cloud_available():
        return set(), 0
    already = already or set()
    phrases = [[i for i in p if i not in already] for p in cuts._phrases(words)]
    phrases = [p for p in phrases if p]
    if len(phrases) < MIN_PHRASES:
        return set(), 0
    lines = "\n".join(f"{n}. {' '.join(words[i]['text'] for i in p)}" for n, p in enumerate(phrases, 1))
    try:
        answer, model = llm.call_json(PROMPT.format(max_pct=round(MAX_SHARE * 100), lines=lines), SCHEMA,
                                      temperature=0.1, cloud_only=True)
    except Exception as exc:  # noqa: BLE001
        log.warning("AI trim skipped: %s", str(exc)[:200])
        return set(), 0
    return _validate(answer, phrases, len(words) - len(already), model)


def _validate(answer: dict, phrases: list[list[int]], total_words: int, model: str = "") -> tuple[set[int], int]:
    picked = set()
    for item in (answer or {}).get("remove") or []:
        try:
            n = int(item.get("phrase") if isinstance(item, dict) else item)
        except (TypeError, ValueError):
            continue
        # The last phrase is the sign-off / call to action: never cut it.
        if 1 <= n < len(phrases):
            picked.add(n)
    if not picked:
        return set(), 0
    drop = {i for n in picked for i in phrases[n - 1]}
    if total_words <= 0 or len(drop) > MAX_SHARE * total_words or len(picked) >= len(phrases) - 1:
        log.warning("AI trim (%s) wanted to cut %d of %d words: ignored", model, len(drop), total_words)
        return set(), 0
    return drop, len(picked)
