// SEO and GEO health (Search tab, root CLAUDE.md §27 "Search"). Pure functions over the
// HTML and robots.txt the daily check already fetches: no extra requests per page.
//  - pageHealth: what a search engine or an AI answer engine would want from one page
//    (title, description, one H1, structured data, social card, alt text, enough words, speed).
//  - siteHealth: across pages (duplicate titles/descriptions) and the site itself
//    (robots.txt for AI crawlers, llms.txt, structured data coverage).
// Issues are warnings: they never turn a run into "problems" (that's for pages that
// can't be indexed at all). Each has a weight; a page's score is 100 minus its weights.
import { parseRobots, robotsAllows } from "./search.mjs";

// code → [weight, message]. Messages say what to fix, in the website's terms.
export const SEO_ISSUES = {
  "no-title": [25, "no <title>"],
  "title-short": [5, "title shorter than 25 characters: say what the page is and who it's for"],
  "title-long": [5, "title longer than 65 characters: Google cuts it off"],
  "no-description": [15, "no meta description: Google writes its own snippet"],
  "description-short": [5, "meta description shorter than 70 characters"],
  "description-long": [3, "meta description longer than 165 characters: Google cuts it off"],
  "no-h1": [10, "no H1 heading"],
  "many-h1": [5, "more than one H1 heading"],
  "no-schema": [10, "no structured data (JSON-LD): AI answers and rich results lean on it"],
  "bad-schema": [10, "structured data that isn't valid JSON"],
  "no-og": [5, "no social card (og:title / og:image): shares look bare"],
  "no-lang": [3, "no lang on <html>"],
  "img-alt": [5, "images without alt text"],
  "thin": [10, "under 250 words: thin pages rank and get quoted less"],
  "slow": [5, "slow to answer (over 2.5 s from the Studio)"],
  "heavy": [3, "HTML over 500 KB"],
  "dup-title": [10, "same title as another page"],
  "dup-description": [5, "same meta description as another page"],
};

// The closing quote must match the opening one: content="SOF's maths…" holds an apostrophe.
const attr = (tag, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[1] ?? m[2]) : undefined;
};
const decode = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

function metaContent(html, key, value) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    if ((attr(tag, key) || "").toLowerCase() === value) return decode(attr(tag, "content"));
  }
  return null;
}

/** Top-level JSON-LD @types on a page ("FAQPage", "Course"...), and whether any block failed to parse. */
export function schemaTypes(html) {
  const types = new Set();
  let invalid = false;
  for (const m of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      // Blocks and @graph members only: their parts (ListItem, Question...) aren't page types.
      const walk = (v) => {
        if (Array.isArray(v)) return v.forEach(walk);
        if (!v || typeof v !== "object") return;
        for (const t of [v["@type"]].flat()) if (t) types.add(String(t));
        if (v["@graph"]) walk(v["@graph"]);
      };
      walk(JSON.parse(m[1]));
    } catch {
      invalid = true;
    }
  }
  return { types: [...types].sort(), invalid, blocks: (String(html).match(/application\/ld\+json/gi) || []).length };
}

/** One page's SEO facts and issues. `ms` = how long it took to answer, `bytes` its size. */
export function pageHealth(html, { ms = 0, bytes = 0 } = {}) {
  const h = String(html || "");
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h)?.[1]);
  const description = metaContent(h, "name", "description");
  const h1Count = (h.match(/<h1[\s>]/gi) || []).length;
  const schema = schemaTypes(h);
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(h)?.[1] ?? h;
  const words = body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const imgs = h.match(/<img\b[^>]*>/gi) || [];
  const imagesNoAlt = imgs.filter((t) => attr(t, "alt") === undefined).length;
  const og = !!metaContent(h, "property", "og:title") && !!metaContent(h, "property", "og:image");
  const lang = !!attr(/<html\b[^>]*>/i.exec(h)?.[0] || "", "lang");

  const codes = [];
  if (!title) codes.push("no-title");
  else if (title.length < 25) codes.push("title-short");
  else if (title.length > 65) codes.push("title-long");
  if (!description) codes.push("no-description");
  else if (description.length < 70) codes.push("description-short");
  else if (description.length > 165) codes.push("description-long");
  if (h1Count === 0) codes.push("no-h1");
  else if (h1Count > 1) codes.push("many-h1");
  if (schema.invalid) codes.push("bad-schema");
  else if (!schema.blocks) codes.push("no-schema");
  if (!og) codes.push("no-og");
  if (!lang) codes.push("no-lang");
  if (imagesNoAlt) codes.push("img-alt");
  if (words < 250) codes.push("thin");
  if (ms > 2500) codes.push("slow");
  if (bytes > 500_000) codes.push("heavy");
  return { title, description: description || "", h1Count, schemaTypes: schema.types, words, images: imgs.length, imagesNoAlt, ms, bytes, issues: codes };
}

