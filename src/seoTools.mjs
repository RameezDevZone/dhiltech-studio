// 🛠 SEO tools: check one page now, target searches with Google positions, structured data and llms.txt
// ready to paste, page titles, and article briefs. Only the app's own website is ever fetched.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { aboutApp, factsList } from "./appPrompts.mjs";
import { brand } from "./brand.mjs";
import { settings } from "./config.mjs";
import { col } from "./db.mjs";
import { askVisionJson, makerProvider } from "./llm.mjs";
import { checkCopy } from "./rules.mjs";
import { pageHealth, scoreOf, SEO_ISSUES } from "./seoHealth.mjs";

const PRIVATE = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|::$|f[cd]|fe[89ab])/i;
const siteHost = () => {
  if (!settings.siteUrl) throw new Error("This app has no website yet (All apps → Edit).");
  return new URL(settings.siteUrl).hostname.toLowerCase().replace(/^www\./, "");
};

/** An https page on the app's own site, never an address inside a private network. */
export async function ownPage(input, { resolve = lookup } = {}) {
  const host = siteHost();
  let u;
  try {
    u = new URL(String(input || "/").trim(), `${settings.siteUrl}/`);
  } catch {
    throw new Error("That isn't a web address.");
  }
  const h = u.hostname.toLowerCase();
  if (!["https:", "http:"].includes(u.protocol) || u.port || u.username || (h !== host && !h.endsWith(`.${host}`))) throw new Error(`Only pages on ${host} can be checked.`);
  if (isIP(h)) throw new Error("Use the site's name, not a number address.");
  for (const a of await resolve(h, { all: true })) if (PRIVATE.test(a.address.replace(/^::ffff:/i, ""))) throw new Error("That address is inside a private network.");
  return u;
}

