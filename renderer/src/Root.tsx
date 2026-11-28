import React from "react";
import { Composition } from "remotion";
import { MotionVideo } from "./motion/MotionVideo";
import type { MotionProps, MotionScene } from "./motion/types";
import { TalkingHead } from "./talking/TalkingHead";
import { PropertyTour } from "./tour/PropertyTour";
import type { TourProps } from "./tour/types";
import type { THProps, THScene } from "./talking/types";

const fps = 30;

const base: Omit<MotionScene, "type" | "startFrame" | "durationInFrames"> = {
  headline: "",
  sub: "",
  emphasis: "",
  value: null,
  prefix: "",
  suffix: "",
  items: [],
  icon: "lightbulb",
};

// One sample of every scene type, 4 s each, for previews and visual tests.
const samples: Partial<MotionScene>[] = [
  { type: "hook", headline: "Home Prices Are Rising Fast", sub: "Market data 2021–2025", emphasis: "Fast", motion: "blur", accents: [{ kind: "icon", word: "", text: "house", frame: 24 }, { kind: "word", word: "", text: "Fast", frame: 44 }] },
  { type: "stat", headline: "Price growth this year", value: 35, suffix: "%" },
  { type: "bar_chart", headline: "Sales by neighborhood", prefix: "$", suffix: "M", items: [{ label: "North", value: 1.2 }, { label: "East", value: 2.8 }, { label: "Downtown", value: 4.1 }, { label: "West", value: 1.9 }] },
  { type: "line_chart", headline: "Homes sold per year", suffix: "K", items: [{ label: "2021", value: 1.1 }, { label: "2022", value: 1.8 }, { label: "2023", value: 2.4 }, { label: "2024", value: 3.9 }, { label: "2025", value: 5.2 }] },
  { type: "donut", headline: "Buyers who start online", value: 72 },
  { type: "comparison", headline: "Days on market, before vs after", items: [{ label: "2024", value: 48 }, { label: "2025", value: 21 }] },
  { type: "list", headline: "Three keys to selling fast", items: [{ label: "Price it right", value: null }, { label: "Great photos", value: null }, { label: "Answer leads quickly", value: null }] },
  { type: "icon", headline: "Your data stays private", icon: "lock-keyhole", emphasis: "private", motion: "zoom" },
  { type: "kinetic", headline: "Speed is everything", emphasis: "everything", motion: "slide", accents: [{ kind: "number", word: "", text: "3x", frame: 8 * 120 + 30 }, { kind: "icon", word: "", text: "rocket", frame: 8 * 120 + 50 }] },
  { type: "quote", headline: "Data without a story is just numbers. A story without data is just an opinion." },
  { type: "outro", headline: "Book Your Tour Today", sub: "Follow for more market insights" },
];

const SCENE = fps * 4;
const sampleProps: MotionProps = {
  fps,
  durationInFrames: SCENE * samples.length,
  template: "modern",
  locale: "en-US",
  audioSrc: null,
  showCaptions: false,
  scenes: samples.map((s, i) => ({ ...base, ...s, startFrame: i * SCENE, durationInFrames: SCENE }) as MotionScene),
  words: [],
};

// Talking-head preview: one beat per layout over a placeholder speaker.
const thLayouts: THScene["layout"][] = ["speaker", "speaker_stat", "split", "speaker_icon", "cutaway"];
const thSceneProps: THProps = {
  fps,
  durationInFrames: SCENE * thLayouts.length,
  template: "modern",
  locale: "en-US",
  videoSrc: null,
  faceY: 0.36,
  showCaptions: true,
  scenes: thLayouts.map((layout, i) => ({
    ...base,
    ...samples[[0, 1, 3, 7, 8][i]],
    type: layout === "split" ? "line_chart" : layout === "speaker_stat" ? "stat" : layout === "speaker_icon" ? "icon" : "kinetic",
    layout,
    startFrame: i * SCENE,
    durationInFrames: SCENE,
  }) as THScene),
  words: "I close five to eight deals a month and every one of those comes from my Instagram DMs so does that mean cold calling is officially dead".split(" ").map((text, i) => ({
    text,
    startFrame: 6 + i * 22,
    endFrame: 6 + i * 22 + 18,
  })),
};

const metadata = ({ props }: { props: { durationInFrames: number; fps: number } }) => ({
  durationInFrames: Math.max(1, Math.round(props.durationInFrames)),
  fps: props.fps || fps,
});

// Property tour preview: no photos are bundled, so the studio shows the title over black.
const tourSampleProps: TourProps = {
  composition: "PropertyTour",
  fps,
  width: 1080,
  height: 1920,
  durationInFrames: fps * 6,
  shots: [],
  transition: "crossfade",
  transitionFrames: 18,
  look: "cinematic",
  grain: true,
  letterbox: false,
  music: null,
  sfx: false,
  title: "Modern Family Home",
  subtitle: "Jakarta Selatan · 4 BR",
  outro: "Schedule a viewing",
};

const tourMetadata = ({ props }: { props: TourProps }) => ({
  durationInFrames: Math.max(1, Math.round(props.durationInFrames)),
  fps: props.fps || fps,
  width: props.width || 1080,
  height: props.height || 1920,
});

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="MotionVideo"
      component={MotionVideo}
      width={1080}
      height={1920}
      fps={fps}
      durationInFrames={sampleProps.durationInFrames}
      defaultProps={sampleProps}
      calculateMetadata={metadata}
    />
    <Composition
      id="TalkingHead"
      component={TalkingHead}
      width={1080}
      height={1920}
      fps={fps}
      durationInFrames={thSceneProps.durationInFrames}
      defaultProps={thSceneProps}
      calculateMetadata={metadata}
    />
    <Composition
      id="PropertyTour"
      component={PropertyTour}
      width={1080}
      height={1920}
      fps={fps}
      durationInFrames={tourSampleProps.durationInFrames}
      defaultProps={tourSampleProps}
      calculateMetadata={tourMetadata}
    />
  </>
);
