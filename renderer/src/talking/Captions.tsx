import React, { useMemo } from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { THEMES, type Theme } from "../themes";
import type { WordData } from "../types";
import { CLAMP, EASE } from "../motion/util";

/*
 * Reference-style captions: a short phrase builds up word by word as it is spoken, sitting over the
 * speaker. Key words (numbers, the scene's emphasis, the longest meaningful word) get the accent:
 * an italic serif when the style has serif accents, otherwise the accent colour.
 */

const STOP = new Set(
  "the a an and or of to in on at for with is are was were be been it this that you your i we they he she my our their just so but if as by from not have has had do does did will would can could than then there here what which who about into very really also yang dan di ke dari untuk dengan ini itu adalah pada juga dalam tidak akan bisa kita kami kamu saya".split(" "),
);

type Chunk = { words: WordData[]; start: number; end: number; emph: Set<number> };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

const buildChunks = (words: WordData[], emphasisWords: Set<string>): Chunk[] => {
  const chunks: Chunk[] = [];
  let cur: WordData[] = [];
  const flush = () => {
    if (!cur.length) return;
    const emph = new Set<number>();
    cur.forEach((w, i) => {
      if (/\d/.test(w.text) || emphasisWords.has(norm(w.text))) emph.add(i);
    });
    if (emph.size === 0) {
      // Longest meaningful word of the phrase.
      let best = -1;
      cur.forEach((w, i) => {
        const n = norm(w.text);
        if (n.length >= 5 && !STOP.has(n) && (best === -1 || n.length > norm(cur[best].text).length)) best = i;
      });
      if (best >= 0) emph.add(best);
    }
    chunks.push({ words: cur, start: cur[0].startFrame, end: cur[cur.length - 1].endFrame, emph });
    cur = [];
  };
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (cur.length && prev && w.startFrame - prev.endFrame > 10) flush();
    cur.push(w);
    if (cur.length >= 5 || /[.,!?;:]$/.test(w.text)) flush();
  });
  flush();
  return chunks;
};

export const KineticCaptions: React.FC<{
  words: WordData[];
  theme: Theme;
  emphasisWords: Set<string>;
  /** Vertical centre of the caption block, in px. */
  y: number;
  hidden: boolean;
}> = ({ words, theme, emphasisWords, y, hidden }) => {
  const frame = useCurrentFrame();
  const chunks = useMemo(() => buildChunks(words, emphasisWords), [words, emphasisWords]);
  if (hidden) return null;
  const idx = chunks.findIndex((c, i) => frame >= c.start && frame < Math.min(c.end + 10, chunks[i + 1]?.start ?? Infinity));
  if (idx === -1) return null;
  const chunk = chunks[idx];
  const serif = Boolean(theme.emphasisFont);
  const size = 58;
  return (
    <div style={{ position: "absolute", left: 70, right: 70, top: y, transform: "translateY(-50%)", display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "baseline", columnGap: 16, rowGap: 2 }}>
      {chunk.words.map((w, i) => {
        if (frame < w.startFrame - 2) return null; // words appear as they are spoken
        const p = interpolate(frame, [w.startFrame - 2, w.startFrame + 5], [0, 1], { ...CLAMP, easing: EASE });
        const isEmph = chunk.emph.has(i);
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              opacity: p,
              transform: `translateY(${(1 - p) * 14}px)`,
              filter: p < 1 ? `blur(${(1 - p) * 4}px)` : undefined,
              fontFamily: isEmph && serif ? theme.emphasisFont : theme.bodyFont,
              fontStyle: isEmph && serif ? "italic" : "normal",
              fontWeight: isEmph && serif ? 400 : isEmph ? 800 : 600,
              fontSize: isEmph && serif ? size * 1.25 : isEmph ? size * 1.08 : size,
              color: isEmph && !serif ? theme.accent : "#FFFFFF",
              letterSpacing: isEmph && serif ? 0 : -0.5,
              textShadow: "0 2px 18px rgba(0,0,0,0.55), 0 1px 3px rgba(0,0,0,0.6)",
              lineHeight: 1.15,
            }}
          >
            {w.text}
          </span>
        );
      })}
    </div>
  );
};

