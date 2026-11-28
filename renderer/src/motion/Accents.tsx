import React from "react";
import { Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import type { Theme } from "../themes";
import { DrawIcon } from "./icons";
import type { Accent } from "./types";
import { CLAMP, EASE } from "./util";

/** Sound effects synthesised by scripts/make_sfx.py (renderer/public/sfx). */
export const SFX = {
  whoosh: "sfx/whoosh.wav",
  swish: "sfx/swish.wav",
  pop: "sfx/pop.wav",
  tick: "sfx/tick.wav",
} as const;

/** One sound effect starting at a global frame. */
export const Sfx: React.FC<{ at: number; sound: keyof typeof SFX; volume: number }> = ({ at, sound, volume }) => (
  <Sequence from={Math.max(0, Math.round(at))} durationInFrames={30} name={`sfx ${sound}`} layout="none">
    <Audio src={staticFile(SFX[sound])} volume={volume} />
  </Sequence>
);

const lum = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

/** A colour that reads on a white chip: the accent, unless it is too light. */
export const inkOnWhite = (theme: Theme) => (lum(theme.accent) < 0.6 ? theme.accent : lum(theme.bg) < 0.6 ? theme.bg : "#14141a");

/**
 * A row of accents (icon chips, word stickers, number badges). Each one pops in on its own frame
 * (the frame its trigger word is spoken) and they all fade out before `endFrame`.
 * All slots are laid out from the start, so nothing jumps when a new accent appears.
 */
export const AccentRow: React.FC<{ accents: Accent[]; theme: Theme; top: number; endFrame: number }> = ({ accents, theme, top, endFrame }) => {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [endFrame - 8, endFrame], [1, 0], CLAMP);
  const ink = inkOnWhite(theme);
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top, display: "flex", justifyContent: "center", alignItems: "center", gap: 26, opacity: out }}>
      {accents.map((a, i) => {
        const at = a.frame ?? 0;
        const p = interpolate(frame, [at, at + 12], [0, 1], { ...CLAMP, easing: EASE });
        const draw = interpolate(frame, [at + 3, at + 26], [0, 1], { ...CLAMP, easing: EASE });
        const common: React.CSSProperties = {
          opacity: p,
          transform: `translateY(${(1 - p) * 26}px) scale(${0.8 + 0.2 * p})`,
          boxShadow: "0 18px 44px rgba(0,0,0,0.28)",
          background: "rgba(255,255,255,0.97)",
        };
        if (a.kind === "icon") {
          return (
            <div key={i} style={{ ...common, width: 132, height: 132, borderRadius: 34, display: "grid", placeItems: "center" }}>
              <DrawIcon name={a.text} size={76} color={ink} progress={draw} strokeWidth={1.9} />
            </div>
          );
        }
        const serif = a.kind === "word" && Boolean(theme.emphasisFont);
        return (
          <div
            key={i}
            style={{
              ...common,
              borderRadius: 999,
              padding: a.kind === "number" ? "18px 40px" : "16px 38px",
              fontFamily: serif ? theme.emphasisFont : theme.titleFont,
              fontStyle: serif ? "italic" : "normal",
              fontWeight: serif ? 400 : 800,
              fontSize: a.kind === "number" ? 72 : serif ? 70 : 58,
              color: a.kind === "number" ? ink : "#14141a",
              letterSpacing: serif ? 0 : -1,
              lineHeight: 1.05,
              whiteSpace: "nowrap",
            }}
          >
            {a.text}
          </div>
        );
      })}
    </div>
  );
};
