---
title: AI Video Generator
emoji: 🎬
colorFrom: purple
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# AI Video Generator

The website UI is in English. Three modes:
- **Voice-over**: upload an ElevenLabs voice-over (plus, optionally, a PDF with supporting numbers) and get back a
  full motion-graphics vertical video (1080×1920 MP4): animated charts, counters and kinetic type
  driven by what the narration says.
- **Talking head**: upload raw footage of someone talking to camera; it is edited with captions, zooms,
  icon chips, number cards, split screens and full-screen word moments (see below).
- **Property tour**: upload listing photos and get a cinematic tour (9:16 and/or 16:9): a depth model
  (MiDaS, CPU) turns every photo into a 2.5D scene filmed with its own camera move, plus transitions,
  colour looks, titles and music. Guide and reference evaluation: [docs/property-tour.md](docs/property-tour.md).

## How it works
1. **Audio** (FFmpeg + faster-whisper): transcribed with per-word timestamps, then cut into 3–9 s beats.
2. **PDF data** (PyMuPDF, optional): number facts and tables only; the PDF itself is never shown.
3. **Scene planner** (local LLM via Ollama, `qwen3:4b`): picks one scene per beat: hook, kinetic,
   stat, bar/line chart, donut, comparison, list, icon, quote, outro. Every number shown must be
   spoken in that beat or come from the PDF; otherwise the scene is downgraded. Without Ollama a
   rule-based planner is used.
4. **Animation** (Remotion): scene library in `renderer/src/motion/`, shape transitions between
   scenes, animated backdrop, audio-reactive glow and equalizer, optional word-highlighted captions.
   Looks come from **brand kits** (see below). Preview every scene type with `npx remotion studio src/index.ts`.
5. **Output**: H.264/AAC MP4, BT.709, 30 fps. `storage/jobs/<id>/plan.json` shows the plan for each video.

## Talking-head mode
Upload raw footage of someone talking to camera (`mode=talking_head`), optionally with up to 20 listing
photos for B-roll (each with a short room label). The pipeline:
1. Whisper transcribes the video's audio. `cuts.py` drops stumbles (fillers like "em/eh", stuttered
   words, abandoned takes: a phrase that the next phrase starts again, so only the last take stays),
   optionally removes pauses, and remaps the word times.
2. `face.py` samples frames and finds the speaker's face (OpenCV Haar detector, optional dependency).
3. FFmpeg builds a working copy `proxy.mp4`: 1080×1920, 30 fps, H.264 with short GOPs. Horizontal
   footage is cropped around the face instead of the centre. Optional voice clean-up: high-pass,
   FFT noise reduction and loudness normalisation to -14 LUFS.
4. `plan_talking_head` (planner.py) gives every ~4 s beat a layout: `speaker`, `speaker_icon`,
   `speaker_stat`, `split` (graphic panel on top, speaker below) or `cutaway` (full-screen words),
   with code-side rules for rhythm (enough plain speaker beats, no back-to-back split/cutaway).
5. `broll.py` turns beats that name a room ("kitchen", "pool", "master bedroom"…; English and
   Indonesian words are recognised) into `broll` beats showing the matching photo; unnamed photos go on beats about the
   property in general. Budget: at most 45% of the video, never three in a row, hook and last beat
   stay on the speaker.
6. Remotion `TalkingHead` composition (`renderer/src/talking/`): speaker layer with eased punch-ins and
   split framing, word-by-word captions placed away from the face, white icon chips and number cards,
   B-roll photos with a slow camera move and room label, and an optional music bed that ducks under
   the voice.
7. `checks.py` writes a short report after each render (loudness, face framing, photos used,
   stumbles removed, long pauses, length), shown under the video.
Revisions and versions work the same way (layouts and B-roll photos are editable). Upload limit:
`MAX_VIDEO_MB` (2 GB).

## Revisions & versions
Every render is a numbered version (`scenes_vN.json`, `video_vN.mp4`); any earlier version can be restored.
- **Ask AI**: a written request ("make scene 3 a donut chart", "at 0:20 change the title…") is turned
  into scene edits by the local LLM. Only the changed scenes come back from the model; the merge,
  validation and the change list shown to the user are computed in code. Times are mapped to scenes.
- **Edit scenes**: direct editing of type, text, numbers, chart data, icon, brand kit and subtitles.
Revisions re-render only (no transcription or planning), so they take about 2 minutes.

## Brand kits
A brand kit is the user's own look: background, text and two brand colours, headline and body font
(19 Google Fonts), box or outlined subtitles, key word in the main colour or a serif italic,
glow / rays / plain backdrop and ALL CAPS. Kits live in `storage/brands/` (`/api/brands`); a job's
`template` is the kit id. Modern, Bold and Minimal are starter kits, created once and editable.
An unchanged starter kit renders with its hand-tuned theme (`renderer/src/themes.ts`); any other
kit is sent as `props.brand` and `themeFromBrand` derives the full theme from it. The font list is
kept in three places: `backend/app/services/brands.py`, `renderer/src/fonts.ts`, `frontend/src/lib/api.ts`.

