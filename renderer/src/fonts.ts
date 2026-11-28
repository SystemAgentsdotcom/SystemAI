import { loadFont as anton } from "@remotion/google-fonts/Anton";
import { loadFont as bebasNeue } from "@remotion/google-fonts/BebasNeue";
import { loadFont as dmSans } from "@remotion/google-fonts/DMSans";
import { loadFont as dmSerifDisplay } from "@remotion/google-fonts/DMSerifDisplay";
import { loadFont as fraunces } from "@remotion/google-fonts/Fraunces";
import { loadFont as instrumentSerif } from "@remotion/google-fonts/InstrumentSerif";
import { loadFont as inter } from "@remotion/google-fonts/Inter";
import { loadFont as lora } from "@remotion/google-fonts/Lora";
import { loadFont as manrope } from "@remotion/google-fonts/Manrope";
import { loadFont as montserrat } from "@remotion/google-fonts/Montserrat";
import { loadFont as nunito } from "@remotion/google-fonts/Nunito";
import { loadFont as oswald } from "@remotion/google-fonts/Oswald";
import { loadFont as outfit } from "@remotion/google-fonts/Outfit";
import { loadFont as playfairDisplay } from "@remotion/google-fonts/PlayfairDisplay";
import { loadFont as plusJakartaSans } from "@remotion/google-fonts/PlusJakartaSans";
import { loadFont as poppins } from "@remotion/google-fonts/Poppins";
import { loadFont as raleway } from "@remotion/google-fonts/Raleway";
import { loadFont as rubik } from "@remotion/google-fonts/Rubik";
import { loadFont as sora } from "@remotion/google-fonts/Sora";
import { loadFont as spaceGrotesk } from "@remotion/google-fonts/SpaceGrotesk";

/**
 * Fonts a brand kit can use (keep the names in sync with backend/app/services/brands.py and
 * frontend/src/lib/api.ts). Each font is only downloaded when a video actually uses it.
 * `weights`: the weights it has between 400 and 900; `title`: the weight used for headlines.
 */
type Loader = (style: "normal", options: { weights: string[]; subsets: string[] }) => { fontFamily: string };
const FONTS: Record<string, { load: Loader; weights: string[]; title: number }> = {
  Inter: { load: inter as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  Montserrat: { load: montserrat as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 900 },
  Poppins: { load: poppins as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  "DM Sans": { load: dmSans as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 700 },
  Manrope: { load: manrope as Loader, weights: ["400", "500", "600", "700", "800"], title: 800 },
  "Plus Jakarta Sans": { load: plusJakartaSans as Loader, weights: ["400", "500", "600", "700", "800"], title: 800 },
  Outfit: { load: outfit as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  Sora: { load: sora as Loader, weights: ["400", "500", "600", "700", "800"], title: 800 },
  "Space Grotesk": { load: spaceGrotesk as Loader, weights: ["400", "500", "600", "700"], title: 700 },
  Rubik: { load: rubik as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  Raleway: { load: raleway as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  Nunito: { load: nunito as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  Oswald: { load: oswald as Loader, weights: ["400", "500", "600", "700"], title: 700 },
  "Bebas Neue": { load: bebasNeue as Loader, weights: ["400"], title: 400 },
  Anton: { load: anton as Loader, weights: ["400"], title: 400 },
  Fraunces: { load: fraunces as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  "Playfair Display": { load: playfairDisplay as Loader, weights: ["400", "500", "600", "700", "800", "900"], title: 800 },
  Lora: { load: lora as Loader, weights: ["400", "500", "600", "700"], title: 700 },
  "DM Serif Display": { load: dmSerifDisplay as Loader, weights: ["400"], title: 400 },
};

const loaded = new Map<string, string>();

/** Starts loading a brand font (once) and returns its CSS family and headline weight. */
export const loadBrandFont = (name: string): { family: string; title: number } => {
  const font = FONTS[name] ?? FONTS.Inter;
  const key = FONTS[name] ? name : "Inter";
  let family = loaded.get(key);
  if (!family) {
    family = font.load("normal", { weights: font.weights, subsets: ["latin", "latin-ext"] }).fontFamily;
    loaded.set(key, family);
  }
  return { family, title: font.title };
};

let serif: string | null = null;
/** Serif italic used for emphasised words when a brand kit asks for it. */
export const emphasisSerif = (): string => {
  if (!serif) serif = instrumentSerif("italic", { weights: ["400"], subsets: ["latin", "latin-ext"] }).fontFamily;
  return serif;
};
