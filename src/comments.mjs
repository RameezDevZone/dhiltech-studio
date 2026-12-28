// 💬 Comments (owner's request 2026-11-23: "reply with helpful explanations", ideally within the
// first hour). New top-level comments on our recent Instagram, Facebook and YouTube posts are read
// about 45 minutes and 3 hours after each post goes out (the AWS host wakes for it) and once a day
// in the search check's slot. With an AI set up, each gets a drafted reply; a reply reaches the
// platform ONLY from the owner's Send click (atomic `sending` claim, one send per click), like
// Play review replies. Only the comment's words and the post's own facts go to the AI, never the
// commenter's name or handle. Challenge launch posts are left out: their comments are entries
// (src/challenges.mjs) and a reply could give the answer away. Copies are purged after 90 days.
import { brand, has } from "./brand.mjs";
import { settings } from "./config.mjs";
import { col } from "./db.mjs";
import { askVisionJson, BadReply, makerProvider } from "./llm.mjs";
import { fetchMetaComments, replyMetaComment } from "./publish/meta.mjs";
import { fetchYouTubeComments, replyYouTubeComment } from "./publish/youtube.mjs";
import { getPost, listPosts } from "./queue.mjs";
import { checkCopy } from "./rules.mjs";
import { perApp } from "./tenant.mjs";
import { replySystem } from "./appPrompts.mjs";

export const MAX_REPLY = 300;
const DAY_MS = 86_400_000;
const KEEP_DAYS = 90;
const DRAFTS_PER_RUN = 15;
// After a post goes out: a check at +45 min (the first hour is when replies matter most) and +3 h.
export const CHECKPOINTS_MIN = [45, 180];
const FETCHERS = {
  instagram: (id) => fetchMetaComments("instagram", id, { max: 300 }),
  facebook: (id) => fetchMetaComments("facebook", id, { max: 300 }),
  youtube: (id) => fetchYouTubeComments(id, { max: 300 }),
};
const SENDERS = {
  instagram: (commentId, text) => replyMetaComment("instagram", commentId, text),
  facebook: (commentId, text) => replyMetaComment("facebook", commentId, text),
  youtube: (commentId, text) => replyYouTubeComment(commentId, text),
};

const running = perApp(() => false);
export const commentsInboxRunning = () => running.value;

const days = () => Math.max(1, Number(settings.comments?.days || 7));
const postedAt = (r) => (r?.status === "posted" && r.at ? Date.parse(r.at) : null);
// A challenge's launch posts hold entries: never reply there (src/challenges.mjs reads them).
const watched = (p) => p.theme !== "challenge-launch" && !p.challengeId;

async function recentPosts(now = Date.now()) {
  // Only posts on a platform we can read comments from (a WhatsApp share has none).
  const readable = (p) => Object.entries(p.results || {}).some(([platform, r]) => FETCHERS[platform] && r?.id && postedAt(r) && now - postedAt(r) <= days() * DAY_MS);
  return (await listPosts({ status: ["posted", "partly_posted"] })).filter(watched).filter(readable);
}

/**
 * The next check: +45 min / +3 h after a recent post, else the daily slot. Null when off. A
 * checkpoint already passed by the last run is done; one older than 6 hours is skipped.
 */
export async function nextCommentsCheck(now = new Date()) {
  if (!settings.comments?.enabled) return null;
  const posts = await recentPosts(now.getTime());
  if (!posts.length) return null;
  const m = await (await col("markers")).findOne({ _id: "social-comments" });
  const last = m?.attemptAt ? new Date(m.attemptAt).getTime() : 0;
  const points = [];
  for (const p of posts) {
    for (const [platform, r] of Object.entries(p.results || {})) {
      const at = FETCHERS[platform] && r?.id ? postedAt(r) : null;
      if (!at) continue;
      for (const min of CHECKPOINTS_MIN) {
        const t = at + min * 60_000;
        if (t > last && now.getTime() - t < 6 * 3_600_000) points.push(t);
      }
    }
  }
  const { nextRunAt } = await import("./search.mjs");
  points.push(nextRunAt({ now, time: settings.search?.time || "06:30", timeZone: settings.timezone, lastRunAt: m?.dailyAt || null }).getTime());
  return new Date(Math.min(...points));
}

