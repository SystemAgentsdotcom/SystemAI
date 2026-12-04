import React from "react";
import { Easing, interpolate, random, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Theme } from "../themes";
import { lum } from "./Accents";
import { DrawIcon } from "./icons";
import { Burst, useFx } from "./fx";
import type { MotionScene, TextFx } from "./types";
import { CLAMP, EASE, decimalsOf, fitFont, formatValue, riseStyle, useReveal } from "./util";

/*
 * Motion language: words pop in with a small spring, the key word gets a highlight that sweeps in,
 * data sits on glowing glass cards and animates once (bars grow, lines draw, numbers count), and a
 * giant faint number or word drifts behind each scene for depth. Then everything holds still enough
 * to read.
 */

type SceneProps = { scene: MotionScene; theme: Theme; locale: string; dur: number; cue?: number };

const W = 940; // content width

// ---------- shared pieces ----------

const isLight = (theme: Theme) => Boolean(theme.light);
/** Text colour that reads on the accent colour. */
const onAccent = (theme: Theme) => (lum(theme.accent) > 0.55 ? "#111111" : "#FFFFFF");
const glow = (theme: Theme, strength = 1) =>
  isLight(theme) ? `0 24px 60px rgba(0,0,0,${0.12 * strength})` : `0 0 ${50 * strength}px ${theme.accent}55, 0 30px 80px rgba(0,0,0,0.45)`;

/** 0→1 spring that overshoots a little (a lively pop), starting `delay` frames into the scene. */
const usePop = (delay: number, damping = 13) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config: { damping, mass: 0.7, stiffness: 140 } });
};