export const scoreOf = (codes) => Math.max(0, 100 - codes.reduce((s, c) => s + (SEO_ISSUES[c]?.[0] || 0), 0));

/** Adds dup-title / dup-description across pages. pages: [{url, seo}] → Map url → extra codes. */
export function duplicates(pages) {
  const extra = new Map();
  for (const [field, code] of [["title", "dup-title"], ["description", "dup-description"]]) {
    const by = new Map();
    for (const p of pages) {
      const v = (p.seo?.[field] || "").toLowerCase();
      if (v) by.set(v, [...(by.get(v) || []), p.url]);
    }
    for (const urls of by.values()) if (urls.length > 1) for (const u of urls) extra.set(u, [...(extra.get(u) || []), code]);
  }
  return extra;
}

// ── GEO: can AI answer engines read the site? ───────────────────────────────
// Search/answer crawlers decide whether ChatGPT, Claude, Perplexity... can quote us;
// training crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot) are the owner's call
// and don't affect search. Googlebot and Bingbot are listed for completeness.
export const AI_BOTS = [
  { agent: "Googlebot", who: "Google Search (and AI Overviews)", kind: "search" },
  { agent: "Bingbot", who: "Bing, DuckDuckGo, Copilot", kind: "search" },
  { agent: "OAI-SearchBot", who: "ChatGPT search", kind: "answer" },
  { agent: "ChatGPT-User", who: "ChatGPT opening a link", kind: "answer" },
  { agent: "Claude-SearchBot", who: "Claude search", kind: "answer" },
  { agent: "Claude-User", who: "Claude opening a link", kind: "answer" },
  { agent: "PerplexityBot", who: "Perplexity", kind: "answer" },
  { agent: "GPTBot", who: "OpenAI model training", kind: "training" },
  { agent: "ClaudeBot", who: "Anthropic model training", kind: "training" },
  { agent: "Google-Extended", who: "Gemini training and grounding", kind: "training" },
  { agent: "Applebot-Extended", who: "Apple Intelligence training", kind: "training" },
  { agent: "CCBot", who: "Common Crawl (many AI datasets)", kind: "training" },
];

/** Rules that apply to one crawler: its own group if robots.txt has one, else `*`. */
export function robotsFor(text, agent) {
  const own = parseRobots(text, agent);
  return own.matched ? own : parseRobots(text);
}

export function siteHealth({ robotsTxt = "", llmsTxt = null, samplePath = "/", pages = [] }) {
  const bots = AI_BOTS.map((b) => {
    const rules = robotsFor(robotsTxt, b.agent);
    return { ...b, allowed: robotsAllows(rules, "/") && robotsAllows(rules, samplePath) };
  });
  const listed = pages.filter((p) => p.seo);
  const types = {};
  for (const p of listed) for (const t of p.seo.schemaTypes || []) types[t] = (types[t] || 0) + 1;
  const issues = {};
  for (const p of listed) for (const c of p.seo.issues || []) issues[c] = (issues[c] || 0) + 1;
  return {
    score: listed.length ? Math.round(listed.reduce((s, p) => s + scoreOf(p.seo.issues || []), 0) / listed.length) : null,
    pagesChecked: listed.length,
    issues, // code → pages
    messages: Object.fromEntries(Object.keys(issues).map((c) => [c, SEO_ISSUES[c]?.[1] || c])),
    schemaTypes: types, // @type → pages
    withSchema: listed.filter((p) => p.seo.schemaTypes?.length).length,
    llmsTxt: !!llmsTxt,
    bots,
  };
}

/** /llms.txt counts only when it's a real text file (S3 answers 403 and SPAs answer HTML). */
export function isLlmsTxt(status, contentType, text) {
  return status === 200 && !/html/i.test(contentType || "") && /^#\s/m.test(String(text || ""));
}
