// Google Play reviews (⭐ Reviews tab, root CLAUDE.md §27 "Reviews"). Play's API only returns
// reviews written or edited in the last 7 days, so the Studio collects them once a day (in the
// search check's daily slot, so the AWS host wakes once) and keeps its own history in
// `play_reviews`. Only reviews with text come through; star-only ratings never do.
// An AI drafts each reply (≤ 350 characters, Play's limit) and tags the review; the reply goes
// to Play only when the owner clicks Send (Claude can draft, never send). Only the review's
// words go to the AI, never the reviewer's name. Reviews are never used in posts.
import { brand, has } from "./brand.mjs";
import { settings } from "./config.mjs";
import { col } from "./db.mjs";
import { loadClaims } from "./facts.mjs";
import { accessToken, googleJson, parseServiceAccount } from "./google.mjs";
import { askVisionJson, BadReply } from "./llm.mjs";
import { makerProvider } from "./maker.mjs";
import { checkCopy } from "./rules.mjs";
import { nextRunAt } from "./search.mjs";
import { perApp } from "./tenant.mjs";
import { replySystem } from "./appPrompts.mjs";

const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
export const MAX_REPLY = 350;
export const TAGS = ["praise", "bug", "crash", "login", "payment", "content-request", "exam-request", "too-hard", "too-easy", "ads-or-price", "slow", "child-safety", "other"];

const cfg = () => settings.play || {};
const packageName = () => cfg().package || brand.app.playId;

/** The Play key, or the Search Console key when Play has none (one service account can do both). */
function playKey() {
  const raw = cfg().key || settings.search?.googleKey;
  return raw ? parseServiceAccount(raw) : null;
}

async function token() {
  const key = playKey();
  if (!key) throw new Error("Add a Google service account key (Settings → Google Play, or the Search one) and give it “Reply to reviews” in Play Console.");
  return accessToken(key, SCOPE);
}

const seconds = (t) => (t?.seconds != null ? new Date(Number(t.seconds) * 1000) : null);

/** One review from Play's API, in our shape (no reviewer name: that's stored separately). */
export function fromPlay(r) {
  const user = r.comments?.find((c) => c.userComment)?.userComment || {};
  const dev = r.comments?.find((c) => c.developerComment)?.developerComment || null;
  return {
    id: r.reviewId,
    author: r.authorName || "",
    rating: user.starRating || 0,
    text: (user.text || "").trim(),
    originalText: user.originalText && user.originalText.trim() !== (user.text || "").trim() ? user.originalText.trim() : "",
    lang: user.reviewerLanguage || "",
    device: user.deviceMetadata?.productName || user.device || "",
    osVersion: user.androidOsVersion ? String(user.androidOsVersion) : "",
    appVersion: user.appVersionName || "",
    appVersionCode: user.appVersionCode || null,
    thumbsUp: user.thumbsUpCount || 0,
    writtenAt: seconds(user.lastModified),
    reply: dev ? { text: dev.text, at: seconds(dev.lastModified) } : null,
  };
}

/** Waiting for us: never answered, or the reviewer changed it after our reply. */
export const needsReply = (r) => !r.reply || (r.writtenAt && r.reply.at && r.writtenAt > r.reply.at);

// ── Daily sync ───────────────────────────────────────────────────────────────
const running = perApp(() => false);
export const reviewsRunning = () => running.value;

export async function lastSync() {
  return (await (await col("markers")).findOne({ _id: "play-reviews-sync" }))?.at || null;
}

/**
 * Same daily slot as the search check, so the sleeping AWS host wakes once. Null when off.
 * Counts failed attempts too, so a missing key is retried tomorrow, not every minute.
 */
export async function nextReviewsSync(now = new Date()) {
  if (!cfg().enabled) return null;
  const m = await (await col("markers")).findOne({ _id: "play-reviews-sync" });
  return nextRunAt({ now, time: settings.search?.time, timeZone: settings.timezone, lastRunAt: m?.attemptAt || m?.at || null });
}

const DRAFTS_PER_SYNC = 10;

