"use client";

import { useState } from "react";
import { api, mediaUrl, type Job } from "@/lib/api";

export const STATUS: Record<Job["status"], { label: string; cls: string }> = {
  queued: { label: "Queued", cls: "bg-surface-2 text-muted" },
  processing: { label: "Working", cls: "bg-accent/15 text-accent" },
  done: { label: "Ready", cls: "bg-success/15 text-success" },
  failed: { label: "Failed", cls: "bg-danger/15 text-danger" },
};

const fmtDuration = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : null);

const fmtDate = (t: number) => new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function ProgressBar({ job }: { job: Job }) {
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className="text-muted">{job.stage}</span>
        <span className="font-mono">{Math.round(job.progress)}%</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-700" style={{ width: `${Math.max(2, job.progress)}%` }} />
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

  return (
    <article className="flex gap-4 rounded-2xl border border-line bg-surface p-3">
      <button
        onClick={onOpen}
        disabled={!hasVideo}
        className="relative aspect-[9/16] w-24 shrink-0 overflow-hidden rounded-xl bg-surface-2 disabled:cursor-default sm:w-28"
        aria-label={hasVideo ? `Open ${job.title}` : undefined}
      >
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" className={`size-full object-cover ${working ? "opacity-40" : ""}`} />
        ) : null}
        {working && (
          <div className="absolute inset-0 grid place-items-center">
            <div className="size-7 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
          </div>
        )}
        {!thumb && !working && <span className="absolute inset-0 grid place-items-center text-xs text-muted">9:16</span>}
      </button>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 font-medium leading-snug">{job.title}</h3>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          {[fmtDate(job.created_at), job.mode === "talking_head" ? "Talking head" : job.mode === "property_tour" ? "Property tour" : job.mode === "video_tour" ? "Video tour" : "Voice-over", job.mode === "property_tour" || job.mode === "video_tour" ? Object.keys(job.outputs ?? {}).map((f) => (f === "vertical" ? "9:16" : "16:9")).join(" + ") : null, job.scenes && (job.mode === "property_tour" ? `${job.scenes} photos` : job.mode === "video_tour" ? `${job.scenes} cuts` : `${job.scenes} scenes`), fmtDuration(job.duration_seconds), job.versions?.length > 1 && `v${job.current_version} of ${job.versions.length}`]
            .filter(Boolean)
            .join(" · ")}
        </p>

        {working && <div className="mt-3"><ProgressBar job={job} /></div>}
        {job.status === "failed" && job.error && <p className="mt-2 line-clamp-3 text-xs text-danger" title={job.error}>{job.error}</p>}
        {err && <p className="mt-2 text-xs text-danger">{err}</p>}

        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          {hasVideo && (
            <button onClick={onOpen} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium hover:brightness-110">
              Open & revise
            </button>
          )}
          {job.status === "done" && (
            <a href={api.downloadUrl(job.id)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-surface-2">
              Download MP4
            </a>
          )}
          {job.status === "failed" && (
            <button disabled={busy} onClick={() => act(() => api.retryJob(password, job.id))} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium hover:brightness-110 disabled:opacity-50">
              {job.versions?.length ? "Back to last version" : "Try again"}
            </button>
          )}
          {!working && (
            <button
              disabled={busy}
              onClick={() => confirm(`Delete "${job.title}"? The video and its uploads will be removed.`) && act(() => api.deleteJob(password, job.id))}
              className="rounded-lg px-3 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-danger disabled:opacity-50"
            >
              Delete
            </button>
          )}
        </div>
      </div>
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
}: {
  jobs: Job[];
  retentionDays: number;
  error: string | null;
  password: string;
  onChanged: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Your videos</h2>
        <span className="text-xs text-muted">{jobs.length} {jobs.length === 1 ? "video" : "videos"}</span>
      </div>
      {retentionDays > 0 && jobs.length > 0 && (
        <p className="-mt-2 mb-3 text-xs text-muted">Videos are deleted automatically {retentionDays} days after their last change. Download the ones you want to keep.</p>
      )}
      {error && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {jobs.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <p className="font-medium">No videos yet</p>
          <p className="mt-1 max-w-xs text-sm text-muted">Upload a voice-over on the left. A one-minute video usually takes 5–7 minutes.</p>
        </div>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} password={password} onChanged={onChanged} onOpen={() => onOpen(job.id)} />
          ))}
        </div>
      )}
    </section>
  );
}
