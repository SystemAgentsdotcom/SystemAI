"""Scene planner: an AI (free cloud model or local Ollama, see llm.py) picks a motion-graphics scene
for every narration beat, guided by the video type the user picked (presets.USES).

Every scene is validated; numbers must come from the narration or the PDF, otherwise the scene is
downgraded. If no AI is available, a rule-based planner is used instead.
"""
from __future__ import annotations

import json
import logging
import re

from app.services import llm
from app.services.llm import call_ollama, ollama_available, ollama_models  # noqa: F401  (re-exported)
from app.services import icons as iconset
from app.services.numbers import find_numbers, is_supported
from app.services.pdf_data import data_as_prompt, data_numbers_text

log = logging.getLogger("planner")

SCENE_TYPES = ["hook", "kinetic", "stat", "bar_chart", "line_chart", "donut", "comparison", "list", "icon", "quote", "outro"]

# Motion styles for a scene's entrance; the renderer has one animation per name.
MOTIONS = ["rise", "slide", "zoom", "reveal", "blur", "wipe", "whip", "iris", "flash", "glitch"]
TEXT_FX = ["pop", "slam", "letters", "type", "glitch", "wave"]
# What the AI may pick at each energy level (user edits may use anything).
ENERGY_FX = {
    "calm": (["rise", "zoom", "reveal", "blur", "iris", "slide"], ["pop", "letters", "type", "wave"]),
    "dynamic": (["rise", "slide", "zoom", "reveal", "blur", "whip", "wipe", "iris", "flash"], ["pop", "slam", "letters", "type", "wave"]),
    "hype": (MOTIONS, TEXT_FX),
}
ACCENT_KINDS = ["icon", "word", "number"]

ICON_HELP = ("describe the pictogram in 1-3 English words, e.g. house, handshake, calendar, dollar sign, map pin, "
             "message, key, chart, coffee, family (about 2,000 icons are available)")

ACCENTS_SCHEMA = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": ACCENT_KINDS},
            "word": {"type": "string"},
            "icon": {"type": "string"},
            "text": {"type": "string"},
        },
        "required": ["kind", "word"],
    },
}

MOTION_RULE = """"motion" = how the scene enters: rise, slide, zoom, reveal, blur, wipe (colour wipe), whip (fast whip pan), iris
(circle reveal), flash (white flash cut) or glitch (digital glitch). Vary it.
"text_fx" = how the words animate: pop (bouncy pop-in), slam (words slam down big), letters (letters rise from a mask),
type (typewriter), glitch (RGB glitch) or wave (letters bounce in). Vary it; match the mood of the words."""


def motion_rule(energy: str) -> str:
    motions, texts = ENERGY_FX.get(energy, ENERGY_FX["dynamic"])
    return (MOTION_RULE + f"\nANIMATION ENERGY: {energy}. Use only these: motion = {', '.join(motions)}; "
            f"text_fx = {', '.join(texts)}. Save the strongest ones (slam, flash, whip, glitch) for the hook, "
            "big numbers and key moments.")

ACCENT_RULES = """Accents (optional, max 2 per scene, use them on about half of the scenes): small animated extras that pop in
exactly when a specific word is spoken. "word" = the exact spoken word from that beat that triggers it.
- kind "icon": a small icon chip; "icon" = {icon_help}.
- kind "word": the spoken word pops up as a big sticker; "text" = that word or a 1-2 word version.
- kind "number": a number badge; "text" = a number spoken in that beat (e.g. "$400K", "72%").
"motion" = how the scene enters: rise, slide, zoom, reveal, blur, wipe, whip, iris, flash or glitch. Vary it.
"text_fx" = how the words animate: pop, slam, letters, type, glitch or wave.
"""

SCHEMA = {
    "type": "object",
    "properties": {
        "scenes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "beat": {"type": "integer"},
                    "type": {"type": "string", "enum": SCENE_TYPES},
                    "headline": {"type": "string"},
                    "sub": {"type": "string"},
                    "emphasis": {"type": "string"},
                    "value": {"type": "number"},
                    "prefix": {"type": "string"},
                    "suffix": {"type": "string"},
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {"label": {"type": "string"}, "value": {"type": "number"}},
                            "required": ["label"],
                        },
                    },
                    "icon": {"type": "string"},
                    "motion": {"type": "string", "enum": MOTIONS},
                    "text_fx": {"type": "string", "enum": TEXT_FX},
                },
                "required": ["beat", "type", "headline"],
            },
        }
    },
    "required": ["scenes"],
}

