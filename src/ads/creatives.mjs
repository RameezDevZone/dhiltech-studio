// 📣 Ad videos: a creative is one idea (a hook) with its words and one file per shape. The files live in
// the library like everything else; this keeps what belongs together and where each file may run.
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { brand } from "../brand.mjs";
import { paths, relLibrary } from "../config.mjs";
import { col } from "../db.mjs";
import { addAsset, removeAsset } from "../library.mjs";
import { slugify } from "../poster.mjs";
import { removeStored } from "../storage.mjs";
import { checkTexts, cleanTexts, placesFor, shapeOf } from "./places.mjs";

const run = promisify(execFile);
const ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
export const STATUSES = { draft: "Draft", ready: "Ready", running: "Running", stopped: "Stopped" };
const text = (v, max) => String(v ?? "").trim().slice(0, max);
const creatives = () => col("ad_creatives");

/** Width, height (as shown, turned if the file says so), seconds and sound of a video file. */
export async function probeVideo(file) {
  let out;
  try {
    out = (await run(process.env.FFPROBE_PATH || "ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height:stream_side_data=rotation", "-of", "json", file])).stdout;
  } catch (e) {
    throw new Error(e.code === "ENOENT" ? "ffprobe isn't installed (it comes with ffmpeg), so the video can't be checked." : "That file isn't a video the Studio can read. Use an MP4.");
  }
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === "video");
  const seconds = Number(j.format?.duration);
  if (!v || !(seconds > 0)) throw new Error("There's no video in that file.");
  const turned = Math.abs(Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation || 0)) % 180 === 90;
  const [width, height] = turned ? [v.height, v.width] : [v.width, v.height];
  return { width, height, shape: shapeOf(width, height), seconds: Math.round(seconds * 100) / 100, sound: (j.streams || []).some((s) => s.codec_type === "audio"), codec: v.codec_name || "" };
}

/** Any usual YouTube address → the short one. */
export function youtubeLink(v) {
  const s = text(v, 300);
  if (!s) return "";
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    u = null;
  }
  const host = u?.hostname.replace(/^(www|m)\./, "");
  const id = host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" ? (u.searchParams.get("v") || /^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1]) : null;
  if (!/^[\w-]{11}$/.test(id || "")) throw new Error("That isn't a link to a YouTube video.");
  return `https://youtu.be/${id}`;
}

const view = async ({ _id, ...c }) => ({ id: _id, ...c, files: c.files.map((f) => ({ ...f, places: placesFor(f) })), problems: await checkTexts(c) });
export async function listCreatives() {
  const all = await (await creatives()).find({}).sort({ createdAt: -1 }).toArray();
  return Promise.all(all.map(view));
}
async function raw(id) {
  const c = ID.test(String(id)) && (await (await creatives()).findOne({ _id: String(id) }));
  if (!c) throw new Error("Ad video not found.");
  return c;
}
export const getCreative = async (id) => view(await raw(id));

/** Makes or changes one. Only the fields given change. Ready and Running need words without errors. */
export async function saveCreative(input) {
  const c = await creatives();
  const id = input.id ? String(input.id) : `${slugify(text(input.name, 40)) || "ad"}-${randomBytes(3).toString("hex")}`;
  if (!ID.test(id)) throw new Error("An ad video's id has small letters, numbers and dashes only.");
  const old = await c.findOne({ _id: id });
  const next = old || { _id: id, name: "", hook: "", notes: "", status: "draft", aiLabel: false, texts: cleanTexts(), files: [], createdAt: new Date() };
  const before = next.status;
  for (const [k, max] of [["name", 80], ["hook", 200], ["notes", 2000]]) if (k in input) next[k] = text(input[k], max);
  if (!next.name) throw new Error("Give the ad video a name.");
  if ("aiLabel" in input) next.aiLabel = input.aiLabel === true;
  if ("texts" in input) next.texts = cleanTexts({ ...next.texts, ...input.texts });
  if ("status" in input) {
    if (!STATUSES[input.status]) throw new Error(`Choose ${Object.values(STATUSES).join(", ")}.`);
    next.status = input.status;
  }
  const live = ["ready", "running"];
  if (live.includes(next.status)) {
    const bad = (await checkTexts(next)).filter((p) => p.level === "e");
    if (bad.length || !next.files.length) {
      // Words that turn bad later take it back to draft; asking for Ready itself is refused.
      if ("status" in input && input.status !== before) throw new Error(next.files.length ? `Fix its words first: ${bad[0].message}` : "Add a video file first.");
      next.status = "draft";
    }
  }
  next.updatedAt = new Date();
  await c.replaceOne({ _id: id }, next, { upsert: true });
  return view(next);
}

const sha1 = (file) => new Promise((resolve, reject) => {
  const h = createHash("sha1");
  createReadStream(file).on("data", (d) => h.update(d)).on("error", reject).on("end", () => resolve(h.digest("hex")));
});
async function dropFile(f) {
  await removeStored(f.id);
  await removeAsset(f.id);
}

