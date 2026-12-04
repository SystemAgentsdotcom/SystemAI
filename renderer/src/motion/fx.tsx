import React, { createContext, useContext } from "react";
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame } from "remotion";
import type { Theme } from "../themes";
import type { Energy } from "./types";
import { CLAMP } from "./util";

/*
 * After-Effects-style building blocks, all scaled by the video's energy:
 *   calm    = smooth and quiet (no shake, no flashes, few particles)
 *   dynamic = punchy explainer (impact bursts, light leaks, a little 3D camera)
 *   hype    = ad / promo energy (camera shake, more particles, glitch accents)
 */

export type FxLevel = {
  energy: Energy;
  /** Multiplies distances, overshoot and speeds. */
  amp: number;
  /** Camera shake on impacts, 0 = none. */
  shake: number;
  /** Particles per burst. */
  particles: number;
  /** Light leaks sweep across scene changes. */
  leaks: boolean;
  /** Degrees of slow 3D camera drift. */
  tilt: number;
};

const LEVELS: Record<Energy, FxLevel> = {
  calm: { energy: "calm", amp: 0.7, shake: 0, particles: 0, leaks: false, tilt: 0 },
  dynamic: { energy: "dynamic", amp: 1, shake: 0.35, particles: 14, leaks: true, tilt: 2.5 },
  hype: { energy: "hype", amp: 1.35, shake: 1, particles: 26, leaks: true, tilt: 4 },
};

export const levelOf = (energy: Energy | undefined): FxLevel => LEVELS[energy ?? "calm"] ?? LEVELS.calm;

const FxContext = createContext<FxLevel>(LEVELS.calm);
export const FxProvider: React.FC<{ energy?: Energy; children: React.ReactNode }> = ({ energy, children }) => (
  <FxContext.Provider value={levelOf(energy)}>{children}</FxContext.Provider>
);
export const useFx = () => useContext(FxContext);

/** Decaying random offset after an impact at frame `at` (camera shake). */
export const shakeAt = (frame: number, at: number, strength: number, seed: string) => {
  const t = frame - at;
  if (strength <= 0 || t < 0 || t > 14) return { x: 0, y: 0, r: 0 };
  const decay = (1 - t / 14) ** 2 * strength;
  return {
    x: (random(`${seed}x${frame}`) - 0.5) * 34 * decay,
    y: (random(`${seed}y${frame}`) - 0.5) * 34 * decay,
    r: (random(`${seed}r${frame}`) - 0.5) * 2.2 * decay,
  };
};

/**
 * Impact burst at frame `at` (local frame of the scene): a shockwave ring, radiating speed lines and
 * particles flying out. Centered on its parent (put it in a relatively positioned box).
 */
export const Burst: React.FC<{ at: number; theme: Theme; radius?: number; seed?: string }> = ({ at, theme, radius = 300, seed = "b" }) => {
  const frame = useCurrentFrame();
  const fx = useFx();
  const t = frame - at;
  if (t < 0 || t > 40) return null;
  const ring = interpolate(t, [0, 22], [0, 1], { ...CLAMP, easing: Easing.out(Easing.cubic) });
  const lines = fx.energy === "calm" ? 0 : 12;
  const lineP = interpolate(t, [0, 14], [0, 1], { ...CLAMP, easing: Easing.out(Easing.quad) });
  return (
    <div style={{ position: "absolute", left: "50%", top: "50%", width: 0, height: 0, pointerEvents: "none", zIndex: 0 }}>
      <div style={{
        position: "absolute", left: -radius, top: -radius, width: radius * 2, height: radius * 2, borderRadius: "50%",
        border: `${Math.max(1, 10 * (1 - ring))}px solid ${theme.accent2}`, transform: `scale(${0.4 + ring * 0.9 * fx.amp})`, opacity: (1 - ring) * 0.9,
      }} />
      {Array.from({ length: lines }).map((_, i) => {
        const a = (i / lines) * 360 + random(`${seed}a${i}`) * 12;
        const len = 60 + random(`${seed}l${i}`) * 70;
        const dist = radius * (0.75 + lineP * 0.55 * fx.amp);
        return (
          <div key={`l${i}`} style={{
            position: "absolute", left: 0, top: -4, width: len * (1 - lineP * 0.6), height: 8, borderRadius: 4,
            background: i % 2 ? theme.accent : theme.accent2, opacity: 1 - lineP,
            transform: `rotate(${a}deg) translateX(${dist}px)`, transformOrigin: "0 50%",
          }} />
        );
      })}
      {Array.from({ length: fx.particles }).map((_, i) => {
        const a = random(`${seed}pa${i}`) * Math.PI * 2;
        const speed = (6 + random(`${seed}ps${i}`) * 14) * fx.amp;
        const x = Math.cos(a) * speed * t * (1 - t / 90);
        const y = Math.sin(a) * speed * t * (1 - t / 90) + 0.35 * t * t * 0.5; // a little gravity
        const s = 6 + random(`${seed}pz${i}`) * 14;
        return (
          <div key={`p${i}`} style={{
            position: "absolute", left: x - s / 2, top: y - s / 2, width: s, height: s,
            borderRadius: i % 3 === 0 ? 2 : "50%", background: i % 2 ? theme.accent : theme.accent2,
            opacity: interpolate(t, [0, 30, 40], [1, 0.8, 0], CLAMP), transform: `rotate(${t * 12}deg)`,
          }} />
        );
      })}
    </div>
  );
};

