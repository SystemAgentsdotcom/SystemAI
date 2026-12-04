"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtTime, mediaUrl, type Cuts, type Job } from "@/lib/api";
import { Icon } from "./Choices";

/** A pause between two words this long shows as a marker. */
const PAUSE = 0.7;
// Same pacing as the server's cutter (backend/app/services/cuts.py), for the instant preview.
const PAD_BEFORE = 0.08;
const PAD_AFTER = 0.12;
const MERGE_GAP = 0.18;

type Span = { start: number; end: number };

/**
 * The parts of the original that stay, worked out like the server does (without its sound analysis, so
 * the preview is a close approximation): with "Remove pauses" only the kept words with a little air around
 * them; otherwise everything except the cut words and sounds.
 */
function keepIntervals(words: Span[], removed: Set<number>, sounds: Span[], removedSounds: Set<number>, pausesCut: boolean, duration: number): Span[] {
  const cut: Span[] = [...[...removed].map((i) => words[i]), ...[...removedSounds].map((i) => sounds[i])].sort((a, b) => a.start - b.start);
  if (!pausesCut) {
    const out: Span[] = [];
    let t = 0;
    for (const c of cut) {
      if (c.start > t) out.push({ start: t, end: c.start });
      t = Math.max(t, c.end);
    }
    if (t < duration) out.push({ start: t, end: duration });
    return out.filter((s) => s.end - s.start > 0.15 || s.end >= duration);
  }
  const out: Span[] = [];
  words.forEach((w, i) => {
    if (removed.has(i)) return;
    let a = Math.max(0, w.start - PAD_BEFORE);
    let b = Math.min(duration, w.end + PAD_AFTER);
    for (const c of cut) {
      if (c.end <= w.start && c.end > a) a = c.end;
      if (c.start >= w.end && c.start < b) b = c.start;
    }
    const last = out[out.length - 1];
    const bridged = last && cut.some((c) => c.start >= last.end - 1e-6 && c.end <= a + 1e-6);
    if (last && a - last.end <= MERGE_GAP && !bridged) last.end = Math.max(last.end, b);
    else out.push({ start: a, end: b });
  });
  return out;
}

/**
 * Edit cuts: the transcript of the original footage. Click a word (or a sound without words) to cut it
 * or bring it back; shift-click for a range. Preview plays the original while skipping everything that
 * is cut, so the result can be heard before anything is rendered.
 */
