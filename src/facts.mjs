// What marketing may say: the website's own claims (copy.js, the single source of
// truth for public wording) and live exam facts from the public catalog.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { brand, has } from "./brand.mjs";
import { paths, settings } from "./config.mjs";
import { connected, skillstar } from "./skillstar.mjs";
import { perApp } from "./tenant.mjs";

const claimsCache = perApp(() => null);

export async function loadClaims() {
  if (claimsCache.value) return claimsCache.value;
  // An app without a website copy file: its profile's facts, in the same shape.
  if (!existsSync(paths.copyJs)) return { tagline: brand.tagline.en, description: brand.description, babaLine: "", pillars: [], babaPoints: [], steps: [], parentPoints: brand.facts.map((text) => ({ title: "Fact", text })), faq: [], examGroups: [], examDisclaimer: "", curriculum: { boards: [], range: "" }, gradeRange: "", cta: brand.cta.en };
  const mod = await import(pathToFileURL(paths.copyJs).href);
  claimsCache.value = {
    tagline: mod.TAGLINE,
    description: mod.DESCRIPTION,
    babaLine: mod.BABA_LINE,
    pillars: mod.PILLARS,
    babaPoints: mod.BABA_POINTS,
    steps: mod.STEPS,
    parentPoints: mod.PARENT_POINTS,
    faq: mod.FAQ,
    examGroups: mod.EXAM_GROUPS,
    examDisclaimer: mod.EXAM_DISCLAIMER,
    curriculum: mod.CURRICULUM,
    gradeRange: mod.GRADE_RANGE,
    cta: mod.CTA,
  };
  return claimsCache.value;
}

const CATALOG_CACHE = () => path.join(paths.cache, "catalog.json");
const MAX_AGE_MS = 60 * 60 * 1000;

export async function loadCatalog({ refresh = false } = {}) {
  if (!has("exams") || !settings.catalogUrl) return { fetchedAt: 0, source: "", families: [] };
  const file = CATALOG_CACHE();
  if (!refresh && existsSync(file)) {
    const cached = JSON.parse(readFileSync(file, "utf8"));
    if (Date.now() - cached.fetchedAt < MAX_AGE_MS) return cached;
  }
  try {
    const res = await fetch(settings.catalogUrl, { headers: { "User-Agent": "DhilTechStudio/1.0 (headless)" } });
    if (!res.ok) throw new Error(`catalog ${res.status}`);
    const families = await res.json();
    const data = { fetchedAt: Date.now(), source: settings.catalogUrl, families };
    mkdirSync(paths.cache, { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2));
    return data;
  } catch (err) {
    if (existsSync(file)) return { ...JSON.parse(readFileSync(file, "utf8")), stale: true, error: err.message };
    return { fetchedAt: 0, source: settings.catalogUrl, families: [], error: err.message };
  }
}