/** Adds a file. The same name replaces the one before; the very same file changes nothing. */
export async function addFile(id, { file, filename }) {
  const c = await raw(id);
  const name = path.basename(String(filename || "video.mp4").replaceAll("\\", "/")).slice(0, 100);
  if (!/\.(mp4|mov|m4v|webm)$/i.test(name)) throw new Error("An ad video must be an MP4 (or MOV, WebM).");
  const info = await probeVideo(file);
  const hash = (await sha1(file)).slice(0, 8);
  const old = c.files.find((f) => f.name === name);
  // The hash is in the stored name, so a changed video never hides behind an old copy on another computer.
  const abs = path.join(paths.library, "ads", c._id, `${slugify(path.parse(name).name) || "video"}-${hash}${path.extname(name).toLowerCase()}`);
  const rel = relLibrary(abs);
  if (old?.id === rel) return { creative: await view(c), same: true };
  mkdirSync(path.dirname(abs), { recursive: true });
  copyFileSync(file, abs);
  await addAsset(rel, { source: "ad", scene: c._id, title: `${c.name} (${info.shape})`, caption: c.hook, extra: { creative: c._id, seconds: info.seconds, format: info.shape } });
  // A new cut is a new YouTube video: the old link would show the old one.
  const entry = { id: rel, name, ...info, bytes: statSync(abs).size, youtube: "", addedAt: new Date() };
  const files = [...c.files.filter((f) => f.name !== name), entry].sort((a, b) => a.name.localeCompare(b.name));
  await (await creatives()).updateOne({ _id: c._id }, { $set: { files, updatedAt: new Date() } });
  if (old && !files.some((f) => f.id === old.id)) await dropFile(old);
  return { creative: await getCreative(id), same: false };
}
export async function setYoutube(id, file, link) {
  const c = await raw(id);
  if (!c.files.some((f) => f.id === file)) throw new Error("That file is not found here any more.");
  await (await creatives()).updateOne({ _id: c._id, "files.id": file }, { $set: { "files.$.youtube": youtubeLink(link), updatedAt: new Date() } });
  return getCreative(id);
}
export async function removeFile(id, file) {
  const c = await raw(id);
  const f = c.files.find((x) => x.id === file);
  if (!f) throw new Error("That file is not found here any more.");
  await (await creatives()).updateOne({ _id: c._id }, { $pull: { files: { id: file } }, $set: { updatedAt: new Date(), ...(c.files.length === 1 && c.status !== "stopped" ? { status: "draft" } : {}) } });
  await dropFile(f);
  return getCreative(id);
}
/** Deletes it with its files. Campaigns keep their numbers and lose only the link to it. */
export async function deleteCreative(id) {
  const c = await raw(id);
  await (await creatives()).deleteOne({ _id: c._id });
  await (await col("ad_campaigns")).updateMany({ creatives: c._id }, { $pull: { creatives: c._id } });
  for (const f of c.files) await dropFile(f);
}

/** creatives.json as it must be (docs/ads.md). Everything is checked before anything is saved. */
export function parseManifest(json) {
  let m;
  try {
    m = typeof json === "string" ? JSON.parse(json.replace(/^\uFEFF/, "")) : json;
  } catch {
    throw new Error("creatives.json isn't valid JSON.");
  }
  if (!Array.isArray(m?.creatives) || !m.creatives.length) throw new Error('creatives.json needs a list: { "creatives": [ … ] }.');
  const seen = new Set();
  return m.creatives.map((c, i) => {
    const id = String(c?.id || "");
    if (!ID.test(id)) throw new Error(`Creative ${i + 1} needs an id of small letters, numbers and dashes.`);
    if (seen.has(id)) throw new Error(`The id ${id} is there twice.`);
    seen.add(id);
    if (!text(c.name, 80)) throw new Error(`${id} needs a name.`);
    const files = (Array.isArray(c.files) ? c.files : []).map((f) => {
      const file = String(f?.file || "");
      if (!file || file !== path.basename(file.replaceAll("\\", "/"))) throw new Error(`${id}: a file is named without folders, like "${id}-9x16.mp4".`);
      return { file, shape: text(f.shape, 5) };
    });
    // Only what the file says changes: words typed in the Studio stay when creatives.json has none.
    return { id, files, fields: { id, ...Object.fromEntries(["name", "hook", "notes", "aiLabel", "texts"].filter((k) => k in c).map((k) => [k, c[k]])) } };
  });
}
/** `studio ads-import <folder>`: again and again gives the same result. Status and YouTube links stay the owner's. */
export async function importFolder(folder, { log = () => {} } = {}) {
  const at = path.join(folder, "creatives.json");
  if (!existsSync(at)) throw new Error(`There's no creatives.json in ${folder}.`);
  const list = parseManifest(readFileSync(at, "utf8"));
  for (const c of list) for (const f of c.files) if (!existsSync(path.join(folder, f.file))) throw new Error(`${f.file} (of ${c.id}) isn't in ${folder}.`);
  for (const c of list) cleanTexts(c.fields.texts);
  const out = { creatives: 0, added: 0, same: 0 };
  for (const c of list) {
    await saveCreative(c.fields);
    out.creatives += 1;
    for (const f of c.files) {
      const { creative, same } = await addFile(c.id, { file: path.join(folder, f.file), filename: f.file });
      const got = creative.files.find((x) => x.name === f.file);
      if (f.shape && f.shape !== got.shape) log(`⚠ ${f.file} is ${got.width}×${got.height} (${got.shape}), not ${f.shape}.`);
      out[same ? "same" : "added"] += 1;
    }
    const now = await getCreative(c.id);
    const bad = now.problems.filter((p) => p.level === "e");
    log(`✓ ${now.name}: ${now.files.length} file(s)${bad.length ? `, ${bad.length} problem(s) in its words: ${bad[0].message}` : ""}`);
  }
  log(`${brand.name}: ${out.creatives} ad video(s), ${out.added} file(s) added or replaced, ${out.same} already there.`);
  return out;
}
