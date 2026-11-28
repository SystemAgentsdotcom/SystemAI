import React, { useMemo } from "react";
import { interpolate, useCurrentFrame } from "remotion";
import type { Theme } from "../themes";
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