PROMPT = """You are the creative director of an animated motion-graphics video (vertical 9:16, like After Effects explainer videos).
The NARRATION is the voice-over. It drives the video. Each numbered BEAT is a few seconds of narration and needs exactly one scene.
The PDF DATA is background material only: use it to find exact numbers and data series for charts. Never show PDF pages.

Scene types:
- hook: opening title. headline (max 6 words), sub (max 8 words).
- kinetic: animated key phrase. headline (max 6 words), emphasis (one word from headline to highlight).
- stat: one big animated number. value (number), prefix (e.g. "Rp", "$"), suffix (e.g. "%", " juta", "x"), headline = what it means (max 6 words).
- bar_chart: compare 2-6 categories. items [{{label, value}}], headline = chart title, suffix = unit.
- line_chart: trend over time, 3-8 points in time order. items [{{label (e.g. year), value}}], headline, suffix.
- donut: a share/percentage 0-100. value, headline.
- comparison: two values side by side (before/after, A vs B). items = exactly 2 [{{label, value}}], headline, suffix.
- list: 2-4 short points. items [{{label}}] (max 5 words each), headline.
- icon: a concept with a pictogram. icon = {icons}, headline (max 6 words).
- quote: a striking sentence. headline = the sentence (max 14 words).
- outro: closing message. headline (max 6 words), sub.

Rules:
- Return one scene per beat, in order, with "beat" = the beat number.
- Each scene must visualize what is said in THAT beat. Put a number only in the scene of the beat where it is spoken (or a chart of PDF data that this beat talks about).
- Beat 1 must be "hook". The last beat must be "outro".
- Prefer data scenes (stat, bar_chart, line_chart, donut, comparison) whenever the beat mentions numbers or the PDF has matching data for what is being said. Use real numbers only; never invent numbers.
- Vary the scene types; do not use the same type more than twice in a row.
- Write all text in {language}. Keep text short and punchy, no full sentences except quote.

{accents}
{brief}
PDF DATA:
{data}

NARRATION BEATS:
{beats}
"""

STOPWORDS = set("""yang dan di ke dari untuk dengan ini itu adalah pada juga dalam tidak akan bisa kita kami
kamu anda mereka ada atau karena jadi sudah lebih para saat agar oleh sebagai the and of to in a is for that
it on with as are this be was by from at an or have has you we they their our your will can more
than all now just only very so then there here what which who about over into its it's been
sangat hanya saja masih semua sekarang lalu kemudian bahwa tersebut
million billion thousand trillion percent ribu juta miliar milyar triliun persen
cuma sekitar kalian saya aku eh em emm ehm uh um umm erm hmm ah oke ok nah nih sih dong kok ya""".split())

KEYWORD_ICONS = [
    (r"naik|tumbuh|growth|grow|increase|meningkat|doubled|tripled", "trending_up"), (r"turun|decline|decrease|drop|menurun", "trending_down"),
    (r"uang|rupiah|rp|dolar|dollar|money|revenue|pendapatan|profit|laba|biaya|harga", "money"),
    (r"orang|pengguna|user|pelanggan|customer|tim|team|karyawan|people", "users"),
    (r"dunia|global|negara|country|world|internasional", "globe"), (r"waktu|jam|menit|time|hour|minute", "clock"),
    (r"target|tujuan|goal", "target"), (r"cepat|launch|mulai|start|fast", "rocket"), (r"ide|idea|inovasi|innovation", "lightbulb"),
    (r"aman|keamanan|security|safe|risiko|risk", "shield"), (r"tahun|bulan|year|month|tanggal|date", "calendar"),
    (r"perusahaan|company|kantor|office|bisnis|business", "building"), (r"hp|ponsel|mobile|aplikasi|app|phone", "phone"),
    (r"lingkungan|hijau|green|alam|nature", "leaf"), (r"belanja|jual|sales|penjualan|shop|beli", "cart"),
    (r"sistem|proses|process|system|teknologi|technology", "gear"), (r"data|grafik|chart|statistik", "chart"),
    (r"energi|energy|listrik|power", "bolt"),
]


def _short(text: str, words: int) -> str:
    parts = re.sub(r"\s+", " ", text or "").strip().split(" ")
    out = " ".join(parts[:words]).strip(" ,;:")
    return out + ("…" if len(parts) > words else "")


def _keywords(text: str, n: int = 4) -> str:
    words = [w.strip(".,!?;:\"'()$€£%") for w in text.split()]
    picked = [w for w in words if w and w.lower() not in STOPWORDS and not w.isdigit()]
    return " ".join(picked[:n]) or _short(text, n)


