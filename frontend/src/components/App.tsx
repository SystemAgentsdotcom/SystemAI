"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError, getSavedPassword, savePassword, type Health, type Job } from "@/lib/api";
import { Icon } from "./Choices";
import CreateFlow from "./CreateForm";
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
  const [openId, setOpenId] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const connect = useCallback(() => {
    resolveAuth().then(({ state, pw, health }) => {
      setPassword(pw);
      setHealth(health);
      setAuth(state);
    });
  }, []);

  useEffect(connect, [connect]);

  const refresh = useCallback(() => {
    api.listJobs(password).then(
      (j) => {
        setJobs(j);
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
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-[18px] place-items-center rounded-[5px] bg-foreground" aria-hidden>
              <svg viewBox="0 0 24 24" className="size-3 fill-white"><path d="M8 5.5v13a1 1 0 0 0 1.53.85l10.4-6.5a1 1 0 0 0 0-1.7L9.53 4.65A1 1 0 0 0 8 5.5Z" /></svg>
            </span>
            <span className="font-bold tracking-tight">AI Video Generator</span>
          </div>
          {auth === "ready" && (
            <button onClick={() => setCreating(true)} className="flex items-center gap-2 rounded-full bg-foreground px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-foreground/85">
              <Icon name="plus" className="size-4" /> New video
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-10 sm:px-6">
        {auth === "checking" && <p className="text-muted">Connecting…</p>}

        {auth === "offline" && (
          <div className="mx-auto mt-16 max-w-sm text-center">
            <p className="text-xl font-semibold">The server can&apos;t be reached</p>
            <p className="mt-2 text-muted">It may be starting up. Try again in a minute.</p>
            <button
              onClick={() => {
                setAuth("checking");
                connect();
              }}
              className="mt-6 rounded-full bg-foreground px-6 py-2.5 font-semibold text-white hover:bg-foreground/85"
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
          <JobList jobs={jobs} retentionDays={health?.retention_days ?? 0} error={listError} password={password} onChanged={refresh} onOpen={setOpenId} onCreate={() => setCreating(true)} />
        )}
      </main>

      {creating && (
        <CreateFlow
          password={password}
          onClose={() => setCreating(false)}
          onCreated={(job) => {
            setJobs((prev) => [job, ...prev]);
            setCreating(false);
          }}
        />
      )}

      {openJob && (
        <JobDetail job={openJob} password={password} plannerAi={health?.planner_ai ?? false} onClose={() => setOpenId(null)} onChanged={refresh} />
      )}
    </div>
  );
}
