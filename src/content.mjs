// The Content plan (owner's request 2026-11-14, 📰 Content tab): what the Studio writes INTO
// SkillStar, next to the social posts that point at it. Twice-weekly blog articles (Wed, Sat), a
// guide every Thursday (an exam guide and an app how-to in turn), the weekly digest email on
// Sunday (+ an opt-in push), and a monthly challenge (first Monday). MongoDB `content`.
//
// AI drafts, the owner clicks: draftItem() writes DRAFTS through the Studio token API
// (src/skillstar.mjs); publishItem() (publish a blog/guide, send the digest with push, publish a
// challenge) runs only from the owner's click on the Content / Challenges tab, behind an atomic
// one-shot claim. No MCP tool calls publishItem. Social posts that link a /blog/, /guides/ or
// /challenges/ page wait until that page is published (postGate, used by publish/index.mjs).
import { checkCopy } from "./rules.mjs";
import { col } from "./db.mjs";
import { settings } from "./config.mjs";
import { advertisable, findExam, loadBlog, loadCatalog, loadChallengesAll, loadClaims, loadGuides, loadLive, loadNewsletters } from "./facts.mjs";
import { askVisionJson, BadReply, makerProvider } from "./llm.mjs";
import { listPosts, updatePost } from "./queue.mjs";
import { CONNECT_HELP, connected, skillstar } from "./skillstar.mjs";
import { addDays, istAt, istYmd, isFirstMonday, isThirdMonday, mondayOf, utcMs, weekdayOf, weekIndex } from "./dates.mjs";
import { sayDay, sendMoment, staleDates, stillNew, stillOn } from "./sendDate.mjs";
import { occurrences } from "./importantDays.mjs";
import { searchProvider, searchWeb } from "./aiVisibility.mjs";
import { perApp } from "./tenant.mjs";

const DAY_MS = 86_400_000;
export const KINDS = ["blog", "guide", "newsletter", "challenge"];
export const STATUSES = ["planned", "drafted", "approved", "published", "sent"];
export const NO_WRITER = "Choose an AI in Settings → AI: editing (or a caption writer in AI: writing) so the Studio can draft articles. Or ask Claude Code to write it (save_content_draft).";

// ── Topics ───────────────────────────────────────────────────────────────────
// Blog topic families, in turn (two a week). The AI picks one specific, new article inside the
// family and never repeats a title SkillStar already has.
export const BLOG_TOPICS = [
  { id: "strategy", label: "Exam-day strategies (honest methods only)", ideas: ["read the whole paper first", "time per section", "elimination in multiple choice", "the last five minutes: checking answers", "staying calm when a question looks hard"] },
  { id: "psychology", label: "How children learn (well-established findings, said plainly)", ideas: ["short, spaced practice is remembered better than cramming", "praising effort rather than cleverness", "sleep and memory", "learning by explaining to someone else", "mistakes as part of learning"] },
  { id: "exams", label: "Exams explained for parents", ideas: ["what an Olympiad is and who it suits", "how scholarship exams work, in plain words", "choosing exams for your child's class", "reading an exam syllabus"] },
  { id: "parenting", label: "Parenting tips", ideas: ["talking about a disappointing result", "a calm exam morning", "screen time that helps learning", "a study corner at home", "motivating without pressure"] },
  { id: "quick", label: "Quick learning tips", ideas: ["five-minute mental maths games", "reading comprehension at the dinner table", "flashcards done right", "one new word a day", "puzzles on the way to school"] },
  { id: "skills", label: "Building skills", ideas: ["logical reasoning through puzzles", "number sense from everyday shopping", "curiosity in science with kitchen experiments", "concentration and focus", "writing clear answers"] },
  { id: "study", label: "Study habits", ideas: ["a weekly practice plan for Olympiad season", "how much practice is enough", "a mistakes notebook", "learning with a sibling or friend", "revising before an exam"] },
  { id: "stories", label: "Educational stories (true stories of discovery and curiosity)", ideas: ["how a famous discovery happened", "an Indian scientist's childhood curiosity", "a mistake that led to an invention", "the story behind zero"] },
  { id: "science", label: "Science facts to explore with your child", ideas: ["why the sky is blue", "how plants drink water", "what makes a rainbow", "why we have seasons"] },
  { id: "news", label: "Latest science news, explained for families", ideas: ["this month's space news", "a new discovery about animals or plants", "an Indian science milestone"], needsSearch: true },
  { id: "gk", label: "General knowledge every child should know", ideas: ["India's states and their capitals, made fun", "the solar system in five questions", "great Indian inventions", "world records in nature"] },
];

// An important day in the week takes one of the week's blog slots (its history and story).
const DAY_FAMILY = { id: "day", label: "The story of an important day" };

// App how-to guides (web + the Android / iPhone apps). Only real features: each hint is what the
// product really does (skillstar-frontend/src/features, docs/claude). Never invent one.
export const APP_GUIDES = [
  { id: "getting-started", topic: "Getting started with SkillStar", hint: "A family account (website, Android or iPhone app), add each child with their class, the first practice test, welcome credits on joining. Steps from the site's own sign-up steps." },
  { id: "baba", topic: "Baba, the AI tutor", hint: "Baba teaches one syllabus topic at a time, answers every question patiently, ends with a quick check; parents can read every Baba chat." },
  { id: "family-view", topic: "The Family view: parents learn too", hint: "With no child selected the parent is in the Family view and can practise the same exams; every child's progress sits in one family account." },
  { id: "credits", topic: "Credits and Exam Passes explained", hint: "Joining is free with welcome credits; priced tests and Baba topics cost credits; an Exam Pass covers one exam family and one class (every priced test and Baba topic of it) for a year, bought with credits. Never give credits a rupee value." },
  { id: "class-groups", topic: "Class groups: practise together", hint: "Anyone can make a class and share its code; a parent joins a child with a consent tick; the weekly class board shows practice days, never scores; children appear as first name and last initial only." },
  { id: "grand-tests", topic: "Grand tests: what they are and how to join", hint: "SkillStar schedules a grand test for some classes in a set window; it's free while live; a child's first submission in the window counts; reminders a day and an hour before; results after it closes to the families who took part." },
  { id: "talent-exam", topic: "The SkillStar Talent Search Exam", hint: "A quarterly online exam for Classes 1-12 (Maths, Science, English, reasoning); registration in the app or website; everyone who reaches the pass mark gets a SkillStar certificate and the class top 3 also win credits; dates, fee and prizes only from the exam page." },
  { id: "daily-five", topic: "Daily 5: a five-question daily habit", hint: "Five quick questions a day for the child's class: a gentle daily habit that builds streaks." },
  { id: "rewards", topic: "Invite rewards and ways to earn credits", hint: "Share your invite link: both families get credits once the new family has confirmed its email and taken a first test; amounts from SkillStar." },
  { id: "progress", topic: "Badges, streaks and the weekly report", hint: "Children earn badges, streaks and milestones in the trophy room; parents can get a weekly report email of what each child practised." },
];

// ── Dates (IST calendar days, src/dates.mjs) ────────────────────────────────
export { addDays, istAt, istYmd, isFirstMonday, isThirdMonday, mondayOf, weekdayOf, weekIndex };
export const challengeIdFor = (ymd) => `c-${ymd.slice(0, 7)}-challenge`;

/** The exam a week is about (the Thursday post and that week's exam guide): live families in turn. */
export async function examForWeek(monday) {
  const { families } = await loadCatalog();
  const live = families.filter(advertisable);
  const f = live.length ? live[weekIndex(monday) % live.length] : null;
  return f ? { name: f.name, slug: f.slug || null } : null;
}

