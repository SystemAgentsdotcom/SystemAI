"use client";

import { useEffect, useState } from "react";
import {
  ACCENT_NAMES, api, BROLL_MOVES, fmtTime, LAYOUT_NAMES, mediaUrl, MOTION_NAMES, MOTIONS, SCENE_TYPE_NAMES, SPLIT_TYPES, TEXT_FX_NAMES,
  type Accent, type BrollMove, type Check, type Energy, type Job, type Layout, type Motion, type Plan, type Proposal, type Scene, type SceneType,
  type TextFx,
} from "@/lib/api";
import { EnergyPicker, Icon, StylePicker, usePresets } from "./Choices";
import CutEditor from "./CutEditor";
import { ProgressBar } from "./JobList";
import TourEditor from "./TourEditor";

const EXAMPLES = [
  "Make scene 3 a donut chart",
  "At 0:20 change the title to “Mobile wins”",
  "Shorten the text in scene 5",
  "Turn off subtitles",
  "Use an icon of a rocket in the opening",
];

const TH_EXAMPLES = [
  "Make scene 4 a split screen with a bar chart",
  "At 0:30 show a number card",
  "Use full-screen words for scene 6",
  "Scene 2: just the speaker, no icon",
  "Turn off subtitles",
];

const NEEDS_ITEMS: SceneType[] = ["bar_chart", "line_chart", "comparison", "list"];
const NEEDS_VALUE: SceneType[] = ["stat", "donut"];

const input = "w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm outline-none focus:border-accent";

// ---------- AI revision in progress (shared by Quick changes and Ask AI) ----------

