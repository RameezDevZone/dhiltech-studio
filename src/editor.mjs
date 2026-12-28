// Editing a draft's pictures and videos on the review page: remove, reorder, change
// role, add your own file, undo, and ✨ Correct.
//
// Correct has two modes:
//  - "rerender" (posters and reels Studio made): an agent (Settings → AI: editing)
//    looks at the render and its template input, changes the INPUT as asked and the
//    Studio renders it again, then looks at the result and fixes it again if needed.
//    Words stay drawn by the templates and go through the rules like any render.
//  - "picture": an image AI edits the pixels (your own uploads, or by choice). It is
//    told to leave every word alone; the post is flagged so you check it.
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { brand, FORMATS, has, moodNames } from "./brand.mjs";
import { paths, relLibrary, settings } from "./config.mjs";
import { col } from "./db.mjs";
import { liveExamNames, loadClaims } from "./facts.mjs";
import { editPicture } from "./imagegen.mjs";
import { addAsset, listAssets } from "./library.mjs";
import { askVisionJson, editModel } from "./llm.mjs";
import { peopleSummary } from "./people.mjs";
import { renderPoster, slugify } from "./poster.mjs";
import { getPost, updatePost } from "./queue.mjs";
import { checkPost, textsOf } from "./studio.mjs";
import { ensureLocal, persist } from "./storage.mjs";
import { postersFor } from "./templates/posters.mjs";
import { renderVideo } from "./video.mjs";
import { correctionSystem, factsList } from "./appPrompts.mjs";

export const ROLES = ["main", "slide", "story"];
const MAX_UNDO = 10;
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";
const today = () => new Date().toISOString().slice(0, 10);
const rand = () => randomUUID().slice(0, 6);

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg: ${err.slice(-400)}`))));
  });
}

function mediaInfo(file) {
  const r = spawnSync(FFPROBE, ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("That file couldn't be read as a picture or video.");
  const j = JSON.parse(r.stdout);
  const v = (j.streams || []).find((s) => s.codec_type === "video") || {};
  return { width: v.width || 0, height: v.height || 0, duration: Number(j.format?.duration || 0) };
}

function sniff(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: "image", ext: "jpg" };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: "image", ext: "png" };
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return { kind: "image", ext: "webp" };
  if (buf.subarray(4, 8).toString() === "ftyp") return { kind: "video", ext: "mp4" };
  if (buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { kind: "video", ext: "webm" };
  return null;
}

function imageFormat(w, h) {
  const r = w / h;
  if (r < 0.66) return "story";
  if (r < 0.9) return "portrait";
  if (r < 1.1) return "square";
  return r > 1.6 && r < 1.85 ? "thumb" : "landscape";
}
const videoFormat = (w, h) => (w / h < 0.8 ? "9:16" : w / h > 1.25 ? "16:9" : "1:1");

function assertEditable(post) {
  if (["publishing", "posted"].includes(post.status)) throw new Error(`This post is ${post.status}; its files can't change any more.`);
}

function findEntry(post, assetId) {
  const i = (post.assets || []).findIndex((a) => a.id === assetId);
  if (i < 0) throw new Error("That file isn't in this post any more. Reopen the post.");
  return i;
}

async function assetDocs(ids) {
  const docs = await (await col("assets")).find({ _id: { $in: ids } }).toArray();
  return new Map(docs.map((d) => [d._id, d]));
}

const specTexts = (spec) => (!spec ? [] : spec.storyboard ? textsOf({ scenes: spec.storyboard.scenes || [] }) : textsOf(spec.data || {}));

// The words drawn on the post: drop what only the removed renders said, add the new ones.
async function nextOnImageText(post, nextAssets, { removed = [], added = [] } = {}) {
  const docs = await assetDocs(nextAssets.map((a) => a.id));
  const keep = new Set(nextAssets.flatMap((a) => specTexts(docs.get(a.id)?.extra?.spec)));
  const drop = new Set(removed.flatMap(specTexts).filter((t) => !keep.has(t)));
  const out = (post.onImageText || []).filter((t) => !drop.has(t));
  for (const t of added.flatMap(specTexts)) if (!out.includes(t)) out.push(t);
  return out;
}

async function save(postId, patch, event, by = "you") {
  await updatePost(postId, patch, { by, event });
  await checkPost(postId);
  return getPost(postId);
}

