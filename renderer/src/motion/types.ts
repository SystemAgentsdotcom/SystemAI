import type { StyleOverride } from "../themes";
import type { TemplateName, WordData } from "../types";

export type SceneType =
  | "hook"
  | "kinetic"
  | "stat"
  | "bar_chart"
  | "line_chart"
  | "donut"
  | "comparison"
  | "list"
  | "icon"
  | "quote"
  | "outro";

export type Item = { label: string; value: number | null };

export type Motion = "rise" | "slide" | "zoom" | "reveal" | "blur";

/** Small extra that pops in when its trigger word is spoken (frame = global frame). */
export type Accent = { kind: "icon" | "word" | "number"; word: string; text: string; frame?: number };

export type MotionScene = {
  type: SceneType;
  startFrame: number;
  durationInFrames: number;
  headline: string;
  sub: string;
  emphasis: string;
  value: number | null;
  prefix: string;
  suffix: string;
  items: Item[];
  icon: string;
  motion?: Motion;
  accents?: Accent[];
  /** Global frame when the main element should appear (e.g. on the spoken number). */
  cueFrame?: number;
};

export type MotionProps = {
  fps: number;
  durationInFrames: number;
  template: TemplateName;
  /** Look from a reference video; overrides template when present. */
  style?: StyleOverride | null;
  locale: string;
  audioSrc: string | null;
  showCaptions: boolean;
  /** Sound effects (whoosh on scene changes, pop on accents). */
  sfx?: boolean;
  scenes: MotionScene[];
  words: WordData[];
};