/**
 * The week's content items (pure: no database). Monday = the week's Monday (YYYY-MM-DD).
 * Ids are fixed per slot, so planning twice never doubles anything.
 */
export function contentSlotsForWeek(monday, { exam = null, days = [], newsOk = false } = {}) {
  const w = weekIndex(monday);
  // Blog A (Wed) tells the story of a day from Monday to Wednesday, blog B (Sat) of one later in the week.
  const dayFor = (slot) => days.find((d) => (slot === "blog-a" ? d.date <= addDays(monday, 2) : d.date > addDays(monday, 2))) || null;
  const blog = (slot, n, offset) => {
    const day = addDays(monday, offset);
    const base = { _id: `c-${day}-${slot}`, kind: "blog", slot, plannedFor: istAt(day, "07:00"), weekOf: monday };
    const special = dayFor(slot);
    if (special) {
      return { ...base, topicFamily: DAY_FAMILY.id, topic: `${special.name}: its story`, day: { name: special.name, date: special.date, note: special.note }, brief: `A blog article for parents about ${special.name} (${special.date}): its history and story (${special.note}), told so a parent can share it with their child, plus one simple thing to do together that day. Only well-known, certain facts: no invented dates, numbers or quotes.` };
    }
    let k = (w * 2 + n) % BLOG_TOPICS.length;
    // Science news only with a real web search; otherwise the next family.
    if (BLOG_TOPICS[k].needsSearch && !newsOk) k = (k + 1) % BLOG_TOPICS.length;
    const fam = BLOG_TOPICS[k];
    return { ...base, topicFamily: fam.id, topic: fam.label, brief: `A blog article for parents, topic family: ${fam.label}. Ideas in this family (pick one angle, or a better one, that SkillStar hasn't written yet): ${fam.ideas.join("; ")}.` };
  };
  const thursday = addDays(monday, 3);
  const examWeek = w % 2 === 0 && exam;
  const app = APP_GUIDES[Math.floor(w / 2) % APP_GUIDES.length];
  const out = [
    blog("blog-a", 0, 2),
    {
      _id: `c-${thursday}-guide`,
      kind: "guide",
      slot: "guide",
      plannedFor: istAt(thursday, "07:00"),
      weekOf: monday,
      guideKind: examWeek ? "exam" : "app",
      exam: examWeek ? exam : null,
      topic: examWeek ? `${exam.name}: a parent's guide` : app.topic,
      topicFamily: examWeek ? "exam-guide" : `app:${app.id}`,
      brief: examWeek
        ? `An exam guide for parents about ${exam.name}: what it is, which classes, how the paper works (only from the facts given), and a calm way to prepare with SkillStar. Pick an angle SkillStar's guides don't cover yet (e.g. a class-by-class preparation plan, the syllabus explained, exam-day tips).`
        : `An app how-to guide for parents (website and the Android / iPhone apps): ${app.topic}. What it is: ${app.hint}`,
    },
    blog("blog-b", 1, 5),
    {
      _id: `c-${addDays(monday, 6)}-digest`,
      kind: "newsletter",
      slot: "digest",
      plannedFor: istAt(addDays(monday, 6), "17:00"),
      weekOf: monday,
      topic: "The weekly digest",
      days: days.map((d) => ({ name: d.name, date: d.date, note: d.note })),
      brief: `The weekly digest email for parents who opted in: this week's published blog articles and guide, ${days.length ? "a short “This week's special days” part, " : ""}then what's on at SkillStar. Sent with an opt-in push (one a week).`,
    },
  ];
  if (isFirstMonday(monday)) {
    const prize = Math.max(0, Math.round(Number(settings.challenge?.prizeCredits ?? 50) || 0));
    const winners = Math.max(1, Math.round(Number(settings.challenge?.maxWinners ?? 3) || 1));
    out.unshift({
      _id: challengeIdFor(monday),
      kind: "challenge",
      slot: "challenge",
      plannedFor: istAt(monday, "07:00"),
      weekOf: monday,
      startsAt: istAt(monday, "19:30"),
      endsAt: istAt(addDays(monday, 7), "19:30"),
      resultsOn: istAt(addDays(monday, 14), "19:30"),
      prizeCredits: prize,
      maxWinners: winners,
      topic: `The ${new Date(`${monday}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" })} challenge`,
      brief: "This month's SkillStar challenge: one original puzzle a parent and child can solve together, with one short answer (a number or a word) so comments can be checked. Entry = comment the answer + the family's SkillStar ID.",
    });
  }
  return out;
}

// ── Store ────────────────────────────────────────────────────────────────────
const items = () => col("content");
const now = () => new Date();
const out = (d) => (d ? (({ _id, ...rest }) => ({ id: _id, ...rest }))(d) : d);

export async function getItem(id) {
  const d = await (await items()).findOne({ _id: id });
  if (!d) throw new Error(`No content item ${id}.`);
  return out(d);
}

export async function listContent({ from, to, kind, status } = {}) {
  const q = {};
  if (kind) q.kind = kind;
  if (status) q.status = Array.isArray(status) ? { $in: status } : status;
  return (await (await items()).find(q).toArray())
    .map(out)
    .filter((i) => !from || Date.parse(i.plannedFor) >= Date.parse(from))
    .filter((i) => !to || Date.parse(i.plannedFor) <= Date.parse(to))
    .sort((a, b) => Date.parse(a.plannedFor) - Date.parse(b.plannedFor));
}

/** Plans the week's content items (idempotent). Days already past are left out. */
export async function planContentWeek({ start, exam } = {}) {
  const monday = mondayOf(start || istYmd());
  const today = istYmd();
  const ex = exam === undefined ? await examForWeek(monday) : exam;
  const days = await occurrences(monday, addDays(monday, 6)).catch(() => []);
  const c = await items();
  const planned = [];
  for (const spec of contentSlotsForWeek(monday, { exam: ex, days, newsOk: !!searchProvider() })) {
    if (spec.plannedFor.slice(0, 10) < today && spec.kind !== "challenge") continue;
    if (spec.kind === "challenge" && spec.startsAt.slice(0, 10) < today) continue;
    const doc = { ...spec, title: "", status: "planned", skillstarId: null, slug: null, linkPath: null, checks: null, lastError: null, note: connected() ? "" : CONNECT_HELP, history: [{ at: now(), by: "planner", event: "planned" }], createdAt: now(), updatedAt: now() };
    const r = await c.updateOne({ _id: spec._id }, { $setOnInsert: doc }, { upsert: true });
    if (r.upsertedCount) planned.push(spec._id);
  }
  return { monday, planned, items: await listContent({ from: istAt(monday, "00:00"), to: istAt(addDays(monday, 6), "23:59") }) };
}

const EDITABLE = ["title", "brief", "topic", "plannedFor", "prizeCredits", "maxWinners", "note"];
export async function updateItem(id, patch, { by = "you", event = "edited" } = {}) {
  const set = Object.fromEntries(Object.entries(patch).filter(([k]) => EDITABLE.includes(k)));
  if (set.plannedFor && Number.isNaN(Date.parse(set.plannedFor))) throw new Error("Bad date.");
  const r = await (await items()).findOneAndUpdate({ _id: id, status: { $in: ["planned", "drafted"] } }, { $set: { ...set, updatedAt: now() }, $push: { history: { at: now(), by, event } } }, { returnDocument: "after" });
  if (!r) throw new Error("Only a planned or drafted item can be changed here.");
  return out(r);
}

