// Dev helper: renders still frames of the sample composition for visual review.
// Usage: node stills.mjs <outDir> <template> <frame> [<frame> ...]
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [, , outDir, template = "modern", ...frames] = process.argv;
const serveUrl = await bundle({ entryPoint: path.join(here, "src", "index.ts") });
const composition = await selectComposition({ serveUrl, id: "MotionVideo" });
const inputProps = { ...composition.defaultProps, template };
const comp = await selectComposition({ serveUrl, id: "MotionVideo", inputProps });
for (const f of frames.map(Number)) {
  const out = path.join(outDir, `${template}_${String(f).padStart(4, "0")}.png`);
  await renderStill({ composition: comp, serveUrl, inputProps, frame: f, output: out, scale: 0.33 });
  console.log(out);
}
