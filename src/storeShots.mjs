// Store pictures: real app screens with a caption, in each store's exact size. The words follow the
// stores' picture rules (no ranking or price words, no "Install now"); the screens are never drawn.
import path from "node:path";

import { artUrl, brand, moodNames, moodOf, pick } from "./brand.mjs";
import { paths, relLibrary } from "./config.mjs";
import { col } from "./db.mjs";
import { addAsset, resolveAsset } from "./library.mjs";
import { renderImage } from "./render.mjs";
import { checkCopy } from "./rules.mjs";
import { persist } from "./storage.mjs";
import { device, esc, fitZone, logo, page } from "./templates/parts.mjs";

export const SHOT_SIZES = {
  "play-phone": { label: "Google Play phone", width: 1080, height: 1920, max: 8, min: 2 },
  "play-tablet": { label: "Google Play tablet", width: 1440, height: 2560, max: 8, min: 1 },
  "iphone-63": { label: "iPhone 6.3″", width: 1206, height: 2622, max: 10, min: 1 },
  "iphone-69": { label: "iPhone 6.9″", width: 1320, height: 2868, max: 10, min: 1 },
  "ipad-13": { label: "iPad 13″", width: 2064, height: 2752, max: 10, min: 1 },
  "feature": { label: "Google Play feature graphic", width: 1024, height: 500, max: 1, min: 1 },
};
export const SHOT_LAYOUTS = { top: "Words on top", bottom: "Words at the bottom", tilt: "Tilted phone" };

const BANNED = /(?:#\s?1\b|\b(?:best|top|free|no\.?\s?1|sale|discount|award|new!|install now|download now|get it now|play now|million)\b)/i;

export async function shotProblems(shots) {
  const bad = [];
  for (const [i, s] of shots.entries()) {
    const text = [s.headline, s.sub].filter(Boolean).join(" ");
    const m = BANNED.exec(text);
    if (m) bad.push(`Picture ${i + 1}: “${m[0]}” isn't allowed on store pictures.`);
    const r = await checkCopy({ texts: [text] });
    for (const e of r.errors) bad.push(`Picture ${i + 1}: ${e.message}${e.match ? ` (“${e.match}”)` : ""}`);
  }
  return [...new Set(bad)];
}

function shotHtml(s, size) {
  const { width: W, height: H } = SHOT_SIZES[size];
  const lang = s.lang || "en";
  const t = (v) => esc(pick(v, lang));
  const mood = moodOf(s.mood);
  const art = s.art ? artUrl(s.art) : null;
  const back = art ? `<img src="${esc(art)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.28">` : "";
  const big = (font, sub) => `<div style="text-align:${size === "feature" ? "left" : "center"};margin:auto 0;color:${mood.ink}"><div class="head" style="font-size:1em;text-wrap:balance">${t(s.headline)}</div>${s.sub ? `<div class="sub" style="font-size:${sub}em;margin-top:.45em;text-wrap:balance">${t(s.sub)}</div>` : ""}</div>`;
  if (size === "feature") {
    const phone = s.screen ? `<div style="position:absolute;right:90px;top:52px;width:250px;transform:rotate(5deg)">${device(s.screen, { frame: "phone" })}</div>` : "";
    return page({ width: W, height: H, mood: s.mood, body: `${back}<div style="position:absolute;left:52px;top:44px;z-index:5">${logo({ height: 46 })}</div>${phone}${fitZone({ x: 52, y: 130, w: s.screen ? 560 : 900, h: 320 }, 74, big(74, 0.4))}` });
  }
  const unit = W / 1080;
  const top = s.layout !== "bottom";
  const textH = Math.round(H * 0.22);
  const box = { x: Math.round(70 * unit), y: top ? Math.round(H * 0.045) : H - textH - Math.round(H * 0.045), w: W - Math.round(140 * unit), h: textH };
  const tablet = ["ipad-13", "play-tablet"].includes(size) && s.screen?.device === "tablet";
  // As wide as fits under the words; the phone may run off the edge, the way store pictures usually do.
  const w = Math.round(W * (tablet ? 0.84 : size === "ipad-13" ? 0.5 : 0.76));
  const x = Math.round((W - w) / 2);
  const pos = top ? `top:${Math.round(H * 0.29)}px` : `bottom:${Math.round(H * 0.29)}px`;
  const tilt = s.layout === "tilt" ? "transform:rotate(-6deg);transform-origin:50% 40%;" : "";
  return page({ width: W, height: H, mood: s.mood, css: `.phone,.tablet{zoom:1}`, body: `${back}${s.screen ? `<div style="position:absolute;left:${x}px;${pos};width:${w}px;${tilt}">${device(s.screen, { frame: tablet ? "tablet" : "phone" })}</div>` : ""}${fitZone(box, Math.round((size === "ipad-13" ? 78 : 92) * unit), big(92, 0.46))}` });
}

/** Job: every picture in every chosen size, PNG + JPEG (both stores take JPEG). */
export async function renderShots({ shots, sizes = ["play-phone"], locale = "en-US", log = () => {} }) {
  const list = (Array.isArray(shots) ? shots : []).filter((s) => String(s?.headline || "").trim());
  if (!list.length) throw new Error("Write a caption for at least one picture.");
  for (const z of sizes) if (!SHOT_SIZES[z]) throw new Error(`Sizes: ${Object.keys(SHOT_SIZES).join(", ")}`);
  const bad = await shotProblems(list);
  if (bad.length) throw new Error(bad.join(" "));
  const dir = path.join(paths.renders, `store-${new Date().toISOString().slice(0, 10)}-${Date.now().toString(36).slice(-4)}`);
  const files = [];
  for (const size of sizes) {
    const z = SHOT_SIZES[size];
    for (const [i, s] of list.slice(0, z.max).entries()) {
      const screen = s.screen ? await resolveAsset(s.screen) : null;
      if (screen?.isVideo) throw new Error(`Picture ${i + 1}: pick a still screen, not a recording.`);
      const out = path.join(dir, size, `${String(i + 1).padStart(2, "0")}.png`);
      const r = await renderImage(shotHtml({ ...s, screen }, size), { width: z.width, height: z.height, out, jpeg: true });
      await addAsset(relLibrary(out), { source: "render", scene: "store-pictures", title: `${z.label} ${i + 1}: ${pick(s.headline, "en")}`, extra: { store: size, locale, width: z.width, height: z.height } });
      await persist(relLibrary(r.jpegOut));
      files.push({ id: relLibrary(out), jpeg: relLibrary(r.jpegOut), size, n: i + 1, missing: r.missingImages });
      log(`✓ ${z.label} ${i + 1}`);
    }
  }
  const set = { _id: `ss-${Date.now().toString(36)}`, at: new Date(), locale, sizes, shots: list.map(({ headline, sub, screen, mood, art, layout }) => ({ headline, sub, screen, mood, art, layout })), files };
  await (await col("aso_shots")).insertOne(set);
  return { id: set._id, files };
}
export const listShotSets = async () => (await (await col("aso_shots")).find({}).sort({ at: -1 }).limit(8).toArray()).map(({ _id, ...s }) => ({ id: _id, ...s }));
export const shotOptions = () => ({ sizes: SHOT_SIZES, layouts: SHOT_LAYOUTS, moods: moodNames(), art: brand.art.map((a) => ({ id: a.id, label: a.label })) });
