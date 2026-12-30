// ✨ Make this week (the Calendar button): plan_week's idea slots become drafts
// without Claude Code. For each idea, in date order, the agent (Settings → AI:
// editing, else AI: writing) writes the template input and captions from the slot's
// brief; the Studio checks the words against the rules, renders them with its own
// templates, and the agent looks at the render and fixes it if needed. The post is
// saved as a draft: nothing is approved or published here, the owner reviews each one.
import { settings } from "./config.mjs";
import { agentContext, previewImage } from "./editor.mjs";
import { askVisionJson, BadReply, editModel, makerProvider } from "./llm.mjs";
import { planWeek } from "./planner.mjs";
import { planDay } from "./planDay.mjs";
import { draftItem, getItem, listContent } from "./content.mjs";
import { upcomingDays } from "./importantDays.mjs";
import { CONNECT_HELP, connected } from "./skillstar.mjs";
import { renderPoster, slugify } from "./poster.mjs";
import { getPost, listPosts, updatePost } from "./queue.mjs";
import { closeBrowser } from "./render.mjs";
import { checkCopy } from "./rules.mjs";
import { staleDates } from "./sendDate.mjs";
import { checkPost, textsOf } from "./studio.mjs";
import { ensureLocal } from "./storage.mjs";
import { postersFor } from "./templates/posters.mjs";
import { renderVideo, videoFormat } from "./video.mjs";
import { makerSystem } from "./appPrompts.mjs";
import { has } from "./brand.mjs";

const DAY_MS = 86400000;
export const NO_MAKER = "Choose an agent in Settings → AI: editing (or a caption writer in AI: writing) so the Studio can make posts by itself. Or plan ideas only and ask Claude Code: /promo week.";

export { makerProvider };

const LANG = {
  en: "English only (ignore any mention of Malayalam in the brief).",
  ml: "Malayalam: every text field as {\"en\", \"ml\"} with natural Malayalam (not word-for-word; exam acronyms stay in Latin letters; Baba is ബബ, never ബാബ); caption in Malayalam.",
  both: "Malayalam and English: every text field as {\"en\", \"ml\"} saying the same thing (natural Malayalam; Baba is ബബ, never ബാബ); caption in both.",
};

function system() {
  if (!has("exams")) return makerSystem();
  return `You make ONE social media post for SkillStar (a learning app for Indian children, LKG to Class 12, with Baba the patient AI tutor) from the owner's brief. Posts talk to PARENTS across India and Indian families in the Gulf, never to children ("Can your child solve this?", never "Hey kids!").
You never draw: you write the INPUT (JSON) for the Studio's HTML templates, the Studio renders it and shows you the result.
Rules:
- Follow the brief: its template, format and what it asks for. Use only templates, fields, screen ids and people from the lists given.
- Puzzles: an original question that fits that class and subject, exactly one right option, short options; work the answer out twice before you give it. Never copy a question from a real exam paper.
- Words on the picture: headline ≤ 8 words, sub line ≤ 18 words, bullets 2-4 words, puzzle question ≤ 30 words.
- Only claims from the facts given. No urgency or countdowns, no promises of marks/ranks/results, no "best"/"No. 1", never say SkillStar is official or endorsed by an exam body, "free" only as joining free with welcome credits, credits never in rupees, no competitors' brands, no links (Studio adds them).
- People only from the list given (the owner's own family, first names only; never a child's school, home or location, never invented results).
- Caption: a hook line, 2-3 short lines of value, then the ONE action the brief names (never several asks; never "like and share", "tag friends", "comment YES" or "follow for follow"); 40-110 words per language. The app and website links are added by the Studio after your words. 3-5 hashtags, most specific first (the exam, the class, the topic; words only, no #): the Studio adds #SkillStar and fills each platform's count (Instagram takes 5 at most).
- Every post is useful on its own: the answer is in the post (a slide, the reel or the caption), never held back for the app (except a SkillStar challenge, whose answer stays secret until it closes). The useful part comes first; branding stays small.
- Reels: the hook (the question or the benefit) is on screen in the first second; no logo intro.
- When the brief names a series ("Series: ... #N"), show it small on the first slide or scene (the eyebrow or the title line).
- When the brief asks for a story poll, add "poll": {"question": "...", "options": ["...", "..."]} (question ≤ 60 characters, each option ≤ 24, exactly one right). The Studio draws the poll picture; the owner adds the sticker.
Reply with ONLY one JSON object, one of:
{"action": "make", "slides": [{"template": "...", "data": {...}}], "caption": {"en": "..."}, "hashtags": ["SkillStar", ...], "notes": "..."}   (an image post: 1 slide; a carousel: 2-10 slides in order)
{"action": "make", "storyboard": {"mood": "...", "scenes": [...]}, "caption": {"en": "..."}, "youtubeTitle": "...", "hashtags": [...], "notes": "..."}   (a video)
{"action": "done"}   (only when reviewing a render that is already right)
{"action": "cannot", "reason": "<short reason for the owner>"}
"notes" is for the owner and later posts this week: for a puzzle, the question, its right answer and why; otherwise one line on what you made.`;
}

