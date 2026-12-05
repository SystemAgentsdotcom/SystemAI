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
  mode?: "voiceover" | "talking_head" | "property_tour" | "video_tour";
  /** Video tours: number of uploaded walkthrough clips. */
  clips?: number;
  cut_silences?: boolean;
  seconds_removed?: number | null;
  current_version: number | null;
  /** Property tours: number of photos and the rendered formats of the current version. */
  photos?: number;
  outputs?: Partial<Record<TourFormat, string>> | null;
  /** Talking head: automatic check report of the current version. */
  checks?: Check[] | null;
  /** The video type picked when it was made (see Presets.uses). */
  use_case?: string;
  /** Voice-over: how strong the motion effects are. */
  energy?: Energy;
  /** Voice-over made from a typed script: the generated voice. */
  tts_options?: { voice: string; speed: string } | null;
};

// ---------- Edit cuts (talking head) ----------

/** Every word of the original footage (seconds in the original), the words cut now and the suggested ones. */
export type Cuts = {
  words: { text: string; start: number; end: number }[];
  removed: number[];
  suggested: number[];
  /** Stretches between words where something is heard but no word was written ("ehh", a mumble, a breath). */
  sounds: { start: number; end: number }[];
  removed_sounds: number[];
  /** "Remove pauses" is on: everything between words (sounds included) is cut anyway. */
  pauses_cut: boolean;
  duration: number;
  can_edit: boolean;
  video_url: string | null;
};

// ---------- ready-made choices (GET /api/presets) ----------

export type StylePreset = { id: string; name: string; description: string; colors: [string, string, string, string]; light: boolean };
export type UsePreset = { id: string; name: string; icon: string; description: string; style: string; caption_style: "word" | "phrase"; music: string | null };
export type QuickAction = { id: string; label: string; icon: string; kind: "ai" | "captions"; modes: string[] };
export type VoicePreset = { id: string; name: string; description: string };
export type EnergyPreset = { id: Energy; name: string; description: string };
export type Presets = { styles: StylePreset[]; uses: UsePreset[]; quick_actions: QuickAction[]; voices: VoicePreset[]; energies?: EnergyPreset[] };

// ---------- property tour ----------

export type TourMove =
  | "push_in" | "pull_out" | "pan_left" | "pan_right" | "tilt_up" | "tilt_down"
  | "orbit_left" | "orbit_right" | "crane_up" | "dolly_diagonal" | "fly_in" | "spin_in" | "spin_out";
/** classic: smooth cinematic tour; reel: fast social-media cut (speed ramps, motion blur, bolder moves). */
export type TourStyle = "classic" | "reel";
export type TourTransition = "walk" | "crossfade" | "whip" | "dip_black" | "zoom" | "cut";
/** photo: every frame is the original photo; depth: 2.5D parallax from the AI depth map. */
export type TourMotion = "photo" | "depth";
export type TourLook = "natural" | "warm" | "cinematic" | "bright";
export type TourFormat = "vertical" | "horizontal";

export type TourShot = { photo: number; move: TourMove | "auto"; duration: number; intensity: number };

export type TourSettings = {
  style: TourStyle;
  /** Tours made before this setting existed are "depth". */
  motion?: TourMotion;
  /** 3D parallax strength in "depth" motion, 0.2 … 1. */
  depth_strength?: number;
  formats: TourFormat[];
  transition: TourTransition;
  transition_seconds: number;
  look: TourLook;
  grain: boolean;
  letterbox: boolean;
  /** AI upscaling and clean-up of small or noisy photos (done once, when the tour is made). */
  enhance?: boolean;
  /** "none", "upload" or "builtin:<track>" */
  music: string;
  music_volume: number;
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
  fly_in: "Fly in (fast)",
  spin_in: "Spin in",
  spin_out: "Spin out",
};

export type VideoTourSettings = {
  style: TourStyle;
  formats: TourFormat[];
  /** Target length in seconds (15, 30, 45 or 60); shorter when there is not enough good footage. */
  length: number;
  look: TourLook;
  stabilize: boolean;
  /** "none", "upload" or "builtin:<track>" */
  music: string;
  music_volume: number;
};
export type VideoTourOptions = { music: string[]; lengths: number[]; max_clips: number; defaults: VideoTourSettings };