def _icon_for(text: str) -> str:
    """Lucide icon for a sentence (keyword table first, then the icon index); DEFAULT when nothing fits."""
    low = text.lower()
    for pattern, icon in KEYWORD_ICONS:
        if re.search(rf"\b({pattern})\b", low):
            return iconset.LEGACY[icon]
    return iconset.resolve(None, text)


def _norm_word(w: str) -> str:
    return re.sub(r"[^\w]", "", (w or "").lower())


def _find_word(beat_text: str, wanted: str) -> str | None:
    """The spoken word in the beat matching `wanted` (exact, then prefix), as written in the beat."""
    target = _norm_word(wanted.split()[0] if wanted.split() else "")
    if not target:
        return None
    words = beat_text.split()
    for w in words:
        if _norm_word(w) == target:
            return w
    for w in words:
        nw = _norm_word(w)
        if len(target) >= 4 and (nw.startswith(target[:5]) or target.startswith(nw[:5])) and len(nw) >= 4:
            return w
    return None


def _accents(raw: dict, beat: dict) -> list[dict]:
    """Validated accents: the trigger word must be spoken in this beat; numbers must be spoken too."""
    out = []
    here = find_numbers(beat["text"])
    for a in (raw.get("accents") or [])[:2]:
        if not isinstance(a, dict) or a.get("kind") not in ACCENT_KINDS:
            continue
        word = _find_word(beat["text"], str(a.get("word") or ""))
        text = str(a.get("text") or "").strip()
        if a["kind"] == "number":
            nums = find_numbers(text)
            if not nums or not any(is_supported(v, here) for v in nums):
                continue
            word = word or next((w for w in beat["text"].split() if re.search(r"\d", w)), None)
            text = _short(text, 2)
        elif a["kind"] == "word":
            text = _short(text or (word or ""), 2)
            if not text:
                continue
        else:
            icon = iconset.resolve(a.get("icon") or text or word, word or "")
            if icon == iconset.DEFAULT:
                continue
            text = icon
        if not word:
            continue
        out.append({"kind": a["kind"], "word": word.strip(".,!?;:\"'()"), "text": text})
    return out


def _is_year(v: float, unit: str = "") -> bool:
    return not unit and float(v).is_integer() and 1900 <= v <= 2100


_AREA = re.compile(r"^\s*(meter\s+persegi|meter2|m2|m²|meter|hektar|ha|sqft|square\s+(?:feet|foot|meters?)|sq\.?\s*ft)\b", re.I)
_AREA_SUFFIX = {"hektar": " ha", "ha": " ha", "sqft": " sqft", "square feet": " sqft", "square foot": " sqft", "sq ft": " sqft", "sq. ft": " sqft"}
# Words that make "juta"/"miliar" a price in rupiah (listing videos rarely say "Rp").
_MONEY_WORDS = re.compile(r"\b(harga\w*|cicilan\w*|angsuran|dp|uang muka|bayar|mulai|budget|rp|rupiah|jual|dijual|sewa\w*|kpr|price|cost)\b", re.I)


def _label_from(words_text: str, n: int = 2) -> str:
    """Short card label from the end of a clause: "Luas tanahnya" → "Luas tanah"."""
    words = [w.strip(".,!?;:\"'()$€£%") for w in words_text.split()]
    words = [re.sub(r"(?<=\w{3})nya$", "", w) for w in words if w and w.lower() not in STOPWORDS and not re.search(r"\d", w)]
    return " ".join(words[-n:])


