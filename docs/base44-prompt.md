# Prompt for Base44

> **Note:** this is an old, unused draft. The API described below (`pdf_url`, `callback_url`,
> Bearer token) **does not exist** in the current backend. The current website is in the `frontend/` folder.

Copy all text in the box below and paste it into the chat for creating a new app in Base44.
The "render server" part does not exist yet; its address (URL) and key would be filled in later in Base44 Secrets.

```text
Build a web app called "AI Video Generator".

PURPOSE
Users upload a PDF and a voice-over audio file (made with ElevenLabs). An external render server
turns them into an animated, motion-graphics style vertical video (9:16, 1080x1920 MP4).
This app is the website: login, upload, job tracking, preview and download.
The app itself does NOT render video; it sends jobs to the external render server.

LOGIN
- Require login for every page (use Base44 built-in authentication).
- Each user only sees their own video jobs.

DATA (entity: VideoJob)
- title (text)
- pdf_file_url (text)
- audio_file_url (text)
- template (text: "modern", "bold" or "minimal", default "modern")
- status (text: "queued", "processing", "done", "failed", default "queued")
- progress (number 0-100, default 0)
- video_url (text, empty until done)
- thumbnail_url (text, optional)
- error_message (text, optional)
- duration_seconds (number, optional)

PAGES
1. Dashboard
   - Grid of the user's VideoJobs, newest first: thumbnail (or placeholder), title, status badge,
     progress bar while processing, created date.
   - Button "New Video".
2. New Video
   - Title input.
   - PDF upload (accept .pdf only, max 50 MB).
   - Audio upload (accept .mp3, .wav, .m4a only, max 50 MB) with an audio player to preview it.
   - Template picker with 3 cards: Modern, Bold, Minimal (short description + preview color swatch).
   - Button "Generate Video". On click: upload both files with Base44 file upload, create the VideoJob
     (status "queued"), call the backend function startRender with the job id, then open the job page.
3. Job Detail
   - Title, template, status, animated progress bar, auto-refresh every 5 seconds while
     status is "queued" or "processing".
   - When done: a vertical (9:16) video player and a "Download MP4" button.
   - When failed: show error_message and a "Retry" button that calls startRender again.
   - Delete button with confirmation.

BACKEND FUNCTIONS
- startRender(job_id):
  Load the VideoJob, set status "processing" and progress 0, then send an HTTP POST to
  `${RENDER_API_URL}/api/jobs` with header `Authorization: Bearer ${RENDER_API_KEY}` and JSON body:
  { "job_id", "pdf_url", "audio_url", "template", "callback_url" }
  where callback_url is the public URL of the renderCallback function.
  If the request fails, set status "failed" with the error message.
- renderCallback (public HTTP endpoint, called by the render server):
  Check header `Authorization: Bearer ${RENDER_API_KEY}`; reject otherwise.
  JSON body: { "job_id", "status", "progress", "video_url", "thumbnail_url", "duration_seconds", "error_message" }.
  Update the matching VideoJob with the fields provided.

SECRETS (environment variables)
- RENDER_API_URL
- RENDER_API_KEY

DESIGN
- Dark, modern, creator-tool look (like a video editing app). Accent color violet/purple.
- Mobile friendly.
- UI text in English.
```
