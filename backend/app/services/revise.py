"""Revisions: turn a plain-language request into scene edits, and clean manual edits.

The AI only returns the changes; the merge, validation and the human-readable change list are
computed here, so unchanged scenes can never be damaged by the model.
"""
from __future__ import annotations

import copy
import json
import re

from app.services.numbers import find_numbers
from app.services.pdf_data import data_as_prompt, data_numbers_text
from app.services.planner import ACCENT_RULES, ACCENTS_SCHEMA, ICON_HELP, MOTIONS, SCENE_TYPES, TH_LAYOUTS, _validate, call_ollama, language_name, ollama_available, validate_th

FIELDS = ("layout", "type", "headline", "sub", "emphasis", "value", "prefix", "suffix", "items", "icon", "motion", "accents")
TYPE_NAMES = {
    "hook": "Opening title", "kinetic": "Key phrase", "stat": "Big number", "bar_chart": "Bar chart",
    "line_chart": "Line chart", "donut": "Donut chart", "comparison": "Comparison", "list": "List",
    "icon": "Icon", "quote": "Quote", "outro": "Closing title",
}
LAYOUT_NAMES = {
    "speaker": "Speaker only", "speaker_icon": "Speaker + icon", "speaker_stat": "Speaker + number card",
    "split": "Split screen", "cutaway": "Full-screen words", "broll": "Property photo",
}

TH_PROMPT_PART = """This is a TALKING-HEAD video: the speaker's footage is the base. Each scene also has a "layout":
speaker (speaker + captions only), speaker_icon (speaker + icon chip: icon, short headline), speaker_stat (speaker + number card:
value, prefix, suffix, short headline), split (graphic panel on top, speaker below: uses type + its fields), cutaway (full screen,
the spoken words appear big one by one). Change "layout" when the user asks for a different kind of shot.
Scenes with layout broll show a property photo full screen; leave them as they are unless the user asks to remove one
(then set layout to speaker).
"""

CHANGE_SCHEMA = {
    "type": "object",
    "properties": {
        "changes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "scene": {"type": "integer"},
                    "layout": {"type": "string", "enum": TH_LAYOUTS},
                    "type": {"type": "string", "enum": SCENE_TYPES},
                    "headline": {"type": "string"},
                    "sub": {"type": "string"},
                    "emphasis": {"type": "string"},
                    "value": {"type": "number"},
                    "prefix": {"type": "string"},
                    "suffix": {"type": "string"},
                    "items": {"type": "array", "items": {"type": "object", "properties": {"label": {"type": "string"}, "value": {"type": "number"}}, "required": ["label"]}},
                    "icon": {"type": "string"},
                    "motion": {"type": "string", "enum": MOTIONS},
                    "accents": ACCENTS_SCHEMA,
                },
                "required": ["scene"],
            },
        },
        "template": {"type": "string"},
        "captions": {"type": "boolean"},
    },
    "required": ["changes"],
}

PROMPT = """You edit the scene plan of an animated motion-graphics video (vertical 9:16) to fulfil the user's request.

CURRENT SCENES (number, time range, what the narrator says, current fields):
{scenes}

Scene types: hook (opening title), kinetic (key phrase with one emphasis word), stat (one big number: value, prefix, suffix),
bar_chart (items 2-6 {{label, value}}), line_chart (items 3-8 in time order), donut (value 0-100), comparison (exactly 2 items),
list (2-4 items with label only), icon (icon + headline), quote (a sentence), outro (closing title).
Icons: {icons}
{accents}
Looks (template): {templates}

PDF DATA (may be used for numbers):
{data}

USER REQUEST: {instruction}
{hints}
Rules:
- Return ONLY the scenes that must change: "scene" = its number, plus only the fields that change.
- When changing to a chart, give "items" with real numbers (from the narration, the PDF data or the request).
- Set "template" only if the user asks to change the overall look/colours; set "captions" only if they ask to turn subtitles on or off.
- Do not change anything the user did not ask for. Keep texts short. Write texts in {language}.
"""


