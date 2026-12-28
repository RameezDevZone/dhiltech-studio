// Building blocks for poster and video templates: page shell, device frames,
// logo, CTA, labels. Pure functions returning HTML strings.
import { existsSync } from "node:fs";

import { appStoreBadgeFile, appStoreBadgeUrl, brand, escapeHtml, fontBody, fontFaceCss, fontHead, iconUrl, logoUrl, moodOf, playBadgeUrl } from "../brand.mjs";
import { FIT_SCRIPT } from "../render.mjs";

export const esc = escapeHtml;

export function page({ width, height, mood, css = "", body, script = "" }) {
  const m = moodOf(mood);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaceCss()}
:root { --ink: ${m.ink}; --card: ${m.card}; --accent: ${m.accent}; --cream: ${brand.colors.cream};
  --orange: ${brand.colors.orange}; --coral: ${brand.colors.coral}; --brown: ${brand.colors.ink}; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
body { background: ${m.bg}; color: var(--ink); font-family: ${fontBody()}; position: relative;
  -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
.head { font-family: ${fontHead()}; font-weight: 700; line-height: 1.08; letter-spacing: -0.01em; }
.ml { line-height: 1.32; letter-spacing: 0; }
.sub { font-weight: 700; opacity: .92; line-height: 1.3; }
.fz > * { flex-shrink: 0; }
.deco { position: absolute; border-radius: 50%; background: rgba(255,255,255,.14); pointer-events: none; }
.chip { display: inline-flex; align-items: center; gap: .4em; border-radius: 999px; font-weight: 800;
  background: rgba(255,255,255,.22); padding: .35em .9em; }
.logo { display: flex; align-items: center; }
.logo-pill { background: #fff; border-radius: 999px; padding: 10px 22px; box-shadow: 0 8px 24px rgba(0,0,0,.12); display:flex; align-items:center; }
.cta { display: inline-flex; align-items: center; gap: .45em; background: var(--brown); color: #fff; font-weight: 900;
  border-radius: 999px; padding: .5em 1.1em; box-shadow: 0 10px 26px rgba(0,0,0,.18); font-family: ${fontHead()}; }
.disclaimer { font-size: 15px; opacity: .78; line-height: 1.3; font-weight: 600; }
.ai-label { position: absolute; z-index: 50; background: rgba(0,0,0,.72); color: #fff; font-weight: 800; font-size: 22px;
  border-radius: 12px; padding: 8px 14px; font-family: ${fontBody()}; }
/* Device frames */
.phone { position: relative; background: #111; border-radius: 9% / 4.3%; padding: 3.2%; box-shadow: 0 30px 70px rgba(0,0,0,.35), inset 0 0 0 3px #2a2a2a; }
.phone .screen { position: relative; width: 100%; aspect-ratio: 9 / 19.5; border-radius: 7% / 3.3%; overflow: hidden; background: #fff; }
.phone .screen img, .phone .screen video { width: 100%; height: 100%; object-fit: cover; object-position: top center; display: block; }
.phone .island { position: absolute; top: 4.6%; left: 50%; transform: translateX(-50%); width: 30%; height: 2.6%; background: #111; border-radius: 999px; z-index: 3; }
.tablet { position: relative; background: #151515; border-radius: 4.5%; padding: 3%; box-shadow: 0 30px 70px rgba(0,0,0,.33); }
.tablet .screen { width: 100%; aspect-ratio: 3 / 4; border-radius: 2.5%; overflow: hidden; background: #fff; }
.tablet .screen img, .tablet .screen video { width: 100%; height: 100%; object-fit: cover; object-position: top center; display:block; }
.browser { position: relative; background: #fff; border-radius: 18px; overflow: hidden; box-shadow: 0 30px 70px rgba(0,0,0,.33); }
.browser .bar { height: 38px; background: #F1EDE7; display: flex; align-items: center; gap: 8px; padding: 0 16px; }
.browser .bar i { width: 12px; height: 12px; border-radius: 50%; background: #F87171; display: block; }
.browser .bar i:nth-child(2) { background: #FBBF24; } .browser .bar i:nth-child(3) { background: #34D399; }
.browser .bar span { margin-left: 14px; background: #fff; border-radius: 8px; padding: 4px 14px; font-size: 14px; color: #6b5b4e; font-weight: 700; }
.browser .screen { width: 100%; aspect-ratio: 16 / 10; overflow: hidden; }
.browser .screen img, .browser .screen video { width: 100%; height: 100%; object-fit: cover; object-position: top center; display:block; }
${css}
</style><script>${FIT_SCRIPT}</script></head><body>${body}<script>${script}</script></body></html>`;
}

// Which frame suits a screenshot: native app + web phone shots → phone, tablet → tablet, desktop → browser.
export function frameFor(asset) {
  if (!asset) return "none";
  if (asset.device === "desktop") return "browser";
  if (asset.device === "tablet") return "tablet";
  return "phone";
}

export function device(asset, { style = "", frame } = {}) {
  if (!asset?.url) return "";
  const kind = frame || frameFor(asset);
  const media = asset.isVideo
    ? `<video src="${esc(asset.url)}" muted playsinline preload="auto"></video>`
    : `<img src="${esc(asset.url)}" alt="">`;
  if (kind === "browser") {
    return `<div class="browser" style="${style}"><div class="bar"><i></i><i></i><i></i><span>${esc(brand.site)}</span></div><div class="screen">${media}</div></div>`;
  }
  if (kind === "tablet") return `<div class="tablet" style="${style}"><div class="screen">${media}</div></div>`;
  if (kind === "none") return `<div style="${style};border-radius:24px;overflow:hidden">${media}</div>`;
  return `<div class="phone" style="${style}"><div class="screen">${media}</div></div>`;
}

export function logo({ height = 56, pill = true, dark = false } = {}) {
  const src = logoUrl(dark);
  // An app without a wordmark: its icon with the name in the heading font.
  const img = src
    ? `<img src="${src}" style="height:${height}px;display:block" alt="${esc(brand.name)}">`
    : `<img src="${iconUrl()}" style="height:${height}px;width:${height}px;border-radius:22%;display:block" alt=""><span class="head" style="font-size:${Math.round(height * 0.6)}px;margin-left:${Math.round(height * 0.25)}px;white-space:nowrap;color:${pill || !dark ? brand.colors.ink : "#fff"}">${esc(brand.name)}</span>`;
  return pill ? `<div class="logo logo-pill">${img}</div>` : `<div class="logo">${img}</div>`;
}

export function appIcon(size = 72) {
  return `<img src="${iconUrl()}" style="width:${size}px;height:${size}px;border-radius:22%;display:block;box-shadow:0 8px 20px rgba(0,0,0,.18)" alt="">`;
}

export function cta(text, size = 34) {
  return `<div class="cta" style="font-size:${size}px">${esc(text)} <span>→</span></div>`;
}

// Google's badge, never redrawn or recoloured (their brand rules). 564×168 source.
export function playBadge(height = 72) {
  if (!brand.app.playUrl) return "";
  return `<img class="play-badge" src="${playBadgeUrl()}" style="height:${Math.round(height)}px;width:auto;display:block;flex-shrink:0;filter:drop-shadow(0 8px 18px rgba(0,0,0,.22))" alt="Get it on Google Play">`;
}

// Apple's badge, never redrawn or recoloured (their marketing guidelines). 120×40 source,
// same height as Google's so the pair sits level. Skipped if the file isn't there yet.
export function appStoreBadge(height = 72) {
  if (!brand.app.appStoreUrl || !existsSync(appStoreBadgeFile())) return "";
  return `<img class="app-store-badge" src="${appStoreBadgeUrl()}" style="height:${Math.round(height)}px;width:auto;display:block;flex-shrink:0;filter:drop-shadow(0 8px 18px rgba(0,0,0,.22))" alt="Download on the App Store">`;
}

// The call to action with both store badges beside it (or under it when `stack`).
export function ctaRow(text, size = 34, { stack = false, align = "flex-start" } = {}) {
  // The pill is about 2.1 × its font size tall; the badges match it.
  const h = size * 2.1;
  const gap = Math.round(size * 0.5);
  return `<div style="display:flex;${stack ? "flex-direction:column;" : "flex-wrap:wrap;"}align-items:center;justify-content:${align};gap:${gap}px">${cta(text, size)}<div style="display:flex;align-items:center;gap:${Math.round(size * 0.35)}px">${playBadge(h)}${appStoreBadge(h)}</div></div>`;
}

export function decorations(width, height) {
  const s = Math.min(width, height);
  return `<div class="deco" style="width:${s * 0.55}px;height:${s * 0.55}px;right:-${s * 0.16}px;top:-${s * 0.16}px"></div>
<div class="deco" style="width:${s * 0.32}px;height:${s * 0.32}px;left:-${s * 0.1}px;bottom:${s * 0.08}px;opacity:.7"></div>
<div class="deco" style="width:${s * 0.08}px;height:${s * 0.08}px;left:${s * 0.42}px;top:${s * 0.06}px;opacity:.9"></div>`;
}

// Text block in the chosen language. For "both", Malayalam leads and English sits
// under it. Sizes inside are in em, so [data-fit] shrinks both lines together.
export function textLines(field, lang, { cls = "head", size = 72, subSize, fit = true, min = 26, style = "", em = false } = {}) {
  if (!field) return "";
  const both = lang === "both" && typeof field === "object" && field.ml && field.en;
  const main = typeof field === "string" ? field : lang === "ml" || both ? field.ml || field.en : field.en || field.ml;
  const isMl = /[\u0D00-\u0D7F]/.test(main || "");
  const fitAttr = fit && !em ? `data-fit data-fit-min="${min}"` : "";
  const second = subSize ? subSize / size : cls === "head" ? 0.42 : 0.74;
  return `<div ${fitAttr} style="font-size:${size}${em ? "em" : "px"};${style}"><div class="${cls}${isMl ? " ml" : ""}" style="font-size:${isMl ? 0.86 : 1}em">${esc(main)}</div>${
    both ? `<div class="sub" style="font-size:${second}em;margin-top:.35em">${esc(field.en)}</div>` : ""
  }</div>`;
}

export function aiLabel(lang, pos = "top:28px;left:28px") {
  const text = lang === "ml" ? brand.aiLabel.ml : lang === "both" ? `${brand.aiLabel.ml} · ${brand.aiLabel.en}` : brand.aiLabel.en;
  return `<div class="ai-label" style="${pos}">🤖 ${esc(text)}</div>`;
}

export function disclaimer(lang, style = "") {
  const text = lang === "ml" ? brand.examDisclaimer.ml : lang === "both" ? brand.examDisclaimer.en : brand.examDisclaimer.en;
  return `<div class="disclaimer" style="${style}">${esc(text)}</div>`;
}

export const BABA_SVG = `<svg viewBox="0 0 100 100" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><defs>
<radialGradient id="bbg" cx="50%" cy="40%" r="65%"><stop offset="0%" stop-color="#FFF1F6"/><stop offset="100%" stop-color="#FFC9DD"/></radialGradient>
<radialGradient id="bface" cx="45%" cy="40%" r="60%"><stop offset="0%" stop-color="#FFE9D6"/><stop offset="100%" stop-color="#F9CFA9"/></radialGradient></defs>
<circle cx="50" cy="50" r="50" fill="url(#bbg)"/><circle cx="20" cy="46" r="11" fill="#6B3F2A"/><circle cx="80" cy="46" r="11" fill="#6B3F2A"/>
<circle cx="27" cy="44" r="3.2" fill="#FF7FB0"/><circle cx="73" cy="44" r="3.2" fill="#FF7FB0"/>
<ellipse cx="50" cy="44" rx="30" ry="27" fill="#6B3F2A"/><ellipse cx="50" cy="58" rx="26" ry="25" fill="url(#bface)"/>
<path d="M24 50 Q30 26 50 25 Q70 26 76 50 Q66 38 54 40 Q56 34 50 32 Q46 38 34 40 Q28 44 24 50 Z" fill="#6B3F2A"/>
<path d="M60 24 L50 17 L51 31 Z" fill="#FF5C9A"/><path d="M62 24 L73 16 L72 31 Z" fill="#FF5C9A"/><circle cx="61" cy="24" r="4" fill="#FF8DBA"/>
<ellipse cx="40" cy="58" rx="4.6" ry="5.6" fill="#2E1E18"/><ellipse cx="60" cy="58" rx="4.6" ry="5.6" fill="#2E1E18"/>
<circle cx="41.6" cy="56" r="1.7" fill="#fff"/><circle cx="61.6" cy="56" r="1.7" fill="#fff"/>
<path d="M34.5 51.5 Q38 49.5 41.5 51" stroke="#6B3F2A" stroke-width="1.3" fill="none" stroke-linecap="round"/>
<path d="M58.5 51 Q62 49.5 65.5 51.5" stroke="#6B3F2A" stroke-width="1.3" fill="none" stroke-linecap="round"/>
<ellipse cx="32" cy="67" rx="5" ry="3.4" fill="#FF8FB1" opacity=".55"/><ellipse cx="68" cy="67" rx="5" ry="3.4" fill="#FF8FB1" opacity=".55"/>
<path d="M43.5 70 Q50 76 56.5 70" stroke="#C2566F" stroke-width="2.2" fill="#F48AA3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// A text area whose contents are sized in em: the fitter shrinks the whole block
// together, so a long Malayalam headline never pushes the rest out or gets clipped.
export function fitZone(box, size, inner, { min } = {}) {
  return `<div class="fz" data-fit data-fit-min="${min || Math.round(size * 0.35)}" data-fit-tol="0.02" style="position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;font-size:${size}px;overflow:hidden;display:flex;flex-direction:column;z-index:6">${inner}</div>`;
}

// A family member on a poster/video. Transparent cartoons stand as cut-outs; photos
// (and cartoons with a background) sit in a round white-rimmed frame, centred on
// the face focus point the owner clicked.
export function personHtml(p, { size = 300, cutoutHeight, label = false, cls = "", style = "" } = {}) {
  if (!p?.url) return "";
  const name = label ? `<div class="chip" style="position:absolute;left:50%;bottom:-.2em;transform:translateX(-50%);background:var(--card);color:var(--brown);font-size:${Math.max(18, Math.round(size * 0.1))}px;white-space:nowrap;box-shadow:0 6px 16px rgba(0,0,0,.15)">${esc(p.name)}</div>` : "";
  if (p.transparent) {
    const h = cutoutHeight || Math.round(size * 1.5);
    return `<div class="person ${cls}" style="position:relative;height:${h}px;${style}"><img src="${esc(p.url)}" alt="" style="height:100%;display:block;filter:drop-shadow(0 18px 24px rgba(0,0,0,.28))">${name}</div>`;
  }
  return `<div class="person ${cls}" style="position:relative;width:${size}px;height:${size}px;${style}"><div style="width:100%;height:100%;border-radius:50%;overflow:hidden;border:${Math.round(size * 0.035)}px solid #fff;box-shadow:0 16px 34px rgba(0,0,0,.28);background:#fff"><img src="${esc(p.url)}" alt="" style="width:100%;height:100%;object-fit:cover;object-position:${p.focus?.x ?? 50}% ${p.focus?.y ?? 35}%;display:block"></div>${name}</div>`;
}