## Structure
```
ai-video-generator/
├── frontend/        Next.js website (static export → frontend/out), English UI
├── backend/         FastAPI: /api (jobs), /media (job files), serves the website
│   ├── app/auth.py    password, session cookie, protected media, login rate limit
│   ├── app/services/  planner, revise, brands, broll, cuts, face, checks, beats, numbers, pdf_data, transcribe, render, jobs
│   └── tests/         pytest (pip install -r requirements-dev.txt; python -m pytest)
├── renderer/        Remotion project (src/motion) + render.mjs called by the backend
├── scripts/         setup.ps1, start.ps1, make-share-zip.ps1
├── storage/         jobs, brand kits and models at runtime (not in Git)
├── Dockerfile       app container (any Docker host, x86-64/ARM64; also Hugging Face Spaces)
├── docker-compose.yml  app + local AI (Ollama) + optional HTTPS (Caddy)
├── deploy/          install-server.sh, Caddyfile, .env.example
├── .devcontainer/   GitHub Codespaces (scripts/codespace-setup.sh, codespace-start.sh)
└── docs/            deploy notes (deploy-cloud.md = own cloud server)
```

## Run locally (Windows)
**Easiest:** follow `HOW TO INSTALL.html`. Windows: double-click `Windows - 1 Setup (first time only).bat`, then `Windows - 2 Start Website.bat`
(local) or `Windows - 3 Start Website (online link).bat`. Mac: run the matching `Mac - … .command` files
(in Terminal: `bash ` + drag the file in). Scripts: `scripts/setup.ps1|sh`, `scripts/start.ps1|sh`.
Scripts live in `scripts/`. To share the project, run `scripts/make-share-zip.ps1`: it zips the
committed files only (no videos, models, node_modules or `.env`).

> Smart App Control blocks launchers like `pip.exe` and `uvicorn.exe`; always use `python -m ...`.

Manual setup, first time:
```powershell
cd backend;  python -m venv .venv;  .\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\renderer;  npm install
cd ..\frontend;  npm install;  npm run build
```
Start (website + API on one port):
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```
Open http://localhost:8000. For frontend development with hot reload, also run `npm run dev` in `frontend/`
(it talks to the API on port 8000) and open http://localhost:3000.

## Settings (environment variables)
| Variable | Default | Meaning |
|---|---|---|
| `APP_PASSWORD` | empty | When set, the website asks for this password |
| `WHISPER_MODEL` | `small` | `base` is faster, `medium` is more accurate |
| `WHISPER_LANGUAGE` | `en` | Default spoken language (`id`, …, or `auto` to detect); each upload can pick its own |
| `MAX_UPLOAD_MB` | `50` | Per-file upload limit |
| `MAX_PAGES` | `30` | PDF pages used |
| `REMOTION_CONCURRENCY` | auto | Parallel frames while rendering |
| `RENDER_TIMEOUT_MINUTES` | `90` | A render running longer is stopped (0 = no limit) |
| `JOB_RETENTION_DAYS` | `0` | Delete finished/failed videos after this many days (0 = never) |
| `MIN_FREE_DISK_MB` | `2048` | Refuse uploads when the disk has less free space |
| `SESSION_DAYS` | `30` | How long a browser stays signed in |
| `LOGIN_MAX_FAILURES` / `LOGIN_WINDOW_MINUTES` | `10` / `15` | Wrong passwords per IP before logins are refused for a while |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Where the local AI runs (another machine/container is fine) |
| `REMOTION_BROWSER_EXECUTABLE` | empty | Use an installed Chrome headless shell instead of downloading one |

When `APP_PASSWORD` is set, the API **and** the media files (videos, thumbnails, uploads) need it.
Signing in gives the browser a session cookie, so video players and download links work; the
renderer reads job media with a per-process internal token.

## Online for free (from this computer)
Use **`Windows - 3 Start Website (online link).bat`** or **`Mac - 3 Start Website (online link).command`**. It starts the server and a free Cloudflare quick tunnel,
then shows the public `https://….trycloudflare.com` link and the password (from `backend/.env`).
The site is online while that window stays open; the link changes on every start.

## Online without your own computer (GitHub Codespaces, free)
Code → Codespaces → New with options → 4-core → Create. Setup runs by itself (15–25 minutes, once);
the website link and password then appear in the terminal and in `LINK-WEBSITE.txt`.
Free quota is about 30 hours/month on 4 cores, and the codespace stops when idle.
Step-by-step guide: [docs/codespaces.md](docs/codespaces.md).

## Deploy to a cloud server
Everything (website, API, Whisper, Remotion, FFmpeg and the local AI via Ollama) runs on one server
with Docker Compose; no paid services are used by the app. On a fresh Ubuntu server:
```bash
sudo bash deploy/install-server.sh --https
```
This installs Docker, generates a password, and serves the site on `https://<server-ip>.sslip.io`
with a free certificate. Videos are kept in a Docker volume; old ones can be deleted automatically
(`JOB_RETENTION_DAYS`). Full guide, including a free Oracle Cloud server:
[docs/deploy-cloud.md](docs/deploy-cloud.md).

Hugging Face Docker Spaces now need a paid plan ([docs/deploy-huggingface.md](docs/deploy-huggingface.md)).

Remotion is free for individuals and companies of up to 3 people; larger companies need a Remotion company license.
