"""App-wide settings and paths. Every value can be overridden with an environment variable."""
from pathlib import Path
import os

from dotenv import load_dotenv

load_dotenv()

PROJECT_ROOT = Path(__file__).resolve().parents[2]
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", PROJECT_ROOT / "storage"))
JOBS_DIR = STORAGE_DIR / "jobs"
MODELS_DIR = Path(os.getenv("MODELS_DIR", STORAGE_DIR / "models"))
RENDERER_DIR = Path(os.getenv("RENDERER_DIR", PROJECT_ROOT / "renderer"))
FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", PROJECT_ROOT / "frontend" / "out"))

PORT = int(os.getenv("PORT", "8000"))
# Address the headless renderer uses to fetch job media from this server.
INTERNAL_BASE_URL = os.getenv("INTERNAL_BASE_URL", f"http://127.0.0.1:{PORT}")

FRONTEND_ORIGINS = os.getenv("FRONTEND_ORIGINS", "http://localhost:3000").split(",")
# When set, every /api call (except health) must send header X-App-Password.
APP_PASSWORD = os.getenv("APP_PASSWORD", "")

WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small")
# Spoken language when the upload doesn't pick one: English (US) by default; "auto" = detect it.
_lang = os.getenv("WHISPER_LANGUAGE", "en").strip().lower()
WHISPER_LANGUAGE = None if _lang in ("", "auto") else _lang

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen3:4b")

MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "50"))
# Talking-head footage straight from a phone is large.
MAX_VIDEO_MB = int(os.getenv("MAX_VIDEO_MB", "2048"))
MAX_PAGES = int(os.getenv("MAX_PAGES", "30"))

# ---------- cloud / server operation ----------
# A render that runs longer than this is stopped so one stuck job cannot block the queue.
RENDER_TIMEOUT_MINUTES = float(os.getenv("RENDER_TIMEOUT_MINUTES", "90"))
# Finished or failed videos older than this are deleted automatically (0 = keep forever).
JOB_RETENTION_DAYS = float(os.getenv("JOB_RETENTION_DAYS", "0"))
# Uploads are refused when the disk has less free space than this (protects a small cloud disk).
MIN_FREE_DISK_MB = int(os.getenv("MIN_FREE_DISK_MB", "2048"))
# Wrong passwords allowed per IP address within LOGIN_WINDOW_MINUTES before logins are refused.
LOGIN_MAX_FAILURES = int(os.getenv("LOGIN_MAX_FAILURES", "10"))
LOGIN_WINDOW_MINUTES = float(os.getenv("LOGIN_WINDOW_MINUTES", "15"))
# Browser login lasts this long (a cookie, so video players and download links work too).
SESSION_DAYS = float(os.getenv("SESSION_DAYS", "30"))

# Vertical 9:16 output
VIDEO_WIDTH = 1080
VIDEO_HEIGHT = 1920
VIDEO_FPS = 30

# Hand-tuned renderer themes; also the ids of the starter brand kits (app/services/brands.py).
TEMPLATES = ("modern", "bold", "minimal")

for d in (JOBS_DIR, MODELS_DIR):
    d.mkdir(parents=True, exist_ok=True)
