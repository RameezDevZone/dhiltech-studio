// AI visibility (Search tab): do AI answer engines name or cite SkillStar for the searches
// parents type? The owner keeps a list of target queries (`search_queries`); each check asks
// the configured AI(s) with live web search on, the way ChatGPT / Claude / Gemini answer a
// person, and records whether the answer names SkillStar, cites skillstar.in, and which
// sites it cited instead (`search_ai`, one row per query per provider per check).
// Only the query text leaves the Studio: no names, no accounts, nothing about any child.
import Anthropic from "@anthropic-ai/sdk";

import { settings } from "./config.mjs";
import { col } from "./db.mjs";
import { loadCatalog, advertisable } from "./facts.mjs";
import { perApp } from "./tenant.mjs";
import { brand, has } from "./brand.mjs";

const PROVIDERS = ["anthropic", "openai", "gemini"];
const KEPT_RUNS = 26; // about six months of weekly checks
// The app's name, with or without spaces ("SkillStar", "skill star").
const brandRe = () => new RegExp(brand.name.split(/\s+|(?<=[a-z])(?=[A-Z])/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "\\$&")).join("\\s?"), "i");

const cfg = () => settings.search || {};
const keyFor = (p) => settings.ai?.[p]?.apiKey;

/** Providers the next check asks: the setting, limited to those with a key. */
export function aiProviders() {
  const want = cfg().aiProvider || "none";
  const list = want === "all" ? PROVIDERS : PROVIDERS.includes(want) ? [want] : [];
  return list.filter(keyFor);
}

// ── Target queries ───────────────────────────────────────────────────────────
const norm = (q) => String(q || "").replace(/\s+/g, " ").trim();

export async function listQueries() {
  return (await (await col("search_queries")).find({}).sort({ addedAt: 1 }).toArray()).map((d) => ({ query: d.query, addedAt: d.addedAt, by: d.by }));
}

export async function addQueries(queries, { by = "owner" } = {}) {
  const c = await col("search_queries");
  const added = [];
  for (const q of [queries].flat().map(norm).filter(Boolean)) {
    if (q.length > 200) throw new Error("Keep a query under 200 characters: it's what a person would type.");
    const r = await c.updateOne({ _id: q.toLowerCase() }, { $setOnInsert: { query: q, addedAt: new Date(), by } }, { upsert: true });
    if (r.upsertedCount) added.push(q);
  }
  return { added, queries: await listQueries() };
}

export async function removeQuery(query) {
  await (await col("search_queries")).deleteOne({ _id: norm(query).toLowerCase() });
  return { queries: await listQueries() };
}

/** Starting points: the searches Google already shows us for, then live exams. */
export async function suggestQueries({ searchQueries = [] } = {}) {
  const have = new Set((await listQueries()).map((q) => q.query.toLowerCase()));
  const out = [];
  const push = (q) => {
    if (q && !have.has(q.toLowerCase()) && !out.some((x) => x.toLowerCase() === q.toLowerCase())) out.push(q);
  };
  for (const q of searchQueries.filter((q) => !brandRe().test(q.key)).slice(0, 5)) push(q.key);
  if (!has("exams")) {
    for (const k of (brand.aso.keywords || []).slice(0, 5)) push(`best ${k} app`);
    push(`apps like ${brand.name}`);
    push(`${brand.name} review`);
    return out.slice(0, 12);
  }
  const { families } = await loadCatalog().catch(() => ({ families: [] }));
  for (const f of families.filter(advertisable).slice(0, 6)) {
    const name = f.name.replace(/\s*\(.*?\)/g, "").split(" / ")[0].trim(); // "ICSE / ISC (CISCE)" → "ICSE", as parents type it
    push(`best way to prepare for ${name} online`);
    push(`${name} mock test online free`);
  }
  push("best app for olympiad preparation for kids in India");
  push("gamified learning app for competitive exams for children");
  return out.slice(0, 12);
}

// ── Asking an AI with web search ─────────────────────────────────────────────
const SYSTEM = "You answer people in India who type a question into an AI assistant. Search the web and answer the way you normally would.";
const DEFAULT_MODELS = { anthropic: "claude-opus-5-5", openai: "gpt-5", gemini: "gemini-2.5-pro" };
const modelFor = (p) => ({ anthropic: settings.ai.anthropic?.model, openai: settings.ai.openai?.textModel, gemini: settings.ai.gemini?.textModel })[p] || DEFAULT_MODELS[p];