/** Length and strength of each photo for a style. */
export const STYLE_SHOT: Record<TourStyle, { duration: number; intensity: number }> = {
  classic: { duration: 3.5, intensity: 1 },
  reel: { duration: 1.8, intensity: 1.3 },
};

export const STYLE_NAMES: Record<TourStyle, { name: string; desc: string }> = {
  classic: { name: "Cinematic", desc: "Slow, smooth camera moves" },
  reel: { name: "Social reel", desc: "Fast cuts, speed ramps, motion blur" },
};

/** Switching style also sets the matching transition and look (both can still be changed after). */
export const withStyle = (s: TourSettings, style: TourStyle): TourSettings =>
  style === "reel"
    ? { ...s, style, transition: "cut", look: "cinematic", title: "", subtitle: "", outro: "" }
    : { ...s, style, transition: "crossfade", transition_seconds: 0.6 };

export const CAMERA_NAMES: Record<TourMotion, { name: string; desc: string }> = {
  photo: { name: "Real photo", desc: "Every frame is your original photo, filmed like a smooth room walk-through" },
  depth: { name: "3D depth", desc: "AI depth gives a 3D parallax effect (can look like a 3D model)" },
};

export const TRANSITION_NAMES: Record<TourTransition, string> = {
  crossfade: "Crossfade (smooth blur dissolve)",
  walk: "Walk-through (step into the next room)",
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
  /** How the words animate in (voice-over scenes). */
  text_fx?: TextFx;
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

export type Motion = "rise" | "slide" | "zoom" | "reveal" | "blur" | "wipe" | "whip" | "iris" | "flash" | "glitch";
export type TextFx = "pop" | "slam" | "letters" | "type" | "glitch" | "wave";
export type Energy = "calm" | "dynamic" | "hype";

export type Accent = { kind: "icon" | "word" | "number"; word: string; text: string };

export const MOTIONS: Motion[] = ["rise", "slide", "zoom", "reveal", "blur", "wipe", "whip", "iris", "flash", "glitch"];
export const MOTION_NAMES: Record<Motion, string> = {
  rise: "Rise", slide: "Slide", zoom: "Zoom", reveal: "Reveal", blur: "Blur in",
  wipe: "Colour wipe", whip: "Whip pan", iris: "Circle reveal", flash: "Flash cut", glitch: "Glitch",
};
export const TEXT_FX_NAMES: Record<TextFx, string> = {
  pop: "Pop", slam: "Slam", letters: "Letters rise", type: "Typewriter", glitch: "Glitch", wave: "Wave",
};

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
  mode?: "voiceover" | "talking_head";
  /** Talking head: the listing photos available as B-roll. */
  photos?: { url: string; label: string }[];
};

export type Proposal = {
  status: "none" | "thinking" | "ready" | "failed";
  instruction?: string;
  /** Name of the one-click change that started it (empty for typed requests). */
  label?: string;
  changes?: string[];
  template?: string;
  captions?: boolean;
  error?: string;
};

