import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMontserrat } from "@remotion/google-fonts/Montserrat";
import { loadFont as loadFraunces } from "@remotion/google-fonts/Fraunces";
import { loadFont as loadDMSans } from "@remotion/google-fonts/DMSans";
import { loadFont as loadPlayfair } from "@remotion/google-fonts/PlayfairDisplay";
import { loadFont as loadPoppins } from "@remotion/google-fonts/Poppins";
import type { TemplateName } from "./types";

const inter = loadInter("normal", { weights: ["400", "600", "800"], subsets: ["latin"] });
const montserrat = loadMontserrat("normal", { weights: ["600", "900"], subsets: ["latin"] });
const fraunces = loadFraunces("normal", { weights: ["600", "800"], subsets: ["latin"] });
const dmSans = loadDMSans("normal", { weights: ["400", "700"], subsets: ["latin"] });
const playfair = loadPlayfair("normal", { weights: ["600", "800"], subsets: ["latin"] });
const poppins = loadPoppins("normal", { weights: ["400", "600", "800"], subsets: ["latin"] });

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
  // Black and gold with a serif title: premium property, finance, personal brands.
  luxury: {
    name: "luxury",
    backdrop: "rays",
    emphasisFont: playfair.fontFamily,
    bg: "#0B0A08",
    bg2: "#2A2214",
    text: "#F8F1E3",
    muted: "#B9AE97",
    accent: "#D4AF37",
    accent2: "#F2D98B",
    card: "rgba(212,175,55,0.08)",
    cardBorder: "rgba(212,175,55,0.45)",
    titleFont: playfair.fontFamily,
    bodyFont: inter.fontFamily,
    titleWeight: 800,
    titleUpper: false,
    captionUpper: false,
    captionText: "#F8F1E3",
    captionActive: "#D4AF37",
    captionBg: "rgba(11,10,8,0.7)",
    captionStroke: null,
  },
  // Bright and friendly: tips, education, lifestyle, health.
  fresh: {
    name: "fresh",
    light: true,
    backdrop: "glow",
    bg: "#F2FBF8",
    bg2: "#D9F3EC",
    text: "#0F2A2E",
    muted: "#4D6B6E",
    accent: "#10B981",
    accent2: "#3B82F6",
    card: "#FFFFFF",
    cardBorder: "rgba(15,42,46,0.10)",
    titleFont: poppins.fontFamily,
    bodyFont: poppins.fontFamily,
    titleWeight: 800,
    titleUpper: false,
    captionUpper: false,
    captionText: "#0F2A2E",
    captionActive: "#10B981",
    captionBg: "rgba(255,255,255,0.9)",
    captionStroke: null,
  },
};

export const TEMPLATE_NAMES = Object.keys(THEMES) as TemplateName[];

export const getTheme = (name: string): Theme => {
  const t = THEMES[(name as TemplateName) in THEMES ? (name as TemplateName) : "modern"];
  return { ...t, light: t.light ?? t.name === "minimal", backdrop: t.backdrop ?? "glow" };
};