// ---------- "One word" style ----------
/*
 * Clean social-media captions: one spoken word at a time in a light italic, and a few big moments in a
 * heavy italic: the opening greeting and closing line ("Hey guys!", "Bye!") and stacked titles beside the
 * speaker's face for punchy lines (the planner's cutaway beats).
 */

export const POP_ORANGE = "#FF6A13";
const HEAVY = THEMES.bold.titleFont; // Montserrat 900
const W = 1080;
const H = 1920;
const SOFT_SHADOW = "0 2px 12px rgba(0,0,0,0.35), 0 1px 2px rgba(0,0,0,0.35)";
const HEAVY_SHADOW = "0 6px 0 rgba(0,0,0,0.10), 0 8px 30px rgba(0,0,0,0.28)";

/** Font size so `text` in the heavy italic fits `width` px (Montserrat Black averages ~0.7 em per character). */
const fit = (text: string, size: number, width: number) => Math.min(size, width / (0.7 * Math.max(1, text.length)));

/** A short opening or closing line shown big instead of word by word. */
export type Hero = { words: WordData[]; start: number; end: number; color: string };

const endsPhrase = (w: WordData) => /[.!?,;:]$/.test(w.text);

/** The greeting at the start and the sign-off at the end, when they are short separate lines. */
export const findHeroes = (words: WordData[], durationInFrames: number, fps = 30): Hero[] => {
  const heroes: Hero[] = [];
  if (!words.length) return heroes;
  // Opening: the first phrase, at most 3 words, ending in punctuation, starting in the first 1.5 s.
  let n = 0;
  while (n < Math.min(3, words.length) && !endsPhrase(words[n])) n++;
  if (n < 3 && n < words.length && words[0].startFrame < fps * 1.5) {
    const ws = words.slice(0, n + 1);
    heroes.push({ words: ws, start: ws[0].startFrame - 2, end: ws[ws.length - 1].endFrame, color: POP_ORANGE });
  }
  // Closing: the last phrase, at most 2 words, starting in the last 3 s.
  let k = words.length - 1;
  while (k > 0 && words.length - k < 3 && !endsPhrase(words[k - 1])) k--;
  const tail = words.slice(k);
  const firstHeroEnd = heroes[0] ? words.indexOf(heroes[0].words[heroes[0].words.length - 1]) : -1;
  if (tail.length <= 2 && k > firstHeroEnd && (k === 0 || endsPhrase(words[k - 1])) && tail[0].startFrame > durationInFrames - fps * 3) {
    heroes.push({ words: tail, start: tail[0].startFrame - 2, end: tail[tail.length - 1].endFrame, color: "#FFFFFF" });
  }
  return heroes;
};

/** Frames a hero stays on screen after its last word, then the swipe-out length. */
const HERO_HOLD = 14;
const HERO_EXIT = 7;
export const heroActive = (heroes: Hero[], frame: number) =>
  heroes.some((h) => frame >= h.start && frame < h.end + HERO_HOLD + HERO_EXIT);

export const HeroWords: React.FC<{ heroes: Hero[]; y: number }> = ({ heroes, y }) => {
  const frame = useCurrentFrame();
  const hero = heroes.find((h) => frame >= h.start && frame < h.end + HERO_HOLD + HERO_EXIT);
  if (!hero) return null;
  const out = interpolate(frame, [hero.end + HERO_HOLD, hero.end + HERO_HOLD + HERO_EXIT], [0, 1], { ...CLAMP, easing: EASE });
  // One line when it fits; the longest word decides when the line has to wrap.
  const size = Math.max(fit(hero.words.map((w) => w.text).join(" "), 132, W - 100), Math.min(96, ...hero.words.map((w) => fit(w.text, 132, W - 100))));
  return (
    <div
      style={{
        position: "absolute", left: 40, right: 40, top: y, transform: `translateY(-50%) translateX(${out * W * 0.7}px) skewX(${-18 * out}deg) scaleX(${1 + out * 0.8})`,
        filter: out > 0 ? `blur(${out * 14}px)` : undefined, opacity: 1 - out * 0.9,
        display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: 22,
      }}
    >
      {hero.words.map((w, i) => {
        if (frame < w.startFrame - 2) return null;
        const p = interpolate(frame, [w.startFrame - 2, w.startFrame + 3], [0, 1], { ...CLAMP, easing: EASE });
        return (
          <span key={i} style={{
            display: "inline-block", fontFamily: HEAVY, fontWeight: 900, fontStyle: "italic", fontSize: size, lineHeight: 1.05,
            letterSpacing: -4, color: hero.color, textShadow: HEAVY_SHADOW, opacity: p, transform: `scale(${1.25 - 0.25 * p})`,
          }}>
            {w.text}
          </span>
        );
      })}
    </div>
  );
};