/** Words animate in one after another in the scene's text style; the emphasis word gets a highlight that sweeps in. */
const Words: React.FC<{
  text: string;
  theme: Theme;
  size: number;
  delay?: number;
  stagger?: number;
  emphasis?: string;
  align?: "center" | "left";
  weight?: number;
  color?: string;
  upper?: boolean;
  fx?: TextFx;
}> = ({ text, theme, size, delay = 0, stagger = 2, emphasis, align = "center", weight, color, upper, fx = "pop" }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const level = useFx();
  const words = ((upper ?? theme.titleUpper) ? text.toUpperCase() : text).split(/\s+/).filter(Boolean);
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const emph = norm(emphasis || "");
  // Typewriter: one character per frame (two at high energy), counted across the whole line.
  const typeSpeed = level.energy === "hype" ? 2 : 1.2;
  const starts: number[] = [];
  const typedTotal = words.reduce((n, w, i) => ((starts[i] = n), n + w.length + 1), 0) - 1;
  const step = fx === "slam" ? Math.max(stagger, 4) : fx === "letters" || fx === "wave" ? Math.max(stagger, 3) : stagger;
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: align === "center" ? "center" : "flex-start",
        columnGap: size * 0.26,
        rowGap: size * 0.1,
        fontFamily: theme.titleFont,
        fontWeight: weight ?? theme.titleWeight,
        fontSize: size,
        lineHeight: 1.05,
        letterSpacing: theme.titleUpper ? 0 : -size * 0.025,
        textAlign: align,
      }}
    >
      {words.map((w, i) => {
        const d = fx === "type" ? delay + starts[i] / typeSpeed : delay + i * step;
        const isEmph = emph !== "" && norm(w) === emph;
        const serif = isEmph && theme.emphasisFont;
        const landed = fx === "type" ? d + w.length / typeSpeed : d + (fx === "letters" || fx === "wave" ? w.length + 6 : 6);
        const sweep = isEmph ? interpolate(frame, [landed, landed + 14], [0, 1], { ...CLAMP, easing: EASE }) : 0;

        // Whole-word motion.
        let wordStyle: React.CSSProperties = {};
        if (fx === "pop") {
          const p = spring({ frame: frame - d, fps, config: { damping: 12, mass: 0.6, stiffness: 150 } });
          wordStyle = { opacity: Math.min(1, p * 1.6), transform: `translateY(${(1 - p) * size * 0.45 * level.amp}px) scale(${0.75 + 0.25 * p})`, filter: p < 0.6 ? `blur(${(0.6 - p) * 14}px)` : undefined };
        } else if (fx === "slam") {
          const p = spring({ frame: frame - d, fps, config: { damping: 10, mass: 0.5, stiffness: 260 } });
          const from = 1 + 1.6 * level.amp;
          // Lands hard, then a small squash (never smaller than ~90%).
          const scale = from - (from - 1) * Math.min(1, p) - Math.max(0, p - 1) * 0.6;
          wordStyle = { opacity: Math.min(1, p * 3), transform: `scale(${Math.max(0.88, scale)})`, filter: p < 0.75 ? `blur(${(0.75 - p) * 18}px)` : undefined };
        } else if (fx === "glitch") {
          const t = frame - d;
          const settle = interpolate(t, [0, 12], [1, 0], CLAMP);
          const jx = settle > 0 ? (random(`gw${i}${frame}`) - 0.5) * 40 * settle * level.amp : 0;
          const flicker = t < 0 ? 0 : t < 10 ? (random(`gf${i}${frame}`) > 0.25 ? 1 : 0.2) : 1;
          wordStyle = {
            opacity: flicker, transform: `translateX(${jx}px) skewX(${jx * 0.3}deg)`,
            textShadow: settle > 0.02 ? `${6 * settle}px 0 #FF2D55, ${-6 * settle}px 0 #22D3EE` : undefined,
          };
        } else if (fx === "type") {
          wordStyle = { opacity: frame >= d ? 1 : 0 };
        }

        // Per-character motion.
        const chars = Array.from(w);
        const charNode = (ch: string, ci: number) => {
          if (fx === "letters") {
            const pc = interpolate(frame, [d + ci, d + ci + 12], [0, 1], { ...CLAMP, easing: Easing.out(Easing.cubic) });
            return <span key={ci} style={{ display: "inline-block", transform: `translateY(${(1 - pc) * 110}%)` }}>{ch}</span>;
          }
          if (fx === "wave") {
            const pc = spring({ frame: frame - d - ci * 1.2, fps, config: { damping: 9, mass: 0.5, stiffness: 170 } });
            return (
              <span key={ci} style={{ display: "inline-block", opacity: Math.min(1, pc * 2), transform: `translateY(${(1 - pc) * size * 0.7 * level.amp}px) rotate(${(1 - pc) * -28}deg) scale(${0.4 + 0.6 * pc})` }}>{ch}</span>
            );
          }
          if (fx === "type") {
            const shown = frame >= d + ci / typeSpeed;
            const last = shown && (ci === chars.length - 1 || frame < d + (ci + 1) / typeSpeed);
            const typing = frame < delay + typedTotal / typeSpeed;
            return (
              <React.Fragment key={ci}>
                <span style={{ opacity: shown ? 1 : 0 }}>{ch}</span>
                {last && (typing ? frame < landed || i === words.length - 1 : i === words.length - 1) && (
                  <span style={{ display: "inline-block", width: size * 0.07, height: size * 0.9, marginLeft: size * 0.04, verticalAlign: "-0.1em", background: theme.accent2, opacity: typing || Math.floor(frame / 12) % 2 ? 1 : 0 }} />
                )}
              </React.Fragment>
            );
          }
          return <React.Fragment key={ci}>{ch}</React.Fragment>;
        };
        const clip = fx === "letters";
        return (
          <span
            key={i}
            style={{
              position: "relative",
              display: "inline-block",
              color: isEmph && !serif ? onAccent(theme) : color ?? theme.text,
              zIndex: isEmph ? 1 : 0,
              ...wordStyle,
              ...(serif ? { fontFamily: theme.emphasisFont, fontStyle: "italic", fontWeight: 400, fontSize: size * 1.12, letterSpacing: 0, textTransform: "none" as const } : {}),
            }}
          >
            {isEmph && !serif && (
              <span
                style={{
                  position: "absolute",
                  zIndex: -1,
                  left: -size * 0.12,
                  right: -size * 0.12,
                  top: size * 0.02,
                  bottom: -size * 0.04,
                  borderRadius: size * 0.14,
                  background: `linear-gradient(100deg, ${theme.accent}, ${theme.accent2})`,
                  transform: `scaleX(${sweep}) rotate(-1.5deg)`,
                  transformOrigin: "left center",
                  boxShadow: isLight(theme) ? undefined : `0 0 40px ${theme.accent}88`,
                }}
              />
            )}
            {/* Until the highlight is in, the word shows in the accent colour. */}
            <span style={{
              display: "inline-block", color: isEmph && !serif && sweep < 0.35 ? theme.accent : undefined,
              ...(clip ? { overflow: "hidden", paddingBottom: size * 0.14, marginBottom: -size * 0.14, verticalAlign: "top" } : {}),
            }}>
              {chars.map(charNode)}
            </span>
            {serif && (
              <span style={{ position: "absolute", left: 0, right: 0, bottom: size * 0.02, height: size * 0.06, borderRadius: 4, background: theme.accent, transform: `scaleX(${sweep})`, transformOrigin: "left" }} />
            )}
          </span>
        );
      })}
    </div>
  );
};

/** Frame (scene-local) when the emphasis word has landed, for an impact burst. */
const emphasisFrame = (text: string, emphasis: string, delay: number, stagger: number, fx: TextFx = "pop") => {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const words = text.split(/\s+/).filter(Boolean);
  const i = Math.max(0, words.findIndex((w) => norm(w) === norm(emphasis)));
  if (fx === "type") return delay + words.slice(0, i + 1).join(" ").length / 1.2;
  const step = fx === "slam" ? Math.max(stagger, 4) : fx === "letters" || fx === "wave" ? Math.max(stagger, 3) : stagger;
  return delay + i * step + (fx === "letters" || fx === "wave" ? words[i]?.length ?? 0 : 0) + 6;
};

