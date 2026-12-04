"use client";

/** Click-to-choose pickers for people who don't edit video: video type, look and voice. */

import { useEffect, useRef, useState } from "react";
import { api, type Energy, type EnergyPreset, type Presets, type StylePreset, type UsePreset, type VoicePreset } from "@/lib/api";

// ---------- presets, fetched once per page

let cache: Promise<Presets> | null = null;

export function usePresets(password: string): Presets | null {
  const [presets, setPresets] = useState<Presets | null>(null);
  useEffect(() => {
    let alive = true;
    cache ??= api.presets(password).catch((e) => {
      cache = null;
      throw e;
    });
    cache.then((p) => alive && setPresets(p), () => undefined);
    return () => {
      alive = false;
    };
  }, [password]);
  return presets;
}

// ---------- small line icons (Lucide-style paths, so no icon package is needed)

const PATHS: Record<string, string> = {
  sparkles: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8zM5 2l.6 1.4L7 4l-1.4.6L5 6l-.6-1.4L3 4l1.4-.6z",
  megaphone: "M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13",
  lightbulb: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z",
  "bar-chart-3": "M3 3v18h18M8 17v-5M13 17V8M18 17v-9",
  quote: "M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6",
  gem: "M6 3h12l4 6-10 12L2 9zM2 9h20M12 21L8 9l4-6 4 6z",
  scissors: "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12",
  zap: "M13 2L4 14h7l-1 8 9-12h-7z",
  feather: "M20.2 12.2A6 6 0 0 0 11.8 3.8L5 10.6V19h8.4zM16 8L2 22M17.5 15H9",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.4-3.5 4.4-5.5 8-5.5s6.6 2 8 5.5",
  "layout-template": "M3 3h18v7H3zM3 14h8v7H3zM15 14h6v7h-6z",
  rocket: "M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.1 2.1 0 0 0-2.9-.1zM12 15l-3-3a22 22 0 0 1 2-4A13 13 0 0 1 22 2c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2zM9 12H4s.5-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.5 4-2c1.1-1.6 0-5 0-5",
  captions: "M3 5h18v14H3zM7 15h4M15 15h2M7 11h2M13 11h4",
  shuffle: "M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5",
  play: "M7 4l13 8-13 8z",
  pause: "M8 5v14M16 5v14",
  stop: "M6 6h12v12H6z",
  check: "M5 12l5 5L20 7",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  video: "M3 6h12v12H3zM15 10l6-3v10l-6-3",
  home: "M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6",
  x: "M6 6l12 12M18 6L6 18",
  "arrow-left": "M19 12H5M11 6l-6 6 6 6",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  plus: "M12 5v14M5 12h14",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6",
  upload: "M12 20V9M7 14l5-5 5 5M5 4h14",
  type: "M5 6V4h14v2M12 4v16M9 20h6",
};

export function Icon({ name, className = "size-5" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name] ?? PATHS.sparkles} />
    </svg>
  );
}

// ---------- animation energy (voice-over)

