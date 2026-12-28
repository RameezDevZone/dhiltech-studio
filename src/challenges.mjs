// 🏆 Challenges (owner's request 2026-11-14): monthly puzzles answered in social comments.
// Entry = a comment with the answer and the family's SkillStar ID (its invite code: 7 characters
// from ABCDEFGHJKLMNPQRSTUVWXYZ23456789 today, per the backend; 8 is accepted too, SkillStar checks). Never likes, follows or shares.
// The Studio reads comments (Facebook Graph, Instagram Graph, YouTube Data API), parses the ID and
// the answer, marks correct by a normalised comparison (an AI only suggests, the owner confirms),
// checks IDs with GET /members/{id} and sends the entries to SkillStar. Award = the owner's click,
// one per entry (insert-once claim). Personal data: handles and comment text are kept to the
// minimum (`challenge_entries`), never sent to an AI (only the comment text for a suggestion) and
// purged 90 days after the challenge ends, like SkillStar.
import { col } from "./db.mjs";
import { askVisionJson, makerProvider } from "./llm.mjs";
import { fetchMetaComments, instagramMediaId } from "./publish/meta.mjs";
import { fetchYouTubeComments } from "./publish/youtube.mjs";
import { getItem } from "./content.mjs";
import { createPost, listPosts } from "./queue.mjs";
import { istAt, istKey, istYmd } from "./dates.mjs";
import { CHALLENGE_SLOTS } from "./socialPlan.mjs";
import { CONNECT_HELP, connected, skillstar } from "./skillstar.mjs";
import { challengePayload } from "./content.mjs";
import { perApp } from "./tenant.mjs";

export const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PURGE_DAYS = 90;
const ID_CHAR = `[${ID_ALPHABET}${ID_ALPHABET.toLowerCase()}]`;
// Invite codes are 7 characters (referral_service.CODE_LENGTH); the owner first said 8, so 8 is read too
// and GET /members/{id} decides.
export const ID_LENGTHS = [7, 8];
const valid = (s) => ID_LENGTHS.includes(s.length) && [...s].every((ch) => ID_ALPHABET.includes(ch));

/**
 * The SkillStar ID in a comment: case-insensitive, tolerant of spaces / hyphens inside it and of
 * "ID:", "SkillStar ID -" labels. Without a label it must have a digit or be written in capitals
 * (so an 8-letter word isn't taken for an ID). Returns {id, rest} (rest = the comment without it).
 */
export function parseSkillstarId(text) {
  const t = String(text || "");
  const labelled = new RegExp(`(?:skill\\s*star\\s*)?\\bid\\b\\s*(?:no\\.?|number|is)?\\s*[:#=\\-–]?\\s*((?:${ID_CHAR}[\\s-]?){6,7}${ID_CHAR})(?![A-Za-z0-9])`, "i").exec(t);
  if (labelled) {
    const id = labelled[1].replace(/[\s-]/g, "").toUpperCase();
    if (valid(id)) return { id, rest: (t.slice(0, labelled.index) + " " + t.slice(labelled.index + labelled[0].length)).trim() };
  }
  const loose = new RegExp(`(?<![A-Za-z0-9])(${ID_CHAR}{3,4})[\\s-]?(${ID_CHAR}{3,4})(?![A-Za-z0-9])`, "g");
  const found = [];
  for (const m of t.matchAll(loose)) {
    const raw = m[1] + m[2];
    if (!valid(raw.toUpperCase())) continue;
    if (!/\d/.test(raw) && raw !== raw.toUpperCase()) continue;
    // An all-letter word on its own ("SEVENTY") is the answer, not an ID.
    if (!/\d/.test(raw) && !(t.slice(0, m.index) + t.slice(m.index + m[0].length)).replace(/[^\p{L}\p{N}]/gu, "")) continue;
    found.push(m);
  }
  // One with a digit first (an all-capitals word can look like an ID), else the last one.
  const m = found.find((x) => /\d/.test(x[0])) || found.at(-1);
  if (m) return { id: (m[1] + m[2]).toUpperCase(), rest: (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).trim() };
  return { id: "", rest: t.trim() };
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const FILLER = new Set(["answer", "ans", "is", "the", "its", "it", "s", "my", "our", "child", "son", "daughter", "says", "said", "i", "think", "we", "got", "option", "my", "skillstar", "id", "a", "an", "=", "correct", "solution"]);

/** Lower case, emoji and punctuation out, number words → digits. */
export function normaliseAnswer(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, " ")
    .replace(/(\d),(\d)/g, "$1$2")
    .replace(/[^\p{L}\p{M}\p{N}.]+/gu, " ")
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (NUMBER_WORDS.includes(w) ? String(NUMBER_WORDS.indexOf(w)) : w))
    .join(" ");
}

