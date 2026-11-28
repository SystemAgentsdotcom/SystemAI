import React from "react";
import { AbsoluteFill, Audio, Easing, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { THEMES } from "../themes";
import { cameraAt } from "./camera";
import { DepthPhoto } from "./DepthPhoto";
import type { TourProps, TourShot, TourTransition } from "./types";

/*
 * Cinematic property tour: one camera move per photo (2.5D with a depth map), transitions between
 * photos, a colour grade, optional title / closing card, letterbox bars and a music bed.
 */

const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const SMOOTH = Easing.bezier(0.65, 0, 0.35, 1);
const TITLE_FONT = THEMES.minimal.titleFont;
const BODY_FONT = THEMES.modern.bodyFont;

/** Whether the next photo starts before this one ends (both are on screen during the transition). */
export const overlaps = (t: TourTransition) => t === "crossfade" || t === "whip" || t === "zoom";

const Shot: React.FC<{ shot: TourShot; index: number; count: number; props: TourProps }> = ({ shot, index, count, props }) => {
  const frame = useCurrentFrame(); // local to this shot's Sequence
  const { width, height } = useVideoConfig();
  const T = Math.max(1, props.transitionFrames);
  const dur = shot.durationInFrames;
  const camera = cameraAt(shot.move, frame / Math.max(1, dur - 1), shot.width / shot.height, width / height, shot.intensity, !!shot.depthSrc);

  const enter = index > 0 ? interpolate(frame, [0, T], [0, 1], { ...CLAMP, easing: SMOOTH }) : 1;
  const exit = index < count - 1 ? interpolate(frame, [dur - T, dur], [0, 1], { ...CLAMP, easing: SMOOTH }) : 0;

  let opacity = 1;
  let transform = "";
  let filter = "";
  switch (props.transition) {
    case "crossfade":
      opacity = enter;
      break;
    case "whip": {
      // Fast pan into the next room, blurred by its own speed.
      const blurIn = Math.sin(Math.PI * Math.min(1, enter)) * 28;
      const blurOut = Math.sin(Math.PI * exit) * 28;
      transform = `translateX(${(1 - enter) * width - exit * width}px)`;
      filter = `blur(${Math.max(index > 0 && enter < 1 ? blurIn : 0, blurOut)}px)`;
      break;
    }
    case "zoom":
      opacity = enter * (1 - exit);
      transform = `scale(${(1.25 - 0.25 * enter) * (1 + 0.5 * exit)})`;
      break;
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
      <DepthPhoto src={shot.src} depthSrc={shot.depthSrc} camera={camera} look={props.look} grain={props.grain} />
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
      {props.sfx && props.transition === "whip" &&
        shots.slice(1).map((s, i) => (
          <Sequence key={`sfx${i}`} from={Math.max(0, s.startFrame - 4)} durationInFrames={fps} name="Whoosh">
            <Audio src={staticFile("sfx/whoosh.wav")} volume={0.5} />
          </Sequence>
        ))}
    </AbsoluteFill>
  );
};
