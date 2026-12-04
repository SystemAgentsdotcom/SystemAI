"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtTime, mediaUrl, type Cuts, type Job } from "@/lib/api";
import { Icon } from "./Choices";

/** A pause between two words this long shows as a marker (pauses are cut automatically when "Remove pauses" is on). */
const PAUSE = 0.7;

/**
 * Edit cuts: the transcript of the original footage. Click a word to cut it or bring it back; shift-click
 * to do the same for every word up to the last one clicked. Words the clean-up suggested are marked, so
 * the user can check them one by one. Applying cuts the original footage again and makes a new version.
 */
export default function CutEditor({ job, password, onSaved }: { job: Job; password: string; onSaved: () => void }) {
  const [data, setData] = useState<Cuts | null>(null);
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);
  const locked = job.status !== "done";

  useEffect(() => {
    api.getCuts(password, job.id).then(
      (c) => {
        setData(c);
        setRemoved(new Set(c.removed));
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [job.id, job.current_version, password]);

  const suggested = useMemo(() => new Set(data?.suggested ?? []), [data]);
  const saved = useMemo(() => new Set(data?.removed ?? []), [data]);

  if (!data) {
    return <p className="rounded-xl border border-line bg-surface-2 p-4 text-sm text-muted">{error ?? "Loading the transcript…"}</p>;
  }

  const words = data.words;
  const dirty = removed.size !== saved.size || [...removed].some((i) => !saved.has(i));
  const cutSeconds = [...removed].reduce((t, i) => t + Math.max(0, words[i].end - words[i].start), 0);
  const pendingSuggestions = [...suggested].filter((i) => !removed.has(i)).length;

  const toggle = (i: number, shift: boolean) => {
    const next = new Set(removed);
    const cut = !removed.has(i);
    if (shift && anchor !== null) {
      // Shift-click: every word between the last click and this one gets this word's new state.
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

  /** Plays the original around a word (a little before and after), so the user can hear what it sounds like. */
  const listen = (i: number) => {
    const v = video.current;
    if (!v) return;
    const w = words[i];
    v.currentTime = Math.max(0, w.start - 0.6);
    stopAt.current = w.end + 0.6;
    setPlaying(i);
    v.play().catch(() => undefined);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveCuts(password, job.id, [...removed].sort((a, b) => a - b));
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
        everything between two words. <span className="inline-flex items-center gap-1"><Icon name="play" className="size-3.5" /> plays</span> that moment
        of your original video.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="rounded bg-danger/15 px-1 text-danger line-through">word</span> cut</span>
        <span className="inline-flex items-center gap-1.5"><span className="border-b-2 border-dotted border-amber-500 px-0.5">word</span> suggested cut, kept</span>
        <span className="inline-flex items-center gap-1.5"><span className="rounded bg-surface-2 px-1">⏸ 1.2s</span> pause</span>
      </div>

      {data.video_url && (
        <video
          ref={video}
          src={mediaUrl(data.video_url) ?? undefined}
          controls
          playsInline
          preload="metadata"
          onTimeUpdate={(e) => {
            if (stopAt.current !== null && e.currentTarget.currentTime >= stopAt.current) {
              e.currentTarget.pause();
              stopAt.current = null;
              setPlaying(null);
            }
          }}
          className="mt-3 max-h-56 w-full rounded-xl bg-foreground object-contain"
        />
      )}
      {!data.can_edit && (
        <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700">
          The original video is no longer on the server, so these cuts can only be viewed.
        </p>
      )}

      <div className="mt-3 max-h-[52vh] overflow-y-auto rounded-xl border border-line p-4 text-[15px] leading-9" aria-label="Transcript">
        {words.map((w, i) => {
          const gap = i > 0 ? w.start - words[i - 1].end : 0;
          const cut = removed.has(i);
          const hint = suggested.has(i) && !cut;
          return (
            <span key={i}>
              {gap >= PAUSE && (
                <span className="mx-1 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted" title="Pause">⏸ {gap.toFixed(1)}s</span>
              )}
              <span className="group relative inline-block">
                <button
                  type="button"
                  disabled={!data.can_edit || locked}
                  onClick={(e) => toggle(i, e.shiftKey)}
                  title={`${fmtTime(w.start)} · ${cut ? "Cut (click to keep)" : "Kept (click to cut)"}${suggested.has(i) ? " · suggested cut" : ""}`}
                  className={`rounded px-0.5 transition ${
                    cut ? "bg-danger/15 text-danger line-through decoration-2" : "hover:bg-surface-2"
                  } ${hint ? "border-b-2 border-dotted border-amber-500" : ""} ${playing === i ? "ring-2 ring-accent" : ""} disabled:cursor-default`}
                >
                  {w.text}
                </button>
                {data.video_url && (
                  <button
                    type="button"
                    onClick={() => listen(i)}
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
        <button type="button" disabled={!data.can_edit || locked} onClick={() => setRemoved(new Set(data.suggested))} className="rounded-lg border border-line px-3 py-1.5 hover:bg-surface-2 disabled:opacity-40">
          Use the suggestions
        </button>
        <button type="button" disabled={!data.can_edit || locked} onClick={() => setRemoved(new Set())} className="rounded-lg border border-line px-3 py-1.5 hover:bg-surface-2 disabled:opacity-40">
          Keep every word
        </button>
        {dirty && (
          <button type="button" onClick={() => setRemoved(new Set(data.removed))} className="rounded-lg border border-line px-3 py-1.5 hover:bg-surface-2">
            Undo changes
          </button>
        )}
      </div>

      <p className="mt-3 text-sm text-muted">
        {removed.size} word{removed.size === 1 ? "" : "s"} cut (about {cutSeconds.toFixed(1)} s)
        {pendingSuggestions > 0 && <> · {pendingSuggestions} suggested cut{pendingSuggestions === 1 ? "" : "s"} kept</>}
        {job.cut_silences !== false && <> · pauses are removed automatically</>}
      </p>
      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="sticky bottom-0 mt-3 bg-surface pt-3">
        <button onClick={save} disabled={!dirty || busy || locked || !data.can_edit} className="w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-40">
          Apply cuts and make a new version
        </button>
        <p className="mt-2 text-xs text-muted">The scenes are planned again for the new timing, so manual scene edits are not carried over.</p>
      </div>
    </div>
  );
}