def _fmt_time(s: float) -> str:
    return f"{int(s // 60)}:{int(s % 60):02d}"


def time_hints(instruction: str, beats: list[dict]) -> str:
    """Translates times mentioned in the request (0:20, 20s, detik 20) into scene numbers."""
    hints = []
    for m in re.finditer(r"(\d{1,2}):(\d{2})|(\d{1,3})\s*(?:s\b|sec|secs|second|seconds|detik)|detik\s*(?:ke\s*)?(\d{1,3})", instruction, re.I):
        if m.group(1):
            t = int(m.group(1)) * 60 + int(m.group(2))
        else:
            t = int(m.group(3) or m.group(4))
        for i, b in enumerate(beats):
            if b["start"] <= t < b["end"] or (i == len(beats) - 1 and t >= b["start"]):
                hints.append(f"Note: {m.group(0)} is inside scene {i + 1}.")
                break
    return "\n".join(hints)


def mentioned_scenes(instruction: str, beats: list[dict]) -> set[int]:
    """0-based indexes of scenes the request names explicitly ("scene 3", "adegan 3", "0:20", "20s")."""
    found = {int(n) - 1 for n in re.findall(r"(?:scene|scenes|adegan|scène)\s*#?\s*(\d{1,3})", instruction, re.I)}
    for m in re.finditer(r"(\d{1,2}):(\d{2})|(\d{1,3})\s*(?:s\b|sec|secs|second|seconds|detik)|detik\s*(?:ke\s*)?(\d{1,3})", instruction, re.I):
        t = int(m.group(1)) * 60 + int(m.group(2)) if m.group(1) else int(m.group(3) or m.group(4))
        for i, b in enumerate(beats):
            if b["start"] <= t < b["end"] or (i == len(beats) - 1 and t >= b["start"]):
                found.add(i)
                break
    return {i for i in found if 0 <= i < len(beats)}


def _scene_line(i: int, beat: dict, scene: dict) -> str:
    fields = {k: scene.get(k) for k in FIELDS if scene.get(k) not in (None, "", [])}
    return f"{i + 1}. [{_fmt_time(beat['start'])}-{_fmt_time(beat['end'])}] narration: \"{beat['text']}\" | {json.dumps(fields, ensure_ascii=False)}"


def describe_changes(old: list[dict], new: list[dict], old_look: dict, new_look: dict,
                     labels: dict[str, str] | None = None) -> list[str]:
    lines = []
    for i, (a, b) in enumerate(zip(old, new)):
        parts = []
        if a.get("layout") != b.get("layout") and b.get("layout"):
            parts.append(f"{LAYOUT_NAMES.get(a.get('layout'), 'Speaker only')} → {LAYOUT_NAMES[b['layout']]}")
        if a["type"] != b["type"] and (not b.get("layout") or b["layout"] == "split"):
            parts.append(f"{TYPE_NAMES[a['type']]} → {TYPE_NAMES[b['type']]}")
        if a["headline"] != b["headline"]:
            parts.append(f"text \"{a['headline']}\" → \"{b['headline']}\"")
        if (a.get("value"), a.get("prefix"), a.get("suffix")) != (b.get("value"), b.get("prefix"), b.get("suffix")) and b.get("value") is not None:
            parts.append(f"number → {b.get('prefix', '')}{b['value']:g}{b.get('suffix', '')}")
        if a.get("items") != b.get("items") and b.get("items"):
            parts.append("data → " + ", ".join(f"{it['label']}" + (f" {it['value']:g}" if it.get("value") is not None else "") for it in b["items"]))
        if a.get("accents") != b.get("accents"):
            extras = b.get("accents") or []
            parts.append("extras → " + (", ".join(f"{x['kind']} “{x['text']}” on “{x['word']}”" for x in extras) if extras else "none"))
        if a.get("motion") != b.get("motion") and b.get("motion"):
            parts.append(f"motion → {b['motion']}")
        if a.get("sub") != b.get("sub") and b.get("sub"):
            parts.append(f"subtitle → \"{b['sub']}\"")
        if a.get("icon") != b.get("icon") and (b["type"] == "icon" or b.get("layout") == "speaker_icon"):
            parts.append(f"icon → {b['icon']}")
        if parts:
            lines.append(f"Scene {i + 1}: " + "; ".join(parts))
    if old_look.get("template") != new_look.get("template"):
        name = (labels or {}).get
        lines.append(f"Look: {name(old_look.get('template'), old_look.get('template'))} → {name(new_look.get('template'), new_look.get('template'))}")
    if old_look.get("captions") != new_look.get("captions"):
        lines.append("Subtitles: " + ("on" if new_look.get("captions") else "off"))
    return lines