const Sub: React.FC<{ text: string; theme: Theme; delay: number; size?: number }> = ({ text, theme, delay, size = 44 }) => {
  const p = useReveal(delay, 20);
  if (!text) return null;
  return (
    <div style={{ marginTop: 36, fontSize: size, color: theme.muted, fontFamily: theme.bodyFont, fontWeight: 500, textAlign: "center", maxWidth: W, ...riseStyle(p, 16) }}>
      {text}
    </div>
  );
};

/** A short accent bar that draws in, with a dot leading it. */
const Rule: React.FC<{ theme: Theme; delay: number; width?: number; center?: boolean }> = ({ theme, delay, width = 120, center }) => {
  const p = useReveal(delay, 24);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, margin: center ? "32px auto 0" : "26px 0 0", justifyContent: center ? "center" : "flex-start" }}>
      <div style={{ height: 8, width: width * p, borderRadius: 4, background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})` }} />
      <div style={{ width: 8, height: 8, borderRadius: 4, background: theme.accent2, opacity: p }} />
    </div>
  );
};

/** A giant, faint word or number drifting slowly behind the scene. */
const Ghost: React.FC<{ text: string; theme: Theme; size?: number; top?: number }> = ({ text, theme, size = 420, top = 300 }) => {
  const frame = useCurrentFrame();
  const p = useReveal(0, 30);
  if (!text) return null;
  const fs = Math.min(size, Math.floor(1900 / Math.max(2, text.length)));
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top,
        textAlign: "center",
        whiteSpace: "nowrap",
        fontFamily: theme.titleFont,
        fontWeight: 900,
        fontSize: fs,
        lineHeight: 1,
        letterSpacing: -fs * 0.04,
        color: "transparent",
        WebkitTextStroke: `3px ${theme.accent}`,
        opacity: p * (isLight(theme) ? 0.16 : 0.13),
        transform: `translateX(${(frame * 0.7) % 4000 - 60}px)`,
        pointerEvents: "none",
        zIndex: 0,
      }}
    >
      {text}
    </div>
  );
};

/** Frosted glass card with a light edge and a soft glow. */
const Card: React.FC<{ theme: Theme; children: React.ReactNode; delay?: number; pad?: number }> = ({ theme, children, delay = 0, pad = 56 }) => {
  const p = usePop(delay, 16);
  return (
    <div
      style={{
        position: "relative",
        zIndex: 1,
        width: W,
        padding: pad,
        borderRadius: 44,
        background: isLight(theme) ? "rgba(255,255,255,0.78)" : "linear-gradient(160deg, rgba(255,255,255,0.10), rgba(255,255,255,0.03))",
        border: `2px solid ${isLight(theme) ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.14)"}`,
        boxShadow: glow(theme, 0.8),
        opacity: Math.min(1, p * 1.5),
        transform: `translateY(${(1 - p) * 60}px) scale(${0.92 + 0.08 * p})`,
      }}
    >
      {children}
    </div>
  );
};

const Counter: React.FC<{ value: number; prefix: string; suffix: string; locale: string; start: number; length: number; size: number; color: string; font: string; muted: string; shadow?: string }> = ({
  value, prefix, suffix, locale, start, length, size, color, font, muted, shadow,
}) => {
  const p = useReveal(start, length);
  const unit = suffix.trim();
  const longUnit = unit.length > 3; // "million USD", "out of 5" go on their own line
  const shown = formatValue(value * p, locale, decimalsOf(value), Boolean(unit));
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center" }}>
      <span style={{ fontFamily: font, fontWeight: 900, fontSize: size, color, fontVariantNumeric: "tabular-nums", letterSpacing: -size * 0.03, whiteSpace: "nowrap", lineHeight: 1, textShadow: shadow }}>
        {prefix && <span style={{ fontSize: size * 0.45, marginRight: size * 0.05, verticalAlign: "0.9em" }}>{prefix}</span>}
        {shown}
        {unit && !longUnit && <span style={{ fontSize: size * 0.5, marginLeft: suffix.startsWith(" ") ? size * 0.08 : 0 }}>{unit}</span>}
      </span>
      {longUnit && (
        <span style={{ marginTop: size * 0.14, fontFamily: font, fontWeight: 600, fontSize: Math.max(32, size * 0.22), color: muted, letterSpacing: 3, textTransform: "uppercase", whiteSpace: "nowrap", opacity: p }}>
          {unit}
        </span>
      )}
    </span>
  );
};

const Title: React.FC<{ text: string; theme: Theme; fx?: TextFx }> = ({ text, theme, fx }) => (
  <div style={{ marginBottom: 48 }}>
    <Words text={text} theme={theme} size={fitFont(text, 74, 54, 1, 18)} align="left" weight={800} fx={fx === "slam" || fx === "glitch" ? "pop" : fx} />
    <Rule theme={theme} delay={8} width={90} />
  </div>
);

const gradId = (theme: Theme, id: string) => `${id}-${theme.name}`;

/** SVG gradient from accent to accent2 (for rings and lines). */
const AccentGradient: React.FC<{ id: string; theme: Theme; vertical?: boolean }> = ({ id, theme, vertical }) => (
  <linearGradient id={id} x1="0" y1="0" x2={vertical ? "0" : "1"} y2={vertical ? "1" : "1"}>
    <stop offset="0" stopColor={theme.accent2} />
    <stop offset="1" stopColor={theme.accent} />
  </linearGradient>
);