async function getOwn(url) {
  let u = await ownPage(url);
  for (let hop = 0; hop < 4; hop += 1) {
    const started = Date.now();
    const res = await fetch(u, { redirect: "manual", headers: { "User-Agent": "DhilTechStudio-SearchCheck/1.0" }, signal: AbortSignal.timeout(20_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      u = await ownPage(new URL(res.headers.get("location"), u).href); // every hop is checked again
      continue;
    }
    const html = (await res.text()).slice(0, 3_000_000);
    return { url: u.href, status: res.status, html, ms: Date.now() - started, robots: res.headers.get("x-robots-tag") || "" };
  }
  throw new Error("Too many redirects.");
}

const tags = (html, re) => [...String(html).matchAll(re)].map((m) => m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);

/** Everything about one page, pure: what search engines read, what to fix, whether a search is answered. */
export function auditHtml(html, { url, status = 200, ms = 0, robots = "", query = "" } = {}) {
  const seo = pageHealth(html, { ms, bytes: Buffer.byteLength(html) });
  const issues = seo.issues.map((c) => ({ code: c, cost: SEO_ISSUES[c][0], message: SEO_ISSUES[c][1] }));
  const extra = (code, cost, message) => issues.push({ code, cost, message });
  const head = /<head[\s\S]*?<\/head>/i.exec(html)?.[0] || html;
  const canonical = /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)/i.exec(head)?.[1] || /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i.exec(head)?.[1] || "";
  if (status !== 200) extra("status", 40, `the page answers ${status}: search engines drop it`);
  if (/noindex/i.test(robots) || /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(head)) extra("noindex", 40, "says noindex: it's kept out of search");
  if (!canonical) extra("no-canonical", 4, "no canonical link: copies of the page compete with it");
  else if (url && new URL(canonical, url).pathname.replace(/\/$/, "") !== new URL(url).pathname.replace(/\/$/, "")) extra("other-canonical", 15, `points its canonical at ${canonical}`);
  if (!/<meta[^>]+name=["']viewport["']/i.test(head)) extra("no-viewport", 8, "no viewport tag: hard to read on phones");
  const heads = tags(html, /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi).slice(0, 40);
  const stores = [/play\.google\.com\/store\/apps/i.test(html), /apps\.apple\.com/i.test(html)];
  if (brand.app.appStoreId && !new RegExp(`apple-itunes-app[^>]*app-id=${brand.app.appStoreId}`, "i").test(head)) extra("no-smart-banner", 3, `no iPhone app banner: add <meta name="apple-itunes-app" content="app-id=${brand.app.appStoreId}">`);
  if (brand.app.playId && !stores[0]) extra("no-play-link", 3, "doesn't link to the app on Google Play");
  let match = null;
  const q = String(query).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.filter((w) => w.length > 2) || [];
  if (q.length) {
    const has = (t) => q.every((w) => String(t).toLowerCase().includes(w));
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
    match = { query, title: has(seo.title), description: has(seo.description), heading: heads.some(has), body: has(text), url: has(decodeURIComponent(url || "").replace(/[-_/]/g, " ")) };
    if (!match.title) extra("query-title", 10, `“${query}” isn't in the title`);
    if (!match.heading) extra("query-heading", 6, `no heading answers “${query}”`);
    if (!match.body) extra("query-body", 12, `the page never says “${query}”`);
  }
  issues.sort((a, b) => b.cost - a.cost);
  return { url, status, score: Math.max(0, scoreOf(seo.issues) - issues.filter((i) => !SEO_ISSUES[i.code]).reduce((s, i) => s + i.cost, 0)), title: seo.title, description: seo.description, words: seo.words, ms, canonical, headings: heads, schemaTypes: seo.schemaTypes, issues, match };
}

export async function auditPage({ url, query = "" }) {
  const p = await getOwn(url);
  const r = auditHtml(p.html, { ...p, query: String(query).slice(0, 120) });
  await (await col("seo_audits")).replaceOne({ _id: r.url }, { _id: r.url, at: new Date(), score: r.score, issues: r.issues.length, query: r.match?.query || "" }, { upsert: true });
  return r;
}
export const recentAudits = async () => (await (await col("seo_audits")).find({}).sort({ at: -1 }).limit(15).toArray()).map(({ _id, ...a }) => ({ url: _id, ...a }));

// ── Target searches ──────────────────────────────────────────────────────────
export async function saveTarget({ query, page = "", intent = "" }) {
  const q = String(query || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (q.length < 2) throw new Error("Type a search people make.");
  const p = page ? (await ownPage(page)).pathname : "";
  await (await col("seo_targets")).updateOne({ _id: q.toLowerCase() }, { $set: { query: q, page: p, intent: String(intent).slice(0, 60) }, $setOnInsert: { addedAt: new Date() } }, { upsert: true });
  return targets();
}
export async function removeTarget(id) {
  await (await col("seo_targets")).deleteOne({ _id: String(id).toLowerCase() });
  return targets();
}
/** The owner's searches with Google's own numbers for them (from the daily search check). */
export async function targets() {
  const list = await (await col("seo_targets")).find({}).sort({ addedAt: 1 }).toArray();
  const run = await (await col("search_runs")).findOne({ analytics: { $exists: true } }, { sort: { startedAt: -1 } });
  const rows = new Map([...(run?.analytics?.queries || []), ...(run?.analytics?.opportunities || [])].map((r) => [r.key.toLowerCase(), r]));
  return list.map(({ _id, ...t }) => {
    const g = rows.get(_id);
    return { id: _id, ...t, position: g?.position ?? null, clicks: g?.clicks ?? null, impressions: g?.impressions ?? null };
  });
}

// ── Structured data ──────────────────────────────────────────────────────────
export const SCHEMAS = { app: "The app (MobileApplication)", organization: "The company (Organization)", website: "The website (WebSite)", faq: "Questions and answers (FAQPage)", howto: "Steps (HowTo)", breadcrumbs: "Where the page sits (BreadcrumbList)", video: "A video (VideoObject)" };

/** JSON-LD from the profile. Ratings are never added: only real, shown ratings may be marked up. */
export function structuredData(type, input = {}) {
  const need = (v, what) => {
    if (!String(v || "").trim()) throw new Error(`${what} is missing.`);
    return String(v).trim();
  };
  const site = settings.siteUrl || brand.siteUrl;
  const base = { "@context": "https://schema.org" };
  const links = Object.values(settings.links || {}).filter((l) => /^https:\/\//.test(l || ""));
  if (type === "app") {
    const games = brand.kind === "game";
    return {
      ...base,
      "@type": "MobileApplication",
      name: brand.app.name || brand.name,
      description: need(brand.description, "The app's description"),
      operatingSystem: [brand.app.playId && "Android", brand.app.appStoreId && "iOS"].filter(Boolean).join(", ") || "Android, iOS",
      applicationCategory: games ? "GameApplication" : String(input.category || "LifestyleApplication"),
      ...(site ? { url: site } : {}),
      ...(brand.app.playUrl || brand.app.appStoreUrl ? { downloadUrl: [brand.app.playUrl, brand.app.appStoreUrl].filter(Boolean) } : {}),
      ...(input.price !== undefined && input.price !== "" ? { offers: { "@type": "Offer", price: String(Number(input.price) || 0), priceCurrency: String(input.currency || "INR").slice(0, 3).toUpperCase() } } : {}),
      publisher: { "@type": "Organization", name: "Dhil Tech ITS" },
    };
  }
  if (type === "organization") return { ...base, "@type": "Organization", name: brand.name, url: need(site, "The website"), ...(brand.supportEmail ? { email: brand.supportEmail } : {}), ...(links.length ? { sameAs: links } : {}) };
  if (type === "website") return { ...base, "@type": "WebSite", name: brand.name, url: need(site, "The website"), description: brand.description };
  if (type === "faq") {
    const items = (input.items || []).filter((x) => String(x?.q || "").trim() && String(x?.a || "").trim());
    if (!items.length) throw new Error("Add at least one question with its answer.");
    return { ...base, "@type": "FAQPage", mainEntity: items.slice(0, 20).map((x) => ({ "@type": "Question", name: String(x.q).trim(), acceptedAnswer: { "@type": "Answer", text: String(x.a).trim() } })) };
  }
  if (type === "howto") {
    const steps = (input.steps || []).map((s) => String(s).trim()).filter(Boolean);
    if (steps.length < 2) throw new Error("Add at least two steps.");
    return { ...base, "@type": "HowTo", name: need(input.name, "The title"), step: steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })) };
  }
  if (type === "breadcrumbs") {
    const items = (input.items || []).filter((x) => x?.name && x?.path);
    if (!items.length) throw new Error("Add the pages above this one.");
    return { ...base, "@type": "BreadcrumbList", itemListElement: items.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: String(x.name), item: new URL(x.path, `${need(site, "The website")}/`).href })) };
  }
  if (type === "video") return { ...base, "@type": "VideoObject", name: need(input.name, "The title"), description: need(input.description, "The description"), thumbnailUrl: need(input.thumbnailUrl, "The picture's address"), uploadDate: need(input.uploadDate, "The date"), ...(input.contentUrl ? { contentUrl: input.contentUrl } : {}), ...(input.embedUrl ? { embedUrl: input.embedUrl } : {}) };
  throw new Error(`Kinds: ${Object.keys(SCHEMAS).join(", ")}`);
}
/** Safe inside a <script> tag: "</script>" in an answer can't end it. */
export const schemaTag = (type, input) => `<script type="application/ld+json">\n${JSON.stringify(structuredData(type, input), null, 2).replaceAll("<", "\\u003c")}\n</script>`;