// What the review page needs to know about each file in a post.
export async function assetInfo(post) {
  const docs = await assetDocs((post.assets || []).map((a) => a.id));
  return Object.fromEntries(
    (post.assets || []).map((a) => {
      const d = docs.get(a.id);
      return [a.id, { hasSpec: !!d?.extra?.spec, kind: d?.kind || (/\.(mp4|webm|mov)$/i.test(a.id) ? "video" : "image"), source: d?.source || "file", external: !!(a.external || d?.extra?.external), aiEdited: !!(a.aiEdited || d?.extra?.aiEdited), canUndo: !!a.previous?.length }];
    }),
  );
}

export async function removePostAsset(postId, assetId) {
  const post = await getPost(postId);
  assertEditable(post);
  const i = findEntry(post, assetId);
  const next = post.assets.filter((_, k) => k !== i);
  const removedDoc = (await assetDocs([assetId])).get(assetId);
  const onImageText = await nextOnImageText(post, next, { removed: [removedDoc?.extra?.spec] });
  return save(postId, { assets: next, onImageText }, `removed ${path.basename(assetId)}`);
}

export async function movePostAsset(postId, assetId, delta) {
  const post = await getPost(postId);
  assertEditable(post);
  const i = findEntry(post, assetId);
  const j = Math.max(0, Math.min(post.assets.length - 1, i + Math.sign(Number(delta) || 0)));
  if (i === j) return post;
  const next = [...post.assets];
  [next[i], next[j]] = [next[j], next[i]];
  return save(postId, { assets: next }, "reordered files");
}

export async function setPostAssetRole(postId, assetId, role) {
  if (!ROLES.includes(role)) throw new Error(`Role must be ${ROLES.join(", ")}.`);
  const post = await getPost(postId);
  assertEditable(post);
  const i = findEntry(post, assetId);
  // One main picture at most; a second "main" turns the old one into a slide.
  const next = post.assets.map((a, k) => (k === i ? { ...a, role } : role === "main" && a.role === "main" ? { ...a, role: "slide" } : a));
  const slides = next.filter((a) => a.role === "slide").length;
  const kind = post.kind === "video" ? "video" : slides > 1 ? "carousel" : "image";
  return save(postId, { assets: next, kind }, `role → ${role}`);
}

export async function undoPostAsset(postId, assetId) {
  const post = await getPost(postId);
  assertEditable(post);
  const i = findEntry(post, assetId);
  const cur = post.assets[i];
  if (!cur.previous?.length) throw new Error("Nothing to undo for this file.");
  const prev = cur.previous.at(-1);
  const restored = { ...prev, previous: cur.previous.slice(0, -1) };
  const next = post.assets.map((a, k) => (k === i ? restored : a));
  const docs = await assetDocs([cur.id, prev.id]);
  const onImageText = await nextOnImageText(post, next, { removed: [docs.get(cur.id)?.extra?.spec], added: [docs.get(prev.id)?.extra?.spec] });
  return save(postId, { assets: next, onImageText }, `undid change to ${path.basename(prev.id)}`);
}

