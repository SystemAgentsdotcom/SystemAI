import React from "react";
import { AbsoluteFill, Audio, Sequence } from "remotion";
import { Captions } from "../components/Captions";
import { getTheme } from "../themes";
import { AccentRow } from "./Accents";
import { Backdrop } from "./Backdrop";
import { FxProvider, TransitionOverlay } from "./fx";
import { SceneSwitch } from "./Scenes";
import { SceneFrame } from "./Transitions";
import type { MotionProps, MotionScene } from "./types";
import { TRANSITION } from "./util";

/** Scene types whose content leaves room below it for the accent row. */
const ROOM_FOR_ACCENTS: MotionScene["type"][] = ["hook", "kinetic", "quote", "outro", "icon", "stat", "donut"];

export const MotionVideo: React.FC<MotionProps> = ({ template, energy, locale, audioSrc, showCaptions, scenes, words, durationInFrames }) => {
  const theme = getTheme(template);
  return (
    <FxProvider energy={energy ?? "dynamic"}>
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

      {/* Full-frame transition effects (colour wipes, flashes, glitches, light leaks) around each scene change. */}
      {scenes.map((scene, i) =>
        i === 0 ? null : (
          <Sequence key={`t${i}`} from={Math.max(0, scene.startFrame - 10)} durationInFrames={26} name={`transition ${i + 1}`}>
            <TransitionOverlay kind={scene.motion} theme={theme} offset={Math.min(10, scene.startFrame)} />
          </Sequence>
        ),
      )}

      {/* Accents pop in on their trigger words (global frames). */}
      {scenes.map((scene, i) =>
        scene.accents?.length && ROOM_FOR_ACCENTS.includes(scene.type) ? (
          <AccentRow key={`a${i}`} accents={scene.accents} theme={theme} top={1340} endFrame={scene.startFrame + scene.durationInFrames} />
        ) : null,
      )}

      {showCaptions ? <Captions words={words} theme={theme} /> : null}
      {audioSrc ? <Audio src={audioSrc} /> : null}
    </AbsoluteFill>
    </FxProvider>
  );
};
