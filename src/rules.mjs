// check_copy: what an app's posts, listings and replies may say, enforced in software.
// The rules below hold for every app; ruleSets.mjs adds an app's kind of rules, and its
// profile (copyRules) its competitors and blocked words.
// Errors block approval; warnings are shown to whoever reviews the post.
import { brand, has } from "./brand.mjs";
import { liveExamNames, loadClaims } from "./facts.mjs";
import { RULE_SETS } from "./ruleSets.mjs";

const rule = (id, re, message, level = "error") => ({ id, re, message, level });

const RULES = [
  // Pressure / urgency (CCPA dark patterns).
  rule("urgency", /\b(limited[\s-]time|hurry|last\s+chance|act\s+now|today\s+only|ends?\s+(tonight|today|soon)|only\s+\d+\s+(left|seats|spots)|don'?t\s+miss\s+out|before\s+it'?s\s+too\s+late|countdown|offer\s+ends|grab\s+now)\b/i, "Urgency or pressure wording isn't allowed (no countdowns, \"limited time\", \"hurry\")."),
  rule("urgency-ml", /(പരിമിത\s*സമയ|വേഗം\s*ആകട്ടെ|ഇന്ന്\s*മാത്രം|അവസാന\s*അവസരം|ഉടൻ\s*തീരും|നഷ്ടപ്പെടുത്തരുത്)/, "Malayalam urgency / pressure wording isn't allowed."),
  // Promises of results.
  rule("results", /\b(guarantee[ds]?|assured|sure[\s-]shot|100\s*%\s*(success|marks|result)|top\s+rank|full\s+marks|crack\s+(the|any)|rank\s+holder|score\s+higher\s+guaranteed)\b/i, "Promises results, marks or ranks. Talk about practice and confidence, never outcomes."),
  // Exam strategies are honest methods, never cheating (owner's rule 2026-11-14: "exam crack cheat codes" = honest exam-day strategies).
  rule("cheating", /\b(cheat(s|ing|ed)?|cheat[\s-]?codes?|hack(s|ing)?\s+(the|any|your)\s+(exam|test|paper)|exam\s+hacks?|copy(ing)?\s+in\s+the\s+exam|leaked\s+papers?)\b/i, "Sounds like cheating. Call them exam-day strategies or smart methods: honest ways to do well, never cheating."),
  // Challenges and rewards: entry is answering only, never likes, follows or shares (root CLAUDE.md rewards rule).
  rule("follow-to-enter", /\b(follow\s+(us|@\w[\w.]*|skillstar\S*)\s+(to|and)\s+(enter|win|join|qualify)|like\s*(,|and|\+|&)\s*(share|follow)\s+to\s+(enter|win)|(share|tag)\s+(this|\d+|three|two|your)\s+(post\s+)?(with\s+)?friends?\s+to\s+(enter|win)|must\s+(follow|like|share)|(follow|like|share)\s+to\s+(enter|win|qualify))\b/i, "Entry must never need a like, follow, share or tag: entering a challenge is answering only."),
  // Engagement bait (owner's request 2026-11-23, ad-copy.md rule 9): Meta and YouTube demote it and it
  // brings the wrong audience. A real question ("which answer did your child pick?") is fine; so is
  // "comment B below" (a puzzle answer), which is why bare letters and numbers aren't matched.
  rule("engagement-bait", /\b(tag\s+(a|your|\d+|two|three|five)\s+(\w+\s+)?friends?|like\s*(,|and|&|\+)\s*(share|comment|subscribe)|like\s+if\s+you|share\s+if\s+you\s+agree|smash\s+(the|that)\s+like|comment\s+["'“]?(yes|done|interested|me)["'”]?\s+(if|to|for|below|and)|type\s+["'“]?(yes|done|interested|me)["'”]?\s+(in|below)|follow\s+for\s+(follow|more\s+and)|follow\s+back|f4f|l4l)\b/i, "Engagement bait (\"like and share\", \"tag friends\", \"comment YES\"): Meta and YouTube show it to fewer people. Ask one real question instead."),
  // Personal claims: fine only when true and spoken by the person (owner's own voice).
  rule("testimonial", /\b(my\s+(son|daughter|child|kid)s?\b.*\b(scored|topped|ranked|improved|passed|cleared)|i\s+(scored|topped|ranked|cleared))\b/i, "Reads like a testimonial. Never put results in an AI presenter's or actor's mouth.", "warning"),
  // Other claims that drift easily.
  // Both apps are live: Google Play (2026-10-31) and the App Store (2026-11-06).
  rule("superlative", /\b(best|no\.?\s*1|number\s+one|#1|india'?s\s+(best|top|first)|world'?s\s+(best|first))\b/i, "Unprovable superlative (\"best\", \"No. 1\"). ASCI needs evidence for these.", "warning"),
];

// A child's first name is fine (the owner consented); where they study or live is not.
const PRIVACY = /\b(school|vidyalaya|vidyalayam|convent|academy|lives?\s+in|our\s+home\s+in|house\s+no|street|road|nagar|pin\s*code|\d{6})\b|(സ്കൂൾ|വിദ്യാലയ|താമസ)/i;

export const PLATFORM_LIMITS = {
  instagram: { caption: 2200, hashtags: 5 }, // Instagram's cap since December 2025
  facebook: { caption: 63206, hashtags: 30 },
  youtube: { title: 100, caption: 5000, hashtags: 15 },
  linkedin: { caption: 3000, hashtags: 10 },
  whatsapp: { caption: 700, hashtags: 0 },
  x: { caption: 280, hashtags: 3 },
};

// A hashtag as the platforms see one: "#" after a space or line start (not inside a word or a URL
// fragment) with at least one letter. "#3" in "practice sheet #3" is a number, not a tag: Instagram
// and Facebook don't link number-only tags, so it must not count against a platform's limit.
export const HASHTAG_RE = /(?<![\p{L}\p{M}\p{N}_&/#])#(?=[\p{M}\p{N}_]*\p{L})[\p{L}\p{M}\p{N}_]+/gu;
export const countHashtags = (text) => (String(text || "").match(HASHTAG_RE) || []).length;

const LINK = /\bhttps?:\/\/[^\s)]+|\b(?:[a-z0-9-]+\.)+(com|in|org|net|io|app|co)\b[^\s]*/gi;
// Links may go to our website or to our own app's Google Play / App Store listing, nowhere else.
const literal = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function isOurs(link) {
  const clean = link.replace(/[.,;:!?"'”’]+$/, "");
  const url = /^https?:/i.test(clean) ? clean : `https://${clean}`;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  const site = String(brand.site || "").toLowerCase().replace(/^www\./, "");
  if (site && (host === site || host.endsWith(`.${site}`))) return true;
  if (brand.app.playId && host === "play.google.com") return u.pathname === "/store/apps/details" && u.searchParams.get("id") === brand.app.playId;
  if (brand.app.appStoreId && host === "apps.apple.com") return new RegExp(`/id${literal(brand.app.appStoreId)}$`).test(u.pathname);
  return false;
}

/** The names and words this app must never use: whole words, any case, spaces flexible. */
export function namedCompetitor(text) {
  for (const [id, list, message] of [
    ["competitor", brand.copyRules.competitors, "Names a competitor. Keep other apps out of posts and store listings, hidden keywords included."],
    ["blocked-word", brand.copyRules.blocked, "This word is on the app's own blocked list (All apps → Profile)."],
  ]) {
    for (const name of list) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${String(name).trim().split(/\s+/).map(literal).join("[\\s-]*")}(?![\\p{L}\\p{N}])`, "iu");
      const m = String(text).match(re);
      if (m) return { rule: id, match: m[0], message };
    }
  }
  return null;
}

/** X counts every link as 23 and most non-Latin letters and emoji as 2. */
export function xLength(text) {
  const plain = String(text || "").replace(/https?:\/\/\S+/g, "x".repeat(23));
  let n = 0;
  for (const c of plain) n += /[\u0000-\u10FF\u2000-\u200D\u2010-\u201F\u2032-\u2037]/u.test(c) ? 1 : 2;
  return n;
}
const lengthOn = (platform, t) => (platform === "x" ? xLength(t) : t.length);

export async function checkCopy({ texts = [], platform, aiPresenter = false, examNamed, title } = {}) {
  const errors = [];
  const warnings = [];
  const all = [title, ...texts].filter(Boolean).map(String);
  const joined = all.join("\n");

  // The not-affiliated line ("not affiliated with or endorsed by...") is the opposite
  // of an official claim, so negated phrases are taken out before the rules run.
  const scan = joined.replace(/\bnot\s+(affiliated\s+with|endorsed\s+by|authori[sz]ed\s+by)(\s*,?\s*(or|and)\s+(affiliated\s+with|endorsed\s+by|authori[sz]ed\s+by))*/gi, " ")
    // "No cash value" is the opposite of a money claim too.
    .replace(/\b(no|without|not\s+real)\s+(any\s+)?(real[\s-]?)?(cash|money)(\s+value)?\b|\b(can\s*not|can't|cannot|never)\s+be\s+(withdrawn|cashed\s+out|exchanged\s+for\s+money)\b/gi, " ");
  const sets = brand.copyRules.sets.flatMap((id) => RULE_SETS[id]?.rules || []);
  for (const r of [...sets, ...RULES]) {
    const m = scan.match(r.re);
    if (m) (r.level === "error" ? errors : warnings).push({ rule: r.id, match: m[0], message: r.message });
  }
  const other = namedCompetitor(joined);
  if (other) errors.push(other);
  if (brand.disclaimerWhen && brand.disclaimer.en && new RegExp(brand.disclaimerWhen, "i").test(joined) && /\b(win|prizes?|rewards?|tournament)\b/i.test(joined) && !/no\s+cash\s+value/i.test(joined)) {
    warnings.push({ rule: "currency-disclaimer", message: `Talks about winning game money: say “${brand.disclaimer.en}” (the Studio's composed captions add it automatically).` });
  }
  try {
    const { listPeople } = await import("./people.mjs");
    const names = (await listPeople()).map((p) => p.name).filter(Boolean);
    if (names.some((n) => new RegExp(`\\b${n}\\b`, "i").test(scan)) && PRIVACY.test(scan)) {
      warnings.push({ rule: "child-privacy", match: scan.match(PRIVACY)[0], message: "Mentions a child together with a school, address or place. Keep where they study or live out of public posts." });
    }
  } catch {
    // no people yet
  }

  if (aiPresenter) {
    if (!/\bai\b|artificial|AI\s*നിർമ്മിത/i.test(joined)) {
      errors.push({ rule: "ai-disclosure", message: "Uses an AI presenter but the text doesn't say so. The caption must disclose it (Studio adds the line automatically)." });
    }
    const t = warnings.findIndex((w) => w.rule === "testimonial");
    if (t >= 0) errors.push({ ...warnings.splice(t, 1)[0], message: "An AI presenter must never speak as a real parent or child." });
  }

  for (const m of joined.match(LINK) || []) {
    if (!isOurs(m)) errors.push({ rule: "link", match: m, message: `Links must point to ${brand.site || "the app's website (set it in the profile)"} or the ${brand.name} app on Google Play or the App Store.` });
  }

  // Exams named must be live with content, and need the not-affiliated line.
  const claims = await loadClaims();
  const known = claims.examGroups.flatMap((g) => g.exams.map((e) => e.short));
  const live = await liveExamNames().catch(() => []);
  const liveNorm = live.map((n) => n.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const named = !has("exams") ? [] : known.filter((short) => {
    const parts = short.split(/\s*\/\s*/);
    return parts.some((p) => new RegExp(`(^|[^A-Za-z])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z]|$)`, "i").test(joined));
  });
  if (examNamed && has("exams")) named.push(examNamed);
  for (const exam of new Set(named)) {
    const n = exam.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (live.length && !liveNorm.some((l) => l.includes(n) || n.includes(l))) {
      warnings.push({ rule: "exam-live", match: exam, message: `${exam} isn't in the live catalog with tests, syllabus or downloads yet. Only name exams whose content is live.` });
    }
  }
  if (named.length && !/not\s+affiliated|independent|ബന്ധമില്ല/i.test(joined)) {
    warnings.push({ rule: "exam-disclaimer", message: "Names an exam: add the not-affiliated line (Studio's composed captions do this automatically)." });
  }
  if (named.some((e) => /msat/i.test(e))) {
    warnings.push({ rule: "msat-local", message: "MSAT is Malappuram-only: for paid boosts target Malappuram district; organic posts are fine." });
  }

  const limits = platform ? PLATFORM_LIMITS[platform] : null;
  if (limits) {
    for (const t of texts) {
      if (limits.caption && lengthOn(platform, t) > limits.caption) errors.push({ rule: "length", message: `${platform} caption is ${lengthOn(platform, t)} characters (limit ${limits.caption}).` });
      const tags = countHashtags(t);
      if (limits.hashtags != null && tags > limits.hashtags) errors.push({ rule: "hashtags", message: `${tags} hashtags on ${platform} (limit ${limits.hashtags}).` });
    }
    if (title && limits.title && title.length > limits.title) errors.push({ rule: "length", message: `${platform} title is ${title.length} characters (limit ${limits.title}).` });
  }

  return { ok: errors.length === 0, errors, warnings, examsNamed: [...new Set(named)] };
}