// ── Your own picture / video ────────────────────────────────────────────────
// The upload is re-encoded with all metadata dropped (phone files carry GPS).
export async function addUploadedAsset(postId, { file, filename = "upload", role = "auto" }) {
  const post = await getPost(postId);
  assertEditable(post);
  const head = readFileSync(file).subarray(0, 16);
  const type = sniff(head);
  if (!type) throw new Error("Only JPEG, PNG or WebP pictures, or MP4/MOV/WebM videos.");
  const hasVideo = (post.assets || []).some((a) => /\.mp4$/i.test(a.id));
  const hasImage = (post.assets || []).some((a) => !/\.mp4$/i.test(a.id));
  if (type.kind === "video" && hasImage) throw new Error("This post has pictures. Remove them first, or put the video in its own post.");
  if (type.kind === "image" && hasVideo) throw new Error("This is a video post. Remove the video first, or put the picture in its own post.");

  const dir = path.join(paths.library, "uploads", today());
  mkdirSync(dir, { recursive: true });
  const base = `${slugify(filename.replace(/\.[^.]+$/, ""))}-${rand()}`;
  let out;
  let jpeg = null;
  if (type.kind === "image") {
    const keepPng = type.ext !== "jpg";
    out = path.join(dir, `${base}.${keepPng ? "png" : "jpg"}`);
    await ffmpeg(["-i", file, "-map_metadata", "-1", "-vf", "scale='min(4000,iw)':-2", ...(keepPng ? [] : ["-q:v", "2"]), out]);
    if (keepPng) {
      // Instagram takes JPEG only: a twin next to the PNG, like renders have.
      jpeg = out.replace(/\.png$/, ".jpg");
      await ffmpeg(["-i", out, "-vf", "format=yuv420p", "-q:v", "2", jpeg]);
    }
  } else {
    out = path.join(dir, `${base}.mp4`);
    await ffmpeg(["-i", file, "-map_metadata", "-1", "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-vf", "scale='trunc(min(1920,iw)/2)*2':-2", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out]);
  }
  const info = mediaInfo(out);
  const format = type.kind === "video" ? videoFormat(info.width, info.height) : imageFormat(info.width, info.height);
  let cover = null;
  if (type.kind === "video") {
    cover = out.replace(/\.mp4$/, "-cover.jpg");
    await ffmpeg(["-ss", Math.min(1.2, info.duration / 2).toFixed(2), "-i", out, "-frames:v", "1", "-q:v", "3", cover]).catch(() => (cover = null));
  }
  const id = relLibrary(out);
  await addAsset(id, { source: "upload", scene: post.id, title: filename, extra: { external: true, format, width: info.width, height: info.height, uploadedFor: post.id } });
  if (jpeg) await persist(relLibrary(jpeg));
  if (cover) await persist(relLibrary(cover));

  // Auto role: 9:16 picture → story; otherwise a feed picture. A second feed picture
  // turns the post into a carousel (the first one becomes slide 1).
  let next = [...(post.assets || [])];
  let r = ROLES.includes(role) ? role : null;
  if (!r) {
    if (type.kind === "video") r = "main";
    else if (format === "story") r = "story";
    else if (!next.some((a) => a.role !== "story")) r = "main";
    else r = "slide";
  }
  if (r === "slide") next = next.map((a) => (a.role === "main" ? { ...a, role: "slide" } : a));
  if (r === "main") next = next.map((a) => (a.role === "main" ? { ...a, role: "slide" } : a));
  next.push({ id, format, lang: "", role: r, external: true, ...(cover ? { cover: relLibrary(cover) } : {}) });
  const slides = next.filter((a) => a.role === "slide").length;
  const kind = type.kind === "video" ? "video" : slides > 1 ? "carousel" : "image";
  return save(postId, { assets: next, kind }, `added your ${type.kind} ${filename}`);
}

// ── ✨ Correct ───────────────────────────────────────────────────────────────
export async function previewImage(abs, kind) {
  mkdirSync(paths.tmp, { recursive: true });
  const out = path.join(paths.tmp, `preview-${rand()}.jpg`);
  try {
    if (kind === "video") {
      const { duration } = mediaInfo(abs);
      await ffmpeg(["-i", abs, "-vf", `fps=${(6 / Math.max(1, duration)).toFixed(4)},scale=360:-2,tile=3x2`, "-frames:v", "1", "-q:v", "4", out]);
    } else {
      await ffmpeg(["-i", abs, "-vf", "scale='min(1080,iw)':-2,format=yuv420p", "-q:v", "4", out]);
    }
    return { mime: "image/jpeg", data: readFileSync(out).toString("base64") };
  } finally {
    rmSync(out, { force: true });
  }
}

const REEL_SCENES = `Reel storyboard: { format, lang, mood, scenes: [...], voiceover?, music? }. Scene types:
title {headline, sub, emoji, baba, duration}; text {headline, sub, emoji};
screen {asset (screen id), caption, motion zoom|pan|none, frame phone|tablet|browser, sticker {person, style cartoon|photo}};
person {people [{person, style}], caption, lines [{en, ml, at?}]}; clip {asset (video id), caption, clipStart, duration, fullBleed (false = inside a device), frame phone|browser, presenter "ai", useAudio};
hands {headline, sub, steps [{down [fingers 1-10: left pinky 1 … left thumb 5, right thumb 6 … right pinky 10], text, say}], numbers, split, splitLabels [left, right]} (finger tricks: with one finger down, bubbles count the fingers on each side, e.g. the 9 times table);
board {headline, sub, lines [{text, say}]} (a written method or memory hook, one line per step; earlier lines stay);
ugc {asset (creator video id), screen (app screen or recording id), layout pip|split|full, hook, hookSeconds, lines [{text, at}], label, clipStart, screenStart, duration} (a real person talking; never change what they say or the disclosure label);
endcard {headline, cta, disclaimer}. Durations in seconds (3 s per screen; keep reels 12-30 s, smart tricks up to 40 s).
Narration: any scene (and each hands step / board line) may have "say": a short spoken line (≤ 15 words, matching the screen) that the Studio voices and times the scene to; keep the say lines when you change a scene.`;

