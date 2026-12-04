import React from "react";
import { AbsoluteFill, random, useCurrentFrame, useVideoConfig } from "remotion";
import type { Theme } from "../themes";

/**
 * Layered, living background: a moving colour mesh (glow) or light beams (rays) or a flat colour (plain),
 * then a drifting dot grid, slowly floating outline shapes, film grain and a vignette.
 * Every layer moves slowly, so the frame never looks like a still slide, but nothing competes with the text.
 */
export const Backdrop: React.FC<{ theme: Theme }> = ({ theme }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const t = frame / 30;
  const light = theme.light ?? theme.name === "minimal";
  const mode = theme.backdrop ?? "glow";

  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <AbsoluteFill
        style={{ background: mode === "plain" ? theme.bg : `linear-gradient(170deg, ${theme.bg} 0%, ${theme.bg2} 60%, ${theme.bg} 100%)` }}
      />
      {mode === "rays" ? <Rays theme={theme} light={light} t={t} width={width} height={height} /> : null}
      {mode === "glow" ? <Mesh theme={theme} light={light} t={t} width={width} height={height} /> : null}
      <DotGrid theme={theme} light={light} t={t} />
      <Floaters theme={theme} light={light} frame={frame} width={width} height={height} />
      <Grain light={light} frame={frame} />
      <AbsoluteFill
        style={{
          background: light
            ? "radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0,0,0,0.06) 100%)"
            : "radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(0,0,0,0.55) 100%)",
        }}
      />
    </AbsoluteFill>
  );
};

type LayerProps = { theme: Theme; light: boolean; t: number; width: number; height: number };

/** Three large colour pools that drift and breathe: a slow "mesh gradient". */
const Mesh: React.FC<LayerProps> = ({ theme, light, t, width, height }) => {
  const pools = [
    { c: theme.accent, s: 1500, x: 0.15, y: 0.2, sp: 0.11, amp: 0.14 },
    { c: theme.accent2, s: 1300, x: 0.9, y: 0.75, sp: 0.09, amp: 0.12 },
    { c: theme.accent, s: 900, x: 0.75, y: 0.15, sp: 0.13, amp: 0.1 },
  ];
  const strength = light ? 0.16 : theme.name === "bold" ? 0.2 : 0.38;
  return (
    <>
      {pools.map((p, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: (p.x + Math.sin(t * p.sp + i * 2) * p.amp) * width - p.s / 2,
            top: (p.y + Math.cos(t * p.sp * 0.8 + i) * p.amp * 0.7) * height - p.s / 2,
            width: p.s,
            height: p.s,
            borderRadius: "50%",
            background: `radial-gradient(circle, ${p.c} 0%, transparent 62%)`,
            opacity: strength * (0.8 + 0.2 * Math.sin(t * 0.4 + i * 1.3)),
            filter: "blur(50px)",
          }}
        />
      ))}
    </>
  );
};

/** Wide soft beams falling diagonally, drifting slowly (studio light through blinds). */
const Rays: React.FC<LayerProps> = ({ theme, light, t, width, height }) => {
  const beams = [0, 1, 2, 3, 4, 5];
  return (
    <>
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${theme.accent} 0%, ${theme.bg2} 55%, ${theme.bg} 100%)`, opacity: light ? 0.25 : 0.55 }} />
      <AbsoluteFill style={{ background: theme.bg, opacity: 0.35 }} />
      {beams.map((i) => {
        const x = ((i / beams.length) * 1.5 - 0.25 + Math.sin(t * 0.08 + i) * 0.03 + t * 0.006) % 1.4;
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
    </>
  );
};

/** A fine dot grid that pans slowly, strongest in the middle of the frame. */
const DotGrid: React.FC<{ theme: Theme; light: boolean; t: number }> = ({ theme, light, t }) => {
  const dot = light ? "rgba(0,0,0,0.13)" : "rgba(255,255,255,0.11)";
  const mask = "radial-gradient(ellipse 70% 55% at 50% 45%, #000 30%, transparent 100%)";
  return (
    <AbsoluteFill
      style={{
        backgroundImage: `radial-gradient(${dot} 2px, transparent 2.5px)`,
        backgroundSize: "54px 54px",
        backgroundPosition: `${(t * 6) % 54}px ${(t * 10) % 54}px`,
        WebkitMaskImage: mask,
        maskImage: mask,
        opacity: theme.name === "bold" ? 0.8 : 1,
      }}
    />
  );
};

const SHAPES = ["ring", "plus", "square", "ring", "dot", "plus", "square", "ring"] as const;

/** Outline shapes floating up slowly and turning: depth without distraction. */
const Floaters: React.FC<{ theme: Theme; light: boolean; frame: number; width: number; height: number }> = ({ theme, light, frame, width, height }) => (
  <>
    {SHAPES.map((kind, i) => {
      const size = 26 + random(`s${i}`) * 46;
      const speed = 0.6 + random(`v${i}`) * 0.9; // px per frame
      const span = height + 300;
      const y = height + 150 - ((random(`y${i}`) * span + frame * speed) % span);
      const x = (0.06 + 0.88 * random(`x${i}`)) * width + Math.sin(frame / 50 + i) * 30;
      const color = i % 2 ? theme.accent : theme.accent2;
      const style: React.CSSProperties = {
        position: "absolute",
        left: x,
        top: y,
        width: size,
        height: size,
        transform: `rotate(${frame * (0.4 + random(`r${i}`)) * (i % 2 ? 1 : -1)}deg)`,
        opacity: (light ? 0.35 : 0.3) * (0.5 + 0.5 * random(`o${i}`)),
      };
      if (kind === "ring") return <div key={i} style={{ ...style, borderRadius: "50%", border: `3px solid ${color}` }} />;
      if (kind === "square") return <div key={i} style={{ ...style, borderRadius: 8, border: `3px solid ${color}` }} />;
      if (kind === "dot") return <div key={i} style={{ ...style, width: size * 0.4, height: size * 0.4, borderRadius: "50%", background: color }} />;
      return (
        <div key={i} style={style}>
          <div style={{ position: "absolute", left: "44%", top: 0, width: "12%", height: "100%", borderRadius: 3, background: color }} />
          <div style={{ position: "absolute", top: "44%", left: 0, height: "12%", width: "100%", borderRadius: 3, background: color }} />
        </div>
      );
    })}
  </>
);

/** Animated film grain: takes the "computer flat" look off gradients. */
const Grain: React.FC<{ light: boolean; frame: number }> = ({ light, frame }) => (
  <AbsoluteFill style={{ opacity: light ? 0.06 : 0.09, mixBlendMode: light ? "multiply" : "overlay", pointerEvents: "none" }}>
    <svg width="100%" height="100%">
      <filter id="grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={frame % 6} stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter="url(#grain)" />
    </svg>
  </AbsoluteFill>
);
