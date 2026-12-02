import type { MotionScene } from "../motion/types";
import type { TourMove } from "../tour/types";
import type { TemplateName, WordData } from "../types";

export type CaptionStyle = "word" | "phrase";

export type Layout = "speaker" | "speaker_icon" | "speaker_stat" | "split" | "cutaway" | "broll";

/** layout "broll": `photo` = index into THProps.photos, `move` = camera move over it. */
export type THScene = MotionScene & { layout: Layout; photo?: number; move?: TourMove };

/** A listing photo used as B-roll. aspect = width / height. */
export type BrollPhoto = { src: string; aspect: number; label: string };

export type THProps = {
  composition?: "TalkingHead";
  fps: number;
  durationInFrames: number;
  template: TemplateName;
  locale: string;
  /** Prepared speaker footage (9:16). null = placeholder (previews). */
  videoSrc: string | null;
  /** Vertical position of the speaker's face, 0 = top, 1 = bottom. */
  faceY: number;
  showCaptions: boolean;
  /** "word": one word at a time + big opening/closing words + stacked titles (default for new videos);
   *  "phrase": short phrases building up word by word. */
  captionStyle?: CaptionStyle;
  scenes: THScene[];
  words: WordData[];
  photos?: BrollPhoto[];
  /** Music bed; ducked under the voice. src "builtin:<track>" = renderer/public/music/<track>.mp3. */
  music?: { src: string; volume: number } | null;
  /** Frames where pauses or stumbles were cut out: the framing switches there, like an editor's jump cut. */
  jumpFrames?: number[];
};
