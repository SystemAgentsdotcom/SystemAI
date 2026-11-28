"use client";

import { useEffect, useRef, useState } from "react";
import { api, trackName } from "@/lib/api";

export const MAX_BROLL = 20;
const MAX_PHOTO_MB = 50;

export type BrollItem = { id: string; file: File; url: string; label: string };

export type THExtras = {
  photos: BrollItem[];
  removeStumbles: boolean;
  cleanAudio: boolean;
  music: string; // "none" or "builtin:<track>"
  musicVolume: number;
};

export const DEFAULT_EXTRAS: THExtras = { photos: [], removeStumbles: true, cleanAudio: true, music: "none", musicVolume: 0.5 };

/** "kitchen_02.jpg" → "Kitchen"; "IMG_1234.JPG" → "" (same rule as the server). */
export const labelFromFile = (name: string) => {
  const stop = new Set(["the", "and", "with", "dengan", "yang", "dan", "ini", "itu", "foto", "photo", "image", "img", "dsc", "pic", "final", "edit"]);
  const words = name.replace(/\.[^.]+$/, "").split(/[\s_.-]+/).filter((w) => w && !/\d/.test(w) && !stop.has(w.toLowerCase()));
  const label = words.join(" ").slice(0, 40).trim().toLowerCase();
  return label ? label[0].toUpperCase() + label.slice(1) : "";
};

/** Adds the talking-head extras to the upload form. */
export const appendExtras = (form: FormData, x: THExtras) => {
  x.photos.forEach((p) => form.append("photos", p.file));
  form.append("photo_labels", JSON.stringify(x.photos.map((p) => p.label.trim())));
  form.append("remove_stumbles", String(x.removeStumbles));
  form.append("clean_audio", String(x.cleanAudio));
  form.append("music_track", x.music);
  form.append("music_volume", String(x.musicVolume));
};

function Toggle({ title, desc, checked, onChange }: { title: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-2 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted">{desc}</span>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 shrink-0 accent-[var(--accent)]" />
    </label>
  );
}

/** Listing photos for B-roll, each with a short room label used to match it to what is said. */
export function BrollPicker({ value, onChange, onError }: { value: BrollItem[]; onChange: (v: BrollItem[]) => void; onError: (msg: string | null) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const add = (files: FileList | File[]) => {
    onError(null);
    const list = Array.from(files);
    const bad = list.find((f) => !/\.(jpe?g|png|webp)$/i.test(f.name));
    if (bad) return onError(`${bad.name}: photos must be JPG, PNG or WEBP.`);
    const big = list.find((f) => f.size > MAX_PHOTO_MB * 1024 * 1024);
    if (big) return onError(`${big.name} is larger than ${MAX_PHOTO_MB} MB.`);
    const room = MAX_BROLL - value.length;
    if (list.length > room) onError(`Up to ${MAX_BROLL} photos; ${list.length - room} not added.`);
    const added = list.slice(0, Math.max(0, room)).map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { id: `${file.name}-${file.size}-${Math.random()}`, file, url, label: labelFromFile(file.name) };
    });
    onChange([...value, ...added]);
  };

  return (
    <div
      className={`rounded-xl border border-dashed p-3 transition ${over ? "border-accent bg-accent/5" : "border-line"}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add(e.dataTransfer.files);
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Property photos (optional)</p>
          <p className="text-xs text-muted">Shown full screen when you talk about that room. Name each photo, e.g. “Kitchen”, “Pool”.</p>
        </div>
        <button type="button" onClick={() => picker.current?.click()} className="shrink-0 rounded-lg bg-surface-2 px-3 py-1.5 text-xs font-medium hover:text-accent">
          + Add
        </button>
      </div>
      {value.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {value.map((p, i) => (
            <div key={p.id} className="group relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" />
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.id !== p.id))}
                aria-label="Remove photo"
                className="absolute right-1 top-1 grid size-6 place-items-center rounded-md bg-black/60 text-xs text-white opacity-0 transition group-hover:opacity-100 focus:opacity-100"
              >
                ✕
              </button>
              <input
                value={p.label}
                onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                placeholder="Room name"
                maxLength={40}
                aria-label={`Room name for photo ${i + 1}`}
                className="mt-1 w-full rounded-md border border-line bg-surface-2 px-2 py-1 text-xs outline-none focus:border-accent"
              />
            </div>
          ))}
        </div>
      )}
      <input
        ref={picker}
        type="file"
        multiple
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) add(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** Voice clean-up, retake removal and the music bed. */
export function THAudioOptions({ value, onChange, password }: { value: THExtras; onChange: (v: THExtras) => void; password: string }) {
  const [tracks, setTracks] = useState<string[]>([]);
  useEffect(() => {
    api.tourOptions(password).then((o) => setTracks(o.music), () => undefined);
  }, [password]);
  const set = <K extends keyof THExtras>(k: K, v: THExtras[K]) => onChange({ ...value, [k]: v });
  const builtin = value.music.startsWith("builtin:") ? value.music.slice(8) : null;
  return (
    <>
      <Toggle
        title="Remove stumbles & retakes"
        desc="Drops “em/eh”, repeated words and sentences you started again; keeps the last take"
        checked={value.removeStumbles}
        onChange={(v) => set("removeStumbles", v)}
      />
      <Toggle
        title="Clean up voice"
        desc="Reduces wind, hum and traffic noise and evens out the volume"
        checked={value.cleanAudio}
        onChange={(v) => set("cleanAudio", v)}
      />
      <div className="mt-2 rounded-xl border border-line px-4 py-3">
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-sm font-medium">Background music</span>
            <span className="block text-xs text-muted">Gets quieter automatically while you speak</span>
          </span>
          <select
            value={value.music}
            onChange={(e) => set("music", e.target.value)}
            className="rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-sm outline-none focus:border-accent"
          >
            <option value="none">No music</option>
            {tracks.map((t) => <option key={t} value={`builtin:${t}`}>{trackName(t)}</option>)}
          </select>
        </label>
        {builtin && (
          <>
            <audio key={builtin} controls src={api.builtinMusicUrl(builtin)} className="mt-2 h-9 w-full" />
            <label className="mt-2 flex items-center gap-3 text-xs text-muted">
              Volume
              <input type="range" min={0.1} max={1} step={0.05} value={value.musicVolume} onChange={(e) => set("musicVolume", Number(e.target.value))} className="flex-1 accent-[var(--accent)]" />
              <span className="w-8 text-right font-mono">{Math.round(value.musicVolume * 100)}</span>
            </label>
          </>
        )}
      </div>
    </>
  );
}
