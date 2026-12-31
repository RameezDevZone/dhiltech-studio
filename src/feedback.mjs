// What families write in SkillStar ("Feedback and suggestions", the feedback survey), on the ⭐ Reviews tab. Read from
// SkillStar's Studio API each time the tab opens. The app takes out names and contact details first, so nobody here
// learns who wrote it. Never used in posts and never given to an AI. The only thing kept here is which ones the owner
// ticked off. Any other app's feedback is read in its own admin portal, not here (owner's rule, 2026-12-31).
import { brand, has } from "./brand.mjs";
import { col } from "./db.mjs";
import { connected, CONNECT_HELP, skillstar } from "./skillstar.mjs";

export const FEEDBACK_FILTERS = ["new", "suggestion", "problem", "praise", "survey", "done", "all"];

const pick = {
  new: (i) => !i.done,
  done: (i) => i.done,
  all: () => true,
  ...Object.fromEntries(["suggestion", "problem", "praise", "survey"].map((k) => [k, (i) => i.kind === k])),
};

export async function feedbackOverview({ filter = "new" } = {}) {
  if (!has("content")) return { connected: false, help: `What people write in ${brand.name} is read in its own admin portal.` };
  if (!connected()) return { connected: false, help: CONNECT_HELP };
  const data = await skillstar.feedback();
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