function useProposal(jobId: string, password: string) {
  const [proposal, setProposal] = useState<Proposal>({ status: "none" });
  // Pick up a revision that was already being prepared…
  useEffect(() => {
    let alive = true;
    api.getRevision(password, jobId).then(
      (p) => alive && setProposal(p),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [jobId, password]);
  // …and poll while the AI is thinking.
  useEffect(() => {
    if (proposal.status !== "thinking") return;
    const id = setInterval(() => {
      api.getRevision(password, jobId).then(setProposal, () => undefined);
    }, 3000);
    return () => clearInterval(id);
  }, [proposal.status, jobId, password]);
  return [proposal, setProposal] as const;
}

function ProposalBox({ proposal, busy, onApply, onDiscard }: { proposal: Proposal; busy: boolean; onApply: () => void; onDiscard: () => void }) {
  if (proposal.status === "thinking") {
    return (
      <div className="mt-4 flex items-center gap-3 rounded-xl border border-accent/40 bg-accent/10 p-4 text-sm">
        <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        <span>AI is working on <b>{proposal.label || "your request"}</b>… this takes about a minute.</span>
      </div>
    );
  }
  if (proposal.status === "failed") {
    return (
      <div className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
        {proposal.error}
        <button onClick={onDiscard} className="ml-2 underline">OK</button>
      </div>
    );
  }
  if (proposal.status !== "ready") return null;
  return (
    <div className="mt-4 rounded-xl border border-line bg-surface-2 p-4">
      <p className="text-sm font-semibold text-foreground">{proposal.label ? `${proposal.label}: what will change` : "Proposed changes"}</p>
      {proposal.changes && proposal.changes.length > 0 ? (
        <ul className="mt-2 space-y-1.5 text-sm">
          {proposal.changes.map((c, i) => <li key={i} className="flex gap-2"><span className="text-accent">•</span>{c}</li>)}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">The AI did not find anything to change. Try another option.</p>
      )}
      <div className="mt-4 flex gap-2">
        <button onClick={onApply} disabled={busy || !proposal.changes?.length} className="flex-1 rounded-lg bg-accent text-white py-2 text-sm font-semibold hover:brightness-110 disabled:opacity-40">
          Apply & render
        </button>
        <button onClick={onDiscard} className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface">Discard</button>
      </div>
    </div>
  );
}

// ---------- Quick changes (no typing) ----------

function QuickChanges({ job, password, plannerAi, onChanged }: { job: Job; password: string; plannerAi: boolean; onChanged: () => void }) {
  const presets = usePresets(password);
  const [proposal, setProposal] = useProposal(job.id, password);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = job.status !== "done";
  const thinking = proposal.status === "thinking";
  const mode = job.mode ?? "voiceover";

  useEffect(() => {
    api.getPlan(password, job.id).then(setPlan, () => undefined);
  }, [job.id, job.current_version, password]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const quick = (action: string, scene?: number) => run(async () => setProposal(await api.startQuickChange(password, job.id, action, scene)));
  const restyle = (change: { template?: string; captions?: boolean; energy?: Energy }) => run(async () => {
    await api.restyle(password, job.id, change);
    onChanged();
  });
  const apply = () => run(async () => {
    await api.applyRevision(password, job.id);
    setProposal({ status: "none" });
    onChanged();
  });
  const discard = async () => {
    await api.discardRevision(password, job.id).catch(() => undefined);
    setProposal({ status: "none" });
  };

  if (!presets) return <p className="text-sm text-muted">Loading…</p>;
  const actions = presets.quick_actions.filter((a) => a.modes.includes(mode));
  const aiOff = !plannerAi;
  const disabled = locked || busy || thinking || proposal.status === "ready";
  const th = plan?.mode === "talking_head";

  return (
    <div>
      <h3 className="font-semibold">Look</h3>
      <p className="mt-0.5 text-sm text-muted">Remakes the video in a new style.</p>
      <div className="mt-2">
        <StylePicker styles={presets.styles} value={job.template} compact disabled={disabled} onChange={(id) => id !== job.template && restyle({ template: id })} />
      </div>

      {mode === "voiceover" && presets.energies && (
        <>
          <h3 className="mt-8 font-semibold">Animation energy</h3>
          <p className="mt-0.5 text-sm text-muted">Remakes the video with calmer or stronger motion. The scenes stay the same.</p>
          <div className="mt-2">
            <EnergyPicker energies={presets.energies} value={job.energy ?? "dynamic"} disabled={disabled}
              onChange={(id) => id !== (job.energy ?? "dynamic") && restyle({ energy: id })} />
          </div>
        </>
      )}

      <h3 className="mt-8 font-semibold">Quick fixes</h3>
      {aiOff && <p className="mt-0.5 text-sm text-amber-700">These need an AI key on the server. Look and subtitles still work.</p>}
      <div className="mt-2 grid grid-cols-2 gap-2">
        {actions.map((a) => {
          const isCaptions = a.kind === "captions";
          const off = disabled || (!isCaptions && aiOff);
          return (
            <button key={a.id} type="button" disabled={off}
              onClick={() => (isCaptions ? restyle({ captions: !(job.captions ?? true) }) : quick(a.id))}
              className="flex items-center gap-2.5 rounded-2xl border border-line px-3.5 py-3 text-left text-sm font-medium transition hover:border-foreground/30 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40">
              <Icon name={a.icon} className="size-4 shrink-0" />
              <span className="leading-tight">{isCaptions ? (job.captions ?? true ? "Turn subtitles off" : "Turn subtitles on") : a.label}</span>
            </button>
          );
        })}
      </div>

      <ProposalBox proposal={proposal} busy={busy} onApply={apply} onDiscard={discard} />
      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

      {plan && (
        <>
          <h3 className="mt-8 font-semibold">Change one scene</h3>
          <p className="mt-0.5 text-sm text-muted">AI tries something new for that moment only.</p>
          <ul className="mt-2 space-y-1.5">
            {plan.scenes.map((sc, i) => (
              <li key={i} className="flex items-center gap-3 rounded-2xl border border-line px-3.5 py-2.5">
                <span className="w-9 shrink-0 text-xs tabular-nums text-muted">{fmtTime(plan.beats[i]?.start ?? 0)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{sc.layout === "speaker" || sc.layout === "cutaway" ? `“${plan.beats[i]?.text ?? ""}”` : sc.headline || plan.beats[i]?.text}</span>
                  <span className="block text-[11px] text-muted">{th ? LAYOUT_NAMES[sc.layout ?? "speaker"].replace(" (graphic on top)", "").replace(" (B-roll)", "") : SCENE_TYPE_NAMES[sc.type]}</span>
                </span>
                <button type="button" disabled={disabled || aiOff} onClick={() => quick("scene", i + 1)} title="Try something else for this scene"
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-semibold hover:bg-line disabled:opacity-40">
                  <Icon name="shuffle" className="size-3.5" /> Try another
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------- Ask AI ----------

function AskAi({ job, password, plannerAi, onApplied }: { job: Job; password: string; plannerAi: boolean; onApplied: () => void }) {
  const [text, setText] = useState("");
  const [proposal, setProposal] = useProposal(job.id, password);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = job.status !== "done";

  const start = async () => {
    setError(null);
    setBusy(true);
    try {
      setProposal(await api.startRevision(password, job.id, text));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.applyRevision(password, job.id);
      setProposal({ status: "none" });
      setText("");
      onApplied();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    await api.discardRevision(password, job.id).catch(() => undefined);
    setProposal({ status: "none" });
  };

  if (!plannerAi) {
    return <p className="rounded-xl bg-surface-2 p-4 text-sm text-muted">No AI is set up on the server, so written requests are unavailable. Add a free Gemini key (see README) or use “Edit scenes”.</p>;
  }

  return (
    <div>
      <p className="text-sm text-muted">Describe what to change. Mention a scene number or a time (e.g. “0:20”) for the best results.</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={1000}
        disabled={locked || proposal.status === "thinking"}
        placeholder="e.g. Make scene 3 a donut chart and change its title to “Mobile share”"
        className={`${input} mt-3 resize-y`}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {(job.mode === "talking_head" ? TH_EXAMPLES : EXAMPLES).map((ex) => (
          <button key={ex} type="button" onClick={() => setText(ex)} className="rounded-full border border-line px-2.5 py-1 text-[11px] text-muted hover:border-muted hover:text-foreground">
            {ex}
          </button>
        ))}
      </div>

      {proposal.status !== "ready" && (
        <button
          onClick={start}
          disabled={locked || busy || text.trim().length < 3 || proposal.status === "thinking"}
          className="mt-4 w-full rounded-xl bg-accent text-white py-2.5 text-sm font-semibold hover:brightness-110 disabled:opacity-40"
        >
          {proposal.status === "thinking" ? "AI is preparing the changes… (about 1–2 min)" : "Preview changes"}
        </button>
      )}

      {proposal.status !== "thinking" && <ProposalBox proposal={proposal} busy={busy} onApply={apply} onDiscard={discard} />}
      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

// ---------- Automatic checks ----------

function CheckReport({ checks }: { checks: Check[] | null }) {
  if (!checks?.length) return null;
  const warnings = checks.filter((c) => c.level === "warn").length;
  return (
    <div className="mt-6">
      <p className="text-sm font-semibold text-foreground">
        Automatic check{" "}
        <span className={warnings ? "text-amber-600" : "text-success"}>· {warnings ? `${warnings} to look at` : "all good"}</span>
      </p>
      <ul className="mt-2 space-y-1.5">
        {checks.map((c, i) => (
          <li key={i} className="flex gap-2 text-xs leading-snug">
            <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-bold ${c.level === "ok" ? "bg-success/20 text-success" : "bg-amber-400/20 text-amber-600"}`}>
              {c.level === "ok" ? "✓" : "!"}
            </span>
            <span className="text-muted">{c.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Edit scenes ----------

function SceneEditor({ scene, index, beat, th, photos, onChange }: { scene: Scene; index: number; beat: Plan["beats"][number]; th: boolean; photos: NonNullable<Plan["photos"]>; onChange: (s: Scene) => void }) {
  const set = (patch: Partial<Scene>) => onChange({ ...scene, ...patch });
  const setItem = (i: number, patch: Partial<Scene["items"][number]>) => set({ items: scene.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) });
  const setAccent = (i: number, patch: Partial<Accent>) => set({ accents: (scene.accents ?? []).map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const layout: Layout = scene.layout ?? "speaker";
  // Which graphic fields apply. Talking-head "speaker" and "cutaway" beats only use the captions.
  const shown: SceneType | null = !th
    ? scene.type
    : layout === "split" ? scene.type : layout === "speaker_stat" ? "stat" : layout === "speaker_icon" ? "icon" : null;
  const numericItems = shown !== "list";
  const setLayout = (l: Layout) =>
    set({
      layout: l,
      type: l === "speaker_stat" ? "stat" : l === "speaker_icon" ? "icon" : l === "split" ? (SPLIT_TYPES.includes(scene.type) ? scene.type : "kinetic") : "kinetic",
      ...(l === "broll" ? { photo: scene.photo ?? 0, move: scene.move ?? "push_in", accents: [] } : {}),
    });
  // B-roll is only offered when the video has property photos.
  const layouts = (Object.keys(LAYOUT_NAMES) as Layout[]).filter((l) => l !== "broll" || photos.length > 0 || layout === "broll");
  const photoLabel = (i: number | undefined) => (i !== undefined && photos[i] ? photos[i].label || `Photo ${i + 1}` : "Photo");
  const chip = th
    ? layout === "broll" ? `Photo · ${photoLabel(scene.photo)}` : LAYOUT_NAMES[layout].replace(" (graphic on top)", "") + (layout === "split" ? ` · ${SCENE_TYPE_NAMES[scene.type]}` : "")
    : SCENE_TYPE_NAMES[scene.type];
  return (
    <details className="group rounded-xl border border-line bg-surface-2 open:bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
        <span className="w-7 shrink-0 font-mono text-xs text-muted">{String(index + 1).padStart(2, "0")}</span>
        <span className="w-12 shrink-0 font-mono text-xs text-muted">{fmtTime(beat.start)}</span>
        <span className="shrink-0 rounded-md bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent">{chip}</span>
        <span className="min-w-0 flex-1 truncate text-sm">{shown === null ? beat.text : scene.headline}</span>
      </summary>
      <div className="space-y-3 border-t border-line px-4 pb-4 pt-3">
        <p className="text-xs italic text-muted">“{beat.text || "(no speech)"}”</p>
        {th && (
          <label className="block text-xs text-muted">Layout
            <select value={layout} onChange={(e) => setLayout(e.target.value as Layout)} className={`${input} mt-1`}>
              {layouts.map((l) => <option key={l} value={l}>{LAYOUT_NAMES[l]}</option>)}
            </select>
          </label>
        )}
        {th && layout === "broll" && (
          <div>
            <p className="text-xs text-muted">Photo</p>
            <div className="mt-1 grid grid-cols-4 gap-2 sm:grid-cols-6">
              {photos.map((ph, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => set({ photo: i })}
                  aria-pressed={scene.photo === i}
                  title={ph.label || `Photo ${i + 1}`}
                  className={`overflow-hidden rounded-lg border text-left ${scene.photo === i ? "border-accent ring-1 ring-accent" : "border-line hover:border-muted"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mediaUrl(ph.url) ?? ""} alt="" className="aspect-square w-full object-cover" />
                  <span className="block truncate px-1.5 py-1 text-[10px] text-muted">{ph.label || `Photo ${i + 1}`}</span>
                </button>
              ))}
            </div>
            <label className="mt-3 block text-xs text-muted">Camera move
              <select value={scene.move ?? "push_in"} onChange={(e) => set({ move: e.target.value as BrollMove })} className={`${input} mt-1`}>
                {(Object.keys(BROLL_MOVES) as BrollMove[]).map((m) => <option key={m} value={m}>{BROLL_MOVES[m]}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {(!th || layout === "split") && (
            <label className="text-xs text-muted">{th ? "Graphic" : "Scene type"}
              <select value={scene.type} onChange={(e) => set({ type: e.target.value as SceneType })} className={`${input} mt-1`}>
                {(th ? SPLIT_TYPES : (Object.keys(SCENE_TYPE_NAMES) as SceneType[])).map((t) => <option key={t} value={t}>{SCENE_TYPE_NAMES[t]}</option>)}
              </select>
            </label>
          )}
          {shown === "icon" ? (
            <label className="text-xs text-muted">Icon (describe it, e.g. “house”)
              <input value={scene.icon} onChange={(e) => set({ icon: e.target.value })} placeholder="house" className={`${input} mt-1`} />
            </label>
          ) : (
            <label className="text-xs text-muted">{th ? "Highlighted word (captions)" : "Highlighted word"}
              <input value={scene.emphasis} onChange={(e) => set({ emphasis: e.target.value })} className={`${input} mt-1`} />
            </label>
          )}
        </div>
        {shown !== null && (
          <label className="block text-xs text-muted">{shown === "quote" ? "Quote" : NEEDS_ITEMS.includes(shown) ? "Title" : th && shown !== "kinetic" ? "Label" : "Text"}
            <input value={scene.headline} onChange={(e) => set({ headline: e.target.value })} maxLength={140} className={`${input} mt-1`} />
          </label>
        )}
        {th && shown === null && (
          <p className="text-xs text-muted">{layout === "cutaway" ? "The spoken words appear big, one by one, on a full-screen panel." : layout === "broll" ? "The photo fills the screen while the voice and captions continue." : "The speaker with captions, no extra graphic."}</p>
        )}
        {(shown === "hook" || shown === "outro") && (
          <label className="block text-xs text-muted">Subtitle
            <input value={scene.sub} onChange={(e) => set({ sub: e.target.value })} maxLength={100} className={`${input} mt-1`} />
          </label>
        )}
        {shown && NEEDS_VALUE.includes(shown) && (
          <div className="grid grid-cols-3 gap-3">
            <label className="text-xs text-muted">Before
              <input value={scene.prefix} onChange={(e) => set({ prefix: e.target.value })} placeholder="$" className={`${input} mt-1`} />
            </label>
            <label className="text-xs text-muted">Number
              <input type="number" step="any" value={scene.value ?? ""} onChange={(e) => set({ value: e.target.value === "" ? null : Number(e.target.value) })} className={`${input} mt-1`} />
            </label>
            <label className="text-xs text-muted">After
              <input value={scene.suffix} onChange={(e) => set({ suffix: e.target.value })} placeholder="%" className={`${input} mt-1`} />
            </label>
          </div>
        )}
        {shown && NEEDS_ITEMS.includes(shown) && (
          <div>
            <p className="text-xs text-muted">{shown === "list" ? "Points" : "Data"}{shown === "comparison" ? " (exactly 2)" : ""}</p>
            <div className="mt-1 space-y-2">
              {scene.items.map((it, i) => (
                <div key={i} className="flex gap-2">
                  <input value={it.label} onChange={(e) => setItem(i, { label: e.target.value })} placeholder="Label" className={input} />
                  {numericItems && (
                    <input type="number" step="any" value={it.value ?? ""} onChange={(e) => setItem(i, { value: e.target.value === "" ? null : Number(e.target.value) })} placeholder="Value" className={`${input} max-w-28`} />
                  )}
                  <button type="button" onClick={() => set({ items: scene.items.filter((_, j) => j !== i) })} className="rounded-lg px-2 text-muted hover:text-danger" aria-label="Remove row">✕</button>
                </div>
              ))}
              {scene.items.length < 8 && (
                <button type="button" onClick={() => set({ items: [...scene.items, { label: "", value: numericItems ? 0 : null }] })} className="text-xs text-accent hover:underline">+ Add row</button>
              )}
            </div>
            {numericItems && (
              <div className="mt-2 grid grid-cols-2 gap-3">
                <label className="text-xs text-muted">Before numbers
                  <input value={scene.prefix} onChange={(e) => set({ prefix: e.target.value })} placeholder="$" className={`${input} mt-1`} />
                </label>
                <label className="text-xs text-muted">After numbers
                  <input value={scene.suffix} onChange={(e) => set({ suffix: e.target.value })} placeholder=" M" className={`${input} mt-1`} />
                </label>
              </div>
            )}
          </div>
        )}
        {!th && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-muted">Scene entrance
              <select value={scene.motion ?? "rise"} onChange={(e) => set({ motion: e.target.value as Motion })} className={`${input} mt-1`}>
                {MOTIONS.map((m) => <option key={m} value={m}>{MOTION_NAMES[m]}</option>)}
              </select>
            </label>
            <label className="block text-xs text-muted">Text animation
              <select value={scene.text_fx ?? "pop"} onChange={(e) => set({ text_fx: e.target.value as TextFx })} className={`${input} mt-1`}>
                {(Object.keys(TEXT_FX_NAMES) as TextFx[]).map((f) => <option key={f} value={f}>{TEXT_FX_NAMES[f]}</option>)}
              </select>
            </label>
          </div>
        )}
        {layout !== "broll" && (<div>
          <p className="text-xs text-muted">Extras that pop in on a spoken word {th ? "(speaker shots)" : "(text, number and icon scenes)"}</p>
          <div className="mt-1 space-y-2">
            {(scene.accents ?? []).map((a, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                <select value={a.kind} onChange={(e) => setAccent(i, { kind: e.target.value as Accent["kind"] })} className={input} aria-label="Extra type">
                  {(Object.keys(ACCENT_NAMES) as Accent["kind"][]).map((k) => <option key={k} value={k}>{ACCENT_NAMES[k]}</option>)}
                </select>
                <input value={a.text} onChange={(e) => setAccent(i, { text: e.target.value })} placeholder={a.kind === "icon" ? "icon, e.g. key" : a.kind === "number" ? "$400K" : "word"} className={input} aria-label="Extra content" />
                <input value={a.word} onChange={(e) => setAccent(i, { word: e.target.value })} placeholder="on word…" className={input} aria-label="Spoken word that triggers it" />
                <button type="button" onClick={() => set({ accents: (scene.accents ?? []).filter((_, j) => j !== i) })} className="rounded-lg px-2 text-muted hover:text-danger" aria-label="Remove extra">✕</button>
              </div>
            ))}
            {(scene.accents ?? []).length < 2 && (
              <button type="button" onClick={() => set({ accents: [...(scene.accents ?? []), { kind: "icon", text: "", word: "" }] })} className="text-xs text-accent hover:underline">
                + Add extra
              </button>
            )}
          </div>
        </div>)}
      </div>
    </details>
  );
}

function EditScenes({ job, password, onSaved }: { job: Job; password: string; onSaved: () => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [captions, setCaptions] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = job.status !== "done";

  useEffect(() => {
    api.getPlan(password, job.id).then(
      (p) => {
        setPlan(p);
        setScenes(p.scenes);
        setCaptions(p.look.captions);
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [job.id, job.current_version, password]);

  if (!plan) return <p className="text-sm text-muted">{error ?? "Loading scenes…"}</p>;

  const dirty = JSON.stringify(scenes) !== JSON.stringify(plan.scenes) || captions !== plan.look.captions;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveManualVersion(password, job.id, scenes, captions, "Manual edit");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        Subtitles
      </label>
      <div className="mt-4 space-y-2">
        {scenes.map((s, i) => (
          <SceneEditor key={i} scene={s} index={i} beat={plan.beats[i]} th={plan.mode === "talking_head"} photos={plan.photos ?? []} onChange={(ns) => setScenes(scenes.map((x, j) => (j === i ? ns : x)))} />
        ))}
      </div>
      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="sticky bottom-0 mt-4 flex gap-2 bg-surface pt-3">
        <button onClick={save} disabled={!dirty || busy || locked} className="flex-1 rounded-xl bg-accent text-white py-2.5 text-sm font-semibold hover:brightness-110 disabled:opacity-40">
          Render new version
        </button>
        {dirty && (
          <button
            onClick={() => {
              setScenes(plan.scenes);
              setCaptions(plan.look.captions);
            }}
            className="rounded-xl border border-line px-4 text-sm hover:bg-surface-2"
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- panel ----------

export default function JobDetail({ job, password, plannerAi, onClose, onChanged }: { job: Job; password: string; plannerAi: boolean; onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<"quick" | "ask" | "edit" | "cuts">("quick");
  const [error, setError] = useState<string | null>(null);
  const working = job.status === "queued" || job.status === "processing";
  const versions = [...(job.versions ?? [])].reverse();
  const isVideoTour = job.mode === "video_tour";
  const isTour = job.mode === "property_tour" || isVideoTour;
  const outputs = job.outputs ?? {};
  const formats = (["vertical", "horizontal"] as const).filter((f) => outputs[f]);
  const [view, setView] = useState<"vertical" | "horizontal" | null>(null);
  const shown = view && outputs[view] ? view : formats[0] ?? null;
  const videoUrl = isTour && shown ? outputs[shown] : job.video_url;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const restore = async (n: number) => {
    setError(null);
    try {
      await api.restoreVersion(password, job.id, n);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-foreground/40 backdrop-blur-sm" role="dialog" aria-modal aria-label={job.title} onClick={onClose}>
      <div className="mx-auto my-6 w-[min(1100px,calc(100%-32px))] rounded-3xl bg-surface p-5 shadow-2xl sm:my-10 sm:p-8" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-2xl font-bold tracking-tight">{job.title}</h2>
            <p className="mt-0.5 text-sm text-muted">{isVideoTour ? "Video tour" : isTour ? "Property tour" : job.mode === "talking_head" ? "Talking head" : "Voice-over"}, version {job.current_version}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-surface-2"><Icon name="x" className="size-5" /></button>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <div>
            {isTour && formats.length > 1 && (
              <div className="mb-2 flex rounded-xl border border-line bg-surface-2 p-1 text-xs">
                {formats.map((f) => (
                  <button key={f} onClick={() => setView(f)} className={`flex-1 rounded-lg py-1 font-medium ${shown === f ? "bg-accent text-white" : "text-muted hover:text-foreground"}`}>
                    {f === "vertical" ? "Vertical 9:16" : "Horizontal 16:9"}
                  </button>
                ))}
              </div>
            )}
            <video
              key={videoUrl ?? ""}
              src={mediaUrl(videoUrl) ?? undefined}
              controls
              playsInline
              className={`${isTour && shown === "horizontal" ? "aspect-video" : "aspect-[9/16]"} w-full rounded-2xl bg-foreground object-contain`}
            />
            {working && <div className="mt-3"><ProgressBar job={job} /></div>}
            {job.status === "failed" && job.error && <p className="mt-3 text-xs text-danger">{job.error}</p>}
            {isTour && formats.length > 1 ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {formats.map((f) => (
                  <a key={f} href={api.downloadUrl(job.id, f)} className={`block rounded-xl py-2.5 text-center text-sm font-semibold ${job.status === "done" ? "bg-foreground text-white hover:bg-foreground/85" : "pointer-events-none bg-surface-2 text-muted"}`}>
                    {f === "vertical" ? "MP4 9:16" : "MP4 16:9"}
                  </a>
                ))}
              </div>
            ) : (
              <a href={api.downloadUrl(job.id)} className={`mt-4 block rounded-full py-3 text-center text-sm font-semibold ${job.status === "done" ? "bg-foreground text-white hover:bg-foreground/85" : "pointer-events-none bg-surface-2 text-muted"}`}>
                Download MP4
              </a>
            )}

            <CheckReport checks={job.versions?.find((v) => v.number === job.current_version)?.checks ?? job.checks ?? null} />

            <h3 className="mt-8 font-semibold">Versions</h3>
            <ul className="mt-2 space-y-2">
              {versions.map((v) => (
                <li key={v.number} className={`flex items-center gap-3 rounded-xl border p-2 ${v.number === job.current_version ? "border-accent bg-accent/10" : "border-line"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {v.thumbnail_url ? <img src={mediaUrl(v.thumbnail_url) ?? ""} alt="" className="h-14 w-8 rounded object-cover" /> : <span className="h-14 w-8 rounded bg-surface-2" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">v{v.number}</p>
                    <p className="truncate text-xs text-muted" title={v.note}>{v.note}</p>
                  </div>
                  {v.number === job.current_version ? (
                    <span className="text-xs text-accent">Current</span>
                  ) : (
                    <button onClick={() => restore(v.number)} disabled={working} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-surface-2 disabled:opacity-40">Use this</button>
                  )}
                </li>
              ))}
            </ul>
            {error && <p className="mt-2 text-xs text-danger">{error}</p>}
          </div>

          <div className="min-w-0">
            {isVideoTour ? (
              <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm text-muted">
                <p className="font-medium text-foreground">Edited from your walkthrough footage</p>
                <p className="mt-2">
                  The steadiest, sharpest moments of {job.clips ?? 0} video{job.clips === 1 ? "" : "s"} were stabilised, sped up and cut
                  to the beat of the music{job.duration_seconds ? ` (${job.duration_seconds.toFixed(1)} s)` : ""}.
                </p>
                <p className="mt-2">To try another style, length or music, make a new video tour from the same videos.</p>
              </div>
            ) : isTour ? (
              <>
                {working && <p className="mb-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent">A new version is being made. You can edit again when it is ready.</p>}
                <TourEditor job={job} password={password} onSaved={onChanged} />
              </>
            ) : (
            <>
            <div className="mb-6 flex rounded-full bg-surface-2 p-1 text-sm">
              {([["quick", "Quick changes"], ["ask", "Ask AI"], ["edit", "Edit scenes"], ...(job.mode === "talking_head" ? [["cuts", "Edit cuts"]] as const : [])] as const).map(([id, label]) => (
                <button key={id} onClick={() => setTab(id)} className={`flex-1 rounded-full py-2 font-semibold transition ${tab === id ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"}`}>
                  {label}
                </button>
              ))}
            </div>
            {working && <p className="mb-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent">A new version is being made. You can revise again when it is ready.</p>}
            {tab === "quick" ? (
              <QuickChanges job={job} password={password} plannerAi={plannerAi} onChanged={onChanged} />
            ) : tab === "ask" ? (
              <AskAi job={job} password={password} plannerAi={plannerAi} onApplied={onChanged} />
            ) : tab === "cuts" ? (
              <CutEditor job={job} password={password} onSaved={onChanged} />
            ) : (
              <EditScenes job={job} password={password} onSaved={onChanged} />
            )}
            </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

