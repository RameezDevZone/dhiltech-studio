// The current app's brand for posters and videos: its profile, logo, icon and fonts.
// Store badges, fonts and music in brand/ are shared; an app's own artwork is in
// apps/<id>/brand/ or uploaded on the All apps page (library/<id>/brand/).
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { paths, shared } from "./config.mjs";
import { profileOf } from "./registry.mjs";
import { appProxy, currentAppId } from "./tenant.mjs";

// The current app's profile (registry.mjs): name, colours, moods, store links, facts, plan.
export const brand = appProxy(() => profileOf(currentAppId()));

/** Is a feature on for the current app (registry.FEATURES)? */
export const has = (feature) => brand.features.includes(feature);

/** This app's background colours; the first one when the asked-for one isn't this app's. */
export const moodNames = () => Object.keys(brand.moods);
export const moodOf = (name) => brand.moods[name] || brand.moods[brand.defaultMood];

export const FORMATS = {
  square: { width: 1080, height: 1080, label: "Square 1:1 (feed)" },
  portrait: { width: 1080, height: 1350, label: "Portrait 4:5 (Instagram/Facebook feed)" },
  story: { width: 1080, height: 1920, label: "Story / Reel / Status 9:16" },
  landscape: { width: 1200, height: 630, label: "Landscape 1.91:1 (LinkedIn/Facebook link)" },
  thumb: { width: 1280, height: 720, label: "YouTube thumbnail 16:9" },
};

export const VIDEO_FORMATS = {
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "16:9": { width: 1920, height: 1080 },
};

const fontUrl = (file) => pathToFileURL(path.join(shared.fonts, file)).href;

export function fontFaceCss() {
  return `
@font-face { font-family: "Fredoka"; src: url("${fontUrl("Fredoka.ttf")}"); font-weight: 300 700; }
@font-face { font-family: "Nunito"; src: url("${fontUrl("Nunito.ttf")}"); font-weight: 200 1000; }
@font-face { font-family: "Baloo Chettan 2"; src: url("${fontUrl("BalooChettan2.ttf")}"); font-weight: 400 800; }
@font-face { font-family: "Noto Sans Malayalam"; src: url("${fontUrl("NotoSansMalayalam.ttf")}"); font-weight: 100 900; }
@font-face { font-family: "Rozha One"; src: url("${fontUrl("RozhaOne.ttf")}"); font-weight: 400 700; }
`;
}

export const fontHead = () => brand.fonts.head;
export const fontBody = () => brand.fonts.body;

export function assetUrl(file) {
  return pathToFileURL(file).href;
}

/** An app picture: the owner's upload first, then the one in the project, else null. */
export function brandFile(slot) {
  for (const dir of [paths.appBrand, path.join(paths.appHome, "brand")]) {
    const file = path.join(dir, `${slot}.png`);
    if (existsSync(file)) return file;
  }
  return null;
}

// Until an app has pictures: its first letter on its colours, and its name as the logo.
const svgUrl = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const letterIcon = () =>
  svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${brand.colors.primary || brand.colors.indigo}"/><text x="256" y="350" font-family="Arial, sans-serif" font-size="280" font-weight="700" text-anchor="middle" fill="#fff">${escapeHtml([...brand.name][0].toUpperCase())}</text></svg>`);

/** The logo file, or null: parts.logo() then draws the icon with the name beside it. */
export const logoUrl = (dark = false) => {
  const file = (dark && brandFile("logo-dark")) || brandFile("logo");
  return file && assetUrl(file);
};
export const iconUrl = () => {
  const file = brandFile("icon");
  return file ? assetUrl(file) : letterIcon();
};
export const artUrl = (id) => {
  const a = brand.art.find((x) => x.id === id);
  return a ? assetUrl(path.join(paths.appHome, a.file)) : null;
};
// Google's own "Get it on Google Play" badge (transparent border trimmed, otherwise as Google ships it).
export const playBadgeUrl = () => assetUrl(path.join(shared.brand, "google-play-badge.png"));
// Apple's own "Download on the App Store" badge (brand/app-store-badge.svg, as Apple ships it).
export const appStoreBadgeFile = () => path.join(shared.brand, "app-store-badge.svg");
export const appStoreBadgeUrl = () => assetUrl(appStoreBadgeFile());

// A text field may be a plain string or { en, ml }. `lang` is en | ml | both.
export function pick(field, lang) {
  if (field == null) return "";
  if (typeof field === "string") return field;
  if (lang === "ml") return field.ml || field.en || "";
  return field.en || field.ml || "";
}

// For "both": Malayalam first, English under it.
export function pickPair(field, lang) {
  if (field == null) return { main: "", sub: "" };
  if (typeof field === "string") return { main: field, sub: "" };
  if (lang === "both") return { main: field.ml || field.en || "", sub: field.ml && field.en ? field.en : "" };
  return { main: pick(field, lang), sub: "" };
}

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const isMalayalam = (s) => /[ഀ-ൿ]/.test(String(s || ""));