async function askAnthropic(query, system = SYSTEM) {
  const client = new Anthropic({ apiKey: keyFor("anthropic") });
  const messages = [{ role: "user", content: query }];
  const urls = [];
  let text = "";
  // A server-tool turn can pause; resume it (twice at most) with what came back.
  for (let turn = 0; turn < 3; turn += 1) {
    const response = await client.beta.messages.create({
      model: modelFor("anthropic"),
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system,
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3, user_location: { type: "approximate", country: "IN", timezone: "Asia/Kolkata" } }],
      messages,
    });
    if (response.stop_reason === "refusal") throw new Error("Claude declined this query.");
    for (const b of response.content) {
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) urls.push(...b.content.map((r) => r.url).filter(Boolean));
      if (b.type === "text") {
        text += b.text;
        for (const c of b.citations || []) if (c.url) urls.push(c.url);
      }
    }
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }
  return { text, urls };
}

async function askOpenAI(query, system = SYSTEM) {
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${keyFor("openai")}` },
    body: JSON.stringify({ model: modelFor("openai"), instructions: system, input: query, tools: [{ type: "web_search", user_location: { type: "approximate", country: "IN" } }] }),
    signal: AbortSignal.timeout(110_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI: ${json.error?.message || res.status}`);
  let text = "";
  const urls = [];
  for (const item of json.output || []) {
    for (const c of item.type === "message" ? item.content || [] : []) {
      if (c.type !== "output_text") continue;
      text += c.text || "";
      for (const a of c.annotations || []) if (a.url) urls.push(a.url);
    }
  }
  return { text, urls };
}

async function askGemini(query, system = SYSTEM) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelFor("gemini"))}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": keyFor("gemini") },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: query }] }], tools: [{ google_search: {} }] }),
    signal: AbortSignal.timeout(110_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini: ${json.error?.message || res.status}`);
  const cand = json.candidates?.[0] || {};
  const text = (cand.content?.parts || []).map((p) => p.text || "").join("");
  // Grounding links are Google redirect URLs; the chunk title is the site's domain.
  const urls = (cand.groundingMetadata?.groundingChunks || []).map((c) => (c.web?.title && !/^https?:/.test(c.web.title) ? `https://${c.web.title}/` : c.web?.uri)).filter(Boolean);
  return { text, urls };
}

const ASK = { anthropic: askAnthropic, openai: askOpenAI, gemini: askGemini };

/** An AI that can search the web: the AI visibility setting first, else any provider with a key. Null = none. */
export function searchProvider() {
  return aiProviders()[0] || ["anthropic", "openai", "gemini"].find(keyFor) || null;
}

/**
 * A real web search (the content writer's science news): the answer text and the source URLs
 * the provider cited. Only the query leaves the Studio. Throws when no provider has a key.
 */
