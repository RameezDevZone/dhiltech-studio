// ✨ Plan this day (Calendar, owner's request 2026-11-14; MCP plan_day): the owner picks a day and
// types a prompt; the Studio replans that day: its idea/draft posts are replaced (approved,
// publishing, posted, failed and rejected ones are never touched), its planned/drafted Content
// items go back to planned with the owner's note (published/sent ones stay), and the AI shapes the
// day's slots (+ important days, challenge Mondays, live facts) around the prompt. Ideas only:
// making drafts is the maker's job (job `make-day`).
import { addDays, istKey, istYmd, mondayOf } from "./dates.mjs";
import { listContent, replanItem } from "./content.mjs";
import { askVisionJson, BadReply, makerProvider } from "./llm.mjs";
import { postsForDate, weekEnv } from "./planner.mjs";
import { createPost, deletePost, listPosts, PLATFORMS } from "./queue.mjs";
import { col } from "./db.mjs";
import { postersFor } from "./templates/posters.mjs";
import { has } from "./brand.mjs";
import { GENERIC_DAY_SYSTEM } from "./genericPlan.mjs";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS = ["image", "carousel", "video"];
const REPLACEABLE = ["idea", "draft"];

const SYSTEM = `You plan ONE day of social media posts for SkillStar (a learning app for Indian children, LKG to Class 12, with Baba the AI tutor). Posts speak to PARENTS across India and Indian families in the Gulf, never to children. The owner wrote a note for this day: follow it.
You get the day's planned slots (time, format, platforms, a brief) and live facts. Keep the slots unless the note asks otherwise; rewrite their briefs around the note. You may add at most 2 extra posts.
Rules: facts, credits and dates only from what's given (credits never rupees; no countdowns or urgency; no promised marks, ranks or results; no "best"). Never invent a SkillStar feature. Reels for YouTube talk to parents ("Quiz your child tonight", "Share this with your child"). Challenges: entry is answering only, never likes, follows or shares. Exam strategies are honest methods, never cheating.
Reply with ONLY one JSON object: {"posts": [{"slot": "<slot id, or extra>", "time": "HH:MM", "title": "≤ 80 characters", "brief": "what to make, for the maker", "kind": "image|carousel|video", "template": "<template>", "platforms": ["instagram", ...]}], "content": [{"id": "<content item id>", "note": "what the article / digest should cover"}], "notes": "one line for the owner"}`;

function check(reply, slots) {
  const problems = [];
  const posts = Array.isArray(reply?.posts) ? reply.posts : [];
  if (!posts.length) problems.push("Give at least one post.");
  if (posts.filter((p) => p.slot === "extra").length > 2) problems.push("At most 2 extra posts.");
  for (const p of posts) {
    if (p.slot !== "extra" && !slots.some((s) => s.slot === p.slot)) problems.push(`Unknown slot ${p.slot}.`);
    if (!HHMM.test(String(p.time || ""))) problems.push(`Time ${p.time}: use HH:MM.`);
    if (!KINDS.includes(p.kind)) problems.push(`Kind ${p.kind}: use ${KINDS.join(", ")}.`);
    if (p.template !== "reel" && !postersFor()[p.template]) problems.push(`Template ${p.template} doesn't exist.`);
    if (!Array.isArray(p.platforms) || !p.platforms.length || p.platforms.some((x) => !PLATFORMS.includes(x))) problems.push(`Platforms: ${PLATFORMS.join(", ")}.`);
    if (p.kind !== "video" && p.platforms?.includes("youtube")) problems.push("YouTube takes video posts only.");
    if (!String(p.brief || "").trim() || !String(p.title || "").trim()) problems.push("Every post needs a title and a brief.");
  }
  return problems;
}

