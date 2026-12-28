// The social plan's setup checklist: which items the owner has ticked (MongoDB
// `plan` collection, one doc) plus items the Studio can tell are done by itself
// (an account connected, the profile links filled in, a profile kit made).
import { col } from "./db.mjs";
import { settings } from "./config.mjs";
import { latestProfileKit } from "./profileKit.mjs";
import { connections } from "./publish/index.mjs";
import { connected as skillstarConnected } from "./skillstar.mjs";
import { CHECKLIST, planView } from "./socialPlan.mjs";
import { brand, has } from "./brand.mjs";
import { genericChecklist, genericPlanView } from "./genericPlan.mjs";

const DOC = "checklist";
const checklistItems = () => (has("content") ? CHECKLIST : genericChecklist());

async function ticked() {
  return (await (await col("plan")).findOne({ _id: DOC }))?.done || {};
}

export async function setChecklistItem(id, done, { by = "owner" } = {}) {
  if (!checklistItems().some((i) => i.id === id)) throw new Error(`Unknown checklist item ${id}`);
  const update = done ? { $set: { [`done.${id}`]: { at: new Date(), by } } } : { $unset: { [`done.${id}`]: "" } };
  await (await col("plan")).updateOne({ _id: DOC }, update, { upsert: true });
  return checklistStatus();
}

// The Store tab's listing is saved, scores 80+ and has target keywords.
async function asoReady() {
  const { asoSummary } = await import("./aso.mjs");
  const a = await asoSummary();
  return a.stores.length > 0 && a.stores.every((x) => x.score >= 80) && a.keywords > 0;
}

async function autoDone() {
  const [conn, kit] = await Promise.all([connections().catch(() => ({})), latestProfileKit().catch(() => [])]);
  const links = settings.links || {};
  return {
    "connected:instagram_facebook": !!conn.instagram_facebook?.connected,
    "connected:youtube": !!conn.youtube?.connected,
    "connected:linkedin": !!conn.linkedin?.connected,
    // The accounts opened first; LinkedIn's link belongs to its own (later) item.
    links: ["instagram", "facebook", "youtube", ...(has("content") ? ["whatsapp"] : [])].every((k) => String(links[k] || "").trim()),
    profileKit: kit.length > 0,
    skillstar: skillstarConnected(),
    facts: brand.facts.length >= 3,
    aso: await asoReady().catch(() => false),
    // Challenge comments: Meta with the two comment permissions and YouTube with the manage scope.
    comments: !!conn.instagram_facebook?.comments && !!conn.youtube?.comments,
    // Results + replies (📈 / 💬): Meta with the insight and reply permissions, YouTube with Analytics.
    insights: !!conn.instagram_facebook?.insights && !!conn.youtube?.analytics,
  };
}

// Every checklist item with done / doneBy (owner tick or the Studio's own check).
export async function checklistStatus() {
  const [marks, auto] = await Promise.all([ticked(), autoDone()]);
  const items = checklistItems().map((i) => {
    const byStudio = i.auto ? !!auto[i.auto] : false;
    const mark = marks[i.id];
    return { ...i, done: byStudio || !!mark, doneBy: byStudio ? "studio" : mark ? mark.by : null, doneAt: mark?.at || null, auto: !!i.auto };
  });
  return { items, done: items.filter((i) => i.done).length, total: items.length };
}

export async function planStatus() {
  const [checklist, profileKit] = await Promise.all([checklistStatus(), latestProfileKit().catch(() => [])]);
  return { plan: has("content") ? planView() : genericPlanView(), checklist, profileKit };
}