def clean_scenes(raw_scenes: list[dict], beats: list[dict], extra_numbers: list[float], mode: str = "voiceover",
                 original: list[dict] | None = None) -> list[dict]:
    """Validates edited scenes without second-guessing the user's choices.
    Scenes identical to `original` are kept untouched, so a revision never alters other scenes."""
    check = validate_th if mode == "talking_head" else _validate
    out = []
    for i, (raw, beat) in enumerate(zip(raw_scenes, beats)):
        if original is not None and i < len(original) and raw == original[i]:
            out.append(original[i])
            continue
        own = []
        if isinstance(raw.get("value"), (int, float)):
            own.append(float(raw["value"]))
        own += [float(it["value"]) for it in raw.get("items") or [] if isinstance(it, dict) and isinstance(it.get("value"), (int, float))]
        out.append(check(dict(raw), beat, extra_numbers + own, i, len(beats), [], strict=False))
    return out


def propose(instruction: str, beats: list[dict], scenes: list[dict], look: dict, pdf_data: dict | None,
            language: str | None, templates: list[str], mode: str = "voiceover",
            labels: dict[str, str] | None = None) -> dict:
    """Returns {scenes, template, captions, changes: [str]} without changing anything yet."""
    if not ollama_available():
        raise RuntimeError("The local AI (Ollama) is not running, so written revisions are unavailable. Use the scene editor instead.")
    prompt = (TH_PROMPT_PART if mode == "talking_head" else "") + PROMPT.format(
        scenes="\n".join(_scene_line(i, b, s) for i, (b, s) in enumerate(zip(beats, scenes))),
        icons=ICON_HELP,
        accents=ACCENT_RULES.format(icon_help=ICON_HELP),
        templates=", ".join(f"{t} ({labels[t]})" if labels and t in labels else t for t in templates),
        data=data_as_prompt(pdf_data),
        instruction=instruction.strip(),
        hints=time_hints(instruction, beats),
        language=language_name(language),
    )
    result = call_ollama(prompt, CHANGE_SCHEMA, temperature=0.2)

    # When the request names scenes or times, only those scenes may change (small models like to
    # "improve" other scenes too).
    allowed = mentioned_scenes(instruction, beats)
    new_scenes = copy.deepcopy(scenes)
    for ch in result.get("changes", []):
        idx = int(ch.get("scene", 0)) - 1
        if not 0 <= idx < len(new_scenes) or (allowed and idx not in allowed):
            continue
        for k in FIELDS:
            if k in ch and ch[k] not in (None, ""):
                new_scenes[idx][k] = ch[k]
        if "type" in ch and ch["type"] not in ("bar_chart", "line_chart", "comparison", "list") and "items" not in ch:
            new_scenes[idx]["items"] = []
    known = find_numbers(instruction) + find_numbers(" ".join(b["text"] for b in beats)) + find_numbers(data_numbers_text(pdf_data))
    new_scenes = clean_scenes(new_scenes, beats, known, mode, original=scenes)

    new_look = dict(look)
    if result.get("template") in templates:
        new_look["template"] = result["template"]
    if isinstance(result.get("captions"), bool) and re.search(r"subtit|caption|teks bawah", instruction, re.I):
        new_look["captions"] = result["captions"]
    return {
        "instruction": instruction,
        "scenes": new_scenes,
        "template": new_look["template"],
        "captions": new_look["captions"],
        "changes": describe_changes(scenes, new_scenes, look, new_look, labels),
    }
