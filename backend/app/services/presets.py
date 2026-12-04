"""Ready-made choices for people who don't edit video: looks (styles), video types (use cases) and
one-click changes. The website shows these as cards and buttons, so nobody has to write a prompt.
"""
from __future__ import annotations

# ---------- looks: one per renderer theme (renderer/src/themes.ts)
# colors = swatch shown on the card: background, text, accent, second accent.
STYLES = [
    {"id": "modern", "name": "Modern", "description": "Deep purple glow, clean type. Tech, business, explainers.",
     "colors": ["#090A1A", "#F5F3FF", "#8B5CF6", "#22D3EE"], "light": False},
    {"id": "bold", "name": "Bold", "description": "Black and yellow, all caps, loud. Hooks, hype, social ads.",
     "colors": ["#050505", "#FFFFFF", "#FACC15", "#FF3D3D"], "light": False},
    {"id": "luxury", "name": "Luxury", "description": "Black and gold with elegant serif titles. Premium property, finance.",
     "colors": ["#0B0A08", "#F8F1E3", "#D4AF37", "#F2D98B"], "light": False},
    {"id": "minimal", "name": "Editorial", "description": "Warm paper tones, magazine serif. Stories, quotes, personal brands.",
     "colors": ["#F4F1EA", "#1C1B19", "#FF5A36", "#2B59C3"], "light": True},
    {"id": "fresh", "name": "Fresh", "description": "Bright mint and blue, rounded type. Tips, education, lifestyle.",
     "colors": ["#F2FBF8", "#0F2A2E", "#10B981", "#3B82F6"], "light": True},
]
STYLE_IDS = [s["id"] for s in STYLES]
DEFAULT_STYLE = "modern"

# ---------- video types: pick one and everything else is set for you
# brief = extra direction for the AI planner; music applies to talking-head videos.
USES = [
    {"id": "auto", "name": "Let AI decide", "icon": "sparkles",
     "description": "Works for any topic", "style": "modern", "caption_style": "word", "music": None,
     "brief": ""},
    {"id": "promo", "name": "Promote something", "icon": "megaphone",
     "description": "Products, listings, offers",
     "style": "bold", "caption_style": "word", "music": "bright-horizon",
     "brief": "This is a PROMO video. Open with a bold hook that names the benefit. Show prices, sizes and other numbers "
              "as big number scenes or cards. Keep text very short and punchy. End with a clear call to action."},
    {"id": "tips", "name": "Tips & how-to", "icon": "lightbulb",
     "description": "Teach something step by step",
     "style": "fresh", "caption_style": "phrase", "music": "warm-ambient",
     "brief": "This is an EDUCATIONAL tips video. Use list scenes for steps, icon scenes for ideas, and kinetic scenes for "
              "the key word of each tip. Keep it friendly and easy to follow."},
    {"id": "numbers", "name": "Numbers & report", "icon": "bar-chart-3",
     "description": "Charts for every figure",
     "style": "modern", "caption_style": "phrase", "music": "elegant-pulse",
     "brief": "This is a DATA report. Whenever a beat mentions numbers, show them as a stat, bar chart, line chart, donut "
              "or comparison. Use calm kinetic or icon scenes between data scenes."},
    {"id": "story", "name": "Story & testimonial", "icon": "quote",
     "description": "Personal and warm",
     "style": "minimal", "caption_style": "phrase", "music": "warm-ambient",
     "brief": "This is a STORY or TESTIMONIAL. Favour quote and kinetic scenes for emotional lines, few charts, and "
              "keep the speaker on screen most of the time. Warm, sincere tone."},
    {"id": "luxury", "name": "Premium showcase", "icon": "gem",
     "description": "Elegant and high-end",
     "style": "luxury", "caption_style": "phrase", "music": "elegant-pulse",
     "brief": "This is a PREMIUM showcase. Elegant and restrained: few scenes with icons, short refined headlines, "
              "big numbers only for the most impressive figures. Prefer reveal and blur entrances."},
]
USE_IDS = [u["id"] for u in USES]


def use(use_id: str | None) -> dict:
    return next((u for u in USES if u["id"] == use_id), USES[0])