def _first_number_scene(text: str) -> dict | None:
    """The beat's headline number as a stat card. For listings, a price ("4,5 miliar" → Rp 4,5 miliar)
    wins over an area ("240 meter persegi" → 240 m²), which wins over other numbers; years are skipped."""
    best, best_score = None, 0
    for cand in re.finditer(r"(\d+(?:[.,]\d+)*)\s*(%|persen|percent|ribu|juta|miliar|milyar|triliun|thousand|million|billion)?", text, re.I):
        nums = find_numbers(cand.group(0))
        if not nums or _is_year(nums[0], cand.group(2) or ""):  # years are labels, not statistics
            continue
        unit = (cand.group(2) or "").lower()
        before = re.split(r"[.!?;]", text[:cand.start()])[-1]
        area = _AREA.match(text[cand.end():])
        money = unit in ("ribu", "juta", "miliar", "milyar", "triliun") and (_MONEY_WORDS.search(before) or re.search(r"\brp\b|rupiah", text, re.I))
        score = 4 if money else 3 if area else 2 if unit in ("%", "persen", "percent") else 1
        if score > best_score:
            best, best_score = (cand, nums, unit, area, bool(money)), score
    if not best:
        return None
    m, nums, unit, area, money = best
    if unit in ("%", "persen", "percent"):
        suffix = "%"
    elif area:
        key = re.sub(r"\s+", " ", area.group(1).lower())
        suffix = _AREA_SUFFIX.get(key, " m²")
    else:
        suffix = f" {'miliar' if unit == 'milyar' else unit}" if unit else ""
    prefix = "Rp" if money or re.search(r"\brp\b|rupiah", text, re.I) else ("$" if re.search(r"\$|dollar|dolar", text, re.I) else "")
    end = m.end() + (area.end() if area else 0)
    # Headline: the words that describe the number, i.e. the rest of its clause.
    after = re.split(r"[.!?;]", text[end:])[0]
    before = re.split(r"[.!?;]", text[:m.start()])[-1]
    headline = _keywords(after, 5) if len(_keywords(after, 5).split()) >= 2 else _keywords(before, 5)
    # Short label for number cards. Prices and areas are named before the number ("harga 4,5 miliar",
    # "luas tanahnya 240 m²"); other numbers after it ("30% commissions").
    if money or area:
        # Only the words since the previous number ("…240 meter persegi dengan harga 4,5 miliar" → "harga").
        label = _label_from(re.split(r"\d[\d.,]*\s*(?:meter\s+persegi|m2|m²|meter|hektar|juta|miliar|persen|%)?", before)[-1])
    else:
        label_words: list[str] = []
        for raw_w in after.split():  # skip leading filler, then keep consecutive meaningful words
            w = raw_w.strip(".,!?;:\"'()$€£%")
            meaningful = w and w.lower() not in STOPWORDS and not re.search(r"\d", w)
            if meaningful:
                label_words.append(w)
            elif label_words:
                break
            if len(label_words) == 2:
                break
        label = " ".join(label_words)
    if label:
        label = label[0].upper() + label[1:]
    return {"type": "stat", "value": nums[0], "suffix": suffix, "prefix": prefix, "headline": label if (money or area) and label else headline,
            "label": label}


def _many_numbers(text: str) -> bool:
    """'10, 20, even 40 deals' - a single big number would misrepresent the sentence."""
    return len(re.findall(r"\d[\d.,]*", text)) >= 3


def _rule_scene(i: int, n: int, beat: dict) -> dict:
    text = beat["text"]
    if i == 0:
        return {"type": "hook", "headline": _keywords(text, 5), "sub": ""}
    if i == n - 1:
        return {"type": "outro", "headline": _keywords(text, 5), "sub": ""}
    num = _first_number_scene(text)
    if num:
        return num
    if i % 3 == 2:
        return {"type": "icon", "icon": _icon_for(text), "headline": _keywords(text, 5)}
    kw = _keywords(text, 5)
    return {"type": "kinetic", "headline": kw, "emphasis": max(kw.split(), key=len) if kw else ""}


