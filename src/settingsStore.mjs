// Settings and secrets in MongoDB. Fields marked `shared` (AI keys, storage, the MCP token) are
// kept once in the company database and used by every app; the rest belong to one app. `config` holds plain values, `secrets` holds
// encrypted ones (settings marked type "secret", plus social sign-in tokens).
// refreshSettings() fills the shared `settings` object the rest of the code reads.
import { existsSync, readFileSync } from "node:fs";

import { coerce, defaultOf, env, paths, setPath, settings, SETTINGS_SCHEMA } from "./config.mjs";
import { claimOnce, col, companyCol } from "./db.mjs";
import { profileOf } from "./registry.mjs";
import { open, seal } from "./secretbox.mjs";
import { currentAppId, perApp } from "./tenant.mjs";

const byId = new Map(SETTINGS_SCHEMA.map((f) => [f.id, f]));
const lastRefresh = perApp(() => 0);

// Setting ids contain dots, which MongoDB would read as nested paths; they're
// stored with "~" instead. flatten() also reads values saved nested by mistake.
const dbKey = (id) => id.replaceAll(".", "~");
function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = (prefix ? `${prefix}.` : "") + k.replaceAll("~", ".");
    if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

async function readFrom(where) {
  const [cfg, secrets] = await Promise.all([where("config"), where("secrets")]);
  const raw = (await cfg.findOne({ _id: "settings" })) || { values: {} };
  const plain = {};
  const broken = [];
  for (const s of await secrets.find({ _id: { $regex: "^setting:" } }).toArray()) {
    try {
      plain[s._id.slice(8)] = open(s.value);
    } catch {
      broken.push(s._id.slice(8));
    }
  }
  return { values: flatten(raw.values), secrets: plain, broken };
}

// The company's value for a shared field, else the app's own (a restored SkillStar Studio
// database still holds its AI keys there), else nothing.
async function readAll() {
  const [mine, company] = await Promise.all([readFrom(col), readFrom(companyCol)]);
  const values = { ...mine.values };
  const secrets = { ...mine.secrets };
  const broken = mine.broken.filter((id) => !byId.get(id)?.shared || company.secrets[id] === undefined);
  for (const f of SETTINGS_SCHEMA) {
    if (!f.shared) continue;
    const v = f.type === "secret" ? company.secrets[f.id] : company.values[f.id];
    if (v !== undefined && v !== "") (f.type === "secret" ? secrets : values)[f.id] = v;
    if (company.broken.includes(f.id)) broken.push(f.id);
  }
  return { values, secrets, broken };
}

// Imports .env values for settings the database doesn't have yet. Shared ones by their plain
// name (ANTHROPIC_API_KEY); an app's own ones carry the app's name (SKILLSTAR_META_APP_ID,
// DHIL_LUDO_META_APP_ID), so one app's accounts are never copied to another.
export async function importFromEnv() {
  const { values, secrets } = await readAll();
  const prefix = `${currentAppId().toUpperCase().replaceAll("-", "_")}_`;
  const patch = {};
  for (const field of SETTINGS_SCHEMA) {
    if (!field.env) continue;
    const have = field.type === "secret" ? secrets[field.id] : values[field.id];
    const fromEnv = env(field.shared ? field.env : prefix + field.env);
    if ((have === undefined || have === "") && fromEnv) patch[field.id] = fromEnv;
  }
  if (Object.keys(patch).length) await saveSettings(patch, { by: "import from .env" });
  return Object.keys(patch);
}

export async function refreshSettings({ maxAgeMs = 0 } = {}) {
  if (maxAgeMs && Date.now() - lastRefresh.value < maxAgeMs) return settings;
  const { values, secrets, broken } = await readAll();
  for (const field of SETTINGS_SCHEMA) {
    const raw = field.type === "secret" ? secrets[field.id] : values[field.id];
    setPath(settings, field.path, coerce(field, raw === undefined || raw === "" ? defaultOf(field) : raw));
  }
  settings.brokenSecrets = broken;
  lastRefresh.value = Date.now();
  return settings;
}