/** Reads new comments on recent posts; drafts replies for new ones when an AI is set up. */
export async function syncComments({ log = () => {}, ask, draft = true, daily = false } = {}) {
  if (running.value) throw new Error("Comments are already being read.");
  running.value = true;
  const markers = await col("markers");
  const now = new Date();
  await markers.updateOne({ _id: "social-comments" }, { $set: { attemptAt: now, ...(daily || now.getTime() >= (await nextDaily(markers, now)) ? { dailyAt: now } : {}) } }, { upsert: true });
  try {
    const c = await col("social_comments");
    const posts = await recentPosts(now.getTime());
    let added = 0;
    const errors = new Set();
    for (const post of posts) {
      for (const [platform, r] of Object.entries(post.results || {})) {
        if (!FETCHERS[platform] || r?.status !== "posted" || !r.id) continue;
        let list;
        try {
          list = await FETCHERS[platform](r.id);
        } catch (err) {
          errors.add(`${platform}: ${err.message}`);
          continue;
        }
        for (const cm of list) {
          if (cm.ours) continue;
          const _id = `${platform}:${cm.id}`;
          const res = await c.updateOne(
            { _id },
            {
              $set: { platform, commentId: cm.id, postId: post.id, postTitle: post.title, objectId: r.id, text: cm.text, author: cm.author, at: cm.at ? new Date(cm.at) : null, link: cm.link || r.url || "", syncedAt: now },
              $setOnInsert: { firstSeen: now, status: cm.repliedByUs ? "replied" : "new" },
            },
            { upsert: true },
          );
          if (res.upsertedCount) added += 1;
          // Answered in the app since: no longer waiting.
          else if (cm.repliedByUs) await c.updateOne({ _id, status: "new" }, { $set: { status: "replied", repliedElsewhere: true } });
        }
      }
    }
    const purged = (await c.deleteMany({ firstSeen: { $lt: new Date(now.getTime() - KEEP_DAYS * DAY_MS) } })).deletedCount;
    log(`💬 ${added} new comment${added === 1 ? "" : "s"} on ${posts.length} recent post${posts.length === 1 ? "" : "s"}${purged ? `, ${purged} old ones removed` : ""}.`);
    for (const e of errors) log(`  ✗ ${e}`);
    let drafted = 0;
    if (draft && makerProvider()) {
      const waiting = await c.find({ status: "new", draft: { $exists: false } }).sort({ at: -1 }).limit(DRAFTS_PER_RUN).toArray();
      for (const w of waiting) {
        try {
          await draftCommentReply(w._id, ask ? { ask } : {});
          drafted += 1;
        } catch (err) {
          log(`  draft failed: ${err.message}`);
        }
      }
      if (drafted) log(`Drafted ${drafted} repl${drafted === 1 ? "y" : "ies"}: read and send them in 💬 Comments.`);
    }
    await markers.updateOne({ _id: "social-comments" }, { $set: { at: now, added, error: errors.size ? [...errors].slice(0, 3).join(" · ") : null } });
    return { posts: posts.length, added, drafted, purged, errors: [...errors] };
  } finally {
    running.value = false;
  }
}

async function nextDaily(markers, now) {
  const { nextRunAt } = await import("./search.mjs");
  const m = await markers.findOne({ _id: "social-comments" });
  return nextRunAt({ now, time: settings.search?.time || "06:30", timeZone: settings.timezone, lastRunAt: m?.dailyAt || null }).getTime();
}