// ── llms.txt ─────────────────────────────────────────────────────────────────
export async function llmsTxt() {
  const site = settings.siteUrl || brand.siteUrl;
  if (!site) throw new Error("This app has no website yet (All apps → Edit).");
  const pages = await (await col("search_urls")).find({ inSitemap: true }).project({ seo: 1 }).limit(400).toArray();
  const listed = pages.filter((p) => p.seo?.title).slice(0, 40).map((p) => `- [${p.seo.title.replace(/[[\]]/g, "")}](${p._id})${p.seo.description ? `: ${p.seo.description}` : ""}`);
  const stores = [brand.app.playUrl && `- [Google Play](${brand.app.playUrl})`, brand.app.appStoreUrl && `- [App Store](${brand.app.appStoreUrl})`].filter(Boolean);
  return [`# ${brand.name}`, "", `> ${brand.description}`, "", ...(brand.facts.length ? ["## Facts", "", ...brand.facts.map((f) => `- ${f}`), ""] : []), ...(stores.length ? ["## The app", "", ...stores, ""] : []), "## Pages", "", ...(listed.length ? listed : [`- [${brand.name}](${site}/)`]), ...(brand.disclaimer.en ? ["", "## Please note", "", brand.disclaimer.en] : []), ""].join("\n");
}

