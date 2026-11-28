"use client";

import { useEffect, useState } from "react";
import {
  ACCENT_NAMES, api, fmtTime, LAYOUT_NAMES, mediaUrl, MOTIONS, SCENE_TYPE_NAMES, SPLIT_TYPES, styleLabel,
  type Accent, type Job, type Layout, type Motion, type Plan, type Proposal, type Scene, type SceneType, type Style,
} from "@/lib/api";
import { ProgressBar } from "./JobList";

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

// ---------- Ask AI ----------

function AskAi({ job, password, plannerAi, onApplied }: { job: Job; password: string; plannerAi: boolean; onApplied: () => void }) {
  const [text, setText] = useState("");
  const [proposal, setProposal] = useState<Proposal>({ status: "none" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = job.status !== "done";

  // Pick up a revision that was already being prepared…
  useEffect(() => {
    let alive = true;
    api.getRevision(password, job.id).then(
      (p) => alive && setProposal(p),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [job.id, password]);

  // …and poll while the AI is thinking.
  useEffect(() => {
    if (proposal.status !== "thinking") return;
    const id = setInterval(() => {
      api.getRevision(password, job.id).then(setProposal, () => undefined);
    }, 3000);
    return () => clearInterval(id);
  }, [proposal.status, job.id, password]);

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
    return <p className="rounded-xl bg-surface-2 p-4 text-sm text-muted">The local AI is not running, so written requests are unavailable. Use “Edit scenes” instead.</p>;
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
          className="mt-4 w-full rounded-xl bg-accent py-2.5 text-sm font-semibold hover:brightness-110 disabled:opacity-40"
        >
          {proposal.status === "thinking" ? "AI is preparing the changes… (about 1–2 min)" : "Preview changes"}
        </button>
      )}

      {proposal.status === "failed" && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{proposal.error}</p>}

      {proposal.status === "ready" && (
        <div className="mt-4 rounded-xl border border-line bg-surface-2 p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">Proposed changes</p>
          {proposal.changes && proposal.changes.length > 0 ? (
            <ul className="mt-2 space-y-1.5 text-sm">
              {proposal.changes.map((c, i) => <li key={i} className="flex gap-2"><span className="text-accent">•</span>{c}</li>)}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">The AI did not find anything to change. Try naming the scene number and what it should become.</p>
          )}
          <div className="mt-4 flex gap-2">
            <button onClick={apply} disabled={busy || !proposal.changes?.length} className="flex-1 rounded-lg bg-accent py-2 text-sm font-semibold hover:brightness-110 disabled:opacity-40">
              Apply & render
            </button>
            <button onClick={discard} className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-surface">Discard</button>
          </div>
        </div>
      )}
      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

// ---------- Edit scenes ----------

function SceneEditor({ scene, index, beat, th, onChange }: { scene: Scene; index: number; beat: Plan["beats"][number]; th: boolean; onChange: (s: Scene) => void }) {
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
    });
  const chip = th ? LAYOUT_NAMES[layout].replace(" (graphic on top)", "") + (layout === "split" ? ` · ${SCENE_TYPE_NAMES[scene.type]}` : "") : SCENE_TYPE_NAMES[scene.type];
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
              {(Object.keys(LAYOUT_NAMES) as Layout[]).map((l) => <option key={l} value={l}>{LAYOUT_NAMES[l]}</option>)}
            </select>
          </label>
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
          <p className="text-xs text-muted">{layout === "cutaway" ? "The spoken words appear big, one by one, on a full-screen panel." : "The speaker with captions, no extra graphic."}</p>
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
          <label className="block text-xs text-muted">Entrance
            <select value={scene.motion ?? "rise"} onChange={(e) => set({ motion: e.target.value as Motion })} className={`${input} mt-1`}>
              {MOTIONS.map((m) => <option key={m} value={m}>{m[0].toUpperCase() + m.slice(1)}</option>)}
            </select>
          </label>
        )}
        <div>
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
        </div>
      </div>
    </details>
  );
}

