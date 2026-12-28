// The All apps page: how each app's marketing stands, at a glance.
import { asoSummary } from "./aso.mjs";
import { boot } from "./boot.mjs";
import { settings } from "./config.mjs";
import { col } from "./db.mjs";
import { mondayOf, istYmd, addDays } from "./dates.mjs";
import { connections } from "./publish/index.mjs";
import { listPosts } from "./queue.mjs";
import { appIds, FEATURES, FONT_SETS, profileOf, repoProfile } from "./registry.mjs";
import { RULE_SETS } from "./ruleSets.mjs";
import { runInApp } from "./tenant.mjs";

async function one(id) {
  const p = profileOf(id);
  const base = { id, name: p.name, kind: p.kind, description: p.description, features: p.features, app: p.app, site: p.site, color: p.colors.primary || p.colors.orange, inRepo: !!repoProfile(id) };
  try {
    await boot();
    const monday = mondayOf(istYmd());
    const week = await listPosts({ from: `${monday}T00:00:00+05:30`, to: `${addDays(monday, 6)}T23:59:59+05:30` });
    const all = await listPosts();
    const next = all.filter((x) => x.status === "approved" && Date.parse(x.date) > Date.now()).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
    const conn = await connections().catch(() => ({}));
    const [comments, reviews] = await Promise.all([(await col("social_comments")).countDocuments({ status: "new" }).catch(() => 0), (await col("play_reviews")).countDocuments({ status: "new" }).catch(() => 0)]);
    return {
      ...base,
      week: { total: week.length, ideas: week.filter((x) => x.status === "idea").length, review: week.filter((x) => x.status === "draft").length, approved: week.filter((x) => x.status === "approved").length, posted: week.filter((x) => x.status === "posted").length, problems: week.filter((x) => ["failed", "partly_posted"].includes(x.status)).length },
      next: next ? { title: next.title, date: next.date } : null,
      connected: Object.entries(conn).filter(([, v]) => v?.connected).map(([k]) => k),
      autoPublish: settings.autoPublish,
      waiting: { comments, reviews },
      aso: await asoSummary().catch(() => ({ stores: [], keywords: 0 })),
    };
  } catch (err) {
    return { ...base, error: err.message };
  }
}

export async function overview() {
  const apps = await Promise.all(appIds().map((id) => runInApp(id, () => one(id))));
  return { apps, features: FEATURES, fonts: FONT_SETS, ruleSets: Object.fromEntries(Object.entries(RULE_SETS).map(([k, v]) => [k, v.label || k])) };
}
