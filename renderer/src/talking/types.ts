import type { StyleOverride } from "../themes";
import type { MotionScene } from "../motion/types";
import type { TemplateName, WordData } from "../types";

export type Layout = "speaker" | "speaker_icon" | "speaker_stat" | "split" | "cutaway";

export type THScene = MotionScene & { layout: Layout };

export type THProps = {
  composition?: "TalkingHead";
  fps: number;
  durationInFrames: number;
  template: TemplateName;
  style?: StyleOverride | null;
  locale: string;
  /** Prepared speaker footage (9:16). null = placeholder (previews). */
  videoSrc: string | null;
  /** Vertical position of the speaker's face, 0 = top, 1 = bottom. */
  faceY: number;
  showCaptions: boolean;
  sfx?: boolean;
  scenes: THScene[];
  words: WordData[];
};
