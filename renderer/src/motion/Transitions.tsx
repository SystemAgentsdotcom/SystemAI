import React from "react";
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame } from "remotion";
import { shakeAt, useFx } from "./fx";
import type { Motion } from "./types";
import { CLAMP, EASE, TRANSITION } from "./util";

/** Entrance style per motion name; p = 0 → 1. */
export const entranceStyle = (motion: Motion | undefined, p: number, frame = 0): React.CSSProperties => {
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
    case "whip":
      // A fast whip pan from the right: big move, strong motion blur, slight skew.
      return { opacity: Math.min(1, p * 3), transform: `translateX(${q * 700}px) skewX(${-q * 12}deg)`, filter: q > 0.02 ? `blur(${q * 24}px)` : undefined };
    case "iris":
      return { clipPath: `circle(${p * 120}% at 50% 42%)` };
    case "flash":
      return { opacity: Math.min(1, p * 2), transform: `scale(${1.18 - 0.18 * p})` };
    case "glitch": {
      const jitter = q > 0.05 ? (random(`gl${frame}`) - 0.5) * 60 * q : 0;
      return { opacity: Math.min(1, p * 2.5), transform: `translateX(${jitter}px) skewX(${jitter * 0.1}deg)`, filter: q > 0.05 ? `hue-rotate(${q * 90}deg)` : undefined };
    }
    case "wipe":
      return { opacity: p > 0.3 ? 1 : 0 };
    default: // rise
      return { opacity: p, transform: `translateY(${q * 28}px)` };
  }
};

/** Motions that hit hard: they get a camera shake (dynamic / hype energy). */
const IMPACT: (Motion | undefined)[] = ["whip", "flash", "glitch", "wipe"];

/**
 * Scene wrapper: entrance in the scene's motion style, a slow camera push (with a little 3D drift at
 * higher energy), a shake on hard cuts, and a "zoom-through" exit that blurs into the next scene.
 */
export const SceneFrame: React.FC<{ dur: number; isFirst: boolean; isLast: boolean; motion?: Motion; children: React.ReactNode }> = ({
  dur, isFirst, isLast, motion, children,
}) => {
  const frame = useCurrentFrame();
  const fx = useFx();
  const fast = motion === "whip" || motion === "flash" || motion === "glitch";
  const enterLen = fast ? 10 : TRANSITION + 6;
  const enter = isFirst ? 1 : interpolate(frame, [0, enterLen], [0, 1], { ...CLAMP, easing: fast ? Easing.out(Easing.exp) : EASE });
  const exit = isLast ? 0 : interpolate(frame, [dur - 2, dur + TRANSITION - 2], [0, 1], { ...CLAMP, easing: Easing.inOut(Easing.quad) });
  const push = interpolate(frame, [0, dur + TRANSITION], [1, 1 + 0.035 * fx.amp], CLAMP);
  const inScale = isFirst || fast || motion === "iris" ? 1 : interpolate(enter, [0, 1], [0.94, 1]);
  const inStyle = entranceStyle(motion, enter, frame);
  const blur = exit > 0.01 ? exit * 14 : !fast && enter < 0.99 ? (1 - enter) * 10 : 0;
  const shake = IMPACT.includes(motion) && !isFirst ? shakeAt(frame, fast ? 6 : 10, fx.shake, `s${dur}`) : { x: 0, y: 0, r: 0 };
  // Slow camera drift: the content floats a little, like a handheld virtual camera. 2D only: headless Chrome
  // can draw 3D transforms combined with blur as a doubled image.
  const dx = Math.sin(frame / 45) * fx.tilt * 5;
  const dy = Math.cos(frame / 55) * fx.tilt * 4;
  const dr = Math.sin(frame / 60) * fx.tilt * 0.12;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{
        opacity: 1 - exit,
        transform: `translate(${shake.x + dx}px, ${shake.y + dy}px) rotate(${shake.r + dr}deg) scale(${push * inScale * (1 + exit * 0.12)})`,
        filter: blur > 0.2 ? `blur(${blur}px)` : undefined,
      }}>
        <AbsoluteFill style={inStyle}>
          <AbsoluteFill style={{ padding: "190px 70px 420px", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center" }}>
            {children}
          </AbsoluteFill>
        </AbsoluteFill>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
