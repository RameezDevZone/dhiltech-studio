// Search: the daily check that keeps skillstar.in visible in search engines and AI answers
// (root CLAUDE.md §27 "Search"). Once a day, after the website's own nightly rebuild:
//  1. read the live sitemap and note which pages are new, changed or gone;
//  2. check each page ourselves (200, no noindex, canonical = itself, robots.txt allows it)
//     and its SEO health (seoHealth.mjs), plus the site's GEO health (AI crawlers, llms.txt);
//  3. tell each IndexNow engine (Bing, Yandex, Seznam, Yep...) about new/changed/removed
//     pages, separately, so one engine refusing doesn't stop the others; with a Bing
//     Webmaster key also submit to Bing directly and read Bing's search data;
//  4. with a Google key: resubmit the sitemap when it changed, ask Google how each page is
//     indexed (URL Inspection API, oldest check first), and read 28 days of search data;
//  5. when due, the AI visibility check (aiVisibility.mjs).
// Google has no "please index this" API for normal pages (its Indexing API is for job
// posts and livestreams only, and its sitemap ping was retired in 2023): don't add one.
// Read-only towards SkillStar apart from those notices. Results in MongoDB:
// `search_urls` (one row per URL), `search_runs` (one row per run, the report).
import { aiCheckDue, aiOverview, aiRunning, runAiVisibility } from "./aiVisibility.mjs";
import { bingCall, bingDate, crawlIssueText, sumQueries } from "./bing.mjs";
import { col } from "./db.mjs";
import { settings } from "./config.mjs";
import { accessToken, googleJson, parseServiceAccount } from "./google.mjs";
import { findGaps } from "./searchGaps.mjs";
import { duplicates, isLlmsTxt, pageHealth, scoreOf, siteHealth } from "./seoHealth.mjs";
import { perApp } from "./tenant.mjs";
import { brand, has } from "./brand.mjs";

const GSC = "https://www.googleapis.com/webmasters/v3";
const INSPECT_URL = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const SCOPE = "https://www.googleapis.com/auth/webmasters";
const UA = "DhilTechStudio-SearchCheck/1.0";
const RUNS_KEPT = 90;
const SITEMAP_RESUBMIT_DAYS = 7;

// IndexNow engines, each told separately. "indexnow" is the shared endpoint (run by Bing).
export const INDEXNOW_ENGINES = {
  bing: { name: "Bing", url: "https://www.bing.com/indexnow" },
  yandex: { name: "Yandex", url: "https://yandex.com/indexnow" },
  seznam: { name: "Seznam", url: "https://search.seznam.cz/indexnow" },
  yep: { name: "Yep", url: "https://indexnow.yep.com/indexnow" },
  naver: { name: "Naver", url: "https://searchadvisor.naver.com/indexnow" },
  indexnow: { name: "IndexNow (shared)", url: "https://api.indexnow.org/indexnow" },
};

const cfg = () => settings.search || {};
// Blank settings fall back to their defaults, so IndexNow has its own on/off switch.
const indexNowKey = () => (cfg().indexNow ? String(cfg().indexNowKey || "").trim() : "");
export const indexNowEngines = () => String(cfg().indexNowEngines || "bing,yandex,seznam,yep").split(",").map((e) => e.trim().toLowerCase()).filter((e) => INDEXNOW_ENGINES[e]);
const bingKey = () => String(cfg().bingApiKey || "").trim();
const sitemapUrl = () => cfg().sitemap || `${settings.siteUrl}/sitemap.xml`;
const siteOrigin = () => new URL(sitemapUrl()).origin;
const bingSite = () => cfg().bingSite || `${siteOrigin()}/`;

// ── Sitemap + robots.txt ─────────────────────────────────────────────────────
export function parseSitemap(xml) {
  const out = [];
  for (const block of String(xml).match(/<url>[\s\S]*?<\/url>/g) || []) {
    const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/.exec(block)?.[1];
    if (!loc) continue;
    const lastmod = /<lastmod>\s*([^<\s]+)\s*<\/lastmod>/.exec(block)?.[1] || "";
    out.push({ loc: loc.replace(/&amp;/g, "&"), lastmod });
  }
  return out;
}

/**
 * The rules one crawler follows in a robots.txt, as [{allow, path}], with `.matched` = true
 * when a group names that crawler (Google's rules: a named group replaces `*`).
 */
export function parseRobots(text, agent = "*") {
  const want = agent.toLowerCase();
  const rules = [];
  let agents = [];
  let inRules = false;
  let matched = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const [, field, value] = m;
    const key = field.toLowerCase();
    if (key === "user-agent") {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.trim().toLowerCase());
      if (value.trim().toLowerCase() === want) matched = true;
    } else if (key === "allow" || key === "disallow") {
      inRules = true;
      if (agents.includes(want) && value.trim()) rules.push({ allow: key === "allow", path: value.trim() });
    }
  }
  return Object.assign(rules, { matched });
}