const sayDate = (iso) => new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function earlierLines(others) {
  return others.map((p) => `- ${sayDate(p.date)}, ${p.title} (${p.status})${p.notes ? `. Notes: ${p.notes}` : ""}${p.onImageText?.length ? `. Words on it: ${p.onImageText.join(" | ")}` : ""}`).join("\n");
}

/** A story poll the owner can type into Instagram's sticker: {question, options[2]}, or null. */
export function cleanPoll(p) {
  if (!p || typeof p !== "object") return null;
  const question = String(p.question || "").trim();
  const options = (Array.isArray(p.options) ? p.options : []).map((o) => String(o || "").trim()).filter(Boolean);
  if (!question || question.length > 80 || options.length !== 2 || options.some((o) => o.length > 30)) return null;
  return { question, options };
}

// The shape the templates need, before anything is rendered.
function shapeError(reply, post) {
  if (!reply.caption || (!reply.caption.en && !reply.caption.ml)) return "The caption is missing.";
  if (post.wantsPoll && !cleanPoll(reply.poll)) return "The brief asks for a story poll: add \"poll\": {\"question\": \"≤ 60 characters\", \"options\": [\"≤ 24\", \"≤ 24\"]} (exactly 2 answers).";
  if (post.kind === "video") {
    if (!Array.isArray(reply.storyboard?.scenes) || !reply.storyboard.scenes.length) return "A video needs storyboard.scenes.";
    return null;
  }
  const slides = reply.slides;
  if (!Array.isArray(slides) || !slides.length) return "An image post needs slides.";
  if (post.kind === "image" && slides.length !== 1) return "An image post has exactly 1 slide.";
  if (post.kind === "carousel" && (slides.length < 2 || slides.length > 10)) return "A carousel has 2-10 slides.";
  const bad = slides.find((s) => !postersFor()[s?.template]);
  if (bad) return `Unknown template ${bad?.template}. Templates: ${Object.keys(postersFor()).join(", ")}.`;
  return null;
}

const pollWords = (reply) => {
  const p = cleanPoll(reply.poll);
  return p ? [p.question, ...p.options] : [];
};
const wordsOf = (reply) => [...(reply.storyboard ? textsOf({ scenes: reply.storyboard.scenes }) : reply.slides.flatMap((s) => textsOf(s.data || {}))), ...pollWords(reply)];

// 📊 The story poll picture (role "poll": posted by hand with Instagram's sticker, never automatically).
async function renderPoll(post, reply, name, log) {
  const p = cleanPoll(reply.poll);
  if (!post.wantsPoll || !p) return [];
  log("  rendering the story poll picture…");
  const first = reply.slides?.[0]?.data || {};
  const data = { question: p.question, ...(first.cls ? { cls: first.cls } : {}), ...(first.subject ? { subject: first.subject } : {}), ...(first.eyebrow ? { eyebrow: first.eyebrow } : {}) };
  const r = await renderPoster({ template: "poll", data, formats: ["story"], langs: [post.lang || "en"], name: `${name}-poll` });
  return r.files.map((f) => ({ id: f.id, format: f.format, lang: f.lang, role: "poll" }));
}
const captionTexts = (c, x) => [c.en, c.ml, x].filter(Boolean);