function agentSystem() {
  if (!has("exams")) return correctionSystem();
  return `You are the correction agent in SkillStar Studio, which makes social media posts for SkillStar (a learning app for Indian children, LKG to Class 12, with Baba the AI tutor). Posts talk to PARENTS, never to children.
You fix ONE poster or reel that was rendered from an HTML template. You never draw: you change the template INPUT (JSON) and the Studio renders it again and shows you the result.
Rules:
- Change only what the owner asked for. Keep every other field exactly as it is (same template unless asked, same screen ids, same people, same mood).
- Text fields are a string or {en, ml}. When you change wording in a field that has both, change both so they say the same thing: natural Malayalam (not word-for-word), exam acronyms like MSAT stay in Latin letters, Baba is written ബബ (never ബാബ). Headline ≤ 8 words, sub line ≤ 18 words, bullets 2-4 words.
- Only claims from the facts given. No urgency or countdowns, no promises of marks/ranks/results, no "best"/"No. 1", never say SkillStar is official or endorsed by an exam body, "free" only as joining free with welcome credits, credits never in rupees, no competitors' brands.
- Screens and video clips only by ids from the list given; people only from the list given (the owner's own family, first names only; never a child's school, home or location, never invented results).
- If the request can't be done with the template inputs (for example a different font), do the closest thing the inputs allow and say so in the summary. If it's impossible or against the rules, answer "cannot".
Reply with ONLY one JSON object, one of:
{"action": "render", "input": <new input>, "summary": "<what you changed, one short sentence>"}
{"action": "done", "summary": "<why it now matches the request>"}
{"action": "cannot", "reason": "<short reason for the owner>"}
For a poster, input = {"template": "...", "data": {...}}. For a reel, input = {"storyboard": {...}}. Size and language stay as they are.`;
}

export async function agentContext(isVideo) {
  const [claims, exams, people, screens] = await Promise.all([loadClaims(), liveExamNames(), peopleSummary(), listAssets({ latestOnly: true, limit: 400 })]);
  const shots = screens.filter((a) => (a.source === "web" || a.source === "app" || a.source === "phone" || (isVideo && a.kind === "video")) && a.kind !== "audio");
  return [
    isVideo
      ? REEL_SCENES
      : `Poster templates:\n${Object.entries(postersFor())
          .map(([k, v]) => `- ${k}: ${v.description} Fields: ${v.fields.join(", ")}`)
          .join("\n")}`,
    `Moods (colour themes): ${moodNames().join(", ")}`,
    `Screens you may use (id: what it shows):\n${shots.map((a) => `- ${a.id}: ${a.title}${a.kind === "video" ? " (video)" : ""}`).join("\n")}`,
    `People (id: name, role, photos/cartoons): ${people.map((p) => `${p.id}: ${p.name}, ${p.role}, ${p.photos}/${p.cartoons}`).join("; ") || "none"}`,
    ...(brand.art.length ? [`Art (id: what it shows): ${brand.art.map((a) => `${a.id}: ${a.label}`).join(", ")}`] : []),
    ...(has("exams") ? [`Exams that may be promoted: ${exams.join(", ")}`] : []),
    !has("exams") ? `Facts you may use:\n${factsList()}` : `Facts you may use: ${claims.description} Baba: ${claims.babaPoints.join(" ")} For parents: ${claims.parentPoints.map((p) => `${p.title}: ${p.text}`).join(" ")} Brand: ${brand.name}, ${brand.tagline.en}.`,
  ].join("\n\n");
}