/** Longest matching rule wins, Allow wins a tie (Google's rules; `*` and `$` supported). */
export function robotsAllows(rules, pathname) {
  let best = null;
  for (const rule of rules) {
    const pattern = new RegExp(`^${rule.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`);
    if (!pattern.test(pathname)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return !best || best.allow;
}

async function fetchText(url, opts = {}) {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000), ...opts });
  return { res, text: await res.text() };
}

// ── Our own look at a page ───────────────────────────────────────────────────
/** What a crawler would object to on one page. `problem` null = fine. */
export function judgePage(url, { status, location, robotsHeader, html }) {
  if (status >= 300 && status < 400) return `redirects to ${location || "another address"} (the sitemap should list the final address)`;
  if (status !== 200) return `answers ${status}`;
  if (/noindex/i.test(robotsHeader || "")) return "X-Robots-Tag header says noindex";
  const robotsMeta = /<meta[^>]+name=["']robots["'][^>]*>/i.exec(html)?.[0] || "";
  if (/noindex/i.test(robotsMeta)) return "page says noindex";
  const canonical = /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(html)?.[1];
  if (!canonical) return "no canonical link";
  if (canonical !== url) return `canonical points to ${canonical}`;
  return null;
}

async function checkPage(url) {
  const t0 = Date.now();
  try {
    const { res, text } = await fetchText(url, { redirect: "manual" });
    const ms = Date.now() - t0;
    const problem = judgePage(url, { status: res.status, location: res.headers.get("location"), robotsHeader: res.headers.get("x-robots-tag"), html: text });
    return { own: { status: res.status, problem, ms }, seo: res.status === 200 ? pageHealth(text, { ms, bytes: Buffer.byteLength(text) }) : null };
  } catch (err) {
    return { own: { status: 0, problem: `couldn't be fetched (${err.message})` }, seo: null };
  }
}

async function eachLimited(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

// ── IndexNow + Bing: telling engines about pages ─────────────────────────────
/** An engine's answer in our words, with the fix when we know it. */
export function indexNowError(status, body = "") {
  let code = "";
  try {
    code = JSON.parse(body).errorCode || "";
  } catch {
    /* plain text or empty */
  }
  if (status === 403 && /UserForbiddedToAccessSite/i.test(code || body)) {
    return { code: "UserForbiddedToAccessSite", error: "IndexNow answered 403: the engine couldn't verify our key and now refuses it", fix: `Bing checked the key file once, the check failed (it isn't re-tried), so Bing refuses this key. The key file itself is fine (the other engines accept it). Fix: verify ${brand.site} in Bing Webmaster Tools (Import from Google Search Console) and paste its API key in Settings → Search: the Studio then submits to Bing directly. Or change the IndexNow key (new key file on the website and in Settings).` };
  }
  const why = { 400: "bad request", 403: "the key file doesn't match the key", 422: "the engine refused the URLs (wrong host, or the site isn't registered with it)", 429: "too many requests, try tomorrow" }[status] || "";
  return { code: code || String(status), error: `IndexNow answered ${status}${why ? ` (${why})` : ""}` };
}

export async function submitIndexNow(urls, { key, siteUrl, endpoint = INDEXNOW_ENGINES.indexnow.url }) {
  if (!urls.length) return { ok: true, sent: 0, status: null };
  const site = new URL(siteUrl);
  let sent = 0;
  let status = null;
  for (let at = 0; at < urls.length; at += 10_000) {
    const urlList = urls.slice(at, at + 10_000);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8", "User-Agent": UA },
      body: JSON.stringify({ host: site.host, key, keyLocation: `${site.origin}/${key}.txt`, urlList }),
      signal: AbortSignal.timeout(30_000),
    });
    status = res.status;
    if (status !== 200 && status !== 202) return { ok: false, sent, status, ...indexNowError(status, await res.text().catch(() => "")) };
    sent += urlList.length;
  }
  return { ok: true, sent, status };
}

// Per-page record of what each channel (an IndexNow engine, or "bingApi") was told:
// `notified.<channel> = { lastmod, removed, at }`. Before engines were told separately,
// one `indexNow` record went to the shared endpoint, which passes it on to every engine.
const sentTo = (doc, channel) => doc.notified?.[channel] || (channel !== "bingApi" && doc.indexNow?.at ? doc.indexNow : null);

export function pendingFor(doc, channel) {
  const sent = sentTo(doc, channel);
  if (doc.inSitemap) return !sent || !!sent.removed || sent.lastmod !== doc.lastmod;
  return channel !== "bingApi" && !sent?.removed; // Bing's API has no "removed": IndexNow only
}

