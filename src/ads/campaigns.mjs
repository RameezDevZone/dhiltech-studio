// 📣 Campaigns: what was paid for ads and what came of it, typed in by the owner from the platform's own
// page. Money is kept in whole hundredths of its currency; currencies are never added together.
import { ObjectId } from "mongodb";

import { col } from "../db.mjs";
import { isDay, toPaise } from "../finance/money.mjs";

// The platforms. `sync` reads a campaign's numbers by API: none is built yet. To add one, give it
// `sync({ campaign, from, to })` → { spent, impressions, clicks, installs } and its sign-in in Settings;
// saveCampaign then keeps those four fields out of the owner's form.
export const PROVIDERS = [
  { id: "google", label: "Google Ads", sync: null, console: "https://ads.google.com/aw/campaigns", needs: ["a Google Ads account with billing", "a developer token from a Google Ads manager account (Google reviews the request)", "the owner's sign-in with the Google Ads permission"] },
  { id: "meta", label: "Facebook and Instagram", sync: null, console: "https://adsmanager.facebook.com/adsmanager/manage/campaigns", needs: ["an ad account in Meta Business Suite", "a Meta app with the ads_read permission", "a sign-in by someone who may see that ad account"] },
  { id: "other", label: "Somewhere else", sync: null, console: "", needs: [] },
];
export const providersView = () => PROVIDERS.map(({ sync, ...p }) => ({ ...p, connected: !!sync }));

const text = (v, max) => String(v ?? "").trim().slice(0, max);
const whole = (v, what) => {
  if (v === "" || v === null || v === undefined) return null; // not known is not zero
  const n = Number(String(v).replace(/[,\s]/g, ""));
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${what} must be a whole number.`);
  return n;
};
const amount = (v, what) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = toPaise(v, what);
  if (n < 0) throw new Error(`${what} can't be below zero.`);
  return n;
};
const div = (a, b) => (a === null || !b ? null : a / b);
/** The sums worth knowing. Null when a number is missing, never a guess. */
export const results = (c) => ({ perInstall: div(c.spent, c.installs), perClick: div(c.spent, c.clicks), clickRate: div(c.clicks, c.impressions), installRate: div(c.installs, c.clicks) });
const view = ({ _id, ...c }) => ({ id: String(_id), ...c, ...results(c) });
const oid = (id) => {
  if (!ObjectId.isValid(id)) throw new Error("Campaign not found.");
  return new ObjectId(id);
};

export async function saveCampaign(input, id) {
  const name = text(input.name, 100);
  if (!name) throw new Error("Give the campaign a name.");
  if (!PROVIDERS.some((p) => p.id === input.platform)) throw new Error("Choose where it runs.");
  const currency = text(input.currency, 20).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("The currency has three letters, like INR.");
  for (const [k, what] of [["start", "The first day"], ["end", "The last day"]]) if (input[k] && !isDay(input[k])) throw new Error(`${what} must be a date.`);
  if (input.start && input.end && input.end < input.start) throw new Error("The last day is before the first.");
  const countries = [...new Set(String(Array.isArray(input.countries) ? input.countries.join(",") : input.countries || "").toUpperCase().split(/[\s,;]+/).filter(Boolean))].slice(0, 60);
  const odd = countries.find((c) => !/^[A-Z]{2}$/.test(c));
  if (odd) throw new Error(`Countries are two letters each, like IN, AE. “${odd.slice(0, 20)}” isn't.`);
  const doc = {
    platform: input.platform, name, countries, start: input.start || "", end: input.end || "", currency,
    dailyBudget: amount(input.dailyBudget, "The daily budget"), spent: amount(input.spent, "The amount spent"),
    impressions: whole(input.impressions, "Times shown"), clicks: whole(input.clicks, "Clicks"), installs: whole(input.installs, "Installs"),
    note: text(input.note, 1000), updatedAt: new Date(),
  };
  if (doc.clicks !== null && doc.impressions !== null && doc.clicks > doc.impressions) throw new Error("There can't be more clicks than times shown.");
  const wanted = (Array.isArray(input.creatives) ? input.creatives : []).map(String).slice(0, 50);
  doc.creatives = (await (await col("ad_creatives")).find({ _id: { $in: wanted } }, { projection: { _id: 1 } }).toArray()).map((c) => c._id);
  const c = await col("ad_campaigns");
  if (!id) return view({ _id: (await c.insertOne({ ...doc, createdAt: new Date() })).insertedId, ...doc });
  const saved = await c.findOneAndUpdate({ _id: oid(id) }, { $set: doc }, { returnDocument: "after" });
  if (!saved) throw new Error("Campaign not found.");
  return view(saved);
}
export async function deleteCampaign(id) {
  if (!(await (await col("ad_campaigns")).deleteOne({ _id: oid(id) })).deletedCount) throw new Error("Campaign not found.");
}

/** One total per currency. A rate uses only the campaigns that have both of its numbers. */
export function totals(list) {
  const by = {};
  for (const c of list) (by[c.currency] ||= []).push(c);
  return Object.entries(by).map(([currency, all]) => {
    const sum = (k, rows = all) => rows.reduce((n, c) => n + (c[k] || 0), 0);
    const both = (a, b) => {
      const rows = all.filter((c) => c[a] !== null && c[b] !== null);
      return div(sum(a, rows), sum(b, rows));
    };
    return { currency, campaigns: all.length, spent: sum("spent"), impressions: sum("impressions"), clicks: sum("clicks"), installs: sum("installs"), perInstall: both("spent", "installs"), clickRate: both("clicks", "impressions") };
  });
}
export async function listCampaigns() {
  const all = (await (await col("ad_campaigns")).find({}).sort({ start: -1, createdAt: -1 }).toArray()).map(view);
  return { campaigns: all, totals: totals(all), providers: providersView() };
}