def _validate(raw: dict, beat: dict, known: list[float], i: int, n: int, other_beats: list[float], strict: bool = True,
              energy: str = "dynamic") -> dict:
    """Cleans one scene. Downgrades it when data is missing or numbers are not backed by the sources.

    other_beats: numbers spoken in the other beats. A number that is spoken elsewhere but not in
    this beat belongs to another scene, so it is not shown here.
    strict=False is used for user revisions: the user's choices are respected (no automatic
    type changes), only broken data is cleaned up.
    """
    here = find_numbers(beat["text"])
    t = raw.get("type") if raw.get("type") in SCENE_TYPES else "kinetic"
    if strict and t in ("stat", "donut") and isinstance(raw.get("value"), (int, float)):
        v = float(raw["value"])
        if not is_supported(v, here) and is_supported(v, other_beats):
            raw = _rule_scene(i, n, beat)  # misplaced number: rebuild this scene from its own narration
            t = raw["type"]
    # The narration mentions a number but the scene ignores it: show the number.
    if strict and t in ("kinetic", "icon", "quote") and here and 0 < i < n - 1:
        upgraded = _first_number_scene(beat["text"])
        if upgraded:
            raw, t = upgraded, "stat"
    headline = _short(raw.get("headline") or _keywords(beat["text"], 5), 14 if t == "quote" else 8)
    scene = {
        "type": t,
        "headline": headline,
        "sub": _short(raw.get("sub") or "", 10),
        "emphasis": (raw.get("emphasis") or "").strip(),
        "value": None,
        "prefix": (raw.get("prefix") or "")[:6],
        "suffix": (raw.get("suffix") or "")[:12],
        "items": [],
        "icon": iconset.resolve(raw.get("icon"), beat["text"] + " " + headline) if raw.get("icon") else _icon_for(beat["text"] + " " + headline),
        "motion": _pick(raw.get("motion"), MOTIONS, ENERGY_FX.get(energy, ENERGY_FX["dynamic"])[0], i * 2 + 1, strict),
        "text_fx": _pick(raw.get("text_fx"), TEXT_FX, ENERGY_FX.get(energy, ENERGY_FX["dynamic"])[1], i * 3, strict),
        "accents": _accents(raw, beat),
    }
    items = [it for it in (raw.get("items") or []) if isinstance(it, dict) and str(it.get("label", "")).strip()]
    numeric = [{"label": _short(str(it["label"]), 4), "value": float(it["value"])}
               for it in items if isinstance(it.get("value"), (int, float))]
    value = raw.get("value")

    def backed(v: float) -> bool:
        return is_supported(v, known)

    if t in ("bar_chart", "line_chart"):
        good = [it for it in numeric if backed(it["value"])]
        if t == "line_chart" and len(good) == 2:
            scene.update(type="comparison", items=good)  # a 2-point "trend" reads better as before/after
        elif len(good) >= 2 and len(good) >= len(numeric) * 0.6:
            scene["items"] = good[:6 if t == "bar_chart" else 8]
        elif isinstance(value, (int, float)) and backed(value):
            scene.update(type="stat", value=float(value))
        else:
            scene["type"] = "kinetic"
    elif t == "comparison":
        good = [it for it in numeric if backed(it["value"])]
        if len(good) >= 2:
            scene["items"] = good[:2]
        else:
            scene["type"] = "kinetic"
    elif t in ("stat", "donut"):
        if isinstance(value, (int, float)) and _is_year(value, scene["suffix"].strip()) and strict:
            value = None  # a year is not a statistic
        if isinstance(value, (int, float)) and backed(value):
            scene["value"] = float(value)
            if t == "donut" and not 0 <= value <= 100:
                scene["type"] = "stat"
            if t == "donut":
                scene["suffix"] = "%"
        else:
            fallback = _first_number_scene(beat["text"])
            if fallback:
                scene.update({k: fallback[k] for k in ("type", "value", "suffix", "prefix")})
                # Keep the AI's wording unless it quotes a (now wrong) number or is too thin.
                ai_headline = raw.get("headline") or ""
                if re.search(r"\d", ai_headline) or len(ai_headline.split()) < 2:
                    scene["headline"] = fallback["headline"]
            else:
                scene["type"] = "kinetic"
    elif t == "list":
        labels = [_short(str(it["label"]), 6) for it in items][:4]
        if len(labels) >= 2:
            scene["items"] = [{"label": l, "value": None} for l in labels]
        else:
            scene["type"] = "kinetic"

    if scene["type"] == "kinetic":
        words = scene["headline"].split()
        if scene["emphasis"] not in words:
            scene["emphasis"] = max(words, key=len) if words else ""
    if not strict:
        return scene
    # Opening and closing scenes.
    if i == 0 and scene["type"] in ("kinetic", "icon", "quote", "list"):
        scene["type"] = "hook"
    if i == n - 1 and n > 1 and scene["type"] in ("kinetic", "icon", "quote", "list", "hook"):
        scene["type"] = "outro"
    return scene


def language_name(language: str | None) -> str:
    return {"id": "Indonesian", "en": "English", "ms": "Malay"}.get(language or "", "the same language as the narration")


def _brief(brief: str) -> str:
    return f"VIDEO TYPE: {brief}\n" if brief else ""


def _pick(value, allowed_all: list[str], allowed_now: list[str], seed: int, strict: bool) -> str:
    """The AI's (or user's) choice when allowed; the planner sticks to what the energy level allows,
    user edits may use any style. Missing → a varied default."""
    if value in (allowed_now if strict else allowed_all):
        return value
    return allowed_now[seed % len(allowed_now)]


def plan_scenes(beats: list[dict], pdf_data: dict | None, language: str | None, brief: str = "",
                energy: str = "dynamic") -> tuple[list[dict], str]:
    """Returns (scenes aligned 1:1 with beats, planner name)."""
    n = len(beats)
    known = find_numbers(" ".join(b["text"] for b in beats) + " " + data_numbers_text(pdf_data))
    lang = language_name(language)

    raw_scenes: dict[int, dict] = {}
    planner = "rules"
    if llm.available():
        prompt = PROMPT.format(
            language=lang,
            brief=_brief(brief),
            icons=ICON_HELP,
            accents=motion_rule(energy),
            data=data_as_prompt(pdf_data),
            beats="\n".join(f"{i + 1}. ({b['end'] - b['start']:.1f}s) {b['text'] or '(music)'}" for i, b in enumerate(beats)),
        )
        try:
            result, planner = llm.call_json(prompt, SCHEMA)
            for s in result.get("scenes", []):
                idx = int(s.get("beat", 0)) - 1
                if 0 <= idx < n and idx not in raw_scenes:
                    raw_scenes[idx] = s
        except Exception:  # noqa: BLE001
            log.exception("AI planning failed, using rules")

    scenes = []
    for i, beat in enumerate(beats):
        raw = raw_scenes.get(i) or _rule_scene(i, n, beat)
        others = find_numbers(" ".join(b["text"] for j, b in enumerate(beats) if j != i))
        scenes.append(_validate(dict(raw), beat, known, i, n, others, energy=energy))
    return _auto_accents(scenes, beats, lambda s: s["type"] in ("hook", "kinetic", "quote", "outro", "stat", "donut")), planner