async function markNotified(urlsCol, docs, channel) {
  const at = new Date();
  for (const d of docs) await urlsCol.updateOne({ _id: d._id }, { $set: { [`notified.${channel}`]: { lastmod: d.lastmod || "", removed: !d.inSitemap, at } } });
}

/**
 * Tells every engine about `docs` (search_urls rows): only what each hasn't heard yet,
 * or everything with force. Returns { engines: {id: {name, sent, error?, fix?}}, bingApi }.
 */
export async function notifyEngines(docs, { force = false, log = () => {} } = {}) {
  const urlsCol = await col("search_urls");
  const out = { engines: {}, bingApi: null };
  const key = indexNowKey();
  if (key) {
    for (const id of indexNowEngines()) {
      const engine = INDEXNOW_ENGINES[id];
      const todo = docs.filter((d) => force || pendingFor(d, id));
      try {
        const r = await submitIndexNow(todo.map((d) => d._id), { key, siteUrl: siteOrigin(), endpoint: engine.url });
        if (r.ok && todo.length) await markNotified(urlsCol, todo, id);
        out.engines[id] = r.ok ? { name: engine.name, sent: r.sent } : { name: engine.name, sent: r.sent, error: r.error, fix: r.fix, code: r.code };
      } catch (err) {
        out.engines[id] = { name: engine.name, sent: 0, error: `IndexNow (${engine.name}) couldn't be reached: ${err.message}` };
      }
      const e = out.engines[id];
      log(`IndexNow ${engine.name}: ${e.error || (e.sent ? `sent ${e.sent}` : "nothing new")}`);
    }
  }
  if (bingKey()) {
    const todo = docs.filter((d) => d.inSitemap && (force || pendingFor(d, "bingApi")));
    try {
      const quota = await bingCall("GetUrlSubmissionQuota", { apiKey: bingKey(), query: { siteUrl: bingSite() } });
      const room = Math.max(0, Number(quota?.DailyQuota ?? 0));
      const batch = todo.slice(0, room);
      for (let at = 0; at < batch.length; at += 500) {
        await bingCall("SubmitUrlBatch", { apiKey: bingKey(), body: { siteUrl: bingSite(), urlList: batch.slice(at, at + 500).map((d) => d._id) } });
      }
      if (batch.length) await markNotified(urlsCol, batch, "bingApi");
      out.bingApi = { sent: batch.length, left: todo.length - batch.length, dailyQuota: room };
      log(`Bing API: ${batch.length ? `submitted ${batch.length}` : "nothing new"}${todo.length > batch.length ? `, ${todo.length - batch.length} wait for tomorrow's quota` : ""}`);
    } catch (err) {
      out.bingApi = { sent: 0, error: err.message };
      log(`Bing API: ${err.message}`);
    }
  }
  return out;
}

// ── Google ───────────────────────────────────────────────────────────────────
function googleKey() {
  return cfg().googleKey ? parseServiceAccount(cfg().googleKey) : null;
}

const property = () => cfg().property || `${settings.siteUrl}/`;
const sitePath = () => `${GSC}/sites/${encodeURIComponent(property())}`;

/** What Google said about a page, in our words. `problem` = something we should fix. */
export function judgeInspection(url, result) {
  const s = result?.indexStatusResult || {};
  const out = {
    verdict: s.verdict || "",
    coverageState: s.coverageState || "",
    indexingState: s.indexingState || "",
    robotsTxtState: s.robotsTxtState || "",
    pageFetchState: s.pageFetchState || "",
    googleCanonical: s.googleCanonical || "",
    lastCrawlTime: s.lastCrawlTime || null,
    indexed: s.verdict === "PASS",
    problem: null,
  };
  if (s.robotsTxtState === "DISALLOWED" || s.indexingState === "BLOCKED_BY_ROBOTS_TXT") out.problem = "Google is blocked by robots.txt";
  else if (s.indexingState === "BLOCKED_BY_META_TAG") out.problem = "Google saw a noindex tag";
  else if (s.indexingState === "BLOCKED_BY_HTTP_HEADER") out.problem = "Google saw a noindex header";
  else if (s.pageFetchState && !["SUCCESSFUL", "PAGE_FETCH_STATE_UNSPECIFIED"].includes(s.pageFetchState)) out.problem = `Google couldn't fetch it (${s.pageFetchState})`;
  else if (s.googleCanonical && s.googleCanonical !== url) out.problem = `Google picked another page as the main one: ${s.googleCanonical}`;
  return out;
}

async function inspect(token, urlsCol, doc) {
  const r = await googleJson(INSPECT_URL, { token, method: "POST", body: { inspectionUrl: doc._id, siteUrl: property(), languageCode: "en-IN" } });
  const judged = judgeInspection(doc._id, r.inspectionResult);
  await urlsCol.updateOne({ _id: doc._id }, { $set: { google: { ...judged, at: new Date() } } });
  return judged;
}

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

async function searchAnalytics(token, start, end, dimensions, rowLimit) {
  const body = { startDate: start, endDate: end, rowLimit, dataState: "final", ...(dimensions.length ? { dimensions } : {}) };
  const r = await googleJson(`${sitePath()}/searchAnalytics/query`, { token, method: "POST", body });
  return (r.rows || []).map((row) => ({
    key: row.keys?.[0] ?? null,
    clicks: row.clicks || 0,
    impressions: row.impressions || 0,
    ctr: Math.round((row.ctr || 0) * 10000) / 100,
    position: Math.round((row.position || 0) * 10) / 10,
  }));
}

/** Searches where we're close to page one (positions 5-20) with real impressions: where effort pays. */
export function opportunities(queries, minImpressions = 20) {
  return queries
    .filter((q) => q.position >= 5 && q.position <= 20 && q.impressions >= minImpressions)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 20);
}

