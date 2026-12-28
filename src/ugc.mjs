// 🎬 UGC videos: a real person talking about the app, filmed on a phone or webcam. The Studio writes
// the script, shows it on a teleprompter, then cuts the video: hook on screen, subtitles, the app
// beside the speaker, end card, one version per hook. What it never does: invent a customer or a
// testimonial, use a face without recorded consent, or hide that a video was paid for or made by AI.
import { randomBytes } from "node:crypto";

import { aboutApp, factsList } from "./appPrompts.mjs";
import { brand } from "./brand.mjs";
import { DISCLOSURES } from "./captions.mjs";
import { col } from "./db.mjs";
import { resolveAsset } from "./library.mjs";
import { askVisionJson, BadReply, makerProvider } from "./llm.mjs";
import { createPost } from "./queue.mjs";
import { checkCopy } from "./rules.mjs";
import { nextFreeDay } from "./searchGaps.mjs";
import { checkPost, textsOf } from "./studio.mjs";
import { renderVideo } from "./video.mjs";

// Who is on camera. `firstPerson`: may the script say "I use it"?
export const RELATIONS = {
  team: { label: "Me or our team", firstPerson: "They work on the app: they may say \"we made\" or \"I built\", never pretend to be a customer." },
  paid: { label: "A creator we pay", firstPerson: "They may describe trying the app only in words they agree are true; mark every such line with [creator confirms].", needsConsent: true },
  gifted: { label: "A creator with free access", firstPerson: "They may describe trying the app only in words they agree are true; mark every such line with [creator confirms].", needsConsent: true },
  ai: { label: "An AI presenter", firstPerson: "An AI can't have used the app: no \"I\", no \"my family\", no experience claims. It explains what the app does.", ai: true },
  voice: { label: "No face: voice and screens", firstPerson: "A narrator describes the app; no personal experience claims." },
};
export const CONSENT_TEXT = "This person is an adult, saw the script, and agreed in writing that we may use their face and voice in this app's marketing. I keep that agreement.";
export const LAYOUTS = ["pip", "split", "full"];

const HOOK_STYLES = "a question people argue about; a small problem everyone knows; a surprising but true fact; \"3 things…\"; showing the result first; a gentle disagreement with a common belief";

const system = ({ count, seconds, relation }) => `You write ${count} short vertical video scripts (UGC style: one person, plain talk, no ad voice) for ${brand.name}.
${aboutApp()}
On camera: ${RELATIONS[relation].label}. ${RELATIONS[relation].firstPerson}
Rules:
- About ${seconds} seconds: ${Math.round(seconds * 2.3)} spoken words at most. 4 to 7 lines, each ≤ 14 words, each a natural breath.
- Give 3 different hooks (≤ 9 words each, first 3 seconds), using different styles: ${HOOK_STYLES}.
- Only claims from these facts:
${factsList()}
- Never invent a customer, a review, a number or a result. No urgency, no guarantees, no "best" or "No. 1", no competitor names.
- shots: for each line, what the camera or the phone screen shows (≤ 12 words).
- caption: 25-60 words with one action. hashtags: 3-5 words without #.
Reply with ONLY one JSON object: {"scripts": [{"title": "...", "hooks": ["...", "...", "..."], "lines": ["...", "..."], "shots": ["...", "..."], "caption": "...", "hashtags": ["..."]}]}`;

const cleanLine = (l) => String(l || "").replace(/\[creator confirms\]/gi, "").replace(/\s+/g, " ").trim();
const out = ({ _id, ...d }) => ({ id: _id, ...d });

/** Job: writes scripts and saves them. */
export async function writeScripts({ idea, count = 2, seconds = 20, relation = "team", log = () => {}, ask = askVisionJson, provider = makerProvider() } = {}) {
  const topic = String(idea || "").trim().slice(0, 1000);
  if (!topic) throw new Error("What should the video be about?");
  if (!RELATIONS[relation]) throw new Error("Who is on camera?");
  if (ask === askVisionJson && !provider) throw new Error("Choose an AI in Settings → AI: writing, or write the script yourself (➕ Blank script).");
  const n = Math.max(1, Math.min(4, Number(count) || 2));
  const secs = Math.max(10, Math.min(60, Number(seconds) || 20));
  const saved = [];
  let feedback = "";
  for (let call = 0; call < 3 && saved.length < n; call += 1) {
    log(`✍️ writing ${n - saved.length} script(s)…`);
    let reply;
    try {
      reply = await ask({ provider, system: system({ count: n - saved.length, seconds: secs, relation }), text: [`Topic: """${topic}"""`, feedback].filter(Boolean).join("\n\n") });
    } catch (err) {
      if (!(err instanceof BadReply)) throw err;
      feedback = "Reply with ONLY one JSON object.";
      continue;
    }
    const notes = [];
    for (const s of (Array.isArray(reply.scripts) ? reply.scripts : []).slice(0, n - saved.length)) {
      const lines = (Array.isArray(s.lines) ? s.lines : []).map((l) => String(l).trim()).filter(Boolean).slice(0, 10);
      const hooks = (Array.isArray(s.hooks) ? s.hooks : []).map((h) => String(h).trim()).filter(Boolean).slice(0, 5);
      if (!lines.length || !hooks.length) {
        notes.push("Every script needs hooks and lines.");
        continue;
      }
      const bad = await scriptProblems({ hooks, lines, caption: s.caption, relation });
      if (bad.length) notes.push(`"${s.title}": ${bad.join(" ")}`);
      else saved.push(await saveScript({ title: s.title || topic, idea: topic, relation, hooks, lines, shots: (Array.isArray(s.shots) ? s.shots : []).map(String).slice(0, 10), caption: s.caption, hashtags: s.hashtags, seconds: secs }));
    }
    feedback = notes.length ? `Some scripts were refused; replace them. ${notes.join(" ")}` : "";
    if (notes.length) log(`  ✗ ${notes.length} refused by the copy check, asking again`);
  }
  if (!saved.length) throw new Error("The AI couldn't write a script that passes the rules. Say the topic in other words.");
  log(`✓ ${saved.length} script(s) saved.`);
  return saved;
}

