"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Job } from "@/lib/api";
import { Step, StylePicker, UsePicker, usePresets, VoicePicker } from "./Choices";
import { appendExtras, BrollPicker, DEFAULT_EXTRAS, THAudioOptions, type THExtras } from "./TalkingHeadExtras";
import TourForm from "./TourForm";
import VideoTourForm from "./VideoTourForm";

const MAX_MB = 50;
const MAX_VIDEO_MB = 2048;
const MAX_SCRIPT = 4000;
const SPEEDS = [["slow", "Slower"], ["normal", "Normal"], ["fast", "Faster"]] as const;

type Mode = "voiceover" | "talking_head" | "property_tour";
const MODES: { id: Mode; name: string; desc: string }[] = [
  { id: "voiceover", name: "Voice-over", desc: "Script or audio → motion graphics" },
  { id: "talking_head", name: "Talking head", desc: "Raw footage → edited video" },
  { id: "property_tour", name: "Property tour", desc: "Photos or video → tour" },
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
  onCreated,
}: {
  password: string;
  onCreated: (job: Job) => void;
}) {
  const [mode, setMode] = useState<Mode>("voiceover");
  const [tourSource, setTourSource] = useState<"photos" | "video">("photos");
  const [title, setTitle] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [captions, setCaptions] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<"word" | "phrase">("word");
  const [cutSilences, setCutSilences] = useState(true);
  const [extras, setExtras] = useState<THExtras>(DEFAULT_EXTRAS);
  const presets = usePresets(password);
  const [useCase, setUseCase] = useState("auto");
  const [style, setStyle] = useState("modern");
  const [source, setSource] = useState<"script" | "audio">("script");
  const [script, setScript] = useState("");
  const [voice, setVoice] = useState("af_heart");
  const [speed, setSpeed] = useState<"slow" | "normal" | "fast">("normal");
  const [upload, setUpload] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioUrl = useMemo(() => (audio ? URL.createObjectURL(audio) : null), [audio]);
  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const main = mode === "talking_head" ? video : mode === "voiceover" && source === "audio" ? audio : null;
  const scriptReady = mode === "voiceover" && source === "script" && script.trim().length >= 20;
  const ready = Boolean(main) || scriptReady;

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
    if (!ready) return;
    setError(null);
    setUpload(0);
    const form = new FormData();
    form.append("mode", mode);
    form.append("title", title);
    form.append("captions", String(captions));
    if (mode === "talking_head") form.append("caption_style", captionStyle);
    form.append("cut_silences", String(cutSilences));
    form.append("template", style);
    form.append("use_case", useCase);
    if (pdf) form.append("pdf", pdf);
    if (main) form.append(mode === "talking_head" ? "video" : "audio", main);
    else {
      form.append("script", script);
      form.append("voice", voice);
      form.append("voice_speed", speed);
    }
    if (mode === "talking_head") appendExtras(form, extras);
    try {
      const job = await api.createJob(password, form, setUpload);
      onCreated(job);
      setTitle("");
      setPdf(null);
      setAudio(null);
      setVideo(null);
      setScript("");
      setExtras((x) => ({ ...x, photos: [] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUpload(null);
    }
  };

  const uploading = upload !== null;

  return (
    <div className="h-fit rounded-2xl border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-6">
      <h2 className="text-base font-semibold">New video</h2>

      <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface-2 p-1 text-sm" role="tablist" aria-label="Video type">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            onClick={() => {
              setMode(m.id);
              setError(null);
              const u = presets?.uses.find((x) => x.id === useCase);
              if (m.id === "talking_head" && u) setExtras((x) => ({ ...x, music: u.music ? `builtin:${u.music}` : "none" }));
            }}
            className={`rounded-lg px-2 py-2 text-left transition ${mode === m.id ? "bg-accent text-white" : "text-muted hover:text-foreground"}`}
          >
            <span className="block font-semibold leading-tight">{m.name}</span>
            <span className={`block text-[11px] leading-tight ${mode === m.id ? "text-white/80" : "text-muted"}`}>{m.desc}</span>
          </button>
        ))}
      </div>
      {mode === "property_tour" ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-line p-1 text-sm" role="tablist" aria-label="Tour source">
            {([["photos", "From photos", "Listing photos, 3D camera moves"], ["video", "From video", "Raw walkthrough footage"]] as const).map(([id, name, desc]) => (
              <button key={id} type="button" role="tab" aria-selected={tourSource === id} onClick={() => setTourSource(id)}
                className={`rounded-lg px-2 py-1.5 text-left transition ${tourSource === id ? "bg-surface-2 text-foreground ring-1 ring-accent" : "text-muted hover:text-foreground"}`}>
                <span className="block font-medium leading-tight">{name}</span>
                <span className="block text-[11px] leading-tight text-muted">{desc}</span>
              </button>
            ))}
          </div>
          {tourSource === "photos" ? <TourForm password={password} onCreated={onCreated} /> : <VideoTourForm password={password} onCreated={onCreated} />}
        </>
      ) : (
      <form onSubmit={submit}>
      <p className="mt-3 text-sm text-muted">
        {mode === "voiceover"
          ? "Type what should be said (or upload a recording). AI turns it into an animated video with charts and titles."
          : "Upload a video of someone talking to camera. AI edits it: captions, zooms, icons, number cards and music."}
      </p>

      {presets && (
        <>
          <Step n={1} title="What is this video for?" />
          <div className="mt-2">
            <UsePicker uses={presets.uses} value={useCase} onChange={(u) => {
              setUseCase(u.id);
              setStyle(u.style);
              setCaptionStyle(u.caption_style);
              if (mode === "talking_head") setExtras((x) => ({ ...x, music: u.music ? `builtin:${u.music}` : "none" }));
            }} />
          </div>
        </>
      )}

      <Step n={presets ? 2 : 1} title={mode === "voiceover" ? "What should it say?" : "Your video"} />
      <div className="mt-2 space-y-3">
        {mode === "voiceover" ? (
          <>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-line p-1 text-sm" role="tablist" aria-label="Voice-over source">
              {([["script", "Type a script", "We make the voice for you"], ["audio", "Upload audio", "Your own recording"]] as const).map(([id, name, desc]) => (
                <button key={id} type="button" role="tab" aria-selected={source === id} onClick={() => setSource(id)}
                  className={`rounded-lg px-2 py-1.5 text-left transition ${source === id ? "bg-surface-2 text-foreground ring-1 ring-accent" : "text-muted hover:text-foreground"}`}>
                  <span className="block font-medium leading-tight">{name}</span>
                  <span className="block text-[11px] leading-tight text-muted">{desc}</span>
                </button>
              ))}
            </div>
            {source === "script" ? (
              <>
                <div>
                  <textarea
                    value={script}
                    onChange={(e) => setScript(e.target.value.slice(0, MAX_SCRIPT))}
                    rows={6}
                    placeholder="e.g. Austin home prices dropped 12% this year. That is the biggest fall since 2011. Here is what it means for you as a buyer…"
                    className="w-full resize-y rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-sm outline-none focus:border-accent"
                    aria-label="Script"
                  />
                  <p className="mt-1 flex justify-between gap-3 text-[11px] text-muted">
                    <span>Numbers you mention become animated charts and counters.</span>
                    {script.trim() && <span className="shrink-0">about {Math.max(1, Math.round(script.trim().split(/\s+/).length / 2.5))} s of video</span>}
                  </p>
                </div>
                {presets && (
                  <>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">Voice <span className="normal-case tracking-normal">· tap ▶ to listen</span></p>
                    <VoicePicker voices={presets.voices} value={voice} onChange={setVoice} />
                    <div className="grid grid-cols-3 gap-1 rounded-xl border border-line p-1 text-xs" role="radiogroup" aria-label="Speaking speed">
                      {SPEEDS.map(([id, name]) => (
                        <button key={id} type="button" role="radio" aria-checked={speed === id} onClick={() => setSpeed(id)}
                          className={`rounded-lg py-1.5 font-medium ${speed === id ? "bg-surface-2 text-foreground ring-1 ring-accent" : "text-muted hover:text-foreground"}`}>
                          {name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <DropZone
              label="Voice-over recording"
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
            )}
          </>
        ) : (
          <DropZone
            label="Talking-head video"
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
      </div>

      {presets && (
        <>
          <Step n={3} title="Pick a look" hint="you can change it later" />
          <div className="mt-2">
            <StylePicker styles={presets.styles} value={style} onChange={setStyle} />
          </div>
        </>
      )}

      <details className="mt-5 rounded-xl border border-line px-4 py-3 [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium">
          More options
          <span className="text-xs font-normal text-muted">title, data, subtitles{mode === "talking_head" ? ", photos, music" : ""}</span>
        </summary>
        <div className="mt-3">
      <label className="block text-xs font-medium uppercase tracking-wide text-muted" htmlFor="title">Title</label>
      <input
        id="title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Made from the file name or script if empty"
        maxLength={120}
        className="mt-1.5 w-full rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-sm outline-none focus:border-accent"
      />
      <div className="mt-3 space-y-3">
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
        {mode === "talking_head" && <BrollPicker value={extras.photos} onChange={(photos) => setExtras((x) => ({ ...x, photos }))} onError={setError} />}
      </div>
      <label className="mt-4 flex cursor-pointer items-center justify-between rounded-xl border border-line px-4 py-3">
        <span>
          <span className="block text-sm font-medium">Subtitles</span>
          <span className="block text-xs text-muted">{mode === "talking_head" ? "Spoken words appear word by word over the speaker" : "Spoken words appear at the bottom"}</span>
        </span>
        <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} className="size-5 accent-[var(--accent)]" />
      </label>
      {mode === "talking_head" && captions && (
        <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Caption style">
          {([
            ["word", "One word", "One word at a time, big greeting & sign-off, stacked titles"],
            ["phrase", "Phrase", "Short phrases build up word by word"],
          ] as const).map(([id, name, desc]) => (
            <button key={id} type="button" role="radio" aria-checked={captionStyle === id} onClick={() => setCaptionStyle(id)}
              className={`rounded-xl border p-2.5 text-left transition ${captionStyle === id ? "border-accent bg-accent/10 ring-1 ring-accent" : "border-line hover:border-muted"}`}>
              <span className="block text-sm font-medium">{name}</span>
              <span className="block text-[11px] leading-tight text-muted">{desc}</span>
            </button>
          ))}
        </div>
      )}
      {mode === "talking_head" && (
        <label className="mt-2 flex cursor-pointer items-center justify-between rounded-xl border border-line px-4 py-3">
          <span>
            <span className="block text-sm font-medium">Remove pauses</span>
            <span className="block text-xs text-muted">Cut silences between sentences (jump cuts)</span>
          </span>
          <input type="checkbox" checked={cutSilences} onChange={(e) => setCutSilences(e.target.checked)} className="size-5 accent-[var(--accent)]" />
        </label>
      )}
      {mode === "talking_head" && <THAudioOptions value={extras} onChange={setExtras} password={password} />}
        </div>
      </details>

      {error && <p className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

      <button
        disabled={!ready || uploading}
        className="mt-5 w-full rounded-xl bg-gradient-to-r from-accent to-[#6d5cf6] py-3 font-semibold shadow-lg shadow-accent/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {uploading ? `Uploading… ${Math.round((upload ?? 0) * 100)}%` : "Make my video"}
      </button>
      {!uploading && !ready && (
        <p className="mt-2 text-center text-xs text-muted">
          {mode === "talking_head" ? "Choose the talking-head video first." : source === "script" ? "Write at least a sentence or two." : "Choose a voice-over recording first."}
        </p>
      )}
      </form>
      )}
    </div>
  );
}