// patch: { fieldId: value }. Secrets: "" leaves them unchanged, null clears them.
export async function saveSettings(patch, { by = "owner" } = {}) {
  const set = { app: {}, company: {} };
  for (const [id, value] of Object.entries(patch || {})) {
    const field = byId.get(id);
    if (!field) throw new Error(`Unknown setting ${id}`);
    const secrets = await (field.shared ? companyCol : col)("secrets");
    if (field.type === "secret") {
      if (value === "" || value === undefined) continue;
      if (value === null) {
        await secrets.deleteOne({ _id: `setting:${id}` });
        // A copy left in the app's own database would come back as the fallback.
        if (field.shared) await (await col("secrets")).deleteOne({ _id: `setting:${id}` });
      }
      else await secrets.updateOne({ _id: `setting:${id}` }, { $set: { value: seal(String(value).trim()), updatedAt: new Date(), by } }, { upsert: true });
      continue;
    }
    if (field.type === "select" && value && !field.options.includes(value)) throw new Error(`${field.label}: choose one of ${field.options.join(", ")}`);
    set[field.shared ? "company" : "app"][`values.${dbKey(id)}`] = field.type === "bool" ? value === true || value === "true" : String(value ?? "").trim();
  }
  for (const [where, values] of [[col, set.app], [companyCol, set.company]]) {
    if (Object.keys(values).length) await (await where("config")).updateOne({ _id: "settings" }, { $set: { ...values, updatedAt: new Date(), by } }, { upsert: true });
  }
  return refreshSettings();
}

// For the Settings page: never sends a secret back, only whether it's set + last 4.
export async function settingsView() {
  const { values, secrets, broken } = await readAll();
  const features = profileOf(currentAppId()).features;
  const fields = SETTINGS_SCHEMA.filter((f) => !f.feature || features.includes(f.feature));
  return {
    schema: fields.map(({ path, env: _e, fromProfile: _p, ...f }) => ({ ...f, default: defaultOf(f) ?? "" })),
    values: Object.fromEntries(
      fields.map((f) => {
        if (f.type === "secret") {
          const s = secrets[f.id];
          return [f.id, { set: !!s, hint: s ? `…${s.slice(-4)}` : "", unreadable: broken.includes(f.id) }];
        }
        return [f.id, values[f.id] || (values[f.id] === false ? false : defaultOf(f) ?? "")];
      }),
    ),
  };
}

// ── Social sign-in tokens (encrypted) ──────────────────────────────────────
export async function readTokens() {
  const secrets = await col("secrets");
  const out = {};
  for (const s of await secrets.find({ _id: { $regex: "^token:" } }).toArray()) {
    try {
      out[s._id.slice(6)] = JSON.parse(open(s.value));
    } catch {
      // Unreadable (secret key changed): treated as not connected.
    }
  }
  return out;
}

export async function saveTokens(patch) {
  const secrets = await col("secrets");
  for (const [name, value] of Object.entries(patch)) {
    if (value === null) await secrets.deleteOne({ _id: `token:${name}` });
    else await secrets.updateOne({ _id: `token:${name}` }, { $set: { value: seal(JSON.stringify(value)), updatedAt: new Date() } }, { upsert: true });
  }
  return readTokens();
}

// Owner's request 2026-10-31: YouTube uploads go out public. The old default
// (private) was saved on the live host, so switch it once; a later choice sticks.
export async function makeYouTubePublicOnce() {
  if (!(await claimOnce("youtube-public"))) return false;
  if (settings.youtube.privacy === "public") return false;
  await saveSettings({ "yt.privacy": "public" }, { by: "owner request 2026-10-31" });
  return true;
}

/**
 * After moving one app's old Studio in: the settings every app shares (AI keys, storage, the MCP
 * token) go from that app's database to the company's, where the company has none yet.
 */
export async function shareSettings() {
  const [mine, company] = await Promise.all([readFrom(col), readFrom(companyCol)]);
  const patch = {};
  for (const f of SETTINGS_SCHEMA) {
    if (!f.shared) continue;
    const from = f.type === "secret" ? mine.secrets : mine.values;
    const has = f.type === "secret" ? company.secrets[f.id] : company.values[f.id];
    if ((has === undefined || has === "") && from[f.id] !== undefined && from[f.id] !== "") patch[f.id] = from[f.id];
  }
  if (Object.keys(patch).length) await saveSettings(patch, { by: "moved in" });
  return Object.keys(patch);
}

// Old .secrets/tokens.json (before MongoDB) moves in once.
export async function migrateLegacyTokens() {
  if (!existsSync(paths.legacyTokens) || !(await claimOnce("legacy-tokens"))) return false;
  try {
    await saveTokens(JSON.parse(readFileSync(paths.legacyTokens, "utf8")));
    return true;
  } catch {
    return false;
  }
}