def _icon_accent(beat_text: str) -> dict | None:
    """Icon chip on the first word of the beat that has an unambiguous icon."""
    for w in beat_text.split():
        nw = _norm_word(w)
        if len(nw) < 3 or nw in STOPWORDS:
            continue
        icon = iconset.strict(nw)
        if icon:
            return {"kind": "icon", "word": w.strip(".,!?;:\"'()"), "text": icon}
    return None


def _auto_accents(scenes: list[dict], beats: list[dict], eligible, gap: int = 1) -> list[dict]:
    """Places icon chips on spoken concept words (code, not the model: faster and never a wrong icon),
    spread through the whole video: at least `gap` scenes without extras between two scenes with them."""
    last = -gap - 1
    for i, (s, b) in enumerate(zip(scenes, beats)):
        if s.get("accents"):
            last = i
            continue
        if not eligible(s) or i - last <= gap:
            continue
        acc = _icon_accent(b["text"])
        if acc:
            s["accents"] = [acc]
            last = i
    return scenes


# ======================================================================================
# Talking-head mode: the speaker's own footage is the base layer; the plan decides, per beat,
# which overlay layout to use on top of it.
# ======================================================================================

TH_LAYOUTS = ["speaker", "speaker_icon", "speaker_stat", "split", "cutaway"]
# B-roll (a listing photo) is placed by app/services/broll.py, not by the AI planner.
BROLL_MOVES = ["push_in", "pull_out", "pan_left", "pan_right", "tilt_up", "tilt_down"]
TH_GRAPHIC_TYPES = ["stat", "bar_chart", "line_chart", "donut", "comparison", "list", "icon", "kinetic"]

TH_SCHEMA = {
    "type": "object",
    "properties": {
        "scenes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "beat": {"type": "integer"},
                    "layout": {"type": "string", "enum": TH_LAYOUTS},
                    "type": {"type": "string", "enum": TH_GRAPHIC_TYPES},
                    "headline": {"type": "string"},
                    "emphasis": {"type": "string"},
                    "value": {"type": "number"},
                    "prefix": {"type": "string"},
                    "suffix": {"type": "string"},
                    "items": SCHEMA["properties"]["scenes"]["items"]["properties"]["items"],
                    "icon": {"type": "string"},
                    "motion": {"type": "string", "enum": MOTIONS},
                },
                "required": ["beat", "layout"],
            },
        }
    },
    "required": ["scenes"],
}

TH_PROMPT = """You are the editor of a vertical talking-head video (a person speaking to camera, like a social-media ad).
The speaker's footage is always the base. For every BEAT of what they say, choose one overlay LAYOUT:
- speaker: just the speaker with captions. Use this for most beats (at least 40%), especially the first beat.
- speaker_icon: speaker + a small white icon chip illustrating the idea. Give "icon" and a 1-3 word "headline".
- speaker_stat: speaker + a floating card with one number that is SPOKEN in this beat. Give value, prefix, suffix, and a short "headline" label.
- split: top half becomes a graphic panel, speaker in the bottom half. Use for data or lists. Give "type" (stat, bar_chart, line_chart, donut, comparison, list, icon, kinetic) and its fields like a chart: items [{{label, value}}], value, prefix, suffix, headline (max 6 words).
- cutaway: full-screen graphic where the spoken words appear big one by one. Only for short punchy lines or questions (under 4 seconds). Max {max_cutaways} in the whole video.

Rules:
- Return one scene per beat, in order, with "beat" = the beat number.
- Never invent numbers: only use numbers spoken in that beat or found in the PDF DATA.
- Vary layouts; never use split or cutaway two beats in a row.
- Write texts in {language}; keep them very short.
{accents}
{brief}
PDF DATA:
{data}

BEATS:
{beats}
"""