/** Full-frame transition overlay shown around a scene change at local frame 0 (frames -10…+14). */
export const TransitionOverlay: React.FC<{ kind: string | undefined; theme: Theme; offset?: number }> = ({ kind, theme, offset = 0 }) => {
  const frame = useCurrentFrame();
  const fx = useFx();
  const t = frame - offset; // 0 = the moment the scene starts
  const leak = fx.leaks ? <LightLeak t={t} theme={theme} /> : null;
  if (kind === "wipe") {
    // A diagonal colour panel sweeps across, uncovering the new scene.
    const p = interpolate(t, [-2, 12], [0, 1], { ...CLAMP, easing: Easing.inOut(Easing.cubic) });
    if (p <= 0 || p >= 1) return leak;
    return (
      <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
        {[theme.accent2, theme.accent].map((c, i) => (
          <div key={i} style={{
            position: "absolute", top: -400, bottom: -400, width: 900, background: c,
            left: interpolate(p, [0, 1], [-1300 + i * 160, 1500 + i * 160]), transform: "skewX(-18deg)",
          }} />
        ))}
        {leak}
      </AbsoluteFill>
    );
  }
  if (kind === "flash") {
    const o = interpolate(t, [0, 2, 10], [0, 0.7, 0], CLAMP);
    return (
      <AbsoluteFill style={{ pointerEvents: "none" }}>
        <AbsoluteFill style={{ background: theme.light ? "#FFFFFF" : `radial-gradient(circle at 50% 45%, #FFFFFF, ${theme.accent2})`, opacity: o }} />
        {leak}
      </AbsoluteFill>
    );
  }
  if (kind === "glitch") {
    if (t < 0 || t > 9) return leak;
    return (
      <AbsoluteFill style={{ pointerEvents: "none" }}>
        {Array.from({ length: 7 }).map((_, i) => {
          const y = random(`gy${i}${t}`) * 1920;
          const h = 20 + random(`gh${i}${t}`) * 90;
          return <div key={i} style={{ position: "absolute", left: 0, right: 0, top: y, height: h, background: i % 2 ? theme.accent : theme.accent2, opacity: 0.55, transform: `translateX(${(random(`gx${i}${t}`) - 0.5) * 300}px)`, mixBlendMode: "screen" }} />;
        })}
        <AbsoluteFill style={{ backgroundImage: "repeating-linear-gradient(0deg, rgba(0,0,0,0.25) 0 2px, transparent 2px 6px)", opacity: 0.6 }} />
        {leak}
      </AbsoluteFill>
    );
  }
  return leak;
};

/** A warm, soft light that sweeps across the frame during a scene change. */
const LightLeak: React.FC<{ t: number; theme: Theme }> = ({ t, theme }) => {
  const p = interpolate(t, [-8, 16], [0, 1], CLAMP);
  if (p <= 0 || p >= 1) return null;
  const o = Math.sin(p * Math.PI) * (theme.light ? 0.35 : 0.55);
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: theme.light ? "multiply" : "screen", opacity: o }}>
      <div style={{
        position: "absolute", width: 1400, height: 1400, borderRadius: "50%", left: -700 + p * 1500, top: 200 + p * 500,
        background: `radial-gradient(circle, ${theme.accent2} 0%, ${theme.accent}88 35%, transparent 70%)`, filter: "blur(60px)",
      }} />
      <div style={{
        position: "absolute", width: 900, height: 900, borderRadius: "50%", left: 900 - p * 1100, top: -300 + p * 400,
        background: "radial-gradient(circle, #FFB36B 0%, #FF5E8A55 40%, transparent 70%)", filter: "blur(70px)",
      }} />
    </AbsoluteFill>
  );
};
