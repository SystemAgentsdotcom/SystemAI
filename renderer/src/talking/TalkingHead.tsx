import React, { useMemo } from "react";
import { AbsoluteFill, interpolate, OffthreadVideo, Sequence, useCurrentFrame } from "remotion";
import { AccentRow } from "../motion/Accents";
import type { Accent } from "../motion/types";
import { Backdrop } from "../motion/Backdrop";
import { SceneSwitch } from "../motion/Scenes";
import { CLAMP, decimalsOf, EASE, formatValue } from "../motion/util";
import { getTheme, type Theme } from "../themes";
import { BrollShot, MusicBed } from "./Broll";
import { findHeroes, heroActive, HeroWords, KineticCaptions, StackTitle, WordCaptions } from "./Captions";
import type { CaptionStyle, Layout, THProps, THScene } from "./types";

/*
 * Talking-head edit: the speaker's footage is always the base layer. Each scene (beat) picks a layout:
 *   speaker       speaker + captions, with a gentle punch-in that changes per beat
 *   speaker_icon  + a white icon chip
 *   speaker_stat  + a floating white number card
 *   split         graphic panel on top, speaker framed in the bottom half
 *   cutaway       full-screen panel, the spoken words appear big one at a time
 *   broll         a listing photo full screen (slow camera move + room label), voice and captions continue
 * Layout changes are eased over a few frames so cuts feel edited, not jumpy.
 */

const W = 1080;
const H = 1920;
const SWITCH = 10; // frames to ease between layouts

type Camera = { winTop: number; winH: number; vidY: number; scale: number; videoOpacity: number };

const cameraFor = (layout: Layout, index: number, faceY: number, style: CaptionStyle = "phrase"): Camera => {
  // "word" style shows punchy lines as a title beside the speaker, so the speaker stays on screen.
  if (layout === "cutaway" && style === "word") layout = "speaker";
  if (layout === "split") return { winTop: H / 2, winH: H / 2, vidY: -(faceY - 0.25) * H, scale: 1, videoOpacity: 1 };
  if (layout === "cutaway") return { winTop: 0, winH: H, vidY: 0, scale: 1.08, videoOpacity: 0 };
  // The photo covers the speaker; keep the footage still underneath so it fades back cleanly.
  if (layout === "broll") return { winTop: 0, winH: H, vidY: 0, scale: 1.04, videoOpacity: 1 };
  // Alternate framings so consecutive speaker beats feel like different shots.
  const punch = [1.0, 1.12, 1.05][index % 3];
  return { winTop: 0, winH: H, vidY: 0, scale: punch, videoOpacity: 1 };
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const useSceneIndex = (scenes: THScene[]) => {
  const frame = useCurrentFrame();
  let idx = 0;
  for (let i = 0; i < scenes.length; i++) if (frame >= scenes[i].startFrame) idx = i;
  return idx;
};

// ---------- speaker ----------

const JUMP_ZOOM = 1.1; // tighter framing used on every other jump cut

const Speaker: React.FC<{ scenes: THScene[]; videoSrc: string | null; faceY: number; style: CaptionStyle; jumpFrames: number[] }> = ({ scenes, videoSrc, faceY, style, jumpFrames }) => {
  const frame = useCurrentFrame();
  const idx = useSceneIndex(scenes);
  const scene = scenes[idx];
  const cur = cameraFor(scene.layout, idx, faceY, style);
  const prev = idx > 0 ? cameraFor(scenes[idx - 1].layout, idx - 1, faceY, style) : cur;
  const t = interpolate(frame - scene.startFrame, [0, SWITCH], [0, 1], { ...CLAMP, easing: EASE });
  const cam: Camera = {
    winTop: mix(prev.winTop, cur.winTop, t),
    winH: mix(prev.winH, cur.winH, t),
    vidY: mix(prev.vidY, cur.vidY, t),
    scale: mix(prev.scale, cur.scale, t),
    videoOpacity: mix(prev.videoOpacity, cur.videoOpacity, t),
  };
  // Very slow drift inside each beat keeps the shot alive.
  const drift = interpolate(frame - scene.startFrame, [0, scene.durationInFrames], [0, 0.025], CLAMP);
  // Gentle zoom punch on each accent word (quick in, slow settle), like an editor's punch-in.
  let punch = 0;
  if (scene.layout.startsWith("speaker")) {
    for (const a of accentsOf(scene)) {
      const t = frame - (a.frame ?? scene.startFrame);
      if (t >= 0) punch = Math.max(punch, t < 5 ? t / 5 : Math.exp(-(t - 5) / 14));
    }
  }
  // Jump cuts: switch between normal and tight framing at every cut (instantly, like a real edit),
  // counted from the start of the beat so each beat still opens on its own framing.
  const jumps = jumpFrames.filter((f) => f > scene.startFrame + SWITCH && f <= frame).length;
  const jumpZoom = scene.layout.startsWith("speaker") && jumps % 2 === 1 ? JUMP_ZOOM : 1;
  return (
    <div style={{ position: "absolute", left: 0, width: W, top: cam.winTop, height: cam.winH, overflow: "hidden", opacity: cam.videoOpacity }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `translateY(${cam.vidY}px) scale(${(cam.scale + drift + punch * 0.045) * jumpZoom})`,
          transformOrigin: `50% ${faceY * 100}%`,
        }}
      >
        {videoSrc ? (
          <OffthreadVideo src={videoSrc} style={{ width: W, height: H, objectFit: "cover" }} />
        ) : (
          <AbsoluteFill style={{ background: "linear-gradient(180deg,#5b6b7a,#2a2f36)" }} />
        )}
      </div>
      {/* Soft darkening behind the captions for readability. */}
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0) 25%, rgba(0,0,0,0) 45%, rgba(0,0,0,0.35) 100%)" }} />
    </div>
  );
};

