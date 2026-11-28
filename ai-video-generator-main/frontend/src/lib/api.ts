export type BuiltInTemplate = "modern" | "bold" | "minimal";
export type JobStatus = "queued" | "processing" | "done" | "failed";

export type Version = {
  number: number;
  created_at: number;
  note: string;
  template: string;
  captions: boolean;
  video_url: string;
  thumbnail_url: string | null;
  scenes: number;
};

export type Job = {
  id: string;
  title: string;
  template: string;
  captions?: boolean;
  status: JobStatus;
  stage: string;
  progress: number;
  created_at: number;
  pdf_name: string;
  audio_name: string;
  error: string | null;
  video_url: string | null;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  scenes: number | null;
  versions: Version[];
  mode?: "voiceover" | "talking_head";
  cut_silences?: boolean;
  seconds_removed?: number | null;
  current_version: number | null;
};

export type SceneType =
  | "hook" | "kinetic" | "stat" | "bar_chart" | "line_chart" | "donut"
  | "comparison" | "list" | "icon" | "quote" | "outro";

export type Scene = {
  type: SceneType;
  headline: string;
  sub: string;
  emphasis: string;
  value: number | null;
  prefix: string;
  suffix: string;
  items: { label: string; value: number | null }[];
  icon: string;
  motion?: Motion;
  /** Extras that pop in on a spoken word (icon chip, word sticker, number badge). */
  accents?: Accent[];
  /** Talking-head videos only. */
  layout?: Layout;
};

export type Motion = "rise" | "slide" | "zoom" | "reveal" | "blur";

export type Accent = { kind: "icon" | "word" | "number"; word: string; text: string };

export const MOTIONS: Motion[] = ["rise", "slide", "zoom", "reveal", "blur"];

export const ACCENT_NAMES: Record<Accent["kind"], string> = { icon: "Icon chip", word: "Word sticker", number: "Number badge" };

export type Layout = "speaker" | "speaker_icon" | "speaker_stat" | "split" | "cutaway";

export const LAYOUT_NAMES: Record<Layout, string> = {
  speaker: "Speaker only",
  speaker_icon: "Speaker + icon",
  speaker_stat: "Speaker + number card",
  split: "Split screen (graphic on top)",
  cutaway: "Full-screen words",
};

/** Graphic types that fit in the split-screen panel. */
export const SPLIT_TYPES: SceneType[] = ["stat", "bar_chart", "line_chart", "donut", "comparison", "list", "icon", "kinetic"];

export type Plan = {
  beats: { start: number; end: number; text: string }[];
  scenes: Scene[];
  look: { template: string; captions: boolean };
  templates: string[];
  mode?: "voiceover" | "talking_head";
};

export type Proposal = {
  status: "none" | "thinking" | "ready" | "failed";
  instruction?: string;
  changes?: string[];
  template?: string;
  captions?: boolean;
  error?: string;
};

export type Style = {
  id: string;
  name: string;
  status: JobStatus;
  stage: string;
  progress: number;
  error: string | null;
  created_at: number;
  summary?: string;
  palette?: string[];
  colors?: { bg: string; accent: string; accent2: string; text: string; dark: boolean };
  thumbnail_url?: string | null;
  beat_seconds?: number;
  vision_model?: string | null;
};

export type Health = { status: string; password_required: boolean; planner_ai: boolean; vision_ai: string | null };

/** Empty in production (same origin); http://localhost:8000 during development. */
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

export const mediaUrl = (path: string | null | undefined) => (path ? `${API_BASE}${path}` : null);

const PASSWORD_KEY = "aivg-password";

export const getSavedPassword = (): string => {
  try {
    return localStorage.getItem(PASSWORD_KEY) ?? "";
  } catch {
    return "";
  }
};

export const savePassword = (value: string) => {
  try {
    if (value) localStorage.setItem(PASSWORD_KEY, value);
    else localStorage.removeItem(PASSWORD_KEY);
  } catch {
    /* storage unavailable: password lives only in memory */
  }
};

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function request<T>(path: string, password: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), "X-App-Password": password },
    });
  } catch {
    throw new ApiError("Can't reach the server. It may be starting up — try again in a moment.", 0);
  }
  if (!res.ok) {
    let detail = `Something went wrong (${res.status}).`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      /* non-JSON error */
    }
    throw new ApiError(detail, res.status);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** multipart upload via XHR so progress can be shown */