// ── Drafting ─────────────────────────────────────────────────────────────────
function system() {
  if (!has("exams")) return replySystem({ max: MAX_REPLY, where: "comment under one of its social posts" });
  return `You write SkillStar's public reply to one comment under one of its social posts. SkillStar is a learning app for Indian children (LKG to Class 12) that makes exam prep feel like play, with Baba the AI tutor. The page talks to parents.
Write as the SkillStar team: warm, short, specific to what they said. At most ${MAX_REPLY} characters, 1-3 sentences.
- A puzzle answer: say kindly whether it's right using the post's notes (the right answer and why); if wrong, give the idea in one line without making anyone feel bad. Praise the effort either way.
- A question about SkillStar: answer only from the post's facts; if unsure, invite them to message us or email ${brand.supportEmail}.
- A complaint: say sorry plainly and invite them to email ${brand.supportEmail}. Never argue.
- Never ask for personal details (phone, email, a child's name or school), never promise marks or results, no links, no hashtags, no "like/share/follow" asks, no prices or rupee values for credits.
- If it reads as written by a child, be kind and simple and suggest asking a parent.
- Spam, abuse or nothing to answer (just an emoji, a tag of someone): answer {"skip": true, "why": "..."}.
Reply in the commenter's language (English if unsure). In Malayalam, Baba is ബബ, never ബാബ.
Answer with JSON only: {"reply": "..."} or {"skip": true, "why": "..."}.`;
}

function commentText(doc, post) {
  return [
    `Post: ${post?.title || doc.postTitle}`,
    post?.notes ? `Post notes (the puzzle's question, right answer and why, if any): ${post.notes.slice(0, 1200)}` : "",
    post?.captions?.default?.en ? `Post caption: ${post.captions.default.en.slice(0, 800)}` : "",
    `Platform: ${doc.platform}`,
    `Comment: ${doc.text}`,
  ].filter(Boolean).join("\n");
}

/** Copy rules + the length limit. errors block sending. */
export async function checkCommentReply(text) {
  const t = String(text || "").trim();
  const r = await checkCopy({ texts: [t] });
  const errors = [...r.errors];
  if (!t) errors.push({ rule: "empty", message: "Write a reply first." });
  if (t.length > MAX_REPLY) errors.push({ rule: "length", message: `${t.length} characters: keep it under ${MAX_REPLY}.` });
  return { ok: errors.length === 0, errors, warnings: r.warnings.filter((w) => w.rule !== "exam-disclaimer") };
}

/** AI draft for one comment, saved (not sent). `ask` is swappable for tests. */
export async function draftCommentReply(id, { ask = askVisionJson, provider = makerProvider() } = {}) {
  if (!provider) throw new Error("Choose an AI in Settings → AI: editing or AI: writing, or write the reply yourself.");
  const c = await col("social_comments");
  const doc = await c.findOne({ _id: id });
  if (!doc) throw new Error(`No comment ${id}.`);
  const post = await getPost(doc.postId).catch(() => null);
  let text = commentText(doc, post);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let j;
    try {
      j = await ask({ provider, system: system(), text });
    } catch (err) {
      if (err instanceof BadReply && attempt < 2) continue;
      throw err;
    }
    if (j.skip) {
      await c.updateOne({ _id: id }, { $set: { draft: { text: "", skipSuggested: String(j.why || "nothing to answer").slice(0, 140), by: provider, at: new Date(), checks: null } } });
      return { id, skip: true, why: j.why };
    }
    const reply = String(j.reply || "").trim();
    if (reply && reply.length <= MAX_REPLY) {
      const checks = await checkCommentReply(reply);
      if (!checks.ok && attempt < 2) {
        text = `${commentText(doc, post)}\n\nYour last reply broke these rules, rewrite it: ${checks.errors.map((e) => e.message).join(" ")}`;
        continue;
      }
      await c.updateOne({ _id: id }, { $set: { draft: { text: reply, by: provider, at: new Date(), checks } } });
      return { id, draft: reply, checks };
    }
    text = `${commentText(doc, post)}\n\nYour last reply was ${reply.length} characters. Keep it under ${MAX_REPLY}.`;
  }
  throw new Error("The AI couldn't write a short enough reply. Write it yourself.");
}

