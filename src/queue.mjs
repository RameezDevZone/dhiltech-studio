// The content calendar / review queue, in MongoDB (`posts`). Status changes that
// gate publishing (approve, claim for publishing) are single atomic updates
// filtered on the current status, so two processes can never post twice.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import { paths } from "./config.mjs";
import { claimOnce, col } from "./db.mjs";

export const PLATFORMS = ["instagram", "facebook", "youtube", "linkedin", "whatsapp", "x"];
export const STATUSES = ["idea", "draft", "approved", "publishing", "posted", "partly_posted", "failed", "rejected"];

const now = () => new Date().toISOString();
const posts = () => col("posts");
const out = (d) => (d ? (({ _id, ...rest }) => ({ id: _id, ...rest }))(d) : d);

function validate(post) {
  const bad = (post.platforms || []).filter((p) => !PLATFORMS.includes(p));
  if (bad.length) throw new Error(`Unknown platform(s): ${bad.join(", ")}. Use ${PLATFORMS.join(", ")}.`);
  if (post.status && !STATUSES.includes(post.status)) throw new Error(`Unknown status ${post.status}.`);
  if (post.date && Number.isNaN(Date.parse(post.date))) throw new Error(`Bad date ${post.date} (use ISO, e.g. 2026-10-20T18:30:00+05:30).`);
  if (post.linkPath && !LINK_PATH.test(post.linkPath)) throw new Error(`Link ${post.linkPath}: use a page path on the website, e.g. /exam-prep/imo/class-5.`);
  // Instagram collab partners (≤ 3 usernames) and trial reels (reels only): owner's request 2026-11-23.
  const collab = post.collaborators || [];
  if (!Array.isArray(collab) || collab.length > 3 || collab.some((u) => !/^[a-z0-9._]{1,30}$/.test(String(u)))) throw new Error("Collaborators: up to 3 Instagram usernames (letters, numbers, dots and underscores, no @).");
  if (post.trialReel && !TRIAL.includes(post.trialReel)) throw new Error(`Trial reel: ${TRIAL.join(" or ")}.`);
  if (post.trialReel && post.kind !== "video") throw new Error("Only reels can be trial reels.");
  // Hand edits of one platform's whole text: a string, or { title, description } for YouTube.
  for (const [p, v] of Object.entries(post.captionOverrides || {})) {
    if (!PLATFORMS.includes(p)) throw new Error(`Hand-edited text for an unknown platform ${p}.`);
    const ok = p === "youtube" ? v && typeof v === "object" && ["title", "description"].every((k) => v[k] == null || typeof v[k] === "string") : typeof v === "string";
    if (!ok) throw new Error(p === "youtube" ? "YouTube's hand-edited text is a title and a description." : `${p}'s hand-edited text must be text.`);
  }
  if (post.poll && (typeof post.poll.question !== "string" || !Array.isArray(post.poll.options) || post.poll.options.length !== 2)) throw new Error("A story poll is a question and exactly 2 answers.");
}

const TRIAL = ["MANUAL", "SS_PERFORMANCE"];

// A post's own page on the website (captions link to it instead of the landing page).
const LINK_PATH = /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/;

export async function listPosts({ status, from, to, platform } = {}) {
  const q = {};
  if (status) q.status = Array.isArray(status) ? { $in: status } : status;
  if (platform) q.platforms = platform;
  const list = (await (await posts()).find(q).toArray()).map(out);
  // Dates carry offsets, so compare as instants, not strings.
  return list
    .filter((p) => !from || (p.date && Date.parse(p.date) >= Date.parse(from)))
    .filter((p) => !to || (p.date && Date.parse(p.date) <= Date.parse(to)))
    .sort((a, b) => (a.date ? Date.parse(a.date) : Infinity) - (b.date ? Date.parse(b.date) : Infinity));
}

export async function getPost(id) {
  const post = out(await (await posts()).findOne({ _id: id }));
  if (!post) throw new Error(`No post ${id} in the queue.`);
  return post;
}