const ghostNumber = (scene: MotionScene, locale: string) =>
  scene.value === null ? "" : `${scene.prefix}${formatValue(scene.value, locale, decimalsOf(scene.value), Boolean(scene.suffix.trim()))}${scene.suffix.trim().length <= 3 ? scene.suffix.trim() : ""}`;

// ---------- scenes ----------

const Hook: React.FC<SceneProps> = ({ scene, theme }) => {
  const words = scene.headline.split(" ");
  const emphasis = scene.emphasis || words[words.length - 1];
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: W }}>
      <Ghost text={emphasis.toUpperCase()} theme={theme} top={240} />
      <div style={{ position: "relative", zIndex: 1 }}>
        <Burst at={emphasisFrame(scene.headline, emphasis, 4, 3, scene.text_fx)} theme={theme} radius={380} seed="hook" />
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 136, 86, 2.2, 14)} delay={4} stagger={3} emphasis={emphasis} fx={scene.text_fx} />
        <Rule theme={theme} delay={16} width={170} center />
        <Sub text={scene.sub} theme={theme} delay={22} />
      </div>
    </div>
  );
};

const Kinetic: React.FC<SceneProps> = ({ scene, theme }) => (
  <div style={{ width: W }}>
    <Ghost text={(scene.emphasis || "").toUpperCase()} theme={theme} top={260} />
    <div style={{ position: "relative", zIndex: 1 }}>
      {scene.emphasis ? <Burst at={emphasisFrame(scene.headline, scene.emphasis, 2, 3, scene.text_fx)} theme={theme} radius={340} seed="kin" /> : null}
      <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 124, 80, 2, 14)} delay={2} stagger={3} emphasis={scene.emphasis} align="left" fx={scene.text_fx} />
      <Rule theme={theme} delay={14} width={150} />
    </div>
  </div>
);

const Stat: React.FC<SceneProps> = ({ scene, theme, locale, dur, cue = 0 }) => {
  const frame = useCurrentFrame();
  const value = scene.value ?? 0;
  const pct = scene.suffix.includes("%") && value >= 0 && value <= 100 ? value / 100 : 1;
  const len = Math.min(42, Math.max(16, (dur - cue) * 0.55));
  const draw = useReveal(4 + cue, len);
  const pop = usePop(0, 14);
  const size = 640;
  const r = 270;
  // Fit the number as it will be displayed ("$400,000", "1.6 M"), inside the ring (~460 px usable).
  const unit = scene.suffix.trim();
  const shown = scene.prefix + formatValue(value, locale, decimalsOf(value), Boolean(unit)) + (unit.length > 3 ? "" : unit);
  const numberSize = Math.max(80, Math.min(200, Math.floor(480 / (shown.length * 0.6))));
  const g = gradId(theme, "stat");
  const ticks = 60;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <Ghost text={ghostNumber(scene, locale)} theme={theme} top={170} />
      <div style={{ position: "relative", zIndex: 1, width: size, height: size, opacity: Math.min(1, pop * 1.4), transform: `scale(${0.8 + 0.2 * pop})` }}>
        <svg width={size} height={size} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
          <defs><AccentGradient id={g} theme={theme} /></defs>
          {/* Slowly turning tick ring outside the progress ring. */}
          <g transform={`rotate(${frame * 0.25} ${size / 2} ${size / 2})`}>
            {Array.from({ length: ticks }).map((_, i) => {
              const a = (i / ticks) * Math.PI * 2;
              const r1 = r + 30;
              const r2 = r + (i % 5 === 0 ? 50 : 40);
              return (
                <line key={i} x1={size / 2 + Math.cos(a) * r1} y1={size / 2 + Math.sin(a) * r1} x2={size / 2 + Math.cos(a) * r2} y2={size / 2 + Math.sin(a) * r2}
                  stroke={theme.muted} strokeOpacity={i / ticks <= draw * pct ? 0.9 : 0.25} strokeWidth={3} strokeLinecap="round" />
              );
            })}
          </g>
          <circle cx={size / 2} cy={size / 2} r={r} stroke={theme.cardBorder} strokeWidth={18} fill="none" />
          <circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#${g})`} strokeWidth={18} fill="none" strokeLinecap="round"
            pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw * pct} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ filter: isLight(theme) ? undefined : `drop-shadow(0 0 18px ${theme.accent})` }} />
          <circle cx={size / 2} cy={size / 2} r={r - 40} fill={isLight(theme) ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.04)"} />
        </svg>
        <Burst at={4 + cue} theme={theme} radius={300} seed="stat" />
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Counter value={value} prefix={scene.prefix} suffix={scene.suffix} locale={locale} start={4 + cue} length={len}
            size={numberSize} color={theme.text} font={theme.titleFont} muted={theme.muted}
            shadow={isLight(theme) ? undefined : `0 0 40px ${theme.accent}99`} />
        </div>
      </div>
      <div style={{ position: "relative", zIndex: 1, marginTop: 40, width: W }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 68, 48, 1, 20)} delay={12} weight={700} fx={scene.text_fx} />
      </div>
    </div>
  );
};