export type Health = {
  status: string;
  password_required: boolean;
  planner_ai: boolean;
  /** Which AI plans the scenes, e.g. "gemini:gemini-flash-latest", "ollama:granite4.2:3b" or "rules". */
  planner_model?: string;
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

/** Sends one file in pieces; returns the upload id. onProgress gets the bytes sent so far. */
async function stageFile(pw: string, file: File, onProgress: (sent: number) => void): Promise<string> {
  const start = await request<{ id: string }>("/api/uploads", pw, json({ filename: file.name, size: file.size }));
  let offset = 0;
  while (offset < file.size) {
    offset = await sendPiece(pw, start.id, offset, file.slice(offset, Math.min(offset + PIECE, file.size)));
    onProgress(offset);
  }
  return start.id;
}

/** Sends large video/audio files in pieces and replaces them in `form` with `<field>_upload` = id. */
async function stageLargeFiles(pw: string, form: FormData, onProgress: (f: number) => void): Promise<number> {
  const big = STAGED_FIELDS.map((field) => [field, form.get(field)] as const).filter(
    (e): e is readonly [(typeof STAGED_FIELDS)[number], File] => e[1] instanceof File && e[1].size > PIECE,
  );
  const total = big.reduce((n, [, f]) => n + f.size, 0);
  let done = 0;
  for (const [field, file] of big) {
    const id = await stageFile(pw, file, (sent) => onProgress((done + sent) / total));
    done += file.size;
    form.delete(field);
    form.set(`${field}_upload`, id);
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
  /** Video tour: every clip is sent in pieces first (they are usually large), then the job is created. */
  createVideoTour: async (pw: string, clips: File[], form: FormData, onProgress: (f: number) => void) => {
    const total = clips.reduce((n, f) => n + f.size, 0) || 1;
    let done = 0;
    const ids: string[] = [];
    for (const clip of clips) {
      ids.push(await stageFile(pw, clip, (sent) => onProgress(((done + sent) / total) * 0.95)));
      done += clip.size;
    }
    form.set("mode", "video_tour");
    form.set("clip_uploads", JSON.stringify(ids));
    return upload<Job>("/api/jobs", pw, form, (f) => onProgress(0.95 + f * 0.05));
  },
  videoTourOptions: (pw: string) => request<VideoTourOptions>("/api/video-tour/options", pw),
  retryJob: (pw: string, id: string) => request<Job>(`/api/jobs/${id}/retry`, pw, { method: "POST" }),
  deleteJob: (pw: string, id: string) => request<void>(`/api/jobs/${id}`, pw, { method: "DELETE" }),
  downloadUrl: (id: string, format?: TourFormat) => `${API_BASE}/api/jobs/${id}/download${format ? `?format=${format}` : ""}`,

  tourOptions: (pw: string) => request<TourOptions>("/api/tour/options", pw),
  getTour: (pw: string, id: string) => request<TourPlan>(`/api/jobs/${id}/tour`, pw),
  saveTour: (pw: string, id: string, shots: TourShot[], settings: TourSettings, note: string) =>
    request<Job>(`/api/jobs/${id}/tour`, pw, json({ shots, settings, note })),
  builtinMusicUrl: (track: string) => `${API_BASE}/builtin-music/${track}.mp3`,

  getPlan: (pw: string, id: string) => request<Plan>(`/api/jobs/${id}/plan`, pw),
  getCuts: (pw: string, id: string) => request<Cuts>(`/api/jobs/${id}/cuts`, pw),
  saveCuts: (pw: string, id: string, removed: number[], removedSounds: number[]) =>
    request<Job>(`/api/jobs/${id}/cuts`, pw, json({ removed, removed_sounds: removedSounds })),
  startRevision: (pw: string, id: string, instruction: string) => request<Proposal>(`/api/jobs/${id}/revise`, pw, json({ instruction })),
  /** A one-click change (presets.quick_actions) or a new look for one scene (action "scene"). */
  startQuickChange: (pw: string, id: string, action: string, scene?: number) =>
    request<Proposal>(`/api/jobs/${id}/revise`, pw, json({ action, scene })),
  /** Same scenes, another look and/or subtitles on/off: renders a new version right away. */
  restyle: (pw: string, id: string, change: { template?: string; captions?: boolean; energy?: Energy }) =>
    request<Job>(`/api/jobs/${id}/versions`, pw, json(change)),
  presets: (pw: string) => request<Presets>("/api/presets", pw),
  voicePreviewUrl: (voice: string) => `${API_BASE}/api/voices/${voice}/preview`,
  getRevision: (pw: string, id: string) => request<Proposal>(`/api/jobs/${id}/revise`, pw),
  discardRevision: (pw: string, id: string) => request<void>(`/api/jobs/${id}/revise`, pw, { method: "DELETE" }),
  applyRevision: (pw: string, id: string) => request<Job>(`/api/jobs/${id}/versions`, pw, json({ from_proposal: true })),
  saveManualVersion: (pw: string, id: string, scenes: Scene[], captions: boolean, note: string) =>
    request<Job>(`/api/jobs/${id}/versions`, pw, json({ scenes, captions, note })),
  restoreVersion: (pw: string, id: string, n: number) => request<Job>(`/api/jobs/${id}/versions/${n}/restore`, pw, { method: "POST" }),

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

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
