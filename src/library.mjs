// The asset library, indexed in MongoDB (`assets`): captured screens (web via the
// media kit, app via Maestro), renders, uploads and inbox files. An asset's id is
// its path under library/, which is also its key in storage.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { assetUrl } from "./brand.mjs";
import { absLibrary, paths, relLibrary } from "./config.mjs";
import { claimOnce, col } from "./db.mjs";
import { ensureLocal, persist } from "./storage.mjs";

const IMAGE = /\.(png|jpe?g|webp)$/i;
const VIDEO = /\.(webm|mp4|mov|m4v)$/i;
const AUDIO = /\.(mp3|wav|m4a|aac|ogg)$/i;

// Maestro shot names → what they show (skillstar-mobile/.maestro/screenshots.yaml).
const APP_SCENES = {
  "01-family-home": { title: "Family home (parent view)", as: "family" },
  "02-family-exams": { title: "Exam families", as: "family" },
  "03-family-mock-tests": { title: "Mock tests tab", as: "family" },
  "04-family-downloads": { title: "Downloads tab", as: "family" },
  "05-family-trophies": { title: "Family trophies", as: "family" },
  "06-family-wallet": { title: "Family wallet (credits)", as: "family" },
  "07-family-baba": { title: "Ask Baba (parent chat)", as: "family" },
  "08-child-home": { title: "Child's themed home", as: "child" },
  "09-child-exams": { title: "Child's exams (their class)", as: "child" },
  "10-exam-syllabus": { title: "Syllabus with ticks", as: "child" },
  "11-exam-tests": { title: "Tests in an exam", as: "child" },
  "12-mock-test": { title: "Mock test question", as: "child" },
  "13-trophies": { title: "Child's trophies", as: "child" },
  "14-child-baba": { title: "Baba lesson (child)", as: "child" },
};

export function kindOf(file) {
  if (IMAGE.test(file)) return "image";
  if (VIDEO.test(file)) return "video";
  if (AUDIO.test(file)) return "audio";
  return null;
}

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

// Records a file (already written under library/) in the index and in storage.
export async function addAsset(rel, meta = {}) {
  const abs = absLibrary(rel);
  const kind = kindOf(rel) || meta.kind || "file";
  const doc = {
    _id: rel,
    kind,
    source: meta.source || "file",
    device: meta.device || "none",
    scene: meta.scene || path.basename(rel).replace(/\.[^.]+$/, ""),
    title: meta.title || path.basename(rel),
    caption: meta.caption || "",
    viewer: meta.viewer || "",
    run: meta.run || "",
    bytes: existsSync(abs) ? statSync(abs).size : meta.bytes || 0,
    extra: meta.extra || {},
    createdAt: meta.createdAt ? new Date(meta.createdAt) : new Date(),
  };
  await persist(rel);
  await (await col("assets")).replaceOne({ _id: rel }, doc, { upsert: true });
  return doc;
}

export async function removeAsset(rel) {
  await (await col("assets")).deleteOne({ _id: rel });
}

const view = (d) => ({ id: d._id, kind: d.kind, isVideo: d.kind === "video", source: d.source, device: d.device, scene: d.scene, title: d.title, caption: d.caption, viewer: d.viewer, run: d.run, bytes: d.bytes, createdAt: d.createdAt, extra: d.extra || {} });

