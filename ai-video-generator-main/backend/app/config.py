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
WHISPER_LANGUAGE = os.getenv("WHISPER_LANGUAGE") or None  # None = auto-detect

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen3:4b")
# Vision models tried in order for reference-style analysis (first installed one is used).
VISION_MODELS = [m.strip() for m in os.getenv("VISION_MODELS", "qwen3-vl:4b,qwen2.5vl:3b,gemma3:4b").split(",") if m.strip()]

MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "50"))
# Talking-head footage straight from a phone is large.
MAX_VIDEO_MB = int(os.getenv("MAX_VIDEO_MB", "2048"))
MAX_PAGES = int(os.getenv("MAX_PAGES", "30"))

# Vertical 9:16 output
VIDEO_WIDTH = 1080
VIDEO_HEIGHT = 1920
VIDEO_FPS = 30

TEMPLATES = ("modern", "bold", "minimal")

for d in (JOBS_DIR, MODELS_DIR):
    d.mkdir(parents=True, exist_ok=True)
