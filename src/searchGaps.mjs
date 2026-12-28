// "What to do next" on the Search tab: the biggest gaps from the latest search check,
// ranked, each with a plain fix and (where the Studio can do it) an action button.
// findGaps is pure (over searchOverview's data); searchIdea turns a search into an idea post.
import { createPost, listPosts } from "./queue.mjs";
import { SEO_ISSUES } from "./seoHealth.mjs";
import { brand, has } from "./brand.mjs";

const IMPACT = { high: 0, medium: 1, low: 2 };
const path = (u) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function findGaps(o) {
  const gaps = [];
  const add = (impact, area, title, detail, action) => gaps.push({ impact, area, title, detail, ...(action ? { action } : {}) });
  const steps = o.latest?.steps || {};

  // ── Indexing: can engines get our pages at all? ──
  for (const r of Object.values(steps.indexNow?.engines || {})) {
    if (r.error) add("high", "indexing", `${r.name} refuses our page notices`, r.fix || r.error, { kind: "settings" });
  }
  if (steps.bingApi?.error) add("high", "indexing", "Bing Webmaster API failed", steps.bingApi.error, { kind: "settings" });
  if (!o.configured.google) add("high", "indexing", "Connect Google Search Console", "Without it the Studio can't see which pages Google has indexed or what people search to find us. Settings → Search → Google service account key (README → Search).", { kind: "settings" });
  if (!o.configured.bing) add("medium", "indexing", "Connect Bing Webmaster Tools", `Bing also feeds DuckDuckGo, Yahoo, Ecosia and Copilot, and ChatGPT search leans on it. Verify ${brand.site || "the site"} there (Import from Google Search Console), then paste its API key in Settings → Search.`, { kind: "settings" });
  if (o.counts.problems) add("high", "indexing", `${plural(o.counts.problems, "page")} can't be indexed`, "Pages in the sitemap that answer an error, say noindex, point their canonical elsewhere or are blocked. Fix them on the website.", { kind: "filter", filter: "problems" });
  const waiting = o.counts.inspected - o.counts.indexed;
  if (waiting > 0) add("medium", "indexing", `${plural(waiting, "page")} not in Google yet`, "Usually just time for a new site. Speed it up by linking them: a post that links the page (✨ Make a post), and links from other pages on the site.", { kind: "filter", filter: "notIndexed" });
  // Engines that are refusing have their own gap above; resending to them won't help.
  const pending = Object.values(o.engines || {}).filter((e) => !e.result?.error).reduce((m, e) => Math.max(m, e.pending || 0), 0);
  if (pending) add("low", "indexing", `${plural(pending, "change")} not sent to search engines yet`, "New or changed pages the engines haven't been told about. They go with the next daily check, or now.", { kind: "notify" });

  // ── GEO: can AI answer engines read and quote us? ──
  const h = o.health;
  if (h) {
    const blocked = h.bots.filter((b) => !b.allowed && b.kind !== "training");
    if (blocked.length) add("high", "geo", "robots.txt blocks search or AI answer crawlers", `${blocked.map((b) => `${b.agent} (${b.who})`).join(", ")} can't read the site, so those engines can't show or quote it.`);
    if (!h.llmsTxt) add("medium", "geo", "No llms.txt", `A short Markdown file at /llms.txt that tells AI engines what ${brand.name} is and where the key pages are. SEO tools → llms.txt writes one for you; it goes in the website's public folder.`);
    const noSchema = h.pagesChecked - h.withSchema;
    if (noSchema > 0) add("medium", "geo", `${plural(noSchema, "page")} without structured data`, "JSON-LD tells Google and AI engines what a page is (a course, an FAQ, an organisation). Pages with it are quoted more.", { kind: "filter", filter: "seo:no-schema" });
    if (h.pagesChecked && !h.schemaTypes.FAQPage) add("low", "geo", "No FAQ structured data", "Questions people really ask, answered on the page with FAQPage markup, are what AI answers pick up. SEO tools → Structured data writes it for you.");
    const issues = Object.entries(h.issues || {})
      .filter(([code]) => code !== "no-schema" && SEO_ISSUES[code])
      .sort((a, b) => SEO_ISSUES[b[0]][0] * b[1] - SEO_ISSUES[a[0]][0] * a[1]);
    for (const [code, n] of issues.slice(0, 6)) add(SEO_ISSUES[code][0] >= 10 ? "medium" : "low", "seo", `${plural(n, "page")}: ${SEO_ISSUES[code][1]}`, "Fix it in the website's page templates: one change usually fixes every page of that kind.", { kind: "filter", filter: `seo:${code}` });
  }

  // ── Content: searches we're close on, pages seen but not clicked ──
  const opps = [...(o.searchData?.opportunities || []).map((q) => ({ ...q, engine: "Google" })), ...(o.bingData?.opportunities || []).map((q) => ({ ...q, engine: "Bing" }))];
  for (const q of opps.sort((a, b) => b.impressions - a.impressions).slice(0, 6)) {
    add("medium", "content", `“${q.key}”: ${q.engine} position ${q.position}`, `${q.impressions} impressions, ${q.clicks} clicks in 28 days: already on page 2 or low on page 1. A post about it that links the page, or an article that answers it, can lift it.`, { kind: "idea", query: q.key, guide: true });
  }
  for (const p of (o.searchData?.pages || []).filter((p) => p.impressions >= 100 && p.ctr < 1.5 && p.position <= 10).slice(0, 4)) {
    add("medium", "content", `Seen but rarely clicked: ${path(p.key)}`, `Shown ${p.impressions} times at position ${p.position}, clicked ${p.ctr}%. Rewrite its title and description so they answer the search.`, { kind: "open", url: p.key });
  }

  // ── AI visibility ──
  const ai = o.ai;
  if (ai) {
    if (!ai.queries.length) add("low", "ai", "Add target queries", `The searches you want ${brand.name} to be the answer for. Then the Studio checks every week whether ChatGPT, Claude or Gemini name or cite us.`, { kind: "ai" });
    else if (!ai.providers.length) add("low", "ai", "Turn on AI visibility checks", "Settings → Search → AI visibility: pick an AI (its key goes under AI: writing / AI: pictures).", { kind: "settings" });
    const results = (ai.results || []).filter((r) => !r.error);
    for (const r of results.filter((r) => r.was?.mentioned && !r.mentioned)) add("high", "ai", `Dropped out of ${r.provider}'s answer for “${r.query}”`, `It named ${brand.name} last time. Now it cites ${r.competitors.slice(0, 3).join(", ") || "other sites"}.`, { kind: "idea", query: r.query, guide: true });
    const missed = new Map();
    for (const r of results.filter((r) => !r.mentioned && !r.cited && !r.was?.mentioned)) missed.set(r.query, [...(missed.get(r.query) || []), r]);
    for (const [query, rs] of [...missed].slice(0, 5)) {
      const cited = [...new Set(rs.flatMap((r) => r.competitors.slice(0, 2)))].slice(0, 3);
      add("medium", "ai", `AI answers skip us for “${query}”`, `${rs.map((r) => r.provider).join(", ")} ${cited.length ? `cited ${cited.join(", ")}` : "named other apps"} instead. An article that answers this exact question, with the facts in plain sentences, is what these engines quote.`, { kind: "idea", query, guide: true });
    }
  }

  return gaps.sort((a, b) => IMPACT[a.impact] - IMPACT[b.impact]).slice(0, 40);
}