// ── Bing's search data ───────────────────────────────────────────────────────
async function bingData(startedAt, ourUrls) {
  const apiKey = bingKey();
  const query = { siteUrl: bingSite() };
  const end = new Date(startedAt.getTime() - 86_400_000);
  const start = new Date(end.getTime() - 27 * 86_400_000);
  const [queryRows, traffic, issues] = await Promise.all([
    bingCall("GetQueryStats", { apiKey, query }),
    bingCall("GetRankAndTrafficStats", { apiKey, query }),
    bingCall("GetCrawlIssues", { apiKey, query }).catch(() => []),
  ]);
  const queries = sumQueries(queryRows, start, end);
  const days = (traffic || []).filter((d) => {
    const at = bingDate(d.Date);
    return at && at >= start && at <= end;
  });
  const clicks = days.reduce((s, d) => s + (d.Clicks || 0), 0);
  const impressions = days.reduce((s, d) => s + (d.Impressions || 0), 0);
  return {
    start: isoDay(start),
    end: isoDay(end),
    totals: { clicks, impressions, ctr: impressions ? Math.round((clicks / impressions) * 10000) / 100 : 0 },
    queries: queries.slice(0, 100),
    opportunities: opportunities(queries, 10),
    crawlIssues: (issues || []).filter((i) => ourUrls.has(i.Url)).slice(0, 100).map((i) => ({ url: i.Url, httpCode: i.HttpCode, issue: crawlIssueText(i.Issues) })),
  };
}

// ── Schedule (daily, at settings.search.time in the Studio's time zone) ──────
function zoneOffsetMs(ts, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ts))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(ts / 1000) * 1000;
}

function runTimeOn(localDay, hhmm, timeZone) {
  const [y, m, d] = localDay;
  const [hh, mm] = (/^(\d{1,2}):(\d{2})$/.exec(hhmm || "") || [null, "6", "30"]).slice(1).map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  return new Date(guess - zoneOffsetMs(guess, timeZone));
}

/** When the next daily check should start: today's slot unless it already ran since then. */
export function nextRunAt({ now = new Date(), time, timeZone = "Asia/Kolkata", lastRunAt = null } = {}) {
  const local = new Date(now.getTime() + zoneOffsetMs(now.getTime(), timeZone));
  const today = [local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate()];
  const todays = runTimeOn(today, time, timeZone);
  if (lastRunAt && new Date(lastRunAt) >= todays) {
    const t = new Date(Date.UTC(...[today[0], today[1] - 1, today[2] + 1]));
    return runTimeOn([t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()], time, timeZone);
  }
  return todays;
}

export async function lastRun() {
  return (await col("search_runs")).findOne({}, { sort: { startedAt: -1 } });
}

/** Null when the daily check is off. */
export async function nextScheduledRun(now = new Date()) {
  if (!cfg().enabled) return null;
  const last = await lastRun();
  return nextRunAt({ now, time: cfg().time, timeZone: settings.timezone, lastRunAt: last?.startedAt });
}

// ── The run ──────────────────────────────────────────────────────────────────
const running = perApp(() => false);
export const searchRunning = () => running.value || aiRunning();

