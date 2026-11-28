import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import type { Theme } from "../themes";
import { DrawIcon } from "./icons";
import type { MotionScene } from "./types";
import { CLAMP, EASE, decimalsOf, fitFont, formatValue, riseStyle, useReveal } from "./util";

/*
 * Calm motion language: everything fades in while rising a few pixels on one smooth ease
 * (no bounce, no 3D, no spinning). Data animates once (bars grow, lines draw, numbers count)
 * and then holds still so the viewer can read it.
 */

type SceneProps = { scene: MotionScene; theme: Theme; locale: string; dur: number; cue?: number };

const W = 920; // content width

// ---------- shared pieces ----------

/** Words fade in and rise one after another; the emphasis word takes the accent colour. */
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
}> = ({ text, theme, size, delay = 0, stagger = 2, emphasis, align = "center", weight, color, upper }) => {
  const frame = useCurrentFrame();
  const words = ((upper ?? theme.titleUpper) ? text.toUpperCase() : text).split(/\s+/).filter(Boolean);
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const emph = norm(emphasis || "");
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: align === "center" ? "center" : "flex-start",
        columnGap: size * 0.26,
        rowGap: size * 0.06,
        fontFamily: theme.titleFont,
        fontWeight: weight ?? theme.titleWeight,
        fontSize: size,
        lineHeight: 1.08,
        letterSpacing: theme.titleUpper ? 0 : -size * 0.02,
        textAlign: align,
      }}
    >
      {words.map((w, i) => {
        const d = delay + i * stagger;
        const p = interpolate(frame, [d, d + 16], [0, 1], { ...CLAMP, easing: EASE });
        const isEmph = emph !== "" && norm(w) === emph;
        // Reference styles with serif-italic accents set the key word in an elegant italic serif.
        const serif = isEmph && theme.emphasisFont;
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              ...riseStyle(p, size * 0.3),
              color: isEmph && !serif ? theme.accent : color ?? theme.text,
              ...(serif ? { fontFamily: theme.emphasisFont, fontStyle: "italic", fontWeight: 400, fontSize: size * 1.12, letterSpacing: 0, textTransform: "none" as const } : {}),
            }}
          >
            {w}
          </span>
        );
      })}
    </div>
  );
};

const Sub: React.FC<{ text: string; theme: Theme; delay: number; size?: number }> = ({ text, theme, delay, size = 40 }) => {
  const p = useReveal(delay, 20);
  if (!text) return null;
  return (
    <div style={{ marginTop: 32, fontSize: size, color: theme.muted, fontFamily: theme.bodyFont, fontWeight: 500, textAlign: "center", maxWidth: W, ...riseStyle(p, 16) }}>
      {text}
    </div>
  );
};

/** A thin accent line that draws in from the left. */
const Rule: React.FC<{ theme: Theme; delay: number; width?: number; center?: boolean }> = ({ theme, delay, width = 120, center }) => {
  const p = useReveal(delay, 24);
  return <div style={{ height: 6, width: width * p, borderRadius: 3, background: theme.accent, margin: center ? "28px auto 0" : "24px 0 0" }} />;
};

const Counter: React.FC<{ value: number; prefix: string; suffix: string; locale: string; start: number; length: number; size: number; color: string; font: string; muted: string }> = ({
  value, prefix, suffix, locale, start, length, size, color, font, muted,
}) => {
  const p = useReveal(start, length);
  const unit = suffix.trim();
  const longUnit = unit.length > 3; // "million USD", "out of 5" go on their own line
  const shown = formatValue(value * p, locale, decimalsOf(value), Boolean(unit));
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center" }}>
      <span style={{ fontFamily: font, fontWeight: 800, fontSize: size, color, fontVariantNumeric: "tabular-nums", letterSpacing: -size * 0.03, whiteSpace: "nowrap", lineHeight: 1 }}>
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

const Title: React.FC<{ text: string; theme: Theme }> = ({ text, theme }) => (
  <div style={{ width: W, marginBottom: 56 }}>
    <Words text={text} theme={theme} size={fitFont(text, 70, 52, 1, 18)} align="left" weight={700} />
    <Rule theme={theme} delay={8} width={90} />
  </div>
);

// ---------- scenes ----------

const Hook: React.FC<SceneProps> = ({ scene, theme }) => {
  const words = scene.headline.split(" ");
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: W }}>
      <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 118, 76, 2, 14)} delay={4} stagger={3} emphasis={scene.emphasis || words[words.length - 1]} />
      <Rule theme={theme} delay={16} width={160} center />
      <Sub text={scene.sub} theme={theme} delay={20} />
    </div>
  );
};

