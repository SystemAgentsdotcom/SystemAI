import React, { useMemo } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import type { Theme } from "../themes";
import type { WordData } from "../types";

type Chunk = { words: WordData[]; start: number; end: number };

const MAX_WORDS = 4;
const MAX_GAP_FRAMES = 12;

/** Groups words into short caption lines, breaking on punctuation or pauses. */
const buildChunks = (words: WordData[]): Chunk[] => {
  const chunks: Chunk[] = [];
  let current: WordData[] = [];
  const flush = () => {
    if (current.length) {
      chunks.push({ words: current, start: current[0].startFrame, end: current[current.length - 1].endFrame });
      current = [];
    }
  };
  words.forEach((w, i) => {
    const prev = words[i - 1];
    if (current.length && prev && w.startFrame - prev.endFrame > MAX_GAP_FRAMES) flush();
    current.push(w);
    if (current.length >= MAX_WORDS || /[.,!?;:]$/.test(w.text)) flush();
  });
  flush();
  return chunks;
};

/** Kinetic, word-highlighted captions synced to the narration. */
export const Captions: React.FC<{ words: WordData[]; theme: Theme }> = ({ words, theme }) => {
  const frame = useCurrentFrame();
  const chunks = useMemo(() => buildChunks(words), [words]);

  const idx = chunks.findIndex((c, i) => {
    const nextStart = chunks[i + 1]?.start ?? Infinity;
    return frame >= c.start && frame < Math.min(c.end + 8, nextStart);
  });
  if (idx === -1) return null;
  const chunk = chunks[idx];

  const pop = interpolate(frame - chunk.start, [0, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.22, 1, 0.36, 1) });
  const isBold = theme.name === "bold";

  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 230 }}>
      <div
        style={{
          maxWidth: 940,
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          columnGap: isBold ? 40 : 26,
          rowGap: 6,
          padding: theme.captionBg === "transparent" ? 0 : "22px 36px",
          borderRadius: 28,
          background: theme.captionBg,
          backdropFilter: theme.captionBg === "transparent" ? undefined : "blur(12px)",
          transform: `translateY(${(1 - pop) * 12}px)`,
          opacity: pop,
          fontFamily: theme.bodyFont,
          fontWeight: isBold ? 900 : 700,
          fontSize: isBold ? 76 : 58,
          lineHeight: 1.15,
        }}
      >
        {chunk.words.map((w, i) => {
          const next = chunk.words[i + 1];
          const active = frame >= w.startFrame && frame < (next ? next.startFrame : w.endFrame + 8);
          const spoken = frame >= w.startFrame;
          const text = theme.captionUpper ? w.text.toUpperCase() : w.text;
          return (
            <span
              key={i}
              style={{
                display: "inline-block",
                color: active ? theme.captionActive : theme.captionText,
                opacity: spoken ? 1 : 0.5,
                textShadow: theme.captionStroke
                  ? `0 0 2px ${theme.captionStroke}, 4px 4px 0 ${theme.captionStroke}, -2px -2px 0 ${theme.captionStroke}, 2px -2px 0 ${theme.captionStroke}, -2px 2px 0 ${theme.captionStroke}`
                  : undefined,
              }}
            >
              {text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
