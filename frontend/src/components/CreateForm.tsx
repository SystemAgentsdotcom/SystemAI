"use client";

/** "New video": a full-screen flow, one question per screen, with a live 9:16 preview of the chosen look. */

import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Energy, type Job } from "@/lib/api";
import { EnergyPicker, Icon, StylePicker, StyleThumb, UsePicker, usePresets, VoicePicker } from "./Choices";
import { appendExtras, BrollPicker, DEFAULT_EXTRAS, THAudioOptions, type THExtras } from "./TalkingHeadExtras";
import TourForm from "./TourForm";
import VideoTourForm from "./VideoTourForm";

const MAX_MB = 50;
const MAX_VIDEO_MB = 2048;
const MAX_SCRIPT = 4000;
const SPEEDS = [["slow", "Slower"], ["normal", "Normal"], ["fast", "Faster"]] as const;

type Mode = "voiceover" | "talking_head" | "property_tour";
const MODES: { id: Mode; name: string; hint: string; icon: string }[] = [
  { id: "voiceover", name: "Voice-over", hint: "Animated video from a script or recording", icon: "type" },
  { id: "talking_head", name: "Talking head", hint: "Edit a video of you talking to camera", icon: "video" },
  { id: "property_tour", name: "Property tour", hint: "From listing photos or a walkthrough video", icon: "home" },
];
const STEPS = ["Format", "Purpose", "Content", "Look"];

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
      className={`flex cursor-pointer items-center gap-4 rounded-2xl border border-dashed bg-surface p-4 transition ${
        over ? "border-accent bg-accent/5" : file ? "border-accent/50" : "border-line hover:border-foreground/30"
      }`}
    >
      <div className={`grid size-11 shrink-0 place-items-center rounded-xl ${file ? "bg-accent text-white" : "bg-surface-2 text-foreground"}`}>{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{label}</p>
        <p className="truncate text-sm text-muted">{file ? `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)` : hint}</p>
      </div>
      {file && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFile(null);
            if (input.current) input.current.value = "";
          }}
          className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground"
        >
          Remove
        </button>
      )}
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex rounded-full bg-surface-2 p-1 text-sm" role="radiogroup" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}
          className={`rounded-full px-4 py-1.5 font-medium transition ${value === id ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"}`}>
          {name}
        </button>
      ))}
    </div>
  );
}

function Toggle({ title, checked, onChange }: { title: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-2.5">
      <span className="text-sm font-medium">{title}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 accent-[var(--accent)]" />
    </label>
  );
}

