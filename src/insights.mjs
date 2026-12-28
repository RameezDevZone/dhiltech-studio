// 📈 Results (owner's request 2026-11-23: "measure what brings the right people"). Once a day, in
// the search check's slot (so the sleeping AWS host wakes once), the Studio reads each published
// post's numbers from Instagram, Facebook and YouTube (posts of the last WINDOW_DAYS days) and, with
// the Studio token, what posts led to on SkillStar: app installs per post (the Play link's
// utm_campaign = the post id) and new families / visitors per day. Aggregates only: nothing about a
// person is read or stored. The weekly review turns the numbers into "what to test next"
// (socialPlan.REVIEW_GUIDE) and is shown in the 📈 Results tab and given to Claude (post_results).
import { settings } from "./config.mjs";
import { col } from "./db.mjs";
import { facebookResults, instagramResults } from "./publish/meta.mjs";
import { youtubeResults } from "./publish/youtube.mjs";
import { listPosts } from "./queue.mjs";
import { connected, skillstar } from "./skillstar.mjs";
import { ACTIONS, PILLARS, REVIEW_GUIDE, WEEK } from "./socialPlan.mjs";
import { perApp } from "./tenant.mjs";
import { has } from "./brand.mjs";
import { pillars, weekSlots } from "./genericPlan.mjs";

export const WINDOW_DAYS = 35;
const DAY_MS = 86_400_000;
const HISTORY = 40;

// What each platform's numbers come from. LinkedIn and WhatsApp have none we can read.
const READERS = {
  instagram: (id, post) => instagramResults(id, post.kind === "video" ? "video" : "image"),
  facebook: (id, post) => facebookResults(id, post.kind === "video" ? "video" : "image"),
  youtube: (id, post, at) => youtubeResults(id, { since: at }),
};
export const READ_PLATFORMS = Object.keys(READERS);

const running = perApp(() => false);
export const resultsRunning = () => running.value;

const postedAt = (post) => {
  const times = Object.values(post.results || {}).filter((r) => r?.status === "posted" && r.at).map((r) => Date.parse(r.at));
  return times.length ? Math.min(...times) : post.date ? Date.parse(post.date) : null;
};

/** Published posts of the last `days` days (newest first). */
export async function recentPosted(days = WINDOW_DAYS, now = Date.now()) {
  return (await listPosts({ status: ["posted", "partly_posted"] }))
    .map((p) => ({ ...p, postedAt: postedAt(p) }))
    .filter((p) => p.postedAt && now - p.postedAt <= days * DAY_MS)
    .sort((a, b) => b.postedAt - a.postedAt);
}

/** Same daily slot as the search check. Null when off or when there's nothing to read. */
export async function nextResultsSync(now = new Date()) {
  if (!settings.results?.enabled) return null;
  // Nothing to read: no post on Instagram, Facebook or YouTube lately and no SkillStar token.
  const readable = (await recentPosted(WINDOW_DAYS, now.getTime())).some((p) => Object.entries(p.results || {}).some(([platform, r]) => READERS[platform] && r?.status === "posted" && r.id));
  if (!readable && !connected()) return null;
  const { nextRunAt } = await import("./search.mjs");
  const m = await (await col("markers")).findOne({ _id: "results-sync" });
  return nextRunAt({ now, time: settings.search?.time || "06:30", timeZone: settings.timezone, lastRunAt: m?.attemptAt || null });
}

/** Reads every recent post's numbers (+ SkillStar's growth). Errors are kept per post, never thrown per post. */
export async function syncResults({ log = () => {} } = {}) {
  if (running.value) throw new Error("Results are already being read.");
  running.value = true;
  const markers = await col("markers");
  await markers.updateOne({ _id: "results-sync" }, { $set: { attemptAt: new Date() } }, { upsert: true });
  try {
    const c = await col("post_results");
    const posts = await recentPosted();
    const errors = new Map();
    let read = 0;
    for (const post of posts) {
      for (const [platform, r] of Object.entries(post.results || {})) {
        if (r?.status !== "posted" || !r.id || !READERS[platform]) continue;
        const _id = `${post.id}:${platform}`;
        try {
          const metrics = await READERS[platform](r.id, post, r.at);
          await c.updateOne(
            { _id },
            { $set: { postId: post.id, platform, objectId: r.id, postedAt: new Date(r.at || post.postedAt), metrics, syncedAt: new Date(), error: null }, $push: { history: { $each: [{ at: new Date(), metrics }], $slice: -HISTORY } } },
            { upsert: true },
          );
          read += 1;
        } catch (err) {
          errors.set(`${platform}: ${err.message}`, (errors.get(`${platform}: ${err.message}`) || 0) + 1);
          await c.updateOne({ _id }, { $set: { postId: post.id, platform, objectId: r.id, postedAt: new Date(r.at || post.postedAt), error: err.message, syncedAt: new Date() } }, { upsert: true });
        }
      }
    }
    log(`📈 Read ${read} post result${read === 1 ? "" : "s"} from ${posts.length} post${posts.length === 1 ? "" : "s"} of the last ${WINDOW_DAYS} days.`);
    for (const [msg, n] of errors) log(`  ✗ ${msg}${n > 1 ? ` (${n} posts)` : ""}`);
    let growth = null;
    if (connected()) {
      try {
        growth = await skillstar.growth(WINDOW_DAYS);
        await markers.updateOne({ _id: "results-growth" }, { $set: { at: new Date(), growth } }, { upsert: true });
        log(`  SkillStar: ${growth.installs.reduce((s, x) => s + x.installs, 0)} app installs from posts, ${growth.daily.reduce((s, d) => s + d.newFamilies, 0)} new families in ${growth.days} days.`);
      } catch (err) {
        errors.set(`SkillStar: ${err.message}`, 1);
        log(`  ✗ SkillStar growth: ${err.message}`);
      }
    }
    const lastError = errors.size ? [...errors.keys()].slice(0, 3).join(" · ") : null;
    await markers.updateOne({ _id: "results-sync" }, { $set: { at: new Date(), read, posts: posts.length, error: lastError } }, { upsert: true });
    return { read, posts: posts.length, errors: [...errors.keys()], growth: !!growth };
  } finally {
    running.value = false;
  }
}