async function renderFrom(input, spec, log) {
  const base = String(spec.name || spec.template || "reel").replace(/-fix-[a-z0-9]+$/i, "");
  if (spec.storyboard) {
    if (!input.storyboard?.scenes?.length) throw new Error("The new input has no storyboard scenes.");
    const storyboard = { ...input.storyboard, format: spec.storyboard.format || input.storyboard.format };
    log("  rendering the reel (this takes a minute or two)…");
    const r = await renderVideo({ storyboard, name: `${base}-fix-${rand()}` });
    return { id: r.id, cover: r.cover, spec: { storyboard, name: base } };
  }
  if (!input.template || !postersFor()[input.template]) throw new Error(`Unknown template ${input.template}.`);
  log("  rendering the poster…");
  const outDir = path.join(paths.renders, `${today()}-${slugify(base)}-fix-${rand()}`);
  const r = await renderPoster({ template: input.template, data: input.data || {}, formats: [spec.format], langs: [spec.lang], name: base, outDir });
  return { id: r.files[0].id, jpeg: r.files[0].jpeg, missing: r.files[0].missingImages, spec: { template: input.template, data: input.data || {}, format: spec.format, lang: spec.lang, name: base } };
}

async function rerender(post, entry, doc, instruction, log, ask = askVisionJson) {
  const spec = doc.extra.spec;
  const isVideo = !!spec.storyboard;
  const provider = settings.ai.edit.provider;
  if (ask === askVisionJson && (!provider || provider === "none")) throw new Error("Choose a correction agent in Settings → AI: editing first.");
  const rounds = Math.max(1, Math.min(4, Number(settings.ai.edit.rounds || 3)));
  const context = await agentContext(isVideo);
  const system = agentSystem();
  const sizeLine = isVideo ? `Reel, ${spec.storyboard.format || "9:16"}, language ${spec.storyboard.lang || "en"}.` : `Poster, ${spec.format} ${FORMATS[spec.format]?.width}×${FORMATS[spec.format]?.height}, language ${spec.lang} ("both" = Malayalam headline with English under it).`;
  log(`✨ Agent: ${provider} · ${editModel(provider)} · up to ${rounds} round(s)`);

  let current = isVideo ? { storyboard: spec.storyboard } : { template: spec.template, data: spec.data };
  let image = await previewImage(await ensureLocal(entry.id), isVideo ? "video" : "image");
  let made = null;
  let lastError = "";
  let summary = "";
  for (let round = 1; round <= rounds; round += 1) {
    const review = round > 1 && made;
    const text = [
      `The owner's instruction: """${instruction}"""`,
      sizeLine,
      review
        ? `The picture is the render of your last input${isVideo ? " (6 frames from the reel)" : ""}. Check it against the instruction: everything asked for done, nothing cut off or overlapping, text readable, Malayalam correct. If it's right, answer "done". If not, answer "render" with a fixed input.`
        : `The picture is the current ${isVideo ? "reel (6 frames)" : "poster"}. Change the input to do what the owner asked.`,
      lastError ? `Your last input failed to render: ${lastError}. Fix that.` : "",
      `Current input:\n${JSON.stringify(current, null, 1)}`,
      context,
    ].filter(Boolean).join("\n\n");
    log(`  round ${round}: asking the agent…`);
    const reply = await ask({ provider, system, text, images: [image] });
    if (reply.action === "done") {
      log(`  ✓ agent: ${reply.summary || "done"}`);
      if (made) break;
      throw new Error(`The agent thinks nothing needs changing: ${reply.summary || ""}`);
    }
    if (reply.action === "cannot") {
      if (made) {
        log(`  agent stopped: ${reply.reason}`);
        break;
      }
      throw new Error(`The agent can't do this: ${reply.reason || "no reason given"}`);
    }
    if (reply.action !== "render" || !reply.input) throw new Error("The agent's answer didn't include a new input.");
    log(`  agent: ${reply.summary || "changed the input"}`);
    try {
      const r = await renderFrom(reply.input, spec, log);
      if (r.missing?.length) log(`  ⚠ ${r.missing.length} picture(s) didn't load: ${r.missing.join(", ")}`);
      made = r;
      summary = reply.summary || summary;
      current = isVideo ? { storyboard: r.spec.storyboard } : { template: r.spec.template, data: r.spec.data };
      image = await previewImage(await ensureLocal(r.id), isVideo ? "video" : "image");
      lastError = "";
    } catch (err) {
      lastError = err.message;
      log(`  ✗ render failed: ${err.message}`);
    }
  }
  if (!made) throw new Error(lastError || "The agent didn't produce a new version.");
  return { made, summary, oldSpec: spec };
}