/** Replanning a day: planned / drafted items go back to planned with a new brief (published / sent ones stay). */
export async function replanItem(id, { brief, topic, by = "plan-day" } = {}) {
  const r = await (await items()).findOneAndUpdate(
    { _id: id, status: { $in: ["planned", "drafted"] }, drafting: { $ne: true } },
    { $set: { status: "planned", ...(brief ? { brief } : {}), ...(topic ? { topic } : {}), updatedAt: now() }, $push: { history: { at: now(), by, event: "replanned" } } },
    { returnDocument: "after" },
  );
  return out(r);
}

async function log(id, event, by = "studio", extra = {}) {
  await (await items()).updateOne({ _id: id }, { $set: { ...extra, updatedAt: now() }, $push: { history: { at: now(), by, event } } });
}

// ── Facts and checks for writing ────────────────────────────────────────────
const words = (s) => (String(s || "").match(/\S+/g) || []).length;
const normTitle = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function siteFacts() {
  const claims = await loadClaims();
  const { families } = await loadCatalog();
  const exams = families.filter(advertisable).map((f) => `${f.name} (${f.slug ? `/exam-prep/${f.slug}` : "no page"}; ${f.mockTestCount || 0} tests, ${f.topicCount || 0} syllabus topics)`);
  return [
    `SkillStar: ${claims.description}`,
    `Baba: ${claims.babaPoints.join(" ")}`,
    `For parents: ${claims.parentPoints.map((p) => `${p.title}: ${p.text}`).join(" ")}`,
    `How it works: ${claims.steps.map((s) => `${s.title}: ${s.text}`).join(" ")}`,
    `FAQ: ${claims.faq.map((f) => `${f.q} ${f.a}`).join(" ")}`,
    `Joining is free and new families get welcome credits; priced content costs credits (never give credits a rupee value). School curriculum (${claims.curriculum.boards.map((b) => b.name).join(", ")}, ${claims.curriculum.range}) is live; never call it "coming soon" and never name another state board.`,
    `Exams with content on SkillStar (only these may be named as available; link with these paths): ${exams.join("; ") || "none"}.`,
    `Other SkillStar pages you may link: /exam-prep, /guides, /blog, /talent-exam, /challenges, /pricing, /about, /signup.`,
  ].join("\n");
}

const ARTICLE_RULES = `Rules:
- Kind, encouraging, honest and practical. Simple Indian English a busy parent reads easily. Speak to parents, never to children.
- No promised marks, ranks, results or selection. No urgency, countdowns or fear ("last chance", "don't miss out"). No "best" or "No. 1". SkillStar is independent: never suggest it is official or endorsed by an exam body.
- How children learn: only well-established findings, stated plainly in general words (e.g. "short practice spread over days is remembered better than one long session"). Never invent or cite studies, statistics, percentages, researchers, universities, journals or quotes. If unsure, leave it out.
- Exam strategies are honest exam-day methods and smart study habits only, never cheating, copying or anything against an exam's rules. Never use the word "cheat" or "hack".
- SkillStar facts only from the facts given. Never invent a feature, price, fee, date, cut-off or exam fact; if a fact isn't given, leave it out or tell parents to check the organiser's official site. Credits never in rupees. "Free" only as joining free with welcome credits.
- Links only to the SkillStar paths given, as Markdown [text](/path). No other websites.
- Body format: Markdown subset ONLY: '## ' and '### ' headings, paragraphs separated by a blank line, '- ' bullets, '1. ' numbered lists, **bold**, *italic*, [text](/path) links, '> ' quotes. No HTML, images, tables or code.
- Title 20-70 characters (aim for 60 or fewer); description 70-158 characters (one or two whole sentences, the search-result snippet); body 650-1000 words with '## ' sections; 3 to 5 FAQ questions parents really ask, each answered in 1-3 sentences.
- End with one soft SkillStar line (a little practice every day, with SkillStar), never a hard sell.`;

function articleSystem(kind) {
  return `You write one ${kind === "blog" ? "blog article" : "guide"} for SkillStar's website (skillstar.in/${kind === "blog" ? "blog" : "guides"}), read by PARENTS across India and Indian families in the Gulf. SkillStar is a learning app for children from LKG to Class 12 that makes Olympiad, scholarship and entrance-exam practice feel like play, with Baba the patient AI tutor.
${ARTICLE_RULES}
Reply with ONLY one JSON object: {"title": "...", "description": "...", "body": "...", "faq": [{"q": "...", "a": "..."}], "examFamilies": ["exact exam names from the facts, or none"], "socialHook": "≤ 12 words: the article's single most useful idea, for its social post", "notes": "one line for the owner"}`;
}

