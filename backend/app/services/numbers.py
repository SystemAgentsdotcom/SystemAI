"""Parses numbers written in Indonesian or English (1.200.000 / 1,2 juta / 35% / 1.6 billion)."""
from __future__ import annotations

import re

MULTIPLIERS = {
    "ribu": 1e3, "rb": 1e3, "k": 1e3, "thousand": 1e3,
    "juta": 1e6, "jt": 1e6, "million": 1e6, "m": 1e6,
    "miliar": 1e9, "milyar": 1e9, "billion": 1e9, "bn": 1e9, "b": 1e9,
    "triliun": 1e12, "trillion": 1e12, "t": 1e12,
}

_NUM = re.compile(
    r"(?<![\w.,])(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\s*"
    r"(%|persen|percent|ribu|rb|juta|jt|miliar|milyar|triliun|thousand|million|billion|trillion|bn|k|m|b|t)?(?![a-z])",
    re.IGNORECASE,
)


def _to_float(raw: str) -> float | None:
    s = raw
    if "." in s and "," in s:
        # The last separator is the decimal one.
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        s = s.replace(",", "") if re.fullmatch(r"\d{1,3}(,\d{3})+", s) else s.replace(",", ".")
    elif "." in s:
        s = s.replace(".", "") if re.fullmatch(r"\d{1,3}(\.\d{3})+", s) else s
    try:
        return float(s)
    except ValueError:
        return None


def find_numbers(text: str) -> list[float]:
    """Every number in the text, both as written and with its multiplier applied."""
    out: list[float] = []
    for m in _NUM.finditer(text):
        base = _to_float(m.group(1))
        if base is None:
            continue
        out.append(base)
        unit = (m.group(2) or "").lower()
        if unit in MULTIPLIERS:
            out.append(base * MULTIPLIERS[unit])
    return out


def is_supported(value: float, known: list[float], tolerance: float = 0.015) -> bool:
    """True when value matches one of the known numbers (or a 10^3 multiple of it)."""
    if value == 0:
        return 0 in known
    for k in known:
        for scale in (1, 1e3, 1e6, 1e9, 1e-3, 1e-6, 1e-9):
            ref = k * scale
            if ref and abs(value - ref) / abs(ref) <= tolerance:
                return True
    return False
