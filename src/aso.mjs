// 🏪 Store (ASO): the app's listing on Google Play and the App Store, per language: limits, checks and a
// score, target keywords with positions, competitors, experiments and export. The Studio never writes to
// a store: the owner pastes the texts or runs the exported files. Positions and competitors come from
// Apple's public search API; Google has none, so Play positions are typed in by hand.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

import { aboutApp, factsList } from "./appPrompts.mjs";
import { brand } from "./brand.mjs";
import { settings } from "./config.mjs";
import { claimOnce, col } from "./db.mjs";
import { askVisionJson, BadReply, makerProvider } from "./llm.mjs";
import { checkCopy, namedCompetitor } from "./rules.mjs";
import { APPS_DIR } from "./registry.mjs";
import { currentAppId, perApp } from "./tenant.mjs";

// ── The stores' own limits ───────────────────────────────────────────────────
export const STORES = {
  play: {
    label: "Google Play",
    fields: {
      title: { label: "App name", max: 30, min: 20 },
      short: { label: "Short description", max: 80, min: 55 },
      full: { label: "Full description", max: 4000, min: 1200, long: true },
      whatsNew: { label: "What's new", max: 500, long: true, optional: true },
    },
  },
  ios: {
    label: "App Store",
    fields: {
      title: { label: "App name", max: 30, min: 20 },
      subtitle: { label: "Subtitle", max: 30, min: 18 },
      keywords: { label: "Keywords (hidden, comma between)", max: 100, min: 80 },
      promo: { label: "Promotional text", max: 170, optional: true },
      full: { label: "Description", max: 4000, min: 800, long: true },
      whatsNew: { label: "What's new", max: 4000, long: true, optional: true },
    },
  },
};
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const key = (store, locale) => `${store}:${locale}`;
const chars = (s) => [...String(s || "")].length;