async function articleProblems(reply, { taken = [], examNamed } = {}) {
  const p = [];
  const title = String(reply?.title || "").trim();
  const description = String(reply?.description || "").trim();
  const body = String(reply?.body || "");
  const faq = Array.isArray(reply?.faq) ? reply.faq : [];
  if (title.length < 20 || title.length > 70) p.push(`The title is ${title.length} characters: it needs 20 to 70.`);
  if (description.length < 70 || description.length > 158) p.push(`The description is ${description.length} characters: it needs 70 to 158.`);
  if (words(body) < 600) p.push(`The body has ${words(body)} words: write 650 to 1000.`);
  if (!/^## /m.test(body)) p.push("Start sections with '## ' headings.");
  if (/<\/?[a-z][^>]*>/i.test(body)) p.push("No HTML in the body: Markdown subset only.");
  if (faq.length < 3 || faq.length > 6 || faq.some((f) => !String(f?.q || "").trim() || !String(f?.a || "").trim())) p.push("Give 3 to 5 FAQ items, each {q, a}.");
  if (taken.some((t) => normTitle(t) === normTitle(title))) p.push(`SkillStar already has an article called “${title}”: write a different one.`);
  const texts = [title, description, body, ...faq.flatMap((f) => [String(f?.q || ""), String(f?.a || "")])];
  const r = await checkCopy({ texts, examNamed });
  for (const e of r.errors) p.push(`${e.message}${e.match ? ` ("${e.match}")` : ""}`);
  return p;
}

/** Asks for JSON until `problems` has nothing to say (or `tries` runs out). */
async function askUntilClean({ ask, provider, system, text, problems, tries = 3, log }) {
  let feedback = "";
  let last = [];
  for (let i = 0; i < tries; i += 1) {
    let reply;
    try {
      reply = await ask({ provider, system, text: [text, feedback].filter(Boolean).join("\n\n") });
    } catch (err) {
      if (!(err instanceof BadReply)) throw err;
      feedback = "Your last answer couldn't be read: reply with ONLY one JSON object.";
      continue;
    }
    last = await problems(reply);
    if (!last.length) return reply;
    log(`  ✗ ${last.slice(0, 3).join(" ")}`);
    feedback = `Your last answer was refused: ${last.join(" ")} Answer again with the whole JSON, fixed.`;
  }
  throw new Error(`The AI's draft didn't pass the checks: ${last.join(" ") || "no readable answer"}`);
}

async function draftArticle(item, { ask, provider, log, search = searchWeb }) {
  const kind = item.kind === "blog" ? "blog" : "guide";
  const existing = await skillstar.listGuides(kind).catch(() => []);
  const local = (await listContent({ kind: item.kind })).filter((i) => i.id !== item.id && i.title).map((i) => i.title);
  const taken = [...new Set([...(existing || []).map((g) => g.title), ...local])];
  const exam = item.exam?.name ? await findExam(item.exam.slug || item.exam.name).catch(() => null) : null;
  const { families } = await loadCatalog();
  const familyNames = families.map((f) => f.name);
  const text = [
    `Write: ${item.brief}`,
    item.ownerNote ? `The owner's note: ${item.ownerNote}` : "",
    exam ? `The exam (facts only from here): ${JSON.stringify({ name: exam.name, fullName: exam.fullName, classes: exam.classes, description: exam.description, mockTests: exam.mockTests, syllabusTopics: exam.topics, downloads: exam.downloads, page: exam.slug ? `/exam-prep/${exam.slug}` : null })}` : "",
    `Facts you may use:\n${await siteFacts()}`,
    taken.length ? `SkillStar already has these ${kind === "blog" ? "articles" : "guides"} (never repeat a title or the same topic):\n${taken.map((t) => `- ${t}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
  // Science news: only from a real web search, with its sources kept on the item for the owner.
  let sources = [];
  let newsText = text;
  if (item.topicFamily === "news") {
    const found = await findNews({ search, log });
    sources = found.urls;
    newsText = `${text}\n\nThis week's science news, from a web search (write ONLY about these findings; name the organisation in words, no web addresses; no invented numbers, dates or quotes):\n${found.text}\nSources: ${sources.join(" ")}`;
  }
  log(`  writing the ${kind}…`);
  const reply = await askUntilClean({ ask, provider, system: articleSystem(kind), text: newsText, problems: (r) => articleProblems(r, { taken, examNamed: item.exam?.name }), log });
  const payload = {
    title: String(reply.title).trim(),
    description: String(reply.description).trim(),
    body: String(reply.body).trim(),
    faq: reply.faq.slice(0, 6).map((f) => ({ q: String(f.q).trim(), a: String(f.a).trim() })),
    examFamilies: (Array.isArray(reply.examFamilies) ? reply.examFamilies : []).map(String).filter((n) => familyNames.includes(n)).slice(0, 10),
  };
  if (item.exam?.name && familyNames.includes(item.exam.name) && !payload.examFamilies.includes(item.exam.name)) payload.examFamilies.unshift(item.exam.name);
  let saved = item.skillstarId ? await skillstar.updateGuide(item.skillstarId, payload) : await skillstar.createGuide({ ...payload, kind });
  log(`  ✓ ${kind} draft saved in SkillStar (${saved.slug})`);
  // SkillStar runs the same checks as its admin: one more round when it refuses something.
  if (saved.checks?.errors?.length) {
    log(`  SkillStar's checks: ${saved.checks.errors.join(" ")} Fixing…`);
    const fixed = await askUntilClean({
      ask,
      provider,
      system: articleSystem(kind),
      text: `${text}\n\nYour article:\n${JSON.stringify(payload)}\n\nSkillStar refused it: ${saved.checks.errors.join(" ")} Fix that and answer with the whole JSON again.`,
      problems: (r) => articleProblems(r, { taken, examNamed: item.exam?.name }),
      tries: 2,
      log,
    }).catch(() => null);
    if (fixed) saved = await skillstar.updateGuide(saved.id, { title: fixed.title, description: fixed.description, body: fixed.body, faq: fixed.faq.slice(0, 6) });
  }
  return {
    skillstarId: saved.id,
    slug: saved.slug,
    title: saved.title,
    description: payload.description,
    linkPath: `/${kind === "blog" ? "blog" : "guides"}/${saved.slug}`,
    checks: saved.checks || null,
    socialHook: String(reply.socialHook || "").slice(0, 120),
    aiNotes: String(reply.notes || "").slice(0, 300),
    sources,
  };
}

const NEWS_SYSTEM = "You find real, recent science news for parents of school children in India. Search the web. Report 2-3 stories from the last few weeks from reliable sources (space agencies, science journals' news pages, universities, major newspapers): for each, what was found, who found it, and when, in plain words. Never add anything the sources don't say.";

/** The "news needs sources" guard: no search provider, or no source URLs = no news article. */
export async function findNews({ search = searchWeb, log = () => {} } = {}) {
  if (search === searchWeb && !searchProvider()) throw new Error("Science news needs an AI with web search (an Anthropic, OpenAI or Gemini key): never invented news. Pick another topic for this article.");
  log("  searching the web for this week's science news…");
  const r = await search({ query: `latest science news this week explained for school children and parents (India)`, system: NEWS_SYSTEM });
  const urls = [...new Set((r.urls || []).filter((u) => /^https?:\/\//.test(u)))].slice(0, 8);
  if (!urls.length || !String(r.text || "").trim()) throw new Error("The web search came back without sources, so there's no news article this week (never invented news).");
  return { text: String(r.text).slice(0, 6000), urls };
}

// ── The weekly digest ───────────────────────────────────────────────────────
const DIGEST_SYSTEM = `You write SkillStar's weekly digest email for parents who asked for it. SkillStar is a learning app for Indian children (LKG to Class 12), exam practice that feels like play, with Baba the AI tutor.
Rules: warm, short and useful; speak to parents; simple English. Only the items and facts given: never invent an article, a feature, a date or a number. Credits never in rupees. No urgency, countdowns or fear; no promised marks or ranks; no "best".
Time: parents read this email at the send time given, which can be weeks from now. Write for that moment. A day marked "already past" is over: past tense, invite them to share its story now, never "coming up", "get ready", "on the day" or "that day". Never an offer or event that isn't in the facts, and no seasonal greeting for a season that is over by then.
Body: plain text (no HTML, no Markdown headings), paragraphs separated by a blank line. A two-line hello, then one short paragraph per article or guide ending with its full link (https://skillstar.in/...), then a short "What's on at SkillStar" paragraph from the facts given (skip it if there are none), then a kind sign-off from the SkillStar team. 150-350 words.
Reply with ONLY one JSON object: {"subject": "≤ 70 characters", "preheader": "≤ 140 characters", "heading": "≤ 80 characters", "body": "...", "ctaLabel": "≤ 30 characters", "ctaUrl": "one https://skillstar.in/... link from the items"}`;

async function digestProblems(reply, allowed, when) {
  const p = [];
  const subject = String(reply?.subject || "");
  const body = String(reply?.body || "");
  if (subject.length < 5 || subject.length > 90) p.push("The subject needs 5 to 90 characters.");
  if (String(reply?.preheader || "").length > 160) p.push("The preheader is over 160 characters.");
  if (words(body) < 80) p.push("The body needs at least 80 words.");
  if (/<\/?[a-z][^>]*>/i.test(body)) p.push("Plain text only: no HTML.");
  const links = body.match(/https?:\/\/[^\s)]+/g) || [];
  const bad = links.filter((l) => !allowed.some((a) => l.replace(/[.,]$/, "") === a));
  if (bad.length) p.push(`Only these links may appear: ${allowed.join(", ")}. Not: ${bad.join(", ")}.`);
  if (reply?.ctaUrl && !allowed.includes(reply.ctaUrl)) p.push(`ctaUrl must be one of: ${allowed.join(", ")}.`);
  const r = await checkCopy({ texts: [subject, String(reply?.preheader || ""), String(reply?.heading || ""), body, String(reply?.ctaLabel || "")] });
  for (const e of r.errors) p.push(`${e.message}${e.match ? ` ("${e.match}")` : ""}`);
  p.push(...staleDates([subject, reply?.preheader, reply?.heading, body].filter(Boolean).join("\n"), when));
  return p;
}

/** When a digest reaches parents: its planned time, or now if that has passed (it was held back). */
const sendTime = (item) => Math.max(Date.parse(item.plannedFor) || 0, Date.now());

/** The saved digest as it would read at `at`: refuses one that is out of date by then (drafted early, or held back for weeks). */
async function assertDigestInDate(item, at) {
  const draft = (await skillstar.listNewsletters()).find((n) => n.id === item.skillstarId);
  if (!draft) return;
  const stale = staleDates([draft.subject, draft.preheader, draft.heading, draft.body].filter(Boolean).join("\n"), { at, days: item.days || [] });
  if (stale.length) throw new Error(`The digest would be out of date: ${stale.join(" ")} ✨ Redraft it, or fix it in SkillStar's admin.`);
}

/**
 * What's on at SkillStar, as plain facts (credits as credits, dates in India time). `at` is when people read it:
 * what has ended by then is left out, and so is anything only known for this week. `events` have dates or are new;
 * `always` is there every week.
 */
export async function whatsOnAt(at = Date.now()) {
  const live = await loadLive().catch(() => null);
  if (!live) return { events: [], always: [] };
  const facts = [];
  const always = [];
  const sameWeek = mondayOf(istYmd(at)) === mondayOf(istYmd());
  const status = (x, open) => (utcMs(x.startsAt) <= at ? open : "coming");
  const dates = (x) => `${sayDay(istYmd(utcMs(x.startsAt)))} to ${sayDay(istYmd(utcMs(x.endsAt) - 1))}`; // one ending at midnight ends the day before
  const on = (list) => (list || []).filter((x) => stillOn(utcMs(x.endsAt), at));
  for (const p of on(live.promotions)) facts.push(`${p.emoji || "🎉"} ${p.title}: ${p.credits ? `${p.credits} bonus credits for every family` : "wishes for every family (no credits)"}${p.hasBadge ? ", and a day badge for children who practise" : ""} (${status(p, "running now")}, ${dates(p)})${p.message ? `. ${p.message}` : ""}`);
  for (const g of on(live.grandTests)) facts.push(`📝 Grand test “${g.title}”${g.examFamily ? ` (${g.examFamily})` : ""} for ${(g.classes || []).join(", ") || "several classes"}, ${status(g, "open now")} (${dates(g)}), free while it's live`);
  for (const n of (live.newContent || []).filter((x) => (x.publishedAt ? stillNew(utcMs(x.publishedAt), at) : sameWeek)).slice(0, 5)) facts.push(`🆕 New on SkillStar: ${n.name}${n.examFamily && n.examFamily !== n.name ? ` (${n.examFamily})` : ""}${n.classes?.length ? ` for ${n.classes.join(", ")}` : ""}`);
  if (sameWeek && live.classGroups?.enabled && live.classGroups.activeClasses) always.push(`👩‍🏫 Class groups: ${live.classGroups.activeClasses} classes practising together this week`);
  if (live.referral?.inviteCredits) always.push(`💌 Invite another family: both families get ${live.referral.inviteCredits} credits once they've confirmed their email and taken a first test`);
  return { events: facts, always };
}
export async function whatsOnFacts({ at = Date.now() } = {}) {
  const { events, always } = await whatsOnAt(at);
  return [...events, ...always];
}

async function draftDigest(item, { ask, provider, log }) {
  const site = settings.siteUrl.replace(/\/$/, "");
  const at = sendTime(item);
  const moment = sendMoment(at, item.days || []);
  const week = (await listContent({ from: istAt(item.weekOf, "00:00"), to: istAt(addDays(item.weekOf, 6), "23:59") })).filter((i) => ["blog", "guide"].includes(i.kind) && i.linkPath && ["drafted", "approved", "published"].includes(i.status));
  const articles = week.map((i) => ({ kind: i.kind, title: i.title, description: i.description || "", url: `${site}${i.linkPath}`, published: i.status === "published", past: !!i.day && i.day.date < istYmd(at) ? `(${i.day.name} was on ${sayDay(i.day.date)}, already past)` : "" }));
  const facts = await whatsOnFacts({ at });
  const allowed = [...articles.map((a) => a.url), `${site}/`, `${site}/blog`, `${site}/guides`];
  const text = [
    `Sent to parents on: ${moment.says}`,
    `This week's articles and guide (in order):\n${articles.map((a) => `- ${a.kind}: “${a.title}” ${[a.description, a.past, a.url].filter(Boolean).join(" ")}`).join("\n") || "- none this week: write a short note with one practical tip instead"}`,
    moment.days.length ? `The week's special days (add a short “This week's special days” part, one line each, kind and simple):\n${moment.days.map((d) => `- ${d.name} (${d.said}, ${d.when} when this is read): ${d.note}`).join("\n")}` : "",
    `What's on at SkillStar (facts from SkillStar, use only these):\n${facts.map((f) => `- ${f}`).join("\n") || "- nothing: leave this part out"}`,
    item.ownerNote ? `The owner's note: ${item.ownerNote}` : "",
  ].filter(Boolean).join("\n\n");
  log("  writing the weekly digest…");
  const reply = await askUntilClean({ ask, provider, system: DIGEST_SYSTEM, text, problems: (r) => digestProblems(r, allowed, { at, days: item.days || [] }), log });
  const payload = {
    subject: String(reply.subject).trim().slice(0, 90),
    preheader: String(reply.preheader || "").trim().slice(0, 160),
    heading: String(reply.heading || "").trim().slice(0, 120),
    body: String(reply.body).trim(),
    ctaLabel: reply.ctaUrl ? String(reply.ctaLabel || "Read on SkillStar").trim().slice(0, 40) : "",
    ctaUrl: reply.ctaUrl ? String(reply.ctaUrl) : "",
  };
  const saved = item.skillstarId ? await skillstar.updateNewsletter(item.skillstarId, payload) : await skillstar.createNewsletter(payload);
  log(`  ✓ digest draft saved in SkillStar`);
  return { skillstarId: saved.id, slug: saved.slug || null, title: payload.subject, description: payload.preheader, links: articles.map((a) => a.url.slice(site.length)), linkPath: null, checks: null };
}

// ── The monthly challenge ───────────────────────────────────────────────────
const CHALLENGE_SYSTEM = `You set SkillStar's monthly social media challenge: ONE original puzzle that a parent and child (roughly Classes 3-8) can solve together. Families answer in a comment on Instagram, Facebook or YouTube, with their SkillStar ID.
Rules: original (never copied from an exam paper); exactly one right answer that is short (a number, a word or a short phrase) so comments can be checked; work the answer out twice; kind, playful wording for parents; no trick that depends on wording; no urgency; never ask for likes, follows or shares.
Reply with ONLY one JSON object: {"title": "3-60 characters, e.g. 'The missing number challenge'", "question": "the puzzle, ≤ 300 characters", "answer": "the short answer", "alsoAccept": ["other ways to write the same answer, e.g. '12' and 'twelve'"], "explanation": "one or two sentences: why", "notes": "for the owner: how you checked the answer"}`;

async function challengeProblems(reply) {
  const p = [];
  const title = String(reply?.title || "").trim();
  const question = String(reply?.question || "").trim();
  const answer = String(reply?.answer || "").trim();
  if (title.length < 3 || title.length > 80) p.push("The title needs 3 to 80 characters.");
  if (question.length < 10 || question.length > 400) p.push("The question needs 10 to 400 characters.");
  if (!answer || answer.length > 40) p.push("The answer must be short (a number, a word or a short phrase, ≤ 40 characters).");
  if (!String(reply?.explanation || "").trim()) p.push("Explain the answer in one or two sentences.");
  const r = await checkCopy({ texts: [title, question, String(reply?.explanation || "")] });
  for (const e of r.errors) p.push(`${e.message}${e.match ? ` ("${e.match}")` : ""}`);
  return p;
}

const sayIst = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** The "how to enter" text: answering only, never likes, follows or shares (root CLAUDE.md rewards rule). */
export function howToEnter({ endsAt, maxWinners = 1 }) {
  return `Comment your answer on our challenge post on Instagram, Facebook or YouTube, with your family's SkillStar ID (a parent finds it in the SkillStar app or website: Parent settings → Your SkillStar ID). One entry per family; open until ${sayIst(endsAt)} IST. The first ${maxWinners} correct ${maxWinners === 1 ? "answer" : "answers"} with a valid SkillStar ID win the prize (one prize per family). Entering is only by answering: you never need to like, follow or share anything.`;
}

/** The fields SkillStar's challenge draft takes (contract: Challenge + answer, answer_explanation, requires_skillstar_id). */
export function challengePayload(c) {
  const answer = [c.answer, ...(c.alsoAccept || [])].map((a) => String(a).trim()).filter(Boolean);
  return {
    title: String(c.title).trim().slice(0, 100),
    kind: "puzzle",
    summary: String(c.question).trim().slice(0, 600),
    howToEnter: howToEnter(c),
    rules: c.rules || "",
    platforms: c.platforms || ["instagram", "facebook", "youtube"],
    aiAllowed: false,
    prizeCredits: Math.max(0, Math.min(1000, Math.round(Number(c.prizeCredits) || 0))),
    maxWinners: Math.max(1, Math.min(100, Math.round(Number(c.maxWinners) || 1))),
    startsAt: new Date(c.startsAt).toISOString(),
    endsAt: new Date(c.endsAt).toISOString(),
    answer: [...new Set(answer)].join(" | ").slice(0, 200),
    answerExplanation: String(c.explanation || "").trim().slice(0, 600),
    requiresSkillstarId: true,
  };
}

async function draftChallenge(item, { ask, provider, log }) {
  const taken = (await skillstar.listChallenges().catch(() => [])).map((c) => `${c.title}: ${c.summary || ""}`);
  log("  setting the challenge puzzle…");
  const reply = await askUntilClean({
    ask,
    provider,
    system: CHALLENGE_SYSTEM,
    text: [`Set: ${item.brief}`, item.ownerNote ? `The owner's note: ${item.ownerNote}` : "", taken.length ? `Earlier challenges (don't repeat):\n${taken.map((t) => `- ${t}`).join("\n")}` : ""].filter(Boolean).join("\n\n"),
    problems: challengeProblems,
    log,
  });
  const c = { ...item, title: reply.title, question: reply.question, answer: reply.answer, alsoAccept: Array.isArray(reply.alsoAccept) ? reply.alsoAccept.slice(0, 5) : [], explanation: reply.explanation };
  const payload = challengePayload(c);
  const saved = item.skillstarId ? await skillstar.updateChallenge(item.skillstarId, payload) : await skillstar.createChallenge(payload);
  log(`  ✓ challenge draft saved in SkillStar (${saved.slug})`);
  return { skillstarId: saved.id, slug: saved.slug, title: saved.title || c.title, question: c.question, answer: payload.answer, explanation: c.explanation, linkPath: `/challenges/${saved.slug}`, aiNotes: String(reply.notes || "").slice(0, 300) };
}

// ── Drafting (AI) and saving a draft written elsewhere (Claude over MCP) ────
async function claimDrafting(id) {
  const stale = new Date(Date.now() - 30 * 60_000);
  return (await items()).findOneAndUpdate(
    { _id: id, status: { $in: ["planned", "drafted"] }, $or: [{ drafting: { $ne: true } }, { draftingAt: { $lt: stale } }] },
    { $set: { drafting: true, draftingAt: now() } },
    { returnDocument: "after" },
  );
}

async function finishDraft(id, result, by) {
  const r = await (await items()).findOneAndUpdate(
    { _id: id },
    { $set: { ...result, status: "drafted", lastError: null, note: "", updatedAt: now() }, $unset: { drafting: "", draftingAt: "" }, $push: { history: { at: now(), by, event: "drafted in SkillStar" } } },
    { returnDocument: "after" },
  );
  const item = out(r);
  await linkPosts(item);
  return item;
}

/** ✨ Draft: the AI writes the item and saves it as a SkillStar DRAFT (never published here). */
export async function draftItem(id, { ask = askVisionJson, provider = makerProvider(), log = () => {}, redraft = false, search = searchWeb } = {}) {
  const item = await getItem(id);
  if (!connected()) {
    await log2(id, CONNECT_HELP);
    throw new Error(CONNECT_HELP);
  }
  if (["published", "sent"].includes(item.status)) throw new Error(`“${item.title || item.topic}” is already ${item.status}: it stays as it is.`);
  if (item.status === "drafted" && !redraft) throw new Error("It's drafted already: ✨ Redraft writes it again.");
  if (ask === askVisionJson && !provider) throw new Error(NO_WRITER);
  if (!(await claimDrafting(id))) throw new Error("It's being drafted already.");
  try {
    const opts = { ask, provider, log, search };
    const result = item.kind === "newsletter" ? await draftDigest(item, opts) : item.kind === "challenge" ? await draftChallenge(item, opts) : await draftArticle(item, opts);
    return await finishDraft(id, result, `maker (${provider || "agent"})`);
  } catch (err) {
    await (await items()).updateOne({ _id: id }, { $set: { lastError: err.message, updatedAt: now() }, $unset: { drafting: "", draftingAt: "" } });
    throw err;
  }
}

async function log2(id, note) {
  await (await items()).updateOne({ _id: id }, { $set: { note, updatedAt: now() } });
}

/**
 * Claude (MCP save_content_draft) wrote the item itself: the same checks, then a SkillStar DRAFT.
 * Never publishes or sends.
 */
export async function saveDraft(id, fields, { by = "claude" } = {}) {
  const item = await getItem(id);
  if (!connected()) throw new Error(CONNECT_HELP);
  if (["published", "sent"].includes(item.status)) throw new Error(`It's already ${item.status}.`);
  let result;
  const fail = (p) => {
    if (p.length) throw new Error(`Not saved: ${p.join(" ")}`);
  };
  if (!(await claimDrafting(id))) throw new Error("It's being drafted already.");
  try {
    if (item.kind === "newsletter") {
      const site = settings.siteUrl.replace(/\/$/, "");
      fail(await digestProblems(fields, [...(fields.links || []), `${site}/`, `${site}/blog`, `${site}/guides`, ...((fields.body || "").match(/https:\/\/skillstar\.in\/(?:blog|guides)\/[a-z0-9-]+/g) || [])], { at: sendTime(item), days: item.days || [] }));
      const payload = { subject: fields.subject, preheader: fields.preheader || "", heading: fields.heading || "", body: fields.body, ctaLabel: fields.ctaUrl ? fields.ctaLabel || "Read on SkillStar" : "", ctaUrl: fields.ctaUrl || "" };
      const saved = item.skillstarId ? await skillstar.updateNewsletter(item.skillstarId, payload) : await skillstar.createNewsletter(payload);
      result = { skillstarId: saved.id, slug: saved.slug || null, title: payload.subject, description: payload.preheader, links: ((fields.body || "").match(/https:\/\/skillstar\.in(\/(?:blog|guides)\/[a-z0-9-]+)/g) || []).map((u) => u.replace(/^https:\/\/skillstar\.in/, "")) };
    } else if (item.kind === "challenge") {
      fail(await challengeProblems(fields));
      const c = { ...item, ...fields };
      const payload = challengePayload(c);
      const saved = item.skillstarId ? await skillstar.updateChallenge(item.skillstarId, payload) : await skillstar.createChallenge(payload);
      result = { skillstarId: saved.id, slug: saved.slug, title: saved.title || c.title, question: c.question, answer: payload.answer, explanation: c.explanation, linkPath: `/challenges/${saved.slug}` };
    } else {
      const kind = item.kind === "blog" ? "blog" : "guide";
      const existing = await skillstar.listGuides(kind).catch(() => []);
      const taken = (existing || []).filter((g) => g.id !== item.skillstarId).map((g) => g.title);
      fail(await articleProblems(fields, { taken, examNamed: item.exam?.name }));
      const payload = { title: fields.title, description: fields.description, body: fields.body, faq: fields.faq, examFamilies: fields.examFamilies || [] };
      const saved = item.skillstarId ? await skillstar.updateGuide(item.skillstarId, payload) : await skillstar.createGuide({ ...payload, kind });
      result = { skillstarId: saved.id, slug: saved.slug, title: saved.title, description: payload.description, linkPath: `/${kind === "blog" ? "blog" : "guides"}/${saved.slug}`, checks: saved.checks || null, socialHook: String(fields.socialHook || "").slice(0, 120) };
    }
    return await finishDraft(id, result, by);
  } catch (err) {
    await (await items()).updateOne({ _id: id }, { $set: { lastError: err.message }, $unset: { drafting: "", draftingAt: "" } });
    throw err;
  }
}

// ── The owner's click: publish / send ───────────────────────────────────────
/**
 * Publish a blog post or guide, send the digest (with the opt-in push), or publish a challenge.
 * ONLY the Content / Challenges tab's button calls this (server.mjs), never the maker or MCP.
 * One action per click: an atomic claim on the item (status drafted, no claim yet).
 */
export async function publishItem(id, { by = "you" } = {}) {
  const item = await getItem(id);
  if (!connected()) throw new Error(CONNECT_HELP);
  if (item.status === "planned" || !item.skillstarId) throw new Error("Draft it first (✨ Draft), then read it before publishing.");
  if (!["drafted", "approved"].includes(item.status)) throw new Error(`It's already ${item.status}.`);
  if (item.kind === "newsletter") {
    for (const p of item.links || []) {
      const r = await linkReady(p);
      if (!r.ok) throw new Error(`The digest links ${p}, which isn't published yet: publish it first, or ✨ Redraft the digest.`);
    }
    await assertDigestInDate(item, Date.now());
  }
  const action = item.kind === "newsletter" ? "sending" : "publishing";
  const claimed = await (await items()).findOneAndUpdate({ _id: id, status: { $in: ["drafted", "approved"] }, claim: { $exists: false } }, { $set: { claim: { action, at: now(), by } } });
  if (!claimed) throw new Error(`It's already being ${action === "sending" ? "sent" : "published"} (one click is enough).`);
  try {
    let saved;
    let status = "published";
    if (item.kind === "newsletter") {
      saved = await skillstar.sendNewsletter(item.skillstarId, { push: true });
      status = "sent";
    } else if (item.kind === "challenge") {
      saved = await skillstar.publishChallenge(item.skillstarId);
    } else {
      saved = await skillstar.publishGuide(item.skillstarId);
    }
    const slug = saved?.slug || item.slug;
    const linkPath = item.kind === "newsletter" ? (slug ? `/newsletter/${slug}` : null) : item.kind === "challenge" ? `/challenges/${slug}` : `/${item.kind === "blog" ? "blog" : "guides"}/${slug}`;
    const r = await (await items()).findOneAndUpdate(
      { _id: id },
      { $set: { status, slug, linkPath: linkPath || item.linkPath, liveUrl: linkPath ? `${settings.siteUrl.replace(/\/$/, "")}${linkPath}` : null, publishedAt: now(), lastError: null, updatedAt: now() }, $unset: { claim: "", nextTryAt: "" }, $push: { history: { at: now(), by, event: status === "sent" ? "sent (email + opt-in push)" : "published" } } },
      { returnDocument: "after" },
    );
    publicRefreshAt.value.clear();
    return out(r);
  } catch (err) {
    await (await items()).updateOne({ _id: id }, { $set: { lastError: err.message, updatedAt: now() }, $unset: { claim: "" } });
    throw err;
  }
}

// ── ✅ Approve, then it goes out at its planned time (owner's request 2026-11-14) ──
// Like posts: the owner's Approve click is the decision; the scheduler (server.mjs tick, same
// "Scheduler on" switch) publishes the blog / guide / challenge or sends the digest at
// `plannedFor` through publishItem (same one-shot claim). Never approved by the AI or MCP.
const RETRY_MS = 15 * 60_000;

export async function approveItem(id, { by = "you" } = {}) {
  const item = await getItem(id);
  if (!connected()) throw new Error(CONNECT_HELP);
  if (item.status === "planned" || !item.skillstarId) throw new Error("Draft it first (✨ Draft), then read it before approving.");
  if (item.status !== "drafted") throw new Error(`It's already ${item.status}.`);
  if (["blog", "guide"].includes(item.kind)) {
    const draft = await skillstar.getGuide(item.skillstarId);
    const errors = draft?.checks?.errors || [];
    if (errors.length) throw new Error(`SkillStar won't publish it yet: ${errors.join(" ")} ✨ Redraft it, or fix it in SkillStar's admin.`);
  }
  if (item.kind === "newsletter") await assertDigestInDate(item, sendTime(item));
  const r = await (await items()).findOneAndUpdate(
    { _id: id, status: "drafted", claim: { $exists: false }, drafting: { $ne: true } },
    { $set: { status: "approved", approvedAt: now(), approvedBy: by, lastError: null, updatedAt: now() }, $unset: { nextTryAt: "" }, $push: { history: { at: now(), by, event: `approved for ${item.plannedFor}` } } },
    { returnDocument: "after" },
  );
  if (!r) throw new Error("It changed meanwhile (being drafted or published): reload and try again.");
  return out(r);
}

export async function unapproveItem(id, { by = "you" } = {}) {
  const r = await (await items()).findOneAndUpdate(
    { _id: id, status: "approved", claim: { $exists: false } },
    { $set: { status: "drafted", updatedAt: now() }, $unset: { approvedAt: "", approvedBy: "", nextTryAt: "" }, $push: { history: { at: now(), by, event: "approval taken back" } } },
    { returnDocument: "after" },
  );
  if (!r) throw new Error("It isn't waiting as approved any more (published already, or going out right now).");
  return out(r);
}

/** Approved items whose time has come (and that aren't waiting after a failed try). */
export async function dueItems(at = new Date()) {
  const list = await (await items()).find({ status: "approved", claim: { $exists: false } }).toArray();
  return list.filter((i) => Date.parse(i.plannedFor) <= at.getTime() && !(i.nextTryAt && new Date(i.nextTryAt) > at)).map(out);
}

// A failed item is tried again every 15 minutes, but only its first hour is worth keeping the host awake for:
// a digest linking an unpublished guide retried for days and the host never slept (found 2026-12-28).
// After that it is still tried whenever the Studio is on.
const RETRY_AWAKE_MS = 60 * 60_000;

/** The earliest approved item still to go out (wakes the AWS host). */
export async function nextApprovedAt() {
  const list = (await (await items()).find({ status: "approved" }).toArray()).filter((i) => !i.nextTryAt || new Date(i.nextTryAt).getTime() - Date.parse(i.plannedFor) <= RETRY_AWAKE_MS);
  const times = list.map((i) => Math.max(Date.parse(i.plannedFor), i.nextTryAt ? new Date(i.nextTryAt).getTime() : 0)).filter(Number.isFinite);
  return times.length ? new Date(Math.min(...times)) : null;
}

const publishingDue = perApp(() => false);
export const contentPublishing = () => publishingDue.value;

/** Scheduler: publish / send every approved item that's due. A failure waits 15 minutes and stays approved. */
export async function publishDueContent({ log = () => {}, at = new Date() } = {}) {
  if (publishingDue.value) return [];
  publishingDue.value = true;
  const done = [];
  try {
    for (const item of await dueItems(at)) {
      try {
        const r = await publishItem(item.id, { by: "scheduler" });
        log(`✅ ${item.kind} “${item.title || item.topic}” ${r.status}`);
        done.push(r);
      } catch (err) {
        log(`✗ ${item.kind} “${item.title || item.topic}”: ${err.message} (trying again in 15 minutes)`);
        await (await items()).updateOne({ _id: item.id, status: "approved" }, { $set: { lastError: err.message, nextTryAt: new Date(at.getTime() + RETRY_MS), updatedAt: now() } });
      }
    }
  } finally {
    publishingDue.value = false;
  }
  return done;
}

/** Preview of the SkillStar draft (for the Content tab). */
export async function previewItem(id) {
  const item = await getItem(id);
  if (!item.skillstarId) return { item, draft: null };
  if (!connected()) return { item, draft: null, error: CONNECT_HELP };
  try {
    if (item.kind === "newsletter") return { item, draft: (await skillstar.listNewsletters()).find((n) => n.id === item.skillstarId) || null };
    if (item.kind === "challenge") return { item, draft: (await skillstar.listChallenges()).find((c) => c.id === item.skillstarId) || null };
    return { item, draft: await skillstar.getGuide(item.skillstarId) };
  } catch (err) {
    return { item, draft: null, error: err.message };
  }
}

// ── Links: social posts wait for their page ─────────────────────────────────
const publicRefreshAt = perApp(() => new Map());
const LINKED = /^\/(blog|guides|challenges|newsletter)\/([a-z0-9-]+)$/;

// The website pre-renders /blog, /guides, /challenges and /newsletter pages at build time, and
// a direct link to one that isn't built yet answers "Access Denied" (SkillStar now rebuilds
// on publish, ~5 minutes). So a post also waits until its page really opens on the live site.
// Once a page has opened it's remembered; tests swap the probe with setPageProbe.
const liveSeen = perApp(() => new Set());
async function fetchPageLive(linkPath) {
  if (liveSeen.value.has(linkPath)) return true;
  try {
    const res = await fetch(`${settings.siteUrl.replace(/\/$/, "")}${linkPath}`, { redirect: "follow", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "DhilTechStudio/1.0 (link check)" } });
    if (res.ok) liveSeen.value.add(linkPath);
    return res.ok;
  } catch {
    return false;
  }
}
let pageLive = fetchPageLive;
export const setPageProbe = (fn) => (pageLive = fn || fetchPageLive);

async function published(linkPath, area, slug) {
  const item = await (await items()).findOne({ linkPath });
  if (item && ["published", "sent"].includes(item.status)) return true;
  const load = { blog: loadBlog, guides: loadGuides, challenges: loadChallengesAll, newsletter: loadNewsletters }[area];
  if ((await load()).some((x) => x.slug === slug)) return true;
  // Just published in SkillStar's admin? Look again, at most every two minutes per area.
  if (Date.now() - (publicRefreshAt.value.get(area) || 0) > 120_000) {
    publicRefreshAt.value.set(area, Date.now());
    if ((await load({ refresh: true })).some((x) => x.slug === slug)) return true;
  }
  return false;
}

export async function linkReady(linkPath) {
  const m = LINKED.exec(linkPath || "");
  if (!m) return { ok: true };
  const [, area, slug] = m;
  if (!(await published(linkPath, area, slug))) {
    const what = { blog: "Publish the blog in the Content tab first.", guides: "Publish the guide in the Content tab first.", challenges: "Publish the challenge in the Challenges tab first.", newsletter: "Send the digest in the Content tab first (its page appears once it has gone out)." }[area];
    return { ok: false, rule: "link-unpublished", message: `This post links ${linkPath}, which isn't published yet. ${what}` };
  }
  if (!(await pageLive(linkPath))) {
    return { ok: false, rule: "link-building", message: `${linkPath} is published, but the website is still building its page (usually about 5 minutes). The post waits and goes out once the page opens.` };
  }
  return { ok: true };
}

/** Everything that must be true before a post goes out (publish/index.mjs and checkPost). */
export async function postGate(post) {
  const link = await linkReady(post.linkPath);
  if (!link.ok) return link;
  if (post.theme === "challenge-launch" && !post.linkPath) return { ok: false, rule: "challenge-link", message: "Link this post to its challenge's rules page: draft and publish the challenge in the 🏆 Challenges tab first." };
  if (post.theme === "challenge-results" && post.contentId) {
    const item = await getItem(post.contentId).catch(() => null);
    if (item?.endsAt && Date.parse(item.endsAt) > Date.now()) return { ok: false, rule: "challenge-open", message: "The challenge is still open: this post gives the answer away. It goes out after the challenge closes." };
    if (item?.skillstarId && connected()) {
      const ch = (await skillstar.listChallenges().catch(() => [])).find((c) => c.id === item.skillstarId);
      const winners = ch ? Number(ch.winnerCount ?? ch.winners ?? 0) : null;
      const correct = ch ? Number(ch.correctCount ?? 0) : 0;
      if (ch && winners === 0 && correct > 0) return { ok: false, rule: "challenge-winners", message: "Award the winners in the 🏆 Challenges tab first: this post says the winners have been messaged." };
    }
  }
  return { ok: true };
}

/** A drafted item's link reaches the social posts made for it that are still ideas or drafts. */
export async function linkPosts(item) {
  if (!item?.linkPath) return 0;
  let n = 0;
  for (const p of await listPosts({ status: ["idea", "draft"] })) {
    if (p.contentId !== item.id || p.linkPath === item.linkPath) continue;
    await updatePost(p.id, { linkPath: item.linkPath }, { by: "content", event: `linked to ${item.linkPath}` }).catch(() => {});
    n += 1;
  }
  return n;
}

/** For studio_brief: the content plan around today (what's coming, what each post links). */
export async function contentBrief() {
  const list = await listContent({ from: istAt(addDays(istYmd(), -7), "00:00"), to: istAt(addDays(istYmd(), 21), "23:59") });
  return list.map((i) => ({ id: i.id, kind: i.kind, plannedFor: i.plannedFor, status: i.status, topic: i.topic, title: i.title || null, linkPath: i.linkPath || null, ...(i.kind === "challenge" ? { startsAt: i.startsAt, endsAt: i.endsAt, prizeCredits: i.prizeCredits, maxWinners: i.maxWinners } : {}), lastError: i.lastError || null }));
}
