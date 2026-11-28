import React from "react";
import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { Captions } from "../components/Captions";
import { getTheme, themeFromStyle } from "../themes";
import { AccentRow, Sfx } from "./Accents";
import { Backdrop } from "./Backdrop";
import { SceneSwitch } from "./Scenes";
import { SceneFrame } from "./Transitions";
import type { MotionProps, MotionScene } from "./types";
import { TRANSITION } from "./util";

const ProgressBar: React.FC<{ color: string }> = ({ color }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  return (
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 5, background: "rgba(127,127,127,0.15)" }}>
      <div style={{ width: `${(frame / durationInFrames) * 100}%`, height: "100%", background: color }} />
    </div>
  );
};

/** Scene types whose content leaves room below it for the accent row. */
const ROOM_FOR_ACCENTS: MotionScene["type"][] = ["hook", "kinetic", "quote", "outro", "icon", "stat", "donut"];

export const MotionVideo: React.FC<MotionProps> = ({ template, style, locale, audioSrc, showCaptions, sfx = true, scenes, words, durationInFrames }) => {
  const theme = style ? themeFromStyle(style) : getTheme(template);
  return (
    <AbsoluteFill style={{ backgroundColor: theme.bg, fontFamily: theme.bodyFont }}>
      <Backdrop theme={theme} />
      {scenes.map((scene, i) => {
        const isLast = i === scenes.length - 1;
        const remaining = durationInFrames - scene.startFrame;
        const length = Math.max(1, Math.min(isLast ? remaining : scene.durationInFrames + TRANSITION, remaining));
        const cue = Math.max(0, (scene.cueFrame ?? scene.startFrame) - scene.startFrame);
        return (
          <Sequence key={i} from={scene.startFrame} durationInFrames={length} name={`${i + 1}. ${scene.type}`}>
            <SceneFrame dur={scene.durationInFrames} isFirst={i === 0} isLast={isLast} motion={scene.motion}>
              <SceneSwitch scene={scene} theme={theme} locale={locale} dur={scene.durationInFrames} cue={cue} />
            </SceneFrame>
          </Sequence>
        );
      })}

      {/* Accents pop in on their trigger words (global frames). */}
      {scenes.map((scene, i) =>
        scene.accents?.length && ROOM_FOR_ACCENTS.includes(scene.type) ? (
          <AccentRow key={`a${i}`} accents={scene.accents} theme={theme} top={1340} endFrame={scene.startFrame + scene.durationInFrames} />
        ) : null,
      )}

      {sfx &&
        scenes.map((scene, i) => (
          <React.Fragment key={`s${i}`}>
            {i > 0 && <Sfx at={scene.startFrame - 6} sound="whoosh" volume={0.16} />}
            {(scene.type === "stat" || scene.type === "donut") && scene.cueFrame !== undefined && scene.cueFrame > scene.startFrame + 4 && (
              <Sfx at={scene.cueFrame} sound="tick" volume={0.25} />
            )}
            {ROOM_FOR_ACCENTS.includes(scene.type) && scene.accents?.map((a, j) => <Sfx key={j} at={a.frame ?? scene.startFrame} sound="pop" volume={0.3} />)}
          </React.Fragment>
        ))}

      {showCaptions ? <Captions words={words} theme={theme} /> : null}
      <ProgressBar color={theme.accent} />
      {audioSrc ? <Audio src={audioSrc} /> : null}
    </AbsoluteFill>
  );
};