export function EnergyPicker({ energies, value, onChange, disabled }: { energies: EnergyPreset[]; value: string; onChange: (id: Energy) => void; disabled?: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Animation energy">
      {energies.map((e) => {
        const on = e.id === value;
        return (
          <button key={e.id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(e.id)}
            className={`rounded-2xl border px-3.5 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${on ? "border-accent bg-accent/5 ring-1 ring-accent" : "border-line hover:border-foreground/30 hover:bg-surface-2"}`}>
            <span className="block text-sm font-semibold">{e.name}</span>
            <span className="mt-0.5 block text-xs leading-snug text-muted">{e.description}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- video type

export function UsePicker({ uses, value, onChange }: { uses: UsePreset[]; value: string; onChange: (u: UsePreset) => void }) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="What is this video for?">
      {uses.map((u) => {
        const on = u.id === value;
        return (
          <button key={u.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(u)}
            className={`flex items-center gap-3.5 rounded-2xl border bg-surface p-4 text-left transition ${on ? "border-accent ring-2 ring-accent/25" : "border-line hover:border-foreground/25"}`}>
            <span className={`grid size-10 shrink-0 place-items-center rounded-xl transition ${on ? "bg-accent text-white" : "bg-surface-2 text-foreground"}`}>
              <Icon name={u.icon} className="size-[18px]" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">{u.name}</span>
              <span className="mt-0.5 block text-sm leading-snug text-muted">{u.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- look

const SERIF = new Set(["luxury", "minimal"]);

/** A tiny 9:16 frame drawn in the style's colours and type, so people see the look before choosing. */
/** A 9:16 frame drawn in the style's colours and type, so people see the look before choosing.
 *  `headline` shows the person's own words when there are any. */
export function StyleThumb({ style, headline, className = "" }: { style: StylePreset; headline?: string; className?: string }) {
  const [bg, text, accent, accent2] = style.colors;
  const serif = SERIF.has(style.id);
  const upper = style.id === "bold";
  const words = (headline || "Sell faster").trim().split(/\s+/).slice(0, 5);
  const last = words.length > 1 ? words.pop() : null;
  // Sizes in cqw (share of the frame width), so the preview looks the same at any size.
  return (
    <div className={`relative aspect-[9/16] overflow-hidden ${className}`} style={{ background: bg, containerType: "inline-size" }} aria-hidden>
      <div className="absolute -left-1/4 -top-1/4 size-3/4 rounded-full blur-2xl" style={{ background: accent, opacity: style.light ? 0.18 : 0.5 }} />
      <p className="absolute inset-x-[10%] top-[16%] break-words leading-[1.05]" style={{ color: text, fontFamily: serif ? "Georgia, 'Times New Roman', serif" : "inherit",
        fontWeight: 800, fontSize: words.join(" ").length > 14 ? "12cqw" : upper ? "15cqw" : "17cqw", textTransform: upper ? "uppercase" : "none" }}>
        {words.join(" ")}{last && <> <span style={{ color: accent, fontStyle: serif ? "italic" : "normal" }}>{last}</span></>}
      </p>
      <div className="absolute inset-x-[14%] top-[54%] flex h-[18%] items-end gap-[8%]">
        {[45, 70, 100].map((h, i) => (
          <div key={i} className="flex-1" style={{ height: `${h}%`, background: i === 2 ? accent : accent2, opacity: i === 2 ? 1 : 0.55,
            borderRadius: upper ? "1cqw" : "3cqw" }} />
        ))}
      </div>
      <div className="absolute inset-x-[12%] bottom-[8%] rounded text-center" style={{ padding: "1.5cqw 0",
        background: style.light ? "rgba(255,255,255,0.85)" : upper ? "transparent" : "rgba(0,0,0,0.45)",
        color: style.light ? text : "#fff", fontSize: "8cqw", fontWeight: 700, textTransform: upper ? "uppercase" : "none" }}>
        the <span style={{ color: accent }}>best</span> time
      </div>
    </div>
  );
}

export function StylePicker({ styles, value, onChange, compact = false, disabled = false }: {
  styles: StylePreset[]; value: string; onChange: (id: string) => void; compact?: boolean; disabled?: boolean;
}) {
  return (
    <div className={`grid ${compact ? "grid-cols-5 gap-2.5" : "grid-cols-3 gap-4 sm:grid-cols-5"}`} role="radiogroup" aria-label="Look">
      {styles.map((s) => {
        const on = s.id === value;
        return (
          <button key={s.id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(s.id)} title={s.description}
            className="group text-left disabled:cursor-not-allowed disabled:opacity-50">
            <StyleThumb style={s} className={`rounded-xl transition ${on ? "ring-2 ring-accent ring-offset-2 ring-offset-background" : "ring-1 ring-line group-hover:ring-foreground/30"}`} />
            <span className={`mt-2 flex items-center gap-1 text-sm ${on ? "font-semibold" : "text-muted"}`}>
              {on && <Icon name="check" className="size-3.5 text-accent" />}
              {s.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------- voice

export function VoicePicker({ voices, value, onChange }: { voices: VoicePreset[]; value: string; onChange: (id: string) => void }) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const toggle = (id: string) => {
    audio.current?.pause();
    if (playing === id) {
      setPlaying(null);
      return;
    }
    const a = new Audio(api.voicePreviewUrl(id));
    audio.current = a;
    setLoading(id);
    a.oncanplay = () => setLoading(null);
    a.onended = () => setPlaying(null);
    a.onerror = () => {
      setLoading(null);
      setPlaying(null);
    };
    a.play().then(() => setPlaying(id), () => setLoading(null));
  };

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Voice">
      {voices.map((v) => {
        const on = v.id === value;
        return (
          <div key={v.id} className={`flex items-center gap-2 rounded-2xl border bg-surface py-2.5 pl-3.5 pr-2.5 transition ${on ? "border-accent ring-2 ring-accent/25" : "border-line hover:border-foreground/25"}`}>
            <button type="button" role="radio" aria-checked={on} onClick={() => onChange(v.id)} className="min-w-0 flex-1 text-left">
              <span className="block text-sm font-semibold leading-tight">{v.name}</span>
              <span className="block truncate text-xs leading-tight text-muted">{v.description}</span>
            </button>
            <button type="button" onClick={() => toggle(v.id)} aria-label={`Listen to ${v.name}`}
              className={`grid size-8 shrink-0 place-items-center rounded-full transition ${playing === v.id ? "bg-accent text-white" : "bg-surface-2 text-foreground hover:bg-line"}`}>
              {loading === v.id ? <span className="size-3 animate-spin rounded-full border-2 border-muted border-t-transparent" /> : <Icon name={playing === v.id ? "stop" : "play"} className="size-3.5" />}
            </button>
          </div>
        );
      })}
    </div>
  );
}