const BarChart: React.FC<SceneProps> = ({ scene, theme, locale }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const items = scene.items.filter((i) => i.value !== null) as { label: string; value: number }[];
  const max = Math.max(...items.map((i) => i.value), 1);
  const maxIdx = items.findIndex((i) => i.value === max);
  const horizontal = items.length > 5 || items.some((i) => i.label.length > 9);
  const unit = Boolean(scene.suffix.trim());
  const grow = (i: number) => spring({ frame: frame - 12 - i * 5, fps, config: { damping: 15, mass: 0.8 } });
  const barBg = (i: number) => (i === maxIdx ? `linear-gradient(180deg, ${theme.accent2}, ${theme.accent})` : `${theme.accent}55`);
  const barGlow = (i: number) => (i === maxIdx && !isLight(theme) ? `0 0 40px ${theme.accent}aa` : undefined);
  const fmt = (v: number, g: number) => `${scene.prefix}${formatValue(v * Math.min(1, g), locale, decimalsOf(v), unit)}${scene.suffix}`;
  const inner = W - 112;

  if (horizontal) {
    return (
      <Card theme={theme}>
        <Title text={scene.headline} theme={theme} fx={scene.text_fx} />
        <div style={{ display: "flex", flexDirection: "column", gap: 30 }}>
          {items.map((it, i) => {
            const g = grow(i);
            return (
              <div key={i} style={{ opacity: Math.min(1, g * 2) }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 38, color: theme.text, marginBottom: 10 }}>
                  <span style={{ fontWeight: 600, color: i === maxIdx ? theme.text : theme.muted }}>{it.label}</span>
                  <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{fmt(it.value, g)}</span>
                </div>
                <div style={{ height: 30, borderRadius: 15, background: theme.cardBorder }}>
                  <div style={{ height: "100%", width: `${(it.value / max) * 100 * g}%`, borderRadius: 15, background: i === maxIdx ? `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})` : `${theme.accent}66`, boxShadow: barGlow(i) }} />
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    );
  }

  const chartH = 640;
  const gap = 34;
  const barW = (inner - gap * (items.length - 1)) / items.length;
  return (
    <Card theme={theme}>
      <Title text={scene.headline} theme={theme} fx={scene.text_fx} />
      <div style={{ position: "relative", height: chartH, display: "flex", alignItems: "flex-end", gap }}>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <div key={f} style={{ position: "absolute", left: 0, right: 0, bottom: f * chartH * 0.82, borderTop: `2px dashed ${theme.cardBorder}` }} />
        ))}
        {items.map((it, i) => {
          const g = grow(i);
          return (
            <div key={i} style={{ position: "relative", width: barW, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
              <div style={{
                fontSize: Math.min(46, barW * 0.32), fontWeight: 800, marginBottom: 14, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap",
                color: i === maxIdx ? onAccent(theme) : theme.muted, background: i === maxIdx ? theme.accent : "transparent",
                padding: i === maxIdx ? "6px 16px" : 0, borderRadius: 999, opacity: Math.min(1, g), transform: `scale(${0.6 + 0.4 * Math.min(1, g)})`,
              }}>
                {fmt(it.value, g)}
              </div>
              <div style={{ width: "100%", height: Math.max(0, (it.value / max) * chartH * 0.82 * g), borderRadius: theme.name === "bold" ? 6 : 18, background: barBg(i), boxShadow: barGlow(i) }} />
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap, marginTop: 18, borderTop: `2px solid ${theme.cardBorder}`, paddingTop: 18 }}>
        {items.map((it, i) => (
          <div key={i} style={{ width: barW, textAlign: "center", fontSize: 32, color: i === maxIdx ? theme.text : theme.muted, fontWeight: 600, opacity: Math.min(1, grow(i)) }}>{it.label}</div>
        ))}
      </div>
    </Card>
  );
};

/** Smooth path through points (Catmull-Rom → cubic Bézier). */
const smoothPath = (pts: { x: number; y: number }[]) => {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C ${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6}, ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6}, ${p2.x} ${p2.y}`;
  }
  return d;
};

const LineChart: React.FC<SceneProps> = ({ scene, theme, locale, dur }) => {
  const frame = useCurrentFrame();
  const items = scene.items.filter((i) => i.value !== null) as { label: string; value: number }[];
  const values = items.map((i) => i.value);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const CW = W - 112;
  const H = 600;
  const pad = 60;
  const pts = items.map((it, i) => ({ x: 24 + (i / Math.max(1, items.length - 1)) * (CW - 48), y: pad + (1 - (it.value - min) / span) * (H - pad * 2) }));
  const d = smoothPath(pts);
  const draw = useReveal(10, Math.min(54, dur * 0.6));
  const last = items[items.length - 1];
  const rising = last.value >= items[0].value;
  const unit = Boolean(scene.suffix.trim());
  const done = interpolate(draw, [0.85, 1], [0, 1], CLAMP);
  const g = gradId(theme, "line");
  const area = gradId(theme, "area");
  const clip = gradId(theme, "reveal");
  const head = pts[pts.length - 1];
  const pulse = (frame % 40) / 40;
  return (
    <Card theme={theme}>
      <Title text={scene.headline} theme={theme} fx={scene.text_fx} />
      <svg width={CW} height={H + 60} style={{ overflow: "visible" }}>
        <defs>
          <AccentGradient id={g} theme={theme} />
          <linearGradient id={area} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={theme.accent} stopOpacity={0.45} />
            <stop offset="1" stopColor={theme.accent} stopOpacity={0} />
          </linearGradient>
          <clipPath id={clip}><rect x={-20} y={-50} width={(CW + 40) * draw} height={H + 100} /></clipPath>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <line key={f} x1={0} x2={CW} y1={pad + f * (H - pad * 2)} y2={pad + f * (H - pad * 2)} stroke={theme.cardBorder} strokeWidth={2} strokeDasharray="8 10" />
        ))}
        <path d={`${d} L ${head.x} ${H} L ${pts[0].x} ${H} Z`} fill={`url(#${area})`} clipPath={`url(#${clip})`} />
        <path d={d} fill="none" stroke={`url(#${g})`} strokeWidth={10} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw}
          style={{ filter: isLight(theme) ? undefined : `drop-shadow(0 0 14px ${theme.accent})` }} />
        {pts.map((p, i) => {
          const at = i / Math.max(1, pts.length - 1);
          const s = interpolate(draw, [at - 0.08, at + 0.0001], [0, 1], CLAMP);
          const lastPt = i === pts.length - 1;
          return (
            <g key={i} opacity={s}>
              {lastPt && done > 0 && <circle cx={p.x} cy={p.y} r={16 + pulse * 34} fill="none" stroke={theme.accent2} strokeWidth={4} opacity={(1 - pulse) * done} />}
              <circle cx={p.x} cy={p.y} r={lastPt ? 16 : 9} fill={lastPt ? theme.accent2 : theme.bg} stroke={theme.accent} strokeWidth={5} />
              <text x={p.x} y={H + 46} fill={theme.muted} fontSize={30} fontWeight={600} textAnchor="middle" fontFamily={theme.bodyFont}>{items[i].label}</text>
            </g>
          );
        })}
      </svg>
      <div style={{ marginTop: 34, display: "flex", alignItems: "center", gap: 22, ...riseStyle(done, 16) }}>
        <div style={{ fontSize: 64, fontWeight: 900, color: theme.text, fontVariantNumeric: "tabular-nums" }}>
          {scene.prefix}{formatValue(last.value, locale, decimalsOf(last.value), unit)}{scene.suffix}
        </div>
        <div style={{ fontSize: 34, fontWeight: 800, color: "#FFFFFF", background: rising ? "#10B981" : "#EF4444", borderRadius: 999, padding: "8px 20px" }}>
          {rising ? "▲" : "▼"} {items[0].value ? `${Math.abs(((last.value - items[0].value) / items[0].value) * 100).toFixed(0)}%` : ""}
        </div>
        <div style={{ fontSize: 32, color: theme.muted, fontWeight: 600 }}>{last.label}</div>
      </div>
    </Card>
  );
};

const Donut: React.FC<SceneProps> = ({ scene, theme, locale, dur, cue = 0 }) => {
  const frame = useCurrentFrame();
  const value = Math.max(0, Math.min(100, scene.value ?? 0));
  const len = Math.min(46, Math.max(16, (dur - cue) * 0.55));
  const draw = useReveal(4 + cue, len);
  const pop = usePop(0, 14);
  const size = 620;
  const r = 230;
  const g = gradId(theme, "donut");
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <Ghost text={`${formatValue(value, locale, decimalsOf(value), true)}%`} theme={theme} top={170} />
      <div style={{ position: "relative", zIndex: 1, width: size, height: size, opacity: Math.min(1, pop * 1.4), transform: `scale(${0.8 + 0.2 * pop}) rotate(${(1 - pop) * -20}deg)` }}>
        <svg width={size} height={size} style={{ overflow: "visible" }}>
          <defs><AccentGradient id={g} theme={theme} /></defs>
          <circle cx={size / 2} cy={size / 2} r={r + 62} fill="none" stroke={theme.cardBorder} strokeWidth={2} strokeDasharray="4 14"
            transform={`rotate(${frame * -0.3} ${size / 2} ${size / 2})`} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={theme.cardBorder} strokeWidth={64} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${g})`} strokeWidth={64} pathLength={1} strokeDasharray={1}
            strokeDashoffset={1 - (value / 100) * draw} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ filter: isLight(theme) ? undefined : `drop-shadow(0 0 22px ${theme.accent})` }} />
        </svg>
        <Burst at={4 + cue} theme={theme} radius={300} seed="donut" />
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Counter value={value} prefix="" suffix="%" locale={locale} start={4 + cue} length={len} size={150} color={theme.text} font={theme.titleFont} muted={theme.muted}
            shadow={isLight(theme) ? undefined : `0 0 40px ${theme.accent}99`} />
        </div>
      </div>
      <div style={{ position: "relative", zIndex: 1, marginTop: 44, width: W }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 68, 48, 1, 20)} delay={12} weight={700} fx={scene.text_fx} />
      </div>
    </div>
  );
};

const CompareColumn: React.FC<{ it: { label: string; value: number }; i: number; max: number; scene: MotionScene; theme: Theme; locale: string; cue: number }> = ({ it, i, max, scene, theme, locale, cue }) => {
  const g = usePop(10 + cue + i * 8, 16);
  const fade = useReveal(i * 4, 16);
  const win = it.value === max;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", ...riseStyle(fade, 20) }}>
      <div style={{ height: 460, width: 190, display: "flex", alignItems: "flex-end", marginBottom: 28 }}>
        <div style={{
          width: "100%", height: `${(it.value / max) * 100 * g}%`, borderRadius: 22,
          background: win ? `linear-gradient(180deg, ${theme.accent2}, ${theme.accent})` : `${theme.muted}44`,
          boxShadow: win && !isLight(theme) ? `0 0 50px ${theme.accent}aa` : undefined,
        }} />
      </div>
      <div style={{ fontSize: fitFont(String(it.value) + scene.suffix, 84, 52, 4, 5), fontWeight: 900, color: win ? theme.text : theme.muted, fontFamily: theme.titleFont, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
        {scene.prefix}{formatValue(it.value * Math.min(1, g), locale, decimalsOf(it.value), Boolean(scene.suffix.trim()))}{scene.suffix}
      </div>
      <div style={{ fontSize: 36, color: win ? theme.text : theme.muted, fontWeight: 600, marginTop: 8, textAlign: "center" }}>{it.label}</div>
    </div>
  );
};

const Comparison: React.FC<SceneProps> = ({ scene, theme, locale, cue = 0 }) => {
  const [a, b] = scene.items as { label: string; value: number }[];
  const max = Math.max(a.value, b.value, 1);
  const change = a.value ? ((b.value - a.value) / Math.abs(a.value)) * 100 : null;
  const tail = usePop(40, 12);
  const vs = usePop(18, 10);
  return (
    <Card theme={theme}>
      <Title text={scene.headline} theme={theme} fx={scene.text_fx} />
      <div style={{ position: "relative", display: "flex", gap: 60 }}>
        <CompareColumn it={a} i={0} max={max} scene={scene} theme={theme} locale={locale} cue={cue} />
        <div style={{ position: "absolute", left: "50%", top: 255, width: 0, height: 0 }}><Burst at={18} theme={theme} radius={120} seed="vs" /></div>
        <div style={{
          position: "absolute", left: "50%", top: 200, width: 110, height: 110, marginLeft: -55, borderRadius: "50%",
          display: "grid", placeItems: "center", fontSize: 42, fontWeight: 900, fontFamily: theme.titleFont,
          color: onAccent(theme), background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`, boxShadow: glow(theme, 0.6),
          transform: `scale(${vs}) rotate(${(1 - vs) * 90}deg)`,
        }}>VS</div>
        <CompareColumn it={b} i={1} max={max} scene={scene} theme={theme} locale={locale} cue={cue} />
      </div>
      {change !== null && isFinite(change) && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 40 }}>
          <div style={{
            fontSize: 44, fontWeight: 900, color: "#FFFFFF", background: change >= 0 ? "#10B981" : "#EF4444", borderRadius: 999, padding: "10px 30px",
            opacity: Math.min(1, tail * 1.5), transform: `scale(${0.6 + 0.4 * tail})`,
          }}>
            {change >= 0 ? "▲ +" : "▼ "}{Math.abs(change).toFixed(Math.abs(change) < 10 ? 1 : 0)}%
          </div>
        </div>
      )}
    </Card>
  );
};