async function renderReply(post, reply, version, log) {
  const name = `${(post.date || "").slice(0, 10)}-${slugify(post.title)}-v${version}`;
  const lang = post.lang || "en";
  if (post.kind === "video") {
    const storyboard = { ...reply.storyboard, format: videoFormat(reply.storyboard?.format), lang };
    log("  rendering the reel (a minute or two)…");
    const r = await renderVideo({ storyboard, name });
    const pollAssets = await renderPoll(post, reply, name, log);
    return { assets: [{ id: r.id, format: storyboard.format, lang, role: "main", ...(r.cover ? { cover: r.cover } : {}) }, ...pollAssets], aiVoice: r.aiVoice, previews: [await previewImage(await ensureLocal(r.id), "video")], missing: [] };
  }
  const multi = reply.slides.length > 1;
  const assets = [];
  const missing = [];
  for (const [i, s] of reply.slides.entries()) {
    log(`  rendering ${multi ? `slide ${i + 1}/${reply.slides.length}` : "the poster"} (${s.template})…`);
    // The first slide also gets a 9:16 copy for Stories / Status.
    const r = await renderPoster({ template: s.template, data: s.data || {}, formats: i === 0 ? ["portrait", "story"] : ["portrait"], langs: [lang], name: `${name}-${i + 1}` });
    for (const f of r.files) {
      assets.push({ id: f.id, format: f.format, lang: f.lang, role: f.format === "story" ? "story" : multi ? "slide" : "main" });
      missing.push(...f.missingImages);
    }
  }
  assets.push(...(await renderPoll(post, reply, name, log)));
  // The agent sees the first and last feed pictures (question and answer, for a puzzle).
  const feed = assets.filter((a) => a.role !== "story" && a.role !== "poll");
  const shown = [...new Set([feed[0], feed.at(-1)])];
  const previews = await Promise.all(shown.map(async (a) => previewImage(await ensureLocal(a.id), "image")));
  return { assets, aiVoice: false, previews, missing };
}

// One idea slot → a checked, rendered draft. `ask` stands in for the model in tests.
// What a post made for a Content item needs to know: the article / challenge it links (title,
// description, best idea), and its link. A post whose page isn't drafted yet keeps the plain brief.
async function contentLines(post) {
  if (!post.contentId && post.challengeId) {
    const { challengeFacts } = await import("./challenges.mjs");
    const facts = await challengeFacts(post.challengeId).catch(() => null);
    return facts ? `The challenge (from SkillStar, use exactly; never reveal the answer): ${JSON.stringify(facts)}` : "";
  }
  if (!post.contentId) return "";
  const item = await getItem(post.contentId).catch(() => null);
  if (!item) return "";
  if (item.linkPath && post.linkPath !== item.linkPath && post.theme !== "exam") await updatePost(post.id, { linkPath: item.linkPath }, { by: "maker", event: `linked to ${item.linkPath}` });
  if (post.theme === "exam" && item.guideKind === "exam" && item.linkPath && post.linkPath !== item.linkPath) await updatePost(post.id, { linkPath: item.linkPath }, { by: "maker", event: `linked to ${item.linkPath}` });
  if (item.kind === "challenge") {
    return item.question ? `The challenge (from SkillStar, use exactly): ${JSON.stringify({ title: item.title, question: item.question, ...(post.theme === "challenge-results" ? { answer: item.answer, explanation: item.explanation } : {}), prizeCredits: item.prizeCredits, maxWinners: item.maxWinners, startsAt: item.startsAt, endsAt: item.endsAt, rulesPage: item.linkPath })}` : "The challenge isn't drafted yet: write the post around the brief, without a question you made up.";
  }
  if (!item.title) return "";
  return `The ${item.kind === "blog" ? "blog article" : item.kind} this post is for: “${item.title}”${item.description ? `: ${item.description}` : ""}${item.socialHook ? `. Its most useful idea: ${item.socialHook}` : ""}. The post links it (${item.linkPath}).`;
}