async function pictureEdit(post, entry, doc, instruction, log) {
  if (!settings.ai.edit.pictureProvider || settings.ai.edit.pictureProvider === "none") throw new Error("Choose a picture editor in Settings → AI: editing first.");
  if (/\.(mp4|webm|mov)$/i.test(entry.id)) throw new Error("The picture editor works on pictures only. Use the correction agent for reels.");
  const abs = await ensureLocal(entry.id);
  const { width, height } = mediaInfo(abs);
  log(`🖌️ Picture editor: ${settings.ai.edit.pictureProvider}${settings.ai.edit.pictureModel ? ` · ${settings.ai.edit.pictureModel}` : ""}`);
  log("  sending the picture…");
  const res = await editPicture(readFileSync(abs), { mime: /\.png$/i.test(abs) ? "image/png" : "image/jpeg", instruction });
  const dir = path.join(paths.renders, `${today()}-${slugify(path.basename(entry.id).replace(/\.[^.]+$/, ""))}-pic-${rand()}`);
  mkdirSync(dir, { recursive: true });
  const raw = path.join(paths.tmp, `edit-${rand()}.png`);
  mkdirSync(paths.tmp, { recursive: true });
  writeFileSync(raw, res.buffer);
  const out = path.join(dir, `${path.basename(entry.id).replace(/\.[^.]+$/, "")}.png`);
  const jpeg = out.replace(/\.png$/, ".jpg");
  try {
    // Back to the original size: the AI returns its own sizes (e.g. 1024×1536).
    await ffmpeg(["-i", raw, "-map_metadata", "-1", "-vf", `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`, out]);
    await ffmpeg(["-i", out, "-vf", "format=yuv420p", "-q:v", "2", jpeg]);
  } finally {
    rmSync(raw, { force: true });
  }
  const id = relLibrary(out);
  await addAsset(id, { source: "edit", scene: post.id, title: `${path.basename(entry.id)} (AI-edited)`, extra: { aiEdited: true, editedFrom: entry.id, editedBy: res.source, instruction } });
  await persist(relLibrary(jpeg));
  log(`  ✓ edited by ${res.source}`);
  return { made: { id, jpeg: relLibrary(jpeg), aiEdited: true }, summary: `Picture edited: ${instruction.slice(0, 80)}`, oldSpec: doc?.extra?.spec };
}

export async function correctPostAsset(postId, assetId, { instruction, mode = "auto", log = () => {}, ask } = {}) {
  if (!instruction?.trim()) throw new Error("Say what to change.");
  if (instruction.length > 2000) throw new Error("Keep the instruction under 2000 characters.");
  const post = await getPost(postId);
  assertEditable(post);
  const entry = post.assets[findEntry(post, assetId)];
  const doc = (await assetDocs([assetId])).get(assetId);
  const useRender = mode === "rerender" || (mode === "auto" && doc?.extra?.spec);
  if (useRender && !doc?.extra?.spec) throw new Error("This file wasn't made by a Studio template, so it can't be re-rendered. Use “Edit the picture” instead.");
  const { made, summary, oldSpec } = useRender ? await rerender(post, entry, doc, instruction.trim(), log, ask) : await pictureEdit(post, entry, doc, instruction.trim(), log);

  // Swap the file in place (the post may have changed while the agent worked).
  const fresh = await getPost(postId);
  assertEditable(fresh);
  const i = findEntry(fresh, assetId);
  const old = fresh.assets[i];
  const { previous = [], ...oldClean } = old;
  const replaced = { ...oldClean, id: made.id, previous: [...previous, oldClean].slice(-MAX_UNDO), corrected: summary };
  delete replaced.aiEdited;
  if (made.cover) replaced.cover = made.cover;
  if (made.aiEdited) replaced.aiEdited = true;
  const next = fresh.assets.map((a, k) => (k === i ? replaced : a));
  const onImageText = made.spec ? await nextOnImageText(fresh, next, { removed: [oldSpec], added: [made.spec] }) : fresh.onImageText;
  const saved = await save(postId, { assets: next, onImageText }, `✨ corrected ${path.basename(assetId)}: ${summary}`.slice(0, 300), useRender ? `agent (${settings.ai.edit.provider})` : `picture editor (${settings.ai.edit.pictureProvider})`);
  log(saved.checks?.ok === false ? "⚠ The copy check found problems: see the post." : "✓ Saved to the draft and re-checked.");
  return { asset: made.id, summary, checks: saved.checks };
}
