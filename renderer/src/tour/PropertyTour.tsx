import React from "react";
import { AbsoluteFill, Audio, Easing, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { THEMES } from "../themes";
import { cameraAt, gimbalFloat, reelTime } from "./camera";
import { DepthPhoto } from "./DepthPhoto";
import type { TourProps, TourShot, TourTransition } from "./types";

/*
 * Cinematic property tour: one camera move per photo, transitions between photos, a colour grade,
 * optional title / closing card, letterbox bars and a music bed.
 * motion "photo": the original photo is only moved and scaled (gimbal-like float, walk-through transitions);
 * motion "depth": 2.5D parallax from the depth map, at depthStrength.
 */

const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const SMOOTH = Easing.bezier(0.65, 0, 0.35, 1);
/** Whip pans start and land gently but are very fast in the middle (where the blur hides the jump). */
const WHIP = Easing.bezier(0.8, 0, 0.2, 1);
const TITLE_FONT = THEMES.minimal.titleFont;
const BODY_FONT = THEMES.modern.bodyFont;

/** Whether the next photo starts before this one ends (both are on screen during the transition). */
export const overlaps = (t: TourTransition) => t === "walk" || t === "crossfade" || t === "whip" || t === "zoom";

const Shot: React.FC<{ shot: TourShot; index: number; count: number; props: TourProps }> = ({ shot, index, count, props }) => {
  const frame = useCurrentFrame(); // local to this shot's Sequence
  const { width, height } = useVideoConfig();
  const T = Math.max(1, props.transitionFrames);
  const dur = shot.durationInFrames;
  const { fps } = useVideoConfig();
  const reel = props.style === "reel";
  const realPhoto = props.motion === "photo";
  const depth = shot.depthSrc ? props.depthStrength ?? 1 : 0;
  const at = (f: number) => {
    const t = f / Math.max(1, dur - 1);
    const cam = cameraAt(shot.move, reel ? reelTime(t) : t, shot.width / shot.height, width / height, shot.intensity, depth);
    return realPhoto && !reel ? gimbalFloat(cam, f / fps, index * 1.9) : cam;
  };
  const camera = at(frame);
  // Motion blur on every camera move: the shutter is open for the second half of each frame (180°), so fast
  // moves smear naturally instead of stepping. Slow moves get a single sample (no cost).
  const previous = at(frame - 0.5);

  // Transition curves for any frame f (so the movement over the open shutter can be blurred).
  const enterAt = (f: number) => (index > 0 ? interpolate(f, [0, T], [0, 1], { ...CLAMP, easing: SMOOTH }) : 1);
  const exitAt = (f: number) => (index < count - 1 ? interpolate(f, [dur - T, dur], [0, 1], { ...CLAMP, easing: SMOOTH }) : 0);
  const enter = enterAt(frame);
  const exit = exitAt(frame);

  let opacity = 1;
  let transform = "";
  let filter = "";
  let streak: [number, number] | undefined;
  let zoomStreak: number | undefined;
  switch (props.transition) {
    case "walk": {
      // Walking into the next room: a blur dissolve (like the crossfade) with a little more forward step.
      // The old room moves gently toward the camera and softens, the next room settles in sharp; the softening
      // hides the moment both rooms are on screen, so it never reads as a double image.
      const scaleAt = (f: number) => (1.06 - 0.06 * enterAt(f)) * (1 + 0.12 * exitAt(f));
      opacity = enter;
      transform = `scale(${scaleAt(frame)})`;
      zoomStreak = Math.log(scaleAt(frame) / scaleAt(frame - 0.5));
      const soft = Math.max(index > 0 && enter < 1 ? Math.sin(Math.PI * enter) : 0, Math.sin(Math.PI * exit)) * 6;
      filter = soft > 0.3 ? `blur(${soft}px)` : "";
      break;
    }
    case "crossfade": {
      // Blur dissolve: the old room drifts forward and softens while the new one settles in sharp.
      const scaleAt = (f: number) => (1.05 - 0.05 * enterAt(f)) * (1 + 0.05 * exitAt(f));
      opacity = enter;
      transform = `scale(${scaleAt(frame)})`;
      zoomStreak = Math.log(scaleAt(frame) / scaleAt(frame - 0.5));
      const soft = Math.max(index > 0 && enter < 1 ? Math.sin(Math.PI * enter) : 0, Math.sin(Math.PI * exit)) * 5;
      filter = soft > 0.3 ? `blur(${soft}px)` : "";
      break;
    }
    case "whip": {
      // A real whip pan: the picture flies sideways and is streaked along its own motion (directional motion
      // blur over the open shutter), fastest in the middle of the move.
      const offsetAt = (f: number) => {
        const e = index > 0 ? interpolate(f, [0, T], [0, 1], { ...CLAMP, easing: WHIP }) : 1;
        const x = index < count - 1 ? interpolate(f, [dur - T, dur], [0, 1], { ...CLAMP, easing: WHIP }) : 0;
        return (1 - e) * width - x * width;
      };
      transform = `translateX(${offsetAt(frame)}px)`;
      streak = [(offsetAt(frame) - offsetAt(frame - 0.5)) / width, 0];
      break;
    }
    case "zoom": {
      // Zoom through: the new room rushes in from slightly too close, the old one flies past the camera,
      // both with a radial zoom blur.
      const scaleAt = (f: number) => (1.25 - 0.25 * enterAt(f)) * (1 + 0.5 * exitAt(f));
      opacity = enter * (1 - exit);
      transform = `scale(${scaleAt(frame)})`;
      // A longer "artistic" shutter than the camera's: the rush reads clearly, like an After Effects zoom transition.
      zoomStreak = Math.log(scaleAt(frame) / scaleAt(frame - 0.5)) * 3;
      break;
    }
    case "dip_black": {
      const fadeIn = index > 0 ? interpolate(frame, [0, T], [0, 1], CLAMP) : 1;
      const fadeOut = index < count - 1 ? interpolate(frame, [dur - T, dur], [1, 0], CLAMP) : 1;
      opacity = Math.min(fadeIn, fadeOut);
      break;
    }
    case "cut":
      break;
  }

  return (
    <AbsoluteFill style={{ opacity, transform: transform || undefined, filter: filter || undefined }}>
      <DepthPhoto src={shot.src} depthSrc={shot.depthSrc} camera={camera} previous={previous} streak={streak} zoomStreak={zoomStreak} look={props.look} grain={props.grain} />
    </AbsoluteFill>
  );
};

const TitleCard: React.FC<{ title: string; subtitle: string; until: number }> = ({ title, subtitle, until }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const unit = Math.min(width, height) / 1080;
  const vertical = height > width;
  const show = interpolate(frame, [10, 34, until - 18, until], [0, 1, 1, 0], CLAMP);
  const rise = interpolate(frame, [10, 40], [24, 0], { ...CLAMP, easing: SMOOTH });
  const line = interpolate(frame, [14, 44], [0, 1], { ...CLAMP, easing: SMOOTH });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", padding: vertical ? `0 ${72 * unit}px ${300 * unit}px` : `0 ${110 * unit}px ${120 * unit}px` }}>
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to top, rgba(0,0,0,0.55), rgba(0,0,0,0) 45%)", opacity: show }} />
      <div style={{ position: "relative", opacity: show, transform: `translateY(${rise}px)`, color: "#fff" }}>
        <div style={{ width: 120 * unit * line, height: 3 * unit, background: "#fff", marginBottom: 22 * unit, opacity: 0.9 }} />
        {title && <div style={{ fontFamily: TITLE_FONT, fontWeight: 800, fontSize: (vertical ? 84 : 76) * unit, lineHeight: 1.05, letterSpacing: -1 * unit, textShadow: "0 4px 30px rgba(0,0,0,0.35)" }}>{title}</div>}
        {subtitle && <div style={{ fontFamily: BODY_FONT, fontWeight: 600, fontSize: 36 * unit, marginTop: 16 * unit, letterSpacing: 4 * unit, textTransform: "uppercase", opacity: 0.88 }}>{subtitle}</div>}
      </div>
    </AbsoluteFill>
  );
};