export default function CutEditor({ job, password, onSaved }: { job: Job; password: string; onSaved: () => void }) {
  const [data, setData] = useState<Cuts | null>(null);
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [removedSounds, setRemovedSounds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);
  const raf = useRef<number | null>(null);
  const locked = job.status !== "done";

  useEffect(() => {
    api.getCuts(password, job.id).then(
      (c) => {
        setData(c);
        setRemoved(new Set(c.removed));
        setRemovedSounds(new Set(c.removed_sounds ?? []));
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [job.id, job.current_version, password]);

  useEffect(() => () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
  }, []);

  const suggested = useMemo(() => new Set(data?.suggested ?? []), [data]);
  const intervals = useMemo(
    () => (data ? keepIntervals(data.words, removed, data.sounds ?? [], removedSounds, data.pauses_cut ?? true, data.duration) : []),
    [data, removed, removedSounds],
  );

  if (!data) {
    return <p className="rounded-xl border border-line bg-surface-2 p-4 text-sm text-muted">{error ?? "Loading the transcript…"}</p>;
  }

  const words = data.words;
  const sounds = data.sounds ?? [];
  const pausesCut = data.pauses_cut ?? true;
  const savedWords = new Set(data.removed);
  const savedSounds = new Set(data.removed_sounds ?? []);
  const same = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((i) => b.has(i));
  const dirty = !same(removed, savedWords) || !same(removedSounds, savedSounds);
  const keptSeconds = intervals.reduce((t, s) => t + s.end - s.start, 0);
  const pendingSuggestions = [...suggested].filter((i) => !removed.has(i)).length;
  const editable = data.can_edit && !locked;

  // Words and sounds in spoken order.
  const items = [
    ...words.map((w, i) => ({ kind: "word" as const, i, start: w.start, end: w.end })),
    ...sounds.map((s, i) => ({ kind: "sound" as const, i, start: s.start, end: s.end })),
  ].sort((a, b) => a.start - b.start);

  const toggle = (i: number, shift: boolean) => {
    const next = new Set(removed);
    const cut = !removed.has(i);
    if (shift && anchor !== null) {
      const [a, b] = anchor < i ? [anchor, i] : [i, anchor];
      for (let k = a; k <= b; k++) {
        if (cut) next.add(k);
        else next.delete(k);
      }
    } else if (cut) next.add(i);
    else next.delete(i);
    setRemoved(next);
    setAnchor(i);
  };

  const toggleSound = (i: number) => {
    const next = new Set(removedSounds);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setRemovedSounds(next);
  };

  const stopLoop = () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
  };

  /** Plays the original around one moment, so the user can hear what it sounds like. */
  const listen = (start: number, end: number, key: number) => {
    const v = video.current;
    if (!v) return;
    stopLoop();
    setPreviewing(false);
    v.currentTime = Math.max(0, start - 0.6);
    stopAt.current = end + 0.6;
    setPlaying(key);
    v.play().catch(() => undefined);
  };

  /** Preview: play from the start and jump over every cut part (checked every frame, so jumps are tight). */
  const preview = () => {
    const v = video.current;
    if (!v || !intervals.length) return;
    if (previewing) {
      v.pause();
      stopLoop();
      setPreviewing(false);
      return;
    }
    stopAt.current = null;
    setPlaying(null);
    v.currentTime = intervals[0].start;
    setPreviewing(true);
    v.play().catch(() => undefined);
    const tick = () => {
      const t = v.currentTime;
      const inside = intervals.find((s) => t >= s.start && t < s.end);
      if (!inside) {
        const next = intervals.find((s) => s.start > t);
        if (next) v.currentTime = next.start;
        else {
          v.pause();
          setPreviewing(false);
          raf.current = null;
          return;
        }
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveCuts(password, job.id, [...removed].sort((a, b) => a - b), [...removedSounds].sort((a, b) => a - b));
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="text-sm text-muted">
        Click a word to cut it, click again to keep it. <span className="font-medium text-foreground">Shift + click</span> cuts or keeps
        everything between two words. Hover a word and press <span className="inline-flex items-center gap-1"><Icon name="play" className="size-3.5" /></span> to
        hear that moment of your original video.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="rounded bg-danger/15 px-1 text-danger line-through">word</span> cut</span>
        <span className="inline-flex items-center gap-1.5"><span className="border-b-2 border-dotted border-amber-500 px-0.5">word</span> suggested cut, kept</span>
        <span className="inline-flex items-center gap-1.5"><span className="rounded-full border border-dashed border-foreground/30 px-1.5">〰 sound</span> heard, but no word</span>
        <span className="inline-flex items-center gap-1.5"><span className="rounded bg-surface-2 px-1">⏸ 1.2s</span> pause</span>
      </div>

      {data.video_url && (
        <div className="mt-3">
          <video
            ref={video}
            src={mediaUrl(data.video_url) ?? undefined}
            controls
            playsInline
            preload="metadata"
            onPause={() => {
              if (previewing) {
                stopLoop();
                setPreviewing(false);
              }
            }}
            onTimeUpdate={(e) => {
              if (stopAt.current !== null && e.currentTarget.currentTime >= stopAt.current) {
                e.currentTarget.pause();
                stopAt.current = null;
                setPlaying(null);
              }
            }}
            className="max-h-56 w-full rounded-xl bg-foreground object-contain"
          />
          <button type="button" onClick={preview}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-line py-2 text-sm font-semibold hover:bg-surface-2">
            <Icon name={previewing ? "pause" : "play"} className="size-4" />
            {previewing ? "Stop preview" : `Preview the result (${fmtTime(keptSeconds)})`}
          </button>
          <p className="mt-1 text-center text-xs text-muted">Plays your original and skips what is cut. The final video is cut the same way, with smooth sound at every cut.</p>
        </div>
      )}
      {!data.can_edit && (
        <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700">
          The original video is no longer on the server, so these cuts can only be viewed.
        </p>
      )}

      <div className="mt-3 max-h-[52vh] overflow-y-auto rounded-xl border border-line p-4 text-[15px] leading-9" aria-label="Transcript">
        {items.map((it, k) => {
          const prev = items[k - 1];
          const gap = prev ? it.start - prev.end : 0;
          const pause = gap >= PAUSE && (
            <span className="mx-1 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted" title={pausesCut ? "Pause (cut)" : "Pause"}>⏸ {gap.toFixed(1)}s</span>
          );
          if (it.kind === "sound") {
            const cut = pausesCut || removedSounds.has(it.i);
            return (
              <span key={`s${it.i}`}>
                {pause}
                <button
                  type="button"
                  disabled={!editable || pausesCut}
                  onClick={() => toggleSound(it.i)}
                  onDoubleClick={() => listen(it.start, it.end, -1 - it.i)}
                  title={pausesCut ? "A sound without words. Cut together with the pauses." : `A sound without words (${fmtTime(it.start)}). Click to ${cut ? "keep" : "cut"} it, double-click to hear it.`}
                  className={`mx-0.5 rounded-full border border-dashed px-1.5 text-xs ${cut ? "border-danger/40 bg-danger/10 text-danger line-through" : "border-foreground/30 text-muted hover:bg-surface-2"} ${playing === -1 - it.i ? "ring-2 ring-accent" : ""} disabled:cursor-default`}
                >
                  〰 sound {(it.end - it.start).toFixed(1)}s
                </button>{" "}
              </span>
            );
          }
          const w = words[it.i];
          const cut = removed.has(it.i);
          const hint = suggested.has(it.i) && !cut;
          return (
            <span key={`w${it.i}`}>
              {pause}
              <span className="group relative inline-block">
                <button
                  type="button"
                  disabled={!editable}
                  onClick={(e) => toggle(it.i, e.shiftKey)}
                  title={`${fmtTime(w.start)} · ${cut ? "Cut (click to keep)" : "Kept (click to cut)"}${suggested.has(it.i) ? " · suggested cut" : ""}`}
                  className={`rounded px-0.5 transition ${
                    cut ? "bg-danger/15 text-danger line-through decoration-2" : "hover:bg-surface-2"
                  } ${hint ? "border-b-2 border-dotted border-amber-500" : ""} ${playing === it.i ? "ring-2 ring-accent" : ""} disabled:cursor-default`}
                >
                  {w.text}
                </button>
                {data.video_url && (
                  <button
                    type="button"
                    onClick={() => listen(w.start, w.end, it.i)}
                    aria-label={`Play "${w.text}"`}
                    className="absolute -top-3 left-1/2 hidden -translate-x-1/2 rounded-full bg-foreground p-1 text-white shadow group-hover:block"
                  >
                    <Icon name="play" className="size-3" />
                  </button>
                )}
              </span>{" "}
            </span>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <button type="button" disabled={!editable} onClick={() => setRemoved(new Set(data.suggested))} className="rounded-lg border border-line px-3 py-1.5 hover:bg-surface-2 disabled:opacity-40">
          Use the suggestions
        </button>
        <button type="button" disabled={!editable} onClick={() => { setRemoved(new Set()); setRemovedSounds(new Set()); }} className="rounded-lg border border-line px-3 py-1.5 hover:bg-surface-2 disabled:opacity-40">
          Keep everything
        </button>
        {!pausesCut && sounds.length > 0 && (
          <button type="button" disabled={!editable} onClick={() => setRemovedSounds(new Set(sounds.map((_, i) => i)))} className="rounded-lg border border-line px-3 py-1.5 hover:bg-surface-2 disabled:opacity-40">
            Cut all sounds without words
          </button>
        )}
        {dirty && (
          <button type="button" onClick={() => { setRemoved(new Set(data.removed)); setRemovedSounds(new Set(data.removed_sounds ?? [])); }} className="rounded-lg border border-line px-3 py-1.5 hover:bg-surface-2">
            Undo changes
          </button>
        )}
      </div>

      <p className="mt-3 text-sm text-muted">
        {removed.size} word{removed.size === 1 ? "" : "s"} cut
        {!pausesCut && removedSounds.size > 0 && <> · {removedSounds.size} sound{removedSounds.size === 1 ? "" : "s"} cut</>}
        {pendingSuggestions > 0 && <> · {pendingSuggestions} suggested cut{pendingSuggestions === 1 ? "" : "s"} kept</>}
        {pausesCut && <> · pauses and sounds between words are cut automatically</>}
        {" "}· result about {fmtTime(keptSeconds)}
      </p>
      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="sticky bottom-0 mt-3 bg-surface pt-3">
        <button onClick={save} disabled={!dirty || busy || !editable} className="w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-40">
          Apply cuts and make a new version
        </button>
        <p className="mt-2 text-xs text-muted">The scenes are planned again for the new timing, so manual scene edits are not carried over.</p>
      </div>
    </div>
  );
}