const upload = <T,>(path: string, pw: string, form: FormData, onProgress: (f: number) => void) =>
  new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}${path}`);
    xhr.setRequestHeader("X-App-Password", pw);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: { detail?: unknown } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiError(typeof body.detail === "string" ? body.detail : `Upload failed (${xhr.status}).`, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("Upload failed: can't reach the server.", 0));
    xhr.send(form);
  });

export const api = {
  health: () => request<Health>("/api/health", ""),
  checkPassword: (pw: string) => request<{ ok: boolean }>("/api/auth/check", pw),

  listJobs: (pw: string) => request<Job[]>("/api/jobs", pw),
  getJob: (pw: string, id: string) => request<Job>(`/api/jobs/${id}`, pw),
  createJob: (pw: string, form: FormData, onProgress: (f: number) => void) => upload<Job>("/api/jobs", pw, form, onProgress),
  retryJob: (pw: string, id: string) => request<Job>(`/api/jobs/${id}/retry`, pw, { method: "POST" }),
  deleteJob: (pw: string, id: string) => request<void>(`/api/jobs/${id}`, pw, { method: "DELETE" }),
  downloadUrl: (id: string) => `${API_BASE}/api/jobs/${id}/download`,

  getPlan: (pw: string, id: string) => request<Plan>(`/api/jobs/${id}/plan`, pw),
  startRevision: (pw: string, id: string, instruction: string) => request<Proposal>(`/api/jobs/${id}/revise`, pw, json({ instruction })),
  getRevision: (pw: string, id: string) => request<Proposal>(`/api/jobs/${id}/revise`, pw),
  discardRevision: (pw: string, id: string) => request<void>(`/api/jobs/${id}/revise`, pw, { method: "DELETE" }),
  applyRevision: (pw: string, id: string) => request<Job>(`/api/jobs/${id}/versions`, pw, json({ from_proposal: true })),
  saveManualVersion: (pw: string, id: string, scenes: Scene[], template: string, captions: boolean, note: string) =>
    request<Job>(`/api/jobs/${id}/versions`, pw, json({ scenes, template, captions, note })),
  restoreVersion: (pw: string, id: string, n: number) => request<Job>(`/api/jobs/${id}/versions/${n}/restore`, pw, { method: "POST" }),

  listStyles: (pw: string) => request<Style[]>("/api/styles", pw),
  createStyle: (pw: string, form: FormData, onProgress: (f: number) => void) => upload<Style>("/api/styles", pw, form, onProgress),
  deleteStyle: (pw: string, id: string) => request<void>(`/api/styles/${id}`, pw, { method: "DELETE" }),
};

export const BUILT_IN: { id: BuiltInTemplate; name: string; desc: string; swatch: string }[] = [
  { id: "modern", name: "Modern", desc: "Dark, violet & cyan", swatch: "from-[#1B1240] via-[#8B5CF6] to-[#22D3EE]" },
  { id: "bold", name: "Bold", desc: "Black & yellow, big caps", swatch: "from-black via-[#1A1A1A] to-[#FACC15]" },
  { id: "minimal", name: "Minimal", desc: "Light & elegant", swatch: "from-[#F4F1EA] via-[#E8E2D5] to-[#FF5A36]" },
];

export const styleLabel = (template: string, styles: Style[]) => {
  if (template.startsWith("style:")) return styles.find((s) => s.id === template.slice(6))?.name ?? "Custom style";
  return BUILT_IN.find((b) => b.id === template)?.name ?? template;
};

export const SCENE_TYPE_NAMES: Record<SceneType, string> = {
  hook: "Opening title",
  kinetic: "Key phrase",
  stat: "Big number",
  bar_chart: "Bar chart",
  line_chart: "Line chart",
  donut: "Donut (%)",
  comparison: "Comparison",
  list: "List",
  icon: "Icon",
  quote: "Quote",
  outro: "Closing title",
};

export const ICONS = [
  "trending_up", "trending_down", "money", "users", "globe", "clock", "target", "rocket", "lightbulb", "shield",
  "heart", "star", "check", "warning", "calendar", "building", "phone", "leaf", "cart", "gear", "chart", "bolt",
];

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