/** Collects the last 7 days of reviews; with an AI set up, drafts replies for new ones. */
export async function syncReviews({ log = () => {}, ask, draft = true } = {}) {
  if (running.value) throw new Error("Reviews are already being collected.");
  running.value = true;
  const markers = await col("markers");
  try {
    const result = await collect(log);
    await markers.updateOne({ _id: "play-reviews-sync" }, { $set: { at: new Date(), attemptAt: new Date(), error: null, ...result } }, { upsert: true });
    if (draft && makerProvider()) {
      const waiting = (await (await col("play_reviews")).find({ draft: { $exists: false } }).sort({ writtenAt: -1 }).toArray()).filter(needsReply).slice(0, DRAFTS_PER_SYNC);
      for (const r of waiting) {
        try {
          await draftReply(r._id, ask ? { ask } : {});
          result.drafted = (result.drafted || 0) + 1;
        } catch (err) {
          log(`  draft for a ${r.rating}★ review failed: ${err.message}`);
        }
      }
      if (result.drafted) log(`Drafted ${result.drafted} repl${result.drafted === 1 ? "y" : "ies"}: review and send them on the Reviews tab.`);
    }
    return result;
  } catch (err) {
    await markers.updateOne({ _id: "play-reviews-sync" }, { $set: { attemptAt: new Date(), error: err.message } }, { upsert: true });
    throw err;
  } finally {
    running.value = false;
  }
}

async function collect(log) {
  const tok = await token();
  const c = await col("play_reviews");
  let pageToken = "";
  let seen = 0;
  let added = 0;
  let changed = 0;
  for (let page = 0; page < 20; page += 1) {
    const q = new URLSearchParams({ maxResults: "100", translationLanguage: "en", ...(pageToken ? { token: pageToken } : {}) });
    const res = await googleJson(`${API}/${encodeURIComponent(packageName())}/reviews?${q}`, { token: tok });
    for (const raw of res.reviews || []) {
      const r = fromPlay(raw);
      if (!r.id) continue;
      seen += 1;
      const old = await c.findOne({ _id: r.id });
      const { id, ...fields } = r;
      const edited = old && old.writtenAt && r.writtenAt && r.writtenAt > old.writtenAt;
      await c.updateOne(
        { _id: id },
        {
          $set: { ...fields, syncedAt: new Date() },
          $setOnInsert: { firstSeen: new Date() },
          ...(edited ? { $push: { history: { rating: old.rating, text: old.text, at: old.writtenAt } }, $unset: { tags: "", summary: "", urgent: "" } } : {}),
        },
        { upsert: true },
      );
      if (!old) added += 1;
      else if (edited) changed += 1;
    }
    pageToken = res.tokenPagination?.nextPageToken || "";
    if (!pageToken) break;
  }
  log(`Google Play: ${seen} review${seen === 1 ? "" : "s"} from the last 7 days, ${added} new, ${changed} edited`);
  return { seen, added, changed };
}

// ── Drafting a reply ─────────────────────────────────────────────────────────
async function system() {
  if (!has("exams")) return replySystem({ max: MAX_REPLY, where: "Google Play review" });
  const claims = await loadClaims();
  const facts = claims.faq.map((f) => `- ${f.q} ${f.a}`).join("\n");
  return `You write the public reply from SkillStar to one Google Play review. SkillStar is a learning app for Indian children (LKG to Class 12) that makes exam prep feel like play, with Baba the AI tutor. Parents own the accounts.
Write as the SkillStar team: warm, short, human, specific to what the reviewer said. Never more than ${MAX_REPLY} characters.
Rules:
- Thank them. Praise: thank them for the specific thing they liked. A problem: say sorry plainly, give one useful next step if there is a clear one, and invite them to email ${brand.supportEmail} so the team can help.
- Never promise a fix, a feature or a date. Never offer refunds, credits or compensation in public. Never ask for personal details in public (no phone numbers, account emails, a child's name or school).
- Never argue, blame the reviewer, or mention other apps. No hashtags, no links except ${brand.supportEmail}, no "limited time", no claims of results or marks, no "best/No. 1".
- If the review reads as written by a child, be kind and simple and suggest asking a parent to email us.
- Reply in the reviewer's language (English if unsure). In Malayalam, Baba is ബബ, never ബാബ.
- Only state facts from this list:
${facts}
Also classify the review. Answer with JSON only: {"reply": "...", "tags": [up to 3 of ${TAGS.join(", ")}], "summary": "≤ 12 words, what they said", "urgent": true when it reports something broken, money taken wrongly, or a child-safety worry}.`;
}

