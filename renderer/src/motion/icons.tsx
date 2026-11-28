import React from "react";
import { icons as lucideIcons } from "lucide";

/** Line icons on a 24×24 grid (stroke only), drawn on with pathLength animation. */
export const ICON_PATHS: Record<string, string[]> = {
  trending_up: ["M3 17l6-6 4 4 8-8", "M14 7h7v7"],
  trending_down: ["M3 7l6 6 4-4 8 8", "M14 17h7v-7"],
  money: ["M2 6h20v12H2z", "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6", "M6 12h.01M18 12h.01"],
  users: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 3a4 4 0 1 0 0 8a4 4 0 0 0 0-8", "M22 21v-2a4 4 0 0 0-3-3.9", "M16 3.1a4 4 0 0 1 0 7.8"],
  globe: ["M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20", "M2 12h20", "M12 2c3 3 4.5 6.5 4.5 10S15 19 12 22c-3-3-4.5-6.5-4.5-10S9 5 12 2z"],
  clock: ["M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20", "M12 6v6l4 2"],
  target: ["M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20", "M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12", "M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4"],
  rocket: ["M12 15l-3-3a20 20 0 0 1 9-9c2 0 3 1 3 3a20 20 0 0 1-9 9z", "M9 12H5s.5-3 2-4 4 0 4 0", "M12 15v4s3-.5 4-2 0-4 0-4", "M5 16c-1.5 1.5-2 5-2 5s3.5-.5 5-2"],
  lightbulb: ["M9 18h6", "M10 22h4", "M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z"],
  shield: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "M9 12l2 2 4-4"],
  heart: ["M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"],
  star: ["M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"],
  check: ["M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20", "M7.5 12.5l3 3 6-7"],
  warning: ["M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", "M12 9v4", "M12 17h.01"],
  calendar: ["M3 5h18v17H3z", "M16 2v5", "M8 2v5", "M3 10h18", "M8 15h3"],
  building: ["M4 22V4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v18", "M2 22h20", "M9 6h2M13 6h2M9 10h2M13 10h2M9 14h2M13 14h2", "M10 22v-4h4v4"],
  phone: ["M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z", "M11 18h2"],
  leaf: ["M11 20A7 7 0 0 1 4 13c0-6 6-10 16-10 0 10-4 16-9 17z", "M4 21c3-5 6-8 11-11"],
  cart: ["M3 3h2l2.4 12.3a2 2 0 0 0 2 1.7h8.7a2 2 0 0 0 2-1.6L22 7H6", "M9 20a1 1 0 1 0 0 2a1 1 0 0 0 0-2", "M18 20a1 1 0 1 0 0 2a1 1 0 0 0 0-2"],
  gear: ["M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6", "M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"],
  chart: ["M3 3v18h18", "M7 16v2M12 11v7M17 6v12"],
  bolt: ["M13 2L3 14h9l-1 8 10-12h-9z"],
};

type Props = { name: string; size: number; color: string; progress: number; strokeWidth?: number; glow?: string };

/** Icon whose strokes draw themselves as progress goes 0→1. */
/** "badge-dollar-sign" → "BadgeDollarSign" (Lucide's export names). */
const pascal = (kebab: string) => kebab.split("-").map((p) => (p ? p[0].toUpperCase() + p.slice(1) : "")).join("");

type Node = [string, Record<string, string | number>];

/** Shapes of an icon: a Lucide icon (≈2,000, chosen by the planner) or one of the original hand-drawn ones. */
const iconNodes = (name: string): Node[] => {
  const lucide = (lucideIcons as Record<string, unknown>)[pascal(name)] as Node[] | undefined;
  if (Array.isArray(lucide)) return lucide;
  return (ICON_PATHS[name] ?? ICON_PATHS.lightbulb).map((d) => ["path", { d }] as Node);
};

export const DrawIcon: React.FC<Props> = ({ name, size, color, progress, strokeWidth = 1.6, glow }) => {
  const nodes = iconNodes(name);
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} style={{ overflow: "visible", filter: glow ? `drop-shadow(0 0 18px ${glow})` : undefined }}>
      {nodes.map(([tag, attrs], i) => {
        const p = Math.max(0, Math.min(1, progress * nodes.length - i * 0.6));
        return React.createElement(tag, {
          ...attrs,
          key: i,
          pathLength: 1,
          fill: "none",
          stroke: color,
          strokeWidth,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          strokeDasharray: 1,
          strokeDashoffset: 1 - p,
        });
      })}
    </svg>
  );
};