/** The owner's (or Claude's) own wording, saved as the draft. */
export async function saveCommentDraft(id, text, { by = "owner" } = {}) {
  const checks = await checkCommentReply(text);
  const r = await (await col("social_comments")).updateOne({ _id: id }, { $set: { draft: { text: String(text || "").trim(), by, at: new Date(), checks } } });
  if (!r.matchedCount) throw new Error(`No comment ${id}.`);
  return { id, checks };
}

/** Posts the reply on the platform. Only 💬 Comments → Send calls this. */
export async function sendCommentReply(id, text) {
  const t = String(text || "").trim();
  const checks = await checkCommentReply(t);
  if (!checks.ok) throw new Error(checks.errors.map((e) => e.message).join(" "));
  const c = await col("social_comments");
  // One send at a time: a double click never posts twice, and a sent reply can't be sent again.
  const claimed = await c.findOneAndUpdate({ _id: id, status: "new", sending: { $ne: true } }, { $set: { sending: true } });
  if (!claimed) throw new Error("That comment doesn't exist, was already answered, or its reply is being sent.");
  try {
    const r = await SENDERS[claimed.platform](claimed.commentId, t);
    await c.updateOne({ _id: id }, { $set: { status: "replied", reply: { text: t, at: new Date(), id: r.id || null } }, $unset: { sending: "", draft: "" } });
    return { id, replied: true };
  } catch (err) {
    await c.updateOne({ _id: id }, { $unset: { sending: "" } });
    throw err;
  }
}

/** No reply needed (spam, an emoji, already answered elsewhere). Reversible. */
export async function setCommentSkipped(id, skipped = true) {
  const r = await (await col("social_comments")).updateOne({ _id: id, status: skipped ? "new" : "skipped" }, { $set: { status: skipped ? "skipped" : "new" } });
  if (!r.matchedCount) throw new Error("That comment isn't waiting (or doesn't exist).");
  return { id, status: skipped ? "skipped" : "new" };
}

// ── The tab and the MCP tool ─────────────────────────────────────────────────
const out = (d, { withAuthor = true } = {}) => ({
  id: d._id,
  platform: d.platform,
  postId: d.postId,
  postTitle: d.postTitle,
  ...(withAuthor ? { author: d.author } : {}),
  text: d.text,
  at: d.at,
  link: d.link,
  status: d.status,
  draft: d.draft || null,
  reply: d.reply || null,
  repliedElsewhere: !!d.repliedElsewhere,
});

export async function commentsOverview({ filter = "new", withAuthor = true, limit = 200 } = {}) {
  const c = await col("social_comments");
  const q = filter === "all" ? {} : { status: filter };
  const list = await c.find(q).sort({ at: -1 }).limit(limit).toArray();
  const counts = Object.fromEntries(await Promise.all(["new", "replied", "skipped"].map(async (s) => [s, await c.countDocuments({ status: s })])));
  const m = await (await col("markers")).findOne({ _id: "social-comments" });
  const replied = await c.find({ status: "replied", "reply.at": { $exists: true }, at: { $ne: null } }).project({ at: 1, reply: 1 }).sort({ "reply.at": -1 }).limit(100).toArray();
  const mins = replied.map((d) => (new Date(d.reply.at) - new Date(d.at)) / 60_000).filter((x) => x >= 0).sort((a, b) => a - b);
  return {
    enabled: !!settings.comments?.enabled,
    running: running.value,
    lastRun: m?.at || null,
    lastError: m?.error || null,
    nextCheck: await nextCommentsCheck().catch(() => null),
    counts: { ...counts, medianReplyMinutes: mins.length ? Math.round(mins[Math.floor(mins.length / 2)]) : null },
    comments: list.map((d) => out(d, { withAuthor })),
  };
}