// ── ✨ Writing ───────────────────────────────────────────────────────────────
const needAi = (ask, provider) => {
  if (ask === askVisionJson && !provider) throw new Error("Choose an AI in Settings → AI: writing first.");
};

export async function writeMeta({ topic, query = "", ask = askVisionJson, provider = makerProvider() }) {
  needAi(ask, provider);
  const t = String(topic || "").trim().slice(0, 500);
  if (!t) throw new Error("What is the page about?");
  const r = await ask({ provider, system: `You write search result titles and descriptions for ${brand.name}'s website.\n${aboutApp()}\nFacts:\n${factsList()}\nTitle 30-60 characters, the search near the front. Description 110-155 characters: what the visitor gets. No "best", no urgency, only the facts.\nReply with ONLY {"options": [{"title": "...", "description": "..."}]} with 3 options.`, text: `Page: ${t}\nSearch it should answer: ${query || "(choose from the page)"}` });
  const out = [];
  for (const o of (r.options || []).slice(0, 3)) {
    const title = String(o.title || "").trim();
    const description = String(o.description || "").trim();
    if (title && description) out.push({ title, description, titleLength: title.length, descriptionLength: description.length, fits: title.length <= 65 && description.length <= 165, checks: await checkCopy({ texts: [title, description] }) });
  }
  if (!out.length) throw new Error("The AI gave nothing usable. Try again.");
  return out;
}

export async function contentBrief({ query, ask = askVisionJson, provider = makerProvider() }) {
  needAi(ask, provider);
  const q = String(query || "").trim().slice(0, 120);
  if (!q) throw new Error("Which search should the article answer?");
  const r = await ask({ provider, system: `You plan one article for ${brand.name}'s website that truly answers a search. A person will write it.\n${aboutApp()}\nFacts about the app (the only claims about it):\n${factsList()}\nMark anything the writer must look up as [check]. Never invent studies, numbers or quotes.\nReply with ONLY {"title": "≤ 60 characters", "description": "110-155 characters", "slug": "...", "answer": "the direct answer in 40-60 words, for the top of the page", "outline": [{"heading": "...", "points": ["..."]}], "questions": [{"q": "...", "a": "..."}], "links": ["pages on our site worth linking"], "about_app": "where the app fits naturally, one sentence"}`, text: `Search: “${q}”` });
  if (!Array.isArray(r.outline) || !r.title) throw new Error("The AI gave nothing usable. Try again.");
  const doc = { _id: q.toLowerCase(), query: q, at: new Date(), brief: r };
  await (await col("seo_briefs")).replaceOne({ _id: doc._id }, doc, { upsert: true });
  return { id: doc._id, query: q, at: doc.at, brief: r };
}
export const listBriefs = async () => (await (await col("seo_briefs")).find({}).sort({ at: -1 }).limit(20).toArray()).map(({ _id, ...b }) => ({ id: _id, ...b }));

export async function seoToolsOverview() {
  return { site: settings.siteUrl || "", targets: await targets(), audits: await recentAudits(), briefs: await listBriefs(), schemas: SCHEMAS, canWrite: !!makerProvider(), searchOn: !!settings.search?.enabled };
}
