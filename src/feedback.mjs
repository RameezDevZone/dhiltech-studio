// What people write in an app ("Feedback and suggestions", "Feedback & ideas", a feedback survey), on
// the ⭐ Reviews tab. Read from the app's own server each time the tab opens: SkillStar's Studio API
// for an app with "content", any other app's feedback feed (docs/finance.md) otherwise. The app takes
// out names and contact details first, so nobody here learns who wrote it. Never used in posts and
// never given to an AI. The only thing kept here is which ones the owner ticked off.
import { has } from "./brand.mjs";
import { settings } from "./config.mjs";
import { col } from "./db.mjs";
import { connected, CONNECT_HELP, skillstar } from "./skillstar.mjs";

export const FEEDBACK_FILTERS = ["new", "suggestion", "problem", "praise", "survey", "done", "all"];

const pick = {
  new: (i) => !i.done,
  done: (i) => i.done,
  all: () => true,
  ...Object.fromEntries(["suggestion", "problem", "praise", "survey"].map((k) => [k, (i) => i.kind === k])),
};

/** The app's own feed: the address in Settings, or the one beside its sales feed (…/studio/<any>/sales → …/studio/feedback). */
export function feedbackFeed() {
  const sales = String(settings.sales?.url || "").trim();
  const beside = /\/studio\/[^/]+\/sales\/?$/.test(sales) ? sales.replace(/\/[^/]+\/sales\/?$/, "/feedback") : "";
  return { url: String(settings.feedback?.url || "").trim() || beside, token: String(settings.sales?.token || "").trim() };
}

async function readFeed({ url, token }) {
  const u = new URL(url);
  if (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname)) throw new Error("The feedback feed's address must start with https://.");
  // No redirects: the token must only ever reach the address the owner typed.
  const res = await fetch(u, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(20_000) })
    .catch(() => { throw new Error("The app's server did not answer. Try again in a minute."); });
  if (res.status === 401) throw new Error("The app refused the token (Settings → Sales).");
  if (res.status === 404) throw new Error("The app's server has no feedback feed yet. It comes with its next update.");
  if (!res.ok) throw new Error(`The app's server answered ${res.status}.`);
  const data = await res.json();
  if (!Array.isArray(data?.items)) throw new Error("The app's answer has no list of feedback.");
  return data;
}

const FEED_HELP = "Not connected yet. Settings → Sales: fill in the app's sales feed and its token. Feedback is read from the same server.";

export async function feedbackOverview({ filter = "new" } = {}) {
  const own = has("content") ? null : feedbackFeed();
  if (own ? !(own.url && own.token) : !connected()) return { connected: false, help: own ? FEED_HELP : CONNECT_HELP };
  const data = await (own ? readFeed(own) : skillstar.feedback());
  const done = new Set((await (await col("family_feedback_done")).find({}, { projection: { _id: 1 } }).toArray()).map((d) => d._id));
  const items = (data.items || []).map((i) => ({
    id: String(i.id),
    kind: String(i.kind),
    message: i.message || "",
    score: i.score ?? null,
    liked: i.liked || "",
    improve: i.improve || "",
    platform: i.platform || "",
    appVersion: i.appVersion || "",
    at: i.at,
    done: done.has(String(i.id)),
  }));
  const count = (k) => items.filter(pick[k]).length;
  return {
    connected: true,
    survey: data.survey || null,
    counts: Object.fromEntries(FEEDBACK_FILTERS.map((k) => [k, count(k)])),
    items: items.filter(pick[filter] || pick.new),
  };
}

/** The owner's tick: dealt with (or not any more). */
export async function setFeedbackDone(id, done) {
  const c = await col("family_feedback_done");
  if (done) await c.updateOne({ _id: String(id) }, { $setOnInsert: { at: new Date() } }, { upsert: true });
  else await c.deleteOne({ _id: String(id) });
  return { id: String(id), done: !!done };
}
