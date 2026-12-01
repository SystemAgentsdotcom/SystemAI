"use client";

import { useEffect, useRef, useState } from "react";
import {
  api, LOOK_NAMES, STYLE_NAMES, trackName,
  type Job, type TourFormat, type TourLook, type TourStyle, type VideoTourOptions, type VideoTourSettings,
} from "@/lib/api";
import { DropZone } from "./CreateForm";
import { field } from "./TourForm";

const MAX_MB = 2048;
const MAX_MUSIC_MB = 50;
const label = "text-xs font-medium uppercase tracking-wide text-muted";
const FALLBACK: VideoTourSettings = {
  style: "reel",
  formats: ["vertical"],
  length: 30,
  look: "cinematic",
  stabilize: true,
  music: "builtin:warm-ambient",
  music_volume: 0.8,
};

type Clip = { id: string; file: File; url: string; seconds: number | null };

const fmtSeconds = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export default function VideoTourForm({ password, onCreated }: { password: string; onCreated: (job: Job) => void }) {
  const [options, setOptions] = useState<VideoTourOptions | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [settings, setSettings] = useState<VideoTourSettings>(FALLBACK);
  const [title, setTitle] = useState("");
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => {
    api.videoTourOptions(password).then((o) => {
      setOptions(o);
      setSettings((s) => ({ ...o.defaults, ...s, music: o.music.length ? s.music : "none" }));
    }, () => undefined);
  }, [password]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const max = options?.max_clips ?? 12;
  const set = <K extends keyof VideoTourSettings>(k: K, v: VideoTourSettings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  const footage = clips.reduce((t, c) => t + (c.seconds ?? 0), 0);
  const builtin = settings.music.startsWith("builtin:") ? settings.music.slice(8) : null;

  const addFiles = (files: FileList | File[]) => {
    setError(null);
    const list = Array.from(files);
    const bad = list.find((f) => !/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name));
    if (bad) return setError(`${bad.name}: videos must be MP4, MOV, M4V, WEBM or MKV.`);
    const big = list.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) return setError(`${big.name} is larger than 2 GB.`);
    const room = max - clips.length;
    if (list.length > room) setError(`Up to ${max} videos; ${list.length - room} not added.`);
    const added = list.slice(0, Math.max(0, room)).map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { id: `${file.name}-${file.size}-${Math.random()}`, file, url, seconds: null };
    });
    setClips((prev) => [...prev, ...added]);
    if (added.length && !title) setTitle(added[0].file.name.replace(/\.[^.]+$/, ""));
  };

  const moveClip = (from: number, to: number) => {
    if (to < 0 || to >= clips.length) return;
    const next = [...clips];
    const [c] = next.splice(from, 1);
    next.splice(to, 0, c);
    setClips(next);
  };

  const toggleFormat = (f: TourFormat) => {
    const has = settings.formats.includes(f);
    const next = has ? settings.formats.filter((x) => x !== f) : [...settings.formats, f];
    if (next.length) set("formats", (["vertical", "horizontal"] as TourFormat[]).filter((x) => next.includes(x)));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clips.length) return;
    if (settings.music === "upload" && !musicFile) return setError("Choose the music file, or pick another music option.");
    setError(null);
    setUpload(0);
    const form = new FormData();
    form.append("title", title || "Video tour");
    if (settings.music === "upload" && musicFile) form.append("music", musicFile);
    form.append("tour_options", JSON.stringify({ settings }));
    try {
      const job = await api.createVideoTour(password, clips.map((c) => c.file), form, setUpload);
      onCreated(job);
      setClips([]);
      setTitle("");
      setMusicFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUpload(null);
    }
  };

  const uploading = upload !== null;

  return (
    <form onSubmit={submit}>
      <p className="mt-3 text-sm text-muted">
        Upload raw walkthrough videos from your phone. AI watches the footage, keeps the steadiest, sharpest moments,
        stabilises them, speeds them up and cuts them to the beat of the music.
      </p>

      <label className={`mt-5 block ${label}`} htmlFor="vt-title">Project name</label>
      <input id="vt-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Villa Kemang walkthrough" maxLength={120} className={`${field} mt-1.5 py-2.5`} />

      <div
        role="button"
        tabIndex={0}
        onClick={() => picker.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && picker.current?.click()}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files?.length) return;
          e.preventDefault();
          setOver(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`mt-4 flex cursor-pointer items-center gap-4 rounded-xl border border-dashed p-4 transition ${over ? "border-accent bg-accent/10" : clips.length ? "border-accent/60 bg-surface-2" : "border-line hover:border-muted"}`}
      >
        <div className={`grid size-11 shrink-0 place-items-center rounded-lg ${clips.length ? "bg-accent/20 text-accent" : "bg-surface-2 text-muted"}`}>
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <rect x="3" y="6" width="13" height="12" rx="2" />
            <path d="m16 10 5-3v10l-5-3" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{clips.length ? `${clips.length} video${clips.length > 1 ? "s" : ""}${footage ? ` · ${fmtSeconds(footage)} of footage` : ""} · add more` : "Walkthrough videos (required)"}</p>
          <p className="truncate text-xs text-muted">MP4 or MOV straight from the phone, up to {max} videos of 2 GB each. Walk slowly and steadily.</p>
        </div>
        <input ref={picker} type="file" multiple accept=".mp4,.mov,.m4v,.webm,.mkv,video/*" className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }} />
      </div>

      {clips.length > 0 && (
        <>
          <p className="mt-3 text-[11px] text-muted">The tour follows this order. Film room by room; the best moments of each video are used.</p>
          <ol className="mt-2 max-h-[360px] space-y-2 overflow-y-auto pr-1">
            {clips.map((c, i) => (
              <li key={c.id} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 p-2">
                <div className="relative w-16 shrink-0">
                  <video
                    src={`${c.url}#t=0.5`}
                    muted
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      const seconds = e.currentTarget.duration;
                      setClips((list) => list.map((x) => (x.id === c.id ? { ...x, seconds: Number.isFinite(seconds) ? seconds : null } : x)));
                    }}
                    className="aspect-[3/4] w-full rounded-lg bg-black object-cover"
                  />
                  <span className="absolute left-1 top-1 rounded-md bg-black/70 px-1.5 text-[11px] font-semibold">{i + 1}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{c.file.name}</p>
                  <p className="text-xs text-muted">{c.seconds ? fmtSeconds(c.seconds) : "…"} · {(c.file.size / 1024 / 1024).toFixed(0)} MB</p>
                </div>
                <div className="flex shrink-0 flex-col">
                  <button type="button" onClick={() => moveClip(i, i - 1)} disabled={i === 0} aria-label={`Move video ${i + 1} earlier`} className="rounded-md px-2 text-muted hover:bg-surface hover:text-foreground disabled:opacity-30">↑</button>
                  <button type="button" onClick={() => setClips(clips.filter((x) => x.id !== c.id))} aria-label={`Remove video ${i + 1}`} className="rounded-md px-2 text-muted hover:bg-surface hover:text-danger">✕</button>
                  <button type="button" onClick={() => moveClip(i, i + 1)} disabled={i === clips.length - 1} aria-label={`Move video ${i + 1} later`} className="rounded-md px-2 text-muted hover:bg-surface hover:text-foreground disabled:opacity-30">↓</button>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}

      <div className="mt-5 space-y-4">
        <div>
          <p className={label}>Style</p>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {(Object.keys(STYLE_NAMES) as TourStyle[]).map((st) => (
              <button key={st} type="button" onClick={() => set("style", st)} aria-pressed={settings.style === st}
                className={`rounded-xl border p-2.5 text-left transition ${settings.style === st ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}>
                <span className="block text-sm font-medium">{STYLE_NAMES[st].name}</span>
                <span className="block text-[11px] leading-tight text-muted">{st === "reel" ? "Fast cuts on the beat, speed ramps" : "Calmer pace, soft crossfades"}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-muted">Length
            <select value={settings.length} onChange={(e) => set("length", Number(e.target.value))} className={`${field} mt-1`}>
              {(options?.lengths ?? [15, 30, 45, 60]).map((l) => <option key={l} value={l}>about {l} s</option>)}
            </select>
          </label>
          <div className="text-xs text-muted">Format
            <div className="mt-1 grid grid-cols-2 gap-1">
              {([["vertical", "9:16"], ["horizontal", "16:9"]] as const).map(([f, name]) => (
                <button key={f} type="button" onClick={() => toggleFormat(f)} aria-pressed={settings.formats.includes(f)}
                  className={`rounded-lg border px-2 py-2 text-sm transition ${settings.formats.includes(f) ? "border-accent bg-accent/10 text-foreground" : "border-line hover:border-muted"}`}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <p className={label}>Look</p>
          <div className="mt-1.5 grid grid-cols-4 gap-2">
            {(Object.keys(LOOK_NAMES) as TourLook[]).map((l) => (
              <button key={l} type="button" onClick={() => set("look", l)} aria-pressed={settings.look === l}
                className={`rounded-xl border p-1.5 text-left transition ${settings.look === l ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}>
                <div className={`h-8 w-full rounded-md bg-gradient-to-br ${LOOK_NAMES[l].swatch}`} />
                <p className="mt-1 text-xs font-medium">{LOOK_NAMES[l].name}</p>
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className={label}>Music</p>
          <select value={settings.music} onChange={(e) => set("music", e.target.value)} className={`${field} mt-1.5`} aria-label="Background music">
            <option value="none">No music</option>
            {(options?.music ?? []).map((t) => <option key={t} value={`builtin:${t}`}>{trackName(t)} (built-in, free to use)</option>)}
            <option value="upload">Upload my own music…</option>
          </select>
          {builtin && <audio key={builtin} controls src={api.builtinMusicUrl(builtin)} className="mt-2 h-9 w-full" />}
          {settings.music === "upload" && (
            <div className="mt-2">
              <DropZone
                label="Music file"
                hint="MP3, WAV or M4A you have the rights to use"
                accept=".mp3,.wav,.m4a,.aac,.ogg,audio/*"
                file={musicFile}
                onFile={(f) => {
                  if (f && f.size > MAX_MUSIC_MB * 1024 * 1024) return setError(`${f.name} is larger than ${MAX_MUSIC_MB} MB.`);
                  setMusicFile(f);
                }}
                icon={<svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></svg>}
              />
            </div>
          )}
          {settings.music !== "none" && (
            <label className="mt-2 flex items-center gap-3 text-xs text-muted">Volume
              <input type="range" min={0.1} max={1} step={0.05} value={settings.music_volume} onChange={(e) => set("music_volume", Number(e.target.value))} className="flex-1 accent-[var(--accent)]" />
              <span className="w-8 text-right font-mono">{Math.round(settings.music_volume * 100)}</span>
            </label>
          )}
          <p className="mt-1 text-[11px] text-muted">Cuts land on the beat of the music. The videos’ own sound is not used.</p>
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Stabilise</span>
            <span className="block text-xs text-muted">Smooths out hand shake, like a gimbal</span>
          </span>
          <input type="checkbox" checked={settings.stabilize} onChange={(e) => set("stabilize", e.target.checked)} className="size-5 accent-[var(--accent)]" />
        </label>
      </div>

      {error && <p className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

      <button
        disabled={!clips.length || uploading}
        className="mt-5 w-full rounded-xl bg-gradient-to-r from-accent to-[#6d5cf6] py-3 font-semibold shadow-lg shadow-accent/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {uploading ? `Uploading… ${Math.round((upload ?? 0) * 100)}%` : "Create video tour"}
      </button>
      {!uploading && !clips.length && <p className="mt-2 text-center text-xs text-muted">Add the walkthrough videos first.</p>}
    </form>
  );
}