export async function runSearchCheck({ log = () => {}, trigger = "manual" } = {}) {
  if (running.value) throw new Error("A search check is already running.");
  running.value = true;
  const startedAt = new Date();
  const runs = await col("search_runs").catch((err) => {
    running.value = false;
    throw err;
  });
  // Another Studio process (the stdio MCP next to the server) may be running one.
  if (await runs.findOne({ status: "running", startedAt: { $gt: new Date(startedAt - 30 * 60_000) } })) {
    running.value = false;
    throw new Error("A search check is already running.");
  }
  const urlsCol = await col("search_urls");
  const run = { startedAt, trigger, status: "running", steps: {}, problems: [], notes: [] };
  const { insertedId } = await runs.insertOne(run);
  try {
    const siteUrl = siteOrigin();

    // 1. Sitemap → what's new, changed, gone.
    log(`Reading ${sitemapUrl()}`);
    const { res, text } = await fetchText(sitemapUrl());
    if (!res.ok) throw new Error(`The sitemap answered ${res.status}`);
    const listed = parseSitemap(text).filter((u) => u.loc.startsWith(`${siteUrl}/`) || u.loc === siteUrl);
    if (!listed.length) throw new Error("The sitemap lists no pages: refusing to treat every page as removed.");
    const known = new Map((await urlsCol.find({}).toArray()).map((d) => [d._id, d]));
    const listedSet = new Set(listed.map((u) => u.loc));
    const added = listed.filter((u) => !known.get(u.loc)?.inSitemap).map((u) => u.loc);
    const changed = listed.filter((u) => known.get(u.loc)?.inSitemap && known.get(u.loc).lastmod !== u.lastmod).map((u) => u.loc);
    const removed = [...known.values()].filter((d) => d.inSitemap && !listedSet.has(d._id)).map((d) => d._id);
    for (const u of listed) {
      await urlsCol.updateOne(
        { _id: u.loc },
        { $set: { inSitemap: true, lastmod: u.lastmod, lastSeen: startedAt }, $setOnInsert: { firstSeen: startedAt }, $unset: { removedAt: "" } },
        { upsert: true },
      );
    }
    if (removed.length) await urlsCol.updateMany({ _id: { $in: removed } }, { $set: { inSitemap: false, removedAt: startedAt } });
    run.steps.sitemap = { pages: listed.length, added: added.length, changed: changed.length, removed: removed.length };
    log(`${listed.length} pages: ${added.length} new, ${changed.length} changed, ${removed.length} gone`);

    // 2. Our own look: robots.txt + every listed page (indexability and SEO health).
    const robotsTxt = await fetchText(`${siteUrl}/robots.txt`).then(({ res: r, text: t }) => (r.ok ? t : "")).catch(() => "");
    const robots = parseRobots(robotsTxt);
    let pageProblems = 0;
    const seen = [];
    await eachLimited(listed, 4, async (u) => {
      const { own, seo } = await checkPage(u.loc);
      if (!own.problem && !robotsAllows(robots, new URL(u.loc).pathname)) own.problem = "robots.txt blocks it";
      if (own.problem) pageProblems += 1;
      seen.push({ url: u.loc, seo });
      await urlsCol.updateOne({ _id: u.loc }, { $set: { own: { ...own, at: new Date() }, seo } });
    });
    const dups = duplicates(seen);
    for (const p of seen.filter((p) => p.seo)) {
      p.seo.issues = [...p.seo.issues, ...(dups.get(p.url) || [])];
      await urlsCol.updateOne({ _id: p.url }, { $set: { "seo.issues": p.seo.issues, "seo.score": scoreOf(p.seo.issues) } });
    }
    const llms = await fetchText(`${siteUrl}/llms.txt`).then(({ res: r, text: t }) => (isLlmsTxt(r.status, r.headers.get("content-type"), t) ? t : null)).catch(() => null);
    const samplePath = new URL(listed.find((u) => new URL(u.loc).pathname.split("/").length > 2)?.loc || listed[0].loc).pathname;
    run.health = siteHealth({ robotsTxt, llmsTxt: llms, samplePath, pages: seen });
    run.steps.pages = { checked: listed.length, problems: pageProblems, seoScore: run.health.score };
    log(`Checked every page ourselves: ${pageProblems ? `${pageProblems} with a problem` : "all fine"} · SEO health ${run.health.score ?? "–"}/100`);

    // 3. Search engines: new + changed pages, and gone ones (so engines recheck and drop them).
    if (indexNowKey() || bingKey()) {
      const told = await notifyEngines(await urlsCol.find({}).toArray(), { log });
      run.steps.indexNow = { engines: told.engines, sent: Math.max(0, ...Object.values(told.engines).map((e) => e.sent)) };
      if (told.bingApi) run.steps.bingApi = told.bingApi;
      for (const e of Object.values(told.engines)) if (e.error) run.problems.push({ kind: "indexnow", severity: "error", message: `${e.name}: ${e.error}` });
      if (told.bingApi?.error) run.problems.push({ kind: "bing", severity: "error", message: told.bingApi.error });
    }
    if (!indexNowKey()) {
      run.steps.indexNow = { ...(run.steps.indexNow || {}), skipped: "off" };
      run.notes.push("IndexNow is off: Settings → Search.");
    }
    if (bingKey()) {
      try {
        run.bing = await bingData(startedAt, listedSet);
        log(`Bing: ${run.bing.totals.clicks} clicks, ${run.bing.totals.impressions} impressions in 28 days, ${run.bing.crawlIssues.length} crawl issues`);
        for (const i of run.bing.crawlIssues) run.problems.push({ kind: "bing-page", severity: "warning", url: i.url, message: `Bing: ${i.issue}` });
      } catch (err) {
        run.problems.push({ kind: "bing", severity: "error", message: err.message });
        log(`Bing data: ${err.message}`);
      }
    }

    // 4. Google.
    let gkey = null;
    try {
      gkey = googleKey();
    } catch (err) {
      run.problems.push({ kind: "google", severity: "error", message: err.message });
    }
    if (gkey) {
      try {
        const token = await accessToken(gkey, SCOPE);
        const prev = await runs.findOne({ "steps.google.sitemapSubmittedAt": { $exists: true } }, { sort: { startedAt: -1 } });
        const stale = !prev || startedAt - prev.steps.google.sitemapSubmittedAt > SITEMAP_RESUBMIT_DAYS * 86_400_000;
        const google = {};
        if (added.length || changed.length || removed.length || stale) {
          await googleJson(`${sitePath()}/sitemaps/${encodeURIComponent(sitemapUrl())}`, { token, method: "PUT" });
          google.sitemapSubmittedAt = new Date();
          log("Google: sitemap resubmitted");
        }
        // Inspections: new/changed pages first, then the longest unchecked.
        const limit = Math.max(0, Number(cfg().inspectPerRun || 0));
        const fresh = new Set([...added, ...changed]);
        const order = (await urlsCol.find({ inSitemap: true }).toArray()).sort(
          (a, b) => Number(fresh.has(b._id)) - Number(fresh.has(a._id)) || (a.google?.at?.getTime?.() || 0) - (b.google?.at?.getTime?.() || 0),
        );
        let inspected = 0;
        let notIndexed = 0;
        for (const doc of order.slice(0, limit)) {
          try {
            if (!(await inspect(token, urlsCol, doc)).indexed) notIndexed += 1;
            inspected += 1;
          } catch (err) {
            if (err.status === 429) {
              run.notes.push("Google's daily inspection limit was reached; the rest are checked tomorrow.");
              break;
            }
            await urlsCol.updateOne({ _id: doc._id }, { $set: { google: { ...(doc.google || {}), error: err.message, at: new Date() } } });
          }
        }
        google.inspected = inspected;
        google.notIndexedOfInspected = notIndexed;
        log(`Google: inspected ${inspected} page${inspected === 1 ? "" : "s"}, ${notIndexed} not indexed yet`);

        // 28 days of search data, ending 3 days ago (Google's final data lags).
        const end = new Date(startedAt.getTime() - 3 * 86_400_000);
        const start = new Date(end.getTime() - 27 * 86_400_000);
        const [totals, pages, queries] = await Promise.all([
          searchAnalytics(token, isoDay(start), isoDay(end), [], 1),
          searchAnalytics(token, isoDay(start), isoDay(end), ["page"], 100),
          searchAnalytics(token, isoDay(start), isoDay(end), ["query"], 250),
        ]);
        run.analytics = { start: isoDay(start), end: isoDay(end), totals: totals[0] || { clicks: 0, impressions: 0, ctr: 0, position: 0 }, pages, queries: queries.slice(0, 100), opportunities: opportunities(queries) };
        log(`Google: ${run.analytics.totals.clicks} clicks, ${run.analytics.totals.impressions} impressions in 28 days`);
        run.steps.google = google;
      } catch (err) {
        run.steps.google = { error: err.message };
        run.problems.push({ kind: "google", severity: "error", message: `Google: ${err.message}` });
        log(`Google: ${err.message}`);
      }
    } else if (!run.problems.some((p) => p.kind === "google")) {
      run.steps.google = { skipped: "no key" };
      run.notes.push("Google checks are off: Settings → Search → Google service account key.");
    }

    // 5. AI visibility, when due (weekly by default).
    if (await aiCheckDue(startedAt).catch(() => false)) {
      try {
        const r = await runAiVisibility({ log });
        run.steps.ai = { asked: r.asked, mentioned: r.mentioned, cited: r.cited };
      } catch (err) {
        run.steps.ai = { error: err.message };
        log(`AI visibility: ${err.message}`);
      }
    }

    // 6. Problems on pages we want indexed.
    for (const d of await urlsCol.find({ inSitemap: true }).toArray()) {
      if (d.own?.problem) run.problems.push({ kind: "page", severity: "error", url: d._id, message: d.own.problem });
      if (d.google?.problem) run.problems.push({ kind: "google-page", severity: "error", url: d._id, message: d.google.problem });
    }
    run.status = run.problems.some((p) => p.severity === "error") ? "problems" : "ok";
  } catch (err) {
    run.status = "failed";
    run.problems.push({ kind: "run", severity: "error", message: err.message });
    log(`✗ ${err.message}`);
  } finally {
    running.value = false;
    run.finishedAt = new Date();
    await runs.replaceOne({ _id: insertedId }, run);
    const old = await runs.find({}, { projection: { _id: 1 } }).sort({ startedAt: -1 }).skip(RUNS_KEPT).toArray();
    if (old.length) await runs.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  return summarise(run);
}

function summarise(run) {
  return {
    id: String(run._id),
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    trigger: run.trigger,
    status: run.status,
    steps: run.steps,
    problems: run.problems,
    notes: run.notes,
    health: run.health || null,
    analytics: run.analytics || null,
  };
}

// ── Controls (Search tab buttons, MCP) ───────────────────────────────────────
async function docsFor(urls) {
  const urlsCol = await col("search_urls");
  if (!urls?.length) return urlsCol.find({ inSitemap: true }).toArray();
  const docs = await urlsCol.find({ _id: { $in: urls } }).toArray();
  const missing = urls.filter((u) => !docs.some((d) => d._id === u));
  if (missing.length) throw new Error(`Not in the sitemap the Studio knows: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}. Run a check first.`);
  return docs;
}

/** Sends pages to every engine now: the given URLs (all again), or with pendingOnly what's waiting. */
export async function notifyNow({ urls = [], pendingOnly = false } = {}) {
  if (!indexNowKey() && !bingKey()) throw new Error("Turn on IndexNow or add a Bing API key first (Settings → Search).");
  const docs = pendingOnly ? await (await col("search_urls")).find({}).toArray() : await docsFor(urls);
  return notifyEngines(docs, { force: !pendingOnly });
}

/** Asks Google about up to 20 pages now (each counts against the 2,000/day). */
export async function inspectNow(urls) {
  const gkey = googleKey();
  if (!gkey) throw new Error("Add the Google key first (Settings → Search).");
  if (!urls?.length) throw new Error("Pick the pages to check.");
  const docs = (await docsFor(urls)).slice(0, 20);
  const token = await accessToken(gkey, SCOPE);
  const urlsCol = await col("search_urls");
  const out = [];
  for (const d of docs) {
    try {
      const j = await inspect(token, urlsCol, d);
      out.push({ url: d._id, indexed: j.indexed, coverageState: j.coverageState, problem: j.problem });
    } catch (err) {
      out.push({ url: d._id, error: err.message });
      if (err.status === 429) break;
    }
  }
  return out;
}

/** Resubmits the sitemap to Google and Bing (whichever is connected). */
export async function resubmitSitemaps() {
  const done = [];
  const gkey = googleKey();
  if (gkey) {
    const token = await accessToken(gkey, SCOPE);
    await googleJson(`${sitePath()}/sitemaps/${encodeURIComponent(sitemapUrl())}`, { token, method: "PUT" });
    done.push("Google");
  }
  if (bingKey()) {
    await bingCall("SubmitFeed", { apiKey: bingKey(), body: { siteUrl: bingSite(), feedUrl: sitemapUrl() } });
    done.push("Bing");
  }
  if (!done.length) throw new Error("Connect Google or Bing first (Settings → Search).");
  return { message: `Sitemap resubmitted to ${done.join(" and ")}.` };
}

// ── For the Search tab and the MCP tool ──────────────────────────────────────
export async function searchOverview() {
  const runs = await col("search_runs");
  const latest = await runs.findOne({ status: { $ne: "running" } }, { sort: { startedAt: -1 } });
  // The latest run that reached Google's search data, for the trend line.
  const withData = await runs.find({ analytics: { $exists: true } }, { projection: { startedAt: 1, "analytics.totals": 1, "analytics.end": 1 } }).sort({ startedAt: -1 }).limit(30).toArray();
  const lastData = latest?.analytics ? latest : await runs.findOne({ analytics: { $exists: true } }, { sort: { startedAt: -1 } });
  const lastBing = latest?.bing ? latest : await runs.findOne({ bing: { $exists: true } }, { sort: { startedAt: -1 } });
  const lastHealth = latest?.health ? latest : await runs.findOne({ health: { $exists: true } }, { sort: { startedAt: -1 } });
  const docs = await (await col("search_urls")).find({}).sort({ _id: 1 }).toArray();
  const channels = [...(indexNowKey() ? indexNowEngines() : []), ...(bingKey() ? ["bingApi"] : [])];
  const pages = docs.map((d) => ({
    url: d._id,
    inSitemap: !!d.inSitemap,
    lastmod: d.lastmod || "",
    firstSeen: d.firstSeen,
    removedAt: d.removedAt || null,
    own: d.own ? { status: d.own.status, problem: d.own.problem, ms: d.own.ms ?? null, at: d.own.at } : null,
    seo: d.seo ? { score: d.seo.score ?? scoreOf(d.seo.issues || []), issues: d.seo.issues || [], title: d.seo.title, words: d.seo.words, schemaTypes: d.seo.schemaTypes || [] } : null,
    indexNowAt: d.indexNow?.at || null,
    pending: channels.filter((c) => pendingFor(d, c)),
    google: d.google ? { indexed: d.google.indexed, coverageState: d.google.coverageState, problem: d.google.problem || d.google.error || null, lastCrawlTime: d.google.lastCrawlTime, at: d.google.at } : null,
  }));
  const listed = pages.filter((p) => p.inSitemap);
  const engines = Object.fromEntries(channels.map((c) => [c, { name: INDEXNOW_ENGINES[c]?.name || "Bing API", pending: pages.filter((p) => p.pending.includes(c)).length, result: c === "bingApi" ? latest?.steps?.bingApi || null : latest?.steps?.indexNow?.engines?.[c] || null }]));
  const next = await nextScheduledRun();
  const overview = {
    enabled: !!cfg().enabled,
    running: searchRunning(),
    nextRunAt: next,
    // "✍️ Write a guide" opens <site>/admin/guides/new?topic=… (a link; the Studio writes only drafts, through its token API).
    guideEditorUrl: has("content") ? `${settings.siteUrl}/admin/guides/new` : null,
    configured: { indexNow: !!indexNowKey(), engines: indexNowKey() ? indexNowEngines() : [], google: !!cfg().googleKey, bing: !!bingKey() },
    latest: latest ? summarise(latest) : null,
    health: lastHealth?.health || null,
    searchData: lastData?.analytics ? { ...lastData.analytics, fromRun: lastData.startedAt } : null,
    bingData: lastBing?.bing ? { ...lastBing.bing, fromRun: lastBing.startedAt } : null,
    trend: withData.reverse().map((r) => ({ at: r.startedAt, end: r.analytics.end, ...r.analytics.totals })),
    counts: {
      listed: listed.length,
      indexed: listed.filter((p) => p.google?.indexed).length,
      inspected: listed.filter((p) => p.google).length,
      problems: listed.filter((p) => p.own?.problem || p.google?.problem).length,
      seoScore: lastHealth?.health?.score ?? null,
    },
    engines,
    ai: await aiOverview(),
    pages,
  };
  overview.gaps = findGaps(overview);
  return overview;
}

/** Settings → Search → Test: key file reachable, engines' answers, Google and Bing keys valid. */
export async function testSearch() {
  const lines = [];
  const siteUrl = siteOrigin();
  const key = indexNowKey();
  if (key) {
    const { res, text } = await fetchText(`${siteUrl}/${key}.txt`);
    if (!res.ok || text.trim() !== key) throw new Error(`${siteUrl}/${key}.txt must contain the key (it answered ${res.status}). It ships with the website's public/ folder.`);
    lines.push(`IndexNow key file OK (engines: ${indexNowEngines().join(", ")})`);
  } else lines.push("IndexNow off");
  const gkey = googleKey();
  if (gkey) {
    const token = await accessToken(gkey, SCOPE);
    const site = await googleJson(sitePath(), { token }).catch((err) => {
      throw new Error(`${err.message}. Add ${gkey.client_email} as a user (Full) on the Search Console property ${property()}.`);
    });
    lines.push(`Google OK: ${gkey.client_email} is ${site.permissionLevel || "a user"} on ${property()}`);
  } else lines.push("Google off (no key)");
  if (bingKey()) {
    const sites = await bingCall("GetUserSites", { apiKey: bingKey() });
    const mine = (sites || []).find((s) => String(s.Url).replace(/\/$/, "") === bingSite().replace(/\/$/, ""));
    if (!mine) throw new Error(`Bing key works but ${bingSite()} isn't in that Bing Webmaster account (it has ${(sites || []).map((s) => s.Url).join(", ") || "no sites"}).`);
    if (!mine.IsVerified) throw new Error(`${bingSite()} is in Bing Webmaster Tools but not verified yet.`);
    lines.push(`Bing OK: ${bingSite()} verified`);
  } else lines.push("Bing off (no key)");
  return lines.join(" · ");
}
