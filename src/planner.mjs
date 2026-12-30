// plan_week: fills a week with "idea" posts from the social media plan's weekly rhythm
// (socialPlan.WEEK: day, time, pillar, format, platforms; a day may hold several slots), each
// with a brief Claude or the maker turns into posters / reels. It also plans the week's Content
// items (src/content.mjs: blog A/B, the guide, the digest, the monthly challenge) and links the
// posts made for them (`contentId`). Monthly: the first Monday's puzzle becomes the challenge
// launch, the third Monday's its results. Important days (confirmed dates only) add a wishes
// poster and a reel. Existing posts are matched by date + time (or slot), never by date alone.
// English by default; Malayalam only when the owner asks (langs).
import { addDays, istAt, istKey, istYmd, isFirstMonday, isThirdMonday, mondayOf, utcMs, weekdayOf, weekIndex } from "./dates.mjs";
import { challengeIdFor, examForWeek, getItem, planContentWeek, whatsOnAt } from "./content.mjs";
import { loadChallenges, loadTalentExams, loadTalentResults, loadLive } from "./facts.mjs";
import { occurrences } from "./importantDays.mjs";
import { createPost, listPosts } from "./queue.mjs";
import { sayDay, stillOn } from "./sendDate.mjs";
import { settings } from "./config.mjs";
import { CHALLENGE_SLOTS, DAY_SLOTS, DEMO_FEATURES, GK_TOPICS, PUZZLE_CLASSES, PUZZLE_SUBJECTS, slotExtras, slotsFor, TALENT_ANGLES, TALENT_SLOTS, trickFor, WEEK, WHATS_ON_EVERGREEN } from "./socialPlan.mjs";
import { talentExamOut } from "./studio.mjs";
import { has } from "./brand.mjs";
import { genericPosts } from "./genericPlan.mjs";

const TALENT_PHASE = { coming_soon: "announced", registration_open: "registration open", registration_closed: "registration closed, exam coming", live: "exam days now" };
const day = (s) => (s ? String(s).slice(0, 10) : "");

// Settings → Plan → focus (owner's option 2026-11-23, off by default): puzzles for one group only,
// e.g. "Class 3, Class 4, Class 5, Class 6" + "Maths". Blank = every class and subject in turn.
const listSetting = (raw) => String(raw || "").split(",").map((x) => x.trim()).filter(Boolean);
export function puzzleRotation() {
  const classes = listSetting(settings.plan?.focusClasses);
  const subjects = listSetting(settings.plan?.focusSubjects);
  return { classes: classes.length ? classes : PUZZLE_CLASSES, subjects: subjects.length ? subjects : PUZZLE_SUBJECTS, focused: !!(classes.length || subjects.length) };
}

/** Before this Monday: how many posts each weekly slot had (a series' next number), and the smart
 *  tricks already made (their notes, newest first), so a trick is never repeated. */
async function slotHistory(monday) {
  const before = Date.parse(`${monday}T00:00:00+05:30`);
  const counts = {};
  const tricks = [];
  for (const p of await listPosts()) {
    // A one-off smart trick (queue_post with theme "tricks", no slot) counts as the series too.
    const slot = p.slot || (p.theme === "tricks" ? "mon-trick" : null);
    if (!slot || p.status === "rejected" || !p.date || Date.parse(p.date) >= before) continue;
    counts[slot] = (counts[slot] || 0) + 1;
    if (slot === "mon-trick" && p.status !== "idea") tricks.push({ at: p.date, what: String(p.notes || p.title).replace(/\s+/g, " ").slice(0, 140) });
  }
  tricks.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { counts, tricksDone: tricks.slice(0, 30).map((t) => t.what) };
}

const sayIst = (iso) => sayDay(istYmd(utcMs(iso)));
const sayEnd = (iso) => sayDay(istYmd(utcMs(iso) - 1)); // one ending at midnight ends the day before