export async function searchWeb({ query, system, provider = searchProvider() }) {
  if (!provider || !keyFor(provider)) throw new Error("No AI with web search is set up (Settings → AI: writing / AI: pictures keys).");
  const r = await ASK[provider](query, system || SYSTEM);
  return { ...r, urls: [...new Set(r.urls.filter((u) => /^https?:\/\//.test(u)))], provider };
}

// ── Judging an answer ────────────────────────────────────────────────────────
export const domainOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

/** What an answer did for us: named SkillStar, cited our site, which sites it cited. */
export function judgeAnswer({ text = "", urls = [] }, host = brand.site) {
  const domains = [];
  for (const d of urls.map(domainOf).filter(Boolean)) if (!domains.includes(d)) domains.push(d);
  const ours = (d) => d === host || d.endsWith(`.${host}`);
  const ourUrls = [...new Set(urls.filter((u) => ours(domainOf(u))))];
  const rank = domains.findIndex(ours);
  const at = String(text).search(brandRe());
  return {
    mentioned: at !== -1,
    cited: ourUrls.length > 0,
    citedRank: rank === -1 ? null : rank + 1,
    ourUrls,
    domains: domains.slice(0, 15),
    competitors: domains.filter((d) => !ours(d)).slice(0, 10),
    snippet: at === -1 ? String(text).slice(0, 280) : String(text).slice(Math.max(0, at - 120), at + 200),
  };
}

// ── The check ────────────────────────────────────────────────────────────────
const running = perApp(() => false);
export const aiRunning = () => running.value;

export async function lastAiCheckAt() {
  return (await (await col("search_ai")).findOne({}, { sort: { at: -1 } }))?.at || null;
}

/** True when the daily search check should also run the AI check today. */
export async function aiCheckDue(now = new Date()) {
  if (!aiProviders().length || !(await listQueries()).length) return false;
  const last = await lastAiCheckAt();
  const days = Number(cfg().aiEvery || 7);
  return !last || now - last >= days * 86_400_000 - 3 * 3_600_000; // a few hours' slack for the daily slot
}

export async function runAiVisibility({ log = () => {}, providers = aiProviders(), queries } = {}) {
  if (running.value) throw new Error("An AI visibility check is already running.");
  if (!providers.length) throw new Error("Pick an AI in Settings → Search → AI visibility (and add its key under AI: writing).");
  const list = (queries ? [queries].flat().map(norm) : (await listQueries()).map((q) => q.query)).filter(Boolean).slice(0, Number(cfg().aiMaxQueries || 10));
  if (!list.length) throw new Error("Add target queries first (Search → AI visibility).");
  running.value = true;
  const at = new Date();
  const host = new URL(settings.siteUrl || `https://${brand.site || "example.invalid"}`).hostname.replace(/^www\./, "");
  const c = await col("search_ai");
  let mentioned = 0;
  let cited = 0;
  let asked = 0;
  try {
    for (const provider of providers) {
      for (const query of list) {
        log(`${provider}: "${query}"`);
        try {
          const verdict = judgeAnswer(await ASK[provider](query), host);
          asked += 1;
          if (verdict.mentioned) mentioned += 1;
          if (verdict.cited) cited += 1;
          await c.insertOne({ at, query, provider, model: modelFor(provider), ...verdict });
          log(`  ${verdict.cited ? `✓ cites ${brand.site}` : verdict.mentioned ? "~ names it" : "✗ not named"}${verdict.competitors.length ? ` · cites ${verdict.competitors.slice(0, 3).join(", ")}` : ""}`);
        } catch (err) {
          await c.insertOne({ at, query, provider, model: modelFor(provider), error: err.message });
          log(`  ✗ ${err.message}`);
        }
      }
    }
    // Keep the last KEPT_RUNS checks.
    const checks = (await c.distinct("at")).sort((a, b) => b - a);
    if (checks.length > KEPT_RUNS) await c.deleteMany({ at: { $lt: checks[KEPT_RUNS - 1] } });
  } finally {
    running.value = false;
  }
  return { at, asked, mentioned, cited, providers };
}

/** The latest check per provider, what changed since the one before, who gets cited instead. */
export async function aiOverview() {
  const c = await col("search_ai");
  const checks = (await c.distinct("at")).sort((a, b) => b - a);
  const queries = await listQueries();
  const base = { providers: aiProviders(), configured: cfg().aiProvider || "none", every: Number(cfg().aiEvery || 7), maxQueries: Number(cfg().aiMaxQueries || 10), running: running.value, queries };
  if (!checks.length) return { ...base, latest: null, results: [], competitors: [], history: [] };
  const rows = await c.find({ at: checks[0] }).toArray();
  const prev = checks[1] ? await c.find({ at: checks[1] }).toArray() : [];
  const before = new Map(prev.map((r) => [`${r.provider} ${r.query}`, r]));
  const ok = rows.filter((r) => !r.error);
  const competitors = {};
  for (const r of ok) for (const d of r.competitors || []) competitors[d] = (competitors[d] || 0) + 1;
  const history = [];
  for (const at of checks.slice(0, 12)) {
    const rs = (await c.find({ at, error: { $exists: false } }, { projection: { mentioned: 1, cited: 1 } }).toArray());
    history.push({ at, asked: rs.length, mentioned: rs.filter((r) => r.mentioned).length, cited: rs.filter((r) => r.cited).length });
  }
  return {
    ...base,
    latest: { at: checks[0], asked: ok.length, mentioned: ok.filter((r) => r.mentioned).length, cited: ok.filter((r) => r.cited).length, errors: rows.length - ok.length },
    results: rows.map(({ _id, ...r }) => ({ ...r, was: before.has(`${r.provider} ${r.query}`) ? { mentioned: !!before.get(`${r.provider} ${r.query}`).mentioned, cited: !!before.get(`${r.provider} ${r.query}`).cited } : null })),
    competitors: Object.entries(competitors).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([domain, answers]) => ({ domain, answers })),
    history: history.reverse(),
  };
}
