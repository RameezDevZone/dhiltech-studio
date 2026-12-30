// The heritage poster: DHIL Ludo's Social Studio look (a gilded frame, a star lattice, a framed
// painting, words in the display font), drawn as HTML so every app tool can use it: ✨ Correct,
// the AI poster maker, all formats. Words shrink together until they fit.
import { artUrl, brand, FORMATS, iconUrl, moodOf, pick } from "../brand.mjs";
import { esc, fitZone, page } from "./parts.mjs";

const GOLD = "linear-gradient(180deg,#FFD45E,#E3A52C)";
// Theme sheets show two boards side by side; the palace is one tall scene.
const STRIP = new Set(["classic", "festival", "nature", "superhero", "national"]);

const lines = (v) => (Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => (typeof x === "string" ? x : pick(x, "en"))).map((x) => String(x).trim()).filter(Boolean);

function lattice(colour) {
  const star = Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8 - Math.PI / 2;
    const r = i % 2 ? 22 : 40;
    return `${54 + Math.cos(a) * r},${54 + Math.sin(a) * r}`;
  }).join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108"><g fill="none" stroke="${colour}" stroke-width="2"><polygon points="${star}"/><circle cx="0" cy="0" r="20"/><circle cx="108" cy="0" r="20"/><circle cx="0" cy="108" r="20"/><circle cx="108" cy="108" r="20"/></g></svg>`;
  return `<div style="position:absolute;inset:0;opacity:.08;background:url('data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}')"></div>`;
}