// ---------- overlays ----------

const useEnterExit = (dur: number, enterDelay = 2) => {
  const frame = useCurrentFrame();
  const enter = interpolate(frame, [enterDelay, enterDelay + 12], [0, 1], { ...CLAMP, easing: EASE });
  const exit = interpolate(frame, [dur - 8, dur], [0, 1], CLAMP);
  return { p: enter * (1 - exit), enter, exit };
};

const StatCard: React.FC<{ scene: THScene; theme: Theme; locale: string }> = ({ scene, theme, locale }) => {
  const frame = useCurrentFrame();
  const cue = Math.max(0, (scene.cueFrame ?? scene.startFrame) - scene.startFrame);
  const { p, enter } = useEnterExit(scene.durationInFrames, cue);
  const value = scene.value ?? 0;
  const count = interpolate(frame, [cue + 4, cue + 34], [0, 1], { ...CLAMP, easing: EASE });
  const unit = scene.suffix.trim();
  return (
    <div style={{ position: "absolute", top: 230, left: 0, right: 0, display: "flex", justifyContent: "center", opacity: p, transform: `translateY(${(1 - enter) * -30}px) scale(${0.94 + 0.06 * enter})` }}>
      <div style={{ background: "rgba(255,255,255,0.96)", borderRadius: 36, padding: "34px 56px", minWidth: 520, textAlign: "center", boxShadow: "0 30px 80px rgba(0,0,0,0.35)" }}>
        <div style={{ fontFamily: theme.titleFont, fontWeight: 800, fontSize: 120, lineHeight: 1, color: "#14141a", fontVariantNumeric: "tabular-nums", letterSpacing: -3 }}>
          {scene.prefix && <span style={{ fontSize: 60, verticalAlign: "0.7em", marginRight: 6 }}>{scene.prefix}</span>}
          {formatValue(value * count, locale, decimalsOf(value), Boolean(unit))}
          {unit && unit.length <= 3 && <span style={{ fontSize: 64, color: chipInk(theme) }}>{unit}</span>}
        </div>
        {unit.length > 3 && unit.toLowerCase() !== scene.headline.trim().toLowerCase() && <div style={{ marginTop: 6, fontSize: 32, fontWeight: 700, letterSpacing: 2, textTransform: "uppercase", color: chipInk(theme) }}>{unit}</div>}
        {scene.headline && <div style={{ marginTop: 10, fontSize: 36, fontWeight: 600, color: "#55556a" }}>{scene.headline}</div>}
      </div>
    </div>
  );
};


/** Icon colour on the white chip: the accent unless it is too light to see on white. */
const lum = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};
const chipInk = (theme: Theme) => (lum(theme.accent) < 0.6 ? theme.accent : lum(theme.bg) < 0.6 ? theme.bg : "#14141a");