function EditScenes({ job, styles, password, onSaved }: { job: Job; styles: Style[]; password: string; onSaved: () => void }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [template, setTemplate] = useState("");
  const [captions, setCaptions] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = job.status !== "done";

  useEffect(() => {
    api.getPlan(password, job.id).then(
      (p) => {
        setPlan(p);
        setScenes(p.scenes);
        setTemplate(p.look.template);
        setCaptions(p.look.captions);
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, [job.id, job.current_version, password]);

  if (!plan) return <p className="text-sm text-muted">{error ?? "Loading scenes…"}</p>;

  const dirty = JSON.stringify(scenes) !== JSON.stringify(plan.scenes) || template !== plan.look.template || captions !== plan.look.captions;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveManualVersion(password, job.id, scenes, template, captions, "Manual edit");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-muted">Style
          <select value={template} onChange={(e) => setTemplate(e.target.value)} className={`${input} mt-1`}>
            {plan.templates.map((t) => <option key={t} value={t}>{styleLabel(t, styles)}</option>)}
          </select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Subtitles
        </label>
      </div>
      <div className="mt-4 space-y-2">
        {scenes.map((s, i) => (
          <SceneEditor key={i} scene={s} index={i} beat={plan.beats[i]} th={plan.mode === "talking_head"} onChange={(ns) => setScenes(scenes.map((x, j) => (j === i ? ns : x)))} />
        ))}
      </div>
      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="sticky bottom-0 mt-4 flex gap-2 bg-surface pt-3">
        <button onClick={save} disabled={!dirty || busy || locked} className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-semibold hover:brightness-110 disabled:opacity-40">
          Render new version
        </button>
        {dirty && (
          <button
            onClick={() => {
              setScenes(plan.scenes);
              setTemplate(plan.look.template);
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

export default function JobDetail({ job, styles, password, plannerAi, onClose, onChanged }: { job: Job; styles: Style[]; password: string; plannerAi: boolean; onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<"ask" | "edit">("ask");
  const [error, setError] = useState<string | null>(null);
  const working = job.status === "queued" || job.status === "processing";
  const versions = [...(job.versions ?? [])].reverse();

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
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm" role="dialog" aria-modal aria-label={job.title} onClick={onClose}>
      <div className="mx-auto my-6 w-[min(1100px,calc(100%-32px))] rounded-2xl border border-line bg-surface p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{job.title}</h2>
            <p className="text-xs text-muted">{styleLabel(job.template, styles)} · version {job.current_version} of {job.versions?.length ?? 0}</p>
          </div>
          <button onClick={onClose} className="rounded-lg px-3 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground">Close</button>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <div>
            <video
              key={job.video_url ?? ""}
              src={mediaUrl(job.video_url) ?? undefined}
              controls
              playsInline
              className="aspect-[9/16] w-full rounded-2xl bg-black object-contain"
            />
            {working && <div className="mt-3"><ProgressBar job={job} /></div>}
            {job.status === "failed" && job.error && <p className="mt-3 text-xs text-danger">{job.error}</p>}
            <a href={api.downloadUrl(job.id)} className={`mt-3 block rounded-xl py-2.5 text-center text-sm font-semibold ${job.status === "done" ? "bg-accent hover:brightness-110" : "pointer-events-none bg-surface-2 text-muted"}`}>
              Download MP4
            </a>

            <p className="mt-6 text-xs font-medium uppercase tracking-wide text-muted">Versions</p>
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
            <div className="mb-4 flex rounded-xl border border-line bg-surface-2 p-1 text-sm">
              {([["ask", "Ask AI"], ["edit", "Edit scenes"]] as const).map(([id, label]) => (
                <button key={id} onClick={() => setTab(id)} className={`flex-1 rounded-lg py-1.5 font-medium ${tab === id ? "bg-accent text-white" : "text-muted hover:text-foreground"}`}>
                  {label}
                </button>
              ))}
            </div>
            {working && <p className="mb-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent">A new version is being made. You can revise again when it is ready.</p>}
            {tab === "ask" ? (
              <AskAi job={job} password={password} plannerAi={plannerAi} onApplied={onChanged} />
            ) : (
              <EditScenes job={job} styles={styles} password={password} onSaved={onChanged} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

