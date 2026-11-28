import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMontserrat } from "@remotion/google-fonts/Montserrat";
import { loadFont as loadFraunces } from "@remotion/google-fonts/Fraunces";
import { loadFont as loadDMSans } from "@remotion/google-fonts/DMSans";
import { loadFont as loadInstrumentSerif } from "@remotion/google-fonts/InstrumentSerif";
import { loadFont as loadOswald } from "@remotion/google-fonts/Oswald";
import { loadFont as loadManrope } from "@remotion/google-fonts/Manrope";
import type { TemplateName } from "./types";

const inter = loadInter("normal", { weights: ["400", "600", "800"], subsets: ["latin"] });
const montserrat = loadMontserrat("normal", { weights: ["600", "900"], subsets: ["latin"] });
const fraunces = loadFraunces("normal", { weights: ["600", "800"], subsets: ["latin"] });
const dmSans = loadDMSans("normal", { weights: ["400", "700"], subsets: ["latin"] });
const instrumentSerif = loadInstrumentSerif("italic", { weights: ["400"], subsets: ["latin"] });
const oswald = loadOswald("normal", { weights: ["500", "700"], subsets: ["latin"] });
const manrope = loadManrope("normal", { weights: ["500", "800"], subsets: ["latin"] });

const FONTS: Record<string, { family: string; weight: number }> = {
  inter: { family: inter.fontFamily, weight: 800 },
  montserrat: { family: montserrat.fontFamily, weight: 900 },
  fraunces: { family: fraunces.fontFamily, weight: 800 },
  dmsans: { family: dmSans.fontFamily, weight: 700 },
  oswald: { family: oswald.fontFamily, weight: 700 },
  manrope: { family: manrope.fontFamily, weight: 800 },
};

/** Look derived from a reference video (sent by the backend as props.style). */
export type StyleOverride = {
  name: string;
  bg: string;
  bg2: string;
  text: string;
  muted: string;
  accent: string;
  accent2: string;
  card: string;
  cardBorder: string;
  dark: boolean;
  titleFont: string;
  bodyFont: string;
  emphasis: "color" | "serif_italic";
  uppercase: boolean;
  backdrop: "glow" | "rays" | "plain";
};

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

export const themeFromStyle = (s: StyleOverride): Theme => {
  const title = FONTS[s.titleFont] ?? FONTS.inter;
  const body = FONTS[s.bodyFont] ?? FONTS.inter;
  return {
    name: s.dark ? "modern" : "minimal",
    light: !s.dark,
    backdrop: s.backdrop,
    emphasisFont: s.emphasis === "serif_italic" ? instrumentSerif.fontFamily : undefined,
    bg: s.bg,
    bg2: s.bg2,
    text: s.text,
    muted: s.muted,
    accent: s.accent,
    accent2: s.accent2,
    card: s.card,
    cardBorder: s.cardBorder,
    titleFont: title.family,
    bodyFont: body.family,
    titleWeight: title.weight,
    titleUpper: s.uppercase,
    captionUpper: s.uppercase,
    captionText: s.text,
    captionActive: s.accent,
    captionBg: s.dark ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.85)",
    captionStroke: null,
  };
};