/**
 * Is the comment's answer right? true (the answer, alone or with filler words), false (no sign of
 * it), or null (it's there inside a longer text: the owner decides). `answer` may list accepted
 * forms separated by "|".
 */
export function judgeAnswer(comment, answer) {
  const accepted = String(answer || "").split("|").map(normaliseAnswer).filter(Boolean);
  if (!accepted.length) return null;
  const said = normaliseAnswer(comment);
  const core = said.split(" ").filter((w) => !FILLER.has(w)).join(" ");
  if (accepted.some((a) => core === a || said === a)) return true;
  const padded = ` ${said} `;
  if (accepted.some((a) => padded.includes(` ${a} `))) return null;
  return false;
}

/** Earliest correct entries with a valid, eligible ID, one per family: the suggested winners. */
export function suggestWinners(entries, maxWinners = 1) {
  const seen = new Set();
  const picks = [];
  for (const e of [...entries].sort((a, b) => Date.parse(a.commentedAt || 0) - Date.parse(b.commentedAt || 0))) {
    if (picks.length >= maxWinners) break;
    if (e.correct !== true || !e.skillstarId || e.member?.eligible === false || e.member?.valid === false) continue;
    if (seen.has(e.skillstarId)) continue;
    seen.add(e.skillstarId);
    picks.push(e.id || e.externalId);
  }
  return picks;
}