export async function makePost(postId, { log = () => {}, ask = askVisionJson, provider = makerProvider(), others = [] } = {}) {
  const post = await getPost(postId);
  const fromContent = await contentLines(post).catch(() => "");
  if (post.status !== "idea" || post.assets?.length) throw new Error(`"${post.title}" already has files (${post.status}); left as it is.`);
  if (ask === askVisionJson && !provider) throw new Error(NO_MAKER);
  const rounds = Math.max(1, Math.min(4, Number(settings.ai.edit.rounds || 3)));
  const context = await agentContext(post.kind === "video");
  const head = [
    `Post: ${post.title}`,
    `When: ${sayDate(post.date)} · kind: ${post.kind} · platforms: ${post.platforms.join(", ")}`,
    `Language: ${LANG[post.lang] || LANG.en}`,
    post.examNamed ? `Exam: ${post.examNamed}` : "",
    `Brief: ${post.brief}`,
    fromContent,
    others.length ? `Other posts this week:\n${earlierLines(others)}` : "",
  ].filter(Boolean).join("\n");

  let made = null; // the last good render and the answer behind it
  let madeReply = null;
  let reply = null; // the last answer, shown back to the agent
  let feedback = "";
  let renders = 0;
  // Each render after the first is a fix; a few spare calls cover answers the rules or templates refuse.
  for (let call = 1; call <= rounds + 2 && renders < rounds; call += 1) {
    const text = [
      head,
      made
        ? "The pictures are the render of your last input (a reel shows 6 frames). Check it against the brief: nothing cut off or overlapping, text readable, the puzzle's answer right. If it's right, answer \"done\". If not, answer \"make\" with the whole fixed post."
        : "Make the post.",
      feedback,
      reply?.action === "make" ? `Your last answer:\n${JSON.stringify(reply, null, 1)}` : "",
      context,
    ].filter(Boolean).join("\n\n");
    log(`  ${made ? "checking the render" : "writing the post"}… (${provider || "agent"}${provider ? ` · ${editModel(provider)}` : ""})`);
    let next;
    try {
      next = await ask({ provider, system: system(), text, images: made?.previews || [] });
    } catch (err) {
      if (!(err instanceof BadReply)) throw err;
      feedback = "Your last answer couldn't be read: reply with ONLY one JSON object, nothing before or after it.";
      log(`  ✗ ${err.message} Asking again.`);
      continue;
    }
    if (next.action === "done") {
      if (made) break;
      feedback = "Nothing has been made yet: answer \"make\".";
      continue;
    }
    if (next.action === "cannot") {
      if (made) break;
      throw new Error(`The agent can't make this one: ${next.reason || "no reason given"}`);
    }
    if (next.action !== "make") {
      feedback = "Answer with one of the JSON shapes given.";
      continue;
    }
    const shape = shapeError(next, post);
    if (shape) {
      feedback = `Your last answer was refused: ${shape}`;
      log(`  ✗ ${shape}`);
      continue;
    }
    // The same rules the approval gate runs, before spending a render on them.
    const said = [...wordsOf(next), ...captionTexts(next.caption, next.x)];
    const stale = post.theme === "whatson" ? staleDates(said.join("\n"), { at: Date.parse(post.date) }) : [];
    if (stale.length) {
      feedback = `Your last answer would be out of date when the post goes out: ${stale.join(" ")}`;
      log(`  ✗ dates: ${stale.join(" ")}`);
      reply = next;
      continue;
    }
    const words = await checkCopy({ texts: said, examNamed: post.examNamed });
    if (!words.ok) {
      feedback = `Your last answer broke the promotion rules; rewrite those words: ${words.errors.map((e) => `${e.message}${e.match ? ` ("${e.match}")` : ""}`).join(" ")}`;
      log(`  ✗ copy check: ${words.errors.map((e) => e.rule).join(", ")}`);
      reply = next;
      continue;
    }
    try {
      renders += 1;
      const r = await renderReply(post, next, renders, log);
      if (r.missing.length) log(`  ⚠ ${r.missing.length} picture(s) didn't load: ${r.missing.join(", ")}`);
      made = r;
      madeReply = next;
      reply = next;
      feedback = r.missing.length ? `These pictures didn't load (use other screen ids): ${r.missing.join(", ")}` : "";
    } catch (err) {
      feedback = `Your last answer failed to render: ${err.message}. Fix that.`;
      log(`  ✗ render failed: ${err.message}`);
      reply = next;
    }
  }
  if (!made) throw new Error(feedback.replace(/^Your last answer /, "The agent's post ") || "The agent didn't make anything.");

  reply = madeReply;
  const fresh = await getPost(postId);
  if (fresh.status !== "idea" || fresh.assets?.length) throw new Error(`"${post.title}" was changed while it was being made; left as it is.`);
  const captions = { default: { en: String(reply.caption.en || ""), ml: String(reply.caption.ml || "") } };
  if (post.kind === "video" && reply.youtubeTitle) captions.youtube = { title: String(reply.youtubeTitle).slice(0, 90) };
  if (post.platforms.includes("x") && reply.x) captions.x = { en: String(reply.x).slice(0, 260) };
  await updatePost(
    postId,
    {
      assets: made.assets,
      captions,
      hashtags: Array.isArray(reply.hashtags) ? reply.hashtags.map(String).slice(0, 10) : [],
      onImageText: wordsOf(reply),
      aiVoice: made.aiVoice,
      ...(post.wantsPoll && cleanPoll(reply.poll) ? { poll: cleanPoll(reply.poll) } : {}),
      notes: [fresh.notes, reply.notes].filter(Boolean).join("\n"),
      status: "draft",
    },
    { by: `maker (${provider || "agent"})`, event: "✨ made from the brief" },
  );
  return { id: postId, title: post.title, checks: await checkPost(postId) };
}

