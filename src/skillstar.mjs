// SkillStar's Studio API (/api/v1/studio/*, root CLAUDE.md §27; contract owner's decisions 2026-11-14).
// A superadmin makes a Studio token at skillstar.in/admin/studio-connection; it lives only in
// Settings → General (a sealed secret). Blank token = the Studio stays read-only exactly as before.
// AI drafts, the owner clicks: the maker and MCP tools may create/update DRAFTS here, but
// publish / send / award are called only from an owner's click in the Studio's web page
// (server.mjs routes, each behind a one-shot claim). Never add an MCP tool that calls them.
import { has } from "./brand.mjs";
import { settings } from "./config.mjs";

export const CONNECT_HELP =
  "SkillStar isn't connected: as a superadmin open skillstar.in/admin/studio-connection, make a Studio token and paste it in Settings → General → SkillStar Studio token. Until then the Studio only reads SkillStar's public pages.";

export class SkillStarError extends Error {
  constructor(message, { status = 0, code = "" } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const token = () => String(settings.skillstar?.token || "").trim();
export const connected = () => has("content") && !!token();
export const apiBase = () => String(settings.skillstar?.api || "").trim().replace(/\/+$/, "");

// FastAPI answers {detail, code}; a validation error's detail is a list of {loc, msg}.
function detailText(json, status) {
  const d = json?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((e) => `${(e.loc || []).filter((x) => x !== "body").join(".")}: ${e.msg}`).join("; ");
  return `SkillStar answered ${status}`;
}

export async function call(method, path, body, { timeoutMs = 30_000 } = {}) {
  if (!connected()) throw new SkillStarError(CONNECT_HELP, { code: "not_connected" });
  let res;
  try {
    res = await fetch(`${apiBase()}/studio${path}`, {
      method,
      headers: { Authorization: `Bearer ${token()}`, Accept: "application/json", "User-Agent": "SkillStarStudio/1", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new SkillStarError(`Can't reach SkillStar (${apiBase()}): ${err.message}`, { code: "unreachable" });
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const code = json?.code || "";
    if (res.status === 401) throw new SkillStarError("SkillStar refused the Studio token (revoked or mistyped). Make a new one at skillstar.in/admin/studio-connection and paste it in Settings → General.", { status: 401, code: code || "studio_token_invalid" });
    throw new SkillStarError(`SkillStar: ${detailText(json, res.status)}`, { status: res.status, code });
  }
  return json;
}

const q = (id) => encodeURIComponent(String(id));

// One function per endpoint of the contract. publish*/send*/award* are owner-click only.
export const skillstar = {
  ping: () => call("GET", "/ping"),
  // Guides & blog (Guide.kind = guide | blog)
  listGuides: (kind) => call("GET", `/guides${kind ? `?kind=${q(kind)}` : ""}`),
  getGuide: (id) => call("GET", `/guides/${q(id)}`),
  createGuide: (data) => call("POST", "/guides", data),
  updateGuide: (id, data) => call("PATCH", `/guides/${q(id)}`, data),
  publishGuide: (id) => call("POST", `/guides/${q(id)}/publish`),
  // Newsletters (the weekly digest)
  listNewsletters: () => call("GET", "/newsletters"),
  createNewsletter: (data) => call("POST", "/newsletters", data),
  updateNewsletter: (id, data) => call("PATCH", `/newsletters/${q(id)}`, data),
  testNewsletter: (id) => call("POST", `/newsletters/${q(id)}/test`),
  sendNewsletter: (id, { push = false } = {}) => call("POST", `/newsletters/${q(id)}/send`, { push: !!push }),
  // Challenges
  listChallenges: () => call("GET", "/challenges"),
  createChallenge: (data) => call("POST", "/challenges", data),
  updateChallenge: (id, data) => call("PATCH", `/challenges/${q(id)}`, data),
  publishChallenge: (id) => call("POST", `/challenges/${q(id)}/publish`),
  listEntries: (id) => call("GET", `/challenges/${q(id)}/entries`),
  upsertEntries: (id, entries) => call("POST", `/challenges/${q(id)}/entries`, { entries }),
  patchEntry: (id, entryId, patch) => call("PATCH", `/challenges/${q(id)}/entries/${q(entryId)}`, patch),
  awardEntry: (id, entryId) => call("POST", `/challenges/${q(id)}/entries/${q(entryId)}/award`),
  // A SkillStar ID (the family's invite code): {valid, eligible, reason}, nothing about the family.
  member: (skillstarId) => call("GET", `/members/${q(skillstarId)}`),
  // Wishes / bonus banners (contract addendum 1): drafts are inactive; activate/deactivate = owner click.
  listPromotions: () => call("GET", "/promotions"),
  createPromotion: (data) => call("POST", "/promotions", data),
  updatePromotion: (id, data) => call("PATCH", `/promotions/${q(id)}`, data),
  activatePromotion: (id) => call("POST", `/promotions/${q(id)}/activate`),
  deactivatePromotion: (id) => call("POST", `/promotions/${q(id)}/deactivate`),
  // What's live (aggregates only) for "What's on at SkillStar".
  live: () => call("GET", "/live"),
  // What parents wrote in the app and in the survey, already without names (⭐ Reviews tab).
  feedback: () => call("GET", "/feedback"),
  // What posts led to (aggregates only): app installs per post (utm_campaign) and new families per day.
  growth: (days = 28) => call("GET", `/growth?days=${Number(days) || 28}`),
};

/** Settings → General → Test skillstar. */
export async function testSkillStar() {
  const r = await skillstar.ping();
  return `SkillStar connected${r?.label ? ` as “${r.label}”` : ""} (${apiBase()}).`;
}