export default function CreateFlow({ password, onCreated, onClose }: { password: string; onCreated: (job: Job) => void; onClose: () => void }) {
  const presets = usePresets(password);
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<Mode>("voiceover");
  const [tourSource, setTourSource] = useState<"photos" | "video">("photos");
  const [useCase, setUseCase] = useState("auto");
  const [style, setStyle] = useState("modern");
  const [source, setSource] = useState<"script" | "audio">("script");
  const [script, setScript] = useState("");
  const [voice, setVoice] = useState("af_heart");
  const [speed, setSpeed] = useState<"slow" | "normal" | "fast">("normal");
  const [title, setTitle] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [captions, setCaptions] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<"word" | "phrase">("word");
  const [cutSilences, setCutSilences] = useState(true);
  const [energy, setEnergy] = useState<Energy>("dynamic");
  const [extras, setExtras] = useState<THExtras>(DEFAULT_EXTRAS);
  const [upload, setUpload] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioUrl = useMemo(() => (audio ? URL.createObjectURL(audio) : null), [audio]);
  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && upload === null && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, upload]);

  const isTour = mode === "property_tour";
  const main = mode === "talking_head" ? video : source === "audio" ? audio : null;
  const contentReady = mode === "talking_head" ? Boolean(video) : source === "script" ? script.trim().length >= 20 : Boolean(audio);
  const uploading = upload !== null;
  const lastStep = isTour ? 1 : 3;
  const canContinue = step !== 2 || contentReady;
  const styleObj = presets?.styles.find((s) => s.id === style) ?? presets?.styles[0];
  const previewWords = (title || script).trim().split(/[.,!?;:\n]/)[0].split(/\s+/).slice(0, 4).join(" ");

  const pickUse = (id: string) => {
    const u = presets?.uses.find((x) => x.id === id);
    if (!u) return;
    setUseCase(u.id);
    setStyle(u.style);
    setCaptionStyle(u.caption_style);
    setExtras((x) => ({ ...x, music: u.music ? `builtin:${u.music}` : "none" }));
  };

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
  };

  const submit = async () => {
    if (!contentReady) return;
    setError(null);
    setUpload(0);
    const form = new FormData();
    form.append("mode", mode);
    form.append("title", title);
    form.append("captions", String(captions));
    form.append("template", style);
    form.append("use_case", useCase);
    if (mode === "voiceover") form.append("energy", energy);
    if (mode === "talking_head") form.append("caption_style", captionStyle);
    form.append("cut_silences", String(cutSilences));
    if (pdf) form.append("pdf", pdf);
    if (main) form.append(mode === "talking_head" ? "video" : "audio", main);
    else {
      form.append("script", script);
      form.append("voice", voice);
      form.append("voice_speed", speed);
    }
    if (mode === "talking_head") appendExtras(form, extras);
    try {
      onCreated(await api.createJob(password, form, setUpload));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setUpload(null);
    }
  };

  const next = () => (step === lastStep ? submit() : setStep(step + 1));

  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-background" role="dialog" aria-modal aria-label="New video">
      {/* top bar */}
      <div className="sticky top-0 z-10 border-b border-line bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
          <button onClick={onClose} disabled={uploading} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-surface-2 disabled:opacity-40">
            <Icon name="x" className="size-5" />
          </button>
          <ol className="flex flex-1 items-center justify-center gap-2" aria-label="Steps">
            {(isTour ? STEPS.slice(0, 2) : STEPS).map((name, i) => (
              <li key={name} className="flex items-center gap-2">
                <span className={`h-1.5 w-8 rounded-full transition-colors sm:w-14 ${i <= step ? "bg-foreground" : "bg-line"}`} />
                <span className={`hidden text-sm sm:inline ${i === step ? "font-semibold" : "text-muted"}`}>{name}</span>
              </li>
            ))}
          </ol>
          <span className="size-9" />
        </div>
      </div>

      {/* body */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-16">
        <div className="min-w-0">
          {step === 0 && (
            <>
              <h2 className="text-3xl font-bold tracking-tight">What do you want to make?</h2>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                {MODES.map((m) => {
                  const on = mode === m.id;
                  return (
                    <button key={m.id} type="button" onClick={() => setMode(m.id)} aria-pressed={on}
                      className={`flex flex-col items-start rounded-3xl border bg-surface p-5 text-left transition ${on ? "border-accent ring-2 ring-accent/25" : "border-line hover:border-foreground/25"}`}>
                      <span className={`grid size-12 place-items-center rounded-2xl ${on ? "bg-accent text-white" : "bg-surface-2"}`}>
                        <Icon name={m.icon} className="size-6" />
                      </span>
                      <span className="mt-8 text-lg font-semibold">{m.name}</span>
                      <span className="mt-1 text-sm text-muted">{m.hint}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {step === 1 && isTour && (
            <>
              <h2 className="text-3xl font-bold tracking-tight">Add the property</h2>
              <div className="mt-6">
                <Segmented label="Tour source" value={tourSource} onChange={setTourSource} options={[["photos", "Photos"], ["video", "Walkthrough video"]] as const} />
              </div>
              <div className="mt-6 max-w-2xl">
                {tourSource === "photos" ? <TourForm password={password} onCreated={onCreated} /> : <VideoTourForm password={password} onCreated={onCreated} />}
              </div>
            </>
          )}

          {step === 1 && !isTour && (
            <>
              <h2 className="text-3xl font-bold tracking-tight">What is it for?</h2>
              <p className="mt-2 text-muted">We set the style, music and pacing to match.</p>
              <div className="mt-8">{presets ? <UsePicker uses={presets.uses} value={useCase} onChange={(u) => pickUse(u.id)} /> : <p className="text-muted">Loading…</p>}</div>
            </>
          )}

          {step === 2 && mode === "voiceover" && (
            <>
              <h2 className="text-3xl font-bold tracking-tight">What should it say?</h2>
              <div className="mt-6">
                <Segmented label="Voice-over source" value={source} onChange={setSource} options={[["script", "Type a script"], ["audio", "Upload a recording"]] as const} />
              </div>
              {source === "script" ? (
                <div className="mt-6 space-y-6">
                  <div>
                    <textarea
                      value={script}
                      onChange={(e) => setScript(e.target.value.slice(0, MAX_SCRIPT))}
                      rows={7}
                      autoFocus
                      placeholder="Austin home prices dropped 12% this year, the biggest fall since 2011. Here is what that means for buyers…"
                      className="w-full resize-y rounded-2xl border border-line bg-surface px-4 py-3.5 text-base leading-relaxed outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
                      aria-label="Script"
                    />
                    <p className="mt-2 flex justify-between gap-3 text-sm text-muted">
                      <span>Numbers you mention become charts.</span>
                      {script.trim() && <span className="shrink-0">About {Math.max(1, Math.round(script.trim().split(/\s+/).length / 2.5))} seconds</span>}
                    </p>
                  </div>
                  {presets && (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-semibold">Voice</h3>
                        <Segmented label="Speaking speed" value={speed} onChange={setSpeed} options={SPEEDS} />
                      </div>
                      <div className="mt-3"><VoicePicker voices={presets.voices} value={voice} onChange={setVoice} /></div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  <DropZone label="Voice-over recording" hint="MP3, WAV or M4A, up to 50 MB" accept=".mp3,.wav,.m4a,.aac,.ogg,.flac,audio/*" file={audio} onFile={pick("audio")} icon={<Icon name="mic" />} />
                  {audioUrl && <audio controls src={audioUrl} className="h-10 w-full" />}
                </div>
              )}
            </>
          )}

          {step === 2 && mode === "talking_head" && (
            <>
              <h2 className="text-3xl font-bold tracking-tight">Add your video</h2>
              <p className="mt-2 text-muted">Raw footage is fine. We cut the pauses and mistakes.</p>
              <div className="mt-8 space-y-3">
                <DropZone label="Talking-head video" hint="MP4 or MOV, up to 2 GB" accept=".mp4,.mov,.m4v,.webm,.mkv,video/*" file={video} onFile={pick("video")} icon={<Icon name="video" />} />
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="text-3xl font-bold tracking-tight">Pick a look</h2>
              <p className="mt-2 text-muted">You can switch it after the video is made.</p>
              <div className="mt-8">{presets && <StylePicker styles={presets.styles} value={style} onChange={setStyle} />}</div>
              {mode === "voiceover" && presets?.energies && (
                <div className="mt-8">
                  <h3 className="font-semibold">Animation energy</h3>
                  <p className="mt-0.5 text-sm text-muted">How strong the motion effects are. The AI picks the effects for each scene.</p>
                  <div className="mt-3"><EnergyPicker energies={presets.energies} value={energy} onChange={setEnergy} /></div>
                </div>
              )}

              <details className="group mt-10 rounded-2xl border border-line bg-surface [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 font-semibold">
                  More settings
                  <Icon name="plus" className="size-4 transition group-open:rotate-45" />
                </summary>
                <div className="space-y-4 border-t border-line px-5 pb-5 pt-4">
                  <label className="block">
                    <span className="text-sm font-medium">Title</span>
                    <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Taken from your script or file"
                      className="mt-1.5 w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:border-accent" />
                  </label>
                  <div className="divide-y divide-line">
                    <Toggle title="Subtitles" checked={captions} onChange={setCaptions} />
                    {mode === "talking_head" && <Toggle title="Remove pauses" checked={cutSilences} onChange={setCutSilences} />}
                  </div>
                  {mode === "talking_head" && captions && (
                    <Segmented label="Subtitle style" value={captionStyle} onChange={setCaptionStyle} options={[["word", "One word at a time"], ["phrase", "Short phrases"]] as const} />
                  )}
                  {mode === "talking_head" && <THAudioOptions value={extras} onChange={setExtras} password={password} />}
                  <DropZone label="Numbers from a PDF" hint="Optional, for charts" accept=".pdf,application/pdf" file={pdf} onFile={pick("pdf")} icon={<Icon name="bar-chart-3" />} />
                  {mode === "talking_head" && <BrollPicker value={extras.photos} onChange={(photos) => setExtras((x) => ({ ...x, photos }))} onError={setError} />}
                </div>
              </details>
            </>
          )}

          {error && <p className="mt-6 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
        </div>

        {/* live preview */}
        {!isTour && styleObj && (
          <aside className="hidden lg:block">
            <div className="sticky top-28">
              <div className="rounded-[2.4rem] bg-foreground p-2.5 shadow-2xl shadow-foreground/20">
                <StyleThumb style={styleObj} headline={previewWords || undefined} className="rounded-[1.9rem]" />
              </div>
              <p className="mt-4 text-center text-sm text-muted">{styleObj.name} look</p>
            </div>
          </aside>
        )}
      </div>

      {/* bottom bar */}
      {!(isTour && step === 1) && (
        <div className="sticky bottom-0 border-t border-line bg-background/90 backdrop-blur">
          <div className="mx-auto flex h-20 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <button onClick={() => setStep(step - 1)} disabled={step === 0 || uploading}
              className="flex items-center gap-2 rounded-full px-4 py-2.5 font-medium text-muted hover:bg-surface-2 hover:text-foreground disabled:invisible">
              <Icon name="arrow-left" className="size-4" /> Back
            </button>
            <button onClick={next} disabled={!canContinue || uploading}
              className="rounded-full bg-foreground px-8 py-3 font-semibold text-white transition hover:bg-foreground/85 disabled:cursor-not-allowed disabled:opacity-30">
              {uploading ? `Uploading ${Math.round((upload ?? 0) * 100)}%` : step === lastStep ? "Make video" : "Continue"}
            </button>
          </div>
        </div>
      )}
      {isTour && step === 1 && (
        <div className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6">
          <button onClick={() => setStep(0)} className="flex items-center gap-2 rounded-full px-4 py-2.5 font-medium text-muted hover:bg-surface-2 hover:text-foreground">
            <Icon name="arrow-left" className="size-4" /> Back
          </button>
        </div>
      )}
    </div>
  );
}
