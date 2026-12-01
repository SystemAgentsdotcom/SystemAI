// Renders the AutoVideo composition.
// Usage: node render.mjs <props.json> <output.mp4>
// Prints machine-readable lines for the backend: "STAGE <name>" and "PROGRESS <0..1>".
import { bundle } from "@remotion/bundler";
import { ensureBrowser, renderMedia, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [, , propsPath, outPath] = process.argv;
if (!propsPath || !outPath) {
  console.error("Usage: node render.mjs <props.json> <output.mp4>");
  process.exit(2);
}

const say = (line) => process.stdout.write(line + "\n");
const inputProps = JSON.parse(fs.readFileSync(propsPath, "utf8"));
const bundleDir = process.env.REMOTION_BUNDLE_DIR || path.join(here, "build");

/** Newest modification time of any file under dir. */
const newestMtime = (dir) => {
  let newest = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(p) : fs.statSync(p).mtimeMs);
  }
  return newest;
};

const getServeUrl = async () => {
  const index = path.join(bundleDir, "index.html");
  const fresh = fs.existsSync(index) && fs.statSync(index).mtimeMs >= Math.max(newestMtime(path.join(here, "src")), newestMtime(path.join(here, "public")));
  if (fresh) return bundleDir;
  say("STAGE bundling");
  return bundle({ entryPoint: path.join(here, "src", "index.ts"), outDir: bundleDir });
};

/**
 * Windows cannot start a program whose path is longer than 260 characters. When the project sits in a
 * deep folder, the downloaded headless Chrome ends up past that limit, so copy it once to a short folder.
 */
const shortChrome = () => {
  if (process.platform !== "win32") return null;
  const base = path.join(here, "node_modules", ".remotion", "chrome-headless-shell");
  if (!fs.existsSync(base)) return null;
  const rel = fs.readdirSync(base, { recursive: true }).find((f) => path.basename(String(f)).toLowerCase() === "chrome-headless-shell.exe");
  if (!rel) return null;
  const exe = path.join(base, String(rel));
  if (exe.length < 230) return null;
  const version = String(rel).split(path.sep)[0];
  const target = path.join(process.env.LOCALAPPDATA || os.tmpdir(), "aivg-chrome", version);
  const targetExe = path.join(target, "chrome-headless-shell.exe");
  if (!fs.existsSync(targetExe)) fs.cpSync(path.dirname(exe), target, { recursive: true });
  return targetExe;
};

/**
 * Frames rendered in parallel: REMOTION_CONCURRENCY, but never more than the CPU cores (Remotion
 * refuses that, which would fail every render on a smaller machine). Default: cores - 1.
 */
const concurrency = () => {
  const cores = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  // Property tours: one frame at a time. With software GL, frames drawn in parallel tabs sometimes came out
  // broken (the picture repeated in bands), and the GL is multi-threaded anyway, so it is not slower.
  if (inputProps.composition === "PropertyTour") return Math.max(1, Math.min(cores, Number(process.env.REMOTION_TOUR_CONCURRENCY) || 1));
  const wanted = Number(process.env.REMOTION_CONCURRENCY) || Math.max(1, cores - 1);
  return Math.max(1, Math.min(cores, Math.round(wanted)));
};

try {
  const serveUrl = await getServeUrl();
  say("STAGE browser");
  // REMOTION_BROWSER_EXECUTABLE: use an already installed Chrome headless shell instead of downloading one.
  let browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || null;
  if (!browserExecutable) {
    await ensureBrowser();
    browserExecutable = shortChrome();
  }
  // The property tour draws photos with WebGL: use the software GL that works on servers without a GPU,
  // and let the canvas read job media served from the API's own address.
  const chromiumOptions = inputProps.composition === "PropertyTour"
    ? { gl: process.env.REMOTION_GL || "swangle", disableWebSecurity: true }
    : {};
  const composition = await selectComposition({ serveUrl, id: inputProps.composition || "MotionVideo", inputProps, browserExecutable, chromiumOptions });
  say("STAGE rendering");
  let last = -1;
  await renderMedia({
    composition,
    serveUrl,
    inputProps,
    browserExecutable,
    chromiumOptions,
    codec: "h264",
    audioCodec: "aac",
    pixelFormat: "yuv420p",
    colorSpace: "bt709",
    crf: 20,
    outputLocation: outPath,
    concurrency: concurrency(),
    timeoutInMilliseconds: 120000,
    onProgress: ({ progress }) => {
      const p = Math.floor(progress * 100);
      if (p !== last) {
        last = p;
        say(`PROGRESS ${progress.toFixed(3)}`);
      }
    },
  });
  say("STAGE done");
} catch (err) {
  console.error(err?.stack || String(err));
  process.exit(1);
}
