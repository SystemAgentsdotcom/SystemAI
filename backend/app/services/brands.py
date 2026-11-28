"""Brand kits: the user's own looks (colours, fonts, subtitle and backdrop style).

A job's `template` is the id of a brand kit. The three starter kits (modern, bold, minimal) are
created on first use and can be edited or deleted like any other kit. Each kit is one JSON file in
storage/brands/. The renderer turns a kit into a full theme (see renderer/src/themes.ts).
"""
from __future__ import annotations

import json
import re
import threading
import time
import uuid

from app.config import STORAGE_DIR, TEMPLATES

BRANDS_DIR = STORAGE_DIR / "brands"
BRANDS_DIR.mkdir(parents=True, exist_ok=True)
_SEEDED = BRANDS_DIR / ".seeded"
_lock = threading.Lock()

# Google Fonts the renderer can load (keep in sync with renderer/src/fonts.ts and frontend/src/lib/api.ts).
FONTS = (
    "Inter", "Montserrat", "Poppins", "DM Sans", "Manrope", "Plus Jakarta Sans", "Outfit", "Sora",
    "Space Grotesk", "Rubik", "Raleway", "Nunito", "Oswald", "Bebas Neue", "Anton",
    "Fraunces", "Playfair Display", "Lora", "DM Serif Display",
)
SUBTITLE_STYLES = ("box", "outline")
BACKDROPS = ("glow", "rays", "plain")
EMPHASIS = ("color", "serif_italic")
COLOR_FIELDS = ("bg", "text", "accent", "accent2")
LOOK_FIELDS = (*COLOR_FIELDS, "title_font", "body_font", "uppercase", "subtitle_style", "backdrop", "emphasis")

PRESETS: dict[str, dict] = {
    "modern": {"name": "Modern", "bg": "#090A1A", "text": "#F5F3FF", "accent": "#8B5CF6", "accent2": "#22D3EE",
               "title_font": "Inter", "body_font": "Inter", "uppercase": False, "subtitle_style": "box",
               "backdrop": "glow", "emphasis": "color"},
    "bold": {"name": "Bold", "bg": "#050505", "text": "#FFFFFF", "accent": "#FACC15", "accent2": "#FF3D3D",
             "title_font": "Montserrat", "body_font": "Montserrat", "uppercase": True, "subtitle_style": "outline",
             "backdrop": "glow", "emphasis": "color"},
    "minimal": {"name": "Minimal", "bg": "#F4F1EA", "text": "#1C1B19", "accent": "#FF5A36", "accent2": "#2B59C3",
                "title_font": "Fraunces", "body_font": "DM Sans", "uppercase": False, "subtitle_style": "box",
                "backdrop": "glow", "emphasis": "color"},
}
_ORDER = {k: i for i, k in enumerate(PRESETS)}
_HEX = re.compile(r"#[0-9A-Fa-f]{6}")
_ID = re.compile(r"[a-z0-9]{1,40}")


def _path(brand_id: str):
    return BRANDS_DIR / f"{brand_id}.json"


def _write(brand: dict) -> None:
    path = _path(brand["id"])
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(brand, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def _seed() -> None:
    """Creates the starter kits once. Deleted starter kits do not come back."""
    if _SEEDED.exists():
        return
    now = time.time()
    for i, (brand_id, look) in enumerate(PRESETS.items()):
        if not _path(brand_id).exists():
            _write({"id": brand_id, **look, "created_at": now + i * 0.001, "updated_at": now})
    _SEEDED.write_text("1", encoding="utf-8")


def validate(data: dict, partial_of: dict | None = None) -> dict:
    """Cleans a kit sent by the website. Raises ValueError with a readable message."""
    base = dict(partial_of or PRESETS["modern"])
    out: dict = {}
    name = str(data.get("name", base.get("name", ""))).strip()[:40]
    if not name:
        raise ValueError("Give the brand kit a name.")
    out["name"] = name
    for f in COLOR_FIELDS:
        v = str(data.get(f, base[f])).strip()
        if not _HEX.fullmatch(v):
            raise ValueError(f"{f} must be a colour like #1A2B3C.")
        out[f] = v.upper()
    for f in ("title_font", "body_font"):
        v = data.get(f, base[f])
        if v not in FONTS:
            raise ValueError(f"Unknown font: {v}.")
        out[f] = v
    out["uppercase"] = bool(data.get("uppercase", base["uppercase"]))
    for f, allowed in (("subtitle_style", SUBTITLE_STYLES), ("backdrop", BACKDROPS), ("emphasis", EMPHASIS)):
        v = data.get(f, base[f])
        if v not in allowed:
            raise ValueError(f"{f} must be one of: {', '.join(allowed)}.")
        out[f] = v
    return out


def list_brands() -> list[dict]:
    with _lock:
        _seed()
        brands = []
        for p in BRANDS_DIR.glob("*.json"):
            try:
                brands.append(json.loads(p.read_text(encoding="utf-8")))
            except Exception:  # noqa: BLE001
                continue
    return sorted(brands, key=lambda b: (_ORDER.get(b["id"], len(_ORDER)), b.get("created_at", 0)))


def get(brand_id: str) -> dict | None:
    if not isinstance(brand_id, str) or not _ID.fullmatch(brand_id):
        return None
    with _lock:
        _seed()
        path = _path(brand_id)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            return None


def create(data: dict) -> dict:
    look = validate(data)
    now = time.time()
    brand = {"id": uuid.uuid4().hex[:12], **look, "created_at": now, "updated_at": now}
    with _lock:
        _write(brand)
    return brand


def update(brand_id: str, data: dict) -> dict | None:
    current = get(brand_id)
    if not current:
        return None
    brand = {**current, **validate(data, current), "updated_at": time.time()}
    with _lock:
        _write(brand)
    return brand


def delete(brand_id: str) -> bool:
    if not get(brand_id):
        return False
    with _lock:
        if len(list(BRANDS_DIR.glob("*.json"))) <= 1:
            raise ValueError("Keep at least one brand kit.")
        _path(brand_id).unlink(missing_ok=True)
    return True


def render_look(template: str) -> tuple[str, dict | None]:
    """(template name for the renderer, brand look or None).

    An unchanged starter kit renders with its hand-tuned built-in theme; any other kit is sent as
    `brand` and the renderer derives the theme from it. Unknown ids fall back to Modern."""
    brand = get(template)
    if not brand:
        return ("modern", None)
    look = {f: brand[f] for f in LOOK_FIELDS}
    preset = PRESETS.get(brand["id"])
    if preset and all(look[f] == (preset[f].upper() if f in COLOR_FIELDS else preset[f]) for f in LOOK_FIELDS):
        return (brand["id"], None)
    base = brand["id"] if brand["id"] in TEMPLATES else "modern"
    return (base, look)
