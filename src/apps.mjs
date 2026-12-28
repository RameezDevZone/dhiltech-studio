// The apps in the company database: loading them into the registry, adding one, editing its
// profile. A repo app (apps/<id>/app.json) keeps its file as the base and the owner's edits on top.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { forgetSettings, paths, relLibrary } from "./config.mjs";
import { companyCol } from "./db.mjs";
import { appIds, dropProfile, FEATURES, FONT_SETS, hasApp, profileOf, repoProfile, setProfile } from "./registry.mjs";
import { persist } from "./storage.mjs";
import { APP_ID, runInApp } from "./tenant.mjs";

const HEX = /^#[0-9a-f]{6}$/i;
const HTTPS = /^https?:\/\/[^\s]+$/i;
// What the profile page may change. Anything else in a request is refused, not ignored.
const EDITABLE = ["name", "description", "audience", "voice", "tagline", "promise", "site", "siteUrl", "landingPath", "supportEmail", "app", "colors", "moods", "defaultMood", "fontSet", "cta", "disclaimer", "hashtags", "facts", "screens", "copyRules", "features", "plan", "order", "archived", "kind"];

/** Reads the owner's apps and edits into memory. Called at start and at most every `maxAgeMs`. */
let loadedAt = 0;
export async function loadApps({ maxAgeMs = 0 } = {}) {
  if (maxAgeMs && Date.now() - loadedAt < maxAgeMs) return appIds();
  for (const doc of await (await companyCol("apps")).find({}).toArray()) {
    if (APP_ID.test(doc._id)) setProfile(doc._id, { ...(repoProfile(doc._id) || {}), ...(doc.profile || {}) });
  }
  loadedAt = Date.now();
  return appIds();
}

function clean(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!EDITABLE.includes(k)) throw new Error(`${k} can't be changed here`);
    out[k] = v;
  }
  if ("name" in out && !String(out.name || "").trim()) throw new Error("Give the app a name.");
  if (out.siteUrl) {
    out.siteUrl = String(out.siteUrl).trim().replace(/\/+$/, "");
    if (!HTTPS.test(out.siteUrl)) throw new Error("The website must start with https://");
  }
  for (const [k, v] of Object.entries(out.colors || {})) if (!HEX.test(v)) throw new Error(`Colour ${k} must look like #1a2b3c`);
  if (out.fontSet && !FONT_SETS[out.fontSet]) throw new Error(`Fonts: ${Object.keys(FONT_SETS).join(", ")}`);
  for (const f of out.features || []) if (!FEATURES[f]) throw new Error(`Unknown feature ${f}`);
  if (out.app?.playId && !/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(out.app.playId)) throw new Error("The Android package looks like com.company.app");
  if (out.app?.appStoreId && !/^\d{6,12}$/.test(out.app.appStoreId)) throw new Error("The App Store id is the number in the store address (id1234567890)");
  // A competitor's name or a blocked word shorter than 3 letters would match half the dictionary.
  for (const w of [...(out.copyRules?.competitors || []), ...(out.copyRules?.blocked || [])]) if (String(w).trim().length < 3) throw new Error(`“${w}” is too short to block`);
  return out;
}

export async function createApp({ id, ...input }) {
  const appId = String(id || input.name || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 31);
  if (!APP_ID.test(appId)) throw new Error("Give the app a name that starts with a letter.");
  if (hasApp(appId)) throw new Error(`There's already an app called ${appId}.`);
  const profile = clean(input);
  if (!profile.name) throw new Error("Give the app a name.");
  await (await companyCol("apps")).insertOne({ _id: appId, profile, createdAt: new Date() });
  setProfile(appId, profile);
  return profileOf(appId);
}

export async function updateApp(id, patch) {
  const old = profileOf(id);
  const set = clean(patch);
  const doc = await (await companyCol("apps")).findOne({ _id: id });
  const profile = { ...(doc?.profile || {}), ...set };
  await (await companyCol("apps")).updateOne({ _id: id }, { $set: { profile, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  setProfile(id, { ...(repoProfile(id) || {}), ...profile });
  // Settings that follow the profile (website, package name) are read again.
  if (old.siteUrl !== profileOf(id).siteUrl || old.app.playId !== profileOf(id).app.playId) forgetSettings(id);
  return profileOf(id);
}

/** Undo the owner's edits to a repo app: back to apps/<id>/app.json. */
export async function resetApp(id) {
  if (!repoProfile(id)) throw new Error("Only an app kept in the project has a starting profile to go back to.");
  await (await companyCol("apps")).deleteOne({ _id: id });
  setProfile(id, repoProfile(id));
  return profileOf(id);
}

const KINDS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const SNIFF = { png: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47, jpg: (b) => b[0] === 0xff && b[1] === 0xd8, webp: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" };

/** The app's logo, dark-background logo or icon (PNG, JPEG or WebP; SVG can carry scripts, so no). */
export function saveBrandImage(id, slot, buffer, type) {
  if (!["logo", "logo-dark", "icon"].includes(slot)) throw new Error("Upload a logo, a logo-dark or an icon.");
  const ext = KINDS[type];
  if (!ext || !SNIFF[ext](buffer)) throw new Error("Use a PNG, JPEG or WebP picture.");
  return runInApp(id, async () => {
    mkdirSync(paths.appBrand, { recursive: true });
    // One name whatever the type, so a new upload always replaces the old one (browsers sniff the type).
    const file = path.join(paths.appBrand, `${slot}.png`);
    writeFileSync(file, buffer);
    await persist(relLibrary(file));
    return { slot };
  });
}

export { appIds, dropProfile, profileOf };