const OutroCard: React.FC<{ text: string; length: number }> = ({ text, length }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const unit = Math.min(width, height) / 1080;
  const show = interpolate(frame, [0, 24], [0, 1], { ...CLAMP, easing: SMOOTH });
  const spread = interpolate(frame, [0, length], [2, 8], CLAMP);
  return (
    <AbsoluteFill style={{ background: `rgba(0,0,0,${0.45 * show})`, alignItems: "center", justifyContent: "center", padding: 80 * unit }}>
      <div style={{ opacity: show, color: "#fff", fontFamily: TITLE_FONT, fontWeight: 800, fontSize: 64 * unit, textAlign: "center", lineHeight: 1.15, letterSpacing: spread * unit, whiteSpace: "pre-line" }}>
        {text}
      </div>
    </AbsoluteFill>
  );
};

export const PropertyTour: React.FC<TourProps> = (props) => {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames, fps } = useVideoConfig();
  const { shots } = props;
  const last = shots[shots.length - 1];
  const fadeIn = interpolate(frame, [0, 8], [0, 1], CLAMP);
  const fadeOut = interpolate(frame, [durationInFrames - 15, durationInFrames - 1], [1, 0], CLAMP);
  const bar = props.letterbox && width > height ? Math.max(0, (height - width / 2.39) / 2) : 0;
  const outroLen = last ? Math.min(Math.round(2.4 * fps), last.durationInFrames) : 0;
  const music = props.music;

  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <AbsoluteFill style={{ opacity: Math.min(fadeIn, fadeOut) }}>
        {shots.map((shot, i) => (
          <Sequence key={i} from={shot.startFrame} durationInFrames={shot.durationInFrames} name={`Photo ${i + 1} · ${shot.move}`}>
            <Shot shot={shot} index={i} count={shots.length} props={props} />
          </Sequence>
        ))}
        {(props.title || props.subtitle) && shots[0] && (
          <Sequence from={0} durationInFrames={shots[0].durationInFrames} name="Title">
            <TitleCard title={props.title} subtitle={props.subtitle} until={shots[0].durationInFrames - (overlaps(props.transition) ? props.transitionFrames : 0)} />
          </Sequence>
        )}
        {props.outro && last && (
          <Sequence from={durationInFrames - outroLen} durationInFrames={outroLen} name="Closing card">
            <OutroCard text={props.outro} length={outroLen} />
          </Sequence>
        )}
      </AbsoluteFill>
      {bar > 0 && (
        <>
          <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: bar, background: "#000" }} />
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: bar, background: "#000" }} />
        </>
      )}
      {music && (
        <Audio
          src={music.src.startsWith("builtin:") ? staticFile(`music/${music.src.slice(8)}.mp3`) : music.src}
          loop
          volume={(f) => music.volume * interpolate(f, [0, fps, durationInFrames - fps * 2, durationInFrames], [0, 1, 1, 0], CLAMP)}
        />
      )}
    </AbsoluteFill>
  );
};
