import type React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";

export const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Frames the outgoing scene overlaps the next one (soft crossfade). */
export const TRANSITION = 12;

/** One smooth ease for everything: fast start, long gentle settle, no overshoot. */
export const EASE = Easing.bezier(0.22, 1, 0.36, 1);

/** 0→1 over `length` frames starting `delay` frames into the scene. */
export const useReveal = (delay = 0, length = 18, easing = EASE) => {
  const frame = useCurrentFrame();
  return interpolate(frame, [delay, delay + length], [0, 1], { ...CLAMP, easing });
};

/** Standard entrance style: fade in while rising a little. */
export const riseStyle = (p: number, distance = 28): React.CSSProperties => ({
  opacity: p,
  transform: `translateY(${(1 - p) * distance}px)`,
});

export const decimalsOf = (v: number) => {
  if (Number.isInteger(v)) return 0;
  const s = Math.abs(v).toString();
  const dot = s.indexOf(".");
  return dot === -1 ? 0 : Math.min(2, s.length - dot - 1);
};

/** Formats a number for display; large plain numbers become compact (1,6 M / 1.6B). */
export const formatValue = (v: number, locale: string, decimals: number, hasUnit: boolean) => {
  if (!hasUnit && Math.abs(v) >= 10000) {
    return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(v);
  }
  return new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(v);
};

export const fitFont = (text: string, base: number, min: number, perChar: number, start = 12) =>
  Math.max(min, base - Math.max(0, text.length - start) * perChar);