export async function createPost(input) {
  const id = input.id || `p-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 6)}`;
  const post = {
    _id: id,
    title: input.title || "Untitled post",
    theme: input.theme || "",
    brief: input.brief || "",
    date: input.date || null,
    platforms: input.platforms || ["instagram", "facebook"],
    kind: input.kind || "image",
    lang: input.lang || "en",
    captionLang: input.captionLang || input.lang || "en",
    assets: input.assets || [],
    captions: input.captions || {},
    hashtags: input.hashtags || [],
    aiPresenter: !!input.aiPresenter,
    aiVoice: !!input.aiVoice,
    // Who made a UGC video, said in the caption: null | paid | gifted | team (src/ugc.mjs).
    disclosure: input.disclosure || null,
    ugcId: input.ugcId || null,
    examNamed: input.examNamed || null,
    needsDisclaimer: !!input.needsDisclaimer,
    onImageText: input.onImageText || [],
    alsoStory: input.alsoStory !== false,
    linkPath: input.linkPath || null,
    // Growth (owner's request 2026-11-23): the slot's one action, its numbered series, whether it
    // gets a story poll kit (`poll` = {question, options[2]}, posted by hand), Instagram collab
    // partners and the trial-reel setting (null | MANUAL | SS_PERFORMANCE).
    action: input.action || null,
    series: input.series || null,
    wantsPoll: !!input.wantsPoll,
    poll: input.poll || null,
    collaborators: input.collaborators || [],
    trialReel: input.trialReel || null,
    // The weekly slot it fills (socialPlan.WEEK id) and the Content item it links (src/content.mjs).
    slot: input.slot || null,
    contentId: input.contentId || null,
    // The SkillStar challenge a launch post is for (📣 Make launch posts), when it has no Content item.
    challengeId: input.challengeId || null,
    checks: input.checks || null,
    status: input.status || (input.assets?.length ? "draft" : "idea"),
    results: input.results || {},
    notes: input.notes || "",
    history: input.history || [{ at: now(), by: input.by || "studio", event: "created" }],
    createdAt: input.createdAt || now(),
    updatedAt: now(),
  };
  validate(post);
  await (await posts()).insertOne(post);
  return out(post);
}

const EDITABLE = ["title", "theme", "brief", "date", "platforms", "kind", "lang", "captionLang", "assets", "captions", "captionOverrides", "hashtags", "aiPresenter", "aiVoice", "disclosure", "examNamed", "needsDisclaimer", "onImageText", "alsoStory", "linkPath", "checks", "notes", "poll", "collaborators", "trialReel"];
const QUIET = ["date", "notes", "checks", "needsDisclaimer"];

// Optimistic update: re-read and retry if someone else saved in between.
export async function updatePost(id, patch, { by = "studio", event = "edited" } = {}) {
  const c = await posts();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const post = await c.findOne({ _id: id });
    if (!post) throw new Error(`No post ${id} in the queue.`);
    const content = Object.keys(patch).some((k) => EDITABLE.includes(k));
    if (["publishing", "posted"].includes(post.status) && content) throw new Error(`Post ${id} is ${post.status}; it can't be edited any more.`);
    const next = { ...post };
    for (const k of EDITABLE) if (k in patch) next[k] = patch[k];
    if (patch.status) next.status = patch.status;
    if (patch.results) next.results = { ...post.results, ...patch.results };
    // Any content edit after approval sends it back for review.
    if (post.status === "approved" && Object.keys(patch).some((k) => EDITABLE.includes(k) && !QUIET.includes(k))) next.status = "draft";
    if (next.status === "idea" && next.assets?.length) next.status = "draft";
    validate(next);
    next.updatedAt = now();
    next.history = [...(post.history || []), { at: now(), by, event: patch.status && !content ? `status → ${patch.status}` : event }];
    const r = await c.replaceOne({ _id: id, updatedAt: post.updatedAt }, next);
    if (r.matchedCount === 1) return out(next);
  }
  throw new Error("The post was being changed elsewhere; try again.");
}

/** Keeps only real hand edits (blank ones = automatic again); null when none are left. */
export function cleanCaptionOverrides(o) {
  if (!o || typeof o !== "object") return null;
  const out = {};
  for (const [p, v] of Object.entries(o)) {
    if (p === "youtube") {
      const t = { title: typeof v?.title === "string" ? v.title.trim() : "", description: typeof v?.description === "string" ? v.description.trim() : "" };
      if (t.title || t.description) out[p] = Object.fromEntries(Object.entries(t).filter(([, x]) => x));
    } else if (typeof v === "string" && v.trim()) out[p] = v.trim();
  }
  return Object.keys(out).length ? out : null;
}

export async function deletePost(id) {
  const c = await posts();
  const post = await c.findOne({ _id: id });
  if (!post) throw new Error(`No post ${id}.`);
  if (post.status === "posted") throw new Error("A posted item stays in the history; reject or archive it instead.");
  await c.deleteOne({ _id: id, status: { $ne: "posted" } });
  return { deleted: id };
}

async function transition(id, fromStatuses, set, event, extraFilter = {}) {
  const c = await posts();
  const r = await c.findOneAndUpdate(
    { _id: id, status: { $in: fromStatuses }, ...extraFilter },
    { $set: { ...set, updatedAt: now() }, $push: { history: { at: now(), by: event.by, event: event.event } } },
    { returnDocument: "after" },
  );
  return out(r);
}