/** Accents shown over the speaker; a speaker_icon beat always has at least its icon chip. */
const accentsOf = (scene: THScene): Accent[] => {
  const list = scene.accents ?? [];
  if (scene.layout === "speaker_icon" && !list.some((a) => a.kind === "icon")) {
    return [{ kind: "icon", word: "", text: scene.icon, frame: scene.cueFrame ?? scene.startFrame + 4 }, ...list];
  }
  return list;
};

const SplitPanel: React.FC<{ scene: THScene; theme: Theme; locale: string }> = ({ scene, theme, locale }) => {
  const frame = useCurrentFrame();
  const dur = scene.durationInFrames;
  const enter = interpolate(frame, [0, SWITCH + 2], [0, 1], { ...CLAMP, easing: EASE });
  const exit = interpolate(frame, [dur - 2, dur + SWITCH - 2], [0, 1], { ...CLAMP, easing: EASE });
  const BOX = 1120; // the graphic is laid out in a 1080×1120 box and scaled into the 960 px panel
  const k = (H / 2) / BOX;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H / 2, overflow: "hidden", transform: `translateY(${(-1 + enter - exit) * (H / 2)}px)` }}>
      <Backdrop theme={theme} />
      <div style={{ position: "absolute", left: (W - W * k) / 2, top: 0, width: W, height: BOX, transform: `scale(${k})`, transformOrigin: "0 0", display: "flex", alignItems: "center", justifyContent: "center", padding: "40px 60px 30px", color: theme.text, fontFamily: theme.bodyFont }}>
        <SceneSwitch scene={scene} theme={theme} locale={locale} dur={dur} />
      </div>
    </div>
  );
};

