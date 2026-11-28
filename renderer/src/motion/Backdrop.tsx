import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import type { Theme } from "../themes";

/** Calm background. glow: two slowly drifting light pools; rays: soft diagonal light beams; plain: flat. */
export const Backdrop: React.FC<{ theme: Theme }> = ({ theme }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const t = frame / 30;
  const light = theme.light ?? theme.name === "minimal";
  const mode = theme.backdrop ?? "glow";
  const base = (
    <AbsoluteFill style={{ background: mode === "plain" ? theme.bg : `linear-gradient(170deg, ${theme.bg} 0%, ${theme.bg2} 60%, ${theme.bg} 100%)` }} />
  );

  if (mode === "rays") {
    // Wide soft beams falling diagonally, drifting very slowly (like studio light through blinds).
    const beams = [0, 1, 2, 3, 4, 5];
    return (
      <AbsoluteFill style={{ overflow: "hidden" }}>
        <AbsoluteFill style={{ background: `linear-gradient(180deg, ${theme.accent} 0%, ${theme.bg2} 55%, ${theme.bg} 100%)`, opacity: light ? 0.25 : 0.55 }} />
        <AbsoluteFill style={{ background: theme.bg, opacity: 0.35 }} />
        {beams.map((i) => {
          const x = ((i / beams.length) * 1.5 - 0.25 + Math.sin(t * 0.08 + i) * 0.03 + t * 0.004) % 1.4;
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: x * width - 200,
                top: -height * 0.2,
                width: 90 + (i % 3) * 70,
                height: height * 1.5,
                background: `linear-gradient(180deg, rgba(255,255,255,${light ? 0.35 : 0.22}) 0%, rgba(255,255,255,0) 75%)`,
                transform: "rotate(18deg)",
                transformOrigin: "top left",
                filter: "blur(28px)",
                opacity: 0.6 + 0.4 * Math.sin(t * 0.3 + i * 1.7),
              }}
            />
          );
        })}
      </AbsoluteFill>
    );
  }

  if (mode === "plain") return base;

  const pools = [
    { c: theme.accent, s: 1300, x: 0.2, y: 0.22, sp: 0.05 },
    { c: theme.accent2, s: 1100, x: 0.85, y: 0.78, sp: 0.04 },
  ];
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {base}
      {pools.map((p, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: (p.x + Math.sin(t * p.sp + i * 2) * 0.06) * width - p.s / 2,
            top: (p.y + Math.cos(t * p.sp + i) * 0.04) * height - p.s / 2,
            width: p.s,
            height: p.s,
            borderRadius: "50%",
            background: `radial-gradient(circle, ${p.c} 0%, transparent 65%)`,
            opacity: light ? 0.12 : theme.name === "bold" ? 0.14 : 0.28,
            filter: "blur(40px)",
          }}
        />
      ))}
    </AbsoluteFill>
  );
};