// Atomically moves a post into "publishing" so two schedulers can't post it twice.
export async function claimForPublishing(id) {
  const post = await transition(id, ["approved", "partly_posted", "failed"], { status: "publishing" }, { by: "scheduler", event: "publishing" }, { approvedAt: { $exists: true } });
  if (post) return post;
  const cur = await getPost(id);
  throw new Error(`Post ${id} is "${cur.status}"${cur.approvedAt ? "" : " and not approved"}. Only approved posts are published (approve it on the review page).`);
}

export async function approvePost(id, { by = "you" } = {}) {
  const cur = await getPost(id);
  if (!cur.assets?.length) throw new Error("Nothing to post yet: add a poster or video first.");
  if (cur.checks && cur.checks.ok === false) throw new Error("The copy check found errors. Fix them (or re-run the check) before approving.");
  const post = await transition(id, ["idea", "draft", "failed", "rejected", "partly_posted"], { status: "approved", approvedAt: now(), approvedBy: by }, { by, event: "approved" }, { "checks.ok": { $ne: false } });
  if (!post) throw new Error(`Post ${id} can't be approved while it's "${(await getPost(id)).status}".`);
  return post;
}

export async function recordResults(id, results, status) {
  const c = await posts();
  const set = { status, updatedAt: now() };
  for (const [k, v] of Object.entries(results)) set[`results.${k}`] = v;
  const r = await c.findOneAndUpdate({ _id: id }, { $set: set, $push: { history: { at: now(), by: "scheduler", event: `published: ${status}` } } }, { returnDocument: "after" });
  return out(r);
}

// The owner shared a platform by hand (💬: the phone's share sheet). Marks it done so the
// scheduler skips it; the status only moves once the post has been published, so an
// approved post still goes out to the other platforms on time. Compare-and-set on status.
export async function recordShared(id, platform) {
  for (let i = 0; i < 3; i += 1) {
    const post = await getPost(id);
    const result = { status: "posted", at: now(), note: "Shared by hand from the 💬 button" };
    const set = { [`results.${platform}`]: result, updatedAt: now() };
    if (["posted", "partly_posted", "failed"].includes(post.status)) {
      const merged = { ...(post.results || {}), [platform]: result };
      const all = post.platforms.map((p) => merged[p]?.status);
      set.status = all.every((s) => s === "posted") ? "posted" : all.some((s) => s === "posted") ? "partly_posted" : "failed";
    }
    const r = await (await posts()).findOneAndUpdate({ _id: id, status: post.status }, { $set: set, $push: { history: { at: now(), by: "you", event: `shared to ${platform}` } } }, { returnDocument: "after" });
    if (r) return out(r);
  }
  throw new Error(`Post ${id} kept changing; try again.`);
}

export async function postsWithAsset(assetId) {
  return (await (await posts()).find({ "assets.id": assetId }).sort({ updatedAt: -1 }).toArray()).map(out);
}

// A held post (its link isn't published yet, publish/index.mjs) is looked at again every 15 minutes.
const HOLD_RECHECK_MS = 15 * 60_000;
export async function duePosts(at = new Date()) {
  return (await listPosts({ status: "approved" })).filter((p) => p.date && Date.parse(p.date) <= at.getTime() && !(p.held && at.getTime() - new Date(p.held.at).getTime() < HOLD_RECHECK_MS));
}

/** Holds an approved post back (its page isn't published) without touching its status; null clears it. */
export async function setHeld(id, reason) {
  const update = reason ? { $set: { held: { reason, at: now() } } } : { $unset: { held: "" } };
  await (await posts()).updateOne({ _id: id }, update);
}

/** One platform's result fields (e.g. YouTube's privacy after "Make public"). */
export async function setResultFields(id, platform, fields) {
  const set = Object.fromEntries(Object.entries(fields).map(([k, v]) => [`results.${platform}.${k}`, v]));
  const r = await (await posts()).findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: now() }, $push: { history: { at: now(), by: "you", event: `${platform}: ${Object.entries(fields).map(([k, v]) => `${k} ${v}`).join(", ")}` } } }, { returnDocument: "after" });
  return out(r);
}

// Old library/queue.json (before MongoDB) moves in once.
export async function migrateLegacyQueue() {
  if (!existsSync(paths.legacyQueue) || !(await claimOnce("legacy-queue"))) return 0;
  const { posts: list = [] } = JSON.parse(readFileSync(paths.legacyQueue, "utf8"));
  let n = 0;
  for (const p of list) {
    if (await (await posts()).findOne({ _id: p.id })) continue;
    await createPost({ ...p, by: "migration" });
    if (p.approvedAt) await (await posts()).updateOne({ _id: p.id }, { $set: { approvedAt: p.approvedAt, approvedBy: p.approvedBy, status: p.status } });
    n += 1;
  }
  return n;
}
