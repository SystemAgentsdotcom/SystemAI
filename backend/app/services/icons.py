"""Icon search over the Lucide set (~2,000 icons, ISC licence).

The planner describes an icon in plain words ("house", "money", "handshake deal"); `resolve`
returns the best matching Lucide icon name. The renderer draws that icon stroke by stroke.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data" / "icons.json"
DEFAULT = "sparkles"

# Names used by plans made before the big icon set existed.
LEGACY = {
    "trending_up": "trending-up", "trending_down": "trending-down", "money": "dollar-sign", "users": "users",
    "globe": "globe", "clock": "clock", "target": "target", "rocket": "rocket", "lightbulb": "lightbulb",
    "shield": "shield-check", "heart": "heart", "star": "star", "check": "circle-check",
    "warning": "circle-exclamation-point", "calendar": "calendar", "building": "building", "phone": "smartphone",
    "leaf": "leaf", "cart": "shopping-cart", "gear": "settings", "chart": "chart-column", "bolt": "zap",
}

# A few common words whose best icon isn't obvious from the tags.
SYNONYMS = {
    "home": "house", "homes": "house", "rumah": "house", "property": "house", "listing": "house", "listings": "house",
    "money": "dollar-sign", "uang": "dollar-sign", "price": "tag", "prices": "tag", "harga": "tag", "commission": "badge-dollar-sign",
    "commissions": "badge-dollar-sign", "deal": "handshake", "deals": "handshake", "agent": "user-round", "agents": "users",
    "buyer": "user-round-search", "buyers": "users", "seller": "user-round", "sellers": "users", "client": "user-round",
    "dm": "message-circle", "message": "message-circle", "messages": "message-circle", "chat": "message-circle",
    "instagram": "camera", "video": "video", "ad": "megaphone", "ads": "megaphone", "marketing": "megaphone",
    "location": "map-pin", "market": "map-pin", "city": "building", "growth": "trending-up", "decline": "trending-down",
    "time": "clock", "hours": "clock", "week": "calendar", "month": "calendar", "year": "calendar", "mortgage": "landmark",
    "bank": "landmark", "interest": "percent", "rate": "percent", "rates": "percent", "key": "key", "keys": "key",
    "search": "search", "idea": "lightbulb", "phone": "smartphone", "iphone": "smartphone", "profile": "circle-user-round",
    "referral": "share-2", "referrals": "share-2", "lead": "user-plus", "leads": "user-plus", "trust": "shield-check",
    "door": "door-open", "doors": "door-open", "family": "users", "families": "users", "keluarga": "users",
    "buy": "shopping-cart", "buying": "shopping-cart", "sell": "tag", "selling": "tag", "sold": "badge-check", "offer": "file-pen-line",
    "offers": "file-pen-line", "contract": "file-pen-line", "condo": "building", "condos": "building", "apartment": "building",
    "downtown": "building", "neighbourhood": "map-pin", "neighborhood": "map-pin", "school": "school", "schools": "school",
    "kitchen": "chef-hat", "garage": "warehouse", "garden": "flower-2", "pool": "waves-ladder", "investment": "chart-line", "invest": "chart-line",
    "profit": "trending-up", "budget": "wallet", "savings": "piggy-bank", "loan": "landmark", "credit": "credit-card", "tax": "receipt",
    "taxes": "receipt", "insurance": "shield-check", "moving": "truck", "email": "mail", "call": "phone-call", "calls": "phone-call",
    "website": "globe", "followers": "users", "views": "eye", "camera": "camera", "record": "video", "film": "clapperboard",
    "winter": "snowflake", "snow": "snowflake", "summer": "sun", "spring": "flower-2", "fast": "zap", "quick": "zap", "quickly": "zap",
    "rise": "trending-up", "increase": "trending-up", "drop": "trending-down", "question": "circle-question-mark", "goal": "target",
    "win": "trophy", "winner": "trophy", "best": "trophy", "love": "heart", "gift": "gift", "free": "gift",
    "coffee": "coffee", "shop": "store", "shops": "store", "store": "store", "sale": "tag", "discount": "percent",
    "value": "gem", "quality": "badge-check", "secure": "shield-check", "safe": "shield-check", "team": "users", "people": "users",
    "car": "car", "train": "train-front", "transit": "bus", "park": "trees", "parks": "trees", "mountain": "mountain", "mountains": "mountain",
    "doctor": "stethoscope", "health": "heart-pulse", "food": "utensils", "restaurant": "utensils", "book": "book-open",
    "learn": "graduation-cap", "teach": "graduation-cap", "work": "briefcase", "job": "briefcase", "office": "briefcase", "inventory": "boxes",
    "supply": "boxes", "demand": "users", "competition": "swords", "benchmark": "gauge", "average": "gauge", "chart": "chart-column",
    "data": "chart-column", "stats": "chart-column", "report": "file-text", "news": "newspaper", "document": "file-text", "photo": "image",
    "photos": "image", "strategy": "route", "plan": "list-checks", "steps": "list-checks", "check": "circle-check", "done": "circle-check",
}

# Real-estate vocabulary (Indonesian and English); checked before the fuzzy search, so rooms and
# listing terms always get the obvious icon ("kamar tidur" is a bed, not a park).
SYNONYMS.update({
    "kamar": "bed-double", "tidur": "bed-double", "bedroom": "bed-double", "bed": "bed-double", "beds": "bed-double",
    "mandi": "bath", "bathroom": "bath", "bathtub": "bath", "shower": "bath", "toilet": "toilet", "wc": "toilet",
    "dapur": "chef-hat", "masak": "cooking-pot", "kompor": "cooking-pot", "pantry": "chef-hat",
    "kolam": "waves-ladder", "renang": "waves-ladder", "swimming": "waves-ladder",
    "garasi": "car", "carport": "car", "parkir": "car", "parking": "car", "mobil": "car",
    "taman": "trees", "halaman": "trees", "kebun": "trees", "backyard": "trees", "yard": "trees",
    "tamu": "sofa", "living": "sofa", "sofa": "sofa", "balkon": "sun", "teras": "sun", "balcony": "sun", "terrace": "sun",
    "lokasi": "map-pin", "lokasinya": "map-pin", "akses": "route", "tol": "route", "jalan": "route", "highway": "route",
    "sekolah": "school", "kampus": "school", "rumahsakit": "hospital", "hospital": "hospital", "mall": "shopping-bag",
    "belanja": "shopping-bag", "pasar": "store", "stasiun": "train-front", "station": "train-front", "bandara": "plane", "airport": "plane",
    "cicilan": "calendar-check", "angsuran": "calendar-check", "installment": "calendar-check", "kpr": "landmark",
    "dp": "wallet", "uang muka": "wallet", "downpayment": "wallet", "harganya": "tag", "murah": "badge-percent",
    "promo": "badge-percent", "diskon": "badge-percent", "luas": "ruler", "ukuran": "ruler", "size": "ruler",
    "tanah": "land-plot", "lahan": "land-plot", "land": "land-plot", "lantai": "layers", "floor": "layers",
    "floors": "layers", "storey": "layers", "lemari": "shirt", "closet": "shirt", "wardrobe": "shirt", "ac": "air-vent",
    "listrik": "zap", "water": "droplets", "keamanan": "cctv", "security": "cctv", "cctv": "cctv",
    "aman": "shield-check", "gym": "dumbbell", "fitness": "dumbbell", "pemandangan": "mountain", "view": "mountain",
    "sertifikat": "file-pen-line", "shm": "file-pen-line", "certificate": "file-pen-line", "kunci": "key", "investasi": "chart-line",
    "sewa": "hand-coins", "rent": "hand-coins", "rental": "hand-coins", "pagar": "fence", "gerbang": "fence", "villa": "tree-palm",
    "pantai": "tree-palm", "beach": "tree-palm", "apartemen": "building", "cluster": "house", "perumahan": "house", "hunian": "house",
})


def _strip_nya(w: str) -> str:
    """Indonesian "-nya" (dapurnya → dapur), when the rest is still a word."""
    return w[:-3] if len(w) > 6 and w.endswith("nya") else w


@lru_cache(maxsize=1)
def _index() -> dict[str, list[str]]:
    return json.loads(DATA.read_text(encoding="utf-8"))


def exists(name: str) -> bool:
    return name in _index()


def _tokens(text: str) -> list[str]:
    out = []
    for w in re.findall(r"[a-zA-Z]+", (text or "").lower()):
        w = _strip_nya(w)
        out.append(w)
        if len(w) > 4 and w.endswith("s"):
            out.append(w[:-1])
    return out


def strict(word: str) -> str | None:
    """Icon only for an unambiguous word (synonym, icon name, or the icon's main tag); else None.
    Used for automatic accents, where a loose match (e.g. "expense" → bitcoin) would look wrong."""
    index = _index()
    w = _strip_nya(re.sub(r"[^a-z]", "", (word or "").lower()))
    if len(w) < 2 or (len(w) < 3 and w not in SYNONYMS):
        return None
    for v in (w, w[:-1] if len(w) > 4 and w.endswith("s") else None):
        if not v:
            continue
        if v in SYNONYMS and SYNONYMS[v] in index:
            return SYNONYMS[v]
        if v in index:
            return v
        for name, tags in index.items():
            if tags and tags[0] == v and name.count("-") <= 1:
                return name
    return None


def resolve(query: str | None, fallback_text: str = "") -> str:
    """Best icon for a short description, else for the fallback text, else a neutral sparkle."""
    index = _index()
    q = (query or "").strip().lower()
    if q in LEGACY:
        return LEGACY[q]
    kebab = re.sub(r"[\s_]+", "-", q)
    if kebab in index:
        return kebab
    for text in (q, fallback_text):
        best, best_score = None, 0.0
        tokens = _tokens(text)
        for t in tokens:
            if t in SYNONYMS and SYNONYMS[t] in index:
                return SYNONYMS[t]
        for name, tags in index.items():
            parts = name.split("-")
            score = 0.0
            for t in tokens:
                if len(t) < 3:
                    continue
                if t == name:
                    score += 6
                elif t in parts:
                    score += 3
                if t in tags:
                    score += 2
                elif any(tag.startswith(t) for tag in tags):
                    score += 0.5
            score -= len(parts) * 0.15  # prefer simple, generic icons
            if score > best_score:
                best, best_score = name, score
        if best and best_score >= 1.8:
            return best
    return DEFAULT