// ── The review (pure: tests feed it posts, rows and growth) ──────────────────
const sum = (list, key) => list.reduce((s, x) => s + (Number(x?.[key]) || 0), 0);
const median = (list) => {
  const v = list.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const KEYS = ["views", "reach", "likes", "comments", "saved", "shares", "follows", "profile_visits", "subscribersGained"];

/** One post's numbers added up across platforms, plus its installs (utm_campaign = post id). */
export function postTotals(post, rows, installsByPost = {}) {
  const mine = rows.filter((r) => r.postId === post.id && r.metrics);
  const t = Object.fromEntries(KEYS.map((k) => [k, sum(mine.map((r) => r.metrics), k)]));
  const follows = t.follows + t.subscribersGained;
  const engaged = t.likes + t.comments + t.saved + t.shares;
  const reach = t.reach || t.views;
  const ig = mine.find((r) => r.platform === "instagram")?.metrics || {};
  const yt = mine.find((r) => r.platform === "youtube")?.metrics || {};
  return {
    views: t.views,
    reach: t.reach,
    likes: t.likes,
    comments: t.comments,
    saves: t.saved,
    shares: t.shares,
    follows,
    profileVisits: t.profile_visits,
    installs: installsByPost[post.id] || 0,
    engagementRate: reach ? Math.round((engaged / reach) * 1000) / 10 : null,
    skipRate: ig.reels_skip_rate ?? null,
    avgWatchSeconds: yt.avgWatchSeconds ?? ig.avgWatchSeconds ?? null,
    avgViewPercent: yt.avgViewPercent ?? null,
    platforms: Object.fromEntries(mine.map((r) => [r.platform, r.metrics])),
    errors: rows.filter((r) => r.postId === post.id && r.error).map((r) => `${r.platform}: ${r.error}`),
  };
}

const SLOT_LABEL_ALL = Object.fromEntries(WEEK.map((s) => [s.id, `${s.series || PILLARS.find((p) => p.id === s.pillar)?.label || s.id}`]));

const slotLabel = (id) => {
  if (has("content")) return SLOT_LABEL_ALL[id];
  const s = weekSlots().find((x) => x.id === id);
  return s ? s.series || pillars().find((p) => p.id === s.pillar)?.label : undefined;
};

/**
 * The weekly review: this period vs the one before, each post's numbers, and notes from
 * REVIEW_GUIDE where the numbers say so. Relative notes ("lots of saves") need ≥ 3 posts of
 * history, so a new page gets plain numbers before it gets advice.
 */
export function buildReview({ posts, rows, growth = null, now = Date.now(), days = 7 }) {
  const installsByPost = {};
  for (const row of growth?.installs || []) installsByPost[row.campaign] = (installsByPost[row.campaign] || 0) + row.installs;
  const all = posts.map((p) => ({ post: p, t: postTotals(p, rows, installsByPost) }));
  const start = now - days * DAY_MS;
  const prevStart = start - days * DAY_MS;
  const inWeek = all.filter((x) => x.post.postedAt >= start);
  const inPrev = all.filter((x) => x.post.postedAt >= prevStart && x.post.postedAt < start);
  const total = (list) => Object.fromEntries(["views", "reach", "saves", "shares", "comments", "follows", "profileVisits", "installs"].map((k) => [k, sum(list.map((x) => x.t), k)]));
  const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
  const daily = growth?.daily || [];
  const dayTotal = (from, to, key) => daily.filter((d) => d.date >= ymd(from) && d.date < ymd(to)).reduce((s, d) => s + (d[key] || 0), 0);

  const base = all.filter((x) => x.t.reach || x.t.views);
  const enough = base.length >= 3;
  const med = (key, kind) => median(base.filter((x) => !kind || (kind === "video") === (x.post.kind === "video")).map((x) => x.t[key]));
  const notes = new Map();
  const note = (i, post) => {
    const n = notes.get(i) || { ...REVIEW_GUIDE[i], posts: [] };
    if (post && !n.posts.some((p) => p.id === post.id)) n.posts.push({ id: post.id, title: post.title });
    notes.set(i, n);
  };
  for (const { post, t } of inWeek) {
    if (post.kind === "video" && ((t.skipRate != null && t.skipRate >= 50) || (t.avgViewPercent != null && t.avgViewPercent < 40))) note(0, post);
    if (enough) {
      const views = med("views", post.kind);
      if (views && t.views >= 1.5 * views && t.follows === 0) note(1, post);
      const visits = med("profileVisits");
      if (visits && t.profileVisits >= 2 * visits && t.installs === 0) note(2, post);
      const saves = med("saves");
      if (t.saves >= 3 && t.saves >= 2 * (saves || 0)) note(4, post);
      const shares = med("shares");
      if (t.shares >= 3 && t.shares >= 2 * (shares || 0)) note(5, post);
    }
  }
  const week = total(inWeek);
  const prev = total(inPrev);
  const newFamilies = dayTotal(start, now + DAY_MS, "newFamilies");
  const newFamiliesPrev = dayTotal(prevStart, start, "newFamilies");
  if (growth && week.installs > 0 && newFamilies <= newFamiliesPrev && newFamiliesPrev > 0) note(3, null);
  if (enough && week.views > prev.views * 1.3 && week.follows <= prev.follows) note(1, null);

  // Which weekly slots do best (median reach and engagement over the whole window).
  const bySlot = new Map();
  for (const x of base) bySlot.set(x.post.slot || x.post.theme || "other", [...(bySlot.get(x.post.slot || x.post.theme || "other") || []), x]);
  const slots = [...bySlot]
    .map(([slot, list]) => ({ slot, label: slotLabel(slot) || slot, posts: list.length, medianReach: median(list.map((x) => x.t.reach || x.t.views)), engagementRate: median(list.map((x) => x.t.engagementRate)), saves: sum(list.map((x) => x.t), "saves"), installs: sum(list.map((x) => x.t), "installs") }))
    .sort((a, b) => (b.medianReach || 0) - (a.medianReach || 0));
  const best = [...inWeek].filter((x) => x.t.reach || x.t.views).sort((a, b) => (b.t.engagementRate || 0) - (a.t.engagementRate || 0)).slice(0, 3).map((x) => ({ id: x.post.id, title: x.post.title, engagementRate: x.t.engagementRate, reach: x.t.reach || x.t.views, saves: x.t.saves, installs: x.t.installs }));

  return {
    period: { from: new Date(start).toISOString(), to: new Date(now).toISOString(), days },
    week: { posts: inWeek.length, ...week, newFamilies, visitors: dayTotal(start, now + DAY_MS, "visitors"), mockTestsTaken: dayTotal(start, now + DAY_MS, "mockTestsTaken") },
    previous: { posts: inPrev.length, ...prev, newFamilies: newFamiliesPrev, visitors: dayTotal(prevStart, start, "visitors"), mockTestsTaken: dayTotal(prevStart, start, "mockTestsTaken") },
    notes: [...notes.values()],
    adviceNeedsHistory: !enough,
    best,
    slots,
    posts: all.map(({ post, t }) => ({ id: post.id, title: post.title, slot: post.slot, theme: post.theme, kind: post.kind, action: post.action ? ACTIONS[post.action]?.label || post.action : null, series: post.series, trialReel: post.trialReel || null, collaborators: post.collaborators || [], postedAt: new Date(post.postedAt).toISOString(), ...t })),
  };
}

/** The 📈 Results tab and the post_results tool. */
export async function resultsOverview({ days = 7, now = Date.now() } = {}) {
  const posts = await recentPosted(WINDOW_DAYS, now);
  const rows = await (await col("post_results")).find({ postId: { $in: posts.map((p) => p.id) } }).project({ history: 0 }).toArray();
  const markers = await col("markers");
  const [sync, g] = await Promise.all([markers.findOne({ _id: "results-sync" }), markers.findOne({ _id: "results-growth" })]);
  const review = buildReview({ posts, rows, growth: g?.growth || null, now, days });
  return {
    enabled: !!settings.results?.enabled,
    running: running.value,
    lastSync: sync?.at || null,
    lastError: sync?.error || null,
    nextSync: await nextResultsSync().catch(() => null),
    skillstar: connected() ? (g?.at ? { at: g.at } : { at: null }) : null,
    ...review,
  };
}