const EXPERIENCE = /\b(i|we|my (family|kids?|children|wife|husband|mother|father|friends?))\b[^.?!]{0,40}\b(love[ds]?|use[ds]?|tried|play(ed|s)?|switched|enjoy(ed|s)?|can't stop|recommend)\b/i;

/** Copy rules, plus: nobody who hasn't used the app says they have. */
export async function scriptProblems({ hooks = [], lines = [], caption = "", relation }) {
  const r = await checkCopy({ texts: [...hooks, ...lines.map(cleanLine), caption].filter(Boolean) });
  const bad = r.errors.map((e) => `${e.message}${e.match ? ` ("${e.match}")` : ""}`);
  if (["ai", "voice"].includes(relation)) {
    const m = [...hooks, ...lines].find((l) => EXPERIENCE.test(l));
    if (m) bad.push(`“${m}” is a personal experience, and nobody real is saying it.`);
  }
  return bad;
}

export async function saveScript(input) {
  const c = await col("ugc");
  const id = input.id || `u-${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
  const old = input.id ? await c.findOne({ _id: input.id }) : null;
  if (input.id && !old) throw new Error("That script isn't there any more.");
  const text = (v, max) => String(v ?? "").trim().slice(0, max);
  const list = (v, max, len) => (Array.isArray(v) ? v : []).map((x) => text(x, len)).filter(Boolean).slice(0, max);
  const doc = {
    ...(old || { createdAt: new Date(), clip: null, renders: [] }),
    _id: id,
    title: text(input.title ?? old?.title, 90) || "Untitled video",
    idea: text(input.idea ?? old?.idea, 1000),
    relation: RELATIONS[input.relation] ? input.relation : old?.relation || "team",
    hooks: input.hooks ? list(input.hooks, 5, 90) : old?.hooks || [],
    lines: input.lines ? list(input.lines, 12, 160) : old?.lines || [],
    shots: input.shots ? list(input.shots, 12, 160) : old?.shots || [],
    caption: text(input.caption ?? old?.caption, 1500),
    hashtags: input.hashtags ? list(input.hashtags, 6, 40).map((h) => h.replace(/^#/, "")) : old?.hashtags || [],
    seconds: Number(input.seconds ?? old?.seconds) || 20,
    creator: text(input.creator ?? old?.creator, 60),
    consent: input.consent === undefined ? old?.consent || null : input.consent ? old?.consent || { at: new Date(), text: CONSENT_TEXT } : null,
    clip: input.clip === undefined ? old?.clip ?? null : input.clip || null,
    clipStart: Number(input.clipStart ?? old?.clipStart) || 0,
    screen: input.screen === undefined ? old?.screen ?? null : input.screen || null,
    layout: LAYOUTS.includes(input.layout) ? input.layout : old?.layout || "pip",
    lineTimes: Array.isArray(input.lineTimes) ? input.lineTimes.map(Number).filter((n) => n >= 0) : old?.lineTimes || [],
    updatedAt: new Date(),
  };
  await c.replaceOne({ _id: id }, doc, { upsert: true });
  return out(doc);
}

export const listScripts = async () => (await (await col("ugc")).find({}).sort({ updatedAt: -1 }).limit(60).toArray()).map(out);
export async function getScript(id) {
  const d = await (await col("ugc")).findOne({ _id: String(id) });
  if (!d) throw new Error("That script isn't there any more.");
  return out(d);
}
export async function deleteScript(id) {
  await (await col("ugc")).deleteOne({ _id: String(id) });
}

/** When each subtitle shows: by the tapped times if given, else by how long each line takes to say. */
export function subtitleTimes(lines, seconds, tapped = []) {
  if (tapped.length === lines.length && tapped.every((t, i) => t < seconds && (i === 0 || t > tapped[i - 1]))) return tapped;
  const words = lines.map((l) => Math.max(2, l.split(/\s+/).length));
  const total = words.reduce((a, b) => a + b, 0);
  let t = 0;
  return words.map((w) => {
    const at = t;
    t += (w / total) * seconds;
    return Number(at.toFixed(2));
  });
}

/** The storyboard for one hook. Pure, so tests can look at it without rendering. */
export function ugcStoryboard(s, { hook, seconds, format = "9:16" }) {
  const label = s.relation === "paid" || s.relation === "gifted" ? "Ad" : "";
  const lines = s.lines.map(cleanLine);
  if (s.relation === "voice") {
    const per = lines.length ? lines : [hook];
    return {
      format,
      lang: "en",
      scenes: [
        { type: "title", headline: hook, say: hook, duration: 2 },
        ...per.map((l, i) => (s.screen ? { type: s.screenIsVideo ? "clip" : "screen", asset: s.screen, ...(s.screenIsVideo ? { fullBleed: false, frame: "phone", useAudio: false, clipStart: i * 3 } : {}), caption: l, say: l, duration: 3 } : { type: "text", headline: l, say: l, duration: 3 })),
        { type: "endcard", duration: 3 },
      ],
    };
  }
  const len = Math.min(60, Math.max(1, seconds - s.clipStart));
  const at = subtitleTimes(lines, len, s.lineTimes);
  return {
    format,
    lang: "en",
    music: "warm",
    musicVolume: 0.08,
    scenes: [
      { type: "ugc", asset: s.clip, ...(s.screen && s.layout !== "full" ? { screen: s.screen } : {}), layout: s.layout, hook, hookSeconds: 3, lines: lines.map((text, i) => ({ text, at: at[i] })), clipStart: s.clipStart, duration: Number(len.toFixed(2)), ...(label ? { label } : {}), ...(s.relation === "ai" ? { presenter: "ai" } : {}) },
      { type: "endcard", duration: 3 },
    ],
  };
}

/** Job: one reel per chosen hook, each a draft post on its own free day. */
export async function renderUgc(id, { hooks, platforms = ["instagram", "facebook", "youtube"], log = () => {}, by = "owner" } = {}) {
  const s = await getScript(id);
  const who = RELATIONS[s.relation];
  if (s.relation !== "voice" && !s.clip) throw new Error("Add the video first: film it with the teleprompter or choose a file.");
  if (who.needsConsent && !s.consent) throw new Error("Tick the creator's consent first. Without it their face can't be used.");
  if (!s.hooks.length) throw new Error("Write at least one hook.");
  const bad = await scriptProblems(s);
  if (bad.length) throw new Error(`Fix the script first: ${bad.join(" ")}`);
  const pick = (hooks?.length ? hooks.map(Number) : [0]).filter((i) => s.hooks[i]).slice(0, 5);
  let seconds = s.seconds;
  if (s.clip) {
    const a = await resolveAsset(s.clip);
    const { probe } = await import("./video.mjs");
    seconds = probe(a.abs).duration;
  }
  if (s.screen) s.screenIsVideo = (await resolveAsset(s.screen)).isVideo;
  const made = [];
  for (const i of pick) {
    log(`🎬 hook ${i + 1}: “${s.hooks[i]}”`);
    const storyboard = ugcStoryboard(s, { hook: s.hooks[i], seconds });
    const r = await renderVideo({ storyboard, name: `ugc-${s.title}-${i + 1}` });
    if (r.narration?.skipped) log(`  ${r.narration.skipped}`);
    const post = await createPost({
      title: `${s.title} (hook ${i + 1})`.slice(0, 80),
      theme: "ugc",
      brief: `UGC video, hook ${i + 1}: ${s.hooks[i]}`,
      date: await nextFreeDay(),
      platforms,
      kind: "video",
      assets: [{ id: r.id, format: "9:16", lang: "en", role: "main", ...(r.cover ? { cover: r.cover } : {}) }],
      captions: { default: { en: s.caption || `${s.hooks[i]}\n\n${s.lines.slice(0, 2).map(cleanLine).join(" ")}` }, youtube: { title: s.hooks[i].slice(0, 90) } },
      hashtags: s.hashtags,
      onImageText: textsOf(storyboard),
      aiVoice: r.aiVoice,
      aiPresenter: !!who.ai,
      disclosure: DISCLOSURES[s.relation] ? s.relation : null,
      ugcId: s.id,
      status: "draft",
      by,
    });
    await checkPost(post.id);
    made.push({ postId: post.id, hook: i, file: r.id });
    log("  ✓ draft saved");
  }
  await (await col("ugc")).updateOne({ _id: s.id }, { $push: { renders: { $each: made.map((m) => ({ ...m, at: new Date() })), $slice: -30 } } });
  return made;
}