function reviewText(r) {
  return [
    `Stars: ${r.rating}/5`,
    r.appVersion && `App version: ${r.appVersion}`,
    r.lang && `Language: ${r.lang}`,
    `Review: ${r.originalText || r.text}`,
    r.originalText && `English translation: ${r.text}`,
    r.history?.length && `They edited it; before it said (${r.history.at(-1).rating}/5): ${r.history.at(-1).text}`,
    r.reply && `Our earlier reply: ${r.reply.text}`,
  ].filter(Boolean).join("\n");
}

/** Copy-rule check plus Play's length limit. errors block sending. */
export async function checkReply(text) {
  const t = String(text || "").trim();
  const r = await checkCopy({ texts: [t] });
  const errors = [...r.errors];
  if (!t) errors.push({ rule: "empty", message: "Write a reply first." });
  if (t.length > MAX_REPLY) errors.push({ rule: "length", message: `${t.length} characters: Google Play allows ${MAX_REPLY}.` });
  // Exam names in a reply are the reviewer's own words, not advertising: no not-affiliated line needed.
  return { ok: errors.length === 0, errors, warnings: r.warnings.filter((w) => w.rule !== "exam-disclaimer") };
}

/** AI draft for one review; saved on the review (not sent). `ask` is swappable for tests. */
export async function draftReply(id, { ask = askVisionJson, provider = makerProvider() } = {}) {
  if (!provider) throw new Error("Choose an AI in Settings → AI: editing or AI: writing, or write the reply yourself.");
  const c = await col("play_reviews");
  const r = await c.findOne({ _id: id });
  if (!r) throw new Error(`No review ${id}.`);
  let text = reviewText(r);
  let out = null;
  for (let attempt = 0; attempt < 3 && !out; attempt += 1) {
    let j;
    try {
      j = await ask({ provider, system: await system(), text });
    } catch (err) {
      if (err instanceof BadReply && attempt < 2) continue;
      throw err;
    }
    const reply = String(j.reply || "").trim();
    if (reply && reply.length <= MAX_REPLY) out = { ...j, reply };
    else text = `${reviewText(r)}\n\nYour last reply was ${reply.length} characters. Keep it under ${MAX_REPLY}.`;
  }
  if (!out) throw new Error("The AI couldn't write a reply short enough. Write it yourself.");
  const tags = (Array.isArray(out.tags) ? out.tags : []).map(String).filter((t) => TAGS.includes(t)).slice(0, 3);
  const checks = await checkReply(out.reply);
  await c.updateOne({ _id: id }, { $set: { draft: { text: out.reply, by: provider, at: new Date(), checks }, tags, summary: String(out.summary || "").slice(0, 120), urgent: !!out.urgent } });
  return { id, draft: out.reply, tags, summary: out.summary, urgent: !!out.urgent, checks };
}

/** The owner's (or Claude's) own wording, saved as the draft. */
export async function saveDraft(id, text, { by = "owner" } = {}) {
  const c = await col("play_reviews");
  const checks = await checkReply(text);
  const r = await c.updateOne({ _id: id }, { $set: { draft: { text: String(text || "").trim(), by, at: new Date(), checks } } });
  if (!r.matchedCount) throw new Error(`No review ${id}.`);
  return { id, checks };
}

/** Posts the reply to Google Play. Only the Reviews tab's Send button calls this. */
export async function sendReply(id, text) {
  const t = String(text || "").trim();
  const checks = await checkReply(t);
  if (!checks.ok) throw new Error(checks.errors.map((e) => e.message).join(" "));
  const c = await col("play_reviews");
  // One send at a time per review: a double click never posts twice.
  const claimed = await c.findOneAndUpdate({ _id: id, sending: { $ne: true } }, { $set: { sending: true } });
  if (!claimed) throw new Error("That review doesn't exist, or its reply is already being sent.");
  try {
    const res = await googleJson(`${API}/${encodeURIComponent(packageName())}/reviews/${encodeURIComponent(id)}:reply`, { token: await token(), method: "POST", body: { replyText: t } });
    const reply = { text: res.result?.replyText || t, at: seconds(res.result?.lastEdited) || new Date(), sentFromStudio: true };
    await c.updateOne({ _id: id }, { $set: { reply }, $unset: { draft: "", sending: "" } });
    return { id, reply };
  } catch (err) {
    await c.updateOne({ _id: id }, { $unset: { sending: "" } });
    throw err;
  }
}

