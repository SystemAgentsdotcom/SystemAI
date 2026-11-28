import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMontserrat } from "@remotion/google-fonts/Montserrat";
import { loadFont as loadFraunces } from "@remotion/google-fonts/Fraunces";
import { loadFont as loadDMSans } from "@remotion/google-fonts/DMSans";
import { emphasisSerif, loadBrandFont } from "./fonts";
import type { TemplateName } from "./types";

const inter = loadInter("normal", { weights: ["400", "600", "800"], subsets: ["latin"] });
const montserrat = loadMontserrat("normal", { weights: ["600", "900"], subsets: ["latin"] });
const fraunces = loadFraunces("normal", { weights: ["600", "800"], subsets: ["latin"] });
const dmSans = loadDMSans("normal", { weights: ["400", "700"], subsets: ["latin"] });

export type Theme = {
  name: TemplateName;
  light?: boolean;
  backdrop?: "glow" | "rays" | "plain";
  /** Font for the emphasised word (serif italic accents); undefined = accent colour only. */
  emphasisFont?: string;
  bg: string;
  bg2: string;
  text: string;
  muted: string;
  accent: string;
  accent2: string;
  card: string;
  cardBorder: string;
  titleFont: string;
  bodyFont: string;
  titleWeight: number;
  titleUpper: boolean;
  captionUpper: boolean;
  captionText: string;
  captionActive: string;
  captionBg: string;
  captionStroke: string | null;
};

export const THEMES: Record<TemplateName, Theme> = {
  modern: {
    name: "modern",
    bg: "#090A1A",
    bg2: "#1B1240",
    text: "#F5F3FF",
    muted: "#A5A1C9",
    accent: "#8B5CF6",
    accent2: "#22D3EE",
    card: "rgba(255,255,255,0.06)",
    cardBorder: "rgba(255,255,255,0.14)",
    titleFont: inter.fontFamily,
    bodyFont: inter.fontFamily,
    titleWeight: 800,
    titleUpper: false,
    captionUpper: false,
    captionText: "#FFFFFF",
    captionActive: "#22D3EE",
    captionBg: "rgba(9,10,26,0.72)",
    captionStroke: null,
  },
  bold: {
    name: "bold",
    bg: "#050505",
    bg2: "#1A1A1A",
    text: "#FFFFFF",
    muted: "#BDBDBD",
    accent: "#FACC15",
    accent2: "#FF3D3D",
    card: "#111111",
    cardBorder: "#FACC15",
    titleFont: montserrat.fontFamily,
    bodyFont: montserrat.fontFamily,
    titleWeight: 900,
    titleUpper: true,
    captionUpper: true,
    captionText: "#FFFFFF",
    captionActive: "#FACC15",
    captionBg: "transparent",
    captionStroke: "#000000",
  },
  minimal: {
    name: "minimal",
    bg: "#F4F1EA",
    bg2: "#E8E2D5",
    text: "#1C1B19",
    muted: "#6B665C",
    accent: "#FF5A36",
    accent2: "#2B59C3",
    card: "#FFFFFF",
    cardBorder: "rgba(28,27,25,0.10)",
    titleFont: fraunces.fontFamily,
    bodyFont: dmSans.fontFamily,
    titleWeight: 800,
    titleUpper: false,
    captionUpper: false,
    captionText: "#1C1B19",
    captionActive: "#FF5A36",
    captionBg: "rgba(255,255,255,0.85)",
    captionStroke: null,
  },
};

export const getTheme = (name: string): Theme => {
  const t = THEMES[(name as TemplateName) in THEMES ? (name as TemplateName) : "modern"];
  return { ...t, light: t.name === "minimal", backdrop: "glow" };
};

/** A brand kit from the website (props.brand); the renderer derives a full theme from it. */
export type BrandLook = {
  bg: string;
  text: string;
  accent: string;
  accent2: string;
  title_font: string;
  body_font: string;
  uppercase: boolean;
  subtitle_style: "box" | "outline";
  backdrop: "glow" | "rays" | "plain";
  emphasis: "color" | "serif_italic";
};

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: number[]) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
/** a blended towards b by t (0..1). */
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
};
const rgba = (hex: string, alpha: number) => `rgba(${rgb(hex).join(",")},${alpha})`;
/** Relative luminance 0 (black) .. 1 (white). */
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const themeFromBrand = (b: BrandLook): Theme => {
  const light = luminance(b.bg) > 0.4;
  const outline = b.subtitle_style === "outline";
  const title = loadBrandFont(b.title_font);
  const body = loadBrandFont(b.body_font);
  return {
    // "bold" turns on the outlined captions and sharper chart bars; light/dark is set below.
    name: outline ? "bold" : light ? "minimal" : "modern",
    light,
    backdrop: b.backdrop,
    emphasisFont: b.emphasis === "serif_italic" ? emphasisSerif() : undefined,
    bg: b.bg,
    bg2: light ? mix(b.bg, b.text, 0.07) : mix(b.bg, b.accent, 0.14),
    text: b.text,
    muted: mix(b.text, b.bg, 0.38),
    accent: b.accent,
    accent2: b.accent2,
    card: light ? (luminance(b.bg) > 0.9 ? mix(b.bg, b.text, 0.04) : "#FFFFFF") : outline ? mix(b.bg, b.text, 0.05) : "rgba(255,255,255,0.06)",
    cardBorder: outline ? b.accent : light ? rgba(b.text, 0.1) : "rgba(255,255,255,0.14)",
    titleFont: title.family,
    bodyFont: body.family,
    titleWeight: title.title,
    titleUpper: b.uppercase,
    captionUpper: b.uppercase,
    captionText: light ? b.text : "#FFFFFF",
    captionActive: b.accent,
    captionBg: outline ? "transparent" : light ? "rgba(255,255,255,0.85)" : rgba(b.bg, 0.72),
    captionStroke: outline ? (light ? "#FFFFFF" : "#000000") : null,
  };
};

/** Theme for a render: the brand kit when one is sent, otherwise the built-in theme. */
export const resolveTheme = (template: string, brand?: BrandLook | null): Theme =>
  brand ? themeFromBrand(brand) : getTheme(template);
