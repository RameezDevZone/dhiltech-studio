// Profile kit (socialPlan.PROFILE_KIT): the profile picture and the covers for every
// social account, at each platform's exact size, in library/renders/profile-kit-<date>/.
// The picture is the app icon (star + dot sit inside the circle crop); covers keep
// all words inside the platform's safe area. Words are drawn here like every template.
import path from "node:path";

import { brand, has, iconUrl } from "./brand.mjs";
import { paths, relLibrary } from "./config.mjs";
import { addAsset, listAssets } from "./library.mjs";
import { renderImage } from "./render.mjs";
import { PROFILE_KIT } from "./socialPlan.mjs";
import { decorations, esc, logo, page } from "./templates/parts.mjs";

// English only (owner's rule 2026-10-23: the audience is all of India).
const SKILLSTAR_LINE = "Olympiad, scholarship & entrance exam prep children love";
const SKILLSTAR_CHIPS = ["🧩 Olympiads", "🎓 Scholarship exams", "👧 Baba, the AI tutor", "🎒 LKG – Class 12"];

const line = () => (has("exams") ? SKILLSTAR_LINE : brand.promise.en);
const chips_ = () => (has("exams") ? SKILLSTAR_CHIPS : brand.hashtags.audience.slice(0, 3).map((t) => t.replace(/([a-z])([A-Z])/g, "$1 $2")));

function avatar(spec) {
  return page({
    width: spec.width,
    height: spec.height,
    body: `<img src="${iconUrl()}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`,
  });
}

// One cover layout scaled to the safe area: logo, tagline, one line,
// chips, the site. `offsetX` moves it right (LinkedIn's logo covers the bottom-left).
function cover(spec, { chips = true, showLogo = true, offsetX = 0 } = {}) {
  const { width: W, height: H, safe } = spec;
  const s = Math.min(safe.width / 1546, safe.height / 423); // designed at YouTube's safe area
  const x = Math.round((W - safe.width) / 2 + offsetX);
  const y = Math.round((H - safe.height) / 2);
  const body = `${decorations(W, H)}
<div style="position:absolute;left:${x}px;top:${y}px;width:${safe.width}px;height:${safe.height}px;display:flex;align-items:center;gap:${Math.round(44 * s)}px;z-index:5">
  ${showLogo ? `<div style="flex:none">${logo({ height: Math.round(92 * s) })}</div>` : ""}
  <div style="min-width:0">
    <div class="head" style="font-size:${Math.round(84 * s)}px;color:#fff">${esc(brand.tagline.en)}</div>
    <div style="font-size:${Math.round(38 * s)}px;font-weight:800;color:#fff;opacity:.95;margin-top:${Math.round(8 * s)}px">${esc(line())}</div>
    ${chips ? `<div style="display:flex;flex-wrap:wrap;gap:${Math.round(10 * s)}px;margin-top:${Math.round(18 * s)}px;font-size:${Math.round(26 * s)}px">${chips_().map((c) => `<div class="chip" style="color:#fff">${esc(c)}</div>`).join("")}</div>` : ""}
    <div class="head" style="font-size:${Math.round(32 * s)}px;color:#fff;margin-top:${Math.round(14 * s)}px">${esc(brand.site)}</div>
  </div>
</div>`;
  return page({ width: W, height: H, mood: brand.defaultMood, body });
}

const RENDER = {
  avatar,
  "youtube-banner": (spec) => cover(spec),
  "facebook-cover": (spec) => cover(spec),
  "linkedin-cover": (spec) => cover({ ...spec, safe: { width: spec.safe.width, height: spec.safe.height } }, { chips: false, showLogo: false, offsetX: 90 }),
};

export const kitHtml = (spec) => RENDER[spec.id](spec);

export async function makeProfileKit({ outDir } = {}) {
  const dir = outDir || path.join(paths.renders, `profile-kit-${new Date().toISOString().slice(0, 10)}`);
  const files = [];
  for (const spec of PROFILE_KIT) {
    const out = path.join(dir, `${spec.id}.png`);
    const res = await renderImage(kitHtml(spec), { width: spec.width, height: spec.height, out });
    const id = relLibrary(out);
    await addAsset(id, { source: "render", scene: path.basename(dir), title: spec.label, extra: { profileKit: spec.id } });
    files.push({ id, kit: spec.id, label: spec.label, width: spec.width, height: spec.height, use: spec.use, missingImages: res.missingImages });
  }
  return { dir: relLibrary(dir), files };
}

// The newest kit's files (for the Plan tab and the checklist).
export async function latestProfileKit() {
  const kit = (await listAssets({ source: "render", scene: "profile-kit-", limit: 200 })).filter((a) => a.extra?.profileKit);
  const scene = kit[0]?.scene; // newest first
  return scene ? kit.filter((a) => a.scene === scene).map((a) => ({ id: a.id, kit: a.extra.profileKit, label: a.title })) : [];
}
