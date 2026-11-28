"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, BUILT_IN, mediaUrl, type Job, type Style } from "@/lib/api";

const MAX_MB = 50;
const MAX_VIDEO_MB = 2048;

type Mode = "voiceover" | "talking_head";
const MODES: { id: Mode; name: string; desc: string }[] = [
  { id: "voiceover", name: "Voice-over", desc: "Audio (+ PDF) → motion graphics" },
  { id: "talking_head", name: "Talking head", desc: "Raw footage → edited video" },
];

export function DropZone({
  label,
  hint,
  accept,
  file,
  onFile,
  icon,
}: {
  label: string;
  hint: string;
  accept: string;
  file: File | null;
  onFile: (f: File | null) => void;
  icon: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFile(f);
      }}
      className={`flex cursor-pointer items-center gap-4 rounded-xl border border-dashed p-4 transition ${
        over ? "border-accent bg-accent/10" : file ? "border-accent/60 bg-surface-2" : "border-line hover:border-muted"
      }`}
    >
      <div className={`grid size-11 shrink-0 place-items-center rounded-lg ${file ? "bg-accent/20 text-accent" : "bg-surface-2 text-muted"}`}>{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : hint}</p>
      </div>
      {file && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFile(null);
            if (input.current) input.current.value = "";
          }}
          className="rounded-md px-2 py-1 text-xs text-muted hover:bg-surface hover:text-foreground"
        >
          Remove
        </button>
      )}
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
    </div>
  );
}

