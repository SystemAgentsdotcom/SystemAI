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

The website UI is in English. Two modes:
- **Voice-over**: upload an ElevenLabs voice-over (plus, optionally, a PDF with supporting numbers) and get back a
  full motion-graphics vertical video (1080×1920 MP4): animated charts, counters and kinetic type
  driven by what the narration says.
- **Talking head**: upload raw footage of someone talking to camera; it is edited with captions, zooms,
  icon chips, number cards, split screens and full-screen word moments (see below).

## How it works
1. **Audio** (FFmpeg + faster-whisper): transcribed with per-word timestamps, then cut into 3–9 s beats.
2. **PDF data** (PyMuPDF, optional): number facts and tables only; the PDF itself is never shown.
3. **Scene planner** (local LLM via Ollama, `qwen3:4b`): picks one scene per beat: hook, kinetic,
   stat, bar/line chart, donut, comparison, list, icon, quote, outro. Every number shown must be
   spoken in that beat or come from the PDF; otherwise the scene is downgraded. Without Ollama a
   rule-based planner is used.
4. **Animation** (Remotion): scene library in `renderer/src/motion/`, shape transitions between
   scenes, animated backdrop, audio-reactive glow and equalizer, optional word-highlighted captions.
   Templates: `modern`, `bold`, `minimal`. Preview every scene type with `npx remotion studio src/index.ts`.
5. **Output**: H.264/AAC MP4, BT.709, 30 fps. `storage/jobs/<id>/plan.json` shows the plan for each video.

## Talking-head mode
Upload raw footage of someone talking to camera (`mode=talking_head`). The pipeline:
1. Whisper transcribes the video's audio; optional pause removal keeps word spans
   (`backend/app/services/cuts.py`) and remaps the word times.
2. FFmpeg builds a working copy `proxy.mp4`: 1080×1920 centre crop, 30 fps, H.264 with short GOPs.
3. `plan_talking_head` (planner.py) gives every ~4 s beat a layout: `speaker`, `speaker_icon`,
   `speaker_stat`, `split` (graphic panel on top, speaker below) or `cutaway` (full-screen words),
   with code-side rules for rhythm (enough plain speaker beats, no back-to-back split/cutaway).
4. Remotion `TalkingHead` composition (`renderer/src/talking/`): speaker layer with eased punch-ins and
   split framing, reference-style word-by-word captions (serif-italic accents when the style has them),
   white icon chips and number cards, and the motion-graphics scenes inside the split panel.
Revisions and versions work the same way (layouts are editable). Upload limit: `MAX_VIDEO_MB` (2 GB).

## Revisions & versions
Every render is a numbered version (`scenes_vN.json`, `video_vN.mp4`); any earlier version can be restored.
- **Ask AI**: a written request ("make scene 3 a donut chart", "at 0:20 change the title…") is turned
  into scene edits by the local LLM. Only the changed scenes come back from the model; the merge,
  validation and the change list shown to the user are computed in code. Times are mapped to scenes.
- **Edit scenes**: direct editing of type, text, numbers, chart data, icon, style and subtitles.
Revisions re-render only (no transcription or planning), so they take about 2 minutes.

## Styles from a reference video
Upload a reference video on the Styles tab. `backend/app/services/style.py` measures colours
(k-means), pacing (visual-change events, which catch graphics changing over one shot) and asks a
local vision model (`qwen3-vl:4b`, one call on a 2×2 frame grid) about background, typography and
elements. The result is a reusable style: renderer theme (colours, fonts, serif-italic accents,
backdrop) + scene length + a hint for the scene planner. It imitates the look; it does not copy
the reference's exact animations, footage or logos.

## Structure
```
ai-video-generator/
├── frontend/        Next.js website (static export → frontend/out), Indonesian UI
├── backend/         FastAPI: /api (jobs), /media (job files), serves the website
│   └── app/services/  planner, revise, style, beats, numbers, pdf_data, transcribe, render, jobs
├── renderer/        Remotion project (src/motion) + render.mjs called by the backend
├── scripts/         setup.ps1, start.ps1, make-share-zip.ps1
├── storage/         jobs, styles and models at runtime (not in Git)
├── Dockerfile       single container (e.g. Hugging Face Spaces, paid)
└── docs/            deploy notes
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

## Run in GitHub Codespaces (Linux, in the browser)
On GitHub: **Code → Codespaces → Create codespace on main**. The first start installs everything
(`scripts/setup-linux.sh`, about 10–15 minutes), then the website starts on port 8000 and opens in a new tab
(or open it from the **Ports** tab). Ollama is not installed there, so scenes use the rule-based planner.
- Start / restart the website: `bash scripts/start-linux.sh` (stop: `--stop`). Logs: `storage/logs/server.log`.
- To show the demo to others: set `APP_PASSWORD` in `backend/.env`, restart, then **Ports → port 8000 →
  Port Visibility → Public**.
- A Codespace stops after about 30 idle minutes; reopen it and the website starts again automatically.

The same two scripts work on any Debian/Ubuntu server.

## Settings (environment variables)
| Variable | Default | Meaning |
|---|---|---|
| `APP_PASSWORD` | empty | When set, the website asks for this password |
| `WHISPER_MODEL` | `small` | `base` is faster, `medium` is more accurate |
| `WHISPER_LANGUAGE` | auto | e.g. `id` to force Indonesian |
| `MAX_UPLOAD_MB` | `50` | Per-file upload limit |
| `MAX_PAGES` | `30` | PDF pages used |
| `REMOTION_CONCURRENCY` | auto | Parallel frames while rendering |

## Online for free (from this computer)
Use **`Windows - 3 Start Website (online link).bat`** or **`Mac - 3 Start Website (online link).command`**. It starts the server and a free Cloudflare quick tunnel,
then shows the public `https://….trycloudflare.com` link and the password (from `backend/.env`).
The site is online while that window stays open; the link changes on every start.

## Deploy to a server
The `Dockerfile` targets Hugging Face Spaces, but Docker Spaces now need a paid HF plan
(see [docs/deploy-huggingface.md](docs/deploy-huggingface.md)). It also works on any Docker host.

Remotion is free for individuals and companies of up to 3 people; larger companies need a Remotion company license.
