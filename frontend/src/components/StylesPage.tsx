"use client";

import { useState } from "react";
import { api, mediaUrl, type Style } from "@/lib/api";
import { DropZone } from "./CreateForm";

const MAX_MB = 50;

function StyleCard({ s, password, onChanged }: { s: Style; password: string; onChanged: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const working = s.status === "queued" || s.status === "processing";
  const thumb = mediaUrl(s.thumbnail_url);
  return (
    <article className="flex gap-4 rounded-2xl border border-line bg-surface p-3">
      <div className="relative aspect-[9/16] w-24 shrink-0 overflow-hidden rounded-xl bg-surface-2 sm:w-28">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {thumb && <img src={thumb} alt="" className="size-full object-cover" />}
        {working && (
          <div className="absolute inset-0 grid place-items-center bg-black/30">
            <div className="size-7 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="truncate font-medium">{s.name}</h3>
        {working && (
          <div className="mt-2">
            <div className="flex justify-between text-xs"><span className="text-muted">{s.stage}</span><span className="font-mono">{s.progress}%</span></div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-700" style={{ width: `${Math.max(2, s.progress)}%` }} />
            </div>
          </div>
        )}
        {s.status === "failed" && <p className="mt-2 text-xs text-danger">{s.error}</p>}
        {s.status === "done" && (
          <>
            <div className="mt-2 flex gap-1.5">
              {(s.palette ?? []).map((c) => <span key={c} title={c} className="size-6 rounded-md border border-line" style={{ background: c }} />)}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">{s.summary}</p>
            {!s.vision_model && <p className="mt-1 text-[11px] text-muted">Colours and pacing only (vision AI was not available).</p>}
          </>
        )}
        {err && <p className="mt-2 text-xs text-danger">{err}</p>}
        {!working && (
          <button
            onClick={() =>
              confirm(`Delete the style "${s.name}"?`) &&
              api.deleteStyle(password, s.id).then(onChanged, (e) => setErr(e instanceof Error ? e.message : String(e)))
            }
            className="mt-auto self-start rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-danger"
          >
            Delete
          </button>
        )}
      </div>
    </article>
  );
}

export default function StylesPage({ styles, password, visionModel, onChanged }: { styles: Style[]; password: string; visionModel: string | null; onChanged: () => void }) {
  const [name, setName] = useState("");
  const [video, setVideo] = useState<File | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!video) return;
    setError(null);
    setUpload(0);
    const form = new FormData();
    form.append("name", name);
    form.append("video", video);
    try {
      await api.createStyle(password, form, setUpload);
      setName("");
      setVideo(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUpload(null);
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <form onSubmit={submit} className="h-fit rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <h2 className="text-base font-semibold">Style from a reference video</h2>
        <p className="mt-1 text-sm text-muted">
          Upload a video whose look you like. The system studies its colours, typography, layout and pacing and saves them as a style you can pick
          when creating videos.
        </p>
        <ul className="mt-3 space-y-1 text-xs text-muted">
          <li>• It imitates the style. It does not copy the exact animations, footage or logos.</li>
          <li>• Analysis takes about 3–6 minutes and only happens once per reference.</li>
          {!visionModel && <li className="text-danger">• The vision AI is not running: only colours and pacing will be detected.</li>}
        </ul>
        <label className="mt-5 block text-xs font-medium uppercase tracking-wide text-muted" htmlFor="style-name">Name</label>
        <input id="style-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Clean Blue"
          className="mt-1.5 w-full rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-sm outline-none focus:border-accent" />
        <div className="mt-4">
          <DropZone
            label="Reference video"
            hint="MP4, MOV or WEBM, up to 50 MB"
            accept=".mp4,.mov,.m4v,.webm,.mkv,video/*"
            file={video}
            onFile={(f) => {
              setError(null);
              if (f && f.size > MAX_MB * 1024 * 1024) return setError(`${f.name} is larger than ${MAX_MB} MB.`);
              setVideo(f);
              if (f && !name) setName(f.name.replace(/\.[^.]+$/, "").slice(0, 60));
            }}
            icon={
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                <rect x="3" y="5" width="14" height="14" rx="2" />
                <path d="M17 10l4-2v8l-4-2" />
              </svg>
            }
          />
        </div>
        {error && <p className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        <button disabled={!video || upload !== null} className="mt-5 w-full rounded-xl bg-accent py-3 font-semibold hover:brightness-110 disabled:opacity-40">
          {upload !== null ? `Uploading… ${Math.round(upload * 100)}%` : "Analyse & save style"}
        </button>
      </form>

      <section>
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-base font-semibold">Your styles</h2>
          <span className="text-xs text-muted">{styles.length}</span>
        </div>
        {styles.length === 0 ? (
          <div className="grid place-items-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
            <p className="font-medium">No custom styles yet</p>
            <p className="mt-1 max-w-xs text-sm text-muted">Built-in styles (Modern, Bold, Minimal) are always available on the Create tab.</p>
          </div>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {styles.map((s) => <StyleCard key={s.id} s={s} password={password} onChanged={onChanged} />)}
          </div>
        )}
      </section>
    </div>
  );
}
