"use client";

import { useEffect, useMemo, useState } from "react";
import { api, mediaUrl, MOVE_NAMES, STYLE_SHOT, type Job, type TourMove, type TourPlan, type TourSettings, type TourShot } from "@/lib/api";
import { ShotRow, TourSettingsPanel, tourLength, useDragOrder } from "./TourForm";

const reorder = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** Edits the photo order, camera moves, lengths and look of a property tour, then renders a new version. */
export default function TourEditor({ job, password, onSaved }: { job: Job; password: string; onSaved: () => void }) {
  const [plan, setPlan] = useState<TourPlan | null>(null);
  const [shots, setShots] = useState<TourShot[]>([]);
  const [settings, setSettings] = useState<TourSettings | null>(null);
  const [tracks, setTracks] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = job.status !== "done";
  const dragProps = useDragOrder((from, to) => setShots((list) => reorder(list, from, to)));

  useEffect(() => {
    api.getTour(password, job.id).then(
      (raw) => {
        // Tours made before styles existed are "classic"; before the camera setting, "depth".
        const p = { ...raw, settings: { ...raw.settings, style: raw.settings.style ?? "classic", motion: raw.settings.motion ?? "depth" } };
        setPlan(p);
        setShots(p.shots);
        setSettings(p.settings);
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
    api.tourOptions(password).then((o) => setTracks(o.music), () => undefined);
  }, [job.id, job.current_version, password]);

  const length = useMemo(() => (settings ? tourLength(shots, settings) : 0), [shots, settings]);

  if (!plan || !settings) return <p className="text-sm text-muted">{error ?? "Loading the tour…"}</p>;

  const dirty = JSON.stringify(shots) !== JSON.stringify(plan.shots) || JSON.stringify(settings) !== JSON.stringify(plan.settings);
  const unused = plan.photos.filter((p) => !shots.some((s) => s.photo === p.index));
  const moves = Object.keys(MOVE_NAMES) as TourMove[];
  // "auto" resolved per shot, valid while the order is unchanged.
  const resolvedFor = (i: number) => (JSON.stringify(shots.map((s) => s.photo)) === JSON.stringify(plan.shots.map((s) => s.photo)) ? plan.resolved[i] : undefined);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.saveTour(password, job.id, shots, settings, "Tour edit");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="text-sm text-muted">Reorder photos, change each camera move and length, or the look and music. Then render a new version.</p>
      <ol className="mt-3 space-y-2">
        {shots.map((s, i) => {
          const photo = plan.photos[s.photo];
          return (
            <ShotRow
              key={`${s.photo}-${i}`}
              index={i}
              count={shots.length}
              thumb={mediaUrl(photo.url) ?? ""}
              name={photo.name}
              shot={s}
              resolved={resolvedFor(i)}
              moves={moves}
              onChange={(ns) => setShots(shots.map((x, j) => (j === i ? { ...x, ...ns } : x)))}
              onMove={(to) => setShots(reorder(shots, i, to))}
              onRemove={() => shots.length > 1 && setShots(shots.filter((_, j) => j !== i))}
              dragProps={dragProps(i)}
            />
          );
        })}
      </ol>
      {unused.length > 0 && (
        <div className="mt-3">
          <p className="text-xs text-muted">Not in the tour — click to add back:</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {unused.map((p) => (
              <button key={p.index} type="button" onClick={() => setShots([...shots, { photo: p.index, move: "auto", ...STYLE_SHOT[settings.style] }])}
                className="overflow-hidden rounded-lg border border-line hover:border-accent" title={`Add ${p.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mediaUrl(p.url) ?? ""} alt={p.name} className="h-12 w-16 object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
      {settings.motion === "depth" && !plan.photos.some((p) => p.depth) && (
        <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">Depth AI was not available for this tour, so camera moves are flat (no 3D parallax).</p>
      )}

      <div className="mt-5 border-t border-line pt-5">
        <TourSettingsPanel settings={settings} onChange={setSettings} onStyle={(st) => setShots((list) => list.map((x) => ({ ...x, ...STYLE_SHOT[st] })))} tracks={tracks} hasMusicUpload={plan.has_music_upload} length={length} />
      </div>

      {error && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="sticky bottom-0 mt-4 flex gap-2 bg-surface pt-3">
        <button onClick={save} disabled={!dirty || busy || locked} className="flex-1 rounded-xl bg-accent text-white py-2.5 text-sm font-semibold hover:brightness-110 disabled:opacity-40">
          Render new version
        </button>
        {dirty && (
          <button
            onClick={() => {
              setShots(plan.shots);
              setSettings(plan.settings);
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
