"use client";

import { useEffect, useState } from "react";
import { api, BRAND_FONTS, type Brand, type BrandInput } from "@/lib/api";

/** Loads the given Google Fonts in the browser (for previews); each font is added once. */
export function useGoogleFonts(names: string[]) {
  const key = [...new Set(names)].sort().join("|");
  useEffect(() => {
    for (const name of key.split("|").filter(Boolean)) {
      const id = `gf-${name.replace(/\s+/g, "-")}`;
      if (document.getElementById(id)) continue;
      const font = BRAND_FONTS.find((f) => f.name === name);
      const weights = font ? [...new Set([400, font.title])].sort((a, b) => a - b).join(";") : "400";
      const spec = name === "Instrument Serif" ? "Instrument+Serif:ital@1" : `${name.replace(/\s+/g, "+")}:wght@${weights}`;
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${spec}&display=swap`;
      document.head.appendChild(link);
    }
  }, [key]);
}

export const fontStack = (name: string) => `"${name}", system-ui, sans-serif`;
const titleWeight = (name: string) => BRAND_FONTS.find((f) => f.name === name)?.title ?? 800;

const hexToRgb = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const isLight = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4;
};

/** Small 9:16 mock-up of how a brand kit looks in a video. */
export function BrandPreview({ brand, compact = false }: { brand: BrandInput; compact?: boolean }) {
  const light = isLight(brand.bg);
  const [r, g, b] = hexToRgb(brand.accent);
  const backdrop =
    brand.backdrop === "plain"
      ? brand.bg
      : brand.backdrop === "rays"
        ? `repeating-conic-gradient(from 0deg at 50% 0%, rgba(${r},${g},${b},${light ? 0.08 : 0.16}) 0deg 6deg, transparent 6deg 18deg), ${brand.bg}`
        : `radial-gradient(120% 70% at 50% 0%, rgba(${r},${g},${b},${light ? 0.22 : 0.45}), transparent 70%), ${brand.bg}`;
  const upper = brand.uppercase ? "uppercase" : "none";
  const serif = brand.emphasis === "serif_italic";
  const outline = brand.subtitle_style === "outline";
  const stroke = light ? "#FFFFFF" : "#000000";

  if (compact) {
    return (
      <div className="relative aspect-[9/12] w-full overflow-hidden rounded-lg" style={{ background: backdrop }}>
        <span
          className="absolute inset-0 grid place-items-center text-3xl"
          style={{ color: brand.text, fontFamily: fontStack(brand.title_font), fontWeight: titleWeight(brand.title_font), textTransform: upper }}
        >
          Aa
        </span>
        <div className="absolute inset-x-0 bottom-0 flex h-2.5">
          <span className="flex-1" style={{ background: brand.accent }} />
          <span className="flex-1" style={{ background: brand.accent2 }} />
        </div>
      </div>
    );
  }

  return (
    <div className="relative aspect-[9/16] w-full overflow-hidden rounded-xl border border-line" style={{ background: backdrop, color: brand.text }}>
      <div className="absolute inset-x-0 top-[14%] px-[8%] text-center">
        <p
          className="leading-[1.05]"
          style={{ fontFamily: fontStack(brand.title_font), fontWeight: titleWeight(brand.title_font), textTransform: upper, fontSize: 26 }}
        >
          Speed is{" "}
          <span
            style={
              serif
                ? { fontFamily: '"Instrument Serif", serif', fontStyle: "italic", fontWeight: 400, textTransform: "none", color: brand.accent, fontSize: 30 }
                : { color: brand.accent }
            }
          >
            everything
          </span>
        </p>
      </div>
      <div
        className="absolute left-[12%] right-[12%] top-[45%] rounded-2xl px-3 py-3 text-center"
        style={{
          background: light ? "#FFFFFF" : outline ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.06)",
          border: `1.5px solid ${outline ? brand.accent : light ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.14)"}`,
        }}
      >
        <p style={{ fontFamily: fontStack(brand.title_font), fontWeight: titleWeight(brand.title_font), color: brand.accent, fontSize: 30, lineHeight: 1 }}>3x</p>
        <p style={{ fontFamily: fontStack(brand.body_font), fontSize: 11, opacity: 0.75, textTransform: upper }}>faster</p>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full" style={{ background: light ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)" }}>
          <span style={{ width: "70%", background: brand.accent2 }} />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-[9%] flex justify-center px-[8%]">
        <p
          className="rounded-lg px-2.5 py-1 text-center"
          style={{
            fontFamily: fontStack(brand.body_font),
            fontWeight: outline ? 800 : 600,
            fontSize: 13,
            textTransform: upper,
            color: light ? brand.text : "#FFFFFF",
            background: outline ? "transparent" : light ? "rgba(255,255,255,0.85)" : "rgba(0,0,0,0.45)",
            textShadow: outline ? `0 0 2px ${stroke}, 2px 2px 0 ${stroke}, -1px -1px 0 ${stroke}` : undefined,
          }}
        >
          let&apos;s start <span style={{ color: brand.accent }}>today</span>
        </p>
      </div>
    </div>
  );
}

