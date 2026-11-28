"""FastAPI entry point for AI Video Generator.

Serves the JSON API under /api, job media (pages, audio, video) under /media,
and the static website (Next.js export) at / when it has been built.
"""
import logging
import shutil
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import APP_PASSWORD, FRONTEND_DIST, FRONTEND_ORIGINS, JOBS_DIR, OLLAMA_MODEL, WHISPER_MODEL
from app.routes import jobs as jobs_routes
from app.routes import styles as styles_routes
from app.services import jobs
from app.services.planner import ollama_available
from app.services.style import STYLES_DIR, vision_model

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    jobs.start()
    yield


app = FastAPI(title="AI Video Generator API", version="0.2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    """Reports API status and whether the required tools are reachable."""
    return {
        "status": "ok",
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "ffprobe": shutil.which("ffprobe") is not None,
        "node": shutil.which("node") is not None,
        "whisper_model": WHISPER_MODEL,
        "planner_ai": ollama_available(OLLAMA_MODEL),
        "vision_ai": vision_model(),
        "password_required": bool(APP_PASSWORD),
    }


app.include_router(jobs_routes.router)
app.include_router(styles_routes.router)

# Job/style folders use random 32-char ids, so media URLs are not guessable.
app.mount("/media", StaticFiles(directory=JOBS_DIR), name="media")
app.mount("/styles-media", StaticFiles(directory=STYLES_DIR), name="styles-media")

if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="site")