/** One word at a time: the word being spoken, until the next one starts or a pause. */
export const WordCaptions: React.FC<{ words: WordData[]; y: number; hidden: boolean }> = ({ words, y, hidden }) => {
  const frame = useCurrentFrame();
  if (hidden) return null;
  let cur = -1;
  for (let i = 0; i < words.length && words[i].startFrame - 1 <= frame; i++) cur = i;
  if (cur < 0) return null;
  const w = words[cur];
  const next = words[cur + 1];
  if (frame >= Math.min(next ? next.startFrame - 1 : Infinity, w.endFrame + 12)) return null; // a pause: nothing on screen
  const p = interpolate(frame, [w.startFrame - 1, w.startFrame + 2], [0, 1], { ...CLAMP, easing: EASE });
  return (
    <div style={{ position: "absolute", left: 60, right: 60, top: y, transform: "translateY(-50%)", textAlign: "center" }}>
      <span style={{
        display: "inline-block", fontStyle: "italic", fontWeight: 500, fontSize: 66, letterSpacing: -0.5, color: "#FFFFFF",
        textShadow: SOFT_SHADOW, opacity: 0.4 + 0.6 * p, transform: `scale(${0.94 + 0.06 * p})`,
      }}>
        {w.text}
      </span>
    </div>
  );
};

/**
 * A punchy line as a stacked title beside the speaker's head: one word per line, appearing as spoken,
 * white and orange alternating (emphasis words orange). Lines of more than 4 words start a new stack.
 */
export const StackTitle: React.FC<{ startFrame: number; durationInFrames: number; words: WordData[]; emphasisWords: Set<string>; faceY: number }> = ({
  startFrame, durationInFrames, words, emphasisWords, faceY,
}) => {
  const local = useCurrentFrame();
  const frame = local + startFrame;
  const mine = words.filter((w) => w.startFrame >= startFrame - 3 && w.startFrame < startFrame + durationInFrames);
  const spoken = mine.filter((w) => w.startFrame - 2 <= frame);
  if (!spoken.length) return null;
  const group = Math.floor((spoken.length - 1) / 4);
  const shown = spoken.slice(group * 4);
  const exit = interpolate(local, [durationInFrames - 6, durationInFrames + 4], [0, 1], { ...CLAMP, easing: EASE });
  // Beside the head (the face is framed in the middle): starts level with the eyes, overlaps the hair a little.
  const top = Math.max(150, (Math.min(faceY, 0.45) - 0.08) * H);
  const hasEmph = shown.some((w) => emphasisWords.has(norm(w.text)));
  return (
    <div style={{ position: "absolute", left: W * 0.6, right: 30, top, opacity: 1 - exit, transform: `translateY(${-exit * 40}px)` }}>
      {shown.map((w, i) => {
        const p = interpolate(frame, [w.startFrame - 2, w.startFrame + 4], [0, 1], { ...CLAMP, easing: EASE });
        const orange = hasEmph ? emphasisWords.has(norm(w.text)) : i % 2 === 1;
        return (
          <div key={`${group}-${i}`} style={{
            fontFamily: HEAVY, fontWeight: 900, fontStyle: "italic", fontSize: fit(w.text, 118, W * 0.4 - 10), lineHeight: 0.92, letterSpacing: -5,
            color: orange ? POP_ORANGE : "#FFFFFF", textShadow: HEAVY_SHADOW, whiteSpace: "nowrap",
            opacity: p, transform: `translateX(${(1 - p) * 70}px)`, filter: p < 1 ? `blur(${(1 - p) * 8}px)` : undefined,
          }}>
            {w.text.toLowerCase()}
          </div>
        );
      })}
    </div>
  );
};
