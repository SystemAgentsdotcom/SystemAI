"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  api, LOOK_NAMES, MOVE_NAMES, STYLE_NAMES, STYLE_SHOT, trackName, TRANSITION_NAMES, withStyle,
  CAMERA_NAMES, type Job, type TourFormat, type TourLook, type TourMotion, type TourMove, type TourOptions, type TourSettings, type TourShot, type TourStyle, type TourTransition,
} from "@/lib/api";
import { DropZone } from "./CreateForm";

const MAX_MB = 50;
const DURATIONS = [1.5, 1.8, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8];
const STRENGTHS = [{ v: 0.6, label: "Subtle" }, { v: 1, label: "Normal" }, { v: 1.3, label: "Strong" }];
const FALLBACK_SETTINGS: TourSettings = {
  style: "classic",
  motion: "photo",
  depth_strength: 0.5,
  formats: ["vertical"],
  transition: "crossfade",
  transition_seconds: 0.6,
  look: "cinematic",
  grain: true,
  letterbox: false,
  enhance: true,
  music: "builtin:warm-ambient",
  music_volume: 0.7,
  title: "",
  subtitle: "",
  outro: "",
};

export const field = "w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm outline-none focus:border-accent";
const label = "text-sm font-semibold";

/** Length of the finished tour in seconds (transitions that overlap shorten it). */
export const tourLength = (shots: { duration: number }[], s: TourSettings) => {
  const overlap = ["walk", "crossfade", "whip", "zoom"].includes(s.transition) ? Math.min(s.transition_seconds, s.transition === "whip" ? 0.4 : 9) : 0;
  return Math.max(0, shots.reduce((t, x) => t + x.duration, 0) - overlap * Math.max(0, shots.length - 1));
};

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

// ---------- one photo in the shot list ----------

export function ShotRow({
  index, count, thumb, name, shot, resolved, moves, onChange, onMove, onRemove, dragProps,
}: {
  index: number;
  count: number;
  thumb: string;
  name: string;
  shot: Omit<TourShot, "photo">;
  resolved?: TourMove;
  moves: TourMove[];
  onChange: (s: Omit<TourShot, "photo">) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  dragProps: React.HTMLAttributes<HTMLLIElement>;
}) {
  return (
    <li {...dragProps} className="flex gap-3 rounded-xl border border-line bg-surface-2 p-2">
      <div className="relative w-20 shrink-0 cursor-grab active:cursor-grabbing sm:w-24" title="Drag to reorder">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumb} alt={name} className="aspect-[4/3] w-full rounded-lg object-cover" draggable={false} />
        <span className="absolute left-1 top-1 rounded-md bg-black/70 px-1.5 text-[11px] font-semibold">{index + 1}</span>
      </div>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5 text-xs">
        <label className="col-span-2 text-muted">Camera
          <select value={shot.move} onChange={(e) => onChange({ ...shot, move: e.target.value as TourShot["move"] })} className={`${field} mt-0.5 px-2 py-1.5 text-xs`}>
            <option value="auto">Auto{resolved && shot.move === "auto" ? ` (${MOVE_NAMES[resolved]})` : ""}</option>
            {moves.map((m) => <option key={m} value={m}>{MOVE_NAMES[m]}</option>)}
          </select>
        </label>
        <label className="text-muted">Length
          <select value={shot.duration} onChange={(e) => onChange({ ...shot, duration: Number(e.target.value) })} className={`${field} mt-0.5 px-2 py-1.5 text-xs`}>
            {[...new Set([...DURATIONS, shot.duration])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} s</option>)}
          </select>
        </label>
        <label className="text-muted">Strength
          <select value={shot.intensity} onChange={(e) => onChange({ ...shot, intensity: Number(e.target.value) })} className={`${field} mt-0.5 px-2 py-1.5 text-xs`}>
            {[...new Set([...STRENGTHS.map((s) => s.v), shot.intensity])].map((v) => <option key={v} value={v}>{STRENGTHS.find((s) => s.v === v)?.label ?? v}</option>)}
          </select>
        </label>
      </div>
      <div className="flex shrink-0 flex-col justify-between">
        <button type="button" onClick={() => onMove(index - 1)} disabled={index === 0} aria-label={`Move photo ${index + 1} earlier`} className="rounded-md px-2 text-muted hover:bg-surface hover:text-foreground disabled:opacity-30">↑</button>
        <button type="button" onClick={onRemove} aria-label={`Remove photo ${index + 1}`} className="rounded-md px-2 text-muted hover:bg-surface hover:text-danger">✕</button>
        <button type="button" onClick={() => onMove(index + 1)} disabled={index === count - 1} aria-label={`Move photo ${index + 1} later`} className="rounded-md px-2 text-muted hover:bg-surface hover:text-foreground disabled:opacity-30">↓</button>
      </div>
    </li>
  );
}