// Words neither store wants in a name, icon, short description or picture.
const PROMO = /(?:#\s?1\b|\b(?:best|top|free|no\.?\s?1|number one|sale|discount|cheapest|new!)\b)/i;
const CALLS = /\b(?:install|download|get it|play|try it|update) now\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;
const STOP = new Set("a an and are as at be by for from has have in into is it its more no not of on one or our so than that the their them then they this to up us we with you your all any can when what who how if every each only".split(" "));

export const words = (s) => String(s || "").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
const stem = (w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
const indexedText = (store, f) => (store === "ios" ? [f.title, f.subtitle, f.keywords] : [f.title, f.short, f.full]).join(" ");

/** Is every word of the search in this text (any order, simple plurals)? Stores match words, not phrases. */
export function covers(text, term) {
  const have = new Set(words(text).map(stem));
  const want = words(term).filter((w) => !STOP.has(w)).map(stem);
  return want.length > 0 && want.every((w) => have.has(w));
}

/**
 * Checks one listing. Pure apart from the app's copy rules. Returns {score, issues, coverage, counts};
 * an issue is {level error|warn|tip, field, message, cost}.
 */
export async function checkListing({ store, fields: f = {}, keywords = [] }) {
  const def = STORES[store];
  if (!def) throw new Error("Stores: play, ios");
  const issues = [];
  const add = (level, field, message, cost) => issues.push({ level, field, message, cost });
  for (const [k, d] of Object.entries(def.fields)) {
    const n = chars(f[k]);
    if (!n) {
      if (!d.optional) add("error", k, `${d.label} is empty.`, 20);
      continue;
    }
    if (n > d.max) add("error", k, `${d.label} is ${n} characters; the limit is ${d.max}.`, 25);
    else if (d.min && n < d.min) add("warn", k, `${d.label} uses ${n} of ${d.max} characters: room for another searched word.`, k === "full" ? 6 : 5);
  }
  const front = store === "ios" ? ["title", "subtitle"] : ["title", "short"];
  for (const k of front) {
    const v = f[k] || "";
    const m = PROMO.exec(v);
    if (m) add("error", k, `“${m[0]}” isn't allowed in the ${def.fields[k].label.toLowerCase()}: stores reject ranking and price words.`, 15);
    if (CALLS.test(v)) add("error", k, "No calls like “Install now” here: stores reject them.", 15);
    if (EMOJI.test(v)) add("error", k, "No emoji in the name or the line under it.", 10);
    if (/[!?]{2,}/.test(v)) add("warn", k, "Repeated punctuation looks like spam.", 3);
    const caps = (v.match(/\b[A-Z]{4,}\b/g) || []).filter((w) => !brand.name.includes(w));
    if (caps.length) add("warn", k, `Avoid all capitals (${caps.join(", ")}).`, 4);
  }
  // Another app's name anywhere, hidden keywords included, gets listings removed.
  for (const k of Object.keys(def.fields)) {
    const hit = namedCompetitor(f[k] || "");
    if (hit) add("error", k, hit.rule === "competitor" ? `“${hit.match}” is another app's name. Stores remove listings for that, hidden keywords too.` : `“${hit.match}”: ${hit.message}`, 25);
  }
  const copy = await checkCopy({ texts: Object.entries(f).filter(([k]) => def.fields[k] && k !== "keywords").map(([, v]) => v).filter(Boolean) });
  for (const e of copy.errors) if (!/^(competitor|blocked-word|length|link)/.test(e.rule)) add("error", "all", `${e.message}${e.match ? ` (“${e.match}”)` : ""}`, 12);

  // Words used twice across the name and the line under it are wasted: a word counts once.
  const a = words(f.title).filter((w) => !STOP.has(w)).map(stem);
  const b = words(f[front[1]]).filter((w) => !STOP.has(w)).map(stem);
  const twice = [...new Set([...b.filter((w) => a.includes(w)), ...a.filter((w, i) => a.indexOf(w) !== i)])];
  if (twice.length) add("warn", front[1], `Said twice in the name and ${def.fields[front[1]].label.toLowerCase()}: ${twice.join(", ")}. A word counts once; use the space for another.`, 4);

  if (store === "ios" && f.keywords) {
    if (/,\s/.test(f.keywords)) add("warn", "keywords", "Leave out the spaces after commas: each one costs a character.", 4);
    const list = f.keywords.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
    const known = new Set([...a, ...b]);
    const wasted = list.filter((w) => !/\s/.test(w) && known.has(stem(w)));
    if (wasted.length) add("warn", "keywords", `Already in the name or subtitle: ${wasted.join(", ")}. Apple counts them once; use other words.`, 6);
    const dup = list.filter((w, i) => list.findIndex((x) => stem(x) === stem(w)) !== i);
    if (dup.length) add("warn", "keywords", `Same word twice (or its plural): ${dup.join(", ")}.`, 4);
    if (list.some((w) => ["app", "free", "iphone", "ipad"].includes(w))) add("tip", "keywords", "“app”, “free” and device names are wasted here.", 2);
  }
  if (store === "play" && f.full) {
    const all = words(f.full);
    for (const k of keywords.slice(0, 30)) {
      const n = countPhrase(all, words(k.term));
      const share = (n * words(k.term).length) / Math.max(1, all.length);
      if (n > 6 && share > 0.03) add("warn", "full", `“${k.term}” is in the description ${n} times. Google treats that as stuffing: 2 to 5 is enough.`, 6);
    }
    const lead = keywords.filter((k) => (k.priority || 0) >= 4).slice(0, 3).filter((k) => !covers(f.full.slice(0, 260), k.term));
    if (lead.length) add("tip", "full", `The first lines don't mention: ${lead.map((k) => k.term).join(", ")}. Google reads the start most.`, 3);
  }
  const text = indexedText(store, f);
  const coverage = keywords.map((k) => ({ term: k.term, priority: k.priority || 3, in: covers(`${f.title} ${f[front[1]] || ""}`, k.term) ? "front" : covers(text, k.term) ? "listing" : "none" }));
  const missing = coverage.filter((c) => c.in === "none" && c.priority >= 4);
  if (!keywords.length) add("tip", "keywords", "Add target keywords below: then the Studio can check the listing uses them.", 5);
  else if (missing.length) add("warn", "all", `Important searches the listing can't be found for: ${missing.map((m) => m.term).join(", ")}.`, Math.min(15, missing.length * 4));
  const order = { error: 0, warn: 1, tip: 2 };
  issues.sort((x, y) => order[x.level] - order[y.level] || y.cost - x.cost);
  return { score: Math.max(0, 100 - issues.reduce((s, i) => s + i.cost, 0)), issues, coverage, counts: Object.fromEntries(Object.entries(def.fields).map(([k, d]) => [k, { used: chars(f[k]), max: d.max }])) };
}

function countPhrase(all, phrase) {
  let n = 0;
  for (let i = 0; phrase.length && i <= all.length - phrase.length; i += 1) if (phrase.every((w, j) => all[i + j] === w)) n += 1;
  return n;
}

// ── Listings ─────────────────────────────────────────────────────────────────
/** A repo app's starting texts (apps/<id>/aso.json), copied in once; then the page owns them. */
async function seed() {
  const file = path.join(APPS_DIR, currentAppId(), "aso.json");
  if (!existsSync(file) || !(await claimOnce("aso-seed"))) return;
  const s = JSON.parse(readFileSync(file, "utf8"));
  const at = new Date();
  for (const l of s.listings || []) await (await col("aso_listings")).updateOne({ _id: key(l.store, l.locale) }, { $setOnInsert: { store: l.store, locale: l.locale, fields: l.fields, note: l.note || "", needsNative: !!l.needsNative, updatedAt: at, live: false } }, { upsert: true });
  for (const k of s.keywords || []) await (await col("aso_keywords")).updateOne({ _id: k.term.toLowerCase() }, { $setOnInsert: { term: k.term, priority: k.priority || 3, note: k.note || "", addedAt: at } }, { upsert: true });
}

export async function listListings() {
  await seed();
  return (await (await col("aso_listings")).find({}).sort({ store: -1, locale: 1 }).toArray()).map(({ _id, ...d }) => ({ id: _id, ...d }));
}

export async function saveListing({ store, locale, fields, note, live, by = "owner" }) {
  if (!STORES[store]) throw new Error("Stores: play, ios");
  if (!LOCALE.test(String(locale || ""))) throw new Error("The language looks like en-IN or hi-IN.");
  const clean = {};
  for (const k of Object.keys(STORES[store].fields)) if (fields?.[k] !== undefined) clean[k] = String(fields[k]).replace(/\r\n/g, "\n").trim().slice(0, 6000);
  const c = await col("aso_listings");
  const old = await c.findOne({ _id: key(store, locale) });
  const next = { ...(old?.fields || {}), ...clean };
  const changed = Object.keys(next).filter((k) => next[k] !== (old?.fields?.[k] ?? ""));
  if (changed.length) await (await col("aso_history")).insertOne({ store, locale, at: new Date(), by, changed: Object.fromEntries(changed.map((k) => [k, { from: old?.fields?.[k] ?? "", to: next[k] }])) });
  await c.updateOne({ _id: key(store, locale) }, { $set: { store, locale, fields: next, updatedAt: new Date(), ...(note !== undefined ? { note: String(note).slice(0, 1000) } : {}), ...(live !== undefined ? { live: !!live, liveAt: live ? new Date() : null } : changed.length ? { live: false } : {}), ...(changed.length && by === "owner" ? { needsNative: false } : {}) } }, { upsert: true });
  return getListing(store, locale);
}

export async function getListing(store, locale) {
  const d = await (await col("aso_listings")).findOne({ _id: key(store, locale) });
  if (!d) return null;
  const { _id, ...l } = d;
  return { id: _id, ...l, check: await checkListing({ store, fields: l.fields, keywords: await listKeywords() }) };
}
export async function deleteListing(store, locale) {
  await (await col("aso_listings")).deleteOne({ _id: key(store, locale) });
}
export const listingHistory = async (limit = 30) => (await (await col("aso_history")).find({}).sort({ at: -1 }).limit(limit).toArray()).map(({ _id, ...h }) => ({ id: String(_id), ...h }));

// ── Keywords and positions ───────────────────────────────────────────────────
export async function listKeywords() {
  await seed();
  const list = await (await col("aso_keywords")).find({}).sort({ priority: -1, term: 1 }).toArray();
  return list.map(({ _id, ...k }) => ({ id: _id, ...k }));
}
export async function saveKeyword({ term, priority = 3, note = "" }) {
  const t = String(term || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (chars(t) < 2) throw new Error("Type a search people make.");
  const hit = namedCompetitor(t);
  if (hit) throw new Error(`“${hit.match}”: ${hit.message}`);
  await (await col("aso_keywords")).updateOne({ _id: t.toLowerCase() }, { $set: { term: t, priority: Math.max(1, Math.min(5, Number(priority) || 3)), note: String(note).slice(0, 300) }, $setOnInsert: { addedAt: new Date() } }, { upsert: true });
  return listKeywords();
}
export async function removeKeyword(id) {
  await (await col("aso_keywords")).deleteOne({ _id: String(id).toLowerCase() });
  return listKeywords();
}

const countryOk = (c) => {
  if (!/^[a-z]{2}$/.test(String(c || ""))) throw new Error("The country is two letters, e.g. in or us.");
  return c;
};
export const countries = () => (brand.aso.countries?.length ? brand.aso.countries : [brand.app.country || "in"]);

/** A Play (or App Store) position you looked up yourself. rank null = not in the list. */
export async function recordRank({ term, store = "play", country = countries()[0], rank }) {
  if (!STORES[store]) throw new Error("Stores: play, ios");
  const r = rank === null || rank === "" || rank === undefined ? null : Math.round(Number(rank));
  if (r !== null && !(r >= 1 && r <= 500)) throw new Error("A position is 1 to 500 (blank = not found).");
  await (await col("aso_ranks")).insertOne({ term: String(term).toLowerCase(), store, country: countryOk(country), rank: r, at: new Date(), by: "hand" });
}

export async function rankTable() {
  const rows = await (await col("aso_ranks")).find({}).sort({ at: -1 }).limit(4000).toArray();
  const by = new Map();
  for (const r of rows) {
    const k = `${r.term}|${r.store}|${r.country}`;
    const e = by.get(k) || { term: r.term, store: r.store, country: r.country, history: [] };
    if (e.history.length < 30) e.history.push({ rank: r.rank, at: r.at });
    if (r.top && !e.top) Object.assign(e, { top: r.top, strength: r.strength });
    by.set(k, e);
  }
  return [...by.values()].map((e) => ({ ...e, rank: e.history[0].rank, was: e.history[1]?.rank ?? null, checkedAt: e.history[0].at }));
}

// ── Apple's public search API ────────────────────────────────────────────────
// Only the search words, a country and app ids are sent. Apple asks for about 20 calls a minute.
const APPLE = "https://itunes.apple.com";
const GAP_MS = 3200;
let appleNext = 0;
async function apple(pathname, params, fetcher = fetch) {
  const wait = appleNext - Date.now();
  appleNext = Math.max(Date.now(), appleNext) + (fetcher === fetch ? GAP_MS : 0);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const res = await fetcher(`${APPLE}${pathname}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 403 || res.status === 429) throw new Error("Apple asked us to slow down. Try again in a few minutes.");
  if (!res.ok) throw new Error(`Apple answered ${res.status}.`);
  return (await res.json()).results || [];
}
const slim = (r) => ({ id: String(r.trackId), name: r.trackName, by: r.artistName, ratings: r.userRatingCount || 0, stars: r.averageUserRating ? Number(r.averageUserRating.toFixed(1)) : null, url: r.trackViewUrl, icon: r.artworkUrl100 });

/** How strong the first ten are: many ratings and the words in their names = hard to beat. 0-100. */
export function strengthOf(top, term) {
  if (!top.length) return 0;
  const ratings = top.reduce((s, a) => s + Math.min(1, Math.log10(1 + a.ratings) / 5), 0) / top.length;
  const named = top.filter((a) => covers(a.name, term)).length / top.length;
  return Math.round(100 * (0.7 * ratings + 0.3 * named));
}

const running = perApp(() => false);
export const asoRunning = () => running.value;

/** Job: App Store positions for every keyword in every country, then the competitors. */
export async function checkRanks({ log = () => {}, fetcher, terms } = {}) {
  if (running.value) throw new Error("A store check is already running.");
  const all = (await listKeywords()).filter((k) => !terms || terms.includes(k.id));
  running.value = true;
  try {
    const done = [];
    if (!all.length) log("No keywords to check.");
    for (const country of countries()) {
      for (const k of all.slice(0, 60)) {
        try {
          const list = await apple("/search", { term: k.term, country: countryOk(country), entity: "software", limit: "200" }, fetcher);
          const at = brand.app.appStoreId ? list.findIndex((r) => String(r.trackId) === brand.app.appStoreId) : -1;
          const top = list.slice(0, 10).map(slim);
          const row = { term: k.id, store: "ios", country, rank: at === -1 ? null : at + 1, top: top.slice(0, 5), strength: strengthOf(top, k.term), at: new Date(), by: "apple" };
          await (await col("aso_ranks")).insertOne(row);
          done.push(row);
          log(`${country.toUpperCase()} “${k.term}”: ${row.rank ? `#${row.rank}` : "not in the first 200"} · competition ${row.strength}/100`);
        } catch (err) {
          log(`  ✗ “${k.term}”: ${err.message}`);
          if (/slow down/.test(err.message)) throw err;
        }
      }
    }
    await checkCompetitors({ log, fetcher }).catch((e) => log(`  ✗ competitors: ${e.message}`));
    await (await col("markers")).updateOne({ _id: "aso-check" }, { $set: { at: new Date() } }, { upsert: true });
    return { checked: done.length };
  } finally {
    running.value = false;
  }
}

/** The weekly check (Settings → Store, off by default), so the host wakes for it. */
export async function nextAsoCheck(now = new Date()) {
  if (!settings.aso?.enabled || running.value) return null;
  if (!(await (await col("aso_keywords")).countDocuments())) return null;
  const last = (await (await col("markers")).findOne({ _id: "aso-check" }))?.at;
  const next = last ? new Date(last.getTime() + 7 * 86_400_000) : now;
  return next < now ? now : next;
}

// ── Competitors ──────────────────────────────────────────────────────────────
export async function listCompetitors() {
  return (await (await col("aso_competitors")).find({}).sort({ name: 1 }).toArray()).map(({ _id, ...c }) => ({ id: _id, ...c, history: (c.history || []).slice(-12) }));
}
export async function addCompetitor(input, { fetcher } = {}) {
  const id = /(?:id)?(\d{6,12})/.exec(String(input || ""))?.[1];
  if (!id) throw new Error("Paste the app's App Store link (it ends in id and a number).");
  if (id === brand.app.appStoreId) throw new Error("That's your own app.");
  await (await col("aso_competitors")).updateOne({ _id: id }, { $setOnInsert: { name: `App ${id}`, addedAt: new Date(), history: [], changes: [] } }, { upsert: true });
  await checkCompetitors({ only: [id], fetcher });
  return listCompetitors();
}
export async function removeCompetitor(id) {
  await (await col("aso_competitors")).deleteOne({ _id: String(id) });
  return listCompetitors();
}
async function checkCompetitors({ only, log = () => {}, fetcher } = {}) {
  const c = await col("aso_competitors");
  const list = await c.find(only ? { _id: { $in: only } } : {}).toArray();
  if (!list.length) return;
  const found = await apple("/lookup", { id: list.map((x) => x._id).join(","), country: countryOk(brand.app.country || "in"), entity: "software" }, fetcher);
  for (const old of list) {
    const r = found.find((x) => String(x.trackId) === old._id);
    if (!r) continue;
    const now = { name: r.trackName, by: r.artistName, version: r.version, price: r.formattedPrice || "", shots: (r.screenshotUrls || []).length, description: String(r.description || "").slice(0, 4000), releaseNotes: String(r.releaseNotes || "").slice(0, 1000) };
    const changes = Object.keys(now).filter((k) => old[k] !== undefined && k !== "by" && old[k] !== now[k]).map((k) => ({ at: new Date(), field: k, ...(k === "description" || k === "releaseNotes" ? {} : { from: old[k], to: now[k] }) }));
    if (old.version === undefined) changes.length = 0; // the first look isn't a change
    if (changes.length) log(`👀 ${now.name}: ${changes.map((x) => x.field).join(", ")} changed`);
    await c.updateOne({ _id: old._id }, { $set: { ...now, url: r.trackViewUrl, icon: r.artworkUrl100, checkedAt: new Date() }, $push: { history: { $each: [{ at: new Date(), ratings: r.userRatingCount || 0, stars: r.averageUserRating || null }], $slice: -60 }, changes: { $each: changes, $slice: -40 } } });
  }
}

/** Words the competitors use that our listing doesn't: ideas, with other apps' names taken out. */
export async function keywordGaps() {
  const comps = await listCompetitors();
  const own = (await listListings()).map((l) => indexedText(l.store, l.fields)).join(" ");
  const have = new Set((await listKeywords()).map((k) => k.id));
  const names = new Set(comps.flatMap((c) => words(`${c.name} ${c.by}`)));
  const count = new Map();
  for (const c of comps) {
    const w = words(`${c.name} ${c.description}`);
    const seen = new Set();
    for (let i = 0; i < w.length - 1; i += 1) {
      const pair = `${w[i]} ${w[i + 1]}`;
      if (STOP.has(w[i]) || STOP.has(w[i + 1]) || /^\d+$/.test(w[i]) || w[i] === w[i + 1] || seen.has(pair)) continue;
      seen.add(pair);
      count.set(pair, (count.get(pair) || 0) + 1);
    }
  }
  return [...count].filter(([p, n]) => (n > 1 || comps.length === 1) && !have.has(p) && !covers(own, p) && !namedCompetitor(p) && !p.split(" ").every((x) => names.has(x)) && !PROMO.test(p)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([term, apps]) => ({ term, apps }));
}

// ── ✨ AI suggestions ────────────────────────────────────────────────────────
const listingSystem = (store) => `You are an App Store Optimization editor for ${brand.name}.
${aboutApp()}
Write 3 options for its ${STORES[store].label} listing. People search with words; each word counts once, so never repeat a word between ${store === "ios" ? "the name, the subtitle and the keywords" : "the name and the short description"}.
Hard limits (characters): ${Object.entries(STORES[store].fields).map(([k, d]) => `${k} ≤ ${d.max}`).join(", ")}.
Rules: the name starts with "${brand.name}". No "best", "#1", "top", "free", no "install now", no emoji, no capitals for effect, no other app's name anywhere. Only claims from these facts:
${factsList()}
Use the most important searches first, read naturally, no keyword lists in sentences.${store === "ios" ? " keywords: commas, no spaces after them, single words, nothing already in the name or subtitle." : " full: the first two lines say what people search for; each important search 2 to 4 times in all."}
Reply with ONLY one JSON object: {"options": [{"why": "<one line>", "fields": {${Object.keys(STORES[store].fields).filter((k) => k !== "whatsNew").map((k) => `"${k}": "..."`).join(", ")}}}]}`;

export async function suggestListing({ store = "play", locale = "en-US", note = "", ask = askVisionJson, provider = makerProvider(), log = () => {} } = {}) {
  if (!STORES[store]) throw new Error("Stores: play, ios");
  if (ask === askVisionJson && !provider) throw new Error("Choose an AI in Settings → AI: writing first.");
  const keywords = await listKeywords();
  const now = await getListing(store, locale);
  let feedback = "";
  let best = [];
  for (let i = 0; i < 3; i += 1) {
    log(`✍️ writing the ${STORES[store].label} listing…`);
    let reply;
    try {
      reply = await ask({ provider, system: listingSystem(store), text: [`Language: ${locale}`, note ? `The owner's note: ${note}` : "", `Target searches (5 = most important): ${keywords.map((k) => `${k.term} (${k.priority})`).join(", ") || "none given"}`, now ? `The listing now:\n${JSON.stringify(now.fields)}` : "", feedback].filter(Boolean).join("\n\n") });
    } catch (err) {
      if (!(err instanceof BadReply)) throw err;
      feedback = "Reply with ONLY one JSON object.";
      continue;
    }
    const options = [];
    for (const o of (Array.isArray(reply.options) ? reply.options : []).slice(0, 3)) options.push({ why: String(o.why || "").slice(0, 200), fields: o.fields || {}, check: await checkListing({ store, fields: o.fields || {}, keywords }) });
    best = [...best, ...options.filter((o) => !o.check.issues.some((x) => x.level === "error"))].sort((a, b) => b.check.score - a.check.score).slice(0, 3);
    if (best.length >= 2) break;
    feedback = `Those broke limits or rules: ${options.flatMap((o) => o.check.issues.filter((x) => x.level === "error").map((x) => x.message)).slice(0, 8).join(" ")} Count the characters and try again.`;
    log("  ✗ over a limit or against a rule, asking again");
  }
  if (!best.length) throw new Error("The AI couldn't stay inside the store's limits. Try again, or shorten it yourself.");
  return { store, locale, options: best };
}

export async function suggestKeywords({ ask = askVisionJson, provider = makerProvider() } = {}) {
  if (ask === askVisionJson && !provider) throw new Error("Choose an AI in Settings → AI: writing first.");
  const have = (await listKeywords()).map((k) => k.term);
  const r = await ask({ provider, system: `You suggest what people type into app stores when they'd be happy to find ${brand.name}.\n${aboutApp()}\nFacts:\n${factsList()}\n25 searches of 1 to 4 words, simple words real people type, some broad, most specific (easier to rank for), only things the app truly does. No app or company names. Say honestly that you don't know search volumes: priority is only how well the app fits (1-5).\nReply with ONLY {"keywords": [{"term": "...", "priority": 1-5, "why": "≤ 10 words"}]}`, text: `Already have: ${have.join(", ") || "none"}` });
  return (Array.isArray(r.keywords) ? r.keywords : []).map((k) => ({ term: String(k.term || "").toLowerCase().trim(), priority: Math.max(1, Math.min(5, Number(k.priority) || 3)), why: String(k.why || "").slice(0, 100) })).filter((k) => k.term && !have.some((h) => h.toLowerCase() === k.term) && !namedCompetitor(k.term) && !PROMO.test(k.term)).slice(0, 25);
}

// ── Experiments ──────────────────────────────────────────────────────────────
/** Two shares compared (visitors → installs). "sure" at 95% with enough installs, else keep waiting. */
export function compare({ visitorsA, installsA, visitorsB, installsB }) {
  const [na, xa, nb, xb] = [visitorsA, installsA, visitorsB, installsB].map(Number);
  if (![na, xa, nb, xb].every((n) => Number.isFinite(n) && n >= 0) || !na || !nb || xa > na || xb > nb) return null;
  const pa = xa / na;
  const pb = xb / nb;
  const p = (xa + xb) / (na + nb);
  const se = Math.sqrt(p * (1 - p) * (1 / na + 1 / nb));
  const z = se ? (pb - pa) / se : 0;
  const enough = xa >= 20 && xb >= 20;
  return { before: Number((pa * 100).toFixed(1)), after: Number((pb * 100).toFixed(1)), change: pa ? Math.round(((pb - pa) / pa) * 100) : null, sure: enough && Math.abs(z) >= 1.96, enough, verdict: !enough ? "Too few installs to tell. Keep it running." : Math.abs(z) < 1.96 ? "No clear difference yet." : z > 0 ? "Better: keep the change." : "Worse: go back." };
}
export async function saveExperiment(input) {
  const what = String(input.what || "").trim().slice(0, 200);
  if (!what) throw new Error("What did you change?");
  const id = input.id || `x-${Date.now().toString(36)}`;
  const n = (k) => (input[k] === "" || input[k] === undefined || input[k] === null ? null : Number(input[k]));
  const doc = { _id: id, what, store: STORES[input.store] ? input.store : "play", startedAt: input.startedAt ? new Date(input.startedAt) : new Date(), endedAt: input.endedAt ? new Date(input.endedAt) : null, visitorsA: n("visitorsA"), installsA: n("installsA"), visitorsB: n("visitorsB"), installsB: n("installsB"), notes: String(input.notes || "").slice(0, 1000) };
  if (Number.isNaN(doc.startedAt.getTime())) throw new Error("That start date isn't a date.");
  await (await col("aso_experiments")).replaceOne({ _id: id }, doc, { upsert: true });
  return listExperiments();
}
export const listExperiments = async () => (await (await col("aso_experiments")).find({}).sort({ startedAt: -1 }).limit(50).toArray()).map(({ _id, ...x }) => ({ id: _id, ...x, result: compare(x) }));
export async function deleteExperiment(id) {
  await (await col("aso_experiments")).deleteOne({ _id: String(id) });
  return listExperiments();
}

// ── Export ───────────────────────────────────────────────────────────────────
const FASTLANE = { play: { title: "title.txt", short: "short_description.txt", full: "full_description.txt" }, ios: { title: "name.txt", subtitle: "subtitle.txt", keywords: "keywords.txt", promo: "promotional_text.txt", full: "description.txt", whatsNew: "release_notes.txt" } };

/** The texts as files for the tools that push them: "expo" (App Store, eas metadata:push) or "fastlane" (both). */
export async function exportListings(format = "fastlane") {
  const list = await listListings();
  if (!list.length) throw new Error("Save a listing first.");
  for (const l of list) {
    const over = Object.entries(STORES[l.store].fields).find(([k, d]) => chars(l.fields[k]) > d.max);
    if (over) throw new Error(`${STORES[l.store].label} ${l.locale}: ${over[1].label} is over its limit. Shorten it first.`);
  }
  if (format === "expo") {
    const info = Object.fromEntries(list.filter((l) => l.store === "ios").map((l) => [l.locale, { title: l.fields.title, subtitle: l.fields.subtitle, description: l.fields.full, keywords: String(l.fields.keywords || "").split(",").map((k) => k.trim()).filter(Boolean), ...(l.fields.promo ? { promoText: l.fields.promo } : {}), ...(l.fields.whatsNew ? { releaseNotes: l.fields.whatsNew } : {}) }]));
    if (!Object.keys(info).length) throw new Error("No App Store listing to export.");
    return [{ path: "store.config.json", text: `${JSON.stringify({ configVersion: 0, apple: { info } }, null, 2)}\n` }];
  }
  if (format !== "fastlane") throw new Error("Formats: fastlane, expo");
  return list.flatMap((l) => Object.entries(FASTLANE[l.store]).filter(([k]) => l.fields[k]).map(([k, name]) => ({ path: `${l.store === "play" ? "metadata/android" : "metadata"}/${l.locale}/${name}`, text: `${l.fields[k]}\n` })));
}

// ── The page ─────────────────────────────────────────────────────────────────
export async function asoSummary() {
  const listings = await listListings();
  const keywords = await listKeywords();
  const stores = [];
  for (const store of [brand.app.playId && "play", brand.app.appStoreId && "ios"].filter(Boolean)) {
    const mine = listings.filter((l) => l.store === store);
    const checks = await Promise.all(mine.filter((l) => /^en/.test(l.locale)).map((l) => checkListing({ store, fields: l.fields, keywords })));
    stores.push({ store, listings: mine.length, score: checks.length ? Math.min(...checks.map((c) => c.score)) : 0 });
  }
  return { stores, keywords: keywords.length };
}

export async function asoOverview() {
  const keywords = await listKeywords();
  const listings = await listListings();
  for (const l of listings) l.check = await checkListing({ store: l.store, fields: l.fields, keywords });
  return {
    stores: STORES,
    app: brand.app,
    listings,
    keywords,
    ranks: await rankTable(),
    countries: countries(),
    competitors: await listCompetitors(),
    gaps: await keywordGaps(),
    experiments: await listExperiments(),
    history: await listingHistory(20),
    running: running.value,
    weekly: !!settings.aso?.enabled,
    nextCheck: await nextAsoCheck().catch(() => null),
    canWrite: !!makerProvider(),
  };
}
