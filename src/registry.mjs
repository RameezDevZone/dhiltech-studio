// The apps this Studio markets. An app is one profile: who it's for, how it looks, where it
// lives in the stores, what may be said about it and what its week of posts looks like.
//  - apps/<id>/app.json: apps kept in this repo (with their artwork and any special modules);
//  - the `apps` collection in the company database: apps added on the All apps page, and
//    the owner's edits to a repo app (src/apps.mjs loads them here).
// Reads are synchronous (templates and rules need the brand mid-render), so the profiles are
// kept in memory. This file imports nothing from the Studio but tenant.mjs: config.mjs needs it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { APP_ID } from "./tenant.mjs";

export const APPS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "apps");

// What an app can switch on. Tabs, endpoints, templates and daily jobs follow these.
export const FEATURES = {
  exams: "Exam catalog, exam posters and the not-affiliated line (SkillStar)",
  content: "Blog, guides, digest and challenges written into the product through its API (SkillStar)",
  family: "Family photos and cartoons with recorded consent",
  heritage: "The painted heritage poster look (DHIL Ludo)",
};

const FONTS = {
  friendly: { head: '"Fredoka", "Baloo Chettan 2", sans-serif', body: '"Nunito", "Noto Sans Malayalam", sans-serif', label: "Friendly (Fredoka + Nunito)" },
  heritage: { head: '"Rozha One", "Baloo Chettan 2", Georgia, serif', body: '"Nunito", "Noto Sans Malayalam", sans-serif', label: "Heritage (Rozha One + Nunito)" },
  clean: { head: '"Nunito", "Noto Sans Malayalam", sans-serif', body: '"Nunito", "Noto Sans Malayalam", sans-serif', label: "Clean (Nunito)" },
};
export const FONT_SETS = Object.fromEntries(Object.entries(FONTS).map(([k, v]) => [k, v.label]));

const COLOURS = { orange: "#FFB85A", coral: "#FF6068", flame: "#FF8F5E", ink: "#1F2937", cream: "#FFF7EC", indigo: "#6366F1", amber: "#F59E0B", pink: "#EC4899", mint: "#34D399", sky: "#38BDF8" };
const HEX = /^#[0-9a-f]{6}$/i;

/** Backgrounds for an app that only gave us two colours. */
export function moodsFrom(primary, accent) {
  const p = HEX.test(primary || "") ? primary : "#4F46E5";
  const a = HEX.test(accent || "") ? accent : "#F59E0B";
  return {
    brand: { bg: `linear-gradient(135deg,${p} 0%,${a} 130%)`, ink: "#FFFFFF", card: "#FFFFFF", accent: "#1F2937" },
    deep: { bg: `linear-gradient(150deg,#0F172A 0%,${p} 120%)`, ink: "#FFFFFF", card: "#FFFFFF", accent: a },
    light: { bg: "linear-gradient(160deg,#FFFFFF 0%,#EEF2FF 100%)", ink: "#1F2937", card: "#FFFFFF", accent: p },
    warm: { bg: `linear-gradient(150deg,${a} 0%,#FFF7EC 140%)`, ink: "#1F2937", card: "#FFFFFF", accent: p },
  };
}

const list = (v) => (Array.isArray(v) ? v : []);
const both = (v, fallback = "") => (typeof v === "string" ? { en: v } : v && typeof v === "object" && !Array.isArray(v) ? v : { en: fallback });

/** A stored profile with everything the code reads filled in. */
export function complete(p) {
  const host = String(p.siteUrl || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const app = { name: p.name, playId: "", playUrl: "", appStoreId: "", appStoreUrl: "", country: "in", ...(p.app || {}) };
  if (app.playId && !app.playUrl) app.playUrl = `https://play.google.com/store/apps/details?id=${app.playId}`;
  if (app.appStoreId && !app.appStoreUrl) app.appStoreUrl = `https://apps.apple.com/${app.country || "us"}/app/id${app.appStoreId}`;
  const colors = { ...COLOURS, ...(p.colors || {}) };
  const site = p.site || host;
  const moods = p.moods && Object.keys(p.moods).length ? p.moods : moodsFrom(p.colors?.primary, p.colors?.accent);
  return {
    ...p,
    kind: p.kind || "app",
    description: p.description || "",
    audience: p.audience || "People who would enjoy or need this app",
    voice: p.voice || "Warm, clear and honest. Short sentences.",
    tagline: both(p.tagline, p.name),
    promise: both(p.promise, p.description || p.name),
    site,
    siteUrl: p.siteUrl || "",
    landingPath: p.landingPath || "/",
    supportEmail: p.supportEmail || "",
    app,
    colors,
    moods,
    defaultMood: moods[p.defaultMood] ? p.defaultMood : Object.keys(moods)[0],
    fontSet: FONTS[p.fontSet] ? p.fontSet : "clean",
    fonts: FONTS[p.fontSet] || FONTS.clean,
    cta: both(p.cta, app.playId || app.appStoreId ? "Get the app" : site ? `Visit ${site}` : "Try it today"),
    disclaimer: both(p.disclaimer, ""),
    examDisclaimer: both(p.examDisclaimer, ""),
    aiLabel: both(p.aiLabel, "AI-generated presenter"),
    hashtags: { brand: String(p.hashtags?.brand || p.name || "").replace(/[^\p{L}\p{N}]/gu, ""), audience: list(p.hashtags?.audience) },
    facts: list(p.facts),
    screens: list(p.screens),
    copyRules: { sets: list(p.copyRules?.sets), competitors: list(p.copyRules?.competitors), blocked: list(p.copyRules?.blocked) },
    features: list(p.features).filter((f) => FEATURES[f]),
    settings: p.settings || {},
    plan: { pillars: list(p.plan?.pillars), week: list(p.plan?.week), themes: p.plan?.themes || {}, goal: p.plan?.goal || "" },
    aso: p.aso || {},
    presets: list(p.presets),
    art: list(p.art),
  };
}

const repoApps = new Map(); // id → app.json as written
const apps = new Map(); // id → complete profile (repo + the owner's edits)

for (const id of existsSync(APPS_DIR) ? readdirSync(APPS_DIR) : []) {
  const file = path.join(APPS_DIR, id, "app.json");
  if (!APP_ID.test(id) || !existsSync(file)) continue;
  repoApps.set(id, { ...JSON.parse(readFileSync(file, "utf8")), id });
  apps.set(id, complete(repoApps.get(id)));
}

export const repoProfile = (id) => repoApps.get(id) || null;
export const setProfile = (id, raw) => apps.set(id, complete({ ...raw, id }));
export const dropProfile = (id) => apps.delete(id);
export const hasApp = (id) => apps.has(id);

export function profileOf(id) {
  const p = apps.get(id);
  if (!p) throw new Error(`No app called ${id}. Apps: ${[...apps.keys()].join(", ") || "none yet"}.`);
  return p;
}

export const appIds = () => [...apps.values()].filter((p) => !p.archived).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name)).map((p) => p.id);
