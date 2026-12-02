"use client";

import { useState } from "react";
import { api, mediaUrl, type Job } from "@/lib/api";
import { Icon } from "./Choices";

export const STATUS: Record<Job["status"], { label: string; cls: string }> = {
  queued: { label: "Waiting", cls: "bg-white/90 text-foreground" },
  processing: { label: "Making", cls: "bg-white/90 text-foreground" },
  done: { label: "Ready", cls: "bg-white/90 text-foreground" },
  failed: { label: "Failed", cls: "bg-danger text-white" },
};

const fmtDuration = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : null);

const fmtDate = (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric" });

export function ProgressBar({ job }: { job: Job }) {
  return (
    <div>
      <div className="flex justify-between gap-2 text-xs">
        <span className="truncate text-muted">{job.stage}</span>
        <span className="tabular-nums">{Math.round(job.progress)}%</span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-accent text-white transition-[width] duration-700" style={{ width: `${Math.max(2, job.progress)}%` }} />
      </div>
    </div>
  );
}

function JobCard({ job, onOpen, password, onChanged }: { job: Job; onOpen: () => void; password: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const s = STATUS[job.status];
  const working = job.status === "queued" || job.status === "processing";
  const thumb = mediaUrl(job.thumbnail_url);
  const hasVideo = Boolean(job.current_version);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const kind = job.mode === "talking_head" ? "Talking head" : job.mode === "property_tour" ? "Property tour" : job.mode === "video_tour" ? "Video tour" : "Voice-over";
  const length = fmtDuration(job.duration_seconds);

  return (
    <article className="group">
      <button
        onClick={onOpen}
        disabled={!hasVideo}
        className="relative block aspect-[9/16] w-full overflow-hidden rounded-2xl bg-surface-2 ring-1 ring-line transition disabled:cursor-default enabled:hover:ring-foreground/30"
        aria-label={hasVideo ? `Open ${job.title}` : job.title}
      >
        {thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" className={`size-full object-cover transition duration-300 ${working ? "opacity-40 blur-[1px]" : "group-hover:scale-[1.02]"}`} />
        )}
        {!thumb && !working && <span className="absolute inset-0 grid place-items-center text-muted"><Icon name="video" className="size-6" /></span>}
        {job.status !== "done" && (
          <span className={`absolute left-2.5 top-2.5 rounded-full px-2.5 py-1 text-xs font-semibold shadow-sm ${s.cls}`}>{s.label}</span>
        )}
        {job.status === "done" && length && (
          <span className="absolute bottom-2.5 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-xs font-medium tabular-nums text-white">{length}</span>
        )}
        {working && (
          <div className="absolute inset-x-3 bottom-3 rounded-xl bg-surface/95 p-2.5 text-left shadow-sm">
            <ProgressBar job={job} />
          </div>
        )}
      </button>

      <div className="mt-2.5 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold" title={job.title}>{job.title}</h3>
          <p className="truncate text-xs text-muted">{kind}, {fmtDate(job.created_at)}</p>
        </div>
        {job.status === "done" && (
          <a href={api.downloadUrl(job.id)} aria-label={`Download ${job.title}`} title="Download"
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-foreground">
            <Icon name="download" className="size-4" />
          </a>
        )}
        {!working && (
          <button
            disabled={busy}
            aria-label={`Delete ${job.title}`}
            title="Delete"
            onClick={() => confirm(`Delete "${job.title}"?`) && act(() => api.deleteJob(password, job.id))}
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-40"
          >
            <Icon name="trash" className="size-4" />
          </button>
        )}
      </div>
      {job.status === "failed" && (
        <div className="mt-1">
          {job.error && <p className="line-clamp-2 text-xs text-danger" title={job.error}>{job.error}</p>}
          <button disabled={busy} onClick={() => act(() => api.retryJob(password, job.id))} className="mt-1 text-xs font-semibold text-foreground underline underline-offset-2 disabled:opacity-50">
            {job.versions?.length ? "Go back to last version" : "Try again"}
          </button>
        </div>
      )}
      {err && <p className="mt-1 text-xs text-danger">{err}</p>}
    </article>
  );
}

export default function JobList({
  jobs,
  retentionDays,
  error,
  password,
  onChanged,
  onOpen,
  onCreate,
}: {
  jobs: Job[];
  retentionDays: number;
  error: string | null;
  password: string;
  onChanged: () => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
}) {
  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Your videos</h1>
        {retentionDays > 0 && jobs.length > 0 && (
          <p className="text-sm text-muted">Kept for {retentionDays} days. Download the ones you want to keep.</p>
        )}
      </div>
      {error && <p className="mt-4 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
      {jobs.length === 0 ? (
        <div className="mt-10 flex flex-col items-center text-center">
          <button onClick={onCreate} aria-label="Make your first video"
            className="grid aspect-[9/16] w-40 place-items-center rounded-3xl border-2 border-dashed border-line text-muted transition hover:border-foreground/40 hover:text-foreground">
            <Icon name="plus" className="size-8" />
          </button>
          <p className="mt-6 text-xl font-semibold">Make your first video</p>
          <p className="mt-1 text-muted">Type a script or add your footage. It takes about 5 minutes.</p>
          <button onClick={onCreate} className="mt-6 rounded-full bg-foreground px-6 py-3 font-semibold text-white hover:bg-foreground/85">New video</button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} password={password} onChanged={onChanged} onOpen={() => onOpen(job.id)} />
          ))}
        </div>
      )}
    </section>
  );
}