def _rule_th(i: int, n: int, beat: dict) -> dict:
    text = beat["text"]
    if i == 0:
        return {"layout": "speaker"}
    num = _first_number_scene(text)
    if num:
        return {**num, "layout": "speaker_stat" if i % 2 else "split"}
    if text.strip().endswith("?") and beat["end"] - beat["start"] < 4.0:
        return {"layout": "cutaway"}
    icon = _icon_for(text)
    if icon != iconset.DEFAULT and i % 2 == 0:
        return {"layout": "speaker_icon", "icon": icon, "headline": _keywords(text, 2)}
    return {"layout": "speaker"}


def validate_th(raw: dict, beat: dict, known: list[float], i: int, n: int, others: list[float], strict: bool = True) -> dict:
    """Cleans one talking-head scene (layout + optional graphic)."""
    if raw.get("layout") == "broll" and isinstance(raw.get("photo"), int) and raw["photo"] >= 0:
        # Property photo shown full screen (set by broll.assign or chosen in the scene editor).
        scene = _validate({**raw, "type": "kinetic"}, beat, known + find_numbers(beat["text"]), i, n, others, strict=False)
        move = raw.get("move") if raw.get("move") in BROLL_MOVES else "push_in"
        scene.update(layout="broll", photo=raw["photo"], move=move, accents=[])
        return scene
    layout = raw.get("layout") if raw.get("layout") in TH_LAYOUTS else "speaker"
    here = find_numbers(beat["text"])
    if strict and _many_numbers(beat["text"]) and (layout == "speaker_stat" or (layout == "split" and raw.get("type") in ("stat", "donut"))):
        layout = "speaker"
    if layout == "speaker_stat" and strict:
        v = raw.get("value")
        ok = isinstance(v, (int, float)) and is_supported(float(v), here) and not _is_year(v, (raw.get("suffix") or "").strip())
        if not ok:
            fallback = _first_number_scene(beat["text"])
            if fallback:
                raw = {**raw, **{k: fallback[k] for k in ("value", "prefix", "suffix")}}
            else:
                layout = "speaker"
    # Full-screen words only work for short lines; long sentences would flash word after word.
    if layout == "cutaway" and strict and (beat["end"] - beat["start"] > 5.0 or not (1 <= len(beat["text"].split()) <= 9)):
        layout = "speaker"
    ai_headline = (raw.get("headline") or "").strip()
    if layout == "split" and strict:
        t = raw.get("type") if raw.get("type") in TH_GRAPHIC_TYPES else "kinetic"
        # Text panels need real wording from the AI; a keyword fallback reads badly at that size.
        if t in ("kinetic", "icon", "list") and not ai_headline:
            layout = "speaker_icon" if t == "icon" else "speaker"
    if layout == "split":
        t = raw.get("type") if raw.get("type") in TH_GRAPHIC_TYPES else "kinetic"
        scene = _validate({**raw, "type": t}, beat, known + here, i, n, others, strict=False)
        if scene["type"] not in TH_GRAPHIC_TYPES:
            scene["type"] = "kinetic"
        # A data panel can turn into a text panel during validation (no usable numbers); text panels
        # still need real wording from the AI.
        if strict and scene["type"] in ("kinetic", "icon", "list") and not ai_headline:
            layout = "speaker_icon" if scene["type"] == "icon" else "speaker"
    else:
        base_type = {"speaker_stat": "stat", "speaker_icon": "icon"}.get(layout, "kinetic")
        scene = _validate({**raw, "type": base_type}, beat, known + here, i, n, others, strict=False)
        if layout == "speaker_stat" and scene["value"] is None:
            layout = "speaker"
    scene["layout"] = layout
    if layout == "speaker_icon" and not any(a["kind"] == "icon" for a in scene["accents"]):
        # The chip pops on the word it illustrates. If no spoken word matches the AI's icon, use the
        # beat's own clear icon word instead (so "referrals" never gets a chip on "established").
        word = _find_word(beat["text"], str(raw.get("icon") or "")) or next(
            (w for w in beat["text"].split() if iconset.strict(_norm_word(w)) == scene["icon"]), None)
        if not word:
            acc = _icon_accent(beat["text"])
            if acc:
                word, scene["icon"] = acc["word"], acc["text"]
        scene["accents"].insert(0, {"kind": "icon", "word": (word or "").strip(".,!?;:\"'()"), "text": scene["icon"]})
    if layout in ("speaker_icon", "speaker_stat"):
        scene["headline"] = _short(scene["headline"], 4)
    if strict and layout in ("split", "speaker_stat") and scene["type"] == "stat":
        # Number label: the words right after the spoken number, unless the AI wrote a short label.
        auto = _first_number_scene(beat["text"])
        if not ai_headline or len(ai_headline.split()) > 4 or re.search(r"\d", ai_headline):
            scene["headline"] = auto["label"] if auto else ""
    return scene