/** Where a Talent Exam edition will stand at `at` (SkillStar's own rules, talent_exam_service.phase); null once it's over. */
function talentPhaseAt(e, at) {
  const [opens, closes] = [utcMs(e.registrationOpensAt), utcMs(e.registrationClosesAt)];
  const starts = (e.slots || []).map((s) => utcMs(s.startsAt)).filter(Number.isFinite);
  if (![opens, closes, ...starts].some(Number.isFinite)) return e.phase; // no dates yet: only announced
  if (at < opens) return "coming_soon";
  if (at <= closes) return "registration_open";
  if (!starts.length || at < Math.min(...starts)) return "registration_closed";
  return at <= Math.max(...(e.slots || []).map((s) => utcMs(s.endsAt || s.startsAt)).filter(Number.isFinite)) ? "live" : null;
}

const RESULTS_NEWS_MS = 21 * 86_400_000; // as in facts.mjs loadTalentResults

/** "What's on" for the Saturday post, as it will be when the post goes out (`at`), not when it's planned: events
 *  first (facts from SkillStar only), else an evergreen feature. */
export async function whatsOnBrief(week, { at = Date.now() } = {}) {
  const facts = [];
  let linkPath = null;
  for (const e of await loadTalentExams().catch(() => [])) {
    const phase = talentPhaseAt(e, at);
    if (!phase) continue;
    const t = talentExamOut(e);
    const prizes = t.prizes.length ? `prizes per category: ${t.prizes.join("; ")}` : "prizes for the top places";
    facts.push(`SkillStar Talent Search Exam “${e.title}”: ${TALENT_PHASE[phase] || phase}${e.registrationOpensAt && e.registrationClosesAt ? `; registration ${sayIst(e.registrationOpensAt)} to ${sayEnd(e.registrationClosesAt)}` : ""}${t.examDays ? `; exam days ${t.examDays.first} to ${t.examDays.last}` : ""}; fee ${e.registrationFeeCredits} credits; ${prizes}; a certificate for everyone at the pass mark, a Certificate of Merit for every prize winner`);
    linkPath ||= "/talent-exam";
  }
  for (const r of await loadTalentResults().catch(() => [])) {
    if (!stillOn(utcMs(r.resultsPublishedAt) + RESULTS_NEWS_MS, at)) continue;
    facts.push(`Results are out for “${r.title}”: parents can see their child's result and certificate in the app (never name or picture any child, never a score)`);
    linkPath ||= "/talent-exam";
  }
  const { events, always } = await whatsOnAt(at).catch(() => ({ events: [], always: [] }));
  facts.push(...events);
  for (const c of await loadChallenges().catch(() => [])) {
    if ((c.phase === "open" || c.phase === "upcoming") && stillOn(utcMs(c.endsAt), at)) {
      facts.push(`SkillStar challenge “${c.title}” (${utcMs(c.startsAt) > at ? `opens ${sayIst(c.startsAt)}` : "open"}), until ${sayEnd(c.endsAt)}, ${c.prizeCredits} credits for up to ${c.maxWinners} winners, rules /challenges/${c.slug}`);
      linkPath ||= `/challenges/${c.slug}`;
    }
  }
  if (facts.length) return { text: `on ${sayDay(istYmd(at))}, when this post goes out (write for that day), lead with the first and mention at most three: ${[...facts, ...always].join(" · ")}`, linkPath };
  const feature = WHATS_ON_EVERGREEN[((week % WHATS_ON_EVERGREEN.length) + WHATS_ON_EVERGREEN.length) % WHATS_ON_EVERGREEN.length];
  return { text: `${feature}${always.length ? `. Only if the post is about it: ${always.join(" · ")}` : ""}`, linkPath: null };
}