// ── For the tab and the MCP tool ─────────────────────────────────────────────
const out = (d, { withAuthor = true } = {}) => ({
  id: d._id,
  ...(withAuthor ? { author: d.author } : {}),
  rating: d.rating,
  text: d.text,
  originalText: d.originalText || "",
  lang: d.lang,
  device: d.device,
  osVersion: d.osVersion,
  appVersion: d.appVersion,
  thumbsUp: d.thumbsUp,
  writtenAt: d.writtenAt,
  edited: !!d.history?.length,
  reply: d.reply || null,
  draft: d.draft || null,
  tags: d.tags || [],
  summary: d.summary || "",
  urgent: !!d.urgent,
  needsReply: needsReply(d),
});

const avg = (list) => (list.length ? Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 100) / 100 : null);

export async function reviewsOverview({ filter = "needs", withAuthor = true, limit = 200 } = {}) {
  const all = await (await col("play_reviews")).find({}).sort({ writtenAt: -1 }).toArray();
  const now = Date.now();
  const recent = all.filter((r) => r.writtenAt && now - r.writtenAt < 30 * 86_400_000);
  const replied = all.filter((r) => r.reply);
  const replyHours = replied.filter((r) => r.reply.sentFromStudio && r.writtenAt).map((r) => (r.reply.at - r.writtenAt) / 3_600_000).sort((a, b) => a - b);
  const versions = new Map();
  for (const r of all) if (r.appVersion) versions.set(r.appVersion, [...(versions.get(r.appVersion) || []), r]);
  const tags = {};
  for (const r of all) for (const t of r.tags || []) tags[t] = (tags[t] || 0) + 1;
  const pick = {
    needs: (r) => needsReply(r),
    urgent: (r) => r.urgent && needsReply(r),
    low: (r) => r.rating <= 2,
    replied: (r) => !!r.reply && !needsReply(r),
    all: () => true,
  }[filter] || (() => true);
  const sync = await (await col("markers")).findOne({ _id: "play-reviews-sync" });
  return {
    enabled: !!cfg().enabled,
    configured: !!(cfg().key || settings.search?.googleKey),
    package: packageName(),
    running: running.value,
    lastSync: sync?.at || null,
    lastError: sync?.error || null,
    nextSync: await nextReviewsSync(),
    counts: {
      total: all.length,
      average: avg(all),
      last30: recent.length,
      average30: avg(recent),
      stars: [1, 2, 3, 4, 5].map((s) => all.filter((r) => r.rating === s).length),
      needsReply: all.filter(needsReply).length,
      urgent: all.filter((r) => r.urgent && needsReply(r)).length,
      replyRate: all.length ? Math.round((replied.length / all.length) * 100) : null,
      medianReplyHours: replyHours.length ? Math.round(replyHours[Math.floor(replyHours.length / 2)]) : null,
    },
    versions: [...versions].map(([version, rs]) => ({ version, reviews: rs.length, average: avg(rs) })).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true })).slice(0, 8),
    tags: Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, reviews: n })),
    reviews: all.filter(pick).slice(0, limit).map((d) => out(d, { withAuthor })),
  };
}

/** Settings → Google Play → Test: the key works and can read this app's reviews. */
export async function testPlay() {
  const tok = await token();
  const res = await googleJson(`${API}/${encodeURIComponent(packageName())}/reviews?maxResults=1`, { token: tok }).catch((err) => {
    throw new Error(`${err.message}. In Play Console → Users and permissions, invite ${playKey().client_email} with “Reply to reviews” for ${packageName()}, and enable the Google Play Android Developer API in its Google Cloud project.`);
  });
  return `Google Play OK: ${playKey().client_email} can read reviews of ${packageName()} (${(res.reviews || []).length ? "reviews from the last 7 days found" : "no reviews with text in the last 7 days"}).`;
}