const Kinetic: React.FC<SceneProps> = ({ scene, theme }) => (
  <div style={{ width: W }}>
    <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 108, 72, 1.8, 14)} delay={2} stagger={3} emphasis={scene.emphasis} align="left" />
    <Rule theme={theme} delay={14} width={140} />
  </div>
);

const Stat: React.FC<SceneProps> = ({ scene, theme, locale, dur, cue = 0 }) => {
  const value = scene.value ?? 0;
  const pct = scene.suffix.includes("%") && value >= 0 && value <= 100 ? value / 100 : 1;
  const len = Math.min(42, Math.max(16, (dur - cue) * 0.55));
  const draw = useReveal(4 + cue, len);
  const fade = useReveal(0, 16);
  const size = 600;
  const r = 270;
  // Fit the number as it will be displayed ("$400,000", "1.6 M"), inside the ring (~460 px usable).
  const unit = scene.suffix.trim();
  const shown = scene.prefix + formatValue(value, locale, decimalsOf(value), Boolean(unit)) + (unit.length > 3 ? "" : unit);
  const numberSize = Math.max(72, Math.min(180, Math.floor(460 / (shown.length * 0.6))));
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ position: "relative", width: size, height: size, opacity: fade }}>
        <svg width={size} height={size} style={{ position: "absolute", inset: 0 }}>
          <circle cx={size / 2} cy={size / 2} r={r} stroke={theme.cardBorder} strokeWidth={14} fill="none" />
          <circle cx={size / 2} cy={size / 2} r={r} stroke={theme.accent} strokeWidth={14} fill="none" strokeLinecap="round"
            pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw * pct} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Counter value={value} prefix={scene.prefix} suffix={scene.suffix} locale={locale} start={4 + cue} length={len}
            size={numberSize}
            color={theme.text} font={theme.titleFont} muted={theme.muted} />
        </div>
      </div>
      <div style={{ marginTop: 48, width: W }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 60, 44, 1, 20)} delay={12} weight={600} />
      </div>
    </div>
  );
};