/** Everything plan_week / plan_day need for one week (one call per week). `day`: the one planned, else its Saturday ("What's on"). */
export async function weekEnv(monday, { day: ymd = addDays(monday, 5) } = {}) {
  const week = weekIndex(monday);
  if (!has("content")) {
    const days = await occurrences(monday, addDays(monday, 6)).catch(() => []);
    const { counts: series } = await slotHistory(monday).catch(() => ({ counts: {} }));
    return { monday, week, exam: null, items: [], bySlot: {}, days, whatsOn: { text: "", linkPath: null }, live: null, challenge: null, talent: null, series, tricksDone: [] };
  }
  const exam = await examForWeek(monday);
  const { items } = await planContentWeek({ start: monday, exam });
  const days = await occurrences(monday, addDays(monday, 6)).catch(() => []);
  const whatsOn = await whatsOnBrief(week, { at: Date.parse(istAt(ymd, WEEK.find((s) => s.id === "sat-whatson").time)) });
  const live = await loadLive().catch(() => null);
  const talent = await talentForWeek(week);
  const { counts: series, tricksDone } = await slotHistory(monday).catch(() => ({ counts: {}, tricksDone: [] }));
  const bySlot = Object.fromEntries(items.map((i) => [i.slot, i]));
  // The third Monday's results post belongs to that month's challenge (planned on its first Monday).
  const firstMonday = addDays(monday, -14);
  const challenge = isFirstMonday(monday) ? bySlot.challenge : isThirdMonday(monday) ? await getItem(challengeIdFor(firstMonday)).catch(() => null) : null;
  return { monday, week, exam, items, bySlot, days, whatsOn, live, challenge, talent, series, tricksDone };
}

/** The Talent Exam edition the weekly posts promote (the soonest announced, open or running one), with
 *  this week's angle and its last exam day (posts stop after it). Null when none is announced. */
export async function talentForWeek(week) {
  const raw = (await loadTalentExams().catch(() => [])).slice();
  raw.sort((a, b) => String(a.registrationOpensAt || "").localeCompare(String(b.registrationOpensAt || "")));
  if (!raw[0]) return null;
  const { description, linkPath, ...facts } = talentExamOut(raw[0]);
  const lastStart = (raw[0].slots || []).map((s) => s.startsAt).filter(Boolean).sort().pop();
  return {
    ...facts,
    announcement: (description || "").slice(0, 400),
    angle: TALENT_ANGLES[((week % TALENT_ANGLES.length) + TALENT_ANGLES.length) % TALENT_ANGLES.length],
    lastYmd: lastStart ? istYmdOf(lastStart) : null,
    linkPath,
  };
}

