import React, { useMemo } from "react";
import { AbsoluteFill, Audio, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { CLAMP, EASE } from "../motion/util";
import type { Theme } from "../themes";
import { cameraAt } from "../tour/camera";
import type { WordData } from "../types";
import type { BrollPhoto, THScene } from "./types";

const W = 1080;
const H = 1920;
const FADE_IN = 8;
const FADE_OUT = 6;

/**
 * A listing photo shown full screen over the speaker while they talk about that room, with a slow
 * camera move (the same moves as the property tour, without depth) and a small room label.
 * Rendered inside a <Sequence>, so the frame is local to the scene.
 */
export const BrollShot: React.FC<{ scene: THScene; photo: BrollPhoto; theme: Theme }> = ({ scene, photo, theme }) => {
  const frame = useCurrentFrame();
  const dur = scene.durationInFrames;
  const fade = interpolate(frame, [0, FADE_IN], [0, 1], { ...CLAMP, easing: EASE }) * interpolate(frame, [dur - FADE_OUT, dur], [1, 0], CLAMP);
  const cam = cameraAt(scene.move ?? "push_in", frame / Math.max(1, dur), photo.aspect, W / H, 0.8, false);
  // Cover fit, then the camera's zoom; (cx, cy) of the photo sits in the centre of the frame.
  const cover = photo.aspect > W / H ? { w: H * photo.aspect, h: H } : { w: W, h: W / photo.aspect };
  const dw = cover.w * cam.zoom;
  const dh = cover.h * cam.zoom;
  const label = photo.label.trim();
  const labelIn = interpolate(frame, [FADE_IN + 4, FADE_IN + 16], [0, 1], { ...CLAMP, easing: EASE }) * interpolate(frame, [dur - FADE_OUT - 6, dur - FADE_OUT], [1, 0], CLAMP);
  return (
    <AbsoluteFill style={{ opacity: fade, overflow: "hidden", backgroundColor: "#000" }}>
      <Img src={photo.src} style={{ position: "absolute", width: dw, height: dh, left: W / 2 - cam.cx * dw, top: H / 2 - cam.cy * dh, maxWidth: "none" }} />
      {/* Darken the bottom for the captions and the top for the label. */}
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0) 18%, rgba(0,0,0,0) 58%, rgba(0,0,0,0.5) 100%)" }} />
      {label && (
        <div
          style={{
            position: "absolute",
            left: 64,
            top: 150,
            display: "flex",
            alignItems: "center",
            gap: 18,
            padding: "16px 30px 16px 24px",
            borderRadius: 999,
            background: "rgba(0,0,0,0.45)",
            border: "1.5px solid rgba(255,255,255,0.22)",
            color: "#FFFFFF",
            fontFamily: theme.titleFont,
            fontWeight: 700,
            fontSize: 40,
            letterSpacing: theme.titleUpper ? 2 : 0,
            textTransform: theme.titleUpper ? "uppercase" : "none",
            opacity: labelIn,
            transform: `translateX(${(1 - labelIn) * -24}px)`,
          }}
        >
          <span style={{ width: 16, height: 16, borderRadius: 99, background: theme.accent }} />
          {label}
        </div>
      )}
    </AbsoluteFill>
  );
};

const FADE = 30; // music fade in / out, frames

/**
 * Music bed that ducks under the voice: full level in pauses, a little under half while someone
 * speaks, with a quick dip (attack) and a slow return (release) so it never pumps. At volume 0.5 the
 * built-in tracks (about -17 LUFS) sit near -25 LUFS in pauses and -32 LUFS under the voice.
 */
export const MusicBed: React.FC<{ music: { src: string; volume: number }; words: WordData[]; durationInFrames: number }> = ({ music, words, durationInFrames }) => {
  const levels = useMemo(() => {
    const speaking = new Uint8Array(durationInFrames + 1);
    for (const w of words) {
      for (let f = Math.max(0, w.startFrame - 6); f <= Math.min(durationInFrames, w.endFrame + 8); f++) speaking[f] = 1;
    }
    const out = new Float32Array(durationInFrames + 1);
    let level = 1;
    for (let f = 0; f <= durationInFrames; f++) {
      const target = speaking[f] ? 0.45 : 1;
      level += (target - level) * (target < level ? 0.35 : 0.05);
      out[f] = level;
    }
    return out;
  }, [words, durationInFrames]);
  const src = music.src.startsWith("builtin:") ? staticFile(`music/${music.src.slice(8)}.mp3`) : music.src;
  return (
    <Audio
      src={src}
      loop
      volume={(f) =>
        music.volume * 0.8 * (levels[Math.min(levels.length - 1, Math.max(0, f))] ?? 1) *
        interpolate(f, [0, FADE, durationInFrames - FADE * 2, durationInFrames], [0, 1, 1, 0], CLAMP)
      }
    />
  );
};
