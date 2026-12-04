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

export type Motion = "rise" | "slide" | "zoom" | "reveal" | "blur" | "wipe" | "whip" | "iris" | "flash" | "glitch";

/** How the words of a scene animate in. */
export type TextFx = "pop" | "slam" | "letters" | "type" | "glitch" | "wave";

/** Overall animation intensity of a video. */
export type Energy = "calm" | "dynamic" | "hype";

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
  text_fx?: TextFx;
  accents?: Accent[];
  /** Global frame when the main element should appear (e.g. on the spoken number). */
  cueFrame?: number;
};

export type MotionProps = {
  fps: number;
  durationInFrames: number;
  template: TemplateName;
  energy?: Energy;
  locale: string;
  audioSrc: string | null;
  showCaptions: boolean;
  scenes: MotionScene[];
  words: WordData[];
};