def style_or_default(style_id: str | None) -> str:
    return style_id if style_id in STYLE_IDS else DEFAULT_STYLE


# ---------- animation energy (voice-over videos): how strong the motion effects are
ENERGIES = [
    {"id": "calm", "name": "Calm", "description": "Smooth and clean. Soft entrances, no shakes or flashes."},
    {"id": "dynamic", "name": "Dynamic", "description": "Punchy explainer. Impact bursts, wipes, light leaks."},
    {"id": "hype", "name": "Hype", "description": "Ad energy. Slams, glitches, flashes and camera shake."},
]
ENERGY_IDS = [e["id"] for e in ENERGIES]
DEFAULT_ENERGY = "dynamic"


def energy_or_default(energy: str | None) -> str:
    return energy if energy in ENERGY_IDS else DEFAULT_ENERGY


# ---------- one-click changes (shown under the finished video)
# kind "ai": the instruction goes to the AI reviser (same as a typed request);
# kind "style" / "captions": changed directly, no AI needed.
QUICK_ACTIONS = [
    {"id": "punchier", "label": "Shorter, punchier text", "icon": "scissors", "kind": "ai", "modes": ["voiceover", "talking_head"],
     "instruction": "Make every on-screen headline shorter and punchier (at most 4 words) while keeping its meaning. "
                    "Do not change scene types, layouts or numbers."},
    {"id": "more_data", "label": "More charts & numbers", "icon": "bar-chart-3", "kind": "ai", "modes": ["voiceover", "talking_head"],
     "instruction": "Wherever the narration of a scene mentions real numbers, turn that scene into a data scene "
                    "(stat, bar_chart, line_chart, donut or comparison; for talking-head use speaker_stat or split). "
                    "Use only numbers that are actually spoken or in the PDF data."},
    {"id": "more_energy", "label": "More energy", "icon": "zap", "kind": "ai", "modes": ["voiceover", "talking_head"],
     "instruction": "Make the video feel more energetic: vary the entrance motion of every scene (prefer zoom and slide), "
                    "and add word or icon accents on the most important spoken words in about half of the scenes."},
    {"id": "calmer", "label": "Calmer & simpler", "icon": "feather", "kind": "ai", "modes": ["voiceover", "talking_head"],
     "instruction": "Make the video calmer and simpler: remove accents from most scenes, prefer rise and reveal entrances, "
                    "and change busy scenes into simple kinetic, quote or icon scenes. Keep the data scenes."},
    {"id": "more_speaker", "label": "Show me more", "icon": "user", "kind": "ai", "modes": ["talking_head"],
     "instruction": "Show the speaker more: change about half of the split and cutaway scenes to the speaker layout "
                    "(keep the most important number cards)."},
    {"id": "more_graphics", "label": "More graphics", "icon": "layout-template", "kind": "ai", "modes": ["talking_head"],
     "instruction": "Add more graphics: change some plain speaker scenes to speaker_icon, speaker_stat or split layouts "
                    "that fit what is said. Never put two split or cutaway scenes in a row."},
    {"id": "stronger_hook", "label": "Stronger opening", "icon": "rocket", "kind": "ai", "modes": ["voiceover", "talking_head"],
     "instruction": "Rewrite scene 1 so the opening is a stronger hook: a short, bold headline (max 5 words) that makes "
                    "people want to keep watching, based on what is said. Change only scene 1."},
    {"id": "captions_toggle", "label": "Subtitles on / off", "icon": "captions", "kind": "captions", "modes": ["voiceover", "talking_head"]},
]
QUICK_BY_ID = {a["id"]: a for a in QUICK_ACTIONS}

SCENE_ACTION = ("Change scene {n} to a different scene type (or, for talking-head videos, a different layout) that still "
                "fits what is said in it, with fresh short text. Change only scene {n}.")


def scene_instruction(scene_number: int) -> str:
    return SCENE_ACTION.format(n=scene_number)


def options(tts_voices: list[dict]) -> dict:
    return {"styles": STYLES, "uses": [{k: v for k, v in u.items() if k != "brief"} for u in USES],
            "quick_actions": [{k: v for k, v in a.items() if k != "instruction"} for a in QUICK_ACTIONS],
            "voices": tts_voices, "energies": ENERGIES}
