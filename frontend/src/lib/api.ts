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
  checks?: Check[] | null;
};

/** One line of the automatic check report after a talking-head render. */
export type Check = { level: "ok" | "warn"; text: string };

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
  mode?: "voiceover" | "talking_head" | "property_tour";
  cut_silences?: boolean;
  seconds_removed?: number | null;
  current_version: number | null;
  /** Property tours: number of photos and the rendered formats of the current version. */
  photos?: number;
  outputs?: Partial<Record<TourFormat, string>> | null;
  /** Talking head: automatic check report of the current version. */
  checks?: Check[] | null;
};

// ---------- property tour ----------

export type TourMove =
  | "push_in" | "pull_out" | "pan_left" | "pan_right" | "tilt_up" | "tilt_down"
  | "orbit_left" | "orbit_right" | "crane_up" | "dolly_diagonal";
export type TourTransition = "crossfade" | "whip" | "dip_black" | "zoom" | "cut";
export type TourLook = "natural" | "warm" | "cinematic" | "bright";
export type TourFormat = "vertical" | "horizontal";

export type TourShot = { photo: number; move: TourMove | "auto"; duration: number; intensity: number };

export type TourSettings = {
  formats: TourFormat[];
  transition: TourTransition;
  transition_seconds: number;
  look: TourLook;
  grain: boolean;
  letterbox: boolean;
  /** "none", "upload" or "builtin:<track>" */
  music: string;
  music_volume: number;
  sfx: boolean;
  title: string;
  subtitle: string;
  outro: string;
};

export type TourOptions = { moves: TourMove[]; music: string[]; max_photos: number; defaults: TourSettings };

export type TourPlan = {
  photos: { index: number; url: string; width: number; height: number; depth: boolean; name: string }[];
  shots: TourShot[];
  /** The move each shot actually got in the main format ("auto" resolved). */
  resolved: TourMove[];
  settings: TourSettings;
  has_music_upload: boolean;
};

export const MOVE_NAMES: Record<TourMove, string> = {
  push_in: "Push in",
  pull_out: "Pull out (reveal)",
  pan_left: "Pan left",
  pan_right: "Pan right",
  tilt_up: "Tilt up",
  tilt_down: "Tilt down",
  orbit_left: "Orbit left",
  orbit_right: "Orbit right",
  crane_up: "Crane up",
  dolly_diagonal: "Diagonal glide",
};

export const TRANSITION_NAMES: Record<TourTransition, string> = {
  crossfade: "Crossfade",
  whip: "Whip pan",
  dip_black: "Dip to black",
  zoom: "Zoom through",
  cut: "Straight cut",
};

export const LOOK_NAMES: Record<TourLook, { name: string; desc: string; swatch: string }> = {
  natural: { name: "Natural", desc: "True colours", swatch: "from-[#9aa7b4] via-[#d9d4c9] to-[#f3efe6]" },
  warm: { name: "Warm", desc: "Golden hour", swatch: "from-[#6b4a2b] via-[#d29a5a] to-[#f5d7a8]" },
  cinematic: { name: "Cinematic", desc: "Film contrast", swatch: "from-[#0f1720] via-[#3d4a52] to-[#c9b08a]" },
  bright: { name: "Bright", desc: "Airy & clean", swatch: "from-[#cfe3f2] via-[#f4f7fa] to-white" },
};

export const trackName = (id: string) => id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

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
  /** layout "broll": index into Plan.photos, and the camera move over the photo. */
  photo?: number;
  move?: BrollMove;
};

export type BrollMove = "push_in" | "pull_out" | "pan_left" | "pan_right" | "tilt_up" | "tilt_down";
export const BROLL_MOVES: Record<BrollMove, string> = {
  push_in: "Push in", pull_out: "Pull out", pan_left: "Pan left", pan_right: "Pan right", tilt_up: "Tilt up", tilt_down: "Tilt down",
};

export type Motion = "rise" | "slide" | "zoom" | "reveal" | "blur";

export type Accent = { kind: "icon" | "word" | "number"; word: string; text: string };

export const MOTIONS: Motion[] = ["rise", "slide", "zoom", "reveal", "blur"];

export const ACCENT_NAMES: Record<Accent["kind"], string> = { icon: "Icon chip", word: "Word sticker", number: "Number badge" };

export type Layout = "speaker" | "speaker_icon" | "speaker_stat" | "split" | "cutaway" | "broll";