export function heritage(data, format) {
  const { width: W, height: H } = FORMATS[format];
  const lang = data.lang === "ml" ? "ml" : "en";
  const t = (v) => esc(pick(v, lang));
  const wide = W / H > 1.2;
  const mood = moodOf(data.palette || data.mood);
  const light = mood.ink.toUpperCase() !== "#FFF8EA" && mood.ink.toUpperCase() !== "#FFFFFF";
  const s = wide ? H / 720 : 1;
  const own = data.background?.url;
  const art = own || artUrl(data.art) || null;
  const edge = Math.round(26 * s);
  // Instagram lays its own buttons over the top and bottom of a story.
  const top = format === "story" ? 230 : Math.round(72 * s);
  const bottom = H - (format === "story" ? 290 : Math.round(66 * s));
  const mark = Math.round(72 * s);

  // The painting: beside the words when wide, above them otherwise, or behind everything when it's the owner's.
  const picture = own ? null : art && (wide ? { x: Math.round(60 * s), y: Math.round(72 * s), w: Math.round(W * 0.42), h: H - Math.round(144 * s) } : { x: 72, y: top, w: W - 144, h: format === "story" ? 660 : format === "portrait" ? (STRIP.has(data.art) ? 346 : 500) : 350 });
  const words = wide
    ? { x: (picture ? picture.x + picture.w : 60 * s) + Math.round(40 * s), y: Math.round(80 * s), w: 0, h: bottom - mark - Math.round(24 * s) - Math.round(80 * s) }
    : { x: 96, y: picture ? picture.y + picture.h + 34 : own ? top + Math.round((bottom - top) * 0.3) : top + 20, w: W - 192, h: 0 };
  if (wide) words.w = W - words.x - Math.round(72 * s);
  else words.h = bottom - mark - 36 - words.y;
  const position = brand.art.find((a) => a.id === data.art)?.focus || (data.art === "palace" ? "50% 40%" : wide || format === "story" ? "18% 50%" : "50% 50%");

  const parts = [];
  if (data.kicker) parts.push(`<div class="kick${String(typeof data.kicker === "object" ? data.kicker.en || "" : data.kicker).length > 22 ? " long" : ""}"><i></i><span>${t(data.kicker)}</span><i></i></div>`);
  if (data.number) parts.push(`<div class="num">${t(data.number)}</div>`);
  if (data.headline) parts.push(`<div class="big">${t(data.headline)}</div>`);
  const facts = (Array.isArray(data.facts) ? data.facts : []).filter((f) => f?.text).slice(0, 3);
  if (facts.length) parts.push(`<div class="facts">${facts.map((f) => `<div class="card"><small>${t(f.title)}</small><b>${t(f.text)}</b></div>`).join("")}</div>`);
  if (data.body || data.sub) parts.push(`<div class="body">${t(data.body || data.sub)}</div>`);
  const list = lines(data.steps?.length ? data.steps.map?.((x) => x?.text || x?.title || x) ?? data.steps : data.bullets).slice(0, 5);
  if (list.length) parts.push(`<div class="card list">${list.map((x, i) => `<div class="row"><em>${data.steps?.length ? i + 1 : "✦"}</em><span>${esc(x)}</span></div>`).join("")}</div>`);
  if (data.pill) parts.push(`<div class="pill">${t(data.pill)}</div>`);

  const css = `
.gold { position:absolute; border-radius:${44 * s}px; padding:${7 * s}px; background:${GOLD}; -webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite:xor; mask-composite:exclude; }
.words { text-align:center; align-items:center; justify-content:center; gap:.42em; }
.kick { font-family:var(--bodyf); font-weight:800; font-size:.78em; letter-spacing:.06em; text-transform:uppercase; color:var(--accent); display:flex; align-items:center; justify-content:center; gap:.6em; }
.kick.long { font-size:.66em; letter-spacing:.03em; gap:.45em; } .kick.long span { white-space:nowrap; } .kick.long i { width:1.1em; }
.kick i { width:1.8em; height:3px; background:var(--accent); display:block; flex:none; }
.big { font-family:var(--headf); font-size:2.3em; line-height:1.08; text-wrap:balance; color:${light ? "#AE211B" : "var(--ink)"}; }
.num { font-family:var(--headf); font-size:4.6em; line-height:1; color:var(--accent); }
.body { font-weight:600; font-size:1em; line-height:1.36; text-wrap:balance; max-width:26em; }
.card { background:${light ? brand.colors.indigo : "#FFF8EA"}; color:${light ? "#FFF8EA" : "#3A2617"}; border-radius:.7em; box-shadow:0 0 0 4px #E3A52C, 0 10px 24px rgba(0,0,0,.2); }
.facts { display:flex; gap:.8em; width:100%; } .facts .card { flex:1; padding:.6em .7em; } .facts small { display:block; font-size:.6em; font-weight:800; letter-spacing:.06em; text-transform:uppercase; opacity:.78; } .facts b { font-family:var(--headf); font-weight:400; font-size:1em; line-height:1.15; }
.list { width:100%; padding:.8em .95em; display:flex; flex-direction:column; gap:.5em; text-align:left; }
.row { display:flex; align-items:center; gap:.6em; font-weight:700; font-size:.95em; line-height:1.25; }
.row em { flex:none; width:1.5em; height:1.5em; border-radius:50%; background:${GOLD}; color:#3A2617; font-style:normal; font-family:var(--headf); display:flex; align-items:center; justify-content:center; font-size:.95em; }
.pill { font-family:var(--headf); font-size:1.02em; background:${GOLD}; color:#3A2617; border-radius:999px; padding:.5em 1.5em .56em; box-shadow:0 0 0 3px #A8741F, 0 8px 18px rgba(0,0,0,.3); }`;

  const inner = parts.join("");
  const zone = fitZone(words, Math.round((format === "story" ? 60 : format === "portrait" ? 50 : wide ? 40 * s : 40)), `<div class="words" style="display:flex;flex-direction:column;margin:auto 0;width:100%;box-sizing:border-box;padding:.12em .14em .3em">${inner}</div>`, { min: 16 });
  const body = `<style>:root{--headf:${brand.fonts.head};--bodyf:${brand.fonts.body}}${css}</style>
${own ? `<img src="${esc(own)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.05) 0%,rgba(0,0,0,.2) 25%,rgba(10,8,20,.86) 58%,rgba(10,8,20,.94) 100%)"></div>` : lattice(mood.accent)}
${picture ? `<div style="position:absolute;left:${picture.x}px;top:${picture.y}px;width:${picture.w}px;height:${picture.h}px;border-radius:${34 * s}px;background:url('${esc(art)}') ${position}/cover;box-shadow:0 0 0 ${9 * s}px #E3A52C, 0 14px 34px rgba(0,0,0,.42)"><div style="position:absolute;inset:${12 * s}px;border-radius:${24 * s}px;border:2px solid rgba(255,228,150,.75)"></div></div>` : ""}
<div class="gold" style="inset:${edge}px"></div>
<div style="position:absolute;inset:${edge + Math.round(14 * s)}px;border-radius:${36 * s}px;border:2px solid #E3A52C"></div>
${zone}
<div style="position:absolute;${wide ? `left:${words.x}px;width:${words.w}px` : "left:0;right:0"};top:${bottom - mark}px;display:flex;align-items:center;justify-content:center;gap:${20 * s}px;z-index:7">
  <img src="${iconUrl()}" alt="" style="width:${mark}px;height:${mark}px;border-radius:${16 * s}px;border:3px solid #E3A52C">
  <div><div style="font-family:var(--headf);font-size:${44 * s}px;line-height:1.05;color:${light && !own ? "#AE211B" : "#FFF8EA"}">${esc(brand.name)}</div><div style="font-size:${25 * s}px;font-weight:700;color:${light && !own ? mood.accent : "#FFD45E"}">${t(data.cta || brand.cta)}</div></div>
</div>`;
  return page({ width: W, height: H, mood: data.palette || data.mood, body });
}