/** The week (Mon-Sun, IST) a post's date falls in, as a listPosts range. */
function weekRange(date) {
  const d = new Date(Date.parse(date) + 5.5 * 3600000); // IST
  const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
  const sunday = new Date(Date.parse(`${monday}T00:00:00Z`) + 6 * DAY_MS).toISOString().slice(0, 10);
  return { from: `${monday}T00:00:00+05:30`, to: `${sunday}T23:59:59+05:30` };
}

// ✨ Make this post (one idea the week's run didn't get through, or a new idea): the same
// brief, the same context as inside makeWeek, nothing asked. Only an idea without files:
// a draft is never thrown away here (its files have ✨ Correct instead).
export async function makeOne(postId, { log = () => {}, ask, provider = makerProvider() } = {}) {
  if (!ask && !provider) throw new Error(NO_MAKER);
  const post = await getPost(postId);
  if (post.status !== "idea" || post.assets?.length) throw new Error(`"${post.title}" already has files (${post.status}); left as it is. Use ✨ Correct on a file to change it.`);
  log(`${post.date ? `${sayDate(post.date)} · ` : ""}${post.title}`);
  try {
    // What else is made that week, so an answer post still knows its puzzle.
    const week = post.date ? await listPosts(weekRange(post.date)) : [];
    const others = week.filter((p) => p.id !== postId && p.status !== "idea" && p.status !== "rejected");
    const r = await makePost(postId, { log, ask: ask || askVisionJson, provider, others });
    log(r.checks.ok ? "  ✓ draft saved" : `  ⚠ draft saved, but the copy check found ${r.checks.errors.length} problem(s): fix them before approving`);
    return { id: r.id, title: r.title, ok: r.checks.ok };
  } finally {
    await closeBrowser();
  }
}

// The Calendar button: plan the week's empty days, then make every idea still waiting.
export async function makeWeek({ start, langs, log = () => {}, ask, provider = makerProvider() } = {}) {
  if (!ask && !provider) throw new Error(NO_MAKER);
  const planned = await planWeek({ start, langs });
  log(planned.created.length ? `📅 Planned ${planned.created.length} idea slot(s).` : "📅 Every slot already had a post.");
  const sunday = new Date(Date.parse(`${planned.start}T00:00:00Z`) + 6 * DAY_MS).toISOString().slice(0, 10);
  const range = { from: `${planned.start}T00:00:00+05:30`, to: `${sunday}T23:59:59+05:30` };
  const content = await draftContent(range, { log, ask, provider });
  await remindDays(planned.days, log);
  const ideas = (await listPosts(range)).filter((p) => p.status === "idea" && !p.assets?.length && Date.parse(p.date) > Date.now());
  if (!ideas.length) log("Nothing waiting to be made this week.");
  const made = [];
  const failed = [];
  try {
    for (const [i, idea] of ideas.entries()) {
      log(`\n(${i + 1}/${ideas.length}) ${sayDate(idea.date)} · ${idea.title}`);
      try {
        // What's already made this week (Sunday's answer needs Friday's puzzle).
        const others = (await listPosts(range)).filter((p) => p.id !== idea.id && p.status !== "idea" && p.status !== "rejected");
        const r = await makePost(idea.id, { log, ask: ask || askVisionJson, provider, others });
        made.push({ id: r.id, title: r.title, ok: r.checks.ok });
        log(r.checks.ok ? "  ✓ draft saved" : `  ⚠ draft saved, but the copy check found ${r.checks.errors.length} problem(s): fix them before approving`);
      } catch (err) {
        failed.push({ id: idea.id, title: idea.title, error: err.message });
        log(`  ✗ ${err.message}`);
      }
    }
  } finally {
    await closeBrowser();
  }
  if (ideas.length) log(`\nDone: ${made.length} made, ${failed.length} not made. Review and approve them in the Calendar.`);
  return { start: planned.start, planned: planned.created.length, made, failed, content };
}