/** A pasted post URL → {platform, externalId} (Instagram needs a lookup of our recent media). */
export async function parsePostUrl(url, { igLookup = instagramMediaId } = {}) {
  let u;
  try {
    u = new URL(String(url).trim());
  } catch {
    throw new Error("That isn't a link.");
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  if (host === "youtu.be") return { platform: "youtube", externalId: u.pathname.slice(1).split("/")[0], url: u.href };
  if (host.endsWith("youtube.com")) {
    const id = u.searchParams.get("v") || /\/(?:shorts|live|embed)\/([\w-]{6,})/.exec(u.pathname)?.[1];
    if (id) return { platform: "youtube", externalId: id, url: u.href };
  }
  if (host.endsWith("instagram.com")) {
    const code = /\/(?:p|reel|reels|tv)\/([\w-]+)/.exec(u.pathname)?.[1];
    if (code) return { platform: "instagram", externalId: await igLookup(code), url: u.href };
  }
  if (host.endsWith("facebook.com") || host === "fb.watch") {
    const story = u.searchParams.get("story_fbid");
    const owner = u.searchParams.get("id");
    if (story && owner) return { platform: "facebook", externalId: `${owner}_${story}`, url: u.href };
    const video = /\/videos\/(\d+)/.exec(u.pathname)?.[1] || u.searchParams.get("v");
    if (video) return { platform: "facebook", externalId: video, url: u.href };
    const post = /\/(\d+)\/posts\/(\d+)/.exec(u.pathname);
    if (post) return { platform: "facebook", externalId: `${post[1]}_${post[2]}`, url: u.href };
    const reel = /\/reel\/(\d+)/.exec(u.pathname)?.[1];
    if (reel) return { platform: "facebook", externalId: reel, url: u.href };
  }
  throw new Error("Paste a link to one of our YouTube, Instagram or Facebook posts (Facebook: the post's own link with its number).");
}

// ── SkillStar's challenges ──────────────────────────────────────────────────
const need = () => {
  if (!connected()) throw new Error(CONNECT_HELP);
};

export async function listChallenges() {
  need();
  const list = await skillstar.listChallenges();
  const local = await (await col("challenge_entries")).aggregate([{ $group: { _id: "$challengeId", n: { $sum: 1 } } }]).toArray();
  const counts = Object.fromEntries(local.map((x) => [x._id, x.n]));
  return (list || []).map((c) => ({ ...c, studioEntries: counts[c.id] || 0 }));
}

async function findChallenge(id) {
  const c = (await skillstar.listChallenges()).find((x) => x.id === id);
  if (!c) throw new Error(`SkillStar has no challenge ${id}.`);
  return c;
}

/** A new challenge DRAFT in SkillStar (never published here). */
export async function createChallengeDraft(input) {
  need();
  for (const k of ["title", "question", "answer", "startsAt", "endsAt"]) if (!String(input[k] || "").trim()) throw new Error(`The challenge needs ${k}.`);
  if (!(Date.parse(input.endsAt) > Date.parse(input.startsAt))) throw new Error("It must end after it starts.");
  return skillstar.createChallenge(challengePayload(input));
}

export async function updateChallengeDraft(id, input) {
  need();
  return skillstar.updateChallenge(id, challengePayload(input));
}

// The challenge's social posts (post_links in SkillStar): what "Fetch comments" reads.
async function addLinks(challenge, links) {
  const cur = challenge.postLinks || [];
  const merged = [...cur];
  for (const l of links) if (!merged.some((x) => x.platform === l.platform && x.externalId === l.externalId)) merged.push(l);
  if (merged.length === cur.length) return challenge;
  return skillstar.updateChallenge(challenge.id, { postLinks: merged });
}

export async function linkPostUrl(challengeId, url) {
  need();
  const c = await findChallenge(challengeId);
  const l = await parsePostUrl(url);
  return addLinks(c, [l]);
}

/** After the launch post is published: its platform ids → the challenge's post links. */
export async function linkLaunchPost(post) {
  if (!connected() || !(post.contentId || post.challengeId)) return 0;
  const skillstarId = post.challengeId || (await getItem(post.contentId).catch(() => null))?.skillstarId;
  if (!skillstarId) return 0;
  const links = [];
  for (const platform of ["instagram", "facebook", "youtube"]) {
    const r = post.results?.[platform];
    if (r?.status === "posted" && r.id) links.push({ platform, url: r.url || "", externalId: String(r.id) });
  }
  if (!links.length) return 0;
  await addLinks(await findChallenge(skillstarId), links);
  return links.length;
}

/** Auto-link: every published Studio post that links this challenge's rules page. */
export async function autoLink(challengeId) {
  need();
  const c = await findChallenge(challengeId);
  const posts = (await listPosts({ status: ["posted", "partly_posted"] })).filter((p) => p.linkPath === `/challenges/${c.slug}`);
  const links = [];
  for (const p of posts) for (const platform of ["instagram", "facebook", "youtube"]) {
    const r = p.results?.[platform];
    if (r?.status === "posted" && r.id) links.push({ platform, url: r.url || "", externalId: String(r.id) });
  }
  await addLinks(c, links);
  return { linked: links.length };
}

// ── Fetching comments → entries ─────────────────────────────────────────────
const FETCHERS = {
  facebook: (id) => fetchMetaComments("facebook", id),
  instagram: (id) => fetchMetaComments("instagram", id),
  youtube: (id) => fetchYouTubeComments(id),
};

const running = perApp(() => false);
export const commentsRunning = () => running.value;

/**
 * Reads every linked post's comments, parses ID + answer, checks IDs and (unless `send` is false,
 * as for MCP) sends the entries to SkillStar. Comments outside the challenge's window are kept
 * out. Returns a summary with no handles.
 */
export async function fetchComments(challengeId, { log = () => {}, send = true, fetchers = FETCHERS } = {}) {
  need();
  if (running.value) throw new Error("Comments are being fetched already.");
  running.value = true;
  try {
    const c = await findChallenge(challengeId);
    const links = c.postLinks || [];
    if (!links.length) throw new Error("Link the challenge's social posts first (auto, or paste a link).");
    const store = await col("challenge_entries");
    const startMs = Date.parse(/Z|[+-]\d\d:?\d\d$/.test(c.startsAt) ? c.startsAt : `${c.startsAt}Z`);
    const endMs = Date.parse(/Z|[+-]\d\d:?\d\d$/.test(c.endsAt) ? c.endsAt : `${c.endsAt}Z`);
    const answer = c.answer || "";
    const memberCache = new Map();
    const sum = { comments: 0, inWindow: 0, late: 0, withId: 0, validIds: 0, correct: 0, unsure: 0, errors: [] };
    const batch = [];
    for (const l of links) {
      let comments = [];
      try {
        comments = await fetchers[l.platform](l.externalId);
        log(`${l.platform}: ${comments.length} comment(s)`);
      } catch (err) {
        sum.errors.push(`${l.platform}: ${err.message}`);
        log(`✗ ${l.platform}: ${err.message}`);
        continue;
      }
      for (const cm of comments) {
        sum.comments += 1;
        const at = Date.parse(cm.at || "");
        if (Number.isFinite(at) && (at < startMs || at > endMs)) {
          sum.late += 1;
          continue;
        }
        sum.inWindow += 1;
        const text = String(cm.text || "").slice(0, 500);
        const { id: sid, rest } = parseSkillstarId(text);
        let member = null;
        if (sid) {
          sum.withId += 1;
          if (!memberCache.has(sid)) memberCache.set(sid, await skillstar.member(sid).catch((err) => ({ valid: null, eligible: null, reason: err.message })));
          member = memberCache.get(sid);
          if (member?.valid) sum.validIds += 1;
        }
        const _id = `${challengeId}:${l.platform}:${cm.id}`;
        const old = await store.findOne({ _id });
        // An ID made of letters only might have been the answer itself: judge the whole comment too.
        const auto = sid && !/\d/.test(sid) && judgeAnswer(rest, answer) !== true && judgeAnswer(text, answer) === true ? true : judgeAnswer(rest, answer);
        // The owner's own decision is never overwritten by the automatic one.
        const correct = old?.confirmed ? old.correct : auto;
        if (correct === true) sum.correct += 1;
        if (correct === null) sum.unsure += 1;
        const doc = { challengeId, platform: l.platform, externalId: String(cm.id), handle: String(cm.author || "").slice(0, 80), link: String(cm.link || l.url || "").slice(0, 500), answer: text, skillstarId: sid, commentedAt: cm.at || null, correct, auto, member, endsAt: new Date(endMs), fetchedAt: new Date() };
        await store.updateOne({ _id }, { $set: doc, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
        batch.push({ platform: l.platform, externalId: String(cm.id), handle: doc.handle, link: doc.link, answer: text, skillstarId: sid, commentedAt: cm.at || null, correct });
      }
    }
    let sent = null;
    if (send && batch.length) {
      sent = { added: 0, updated: 0 };
      for (let i = 0; i < batch.length; i += 100) {
        const r = await skillstar.upsertEntries(challengeId, batch.slice(i, i + 100));
        sent.added += r?.added || 0;
        sent.updated += r?.updated || 0;
        for (const e of r?.entries || []) {
          if (e.externalId && e.id) await store.updateOne({ _id: `${challengeId}:${e.platform}:${e.externalId}` }, { $set: { entryId: e.id } });
        }
      }
      log(`Sent to SkillStar: ${sent.added} new, ${sent.updated} updated.`);
    }
    await (await col("markers")).updateOne({ _id: `challenge-comments:${challengeId}` }, { $set: { at: new Date(), ...sum, sent } }, { upsert: true });
    return { ...sum, sent, title: c.title };
  } finally {
    running.value = false;
  }
}

/** The Challenges tab's entry list: SkillStar's entries + the Studio's checks and suggestions. */
export async function entriesView(challengeId) {
  need();
  const c = await findChallenge(challengeId);
  const remote = (await skillstar.listEntries(challengeId)) || [];
  const local = await (await col("challenge_entries")).find({ challengeId }).toArray();
  const byExt = new Map(local.map((d) => [`${d.platform}:${d.externalId}`, d]));
  const entries = remote.map((e) => {
    const d = byExt.get(`${e.platform}:${e.externalId}`) || {};
    return { ...e, member: d.member || null, suggestion: d.suggestion || null, auto: d.auto ?? null, confirmed: !!d.confirmed };
  });
  const winners = suggestWinners(entries, c.maxWinners || 1);
  return { challenge: c, entries: entries.map((e) => ({ ...e, suggested: winners.includes(e.id) })), lastFetch: await (await col("markers")).findOne({ _id: `challenge-comments:${challengeId}` }) };
}

/** The owner ticks right / wrong (or not selected): SkillStar first, then the Studio's copy. */
export async function setEntry(challengeId, entryId, { correct, status, note } = {}) {
  need();
  const patch = {};
  if (correct !== undefined) patch.correct = correct === null ? null : !!correct;
  if (status) patch.status = status;
  if (note !== undefined) patch.note = String(note).slice(0, 300);
  const saved = await skillstar.patchEntry(challengeId, entryId, patch);
  if (correct !== undefined && saved?.externalId) await (await col("challenge_entries")).updateOne({ _id: `${challengeId}:${saved.platform}:${saved.externalId}` }, { $set: { correct: patch.correct, confirmed: true } });
  return saved;
}

/** ✨ Suggest (optional): the AI reads ONLY the comment's words (never the handle) and says if it's right. The owner decides. */
export async function suggestCorrect(challengeId, entryId, { ask = askVisionJson, provider = makerProvider() } = {}) {
  need();
  if (ask === askVisionJson && !provider) throw new Error("Choose an AI in Settings → AI: editing or AI: writing first.");
  const c = await findChallenge(challengeId);
  const e = ((await skillstar.listEntries(challengeId)) || []).find((x) => x.id === entryId);
  if (!e) throw new Error("No such entry.");
  const { rest } = parseSkillstarId(e.answer || "");
  const j = await ask({
    provider,
    system: "You check one answer to a puzzle. Reply with ONLY JSON: {\"correct\": true|false, \"why\": \"≤ 15 words\"}. Correct means the comment clearly gives the expected answer (any wording, spelling or number format), not a different or hedged answer.",
    text: `Puzzle: ${c.summary || c.title}\nExpected answer: ${c.answer}\nThe comment: ${rest.slice(0, 500)}`,
  });
  const suggestion = { correct: !!j.correct, why: String(j.why || "").slice(0, 120), by: provider || "agent", at: new Date() };
  await (await col("challenge_entries")).updateOne({ _id: `${challengeId}:${e.platform}:${e.externalId}` }, { $set: { suggestion } });
  return suggestion;
}

/**
 * 🏅 Award: the owner's click, one per entry (insert-once claim; a second click is refused, and a
 * failed award releases it). SkillStar pays credits to the family behind the SkillStar ID, or
 * returns a redeem code + DM text when there's no ID.
 */
export async function awardEntry(challengeId, entryId, { by = "you" } = {}) {
  need();
  const claims = await col("claims");
  const _id = `award:${challengeId}:${entryId}`;
  try {
    await claims.insertOne({ _id, at: new Date(), by, state: "awarding" });
  } catch (err) {
    if (err.code === 11000) throw new Error("This entry has been awarded already (or is being awarded right now).");
    throw err;
  }
  try {
    const r = await skillstar.awardEntry(challengeId, entryId);
    await claims.updateOne({ _id }, { $set: { state: "done", method: r?.method || null, paid: r?.paid || 0 } });
    return r;
  } catch (err) {
    await claims.deleteOne({ _id });
    throw err;
  }
}

/** Studio copies of entries go 90 days after their challenge ended (SkillStar's rule too). */
export async function purgeOldEntries(nowMs = Date.now()) {
  const r = await (await col("challenge_entries")).deleteMany({ endsAt: { $lt: new Date(nowMs - PURGE_DAYS * 86_400_000) } });
  return r.deletedCount;
}

/** For MCP: counts and answers, never handles or links. */
export async function entriesSummary(challengeId) {
  const docs = await (await col("challenge_entries")).find({ challengeId }).toArray();
  return {
    entries: docs.length,
    withId: docs.filter((d) => d.skillstarId).length,
    validIds: docs.filter((d) => d.member?.valid).length,
    correct: docs.filter((d) => d.correct === true).length,
    unsure: docs.filter((d) => d.correct === null).length,
    answers: docs.slice(0, 50).map((d) => ({ platform: d.platform, answer: parseSkillstarId(d.answer).rest.slice(0, 120), correct: d.correct, hasId: !!d.skillstarId })),
  };
}

/** Challenges whose comments the daily slot should read: open or judging, with links. */
export async function challengesToWatch() {
  if (!connected()) return [];
  const list = await skillstar.listChallenges().catch(() => []);
  return (list || []).filter((c) => ["open", "judging"].includes(c.phase) && (c.postLinks || []).length);
}

// ── The daily slot (the search check's time, so the AWS host wakes once) ────
const watchCache = perApp(() => ({ at: 0, list: [] }));
async function watchedCached() {
  if (Date.now() - watchCache.value.at > 60 * 60_000) watchCache.value = { at: Date.now(), list: await challengesToWatch().catch(() => []) };
  return watchCache.value.list;
}

/** When the daily comment fetch runs next: null without a token or an open/judging challenge with links. */
export async function nextCommentsFetch(now = new Date()) {
  if (!connected()) return null;
  if (!(await watchedCached()).length) return null;
  const { nextRunAt } = await import("./search.mjs");
  const { settings } = await import("./config.mjs");
  const m = await (await col("markers")).findOne({ _id: "challenge-comments-daily" });
  return nextRunAt({ now, time: settings.search?.time || "06:30", timeZone: settings.timezone, lastRunAt: m?.attemptAt || null });
}

/** The daily run: fetch every watched challenge's comments (entries go to SkillStar), then purge old copies. */
export async function dailyComments({ log = () => {} } = {}) {
  await (await col("markers")).updateOne({ _id: "challenge-comments-daily" }, { $set: { attemptAt: new Date() } }, { upsert: true });
  watchCache.value = { at: 0, list: [] };
  const results = [];
  for (const c of await watchedCached()) {
    try {
      results.push({ id: c.id, ...(await fetchComments(c.id, { log })) });
    } catch (err) {
      log(`✗ ${c.title}: ${err.message}`);
      results.push({ id: c.id, error: err.message });
    }
  }
  const purged = await purgeOldEntries();
  if (purged) log(`Purged ${purged} old entr${purged === 1 ? "y" : "ies"} (90 days after their challenge).`);
  return { results, purged };
}

// ── 📣 Make launch posts (owner's rule 2026-11-14) ──────────────────────────
// Every challenge launches with a POSTER (Instagram, Facebook, WhatsApp) plus a YouTube Short of
// the same puzzle; comments on both count. For a challenge made with "New challenge" (the monthly
// one gets them from the weekly plan). Ideas only: the maker turns them into drafts; nothing is
// approved or published here. A draft challenge is fine: the posts wait until its page is live.
const LAUNCH_SLOTS = [CHALLENGE_SLOTS.launch, CHALLENGE_SLOTS.short];
const LEAD_MS = 10 * 60_000; // time to review before the first post goes out

const endsAtText = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";
const istIso = (ms) => `${istKey(new Date(ms).toISOString()).replace(" ", "T")}:00+05:30`;

/** When the poster goes out: 7:30 PM IST on the opening day (or today), never before it opens or in the past. */
export function launchTime(startsAt, endsAt, now = Date.now()) {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (!(end > now)) throw new Error("This challenge has ended: no launch posts.");
  const earliest = Math.max(start, now + LEAD_MS);
  let at = Date.parse(istAt(istYmd(earliest), CHALLENGE_SLOTS.launch.time));
  if (at < earliest) at = start >= now + LEAD_MS ? start : Date.parse(istAt(istYmd(earliest + 86_400_000), CHALLENGE_SLOTS.launch.time));
  if (at + 30 * 60_000 >= end) throw new Error("Too close to the challenge's end for launch posts: make them by hand if you still want them.");
  return at;
}

/** The facts a launch post may use (from SkillStar; never the answer). */
export async function challengeFacts(id) {
  const c = await findChallenge(id);
  return { title: c.title, question: c.summary, prizeCredits: c.prizeCredits, maxWinners: c.maxWinners, startsAt: c.startsAt, endsAt: c.endsAt, rulesPage: `/challenges/${c.slug}` };
}

export async function launchPosts(challengeId, { by = "you", now = Date.now() } = {}) {
  need();
  const c = await findChallenge(challengeId);
  const linkPath = `/challenges/${c.slug}`;
  const existing = (await listPosts()).filter((p) => p.status !== "deleted" && (p.challengeId === challengeId || (p.theme === "challenge-launch" && p.linkPath === linkPath)));
  const missing = LAUNCH_SLOTS.filter((slot) => !existing.some((p) => p.slot === slot.id));
  if (!missing.length) throw new Error(`The poster and the Short for “${c.title}” are already in the Calendar (${existing.map((p) => p.date.slice(0, 10)).join(", ")}).`);
  const at = launchTime(c.startsAt, c.endsAt, now);
  const ctx = { title: c.title, question: c.summary, prizeCredits: c.prizeCredits, maxWinners: c.maxWinners, endsAtText: endsAtText(c.endsAt) };
  const created = [];
  for (const slot of missing) {
    created.push(await createPost({
      title: `${slot.id === "challenge-short" ? "Challenge Short" : "Challenge poster"}: ${c.title}`.slice(0, 80),
      theme: "challenge-launch",
      slot: slot.id,
      challengeId,
      brief: `${slot.brief({ challenge: ctx })} Template: ${slot.template}.`,
      date: istIso(slot.id === "challenge-short" ? at + 30 * 60_000 : at),
      platforms: slot.platforms,
      kind: slot.kind,
      linkPath,
      status: "idea",
      by,
    }));
  }
  return created;
}