const istYmdOf = (iso) => new Date(/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const endsText = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST" : "");
const challengeCtx = (c) => (c ? { title: c.title || null, question: c.question || null, answer: c.answer || null, explanation: c.explanation || null, prizeCredits: c.prizeCredits, maxWinners: c.maxWinners, endsAtText: endsText(c.endsAt) } : null);

/** The idea posts one date gets (inputs for createPost), in time order. */
export function postsForDate(ymd, env, { langs = "en", time, platforms } = {}) {
  if (!has("content")) return genericPosts(ymd, env, { langs, time, platforms });
  const { week, exam, bySlot, days, whatsOn, live, challenge, talent, series = {}, tricksDone = [] } = env;
  const rotation = puzzleRotation();
  const wd = weekdayOf(ymd);
  let slots = slotsFor(wd).map((s) => ({ ...s }));
  // Talent Exam (owner's request 2026-11-14): a poster on Thursday and a YouTube Short on Sunday every
  // week while an edition is announced, open or running, until its last exam day.
  if (talent && (!talent.lastYmd || ymd <= talent.lastYmd)) {
    for (const s of Object.values(TALENT_SLOTS)) if (s.day === wd) slots.push({ ...s, theme: "talent-exam" });
  }
  // Monthly challenge: launch on the first Monday, the answer on the third (in place of the carousel).
  // The launch is always a poster (instead of the carousel) plus a YouTube Short of the same puzzle.
  if (wd === 1 && challenge && isFirstMonday(ymd)) {
    slots = slots.map((s) => (s.id === "mon-puzzle" ? { ...CHALLENGE_SLOTS.launch, theme: "challenge-launch" } : s));
    slots.push({ ...CHALLENGE_SLOTS.short, theme: "challenge-launch" });
  }
  if (wd === 1 && challenge && isThirdMonday(ymd)) slots = slots.map((s) => (s.id === "mon-puzzle" ? { ...CHALLENGE_SLOTS.results, theme: "challenge-results" } : s));
  // Important days: a wishes poster and a reel about the day (the reel takes Wednesday's GK slot).
  for (const d of days.filter((x) => x.date === ymd)) {
    const bonus = (live?.promotions || []).find((p) => day(p.startsAt) <= ymd && day(p.endsAt) >= ymd);
    slots.push({ ...DAY_SLOTS.wishes, theme: "day", dayInfo: d, bonus: bonus ? { title: bonus.title, credits: bonus.credits, startsAt: bonus.startsAt, endsAt: bonus.endsAt } : null });
    const reel = { ...DAY_SLOTS.reel, theme: "day", dayInfo: d };
    const gk = slots.findIndex((s) => s.id === "wed-gk");
    if (gk >= 0) slots[gk] = { ...reel, time: slots[gk].time };
    else slots.push(reel);
  }
  // Puzzle class/subject by the slot's place in the week, so a skipped day never shifts the others.
  const puzzleSlots = WEEK.filter((s) => s.pillar === "puzzle");
  const guide = bySlot.guide?.guideKind === "exam" ? bySlot.guide : null;
  return slots
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((slot) => {
      const puzzle = Math.max(0, puzzleSlots.findIndex((s) => s.id === slot.id));
      const blogItem = slot.content === "blogA" ? bySlot["blog-a"] : slot.content === "blogB" ? bySlot["blog-b"] : null;
      const ctx = {
        cls: rotation.classes[(((week * 2 + puzzle) % rotation.classes.length) + rotation.classes.length) % rotation.classes.length],
        subject: rotation.subjects[(((week + puzzle) % rotation.subjects.length) + rotation.subjects.length) % rotation.subjects.length],
        exam: exam?.name || "IMO",
        feature: DEMO_FEATURES[week % DEMO_FEATURES.length],
        gk: GK_TOPICS[week % GK_TOPICS.length],
        ...trickFor(week),
        tricksDone,
        blog: blogItem ? { title: blogItem.title || null, description: blogItem.description || null, topic: blogItem.topic } : null,
        guide: guide ? guide.title || guide.topic : null,
        whatsOn: whatsOn.text,
        challenge: challengeCtx(challenge),
        day: slot.dayInfo,
        bonus: slot.bonus,
        talent,
      };
      const isExam = slot.pillar === "exam";
      let contentId = null;
      let linkPath;
      if (blogItem) {
        contentId = blogItem.id;
        linkPath = blogItem.linkPath || undefined;
      } else if (isExam && guide) {
        contentId = guide.id;
        linkPath = guide.linkPath || (exam?.slug ? `/exam-prep/${exam.slug}` : undefined);
      } else if (isExam && exam?.slug) linkPath = `/exam-prep/${exam.slug}`;
      else if (slot.theme === "challenge-launch" || slot.theme === "challenge-results") {
        contentId = challenge.id;
        linkPath = challenge.linkPath || undefined;
      } else if (slot.id === "sat-whatson") linkPath = whatsOn.linkPath || undefined;
      else if (slot.theme === "talent-exam") linkPath = talent?.linkPath || "/talent-exam";
      const extras = slotExtras(slot, (series[slot.id] || 0) + 1);
      return {
        title: titleFor(slot, ctx),
        theme: slot.theme || slot.pillar,
        slot: slot.id,
        contentId,
        brief: `${slot.brief(ctx)}${extras ? ` ${extras}` : ""}${langs !== "en" ? ` Language: ${langs === "ml" ? "Malayalam" : "Malayalam and English"} (the owner asked for it).` : ""} Template: ${slot.template}.`,
        date: istAt(ymd, time || slot.time),
        platforms: platforms || slot.platforms,
        kind: slot.kind,
        lang: langs,
        captionLang: langs,
        examNamed: isExam ? ctx.exam : null,
        linkPath,
        action: slot.action || null,
        series: slot.series ? { name: slot.series, number: (series[slot.id] || 0) + 1 } : null,
        wantsPoll: !!slot.poll,
        status: "idea",
        by: "planner",
      };
    });
}

/** Is there already a post for this input: same IST date + time, or the same slot that day? */
export function taken(existing, input) {
  const key = istKey(input.date);
  const ymd = key.slice(0, 10);
  return existing.some((p) => p.status !== "rejected" && (istKey(p.date) === key || (p.slot && p.slot === input.slot && istKey(p.date).slice(0, 10) === ymd)));
}

// `time` (HH:MM IST) overrides every slot's own time; normally leave it out.
export async function planWeek({ start, langs = "en", time, platforms, overwrite = false } = {}) {
  const monday = start ? mondayOf(start) : nextMonday();
  const env = await weekEnv(monday);
  const existing = await listPosts();
  const today = istYmd();
  const created = [];
  for (let d = 0; d < 7; d += 1) {
    const ymd = addDays(monday, d);
    if (ymd < today) continue; // never plan into the past
    for (const input of postsForDate(ymd, env, { langs, time, platforms })) {
      if (Date.parse(input.date) <= Date.now()) continue;
      if (!overwrite && taken(existing, input)) continue;
      const post = await createPost(input);
      existing.push(post);
      created.push(post);
    }
  }
  return {
    start: monday,
    created: created.map((p) => ({ id: p.id, date: p.date, title: p.title, brief: p.brief })),
    content: env.items.map((i) => ({ id: i.id, kind: i.kind, plannedFor: i.plannedFor, status: i.status, topic: i.topic })),
    days: env.days.map((x) => ({ name: x.name, date: x.date, tier: x.tier, plan: x.plan ? (x.plan.skipped ? "no banner" : x.plan.status) : null })),
  };
}

export function titleFor(slot, ctx) {
  if (slot.id === "challenge-short") return `Challenge Short${ctx.challenge?.title ? `: ${ctx.challenge.title}` : ""}`;
  if (slot.theme === "challenge-launch") return `Challenge poster${ctx.challenge?.title ? `: ${ctx.challenge.title}` : ""}`;
  if (slot.theme === "challenge-results") return `Challenge answer${ctx.challenge?.title ? `: ${ctx.challenge.title}` : ""}`;
  if (slot.id === "talent-poster") return `Talent Exam poster: ${ctx.talent?.title || "SkillStar Talent Search Exam"}`.slice(0, 90);
  if (slot.id === "talent-short") return `Talent Exam Short: ${ctx.talent?.title || "SkillStar Talent Search Exam"}`.slice(0, 90);
  if (slot.id === "day-wishes") return `${ctx.day.name} wishes`;
  if (slot.id === "day-reel") return `${ctx.day.name}: the story (reel)`;
  if (slot.id === "sun-practice") return `Practice sheet: ${ctx.cls} ${ctx.subject}`;
  if (slot.id === "mon-trick") return `Smart trick: ${ctx.trickCls} ${ctx.trickSubject}`;
  if (slot.pillar === "puzzle") return `Puzzle ${slot.kind === "video" ? "reel" : "carousel"}: ${ctx.cls} ${ctx.subject}`;
  if (slot.pillar === "exam") return `Exam guide: ${ctx.exam}`;
  if (slot.pillar === "demo") return `Demo reel: ${ctx.feature.split(":")[0]}`;
  if (slot.pillar === "blog") return `Blog: ${ctx.blog?.title || ctx.blog?.topic || "parent tip"}`.slice(0, 90);
  if (slot.pillar === "whatson") return "What's on at SkillStar";
  if (slot.pillar === "gk") return `Did you know? ${ctx.gk}`;
  return "Our family";
}

function nextMonday() {
  const today = istYmd();
  return addDays(mondayOf(today), 7);
}