const input = "w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm outline-none focus:border-accent";

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  // What is being typed; null = show the saved value.
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="block text-xs text-muted">
      {label}
      <span className="mt-1 flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2 py-1.5 focus-within:border-accent">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="size-7 cursor-pointer rounded border-0 bg-transparent p-0" />
        <input
          value={text ?? value}
          onChange={(e) => {
            const v = e.target.value.trim();
            setText(v);
            const hex = v.startsWith("#") ? v : `#${v}`;
            if (/^#[0-9a-fA-F]{6}$/.test(hex)) onChange(hex.toUpperCase());
          }}
          onBlur={() => setText(null)}
          spellCheck={false}
          className="w-full bg-transparent font-mono text-sm text-foreground outline-none"
        />
      </span>
    </label>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; name: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="text-xs text-muted">
      {label}
      <div className="mt-1 flex rounded-lg border border-line bg-surface-2 p-0.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            aria-pressed={value === o.id}
            className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${value === o.id ? "bg-accent text-white" : "text-muted hover:text-foreground"}`}
          >
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function FontSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-xs text-muted">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${input} mt-1`} style={{ fontFamily: fontStack(value) }}>
        {(["Sans", "Display", "Serif"] as const).map((kind) => (
          <optgroup key={kind} label={kind}>
            {BRAND_FONTS.filter((f) => f.kind === kind).map((f) => (
              <option key={f.name} value={f.name}>{f.name}</option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/** Create or edit a brand kit. `brand` with an id = edit; without = new kit (pre-filled). */
export default function BrandEditor({
  brand,
  canDelete,
  password,
  onClose,
  onSaved,
  onDeleted,
}: {
  brand: Brand | BrandInput;
  canDelete: boolean;
  password: string;
  onClose: () => void;
  onSaved: (b: Brand) => void;
  onDeleted: (id: string) => void;
}) {
  const id = "id" in brand ? brand.id : null;
  const [draft, setDraft] = useState<BrandInput>(() => {
    const { name, bg, text, accent, accent2, title_font, body_font, uppercase, subtitle_style, backdrop, emphasis } = brand;
    return { name, bg, text, accent, accent2, title_font, body_font, uppercase, subtitle_style, backdrop, emphasis };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof BrandInput>(k: K, v: BrandInput[K]) => setDraft((d) => ({ ...d, [k]: v }));
  useGoogleFonts([draft.title_font, draft.body_font, ...(draft.emphasis === "serif_italic" ? ["Instrument Serif"] : [])]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(id ? await api.updateBrand(password, id, draft) : await api.createBrand(password, draft));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!id) return;
    if (!confirmDelete) return setConfirmDelete(true);
    setBusy(true);
    setError(null);
    try {
      await api.deleteBrand(password, id);
      onDeleted(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm" role="dialog" aria-modal aria-label={id ? "Edit brand kit" : "New brand kit"} onClick={onClose}>
      <div className="mx-auto my-6 w-[min(820px,calc(100%-32px))] rounded-2xl border border-line bg-surface p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">{id ? "Edit brand kit" : "New brand kit"}</h2>
            <p className="text-xs text-muted">Your colours and fonts, used for titles, numbers, charts and subtitles.</p>
          </div>
          <button onClick={onClose} className="rounded-lg px-3 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground">Close</button>
        </div>

        <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_220px]">
          <div className="space-y-4">
            <label className="block text-xs text-muted">
              Name
              <input value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={40} placeholder="e.g. My brand" className={`${input} mt-1`} />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <ColorField label="Background" value={draft.bg} onChange={(v) => set("bg", v)} />
              <ColorField label="Text" value={draft.text} onChange={(v) => set("text", v)} />
              <ColorField label="Main colour" value={draft.accent} onChange={(v) => set("accent", v)} />
              <ColorField label="Second colour" value={draft.accent2} onChange={(v) => set("accent2", v)} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <FontSelect label="Headline font" value={draft.title_font} onChange={(v) => set("title_font", v)} />
              <FontSelect label="Body & subtitle font" value={draft.body_font} onChange={(v) => set("body_font", v)} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Segmented label="Subtitles" value={draft.subtitle_style} onChange={(v) => set("subtitle_style", v)} options={[{ id: "box", name: "Box" }, { id: "outline", name: "Outline" }]} />
              <Segmented label="Key word" value={draft.emphasis} onChange={(v) => set("emphasis", v)} options={[{ id: "color", name: "Main colour" }, { id: "serif_italic", name: "Serif italic" }]} />
              <Segmented label="Background effect" value={draft.backdrop} onChange={(v) => set("backdrop", v)} options={[{ id: "glow", name: "Glow" }, { id: "rays", name: "Rays" }, { id: "plain", name: "Plain" }]} />
              <Segmented label="Letters" value={draft.uppercase ? "upper" : "normal"} onChange={(v) => set("uppercase", v === "upper")} options={[{ id: "normal", name: "Normal" }, { id: "upper", name: "ALL CAPS" }]} />
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs text-muted">Preview</p>
            <BrandPreview brand={draft} />
          </div>
        </div>

        {error && <p className="mt-4 text-sm text-danger">{error}</p>}

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {id && canDelete && (
            <button type="button" onClick={remove} disabled={busy} className={`rounded-lg px-3 py-2 text-sm ${confirmDelete ? "bg-danger/15 text-danger" : "text-muted hover:text-danger"}`}>
              {confirmDelete ? "Click again to delete" : "Delete"}
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-muted hover:bg-surface-2 hover:text-foreground">Cancel</button>
            <button type="button" onClick={save} disabled={busy || !draft.name.trim()} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50">
              {busy ? "Saving…" : id ? "Save changes" : "Create brand kit"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
