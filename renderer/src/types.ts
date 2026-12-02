export type TemplateName = "modern" | "bold" | "minimal" | "luxury" | "fresh";

export type SceneData = {
  /** Frame (global) where this scene starts. */
  startFrame: number;
  /** Frames until the next scene starts (the exit transition overlaps the next scene). */
  durationInFrames: number;
  title: string;
  bullets: string[];
  /** URL of the page render or the main image on the page. */
  image: string | null;
  /** width / height of the image. */
  imageAspect: number;
  pageNumber: number;
};

export type WordData = {
  text: string;
  startFrame: number;
  endFrame: number;
};

export type VideoProps = {
  fps: number;
  durationInFrames: number;
  template: TemplateName;
  audioSrc: string | null;
  docTitle: string;
  scenes: SceneData[];
  words: WordData[];
};