export default function CreateForm({
  password,
  styles,
  onCreated,
  onManageStyles,
}: {
  password: string;
  styles: Style[];
  onCreated: (job: Job) => void;
  onManageStyles: () => void;
}) {
  const [mode, setMode] = useState<Mode>("voiceover");
  const [title, setTitle] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [template, setTemplate] = useState<string>("modern");
  const [captions, setCaptions] = useState(true);
  const [cutSilences, setCutSilences] = useState(true);
  const [sfx, setSfx] = useState(true);
  const [upload, setUpload] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioUrl = useMemo(() => (audio ? URL.createObjectURL(audio) : null), [audio]);
  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const readyStyles = styles.filter((s) => s.status === "done");
  const main = mode === "talking_head" ? video : audio;

  const pick = (kind: "pdf" | "audio" | "video") => (f: File | null) => {
    setError(null);
    const limit = kind === "video" ? MAX_VIDEO_MB : MAX_MB;
    if (f && f.size > limit * 1024 * 1024) return setError(`${f.name} is larger than ${limit} MB.`);
    if (kind === "pdf") {
      if (f && !f.name.toLowerCase().endsWith(".pdf")) return setError("The data file must be a PDF.");
      setPdf(f);
      return;
    }
    if (kind === "video") setVideo(f);
    else setAudio(f);
    if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!main) return;
    setError(null);
    setUpload(0);
    const form = new FormData();
    form.append("mode", mode);
    form.append("title", title);
    form.append("template", template);
    form.append("captions", String(captions));
    form.append("cut_silences", String(cutSilences));
    form.append("sfx", String(sfx));
    if (pdf) form.append("pdf", pdf);
    form.append(mode === "talking_head" ? "video" : "audio", main);
    try {
      const job = await api.createJob(password, form, setUpload);
      onCreated(job);
      setTitle("");
      setPdf(null);
      setAudio(null);
      setVideo(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUpload(null);
    }
  };

  const uploading = upload !== null;

  return (
    <form onSubmit={submit} className="h-fit rounded-2xl border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-6">
      <h2 className="text-base font-semibold">New video</h2>

      <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface-2 p-1 text-sm" role="tablist" aria-label="Video type">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            onClick={() => {
              setMode(m.id);
              setError(null);
            }}
            className={`rounded-lg px-2 py-2 text-left transition ${mode === m.id ? "bg-accent text-white" : "text-muted hover:text-foreground"}`}
          >
            <span className="block font-semibold">{m.name}</span>
            <span className={`block text-[11px] leading-tight ${mode === m.id ? "text-white/80" : "text-muted"}`}>{m.desc}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted">
        {mode === "voiceover"
          ? "AI plans motion graphics and charts from what is said. The PDF is optional and only supplies numbers."
          : "Upload the raw footage of someone talking to camera. AI edits it: captions, zooms, icons, number cards, split screens and full-screen words, in the style you pick."}
      </p>

      <label className="mt-5 block text-xs font-medium uppercase tracking-wide text-muted" htmlFor="title">Title</label>
      <input
        id="title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="e.g. Q3 sales recap"
        maxLength={120}
        className="mt-1.5 w-full rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-sm outline-none focus:border-accent"
      />

      <div className="mt-4 space-y-3">
        {mode === "voiceover" ? (
          <>
            <DropZone
              label="Voice-over (required)"
              hint="MP3, WAV or M4A, up to 50 MB"
              accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*"
              file={audio}
              onFile={pick("audio")}
              icon={
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                  <path d="M9 18V6l10-2v12" />
                  <circle cx="6.5" cy="18" r="2.5" />
                  <circle cx="16.5" cy="16" r="2.5" />
                </svg>
              }
            />
            {audioUrl && <audio controls src={audioUrl} className="h-10 w-full" />}
          </>
        ) : (
          <DropZone
            label="Talking-head video (required)"
            hint="Raw footage: MP4 or MOV, vertical or horizontal, up to 2 GB"
            accept=".mp4,.mov,.m4v,.webm,.mkv,video/*"
            file={video}
            onFile={pick("video")}
            icon={
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                <circle cx="12" cy="8" r="3.5" />
                <path d="M5 20c1.2-3.6 3.8-5.5 7-5.5s5.8 1.9 7 5.5" />
              </svg>
            }
          />
        )}
        <DropZone
          label="PDF data (optional)"
          hint="Numbers & tables for the charts"
          accept=".pdf,application/pdf"
          file={pdf}
          onFile={pick("pdf")}
          icon={
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <path d="M3 3v18h18" />
              <path d="M7 16v2M12 11v7M17 6v12" />
            </svg>
          }
        />
      </div>

      <div className="mt-5 flex items-baseline justify-between">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">Style</p>
        <button type="button" onClick={onManageStyles} className="text-xs text-accent hover:underline">
          + Style from a reference video
        </button>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {BUILT_IN.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTemplate(t.id)}
            aria-pressed={template === t.id}
            className={`rounded-xl border p-2 text-left transition ${template === t.id ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}
          >
            <div className={`aspect-[9/12] w-full rounded-lg bg-gradient-to-b ${t.swatch}`} />
            <p className="mt-2 text-sm font-medium">{t.name}</p>
            <p className="text-[11px] leading-tight text-muted">{t.desc}</p>
          </button>
        ))}
        {readyStyles.map((s) => {
          const id = `style:${s.id}`;
          const thumb = mediaUrl(s.thumbnail_url);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setTemplate(id)}
              aria-pressed={template === id}
              className={`rounded-xl border p-2 text-left transition ${template === id ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}
            >
              <div
                className="relative aspect-[9/12] w-full overflow-hidden rounded-lg bg-cover bg-center"
                style={{ backgroundImage: thumb ? `url(${thumb})` : undefined, backgroundColor: s.colors?.bg }}
              >
                <div className="absolute inset-x-0 bottom-0 flex h-3">
                  {(s.palette ?? []).slice(0, 4).map((c) => (
                    <span key={c} className="flex-1" style={{ background: c }} />
                  ))}
                </div>
              </div>
              <p className="mt-2 truncate text-sm font-medium">{s.name}</p>
              <p className="text-[11px] leading-tight text-muted">From reference</p>
            </button>
          );
        })}
      </div>

      <label className="mt-4 flex cursor-pointer items-center justify-between rounded-xl border border-line px-4 py-3">
        <span>
          <span className="block text-sm font-medium">Subtitles</span>
          <span className="block text-xs text-muted">{mode === "talking_head" ? "Spoken words appear word by word over the speaker" : "Spoken words appear at the bottom"}</span>
        </span>
        <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} className="size-5 accent-[var(--accent)]" />
      </label>
      <label className="mt-2 flex cursor-pointer items-center justify-between rounded-xl border border-line px-4 py-3">
        <span>
          <span className="block text-sm font-medium">Sound effects</span>
          <span className="block text-xs text-muted">Soft whoosh and pop sounds on transitions and pop-ups</span>
        </span>
        <input type="checkbox" checked={sfx} onChange={(e) => setSfx(e.target.checked)} className="size-5 accent-[var(--accent)]" />
      </label>
      {mode === "talking_head" && (
        <label className="mt-2 flex cursor-pointer items-center justify-between rounded-xl border border-line px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Remove pauses</span>
            <span className="block text-xs text-muted">Cut silences between sentences (jump cuts)</span>
          </span>
          <input type="checkbox" checked={cutSilences} onChange={(e) => setCutSilences(e.target.checked)} className="size-5 accent-[var(--accent)]" />
        </label>
      )}

      {error && <p className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

      <button
        disabled={!main || uploading}
        className="mt-5 w-full rounded-xl bg-gradient-to-r from-accent to-[#6d5cf6] py-3 font-semibold shadow-lg shadow-accent/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {uploading ? `Uploading… ${Math.round((upload ?? 0) * 100)}%` : "Generate video"}
      </button>
      {!uploading && !main && <p className="mt-2 text-center text-xs text-muted">{mode === "talking_head" ? "Choose the talking-head video first." : "Choose a voice-over first."}</p>}
    </form>
  );
}
