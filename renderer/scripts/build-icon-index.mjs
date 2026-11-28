// Builds backend/app/data/icons.json: { "icon-name": ["tag", ...] } from the Lucide icon set,
// so the backend can find an icon for any concept. Run after changing the lucide version:
//   node scripts/build-icon-index.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.join(here, "..", "node_modules", "lucide-static");
const tags = JSON.parse(fs.readFileSync(path.join(pkg, "tags.json"), "utf8"));
const nodes = JSON.parse(fs.readFileSync(path.join(pkg, "icon-nodes.json"), "utf8"));

const index = {};
for (const name of Object.keys(nodes).sort()) index[name] = (tags[name] ?? []).map((t) => String(t).toLowerCase());

const out = path.join(here, "..", "..", "backend", "app", "data", "icons.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(index));
console.log(`${Object.keys(index).length} icons -> ${out} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
