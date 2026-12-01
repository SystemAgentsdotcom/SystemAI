# Video tour (raw walkthrough footage)

Part of the **Property tour** mode: **Create** tab → **Property tour** → **From video**.
Upload the raw videos you filmed walking through the property; the website edits them into a short tour,
free, on the CPU (FFmpeg + OpenCV, no AI service).

## How to film
- Walk slowly and steadily, room by room; hold the phone level. Several short videos (one per room) work best.
- Vertical (9:16) footage is ideal for Reels/TikTok; horizontal footage is cropped to fill the frame.
- Daylight and lights on: dark parts are skipped.

## How to use it
1. Upload the videos (up to 12, 2 GB each; sent in pieces, so large phone files work) and set their order.
2. Pick the **style**: **Social reel** (cuts of about 2 s on the beat, speed ramps, light motion blur) or
   **Cinematic** (about 3.4 s per cut, calmer speed, short crossfades).
3. Pick the **length** (about 15 / 30 / 45 / 60 s), **format** (9:16 and/or 16:9), **look**, **music** and
   whether to **stabilise**. The videos' own sound is not used.
4. Click **Create video tour**.

If there is not enough good footage, the tour is shorter than the chosen length: shaky, blurry or badly
exposed moments are never used to fill time.

## How it works

| Step | What happens | File |
|---|---|---|
| Analyse | Each clip is sampled 5× per second: frame-to-frame motion (phase correlation), shake (motion that is not part of the smooth path), sharpness (Laplacian), brightness | `backend/app/services/video_tour.py` (`analyse`, `score_samples`) |
| Select | The best windows, spread over the clips in proportion to their length, kept in filming order; windows below a quality threshold are skipped | `pick_windows` |
| Beat | The tempo and first beat of the music are measured (onset envelope + autocorrelation, 70–160 BPM); every cut is a whole number of beats | `beat_grid` |
| Edit | Per cut: scaled to output size, stabilised (vidstab, or deshake when FFmpeg lacks it), speed-ramped (Social reel) or sped up evenly, reframed to 9:16 / 16:9, colour graded | `render_segment` |
| Join | Hard cuts or crossfades, music bed with fade in / out, H.264 + AAC | `assemble` |

The original uploads are deleted once the tour is made (as with talking-head footage). To try another style or
length, make a new video tour from the same videos.