// The week's (or day's) SkillStar content: blog posts, the guide and the challenge first (their
// posts link them), the digest last. DRAFTS only: publishing / sending is the owner's click.
const ORDER = { challenge: 0, blog: 1, guide: 2, newsletter: 3 };
async function draftContent(range, { log, ask, provider, redraft = false }) {
  if (!has("content")) return { drafted: [], failed: [] };
  const list = (await listContent(range)).filter((i) => i.status === "planned" || (redraft && i.status === "drafted"));
  if (!list.length) return { drafted: [], failed: [] };
  if (!connected()) {
    log(`📰 ${list.length} content item(s) stay planned: ${CONNECT_HELP}`);
    return { drafted: [], failed: [], skipped: list.length };
  }
  const drafted = [];
  const failed = [];
  log(`📰 Drafting ${list.length} content item(s) in SkillStar (drafts only: you publish them in the Content tab)…`);
  for (const item of list.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || Date.parse(a.plannedFor) - Date.parse(b.plannedFor))) {
    log(`\n📰 ${item.kind}: ${item.topic}`);
    try {
      const r = await draftItem(item.id, { log, ask: ask || askVisionJson, provider, redraft: item.status === "drafted" });
      drafted.push({ id: r.id, title: r.title });
    } catch (err) {
      failed.push({ id: item.id, topic: item.topic, error: err.message });
      log(`  ✗ ${err.message}`);
    }
  }
  return { drafted, failed };
}

// Major important days without a wishes / bonus banner plan: a reminder (never a banner).
async function remindDays(_days, log) {
  if (!has("content")) return;
  const { reminders } = await upcomingDays().catch(() => ({ reminders: [] }));
  for (const r of reminders) log(`🎉 Reminder: ${r.name} is on ${r.date}. Plan its wishes / bonus banner (Plan tab → Important days): it's a draft until you click Activate.`);
}

/** ✨ Plan this day, then make its ideas into drafts and redraft its content (job make-day). */
export async function makeDay({ date, prompt, langs, log = () => {}, ask, provider = makerProvider(), make = true } = {}) {
  const r = await planDay({ date, prompt, langs, ...(ask ? { ask } : {}), provider });
  log(`📅 ${date}: ${r.removed.length} idea/draft post(s) replaced, ${r.created.length} planned${r.kept.length ? `, ${r.kept.length} approved/posted kept` : ""}.${r.notes ? ` ${r.notes}` : ""}`);
  if (!make) return { ...r, made: [], failed: [] };
  if (!ask && !provider) throw new Error(NO_MAKER);
  const range = { from: `${date}T00:00:00+05:30`, to: `${date}T23:59:59+05:30` };
  const content = await draftContent(range, { log, ask, provider, redraft: true });
  await remindDays([], log);
  const made = [];
  const failed = [];
  try {
    for (const c of r.created) {
      log(`\n${sayDate(c.date)} · ${c.title}`);
      try {
        const m = await makePost(c.id, { log, ask: ask || askVisionJson, provider });
        made.push({ id: m.id, title: m.title, ok: m.checks.ok });
        log(m.checks.ok ? "  ✓ draft saved" : `  ⚠ draft saved, but the copy check found ${m.checks.errors.length} problem(s)`);
      } catch (err) {
        failed.push({ id: c.id, title: c.title, error: err.message });
        log(`  ✗ ${err.message}`);
      }
    }
  } finally {
    await closeBrowser();
  }
  return { ...r, made, failed, contentDrafts: content };
}