const ListRow: React.FC<{ label: string; i: number; delay: number; theme: Theme }> = ({ label, i, delay, theme }) => {
  const p = usePop(delay, 15);
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 28, padding: "26px 30px", marginBottom: 22, borderRadius: 28,
      background: isLight(theme) ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.06)",
      border: `2px solid ${isLight(theme) ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.12)"}`,
      boxShadow: isLight(theme) ? "0 12px 30px rgba(0,0,0,0.08)" : "0 16px 40px rgba(0,0,0,0.3)",
      opacity: Math.min(1, p * 1.5), transform: `translateX(${(1 - p) * 120}px)`,
    }}>
      <div style={{
        flexShrink: 0, width: 76, height: 76, borderRadius: 22, display: "grid", placeItems: "center",
        fontSize: 38, fontWeight: 900, color: onAccent(theme), background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
        fontVariantNumeric: "tabular-nums", boxShadow: isLight(theme) ? undefined : `0 0 26px ${theme.accent}77`,
      }}>{i + 1}</div>
      <div style={{ fontSize: 48, fontWeight: 700, color: theme.text, lineHeight: 1.15 }}>{label}</div>
    </div>
  );
};

const List: React.FC<SceneProps> = ({ scene, theme, dur }) => {
  const gap = Math.max(8, Math.floor((dur * 0.5) / Math.max(1, scene.items.length)));
  return (
    <div style={{ width: W }}>
      <Ghost text={String(scene.items.length)} theme={theme} size={900} top={120} />
      <div style={{ position: "relative", zIndex: 1 }}>
        <Title text={scene.headline} theme={theme} fx={scene.text_fx} />
        {scene.items.map((it, i) => <ListRow key={i} label={it.label} i={i} delay={12 + i * gap} theme={theme} />)}
      </div>
    </div>
  );
};