const Cutaway: React.FC<{ scene: THScene; theme: Theme; words: THProps["words"]; emphasisWords: Set<string> }> = ({ scene, theme, words, emphasisWords }) => {
  const frame = useCurrentFrame(); // local to the scene
  const dur = scene.durationInFrames;
  const enter = interpolate(frame, [0, SWITCH], [0, 1], { ...CLAMP, easing: EASE });
  const exit = interpolate(frame, [dur - 4, dur + SWITCH - 4], [0, 1], CLAMP);
  const global = frame + scene.startFrame;
  const mine = words.filter((w) => w.startFrame >= scene.startFrame - 3 && w.startFrame < scene.startFrame + dur);
  let current = mine[0];
  for (const w of mine) if (global >= w.startFrame - 1) current = w;
  const pop = current ? interpolate(global, [current.startFrame - 1, current.startFrame + 5], [0, 1], { ...CLAMP, easing: EASE }) : 0;
  const n = (current?.text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const emph = current && (/\d/.test(current.text) || emphasisWords.has(n) || current === mine[mine.length - 1]);
  const serif = Boolean(theme.emphasisFont) && emph;
  return (
    <AbsoluteFill style={{ opacity: enter * (1 - exit) }}>
      <Backdrop theme={theme} />
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 80 }}>
        {current && (
          <div
            style={{
              fontFamily: serif ? theme.emphasisFont : theme.titleFont,
              fontStyle: serif ? "italic" : "normal",
              fontWeight: serif ? 400 : 800,
              fontSize: serif ? 150 : 128,
              color: theme.text,
              letterSpacing: serif ? 0 : -3,
              textAlign: "center",
              opacity: pop,
              transform: `translateY(${(1 - pop) * 20}px) scale(${0.96 + 0.04 * pop})`,
            }}
          >
            {current.text}
          </div>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------- composition ----------

/** Caption centre (px) that keeps the words off the speaker's face. */
const captionYFor = (layout: Layout, faceY: number) => {
  if (layout === "split") return H * 0.865;
  if (layout === "broll") return H * 0.8;
  if (faceY > 0.5) return H * 0.24; // face low in the frame: captions go above it
  const below = Math.min(H * 0.8, (faceY + 0.22) * H);
  return Math.max(layout === "speaker_icon" ? H * 0.6 : H * 0.62, below);
};

export const TalkingHead: React.FC<THProps> = ({ template, locale, videoSrc, faceY, showCaptions, captionStyle = "phrase", scenes, words, durationInFrames, photos = [], music, jumpFrames = [] }) => {
  const theme = getTheme(template);
  const frame = useCurrentFrame();
  const idx = useSceneIndex(scenes);
  const layout = scenes[idx]?.layout ?? "speaker";

  const emphasisWords = useMemo(() => {
    const set = new Set<string>();
    for (const s of scenes) for (const w of (s.emphasis || "").split(/\s+/)) if (w) set.add(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
    return set;
  }, [scenes]);

  const wordStyle = captionStyle === "word";
  const heroes = useMemo(() => (wordStyle ? findHeroes(words, durationInFrames) : []), [wordStyle, words, durationInFrames]);
  // One-word captions sit on the chest, a little closer to the face than phrases.
  const captionY = wordStyle && layout !== "split" && layout !== "broll" && faceY <= 0.5
    ? Math.min(H * 0.8, Math.max(H * 0.5, (faceY + 0.27) * H))
    : captionYFor(layout, faceY);
  // Icon chips and stickers sit under the captions, or above the face when the face is low.
  const accentTop = faceY > 0.5 ? H * 0.32 : Math.max(H * 0.67, captionY + 110);

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", fontFamily: theme.bodyFont }}>
      <Speaker scenes={scenes} videoSrc={videoSrc} faceY={faceY} style={captionStyle} jumpFrames={jumpFrames} />

      {scenes.map((scene, i) => {
        const next = scenes[i + 1];
        const len = Math.max(1, Math.min(durationInFrames - scene.startFrame, scene.durationInFrames + (next ? SWITCH : 0)));
        const name = `${i + 1}. ${scene.layout}${scene.layout === "split" ? " " + scene.type : ""}`;
        if (scene.layout === "split") {
          return <Sequence key={i} from={scene.startFrame} durationInFrames={len} name={name}><SplitPanel scene={scene} theme={theme} locale={locale} /></Sequence>;
        }
        if (scene.layout === "cutaway" && wordStyle) {
          return <Sequence key={i} from={scene.startFrame} durationInFrames={scene.durationInFrames} name={`${name} (title)`}><StackTitle startFrame={scene.startFrame} durationInFrames={scene.durationInFrames} words={words} emphasisWords={emphasisWords} faceY={faceY} /></Sequence>;
        }
        if (scene.layout === "cutaway") {
          return <Sequence key={i} from={scene.startFrame} durationInFrames={len} name={name}><Cutaway scene={scene} theme={theme} words={words} emphasisWords={emphasisWords} /></Sequence>;
        }
        if (scene.layout === "broll") {
          const photo = photos[scene.photo ?? -1];
          return photo ? <Sequence key={i} from={scene.startFrame} durationInFrames={scene.durationInFrames} name={name}><BrollShot scene={scene} photo={photo} theme={theme} /></Sequence> : null;
        }
        if (scene.layout === "speaker_stat") {
          return <Sequence key={i} from={scene.startFrame} durationInFrames={scene.durationInFrames} name={name}><StatCard scene={scene} theme={theme} locale={locale} /></Sequence>;
        }
        return null;
      })}

      {/* Icon chips, word stickers and number badges pop in on their words (speaker shots only). */}
      {scenes.map((scene, i) => {
        const list = scene.layout.startsWith("speaker") ? accentsOf(scene) : [];
        return list.length ? <AccentRow key={`a${i}`} accents={list} theme={theme} top={accentTop} endFrame={scene.startFrame + scene.durationInFrames} /> : null;
      })}

      {music && <MusicBed music={music} words={words} durationInFrames={durationInFrames} />}

      {showCaptions && !wordStyle && <KineticCaptions words={words} theme={theme} emphasisWords={emphasisWords} y={captionY} hidden={layout === "cutaway"} />}
      {showCaptions && wordStyle && <WordCaptions words={words} y={captionY} hidden={layout === "cutaway" || heroActive(heroes, frame)} />}
      {showCaptions && wordStyle && <HeroWords heroes={heroes} y={captionY} />}

      <div style={{ position: "absolute", top: 0, left: 0, height: 5, width: `${(frame / Math.max(1, durationInFrames)) * 100}%`, background: theme.accent, opacity: 0.85 }} />
    </AbsoluteFill>
  );
};
