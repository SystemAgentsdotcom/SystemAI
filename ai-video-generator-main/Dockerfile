# AI Video Generator: one container with the website, API, Whisper, Remotion and FFmpeg.
# Built for Hugging Face Spaces (Docker SDK, port 7860, non-root user 1000).

# ---------- 1. Build the website (static Next.js export) ----------
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------- 2. Runtime ----------
FROM python:3.12-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# FFmpeg + the shared libraries headless Chrome needs (used by Remotion).
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg ca-certificates \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 \
      libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libpango-1.0-0 \
      libcairo2 fonts-liberation fonts-noto-color-emoji \
  && rm -rf /var/lib/apt/lists/*

# Node.js (for Remotion), copied from the official image.
COPY --from=node:22-bookworm-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=node:22-bookworm-slim /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    APP_DIR=/home/user/app
RUN mkdir -p $APP_DIR/storage $APP_DIR/models
WORKDIR $APP_DIR

# Python dependencies.
COPY --chown=user backend/requirements.txt backend/requirements.txt
RUN pip install --user -r backend/requirements.txt

# Whisper model, downloaded at build time so the first video doesn't wait for it.
ENV MODELS_DIR=$APP_DIR/models \
    WHISPER_MODEL=small
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='$MODELS_DIR')"

# Remotion dependencies + headless Chrome.
COPY --chown=user renderer/package.json renderer/package-lock.json renderer/
RUN cd renderer && npm ci --no-audit --no-fund \
 && node -e "import('@remotion/renderer').then(m => m.ensureBrowser()).then(() => console.log('browser ready'))"

# Remotion compositions, pre-bundled so renders start quickly.
COPY --chown=user renderer/ renderer/
RUN cd renderer && node -e "import('@remotion/bundler').then(({bundle}) => bundle({entryPoint: 'src/index.ts', outDir: 'build'})).then(() => console.log('bundled'))"

# API + website.
COPY --chown=user backend/ backend/
COPY --from=web --chown=user /web/out frontend/out

ENV PORT=7860 \
    STORAGE_DIR=$APP_DIR/storage \
    REMOTION_CONCURRENCY=2

EXPOSE 7860
WORKDIR $APP_DIR/backend
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