/** Replans one day. Returns {date, removed, created, content, notes}. */
export async function planDay({ date, prompt = "", ask = askVisionJson, provider = makerProvider(), langs = "en", by = "studio" } = {}) {
  if (!YMD.test(String(date || ""))) throw new Error("Pick a day (YYYY-MM-DD).");
  if (date < istYmd()) throw new Error("That day is in the past.");
  const note = String(prompt || "").trim().slice(0, 2000);
  const env = await weekEnv(mondayOf(date), { day: date });
  const slots = postsForDate(date, env, { langs }).filter((p) => Date.parse(p.date) > Date.now());
  const content = (await listContent({ from: `${date}T00:00:00+05:30`, to: `${date}T23:59:59+05:30` })).filter((i) => ["planned", "drafted"].includes(i.status));

  // The day's own ideas and drafts make way; anything approved or later stays as it is.
  const existing = (await listPosts()).filter((p) => istKey(p.date).slice(0, 10) === date);
  const removed = [];
  for (const p of existing.filter((x) => REPLACEABLE.includes(x.status))) {
    await deletePost(p.id);
    removed.push({ id: p.id, title: p.title });
  }
  const kept = existing.filter((x) => !REPLACEABLE.includes(x.status));

  let plan = slots.map((s) => ({ ...s, brief: note ? `${s.brief} The owner's note for this day: ${note}` : s.brief }));
  let notes = "";
  const contentNotes = new Map();
  if (note && (ask !== askVisionJson || provider)) {
    const text = [
      `Day: ${date} (${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" })})`,
      `The owner's note: ${note}`,
      `Planned slots:\n${slots.map((s) => `- ${s.slot} at ${s.date.slice(11, 16)}: ${s.kind}, ${s.platforms.join("/")}, “${s.title}”. Brief: ${s.brief}`).join("\n") || "- none"}`,
      kept.length ? `Already approved or posted that day (leave room for them):\n${kept.map((p) => `- ${p.date.slice(11, 16)} ${p.title}`).join("\n")}` : "",
      content.length ? `Content items due that day (SkillStar articles / digest / challenge):\n${content.map((i) => `- ${i.id}: ${i.kind}, ${i.topic}. ${i.brief}`).join("\n")}` : "",
      env.days.length ? `Important days this week: ${env.days.map((d) => `${d.name} (${d.date}): ${d.note}`).join("; ")}` : "",
      env.whatsOn.text ? `What's on at SkillStar: ${env.whatsOn.text}` : "",
      `Templates: ${[...Object.keys(postersFor()), "reel"].join(", ")}`,
    ].filter(Boolean).join("\n\n");
    let feedback = "";
    for (let i = 0; i < 3; i += 1) {
      let reply;
      try {
        reply = await ask({ provider, system: has("content") ? SYSTEM : GENERIC_DAY_SYSTEM(), text: [text, feedback].filter(Boolean).join("\n\n") });
      } catch (err) {
        if (!(err instanceof BadReply)) throw err;
        feedback = "Reply with ONLY one JSON object.";
        continue;
      }
      const problems = check(reply, slots);
      if (problems.length) {
        feedback = `Your last answer was refused: ${problems.join(" ")}`;
        continue;
      }
      plan = reply.posts.map((p) => {
        const base = slots.find((s) => s.slot === p.slot);
        return {
          ...(base || { theme: "plan-day", slot: null, contentId: null, examNamed: null, lang: langs, captionLang: langs, status: "idea", by: "planner" }),
          title: String(p.title).slice(0, 90),
          brief: `${String(p.brief).trim()} Template: ${p.template}.`,
          date: `${date}T${p.time}:00+05:30`,
          kind: p.kind,
          platforms: p.platforms,
        };
      });
      for (const c of Array.isArray(reply.content) ? reply.content : []) if (content.some((i) => i.id === c.id)) contentNotes.set(c.id, String(c.note || "").slice(0, 1000));
      notes = String(reply.notes || "").slice(0, 300);
      break;
    }
    if (!notes && feedback) notes = `The AI's plan was refused (${feedback.slice(0, 160)}); the day keeps its usual slots with your note.`;
  }

  const created = [];
  for (const input of plan) {
    if (Date.parse(input.date) <= Date.now()) continue;
    if (kept.some((p) => istKey(p.date) === istKey(input.date))) continue;
    created.push(await createPost({ ...input, by }));
  }
  const replanned = [];
  for (const i of content) {
    const r = await replanItem(i.id, { by });
    if (!r) continue;
    const ownerNote = [note, contentNotes.get(i.id)].filter(Boolean).join(" ");
    if (ownerNote) await (await col("content")).updateOne({ _id: i.id }, { $set: { ownerNote } });
    replanned.push(i.id);
  }
  return { date, removed, kept: kept.map((p) => ({ id: p.id, title: p.title, status: p.status })), created: created.map((p) => ({ id: p.id, date: p.date, title: p.title, brief: p.brief })), content: replanned, notes, nextDay: addDays(date, 1) };
}