// SkillStar's public, read-only endpoints next to the catalog (published content only:
// drafts never appear there). Cached for an hour each; a failed fetch keeps the last list,
// so the brief and the Plan tab still work while the site is down.
const publicCaches = perApp(() => new Map());
async function loadPublic(apiPath, { refresh = false } = {}) {
  if (!has("content") || !settings.catalogUrl) return [];
  const hit = publicCaches.value.get(apiPath);
  if (!refresh && hit && Date.now() - hit.at < MAX_AGE_MS) return hit.list;
  let list = hit?.list || [];
  try {
    const url = new URL(apiPath, settings.catalogUrl).href;
    const res = await fetch(url, { headers: { "User-Agent": "DhilTechStudio/1.0 (headless)" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`${apiPath} ${res.status}`);
    const body = await res.json();
    list = Array.isArray(body) ? body : [];
  } catch {
    // keep the last good list
  }
  publicCaches.value.set(apiPath, { at: Date.now(), list });
  return list;
}

// Published parent guides (/guides/<slug> on the website). Posts may link one (`linkPath`).
export const loadGuides = (opts) => loadPublic("/api/v1/public/guides", opts);

// Blog posts (phase 4, /blog/<slug>): same shape as guides.
export const loadBlog = (opts) => loadPublic("/api/v1/public/guides?kind=blog", opts);

// Sent newsletter issues (/newsletter/<slug>), newest first. SkillStar's backend writes and
// sends them to families who opted in; the Studio only links the public archive.
export const loadNewsletters = (opts) => loadPublic("/api/v1/public/newsletters", opts);

// Social challenges (/challenges/<slug> = the rules page). Only the ones a post can still talk
// about: upcoming, open, or judging (winners soon). Closed ones are history.
export const CHALLENGE_LIVE_PHASES = ["upcoming", "open", "judging"];
export async function loadChallenges(opts) {
  return (await loadChallengesAll(opts)).filter((c) => CHALLENGE_LIVE_PHASES.includes(c.phase));
}
// Every public challenge, closed ones too (a results post links a closed challenge's page).
export async function loadChallengesAll(opts) {
  return (await loadPublic("/api/v1/public/challenges", opts)).filter((c) => c?.slug);
}

// SkillStar Talent Search Exam editions (/talent-exam, SkillStar §29). Only the ones a post can
// still talk about: announced, registration open or closed, or running. Results (toppers are
// children) are never read here: a post never names a child.
export const TALENT_LIVE_PHASES = ["coming_soon", "registration_open", "registration_closed", "live"];
export async function loadTalentExams(opts) {
  return (await loadPublic("/api/v1/public/talent-exams", opts)).filter((e) => e?.slug && TALENT_LIVE_PHASES.includes(e.phase));
}

// Talent Exam editions whose results came out in the last 3 weeks: only "the results are out"
// (title, date, link). Never the toppers or any child's result: a post never names a child.
export async function loadTalentResults(opts) {
  const recent = Date.now() - 21 * 86_400_000;
  return (await loadPublic("/api/v1/public/talent-exams", opts))
    .filter((e) => e?.slug && e.phase === "results_out" && e.resultsPublishedAt && Date.parse(/Z|[+-]\d\d:?\d\d$/.test(e.resultsPublishedAt) ? e.resultsPublishedAt : `${e.resultsPublishedAt}Z`) > recent)
    .map((e) => ({ title: e.title, slug: e.slug, resultsPublishedAt: e.resultsPublishedAt, linkPath: "/talent-exam" }));
}

// What's live in SkillStar (GET /studio/live: festival bonuses, grand tests, class groups count, new
// content, invite credits; aggregates only, no personal data). Needs the Studio token: without one
// it's null. Cached an hour; a failed fetch keeps the last good answer.
const liveCache = perApp(() => ({ at: 0, data: null, error: null }));
export async function loadLive({ refresh = false } = {}) {
  if (!connected()) return null;
  if (!refresh && liveCache.value.data && Date.now() - liveCache.value.at < MAX_AGE_MS) return liveCache.value.data;
  if (!refresh && !liveCache.value.data && liveCache.value.error && Date.now() - liveCache.value.at < 5 * 60_000) return null;
  try {
    const data = await skillstar.live();
    liveCache.value = { at: Date.now(), data: data && typeof data === "object" ? data : null, error: null };
  } catch (err) {
    liveCache.value = { ...liveCache.value, at: Date.now(), error: err.message };
  }
  return liveCache.value.data;
}
export const liveError = () => liveCache.value.error;
export function resetLiveCache() {
  liveCache.value = { at: 0, data: null, error: null };
}

// A family has something to show when it has tests, a syllabus or downloads
// (the same rule that makes its public exam page indexable, CLAUDE.md §23).
export const hasContent = (f) => (f.mockTestCount || 0) + (f.topicCount || 0) + (f.downloadCount || 0) > 0;

// Competing coaching brands' own exams stay on the site (with the not-affiliated
// line) but never in promotions (docs/marketing/ad-copy.md).
export const isCompetitorExam = (name) => /tallentex|anthe|allen|aakash/i.test(String(name || ""));

export const advertisable = (f) => hasContent(f) && !isCompetitorExam(f.name);

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

export async function findExam(nameOrSlug) {
  const { families } = await loadCatalog();
  const claims = await loadClaims();
  const key = norm(nameOrSlug);
  const fam = families.find((f) => norm(f.slug) === key || norm(f.name) === key) || families.find((f) => norm(f.name).includes(key));
  const known = claims.examGroups.flatMap((g) => g.exams).find((e) => norm(e.short) === key || norm(e.name) === key || (fam && norm(e.short) === norm(fam.name)));
  if (!fam && !known) return null;
  return {
    name: fam?.name || known?.short,
    fullName: known?.name || fam?.name,
    slug: fam?.slug || null,
    classes: known?.classes || (fam?.classes?.length ? `${fam.classes[0]}${fam.classes.length > 1 ? ` to ${fam.classes.at(-1)}` : ""}` : ""),
    description: fam?.description || "",
    mockTests: fam?.mockTestCount || 0,
    topics: fam?.topicCount || 0,
    downloads: fam?.downloadCount || 0,
    live: !!fam && advertisable(fam),
    page: fam?.slug ? `${settings.siteUrl}/exam-prep/${fam.slug}` : null,
  };
}

// Stat cards for the exam poster, only from real numbers.
export function examStats(exam) {
  const out = [];
  if (exam.mockTests) out.push({ value: `${exam.mockTests}`, label: { en: exam.mockTests === 1 ? "mock test" : "mock tests", ml: "മോക്ക് ടെസ്റ്റുകൾ" } });
  if (exam.topics) out.push({ value: `${exam.topics}`, label: { en: "syllabus topics", ml: "സിലബസ് വിഷയങ്ങൾ" } });
  if (exam.downloads) out.push({ value: `${exam.downloads}`, label: { en: "papers to download", ml: "ഡൗൺലോഡുകൾ" } });
  return out;
}

export async function liveExamNames() {
  const { families } = await loadCatalog();
  return families.filter(advertisable).map((f) => f.name);
}