export const LAYOUT_NAMES: Record<Layout, string> = {
  speaker: "Speaker only",
  speaker_icon: "Speaker + icon",
  speaker_stat: "Speaker + number card",
  split: "Split screen (graphic on top)",
  cutaway: "Full-screen words",
  broll: "Property photo (B-roll)",
};

/** Graphic types that fit in the split-screen panel. */
export const SPLIT_TYPES: SceneType[] = ["stat", "bar_chart", "line_chart", "donut", "comparison", "list", "icon", "kinetic"];

export type Plan = {
  beats: { start: number; end: number; text: string }[];
  scenes: Scene[];
  look: { template: string; captions: boolean };
  templates: string[];
  mode?: "voiceover" | "talking_head";
  /** Talking head: the listing photos available as B-roll. */
  photos?: { url: string; label: string }[];
};

export type Proposal = {
  status: "none" | "thinking" | "ready" | "failed";
  instruction?: string;
  changes?: string[];
  template?: string;
  captions?: boolean;
  error?: string;
};

export type Health = {
  status: string;
  password_required: boolean;
  planner_ai: boolean;
  /** Server default for the spoken language: "id", "en"… or "auto". */
  whisper_language?: string;
  /** Finished videos are deleted this many days after their last change (0 = never). */
  retention_days?: number;
};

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
      // Sends/receives the session cookie, which video players and download links rely on.
      credentials: "include",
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
    xhr.withCredentials = true;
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

/** Files bigger than this are sent in pieces of this size: some hosts (GitHub Codespaces) reject
 *  large requests with HTTP 413. The server joins the pieces (backend/app/routes/uploads.py). */
const PIECE = 5 * 1024 * 1024;
const STAGED_FIELDS = ["video", "audio"] as const;