_STRONG_NUMBER = re.compile(
    r"([$€£]|\brp\.?)\s?\d|\d[\d.,]*\s?(%|percent|persen|k\b|million|billion|juta|miliar|ribu|thousand)|\b\d{1,3}(,\d{3})+\b",
    re.I,
)


def _enrich_th(scenes: list[dict], beats: list[dict]) -> list[dict]:
    """Adds the reference-style accents a small model tends to skip: number cards for strong
    spoken numbers (money, %, thousands) and a few icon chips on concept beats."""
    n = len(scenes)
    for i, (s, b) in enumerate(zip(scenes, beats)):
        if s["layout"] == "speaker" and 0 < i < n - 1 and _STRONG_NUMBER.search(b["text"]) and not _many_numbers(b["text"]):
            num = _first_number_scene(b["text"])
            if num:
                s.update(layout="speaker_stat", type="stat", value=num["value"], prefix=num["prefix"],
                         suffix=num["suffix"], headline=num["label"])
    # Icon chips are an accent, not a habit: cap them (the model sometimes picks many).
    max_icons = max(2, n // 6)
    icon_idx = [i for i, s in enumerate(scenes) if s["layout"] == "speaker_icon"]
    for i in icon_idx[max_icons:]:
        scenes[i]["layout"] = "speaker"
    want_icons = max(2, n // 7)
    have = sum(1 for s in scenes if s["layout"] == "speaker_icon")
    for i in range(2, n - 1, 3):
        if have >= want_icons:
            break
        s, b = scenes[i], beats[i]
        icon = _icon_for(b["text"])
        if s["layout"] == "speaker" and icon != iconset.DEFAULT and scenes[i - 1]["layout"] == "speaker":
            s.update(layout="speaker_icon", type="icon", icon=icon)
            have += 1
    return scenes


def _balance_th(scenes: list[dict]) -> list[dict]:
    """Editorial rhythm: no back-to-back split/cutaway, limited cutaways, enough plain speaker shots."""
    n = len(scenes)
    max_cut = max(1, n // 8)
    cut = 0
    for i, s in enumerate(scenes):
        if s["layout"] == "cutaway":
            cut += 1
            if cut > max_cut:
                s["layout"] = "speaker"
        if i > 0 and s["layout"] in ("split", "cutaway") and scenes[i - 1]["layout"] in ("split", "cutaway"):
            s["layout"] = "speaker_stat" if s.get("value") is not None else "speaker"
    plain = sum(1 for s in scenes if s["layout"] == "speaker")
    for i in range(1, n, 2):
        if plain >= n * 0.35:
            break
        if scenes[i]["layout"] == "speaker_icon":
            scenes[i]["layout"] = "speaker"
            plain += 1
    return scenes


def plan_talking_head(beats: list[dict], pdf_data: dict | None, language: str | None, brief: str = "") -> tuple[list[dict], str]:
    """Returns (scenes with a layout per beat, planner name)."""
    n = len(beats)
    known = find_numbers(" ".join(b["text"] for b in beats) + " " + data_numbers_text(pdf_data))
    raw_scenes: dict[int, dict] = {}
    planner = "rules"
    if llm.available():
        prompt = TH_PROMPT.format(
            max_cutaways=max(1, n // 8),
            language=language_name(language),
            brief=_brief(brief),
            icons=ICON_HELP,
            accents=MOTION_RULE,
            data=data_as_prompt(pdf_data),
            beats="\n".join(f"{i + 1}. ({b['end'] - b['start']:.1f}s) {b['text'] or '(silence)'}" for i, b in enumerate(beats)),
        )
        try:
            result, planner = llm.call_json(prompt, TH_SCHEMA)
            for s in result.get("scenes", []):
                idx = int(s.get("beat", 0)) - 1
                if 0 <= idx < n and idx not in raw_scenes:
                    raw_scenes[idx] = s
        except Exception:  # noqa: BLE001
            log.exception("AI talking-head planning failed, using rules")
    scenes = []
    for i, beat in enumerate(beats):
        raw = raw_scenes.get(i) or _rule_th(i, n, beat)
        others = find_numbers(" ".join(b["text"] for j, b in enumerate(beats) if j != i))
        scenes.append(validate_th(dict(raw), beat, known, i, n, others))
    scenes = _balance_th(_enrich_th(scenes, beats))
    return _auto_accents(scenes, beats, lambda s: s["layout"] == "speaker", gap=2), planner