const IconScene: React.FC<SceneProps> = ({ scene, theme, cue = 0 }) => {
  const frame = useCurrentFrame();
  const pop = usePop(0, 11);
  const draw = useReveal(6 + cue, 36);
  const ring = (k: number) => ((frame + k * 30) % 90) / 90;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ position: "relative", width: 400, height: 400, transform: `scale(${pop})`, opacity: Math.min(1, pop * 1.5) }}>
        <Burst at={6 + cue} theme={theme} radius={260} seed="icon" />
        {[0, 1, 2].map((k) => (
          <div key={k} style={{
            position: "absolute", inset: 0, borderRadius: "50%", border: `3px solid ${theme.accent}`,
            transform: `scale(${1 + ring(k) * 0.55})`, opacity: (1 - ring(k)) * 0.5,
          }} />
        ))}
        <div style={{
          position: "absolute", inset: 0, borderRadius: "50%", display: "grid", placeItems: "center",
          background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`, boxShadow: glow(theme, 1.2),
        }}>
          <DrawIcon name={scene.icon} size={200} color={onAccent(theme)} progress={draw} strokeWidth={1.6} />
        </div>
      </div>
      <div style={{ marginTop: 80, width: W }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 96, 62, 1.6, 16)} delay={10} emphasis={scene.emphasis} fx={scene.text_fx} />
      </div>
    </div>
  );
};

const Quote: React.FC<SceneProps> = ({ scene, theme }) => {
  const mark = usePop(0, 10);
  return (
    <Card theme={theme} pad={64}>
      <div style={{
        position: "absolute", top: -90, left: 50, width: 150, height: 150, borderRadius: 40, display: "grid", placeItems: "center",
        background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`, boxShadow: glow(theme, 0.7),
        fontSize: 200, lineHeight: 1, paddingTop: 70, fontFamily: "Georgia, serif", color: onAccent(theme),
        transform: `scale(${mark}) rotate(${(1 - mark) * -30}deg)`,
      }}>“</div>
      <div style={{ marginTop: 50 }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 84, 58, 0.6, 40)} delay={6} stagger={2} align="left" weight={700} upper={false} fx={scene.text_fx === "slam" ? "pop" : scene.text_fx} />
      </div>
    </Card>
  );
};

