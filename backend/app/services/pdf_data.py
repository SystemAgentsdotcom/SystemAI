"""PDF → supporting data for the scene planner: text excerpt, number facts and tables.

The PDF is not shown in the video; it only feeds numbers and context to the planner.
"""
from __future__ import annotations

import re
from pathlib import Path

import pymupdf

MAX_TEXT = 3500
MAX_FACTS = 40
MAX_TABLES = 4
MAX_ROWS = 10
MAX_COLS = 6


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def extract_data(pdf_path: Path, max_pages: int = 30) -> dict:
    try:
        doc = pymupdf.open(pdf_path)
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError("The PDF could not be opened. Make sure it is a valid PDF.") from exc
    if doc.needs_pass:
        raise RuntimeError("The PDF is password-protected.")

    text_parts: list[str] = []
    facts: list[str] = []
    tables: list[dict] = []
    seen: set[str] = set()
    with doc:
        for i, page in enumerate(doc):
            if i >= max_pages:
                break
            page_text = page.get_text("text", sort=True)
            text_parts.append(page_text)
            for line in page_text.splitlines():
                line = _clean(line)
                if re.search(r"\d", line) and re.search(r"[A-Za-z]{3}", line) and line not in seen and len(facts) < MAX_FACTS:
                    seen.add(line)
                    facts.append(line[:140])
            if len(tables) < MAX_TABLES:
                try:
                    for tab in page.find_tables().tables:
                        rows = [[_clean(c)[:40] for c in row[:MAX_COLS]] for row in tab.extract()[:MAX_ROWS]]
                        rows = [r for r in rows if any(r)]
                        if len(rows) >= 2:
                            tables.append({"page": i + 1, "rows": rows})
                        if len(tables) >= MAX_TABLES:
                            break
                except Exception:  # noqa: BLE001 - table detection is best effort
                    pass
    text = _clean(" ".join(text_parts))
    return {"text": text[:MAX_TEXT], "facts": facts, "tables": tables}


def data_as_prompt(data: dict | None) -> str:
    if not data:
        return "(no PDF provided)"
    lines = []
    for i, f in enumerate(data["facts"], 1):
        lines.append(f"D{i}: {f}")
    for t in data["tables"]:
        lines.append(f"TABLE (page {t['page']}):")
        lines.extend("  | " + " | ".join(r) + " |" for r in t["rows"])
    if data["text"]:
        lines.append("TEXT EXCERPT: " + data["text"][:1500])
    return "\n".join(lines) or "(PDF has no readable text)"


def data_numbers_text(data: dict | None) -> str:
    if not data:
        return ""
    parts = list(data["facts"])
    for t in data["tables"]:
        parts.extend(" ".join(r) for r in t["rows"])
    parts.append(data["text"])
    return " ".join(parts)