async function sendPiece(pw: string, id: string, offset: number, blob: Blob): Promise<number> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/api/uploads/${id}?offset=${offset}`, {
        method: "PUT",
        credentials: "include",
        headers: { "X-App-Password": pw, "Content-Type": "application/octet-stream" },
        body: blob,
      });
    } catch {
      if (attempt < 4) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        continue;
      }
      throw new ApiError("Upload failed: can't reach the server.", 0);
    }
    if (res.ok) return ((await res.json()) as { received: number }).received;
    const body = await res.json().catch(() => ({}) as { detail?: unknown });
    const detail = typeof body.detail === "string" ? body.detail : "";
    // The server already has (part of) this piece, e.g. after a retry: continue from what it has.
    const m = res.status === 409 ? /^received=(\d+)$/.exec(detail) : null;
    if (m) return Number(m[1]);
    if (res.status >= 500 && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      continue;
    }
    throw new ApiError(detail || `Upload failed (${res.status}).`, res.status);
  }
}

/** Sends large video/audio files in pieces and replaces them in `form` with `<field>_upload` = id. */
async function stageLargeFiles(pw: string, form: FormData, onProgress: (f: number) => void): Promise<number> {
  const big = STAGED_FIELDS.map((field) => [field, form.get(field)] as const).filter(
    (e): e is readonly [(typeof STAGED_FIELDS)[number], File] => e[1] instanceof File && e[1].size > PIECE,
  );
  const total = big.reduce((n, [, f]) => n + f.size, 0);
  let done = 0;
  for (const [field, file] of big) {
    const start = await request<{ id: string }>("/api/uploads", pw, json({ filename: file.name, size: file.size }));
    let offset = 0;
    while (offset < file.size) {
      offset = await sendPiece(pw, start.id, offset, file.slice(offset, Math.min(offset + PIECE, file.size)));
      onProgress((done + offset) / total);
    }
    done += file.size;
    form.delete(field);
    form.set(`${field}_upload`, start.id);
  }
  return total;
}

export const api = {
  health: () => request<Health>("/api/health", ""),
  checkPassword: (pw: string) => request<{ ok: boolean }>("/api/auth/check", pw),

  listJobs: (pw: string) => request<Job[]>("/api/jobs", pw),
  getJob: (pw: string, id: string) => request<Job>(`/api/jobs/${id}`, pw),
  createJob: async (pw: string, form: FormData, onProgress: (f: number) => void) => {
    // Large footage goes first, in pieces (most of the progress bar); the rest of the form follows.
    const staged = await stageLargeFiles(pw, form, (f) => onProgress(f * 0.9));
    return upload<Job>("/api/jobs", pw, form, (f) => onProgress(staged ? 0.9 + f * 0.1 : f));
  },
  retryJob: (pw: string, id: string) => request<Job>(`/api/jobs/${id}/retry`, pw, { method: "POST" }),
  deleteJob: (pw: string, id: string) => request<void>(`/api/jobs/${id}`, pw, { method: "DELETE" }),
  downloadUrl: (id: string, format?: TourFormat) => `${API_BASE}/api/jobs/${id}/download${format ? `?format=${format}` : ""}`,

  tourOptions: (pw: string) => request<TourOptions>("/api/tour/options", pw),
  getTour: (pw: string, id: string) => request<TourPlan>(`/api/jobs/${id}/tour`, pw),
  saveTour: (pw: string, id: string, shots: TourShot[], settings: TourSettings, note: string) =>
    request<Job>(`/api/jobs/${id}/tour`, pw, json({ shots, settings, note })),
  builtinMusicUrl: (track: string) => `${API_BASE}/builtin-music/${track}.mp3`,

  getPlan: (pw: string, id: string) => request<Plan>(`/api/jobs/${id}/plan`, pw),
  startRevision: (pw: string, id: string, instruction: string) => request<Proposal>(`/api/jobs/${id}/revise`, pw, json({ instruction })),
  getRevision: (pw: string, id: string) => request<Proposal>(`/api/jobs/${id}/revise`, pw),
  discardRevision: (pw: string, id: string) => request<void>(`/api/jobs/${id}/revise`, pw, { method: "DELETE" }),
  applyRevision: (pw: string, id: string) => request<Job>(`/api/jobs/${id}/versions`, pw, json({ from_proposal: true })),
  listBrands: (pw: string) => request<Brand[]>("/api/brands", pw),
  createBrand: (pw: string, brand: BrandInput) => request<Brand>("/api/brands", pw, json(brand)),
  updateBrand: (pw: string, id: string, brand: BrandInput) => request<Brand>(`/api/brands/${id}`, pw, { ...json(brand), method: "PUT" }),
  deleteBrand: (pw: string, id: string) => request<void>(`/api/brands/${id}`, pw, { method: "DELETE" }),
  saveManualVersion: (pw: string, id: string, scenes: Scene[], template: string, captions: boolean, note: string) =>
    request<Job>(`/api/jobs/${id}/versions`, pw, json({ scenes, template, captions, note })),
  restoreVersion: (pw: string, id: string, n: number) => request<Job>(`/api/jobs/${id}/versions/${n}/restore`, pw, { method: "POST" }),

};

/** A brand kit: the user's own look (colours, fonts, subtitle style). A job's template is its id. */
export type Brand = {
  id: string;
  name: string;
  bg: string;
  text: string;
  accent: string;
  accent2: string;
  title_font: string;
  body_font: string;
  uppercase: boolean;
  subtitle_style: "box" | "outline";
  backdrop: "glow" | "rays" | "plain";
  emphasis: "color" | "serif_italic";
};
export type BrandInput = Omit<Brand, "id">;

/** Google Fonts a brand kit can use (same list as the renderer and backend). */
/** `title`: headline weight (some display fonts only have one weight). */
export const BRAND_FONTS: { name: string; kind: "Sans" | "Display" | "Serif"; title: number }[] = [
  { name: "Inter", kind: "Sans", title: 800 },
  { name: "Montserrat", kind: "Sans", title: 900 },
  { name: "Poppins", kind: "Sans", title: 800 },
  { name: "DM Sans", kind: "Sans", title: 700 },
  { name: "Manrope", kind: "Sans", title: 800 },
  { name: "Plus Jakarta Sans", kind: "Sans", title: 800 },
  { name: "Outfit", kind: "Sans", title: 800 },
  { name: "Sora", kind: "Sans", title: 800 },
  { name: "Space Grotesk", kind: "Sans", title: 700 },
  { name: "Rubik", kind: "Sans", title: 800 },
  { name: "Raleway", kind: "Sans", title: 800 },
  { name: "Nunito", kind: "Sans", title: 800 },
  { name: "Oswald", kind: "Display", title: 700 },
  { name: "Bebas Neue", kind: "Display", title: 400 },
  { name: "Anton", kind: "Display", title: 400 },
  { name: "Fraunces", kind: "Serif", title: 800 },
  { name: "Playfair Display", kind: "Serif", title: 800 },
  { name: "Lora", kind: "Serif", title: 700 },
  { name: "DM Serif Display", kind: "Serif", title: 400 },
];

export const styleLabel = (template: string, brands: Brand[]) =>
  brands.find((b) => b.id === template)?.name ?? (template.startsWith("style:") ? "Custom style" : "Deleted brand kit");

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
