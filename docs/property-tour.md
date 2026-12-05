# AI Cinematic Property Tour

The third mode of the website: **listing photos → cinematic tour video**, free, running on the CPU.

## How to use it

1. **Create** tab → **Property tour**.
2. Upload photos (JPG, PNG or WEBP, up to 40), in the order you would walk through the property
   (outside, entrance, living room, kitchen, bedrooms…). Landscape photos give the best results.
3. Set the **order** (drag, or the ↑↓ arrows), **camera move**, **duration** and **move strength** of each photo.
   "Auto" picks a different move for every photo.
4. Pick the **camera**:
   - **Real photo** (default): every frame is your original photo, only moved and scaled like a smooth gimbal
     walking through the rooms. Nothing in the rooms is changed, warped or invented. Joined with
     **Walk-through** transitions (the camera steps forward into the next room).
   - **3D depth**: the AI depth map gives a 3D parallax effect, with a **3D strength** slider (Subtle to Strong).
     Strong settings can make rooms look like a 3D model; straight lines may bend.
5. Pick the **style**: **Cinematic** (slow, smooth moves, 3.5 s per photo) or **Social reel** (a fast
   Reels/TikTok-style cut: 1.8 s per photo, hard cuts, speed ramps, motion blur, banking "spin" moves).
   Switching style also sets the photo lengths, transition and look; all can still be changed.
6. Pick the **format**: Vertical 9:16, Horizontal 16:9, or both (two MP4 files from one tour).
7. Pick the **look** (Natural, Warm, Cinematic, Bright), **transition**, **music**, and optional text
   (title on the first photo, caption, closing card).
8. Click **Create property tour**. A 15-second video takes about 2 minutes per format on 4 cores.

Once it is done, open the video: order, moves, durations, look, music and formats can be changed and
rendered as a new version. Earlier versions can still be used again.

## How it works

| Step | What happens | File |
|---|---|---|
| Photos | Rotated according to EXIF, scaled down to max. 2560 px | `backend/app/services/tour.py` |
| Camera | **Real photo**: flat camera moves (the photo is only moved and scaled), a slight gimbal float, mostly walking forward into rooms. **3D depth**: parallax from the depth map, scaled by the 3D strength | `tour.py` (`MOTIONS`, `auto_move`), `camera.ts` (`gimbalFloat`) |
| AI depth | The **MiDaS v2.1 small** model estimates which parts of the photo are near and far (about 0.2–0.6 s per photo on the CPU) | `backend/app/services/depth.py` |
| Camera moves | Push in, pull out, pan, tilt, orbit, crane up, diagonal glide, fly in, spin in / out (camera roll). Auto adapts to the photo's shape and style and avoids the same move twice in a row | `tour.py` (`auto_move`), `renderer/src/tour/camera.ts` |
| Social reel | Each shot bursts in fast and settles (speed ramp, `reelTime`); fast frames get real motion blur (several camera positions averaged in the shader) | `camera.ts`, `DepthPhoto.tsx` |
| Render | WebGL: colour grade, vignette and film grain; in 3D depth mode every pixel is also shifted according to its depth (2.5D parallax + dolly) | `renderer/src/tour/` |
| Transitions | Walk-through (the old room keeps moving toward the camera while the next room fades in), crossfade, whip pan (with motion blur), dip to black, zoom through, cut | `PropertyTour.tsx` |
| Music | 3 built-in tracks made for this project (free for commercial use), or upload your own. Automatic fade in/out | `scripts/make_music.py` |

Depth is always measured, so a tour can be switched between Real photo and 3D depth in the editor. Without the
depth model (for example when the download fails), 3D depth tours are made with plain 2D camera moves.
Tours made before the camera setting existed open in the editor as **3D depth** at full strength, so they look
the same as before until the setting is changed.

## Limits to know

This is **not** generative AI video like in paid services that use image-to-video models. The difference:

- The camera moves *inside* the photo (with a 3D effect in 3D depth mode). It cannot "walk into"
  a room that is not visible in the photo, and nothing in the photo moves by itself.
- That is also why it is faithful: image-to-video AI invents the parts it cannot see, so furniture, windows or
  the size of a room can change. For listings, Real photo mode shows only what is really there.
- Moves are kept smooth and short (2–8 seconds per photo) so the 3D effect stays convincing.

Real AI image-to-video (for example LTX-Video, Wan 2.x, Stable Video Diffusion) needs **a GPU with
12–24 GB VRAM** or a **paid API** (Kling, Runway, Luma, fal.ai). On a CPU one clip can take hours.
If there is a budget later, this mode can get an "AI video engine" as an extra option without changing
the UI; that decision needs approval because it costs money.

## Evaluation of the reference repositories

| Repository | Licence | Used? | Why |
|---|---|---|---|
| [openai/whisper](https://github.com/openai/whisper) | MIT | Already (via faster-whisper) | The project already uses faster-whisper (a faster Whisper implementation on the CPU). Nothing to add. Property tours do not use speech. |
| [kajisho5/ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) | MIT | Ideas | A skill for AI agents, not a library. Its patterns are used: music loudness normalised (`loudnorm`), music fade in/out, crossfades between clips. |
| [AgriciDaniel/claude-shorts](https://github.com/AgriciDaniel/claude-shorts) | MIT | Ideas | A Remotion skill for clipping long videos into shorts. Its platform specs (9:16 and 16:9, H.264/AAC) match the project. No code needed copying. |
| [kurbaitaev/ghost-editor](https://github.com/kurbaitaev/ghost-editor) | MIT | Ideas | A skill-based talking-head editor for Mac. Rebuilt in this project's own code: film "looks" became 4 colour grades in the tour shader, and the talking-head mode gained B-roll from listing photos, stumble and retake removal, voice clean-up, a ducked music bed, face framing and an automatic check report. Its music comes from Mixkit (third-party licence), so it is **not** copied; the project uses its own music. |
| [iart-ai/motion-skills](https://github.com/iart-ai/motion-skills) | MIT | No | A collection of motion skills/showcases for agents. No component fits a photo tour. |
| [zhuyansen/awesome-claude-video-skills](https://github.com/zhuyansen/awesome-claude-video-skills) | CC0 | Reference | A list of video skills. It confirmed the "2.5D parallax" approach (e.g. parallax-doc) as a free alternative to AI image-to-video. |
| [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | Apache-2.0 | No | Another HTML video framework (equivalent to Remotion). Adding it would mean two render engines, so it was not added. |
| [LPengYang/MotionClone](https://github.com/LPengYang/MotionClone) | **No licence file** | No | Its code may not be copied without a licence. It also needs a large GPU (AnimateDiff/SVD). The idea of "copying camera motion" is used as the project's own move presets. |

New third-party components in this feature:
- **MiDaS v2.1 small** (Intel ISL), MIT licence, downloaded from the official GitHub release on first use.
- **onnxruntime** (MIT) and **Pillow** (HPND) as Python dependencies.
