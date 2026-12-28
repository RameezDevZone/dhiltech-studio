// 🎨 AI posters: one idea → a few finished posters to choose from. The AI writes the template input
// and (optionally) describes a background; the Studio checks the words, has an image AI paint the
// background without any words, and draws the words itself. Nothing becomes a post until "Use this",
// and then it's a draft like any other. Presets (the app's own ready-made posters) need no AI.
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { aboutApp, factsList } from "./appPrompts.mjs";
import { brand, FORMATS, has, moodNames } from "./brand.mjs";
import { paths, relLibrary } from "./config.mjs";
import { col } from "./db.mjs";
import { agentContext } from "./editor.mjs";
import { canMakePictures, makeBackground } from "./imagegen.mjs";
import { addAsset } from "./library.mjs";
import { askVisionJson, BadReply, makerProvider } from "./llm.mjs";
import { renderPoster } from "./poster.mjs";
import { createPost } from "./queue.mjs";
import { checkCopy } from "./rules.mjs";
import { nextFreeDay } from "./searchGaps.mjs";
import { checkPost, textsOf } from "./studio.mjs";
import { postersFor } from "./templates/posters.mjs";

export const NO_WRITER = "Choose an AI in Settings → AI: writing first. Ready-made posters below need no AI.";
const MAX_VARIANTS = 4;

const system = (count, pictures) => `You design ${count} different posters for ${brand.name} from the owner's idea.
${aboutApp()}
You never draw words: you write the INPUT (JSON) for the Studio's templates and the Studio draws it.
Rules:
- Make the ${count} posters really different: another angle, headline and template or mood each time (a benefit, a question, a small story, a tip, one feature).
- Use only templates, fields, art and screen ids from the lists. Headline ≤ 8 words, one supporting line ≤ 18 words, list items ≤ 8 words.
- Only claims from these facts:
${factsList()}
- Never invent numbers, reviews or testimonials. No urgency, no guarantees, no "best" or "No. 1", no competitor names, no links.
${pictures ? `- For a "scene" poster add "background": one or two sentences describing a picture to paint: a subject, a place, the light. No people's faces, no children, no words, no phones with screens. Use it for at least ${Math.max(1, Math.floor(count / 2))} of the posters.` : "- No AI pictures are available: use the app's own art, screens or plain colour."}
- caption: 30-80 words of simple English: a hook, some value, one action. hashtags: 3-5 words without #.
Reply with ONLY one JSON object: {"posters": [{"angle": "<3-6 words>", "template": "...", "data": {...}, "background": "...", "caption": "...", "hashtags": ["..."]}]}`;

function problems(p) {
  if (!postersFor()[p?.template]) return `Unknown template ${p?.template}. Templates: ${Object.keys(postersFor()).join(", ")}.`;
  if (!p.data || typeof p.data !== "object") return "data is missing.";
  if (!String(p.caption || "").trim()) return "caption is missing.";
  return null;
}

/** Writes checked poster inputs. One the AI can't get right in 3 tries is dropped, not shown broken. */
async function writePosters({ idea, count, pictures, ask, provider, images, log }) {
  const context = await agentContext(false);
  const good = [];
  let feedback = "";
  for (let call = 0; call < 3 && good.length < count; call += 1) {
    log(`✍️ writing ${count - good.length} poster(s)…`);
    let reply;
    try {
      reply = await ask({ provider, system: system(count - good.length, pictures), text: [`The owner's idea: """${idea}"""`, `Moods: ${moodNames().join(", ")}`, feedback, context].filter(Boolean).join("\n\n"), images });
    } catch (err) {
      if (!(err instanceof BadReply)) throw err;
      feedback = "Reply with ONLY one JSON object.";
      continue;
    }
    const notes = [];
    for (const p of (Array.isArray(reply.posters) ? reply.posters : []).slice(0, count - good.length)) {
      const shape = problems(p);
      if (shape) {
        notes.push(shape);
        continue;
      }
      const words = await checkCopy({ texts: [...textsOf(p.data), p.caption] });
      if (!words.ok) notes.push(`"${p.angle || p.template}" broke the rules: ${words.errors.map((e) => `${e.message}${e.match ? ` ("${e.match}")` : ""}`).join(" ")}`);
      else good.push(p);
    }
    feedback = notes.length ? `Some of your last posters were refused; replace them. ${notes.join(" ")}` : "";
    if (notes.length) log(`  ✗ ${notes.length} refused by the copy check, asking again`);
  }
  if (!good.length) throw new Error("The AI couldn't write a poster that passes the rules. Say the idea in other words.");
  return good;
}

