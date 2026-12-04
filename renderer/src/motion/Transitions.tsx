import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import type { Motion } from "./types";
import { CLAMP, EASE, TRANSITION } from "./util";

/** Entrance style per motion name; p = 0 → 1. All share one smooth ease, so they stay calm. */
export const entranceStyle = (motion: Motion | undefined, p: number): React.CSSProperties => {
  const q = 1 - p;
  switch (motion) {
    case "slide":
      return { opacity: p, transform: `translateX(${q * 90}px)` };
    case "zoom":
      return { opacity: p, transform: `scale(${0.9 + 0.1 * p})` };
    case "reveal":
      return { opacity: Math.min(1, p * 2), clipPath: `inset(0 0 ${q * 100}% 0)` };
    case "blur":
      return { opacity: p, filter: q > 0.01 ? `blur(${q * 16}px)` : undefined, transform: `scale(${1.04 - 0.04 * p})` };
    default: // rise
      return { opacity: p, transform: `translateY(${q * 28}px)` };
  }
};

/**
 * Scene wrapper: entrance in the scene's motion style, a barely-noticeable push-in while on
 * screen, and a gentle fade/lift out that crossfades with the next scene.
 */
export const SceneFrame: React.FC<{ dur: number; isFirst: boolean; isLast: boolean; motion?: Motion; children: React.ReactNode }> = ({
  dur, isFirst, isLast, motion, children,
}) => {
  const frame = useCurrentFrame();
  const enter = isFirst ? 1 : interpolate(frame, [0, TRANSITION + 6], [0, 1], { ...CLAMP, easing: EASE });
  const exit = isLast ? 0 : interpolate(frame, [dur - 2, dur + TRANSITION - 2], [0, 1], { ...CLAMP, easing: Easing.inOut(Easing.quad) });
  // A slow camera push while on screen, then a "zoom-through" exit: the scene grows and blurs away
  // while the next one settles in from slightly smaller.
  const push = interpolate(frame, [0, dur + TRANSITION], [1, 1.035], CLAMP);
  const inScale = isFirst ? 1 : interpolate(enter, [0, 1], [0.94, 1]);
  const inStyle = entranceStyle(motion, enter);
  const blur = exit > 0.01 ? exit * 14 : enter < 0.99 ? (1 - enter) * 10 : 0;
  return (
    <AbsoluteFill style={{
      opacity: 1 - exit,
      transform: `scale(${push * inScale * (1 + exit * 0.12)})`,
      filter: blur > 0.2 ? `blur(${blur}px)` : undefined,
    }}>
      <AbsoluteFill style={inStyle}>
        <AbsoluteFill style={{ padding: "190px 70px 420px", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center" }}>
          {children}
        </AbsoluteFill>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