const BarChart: React.FC<SceneProps> = ({ scene, theme, locale }) => {
  const frame = useCurrentFrame();
  const items = scene.items.filter((i) => i.value !== null) as { label: string; value: number }[];
  const max = Math.max(...items.map((i) => i.value), 1);
  const maxIdx = items.findIndex((i) => i.value === max);
  const horizontal = items.length > 5 || items.some((i) => i.label.length > 9);
  const unit = Boolean(scene.suffix.trim());
  const grow = (i: number) => interpolate(frame, [10 + i * 4, 40 + i * 4], [0, 1], { ...CLAMP, easing: EASE });
  const barColor = (i: number) => (i === maxIdx ? theme.accent : `${theme.accent}66`);
  const fmt = (v: number, g: number) => `${scene.prefix}${formatValue(v * g, locale, decimalsOf(v), unit)}${scene.suffix}`;

  if (horizontal) {
    return (
      <div style={{ width: W }}>
        <Title text={scene.headline} theme={theme} />
        <div style={{ display: "flex", flexDirection: "column", gap: 30 }}>
          {items.map((it, i) => {
            const g = grow(i);
            return (
              <div key={i} style={{ opacity: Math.min(1, g * 2) }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 36, color: theme.text, marginBottom: 10 }}>
                  <span style={{ fontWeight: 500, color: theme.muted }}>{it.label}</span>
                  <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmt(it.value, g)}</span>
                </div>
                <div style={{ height: 28, borderRadius: 14, background: theme.cardBorder }}>
                  <div style={{ height: "100%", width: `${(it.value / max) * 100 * g}%`, borderRadius: 14, background: barColor(i) }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const chartH = 720;
  const gap = 40;
  const barW = (W - gap * (items.length - 1)) / items.length;
  return (
    <div style={{ width: W }}>
      <Title text={scene.headline} theme={theme} />
      <div style={{ height: chartH, display: "flex", alignItems: "flex-end", gap }}>
        {items.map((it, i) => {
          const g = grow(i);
          return (
            <div key={i} style={{ width: barW, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
              <div style={{ fontSize: Math.min(42, barW * 0.3), fontWeight: 700, color: i === maxIdx ? theme.text : theme.muted, marginBottom: 12, opacity: g, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                {fmt(it.value, g)}
              </div>
              <div style={{ width: "100%", height: (it.value / max) * chartH * 0.82 * g, borderRadius: theme.name === "bold" ? 4 : 14, background: barColor(i) }} />
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap, marginTop: 16, borderTop: `2px solid ${theme.cardBorder}`, paddingTop: 16 }}>
        {items.map((it, i) => (
          <div key={i} style={{ width: barW, textAlign: "center", fontSize: 30, color: theme.muted, fontWeight: 500, opacity: grow(i) }}>{it.label}</div>
        ))}
      </div>
    </div>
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
  const items = scene.items.filter((i) => i.value !== null) as { label: string; value: number }[];
  const values = items.map((i) => i.value);
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const H = 680;
  const pad = 70;
  const pts = items.map((it, i) => ({ x: 30 + (i / Math.max(1, items.length - 1)) * (W - 60), y: pad + (1 - (it.value - min) / span) * (H - pad * 2) }));
  const d = smoothPath(pts);
  const draw = useReveal(8, Math.min(54, dur * 0.6));
  const last = items[items.length - 1];
  const rising = last.value >= items[0].value;
  const unit = Boolean(scene.suffix.trim());
  const done = interpolate(draw, [0.85, 1], [0, 1], CLAMP);
  return (
    <div style={{ width: W }}>
      <Title text={scene.headline} theme={theme} />
      <svg width={W} height={H + 60} style={{ overflow: "visible" }}>
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={theme.accent} stopOpacity={0.28} />
            <stop offset="1" stopColor={theme.accent} stopOpacity={0} />
          </linearGradient>
          <clipPath id="reveal"><rect x={0} y={-50} width={W * draw} height={H + 100} /></clipPath>
        </defs>
        {[0, 0.5, 1].map((f) => (
          <line key={f} x1={0} x2={W} y1={pad + f * (H - pad * 2)} y2={pad + f * (H - pad * 2)} stroke={theme.cardBorder} strokeWidth={2} />
        ))}
        <path d={`${d} L ${pts[pts.length - 1].x} ${H} L ${pts[0].x} ${H} Z`} fill="url(#area)" clipPath="url(#reveal)" />
        <path d={d} fill="none" stroke={theme.accent} strokeWidth={8} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
        {pts.map((p, i) => {
          const at = i / Math.max(1, pts.length - 1);
          const s = interpolate(draw, [at - 0.08, at + 0.0001], [0, 1], CLAMP);
          return (
            <g key={i} opacity={s}>
              <circle cx={p.x} cy={p.y} r={i === pts.length - 1 ? 14 : 9} fill={theme.bg} stroke={theme.accent} strokeWidth={5} />
              <text x={p.x} y={H + 46} fill={theme.muted} fontSize={28} fontWeight={500} textAnchor="middle" fontFamily={theme.bodyFont}>{items[i].label}</text>
            </g>
          );
        })}
      </svg>
      <div style={{ marginTop: 40, display: "flex", alignItems: "baseline", gap: 20, ...riseStyle(done, 16) }}>
        <div style={{ fontSize: 56, fontWeight: 800, color: theme.text, fontVariantNumeric: "tabular-nums" }}>
          {scene.prefix}{formatValue(last.value, locale, decimalsOf(last.value), unit)}{scene.suffix}
        </div>
        <div style={{ fontSize: 32, fontWeight: 600, color: rising ? "#34D399" : "#F87171" }}>
          {rising ? "↑" : "↓"} {items[0].value ? `${Math.abs(((last.value - items[0].value) / items[0].value) * 100).toFixed(0)}%` : ""}
        </div>
        <div style={{ fontSize: 30, color: theme.muted }}>{last.label}</div>
      </div>
    </div>
  );
};

const Donut: React.FC<SceneProps> = ({ scene, theme, locale, dur, cue = 0 }) => {
  const value = Math.max(0, Math.min(100, scene.value ?? 0));
  const len = Math.min(46, Math.max(16, (dur - cue) * 0.55));
  const draw = useReveal(4 + cue, len);
  const fade = useReveal(0, 16);
  const size = 580;
  const r = 230;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ position: "relative", width: size, height: size, opacity: fade }}>
        <svg width={size} height={size}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={theme.cardBorder} strokeWidth={56} />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={theme.accent} strokeWidth={56} pathLength={1} strokeDasharray={1}
            strokeDashoffset={1 - (value / 100) * draw} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Counter value={value} prefix="" suffix="%" locale={locale} start={4 + cue} length={len} size={140} color={theme.text} font={theme.titleFont} muted={theme.muted} />
        </div>
      </div>
      <div style={{ marginTop: 52, width: W }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 60, 44, 1, 20)} delay={12} weight={600} />
      </div>
    </div>
  );
};

const CompareColumn: React.FC<{ it: { label: string; value: number }; i: number; max: number; scene: MotionScene; theme: Theme; locale: string; cue: number }> = ({ it, i, max, scene, theme, locale, cue }) => {
  const g = useReveal(10 + cue + i * 6, 34);
  const fade = useReveal(i * 4, 16);
  const win = it.value === max;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", ...riseStyle(fade, 20) }}>
      <div style={{ height: 520, width: 170, display: "flex", alignItems: "flex-end", marginBottom: 28 }}>
        <div style={{ width: "100%", height: `${(it.value / max) * 100 * g}%`, borderRadius: 16, background: win ? theme.accent : `${theme.muted}44` }} />
      </div>
      <div style={{ fontSize: fitFont(String(it.value) + scene.suffix, 80, 50, 4, 5), fontWeight: 800, color: win ? theme.text : theme.muted, fontFamily: theme.titleFont, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
        {scene.prefix}{formatValue(it.value * g, locale, decimalsOf(it.value), Boolean(scene.suffix.trim()))}{scene.suffix}
      </div>
      <div style={{ fontSize: 34, color: theme.muted, fontWeight: 500, marginTop: 8, textAlign: "center" }}>{it.label}</div>
    </div>
  );
};

const Comparison: React.FC<SceneProps> = ({ scene, theme, locale, cue = 0 }) => {
  const [a, b] = scene.items as { label: string; value: number }[];
  const max = Math.max(a.value, b.value, 1);
  const change = a.value ? ((b.value - a.value) / Math.abs(a.value)) * 100 : null;
  const tail = useReveal(40, 18);
  return (
    <div style={{ width: W }}>
      <Title text={scene.headline} theme={theme} />
      <div style={{ display: "flex", gap: 80 }}>
        <CompareColumn it={a} i={0} max={max} scene={scene} theme={theme} locale={locale} cue={cue} />
        <CompareColumn it={b} i={1} max={max} scene={scene} theme={theme} locale={locale} cue={cue} />
      </div>
      {change !== null && isFinite(change) && (
        <div style={{ marginTop: 40, textAlign: "center", fontSize: 40, fontWeight: 700, color: change >= 0 ? "#34D399" : "#F87171", ...riseStyle(tail, 14) }}>
          {change >= 0 ? "↑ +" : "↓ "}{Math.abs(change).toFixed(Math.abs(change) < 10 ? 1 : 0)}%
        </div>
      )}
    </div>
  );
};

const ListRow: React.FC<{ label: string; i: number; delay: number; theme: Theme }> = ({ label, i, delay, theme }) => {
  const p = useReveal(delay, 18);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 28, padding: "28px 0", borderBottom: `2px solid ${theme.cardBorder}`, opacity: p, transform: `translateX(${(1 - p) * 30}px)` }}>
      <div style={{ flexShrink: 0, width: 64, fontSize: 40, fontWeight: 800, color: theme.accent, fontVariantNumeric: "tabular-nums" }}>{String(i + 1).padStart(2, "0")}</div>
      <div style={{ fontSize: 46, fontWeight: 600, color: theme.text, lineHeight: 1.15 }}>{label}</div>
    </div>
  );
};

const List: React.FC<SceneProps> = ({ scene, theme, dur }) => {
  const gap = Math.max(8, Math.floor((dur * 0.5) / Math.max(1, scene.items.length)));
  return (
    <div style={{ width: W }}>
      <Title text={scene.headline} theme={theme} />
      {scene.items.map((it, i) => <ListRow key={i} label={it.label} i={i} delay={12 + i * gap} theme={theme} />)}
    </div>
  );
};

const IconScene: React.FC<SceneProps> = ({ scene, theme, cue = 0 }) => {
  const fade = useReveal(0, 18);
  const draw = useReveal(6 + cue, 36);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ width: 340, height: 340, borderRadius: "50%", background: theme.card, border: `2px solid ${theme.cardBorder}`, display: "flex", alignItems: "center", justifyContent: "center", ...riseStyle(fade, 20) }}>
        <DrawIcon name={scene.icon} size={180} color={theme.accent} progress={draw} strokeWidth={1.5} />
      </div>
      <div style={{ marginTop: 64, width: W }}>
        <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 86, 58, 1.5, 16)} delay={10} emphasis={scene.emphasis} />
      </div>
    </div>
  );
};

const Quote: React.FC<SceneProps> = ({ scene, theme }) => {
  const mark = useReveal(0, 18);
  return (
    <div style={{ width: W }}>
      <div style={{ fontSize: 260, lineHeight: 0.6, height: 120, fontFamily: "Georgia, serif", color: theme.accent, ...riseStyle(mark, 16) }}>“</div>
      <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 84, 60, 0.6, 40)} delay={6} stagger={2} align="left" weight={600} upper={false} />
    </div>
  );
};

const Outro: React.FC<SceneProps> = ({ scene, theme }) => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: W }}>
    <Words text={scene.headline} theme={theme} size={fitFont(scene.headline, 110, 74, 2, 14)} delay={4} stagger={3} emphasis={scene.emphasis || scene.headline.split(" ").slice(-1)[0]} />
    <Rule theme={theme} delay={16} width={160} center />
    <Sub text={scene.sub} theme={theme} delay={20} />
  </div>
);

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