export async function saveBackground(prompt, { format = "portrait", space } = {}) {
  const { buffer, model } = await makeBackground({ prompt, format, space });
  const dir = path.join(paths.inbox, "backgrounds");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `ai-${Date.now().toString(36)}-${randomBytes(2).toString("hex")}.png`);
  writeFileSync(file, buffer);
  const doc = await addAsset(relLibrary(file), { source: "ai", scene: "ai-background", title: String(prompt).slice(0, 80), extra: { ai: true, model, prompt } });
  return doc._id;
}

/** Job: {id, idea, variants: [...]}. `ask`/`paint` stand in for the AIs in tests. */
export async function makePosters({ idea, count = 3, format = "portrait", useAiPictures = true, reference, log = () => {}, ask, paint = saveBackground, provider = makerProvider() } = {}) {
  const text = String(idea || "").trim().slice(0, 1500);
  if (!text) throw new Error("What is the poster about?");
  if (!FORMATS[format]) throw new Error(`Sizes: ${Object.keys(FORMATS).join(", ")}`);
  if (!ask && !provider) throw new Error(NO_WRITER);
  const n = Math.max(1, Math.min(MAX_VARIANTS, Number(count) || 3));
  const pictures = !!useAiPictures && (canMakePictures() || paint !== saveBackground);
  if (useAiPictures && !pictures) log("No picture maker in Settings → AI: pictures, so these use the app's own art and colours.");
  const written = await writePosters({ idea: text, count: n, pictures, ask: ask || askVisionJson, provider, images: reference ? [reference] : [], log });
  const variants = [];
  for (const [i, p] of written.entries()) {
    log(`🎨 poster ${i + 1}/${written.length}: ${p.angle || p.template}`);
    const data = { ...p.data };
    let ai = false;
    if (pictures && p.template === "scene" && p.background) {
      try {
        data.background = await paint(p.background, { format, space: data.words });
        ai = true;
      } catch (err) {
        log(`  ✗ background: ${err.message}`);
      }
    }
    if (p.template === "scene" && !data.background && !data.art && brand.art.length) data.art = brand.art[0].id;
    try {
      const r = await renderPoster({ template: p.template, data, formats: [format], langs: ["en"], name: `ai-${text.slice(0, 24)}-${i + 1}` });
      variants.push({ n: i, angle: String(p.angle || "").slice(0, 80), template: p.template, data, file: r.files[0].id, aiBackground: ai, caption: String(p.caption).trim(), hashtags: (Array.isArray(p.hashtags) ? p.hashtags : []).map((h) => String(h).replace(/^#/, "")).slice(0, 5), missing: r.files[0].missingImages });
    } catch (err) {
      log(`  ✗ ${err.message}`);
    }
  }
  if (!variants.length) throw new Error("None of the posters could be drawn. Try again.");
  const set = { _id: `ps-${Date.now().toString(36)}`, idea: text, format, variants, createdAt: new Date() };
  await (await col("poster_sets")).insertOne(set);
  log(`✓ ${variants.length} poster(s) ready. Pick one to make it a draft.`);
  return out(set);
}

const out = ({ _id, ...s }) => ({ id: _id, ...s });
export const listSets = async (limit = 12) => (await (await col("poster_sets")).find({}).sort({ createdAt: -1 }).limit(limit).toArray()).map(out);

/** "Use this": the chosen poster in the post sizes, as a draft on the next free day. */
export async function usePoster({ set, n, date, platforms = ["instagram", "facebook"], by = "owner" }) {
  const s = await (await col("poster_sets")).findOne({ _id: String(set) });
  const v = s?.variants.find((x) => x.n === Number(n));
  if (!v) throw new Error("That poster isn't there any more.");
  return draftFrom({ title: v.data.headline?.en || v.data.headline || s.idea, template: v.template, data: v.data, caption: v.caption, hashtags: v.hashtags, aiBackground: v.aiBackground, date, platforms, by });
}

async function draftFrom({ title, template, data, caption, short, hashtags, aiBackground = false, date, platforms, by, theme = "poster" }) {
  const sizes = platforms.every((p) => p === "x" || p === "linkedin") ? ["landscape"] : ["portrait", "story"];
  const formats = sizes.filter((f) => FORMATS[f]);
  const r = await renderPoster({ template, data, formats: formats.length ? formats : ["portrait"], langs: ["en"], name: String(title).slice(0, 40) });
  const post = await createPost({
    title: String(title).slice(0, 80),
    theme,
    brief: `Made in Create → Posters (${template}).`,
    date: date || (await nextFreeDay()),
    platforms,
    kind: "image",
    assets: r.files.map((f) => ({ id: f.id, format: f.format, lang: "en", role: f.format === "story" ? "story" : "main", ...(aiBackground ? { aiBackground: true } : {}) })),
    captions: { default: { en: String(caption || "") }, ...(short ? { x: { en: String(short) } } : {}) },
    hashtags,
    onImageText: textsOf(data),
    status: "draft",
    by,
  });
  await checkPost(post.id);
  return post;
}

// ── Ready-made posters (the app's presets) ───────────────────────────────────
/** Turns the form's text boxes into template data ("lines" = one per line, "facts" = "When: Sat 6 pm"). */
export function presetData(preset, values = {}) {
  const data = { ...preset.data };
  for (const f of preset.fields || []) {
    if (values[f.key] === undefined) continue;
    const raw = String(values[f.key]).slice(0, (f.max || 200) + 20).trim();
    if (!raw) {
      delete data[f.key];
      continue;
    }
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (f.kind === "lines") data[f.key] = lines.slice(0, 5);
    else if (f.kind === "facts") data[f.key] = lines.slice(0, 4).map((l) => ({ title: l.split(":")[0].trim(), text: l.split(":").slice(1).join(":").trim() }));
    else data[f.key] = raw;
  }
  for (const k of ["art", "palette", "mood", "background"]) if (values[k]) data[k] = String(values[k]);
  return data;
}

const presetOf = (id) => {
  const p = brand.presets.find((x) => x.id === id);
  if (!p) throw new Error("That ready-made poster doesn't exist.");
  return p;
};

export async function previewPreset({ preset, values, format = "portrait" }) {
  const p = presetOf(preset);
  const data = presetData(p, values);
  const words = await checkCopy({ texts: textsOf(data) });
  const r = await renderPoster({ template: p.template, data, formats: [format], langs: ["en"], name: `preset-${p.id}` });
  return { file: r.files[0].id, checks: words };
}

export async function usePreset({ preset, values, caption, short, hashtags, date, platforms = ["instagram", "facebook"], by = "owner" }) {
  const p = presetOf(preset);
  const data = presetData(p, values);
  const idea = (p.ideas || [])[0] || {};
  return draftFrom({ title: `${p.name}: ${data.headline || data.number || ""}`, template: p.template, data, caption: caption ?? idea.caption, short: short ?? idea.short, hashtags: hashtags?.length ? hashtags : idea.hashtags || [], date, platforms, by });
}

export const posterOptions = () => ({
  presets: brand.presets,
  art: brand.art.map((a) => ({ id: a.id, label: a.label })),
  moods: moodNames(),
  formats: Object.keys(FORMATS),
  canWrite: !!makerProvider(),
  canPaint: canMakePictures(),
  family: has("family"),
});
