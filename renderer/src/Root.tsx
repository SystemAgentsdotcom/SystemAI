import React from "react";
import { Composition } from "remotion";
import { MotionVideo } from "./motion/MotionVideo";
import type { MotionProps, MotionScene } from "./motion/types";
import { TalkingHead } from "./talking/TalkingHead";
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
  { type: "hook", headline: "Bisnis Digital Tumbuh Pesat", sub: "Data penjualan 2021–2025", emphasis: "Pesat", motion: "blur", accents: [{ kind: "icon", word: "", text: "store", frame: 24 }, { kind: "word", word: "", text: "Pesat", frame: 44 }] },
  { type: "stat", headline: "Kenaikan penjualan tahun ini", value: 35, suffix: "%" },
  { type: "bar_chart", headline: "Pendapatan per kanal", suffix: " M", items: [{ label: "Toko", value: 1.2 }, { label: "Web", value: 2.8 }, { label: "App", value: 4.1 }, { label: "Mitra", value: 1.9 }] },
  { type: "line_chart", headline: "Pengguna aktif per tahun", suffix: " jt", items: [{ label: "2021", value: 1.1 }, { label: "2022", value: 1.8 }, { label: "2023", value: 2.4 }, { label: "2024", value: 3.9 }, { label: "2025", value: 5.2 }] },
  { type: "donut", headline: "Transaksi lewat ponsel", value: 72 },
  { type: "comparison", headline: "Biaya sebelum vs sesudah", prefix: "Rp", suffix: " jt", items: [{ label: "2024", value: 120 }, { label: "2025", value: 84 }] },
  { type: "list", headline: "Tiga kunci sukses", items: [{ label: "Fokus ke pelanggan", value: null }, { label: "Otomasi proses", value: null }, { label: "Data jadi keputusan", value: null }] },
  { type: "icon", headline: "Keamanan data jadi prioritas", icon: "lock-keyhole", emphasis: "prioritas", motion: "zoom" },
  { type: "kinetic", headline: "Kecepatan adalah segalanya", emphasis: "segalanya", motion: "slide", accents: [{ kind: "number", word: "", text: "3x", frame: 8 * 120 + 30 }, { kind: "icon", word: "", text: "rocket", frame: 8 * 120 + 50 }] },
  { type: "quote", headline: "Data tanpa cerita hanyalah angka. Cerita tanpa data hanyalah opini." },
  { type: "outro", headline: "Mulai Sekarang Juga", sub: "Ikuti untuk insight berikutnya" },
];

const SCENE = fps * 4;
const sampleProps: MotionProps = {
  fps,
  durationInFrames: SCENE * samples.length,
  template: "modern",
  style: null,
  locale: "id-ID",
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
  style: null,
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
  </>
);