const Outro: React.FC<SceneProps> = ({ scene, theme }) => {
  const frame = useCurrentFrame();
  const btn = usePop(24, 10);
  const beat = 1 + Math.max(0, Math.sin((frame - 40) / 6)) * 0.04 * (frame > 40 ? 1 : 0);
  const emphasis = scene.emphasis || scene.headline.split(" ").slice(-1)[0];
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: W }}>
      <Ghost text={emphasis.toUpperCase()} theme={theme} top={240} />
      <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 126, 80, 2.2, 14)} delay={4} stagger={3} emphasis={emphasis} fx={scene.text_fx} />
        {scene.sub ? (
          <div style={{ position: "relative", marginTop: 48 }}>
          <Burst at={26} theme={theme} radius={260} seed="outro" />
          <div style={{
            position: "relative", padding: "22px 46px", borderRadius: 999, fontSize: 44, fontWeight: 800, fontFamily: theme.titleFont,
            color: onAccent(theme), background: `linear-gradient(100deg, ${theme.accent}, ${theme.accent2})`, boxShadow: glow(theme, 0.9),
            opacity: Math.min(1, btn * 1.5), transform: `scale(${(0.5 + 0.5 * btn) * beat})`,
          }}>
            {scene.sub}
          </div>
          </div>
        ) : <Rule theme={theme} delay={16} width={170} center />}
      </div>
    </div>
  );
};

export const SceneSwitch: React.FC<SceneProps> = (props) => {
  const n = props.scene.items.length;
  switch (props.scene.type) {
    case "hook": return <Hook {...props} />;
    case "stat": return <Stat {...props} />;
    case "bar_chart": return n >= 2 ? <BarChart {...props} /> : <Kinetic {...props} />;
    case "line_chart": return n >= 2 ? <LineChart {...props} /> : <Kinetic {...props} />;
    case "donut": return <Donut {...props} />;
    case "comparison": return n >= 2 ? <Comparison {...props} /> : <Kinetic {...props} />;
    case "list": return n >= 2 ? <List {...props} /> : <Kinetic {...props} />;
    case "icon": return <IconScene {...props} />;
    case "quote": return <Quote {...props} />;
    case "outro": return <Outro {...props} />;
    default: return <Kinetic {...props} />;
  }
};