// ── ✨ Make a post from a search ─────────────────────────────────────────────
const LINK_PATH = /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/;

const istDay = (d) => new Date(Date.now() + d * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** 18:00 IST on the first of the next 14 days with no post (and, with `before` (ms), earlier than it), else null. */
export async function nextFreeDay({ before } = {}) {
  const taken = new Set((await listPosts()).map((p) => (p.date || "").slice(0, 10)));
  for (let d = 1; d <= 14; d += 1) {
    const date = `${istDay(d)}T18:00:00+05:30`;
    if (before && Date.parse(date) >= before) return null;
    if (!taken.has(date.slice(0, 10))) return date;
  }
  return null;
}

/** An idea post about a search, on the next free day of the next two weeks (18:00 IST). */
export async function searchIdea({ query, url, by = "search" }) {
  const q = String(query || "").trim();
  if (!q) throw new Error("Which search is the post about?");
  const linkPath = url ? path(url).replace(/\/$/, "") || "/" : undefined;
  const date = (await nextFreeDay()) || `${istDay(1)}T18:00:00+05:30`;
  const exam = linkPath?.startsWith("/exam-prep/");
  return createPost({
    title: `Search: ${q}`.slice(0, 80),
    theme: exam ? "exam" : "tip",
    brief: !has("exams") ? `People search “${q}”. Make a post that genuinely answers it, using only the app's facts${linkPath && LINK_PATH.test(linkPath) ? `, and link ${linkPath}` : ""}. Template: whatever fits best.` : `Parents search “${q}”. Make a post that genuinely answers it for parents (a tip, a puzzle or an exam guide${exam ? " for this exam" : ""}), using only facts from studio_brief, and link ${linkPath && LINK_PATH.test(linkPath) ? linkPath : "the most relevant page (an /exam-prep/... page when it's about an exam)"}. Template: whatever fits best.`,
    date,
    platforms: ["instagram", "facebook"],
    kind: "image",
    ...(linkPath && LINK_PATH.test(linkPath) ? { linkPath } : {}),
    status: "idea",
    by,
  });
}
