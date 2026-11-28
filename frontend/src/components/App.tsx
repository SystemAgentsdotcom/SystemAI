"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError, getSavedPassword, savePassword, type Brand, type Health, type Job } from "@/lib/api";
import CreateForm from "./CreateForm";
import JobDetail from "./JobDetail";
import JobList from "./JobList";
import PasswordGate from "./PasswordGate";

type AuthState = "checking" | "locked" | "ready" | "offline";

/** Works out whether the site is open, locked, or the server is unreachable. */
async function resolveAuth(): Promise<{ state: AuthState; pw: string; health: Health | null }> {
  try {
    const health = await api.health();
    if (!health.password_required) return { state: "ready", pw: "", health };
    const saved = getSavedPassword();
    if (saved) {
      try {
        await api.checkPassword(saved);
        return { state: "ready", pw: saved, health };
      } catch {
        savePassword("");
      }
    }
    return { state: "locked", pw: "", health };
  } catch {
    return { state: "offline", pw: "", health: null };
  }
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("checking");
  const [health, setHealth] = useState<Health | null>(null);
  const [password, setPassword] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const connect = useCallback(() => {
    resolveAuth().then(({ state, pw, health }) => {
      setPassword(pw);
      setHealth(health);
      setAuth(state);
    });
  }, []);

  useEffect(connect, [connect]);

  const refresh = useCallback(() => {
    Promise.all([api.listJobs(password), api.listBrands(password)]).then(
      ([j, b]) => {
        setJobs(j);
        setBrands(b);
        setListError(null);
      },
      (e) => {
        if (e instanceof ApiError && e.status === 401) {
          savePassword("");
          setAuth("locked");
        } else {
          setListError(e instanceof Error ? e.message : String(e));
        }
      },
    );
  }, [password]);

  // Poll quickly while anything is working, slowly otherwise.
  const busy = jobs.some((j) => j.status === "queued" || j.status === "processing");
  useEffect(() => {
    if (auth !== "ready") return;
    refresh();
    const id = setInterval(refresh, busy ? 3000 : 15000);
    return () => clearInterval(id);
  }, [auth, refresh, busy]);

  const openJob = jobs.find((j) => j.id === openId) ?? null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-8 sm:px-6">
      <header className="mb-8 flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-2 shadow-lg shadow-accent/30">
            <svg viewBox="0 0 24 24" className="size-5 fill-white" aria-hidden>
              <path d="M8 5.5v13a1 1 0 0 0 1.53.85l10.4-6.5a1 1 0 0 0 0-1.7L9.53 4.65A1 1 0 0 0 8 5.5Z" />
            </svg>
          </div>
          <div>
            <h1 className="text-lg font-semibold leading-tight">AI Video Generator</h1>
            <p className="text-sm text-muted">Voice-over, talking-head footage or property photos → edited video</p>
          </div>
        </div>
      </header>

      {auth === "checking" && <p className="text-muted">Connecting to the server…</p>}

      {auth === "offline" && (
        <div className="rounded-2xl border border-line bg-surface p-6">
          <p className="font-medium">The server can&apos;t be reached.</p>
          <p className="mt-1 text-sm text-muted">It may be starting up or switched off. Try again in a minute.</p>
          <button
            onClick={() => {
              setAuth("checking");
              connect();
            }}
            className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-medium hover:brightness-110"
          >
            Try again
          </button>
        </div>
      )}

      {auth === "locked" && (
        <PasswordGate
          onUnlock={(pw) => {
            savePassword(pw);
            setPassword(pw);
            setAuth("ready");
          }}
        />
      )}

      {auth === "ready" && (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <CreateForm password={password} brands={brands} defaultLanguage={health?.whisper_language ?? "en"} onBrandsChanged={refresh} onCreated={(job) => setJobs((prev) => [job, ...prev])} />
          <JobList jobs={jobs} brands={brands} retentionDays={health?.retention_days ?? 0} error={listError} password={password} onChanged={refresh} onOpen={setOpenId} />
        </div>
      )}

      {openJob && (
        <JobDetail job={openJob} brands={brands} password={password} plannerAi={health?.planner_ai ?? false} onClose={() => setOpenId(null)} onChanged={refresh} />
      )}
    </div>
  );
}