/** Drag-and-drop reordering for a list. */
export function useDragOrder(onReorder: (from: number, to: number) => void) {
  const from = useRef<number | null>(null);
  return (i: number): React.HTMLAttributes<HTMLLIElement> => ({
    draggable: true,
    onDragStart: () => {
      from.current = i;
    },
    onDragOver: (e) => e.preventDefault(),
    onDrop: (e) => {
      e.preventDefault();
      if (from.current !== null && from.current !== i) onReorder(from.current, i);
      from.current = null;
    },
  });
}

// ---------- settings shared by the create form and the editor ----------

export function TourSettingsPanel({
  settings, onChange, onStyle, tracks, musicFile, onMusicFile, hasMusicUpload, length, creating,
}: {
  settings: TourSettings;
  onChange: (s: TourSettings) => void;
  /** Called after the style changes, so the photo list can take the style's lengths. */
  onStyle?: (style: TourStyle) => void;
  tracks: string[];
  musicFile?: File | null;
  onMusicFile?: (f: File | null) => void;
  hasMusicUpload?: boolean;
  length: number;
  /** Making a new tour: photo enhancement can only be chosen then (photos are prepared once). */
  creating?: boolean;
}) {
  const set = <K extends keyof TourSettings>(k: K, v: TourSettings[K]) => onChange({ ...settings, [k]: v });
  const toggleFormat = (f: TourFormat) => {
    const has = settings.formats.includes(f);
    const next = has ? settings.formats.filter((x) => x !== f) : [...settings.formats, f];
    if (next.length) set("formats", (["vertical", "horizontal"] as TourFormat[]).filter((x) => next.includes(x)));
  };
  const canUpload = Boolean(onMusicFile) || hasMusicUpload;
  const builtin = settings.music.startsWith("builtin:") ? settings.music.slice(8) : null;

  return (
    <div className="space-y-4">
      <div>
        <p className={label}>Style</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {(Object.keys(STYLE_NAMES) as TourStyle[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                if (st === settings.style) return;
                onChange(withStyle(settings, st));
                onStyle?.(st);
              }}
              aria-pressed={settings.style === st}
              className={`rounded-xl border p-2.5 text-left transition ${settings.style === st ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}
            >
              <span className="block text-sm font-medium">{STYLE_NAMES[st].name}</span>
              <span className="block text-[11px] leading-tight text-muted">{STYLE_NAMES[st].desc}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className={label}>Camera</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {(Object.keys(CAMERA_NAMES) as TourMotion[]).map((m) => {
            const on = (settings.motion ?? "depth") === m;
            return (
              <button key={m} type="button" onClick={() => set("motion", m)} aria-pressed={on}
                className={`rounded-xl border p-2.5 text-left transition ${on ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}>
                <span className="block text-sm font-medium">{CAMERA_NAMES[m].name}</span>
                <span className="block text-[11px] leading-tight text-muted">{CAMERA_NAMES[m].desc}</span>
              </button>
            );
          })}
        </div>
        {settings.motion === "depth" && (
          <label className="mt-2 flex items-center gap-3 text-xs text-muted">3D strength
            <input type="range" min={0.2} max={1} step={0.1} value={settings.depth_strength ?? 1} onChange={(e) => set("depth_strength", Number(e.target.value))} className="flex-1 accent-[var(--accent)]" />
            <span className="w-14 text-right">{(settings.depth_strength ?? 1) <= 0.4 ? "Subtle" : (settings.depth_strength ?? 1) <= 0.7 ? "Medium" : "Strong"}</span>
          </label>
        )}
      </div>

      <div>
        <p className={label}>Format</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {([["vertical", "Vertical 9:16", "Reels, TikTok, Shorts", "aspect-[9/16] h-8"], ["horizontal", "Horizontal 16:9", "YouTube, website, TV", "aspect-video w-10"]] as const).map(([f, name, desc, box]) => (
            <button
              key={f}
              type="button"
              onClick={() => toggleFormat(f)}
              aria-pressed={settings.formats.includes(f)}
              className={`flex items-center gap-3 rounded-xl border p-2.5 text-left transition ${settings.formats.includes(f) ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}
            >
              <span className={`${box} shrink-0 rounded border-2 ${settings.formats.includes(f) ? "border-accent" : "border-muted"}`} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{name}</span>
                <span className="block text-[11px] leading-tight text-muted">{desc}</span>
              </span>
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-muted">Pick both to get two MP4 files from one tour.</p>
      </div>

      <div>
        <p className={label}>Look</p>
        <div className="mt-1.5 grid grid-cols-4 gap-2">
          {(Object.keys(LOOK_NAMES) as TourLook[]).map((l) => (
            <button key={l} type="button" onClick={() => set("look", l)} aria-pressed={settings.look === l}
              className={`rounded-xl border p-1.5 text-left transition ${settings.look === l ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}>
              <div className={`h-8 w-full rounded-md bg-gradient-to-br ${LOOK_NAMES[l].swatch}`} />
              <p className="mt-1 text-xs font-medium">{LOOK_NAMES[l].name}</p>
              <p className="text-[10px] leading-tight text-muted">{LOOK_NAMES[l].desc}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-muted">Transition
          <select value={settings.transition} onChange={(e) => set("transition", e.target.value as TourTransition)} className={`${field} mt-1`}>
            {(Object.keys(TRANSITION_NAMES) as TourTransition[]).map((t) => <option key={t} value={t}>{TRANSITION_NAMES[t]}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Transition speed
          <select value={settings.transition_seconds} onChange={(e) => set("transition_seconds", Number(e.target.value))} disabled={settings.transition === "cut"} className={`${field} mt-1 disabled:opacity-40`}>
            <option value={0.35}>Fast</option>
            <option value={0.6}>Normal</option>
            <option value={0.8}>Smooth</option>
            <option value={1}>Slow</option>
          </select>
        </label>
      </div>

      <div>
        <p className={label}>Music</p>
        <select
          value={settings.music}
          onChange={(e) => set("music", e.target.value)}
          className={`${field} mt-1.5`}
          aria-label="Background music"
        >
          <option value="none">No music</option>
          {tracks.map((t) => <option key={t} value={`builtin:${t}`}>{trackName(t)} (built-in, free to use)</option>)}
          {canUpload && <option value="upload">{hasMusicUpload && !onMusicFile ? "My uploaded music" : "Upload my own music…"}</option>}
        </select>
        {builtin && <audio key={builtin} controls src={api.builtinMusicUrl(builtin)} className="mt-2 h-9 w-full" />}
        {settings.music === "upload" && onMusicFile && (
          <div className="mt-2">
            <DropZone
              label="Music file"
              hint="MP3, WAV or M4A you have the rights to use"
              accept=".mp3,.wav,.m4a,.aac,.ogg,audio/*"
              file={musicFile ?? null}
              onFile={onMusicFile}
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
      </div>

      <div className="space-y-2">
        <p className={label}>Text on the video (optional)</p>
        <input value={settings.title} onChange={(e) => set("title", e.target.value)} maxLength={80} placeholder="Title on the first photo, e.g. Modern Tropical Home" className={field} />
        <input value={settings.subtitle} onChange={(e) => set("subtitle", e.target.value)} maxLength={80} placeholder="Below the title, e.g. South Jakarta · 4 BR · Rp 4,5 M" className={field} />
        <textarea value={settings.outro} onChange={(e) => set("outro", e.target.value)} maxLength={120} rows={2} placeholder={"Closing card, e.g. Book a viewing\n0812-xxxx-xxxx"} className={`${field} resize-y`} />
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {([
          ["enhance", "Enhance photos", "AI sharpens, upscales and cleans small or noisy photos", Boolean(creating)],
          ["grain", "Film grain", "Subtle texture, less “digital”", true],
          ["letterbox", "Cinema bars", "2.39:1 bars on horizontal video", settings.formats.includes("horizontal")],
        ] as const).filter(([, , , show]) => show).map(([k, name, desc]) => (
          <label key={k} className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-line px-3 py-2.5">
            <span>
              <span className="block text-sm font-medium">{name}</span>
              <span className="block text-[11px] text-muted">{desc}</span>
            </span>
            <input type="checkbox" checked={settings[k] ?? true} onChange={(e) => set(k, e.target.checked)} className="size-5 accent-[var(--accent)]" />
          </label>
        ))}
      </div>

      <p className="text-xs text-muted">
        Tour length: <span className="font-mono text-foreground">{length.toFixed(1)} s</span>
        {settings.formats.length > 1 && " · rendered twice (vertical + horizontal)"}
      </p>
    </div>
  );
}

// ---------- create form ----------

type Item = { id: string; file: File; url: string; move: TourShot["move"]; duration: number; intensity: number };

export default function TourForm({ password, onCreated }: { password: string; onCreated: (job: Job) => void }) {
  const [options, setOptions] = useState<TourOptions | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<TourSettings>(FALLBACK_SETTINGS);
  const [title, setTitle] = useState("");
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [upload, setUpload] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => {
    api.tourOptions(password).then((o) => {
      setOptions(o);
      setSettings((s) => ({ ...o.defaults, ...s, music: o.music.length ? s.music : "none" }));
    }, () => undefined);
  }, [password]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const max = options?.max_photos ?? 40;
  const moves = options?.moves ?? (Object.keys(MOVE_NAMES) as TourMove[]);
  const length = useMemo(() => tourLength(items, settings), [items, settings]);
  const dragProps = useDragOrder((from, to) => setItems((list) => move(list, from, to)));

  const addFiles = (files: FileList | File[]) => {
    setError(null);
    const list = Array.from(files);
    const bad = list.find((f) => !/\.(jpe?g|png|webp)$/i.test(f.name));
    if (bad) return setError(`${bad.name}: photos must be JPG, PNG or WEBP.`);
    const big = list.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) return setError(`${big.name} is larger than ${MAX_MB} MB.`);
    const room = max - items.length;
    if (list.length > room) setError(`Up to ${max} photos; ${list.length - room} not added.`);
    const added = list.slice(0, Math.max(0, room)).map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { id: `${file.name}-${file.size}-${Math.random()}`, file, url, move: "auto" as const, ...STYLE_SHOT[settings.style] };
    });
    setItems((prev) => [...prev, ...added]);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!items.length) return;
    if (settings.music === "upload" && !musicFile) return setError("Choose the music file, or pick another music option.");
    setError(null);
    setUpload(0);
    const form = new FormData();
    form.append("mode", "property_tour");
    form.append("title", title || settings.title || "Property tour");
    items.forEach((it) => form.append("photos", it.file));
    if (settings.music === "upload" && musicFile) form.append("music", musicFile);
    form.append("tour_options", JSON.stringify({
      shots: items.map((it, i) => ({ photo: i, move: it.move, duration: it.duration, intensity: it.intensity })),
      settings,
    }));
    try {
      const job = await api.createJob(password, form, setUpload);
      onCreated(job);
      setItems([]);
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
        Upload listing photos in the order you would walk through the property. Each photo is filmed with its own smooth
        camera move and joined with walk-through transitions, a colour look and music. With the “Real photo” camera
        every frame is your original photo: nothing in the rooms is changed or invented. Pick “Social reel” for a fast
        Reels/TikTok-style cut.
      </p>

      <label className={`mt-5 block ${label}`} htmlFor="tour-title">Project name</label>
      <input id="tour-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Villa Kemang listing" maxLength={120} className={`${field} mt-1.5 py-2.5`} />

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
        className={`mt-4 flex cursor-pointer items-center gap-4 rounded-xl border border-dashed p-4 transition ${over ? "border-accent bg-accent/10" : items.length ? "border-accent/60 bg-surface-2" : "border-line hover:border-muted"}`}
      >
        <div className={`grid size-11 shrink-0 place-items-center rounded-lg ${items.length ? "bg-accent/20 text-accent" : "bg-surface-2 text-muted"}`}>
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{items.length ? `${items.length} photo${items.length > 1 ? "s" : ""} · add more` : "Property photos (required)"}</p>
          <p className="truncate text-xs text-muted">JPG, PNG or WEBP, up to {max}. Landscape photos work best.</p>
        </div>
        <input ref={picker} type="file" multiple accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }} />
      </div>

      {items.length > 0 && (
        <>
          <p className="mt-3 text-[11px] text-muted">Drag or use the arrows to set the order. “Auto” picks a different camera move for each photo.</p>
          <ol className="mt-2 max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {items.map((it, i) => (
              <ShotRow
                key={it.id}
                index={i}
                count={items.length}
                thumb={it.url}
                name={it.file.name}
                shot={it}
                moves={moves}
                onChange={(s) => setItems(items.map((x) => (x.id === it.id ? { ...x, ...s } : x)))}
                onMove={(to) => setItems(move(items, i, to))}
                onRemove={() => setItems(items.filter((x) => x.id !== it.id))}
                dragProps={dragProps(i)}
              />
            ))}
          </ol>
        </>
      )}

      <div className="mt-5">
        <TourSettingsPanel settings={settings} onChange={setSettings} onStyle={(st) => setItems((list) => list.map((x) => ({ ...x, ...STYLE_SHOT[st] })))} tracks={options?.music ?? []} musicFile={musicFile} onMusicFile={setMusicFile} length={length} creating />
      </div>

      {error && <p className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

      <button
        disabled={!items.length || uploading}
        className="mt-5 w-full rounded-full bg-foreground py-3.5 font-semibold text-white transition hover:bg-foreground/85 disabled:cursor-not-allowed disabled:opacity-30"
      >
        {uploading ? `Uploading… ${Math.round((upload ?? 0) * 100)}%` : "Create property tour"}
      </button>
      {!uploading && !items.length && <p className="mt-2 text-center text-xs text-muted">Add the property photos first.</p>}
    </form>
  );
}