// Captures: newest first; latestOnly keeps the newest per screen (scene + device).
export async function listAssets({ source, device, scene, kind, limit = 300, latestOnly = false } = {}) {
  const q = {};
  if (source) q.source = source;
  if (device) q.device = device;
  if (kind) q.kind = kind;
  if (scene) q.scene = { $regex: scene.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") };
  const docs = await (await col("assets")).find(q).sort({ createdAt: -1 }).limit(latestOnly ? 3000 : limit).toArray();
  const seen = new Set();
  const out = [];
  for (const d of docs) {
    if (latestOnly && (d.source === "web" || d.source === "app")) {
      const k = `${d.source}:${d.scene}:${d.device}`;
      if (seen.has(k)) continue;
      seen.add(k);
    }
    out.push(view(d));
    if (out.length >= limit) break;
  }
  return out;
}

// What templates and the video engine need: a local file and its file:// URL.
export async function resolveAsset(idOrRef) {
  if (!idOrRef) return null;
  if (typeof idOrRef === "object") return idOrRef;
  const rel = path.isAbsolute(idOrRef) ? relLibrary(idOrRef) : idOrRef.replace(/^library\//, "");
  const doc = await (await col("assets")).findOne({ _id: rel });
  const abs = await ensureLocal(rel).catch(() => {
    throw new Error(`Asset not found: ${idOrRef}`);
  });
  const base = doc ? view(doc) : { id: rel, kind: kindOf(rel), isVideo: kindOf(rel) === "video", source: "file", device: guessDevice(rel), title: path.basename(rel), caption: "" };
  return { ...base, url: assetUrl(abs), abs };
}

function guessDevice(rel) {
  if (/desktop/i.test(rel)) return "desktop";
  if (/tablet/i.test(rel)) return "tablet";
  if (/phone|app/i.test(rel)) return "phone";
  return "none";
}

// After a capture run: index every shot from the media kit's manifest / Maestro PNGs.
export async function indexCaptureRun(runDir) {
  const run = path.basename(runDir.endsWith("/app") ? path.dirname(runDir) : runDir);
  const root = path.join(paths.captures, run);
  let count = 0;
  const manifestFile = path.join(root, "manifest.json");
  if (existsSync(manifestFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    for (const shot of manifest.shots || []) {
      const abs = path.join(root, shot.file);
      if (!existsSync(abs)) continue;
      await addAsset(relLibrary(abs), { source: "web", run, scene: shot.scene, device: shot.device === "walkthrough" ? "desktop" : shot.device, title: shot.title || shot.scene, caption: shot.caption, viewer: shot.as, createdAt: statSync(abs).mtime });
      count += 1;
    }
    for (const extra of ["manifest.json", "SHOTS.md"]) if (existsSync(path.join(root, extra))) await persist(relLibrary(path.join(root, extra)));
  }
  for (const abs of walk(path.join(root, "app"))) {
    if (!IMAGE.test(abs) && !VIDEO.test(abs)) continue;
    const scene = path.basename(abs).replace(/\.[^.]+$/, "");
    const meta = APP_SCENES[scene] || {};
    await addAsset(relLibrary(abs), { source: "app", run, scene, device: /tablet|ipad/i.test(run) ? "tablet" : "phone", title: meta.title || scene, viewer: meta.as || "", createdAt: statSync(abs).mtime });
    count += 1;
  }
  return count;
}

// First boot with MongoDB: index whatever the library folder already holds.
export async function migrateLegacyLibrary() {
  if (!(await claimOnce("legacy-library"))) return 0;
  let n = 0;
  if (existsSync(paths.captures)) for (const run of readdirSync(paths.captures)) n += await indexCaptureRun(path.join(paths.captures, run));
  for (const [dir, source] of [[paths.renders, "render"], [paths.inbox, "inbox"]]) {
    for (const abs of walk(dir)) {
      if (!kindOf(abs) || /\.jpg$/i.test(abs) && existsSync(abs.replace(/\.jpg$/i, ".png"))) continue;
      await addAsset(relLibrary(abs), { source, scene: path.basename(path.dirname(abs)), createdAt: statSync(abs).mtime });
      n += 1;
    }
  }
  return n;
}

export async function librarySummary() {
  const assets = await col("assets");
  const bySource = Object.fromEntries((await assets.aggregate([{ $group: { _id: "$source", n: { $sum: 1 } } }]).toArray()).map((x) => [x._id, x.n]));
  const latest = await assets.find({ source: { $in: ["web", "app"] } }).sort({ createdAt: -1 }).limit(1).toArray();
  return { total: Object.values(bySource).reduce((a, b) => a + b, 0), bySource, latestCaptureRun: latest[0]?.run || null };
}
