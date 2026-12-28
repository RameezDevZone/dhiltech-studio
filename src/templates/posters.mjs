// Poster templates. Each takes the same data shape and lays itself out for every
// format (square, portrait, story, landscape, thumb). All words are drawn here,
// never by an image AI, so English and Malayalam are always spelled right.
import { BABA_SVG, aiLabel, ctaRow, decorations, device, disclaimer, esc, fitZone, frameFor, logo, page, personHtml, textLines } from "./parts.mjs";
import { brand, FORMATS, has, pick } from "../brand.mjs";
import { heritage } from "./heritage.mjs";
import { scene } from "./scene.mjs";


// Box geometry per format: where the text goes, where the device goes.
function zones(fmt, frame) {
  const { width: W, height: H } = FORMATS[fmt];
  const wide = W / H > 1.2;
  if (fmt === "story") {
    return { W, H, pad: 72, text: { x: 72, y: 200, w: 936, h: 640 }, dev: frame === "browser" ? { x: 72, y: 980, w: 936 } : { x: 240, y: 930, w: 600 }, foot: { y: H - 200 }, headSize: 104 };
  }
  if (fmt === "portrait") {
    return { W, H, pad: 64, text: { x: 64, y: 170, w: 952, h: 420 }, dev: frame === "browser" ? { x: 64, y: 650, w: 952 } : { x: 300, y: 630, w: 480 }, foot: { y: H - 150 }, headSize: 84 };
  }
  if (fmt === "square") {
    return frame === "browser"
      ? { W, H, pad: 60, text: { x: 60, y: 150, w: 960, h: 300 }, dev: { x: 60, y: 500, w: 960 }, foot: { y: H - 130 }, headSize: 70 }
      : { W, H, pad: 60, text: { x: 60, y: 160, w: 560, h: 640 }, dev: { x: 650, y: 130, w: 370 }, foot: { y: H - 130 }, headSize: 70 };
  }
  // landscape / thumb
  const s = W / 1200;
  return {
    W,
    H,
    wide,
    pad: Math.round(52 * s),
    text: { x: Math.round(52 * s), y: Math.round(110 * s), w: Math.round((frame === "browser" ? 560 : 680) * s), h: Math.round(370 * s) },
    dev: frame === "browser" ? { x: Math.round(650 * s), y: Math.round(120 * s), w: Math.round(510 * s) } : { x: Math.round(820 * s), y: Math.round(50 * s), w: Math.round(290 * s) },
    foot: { y: H - Math.round(95 * s) },
    headSize: Math.round((fmt === "thumb" ? 74 : 60) * s),
  };
}

const abs = (z) => `position:absolute;left:${z.x}px;top:${z.y}px;width:${z.w}px;${z.h ? `height:${z.h}px;` : ""}`;

function header(z, data) {
  const h = z.W > 1100 && z.H < 800 ? 46 : 56;
  return `<div style="position:absolute;left:${z.pad}px;top:${Math.round(z.pad * 0.8)}px;z-index:10">${logo({ height: h })}</div>
${data.eyebrow ? `<div class="chip" style="position:absolute;${z.W / z.H > 1.2 ? `left:${z.pad + Math.round(h * 4.6)}px` : `right:${z.pad}px`};top:${Math.round(z.pad * 0.8) + 8}px;font-size:${Math.round(h * 0.5)}px;z-index:10">${esc(pick(data.eyebrow, data.lang === "both" ? "ml" : data.lang))}</div>` : ""}`;
}

function footer(z, data, { withDisclaimer = false } = {}) {
  const size = z.H < 800 ? Math.round(z.headSize * 0.42) : 34;
  const ctaText = pick(data.cta || brand.cta, data.lang === "both" ? "ml" : data.lang);
  const disc = withDisclaimer ? disclaimer(data.lang, `margin-top:12px;max-width:${z.W - z.pad * 2}px;font-size:${z.H < 800 ? 13 : 16}px`) : "";
  return `<div style="position:absolute;left:0;right:0;bottom:0;padding:28px ${z.pad}px ${Math.round(z.pad * 0.6)}px;z-index:20;background:linear-gradient(180deg,rgba(0,0,0,0) 0%,rgba(0,0,0,.28) 60%)">
  ${ctaRow(ctaText, size)}${disc ? `<div style="color:#fff">${disc}</div>` : ""}</div>`;
}

function bulletsHtml(bullets, lang) {
  if (!bullets?.length) return "";
  return `<div style="display:flex;flex-wrap:wrap;gap:.18em;margin-top:.3em;font-size:.3em">${bullets
    .slice(0, 4)
    .map((b) => `<div class="chip">✓ ${esc(pick(b, lang === "both" ? "ml" : lang))}</div>`)
    .join("")}</div>`;
}

function deviceBlock(z, asset, rotate = 0) {
  if (!asset) return "";
  const frame = frameFor(asset);
  return `<div style="${abs(z.dev)};z-index:5;transform:rotate(${rotate}deg);transform-origin:top center">${device(asset, { frame })}</div>`;
}

// Up to two family members as stickers, bottom-left over the device, above the footer.
function peopleLayer(z, fmt, data) {
  const list = (data.people || []).filter((p) => p?.url).slice(0, 2);
  if (!list.length) return "";
  const vertical = fmt === "story" || fmt === "portrait";
  const size = fmt === "story" ? 330 : fmt === "portrait" ? 250 : fmt === "square" ? 230 : Math.round(z.H * 0.36);
  const cut = Math.round(size * 1.55);
  const bottom = (z.H - z.foot.y) + (vertical ? 30 : 10);
  const baseX = z.wide ? Math.max(z.pad, z.dev.x - size * 0.75) : z.pad;
  return list
    .map((p, i) => `<div style="position:absolute;left:${Math.round(baseX + i * size * 0.78)}px;bottom:${bottom}px;z-index:${12 + i}">${personHtml(p, { size, cutoutHeight: cut, label: data.peopleLabels !== false })}</div>`)
    .join("");
}

// ── Templates ───────────────────────────────────────────────────────────────

function spotlight(data, fmt) {
  const frame = frameFor(data.screen);
  const z = zones(fmt, data.screen ? frame : "phone");
  if (data.people?.length && fmt === "square") z.text = { ...z.text, h: z.text.h - 300 };
  const inner = `${textLines(data.headline, data.lang, { size: 1, em: true })}
  ${data.sub ? `<div style="margin-top:.25em">${textLines(data.sub, data.lang, { cls: "sub", size: 0.42, em: true })}</div>` : ""}
  ${bulletsHtml(data.bullets, data.lang)}`;
  const body = `${decorations(z.W, z.H)}${header(z, data)}
${fitZone(z.text, z.headSize, inner)}
${deviceBlock(z, data.screen, fmt === "square" || z.wide ? 3 : 0)}
${data.aiPresenter ? aiLabel(data.lang) : ""}
${peopleLayer(z, fmt, data)}
${footer(z, data)}`;
  return page({ width: z.W, height: z.H, mood: data.mood || "sunrise", body });
}

function exam(data, fmt) {
  const frame = frameFor(data.screen);
  const z = zones(fmt, data.screen ? frame : "phone");
  if (data.people?.length && fmt === "square") z.text = { ...z.text, h: z.text.h - 300 };
  const e = data.exam || {};
  const lang = data.lang === "both" ? "ml" : data.lang;
  const stats = (data.stats || []).slice(0, 3);
  const statHtml = stats.length
    ? `<div style="display:flex;gap:.3em;margin-top:.45em;flex-wrap:wrap;font-size:.5em">${stats
        .map(
          (s) => `<div style="background:var(--card);color:var(--brown);border-radius:.45em;padding:.28em .4em;min-width:3em;box-shadow:0 10px 24px rgba(0,0,0,.12)">
  <div class="head" style="color:var(--coral)">${esc(s.value)}</div>
  <div style="font-size:.42em;font-weight:800">${esc(pick(s.label, lang))}</div></div>`,
        )
        .join("")}</div>`
    : "";
  const tag = `<div style="display:inline-flex;align-items:center;gap:.4em;background:var(--card);color:var(--brown);border-radius:.3em;padding:.15em .32em;box-shadow:0 10px 24px rgba(0,0,0,.12);font-size:.62em">
  <span class="head" style="color:var(--coral)">${esc(e.short || e.name || "")}</span>
  ${e.classes ? `<span style="font-weight:900;font-size:.42em">🎒 ${esc(e.classes)}</span>` : ""}</div>`;
  const inner = `<div>${tag}</div>
  <div style="margin-top:.25em">${textLines(data.headline, data.lang, { size: 0.82, em: true })}</div>
  ${data.sub ? `<div style="margin-top:.2em">${textLines(data.sub, data.lang, { cls: "sub", size: 0.36, em: true })}</div>` : ""}
  ${statHtml}`;
  const body = `${decorations(z.W, z.H)}${header(z, data)}
${fitZone(z.text, z.headSize, inner)}
${deviceBlock(z, data.screen, fmt === "square" || z.wide ? 3 : 0)}
${peopleLayer(z, fmt, data)}
${footer(z, data, { withDisclaimer: true })}`;
  return page({ width: z.W, height: z.H, mood: data.mood || "galaxy", body });
}

function baba(data, fmt) {
  const frame = frameFor(data.screen);
  const z = zones(fmt, data.screen ? frame : "phone");
  if (data.people?.length && fmt === "square") z.text = { ...z.text, h: z.text.h - 300 };
  const quote = data.quote
    ? `<div style="display:flex;gap:.2em;align-items:flex-end;margin-top:.3em">
  <div style="width:1.5em;height:1.5em;flex:none;border-radius:50%;box-shadow:0 10px 24px rgba(0,0,0,.18)">${BABA_SVG}</div>
  <div style="background:var(--card);color:var(--brown);border-radius:.8em .8em .8em .2em;padding:.55em .75em;font-weight:800;font-size:.32em;line-height:1.35;box-shadow:0 10px 24px rgba(0,0,0,.12)">${esc(pick(data.quote, data.lang === "both" ? "ml" : data.lang))}</div></div>`
    : "";
  const inner = `${textLines(data.headline, data.lang, { size: 1, em: true })}
  ${data.sub ? `<div style="margin-top:.2em">${textLines(data.sub, data.lang, { cls: "sub", size: 0.38, em: true })}</div>` : ""}
  ${quote}`;
  const body = `${decorations(z.W, z.H)}${header(z, data)}
${fitZone(z.text, z.headSize, inner)}
${deviceBlock(z, data.screen, fmt === "square" || z.wide ? 3 : 0)}
${peopleLayer(z, fmt, data)}
${footer(z, data)}`;
  return page({ width: z.W, height: z.H, mood: data.mood || "cream", body });
}

function tip(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const wide = W / H > 1.2;
  const pad = wide ? 60 : 80;
  const headSize = fmt === "story" ? 118 : wide ? 58 : 80;
  const z = { W, H, pad, headSize };
  const body = `${decorations(W, H)}${header(z, data)}
<div style="position:absolute;left:${pad}px;right:${pad}px;top:${wide ? 120 : Math.round(H * 0.16)}px;bottom:${wide ? 120 : Math.round(H * 0.18)}px;display:flex;flex-direction:column;justify-content:center;z-index:6">
  <div style="font-size:${Math.round(headSize * 1.6)}px;line-height:1">${esc(data.emoji || "💡")}</div>
  <div style="margin-top:24px;max-height:${wide ? 220 : Math.round(H * 0.36)}px;overflow:hidden">${textLines(data.headline, data.lang, { size: headSize, style: `max-height:${wide ? 220 : Math.round(H * 0.36)}px;overflow:hidden` })}</div>
  ${data.body ? `<div style="margin-top:22px;max-height:${wide ? 120 : Math.round(H * 0.2)}px;overflow:hidden">${textLines(data.body, data.lang, { cls: "sub", size: Math.round(headSize * 0.4), style: `max-height:${wide ? 120 : Math.round(H * 0.2)}px;overflow:hidden` })}</div>` : ""}
</div>
${footer(z, data)}`;
  return page({ width: W, height: H, mood: data.mood || "cream", body });
}

function steps(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const wide = W / H > 1.2;
  const pad = wide ? 52 : 70;
  const headSize = fmt === "story" ? 92 : wide ? 46 : 72;
  const z = { W, H, pad, headSize };
  const items = (data.steps || []).slice(0, 3);
  const lang = data.lang === "both" ? "ml" : data.lang;
  const cardSize = Math.round(headSize * 0.36);
  const cards = items
    .map(
      (s, i) => `<div style="display:flex;gap:18px;align-items:flex-start;background:var(--card);color:var(--brown);border-radius:26px;padding:${wide ? 14 : 22}px 24px;box-shadow:0 10px 24px rgba(0,0,0,.12);${wide ? "flex:1" : ""}">
  <div class="head" style="flex:none;width:${cardSize * 2.2}px;height:${cardSize * 2.2}px;border-radius:50%;background:linear-gradient(135deg,var(--orange),var(--coral));color:#fff;display:flex;align-items:center;justify-content:center;font-size:${cardSize * 1.2}px">${i + 1}</div>
  <div><div class="head${/[ഀ-ൿ]/.test(pick(s.title, lang)) ? " ml" : ""}" style="font-size:${cardSize * 1.15}px">${esc(pick(s.title, lang))}</div>
  <div style="font-size:${Math.round(cardSize * 0.82)}px;font-weight:700;margin-top:6px;line-height:1.35">${esc(pick(s.text, lang))}</div></div></div>`,
    )
    .join("");
  const body = `${decorations(W, H)}${header(z, data)}
<div style="position:absolute;left:${pad}px;right:${pad}px;top:${wide ? Math.round(H * 0.24) : Math.round(H * 0.12)}px;z-index:6">
  <div style="max-height:${wide ? 120 : Math.round(H * 0.2)}px;overflow:hidden">${textLines(data.headline, data.lang, { size: headSize, style: `max-height:${wide ? 120 : Math.round(H * 0.2)}px;overflow:hidden` })}</div>
  <div style="display:flex;flex-direction:${wide ? "row" : "column"};gap:${wide ? 16 : 22}px;margin-top:${wide ? 20 : 36}px">${cards}</div>
</div>
${footer(z, data)}`;
  return page({ width: W, height: H, mood: data.mood || "sunrise", body });
}

function duo(data, fmt) {
  const z = zones(fmt, "phone");
  const [a, b] = data.screens || [];
  const lang = data.lang === "both" ? "ml" : data.lang;
  const labels = data.labels || [];
  const pw = fmt === "story" ? 430 : fmt === "portrait" ? 360 : z.wide ? Math.round(z.W * 0.17) : 300;
  const top = fmt === "story" ? 920 : fmt === "portrait" ? 640 : z.wide ? Math.round(z.H * 0.2) : 500;
  const left = z.wide ? Math.round(z.W * 0.56) : Math.round((z.W - pw * 2 + 60) / 2);
  const lab = (t, x) =>
    t ? `<div class="chip" style="position:absolute;left:${x}px;top:${top - 56}px;font-size:24px;z-index:8;background:var(--card);color:var(--brown)">${esc(pick(t, lang))}</div>` : "";
  const textZone = z.wide ? { ...z.text, w: left - z.text.x - 40 } : { ...z.text, h: Math.min(z.text.h, top - z.text.y - 90) };
  const body = `${decorations(z.W, z.H)}${header(z, data)}
${fitZone(textZone, z.headSize, `${textLines(data.headline, data.lang, { size: 1, em: true })}
  ${data.sub ? `<div style="margin-top:.2em">${textLines(data.sub, data.lang, { cls: "sub", size: 0.38, em: true })}</div>` : ""}`)}
${a ? `<div style="position:absolute;left:${left}px;top:${top}px;width:${pw}px;z-index:5;transform:rotate(-4deg)">${device(a, { frame: "phone" })}</div>${lab(labels[0], left)}` : ""}
${b ? `<div style="position:absolute;left:${left + pw - 60}px;top:${top + 40}px;width:${pw}px;z-index:6;transform:rotate(4deg)">${device(b, { frame: "phone" })}</div>${lab(labels[1], left + pw - (z.wide ? 0 : 40))}` : ""}
${footer(z, data)}`;
  return page({ width: z.W, height: z.H, mood: data.mood || "ocean", body });
}


function family(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const z = zones(fmt, "phone");
  const people = (data.people || []).filter((p) => p?.url).slice(0, 2);
  const vertical = fmt === "story" || fmt === "portrait";
  const textBox = vertical
    ? { x: z.pad, y: Math.round(H * 0.12), w: W - z.pad * 2, h: Math.round(H * (fmt === "story" ? 0.22 : 0.24)) }
    : fmt === "square"
      ? { x: z.pad, y: 150, w: W - z.pad * 2, h: 230 }
      : { x: z.pad, y: Math.round(H * 0.2), w: Math.round(W * 0.48), h: Math.round(H * 0.55) };
  const heroTop = vertical ? textBox.y + textBox.h + 40 : fmt === "square" ? 420 : Math.round(H * 0.08);
  const heroBottom = z.H - z.foot.y + 20;
  const heroH = H - heroTop - heroBottom;
  const heroSize = Math.min(Math.round(heroH * 0.82), Math.round(W * (vertical ? 0.62 : fmt === "square" ? 0.42 : 0.3)));
  const heroLeft = vertical || fmt === "square" ? z.pad : Math.round(W * 0.52);
  const heroes = people
    .map((p, i) => `<div style="position:absolute;left:${heroLeft + i * Math.round(heroSize * (p.transparent ? 0.55 : 0.7))}px;bottom:${heroBottom}px;z-index:${8 + i}">${personHtml(p, { size: Math.round(heroSize * (people.length > 1 ? 0.8 : 1)), cutoutHeight: Math.round(heroH * (people.length > 1 ? 0.88 : 1)), label: data.peopleLabels !== false })}</div>`)
    .join("");
  const phoneW = vertical ? Math.round(W * 0.38) : fmt === "square" ? 300 : Math.round(W * 0.17);
  const screen = data.screen
    ? `<div style="position:absolute;right:${vertical ? z.pad : fmt === "square" ? z.pad : Math.round(W * 0.04)}px;top:${heroTop + (vertical ? 60 : fmt === "square" ? 0 : 20)}px;width:${phoneW}px;z-index:6;transform:rotate(4deg)">${device(data.screen, { frame: "phone" })}</div>`
    : "";
  const inner = `${textLines(data.headline, data.lang, { size: 1, em: true })}
  ${data.sub ? `<div style="margin-top:.2em">${textLines(data.sub, data.lang, { cls: "sub", size: 0.4, em: true })}</div>` : ""}`;
  const body = `${decorations(W, H)}${header({ ...z, W, H }, data)}
${fitZone(textBox, z.headSize, inner)}
${screen}${heroes}
${footer(z, data)}`;
  return page({ width: W, height: H, mood: data.mood || "sunrise", body });
}

// "Can your child solve this?": slide 1 the question (reveal false), slide 2 the
// same question with the right option marked and a one-line explanation (reveal true).
const PUZZLE_HOOK = { en: "Can your child solve this?", ml: "നിങ്ങളുടെ കുട്ടിക്ക് ഇത് ചെയ്യാമോ?" };
const PUZZLE_ANSWER = { en: "Answer", ml: "ഉത്തരം" };
const PUZZLE_COMMENT = { en: "💬 Comment your child's answer, then swipe", ml: "💬 കുട്ടിയുടെ ഉത്തരം കമന്റ് ചെയ്യൂ" };
const PUZZLE_TRAP = { en: "The common trap ⚠️", ml: "പലരും വീഴുന്ന കെണി ⚠️" };

function pairHtml(field, lang, { cls = "", subScale = 0.72 } = {}) {
  const both = lang === "both" && typeof field === "object" && field?.ml && field?.en;
  const main = both || lang === "ml" ? pick(field, "ml") : pick(field, "en");
  const ml = /[ഀ-ൿ]/.test(main);
  return `<div class="${cls}${ml ? " ml" : ""}" style="font-size:${ml ? 0.9 : 1}em">${esc(main)}</div>${both ? `<div style="font-size:${subScale}em;opacity:.8;margin-top:.15em;font-weight:700">${esc(field.en)}</div>` : ""}`;
}

function puzzle(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const wide = W / H > 1.2;
  const pad = wide ? 52 : fmt === "story" ? 72 : 64;
  // Start big; fitZone shrinks the block until a long question fits.
  const base = fmt === "story" ? 150 : fmt === "portrait" ? 118 : fmt === "square" ? 96 : Math.round(80 * (W / 1200));
  const z = { W, H, pad, headSize: base, foot: { y: H - (fmt === "story" ? 200 : wide ? Math.round(150 * (W / 1200)) : 150) } };
  const lang = data.lang;
  const reveal = !!data.reveal;
  // The "common trap" slide (owner's request 2026-11-23): the tempting wrong option marked ✗ with why.
  const trapKey = !reveal && data.trap ? String(data.trap).trim().toUpperCase() : "";
  const top = Math.round(pad * 0.8) + (wide ? 76 : 96);
  const box = { x: pad, y: top, w: W - pad * 2, h: z.foot.y - top - (wide ? 10 : 24) };
  const opts = (data.options || []).slice(0, 4);
  const answer = String(data.answer || "").trim().toUpperCase();
  const card = "background:var(--card);color:var(--brown);box-shadow:0 10px 24px rgba(0,0,0,.12)";
  const options = opts
    .map((o) => {
      const key = String(o.key).toUpperCase();
      const right = reveal && key === answer;
      const trap = !!trapKey && key === trapKey;
      const faded = (reveal && !right) || (!!trapKey && !trap);
      const bg = right ? `background:${brand.colors.mint};color:#fff;box-shadow:0 10px 24px rgba(0,0,0,.16)` : trap ? `background:${brand.colors.coral};color:#fff;box-shadow:0 10px 24px rgba(0,0,0,.16)` : card;
      const badge = right ? "background:#fff;color:#059669" : trap ? `background:#fff;color:${brand.colors.coral}` : "background:linear-gradient(135deg,var(--orange),var(--coral));color:#fff";
      return `<div style="${bg};border-radius:.45em;padding:.32em .42em;display:flex;gap:.35em;align-items:center;${faded ? "opacity:.5;" : ""}">
  <div class="head" style="flex:none;width:1.5em;height:1.5em;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.8em;${badge}">${right ? "✓" : trap ? "✗" : esc(o.key)}</div>
  <div style="font-weight:800;line-height:1.2;min-width:0">${pairHtml(o.text, lang)}</div></div>`;
    })
    .join("");
  const hook = reveal ? data.answerHook || PUZZLE_ANSWER : data.hook || (trapKey ? PUZZLE_TRAP : PUZZLE_HOOK);
  const note = (icon, text) => `<div style="${card};border-radius:.45em;padding:.35em .5em;margin-top:.3em;font-size:.42em;font-weight:700;line-height:1.35;display:flex;gap:.4em"><div style="flex:none">${icon}</div><div>${pairHtml(text, lang, { subScale: 0.85 })}</div></div>`;
  const explain = reveal && data.explanation ? note("💡", data.explanation) : trapKey && data.trapWhy ? note("⚠️", data.trapWhy) : "";
  // The chip under a question: `chip` overrides it ("" hides it); a trap slide has none by default.
  const chipText = data.chip !== undefined ? data.chip : trapKey ? "" : PUZZLE_COMMENT;
  const chipShown = chipText && (typeof chipText === "string" || pick(chipText, lang === "both" ? "ml" : lang));
  const comment = reveal || !chipShown ? "" : `<div><div class="chip" style="margin-top:.45em;font-size:.36em;background:var(--card);color:var(--brown)">${esc(pick(chipText, lang === "both" ? "ml" : lang))}</div></div>`;
  // margin:auto centres the block vertically inside the fit zone.
  const inner = `<div style="margin:auto 0">${textLines(hook, lang, { size: 0.62, em: true })}
  <div style="${card};border-radius:.5em;padding:.45em .55em;margin-top:.3em;font-size:.5em;font-weight:800;line-height:1.3">${pairHtml(data.question, lang)}</div>
  <div style="display:grid;grid-template-columns:${opts.length > 2 || !wide ? "1fr 1fr" : `repeat(${opts.length},1fr)`};gap:.22em;margin-top:.3em;font-size:.44em">${options}</div>
  ${explain}${comment}</div>`;
  const eyebrow = data.eyebrow || [data.cls, data.subject].filter(Boolean).join(" · ");
  const body = `${decorations(W, H)}${header(z, { ...data, eyebrow: eyebrow ? `🧩 ${eyebrow}` : "" })}
${fitZone(box, base, inner)}
${footer(z, data)}`;
  return page({ width: W, height: H, mood: data.mood || (reveal ? "jungle" : "galaxy"), body });
}

// 📊 Story poll (owner's request 2026-11-23): the picture for a puzzle's Instagram Story. The API
// can't add stickers, so the owner adds the poll sticker by hand over the empty box; the poll's
// question and two answers are on the post (`poll`) to copy. Words drawn here, as everywhere.
const POLL_HOOK = { en: "Quick poll 📊", ml: "ഒരു ചെറിയ പോൾ 📊" };
const POLL_TAP = { en: "Tap your child's answer 👇", ml: "കുട്ടിയുടെ ഉത്തരം തൊടൂ 👇" };

function poll(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const wide = W / H > 1.2;
  const pad = wide ? 52 : fmt === "story" ? 72 : 64;
  const lang = data.lang;
  const one = lang === "both" ? "ml" : lang;
  const base = fmt === "story" ? 150 : fmt === "portrait" ? 118 : fmt === "square" ? 96 : Math.round(80 * (W / 1200));
  const z = { W, H, pad, headSize: base, foot: { y: H - (fmt === "story" ? 200 : wide ? Math.round(150 * (W / 1200)) : 150) } };
  const top = Math.round(pad * 0.8) + (wide ? 76 : 96);
  const box = { x: pad, y: top, w: W - pad * 2, h: z.foot.y - top - (wide ? 10 : 24) };
  const card = "background:var(--card);color:var(--brown);box-shadow:0 10px 24px rgba(0,0,0,.12)";
  const inner = `<div style="margin:auto 0">${textLines(data.hook || POLL_HOOK, lang, { size: 0.62, em: true })}
  <div style="${card};border-radius:.5em;padding:.45em .55em;margin-top:.3em;font-size:.5em;font-weight:800;line-height:1.3">${pairHtml(data.question, lang)}</div>
  <div><div class="chip" style="margin-top:.45em;font-size:.36em;background:var(--card);color:var(--brown)">${esc(pick(data.tap || POLL_TAP, one))}</div></div>
  <div style="margin-top:.25em;height:2.6em;border:.05em dashed rgba(255,255,255,.6);border-radius:.4em;font-size:.6em"></div></div>`;
  const eyebrow = data.eyebrow || [data.cls, data.subject].filter(Boolean).join(" · ");
  const body = `${decorations(W, H)}${header(z, { ...data, eyebrow: eyebrow ? `🧩 ${eyebrow}` : "" })}
${fitZone(box, base, inner)}
${footer(z, data)}`;
  return page({ width: W, height: H, mood: data.mood || "galaxy", body });
}

// "What's on at SkillStar" (owner's request 2026-11-14): a headline and up to 4 cards (emoji,
// title, one line), e.g. the Talent Exam, a festival bonus, a grand test, the open challenge.
// Facts come from SkillStar's API through the brief; words only, no screens.
function whatson(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const wide = W / H > 1.2;
  const pad = wide ? 52 : fmt === "story" ? 72 : 64;
  const lang = data.lang === "both" ? "ml" : data.lang;
  const items = (data.items || []).slice(0, 4);
  const base = fmt === "story" ? 150 : fmt === "portrait" ? 100 : fmt === "square" ? 84 : Math.round(66 * (W / 1200));
  const z = { W, H, pad, headSize: base, foot: { y: H - (fmt === "story" ? 200 : wide ? Math.round(150 * (W / 1200)) : 150) } };
  const top = Math.round(pad * 0.8) + (wide ? 76 : 96);
  const box = { x: pad, y: top, w: W - pad * 2, h: z.foot.y - top - (wide ? 10 : 24) };
  const card = "background:var(--card);color:var(--brown);box-shadow:0 10px 24px rgba(0,0,0,.12)";
  const cards = items
    .map(
      (it) => `<div style="${card};border-radius:.45em;padding:.38em .5em;display:flex;gap:.45em;align-items:center">
  <div style="flex:none;font-size:1.5em;line-height:1">${esc(it.emoji || "⭐")}</div>
  <div style="min-width:0"><div class="head" style="font-size:.9em;line-height:1.15">${esc(pick(it.title, lang))}</div>${it.text ? `<div style="font-size:.66em;font-weight:700;margin-top:.15em;line-height:1.3">${esc(pick(it.text, lang))}</div>` : ""}</div></div>`,
    )
    .join("");
  const inner = `<div style="margin:auto 0">${textLines(data.headline || { en: "What's on at SkillStar", ml: "SkillStar-ൽ ഇപ്പോൾ" }, data.lang, { size: 0.62, em: true })}
  ${data.sub ? `<div style="margin-top:.15em">${textLines(data.sub, data.lang, { cls: "sub", size: 0.3, em: true })}</div>` : ""}
  <div style="display:grid;grid-template-columns:${wide && items.length > 1 ? "1fr 1fr" : "1fr"};gap:.22em;margin-top:.35em;font-size:.42em">${cards}</div></div>`;
  const body = `${decorations(W, H)}${header(z, { ...data, eyebrow: data.eyebrow || { en: "🎉 This week", ml: "🎉 ഈ ആഴ്ച" } })}
${fitZone(box, base, inner)}
${footer(z, data)}`;
  return page({ width: W, height: H, mood: data.mood || "sunrise", body });
}

// The monthly SkillStar challenge (owner's request 2026-11-14): the question and how to enter
// (comment the answer + your SkillStar ID; never likes, follows or shares), or with reveal true
// the answer, a one-line explanation and "winners have been messaged". No winner is ever shown.
const CHALLENGE_HOOK = { en: "This month's SkillStar challenge 🏆", ml: "ഈ മാസത്തെ SkillStar ചലഞ്ച് 🏆" };
const CHALLENGE_ANSWER = { en: "The challenge answer ✅", ml: "ചലഞ്ചിന്റെ ഉത്തരം ✅" };
const CHALLENGE_ENTER = { en: "💬 Comment your answer + your SkillStar ID", ml: "💬 ഉത്തരവും SkillStar ID-യും കമന്റ് ചെയ്യൂ" };
const CHALLENGE_DONE = { en: "🎉 Thank you for taking part! Winners have been messaged.", ml: "🎉 പങ്കെടുത്ത എല്ലാവർക്കും നന്ദി! വിജയികളെ അറിയിച്ചു." };

function challenge(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const wide = W / H > 1.2;
  const pad = wide ? 52 : fmt === "story" ? 72 : 64;
  const lang = data.lang;
  const one = lang === "both" ? "ml" : lang;
  const base = fmt === "story" ? 150 : fmt === "portrait" ? 118 : fmt === "square" ? 96 : Math.round(80 * (W / 1200));
  const z = { W, H, pad, headSize: base, foot: { y: H - (fmt === "story" ? 200 : wide ? Math.round(150 * (W / 1200)) : 150) } };
  const top = Math.round(pad * 0.8) + (wide ? 76 : 96);
  const box = { x: pad, y: top, w: W - pad * 2, h: z.foot.y - top - (wide ? 10 : 24) };
  const reveal = !!data.reveal;
  const card = "background:var(--card);color:var(--brown);box-shadow:0 10px 24px rgba(0,0,0,.12)";
  const answer = reveal && data.answer
    ? `<div style="background:${brand.colors.mint};color:#fff;border-radius:.45em;padding:.35em .5em;margin-top:.3em;font-size:.5em;font-weight:900;box-shadow:0 10px 24px rgba(0,0,0,.16)">✓ ${esc(pick(data.answer, one))}</div>
       ${data.explanation ? `<div style="${card};border-radius:.45em;padding:.35em .5em;margin-top:.25em;font-size:.4em;font-weight:700;line-height:1.35;display:flex;gap:.4em"><div style="flex:none">💡</div><div>${pairHtml(data.explanation, lang, { subScale: 0.85 })}</div></div>` : ""}`
    : "";
  const chip = `<div><div class="chip" style="margin-top:.45em;font-size:.34em;background:var(--card);color:var(--brown)">${esc(pick(reveal ? CHALLENGE_DONE : data.enter || CHALLENGE_ENTER, one))}</div></div>`;
  const facts = !reveal && data.prize ? `<div style="font-size:.32em;font-weight:800;margin-top:.35em;opacity:.95">${esc(pick(data.prize, one))}</div>` : "";
  const inner = `<div style="margin:auto 0">${textLines(reveal ? data.answerHook || CHALLENGE_ANSWER : data.hook || CHALLENGE_HOOK, lang, { size: 0.58, em: true })}
  <div style="${card};border-radius:.5em;padding:.45em .55em;margin-top:.3em;font-size:.5em;font-weight:800;line-height:1.3">${pairHtml(data.question, lang)}</div>
  ${answer}${facts}${chip}</div>`;
  const body = `${decorations(W, H)}${header(z, { ...data, eyebrow: data.eyebrow || (data.title ? `🏆 ${typeof data.title === "string" ? data.title : pick(data.title, one)}` : "") })}
${fitZone(box, base, inner)}
${footer(z, data)}`;
  return page({ width: W, height: H, mood: data.mood || (reveal ? "jungle" : "galaxy"), body });
}

export const POSTER_TEMPLATES = {
  puzzle: {
    render: puzzle,
    description: "\"Can your child solve this?\" puzzle: question card + 2-4 options; with reveal true the right option turns green with ✓ and a one-line explanation (the solution slide). With trap = a wrong option's key (reveal false), that option turns red with ✗ and trapWhy says why it's tempting (\"the common trap\" slide). chip replaces the line under the question (\"\" hides it). Original questions only, answer checked twice.",
    fields: ["question*", "options[{key, text}] (2-4)*", "answer (option key, needed for reveal)", "explanation", "reveal (false = question slide)", "trap (a wrong option's key: the common-trap slide)", "trapWhy (why it's tempting, one line)", "chip (the line under the question; \"\" = none)", "cls (e.g. Class 4)", "subject", "eyebrow (e.g. \"Puzzle of the week #12 · Class 4 Maths\")", "hook", "mood", "cta"],
  },
  poll: {
    render: poll,
    description: "📊 Story poll picture (story format): \"Quick poll\", the question and an empty box where the owner adds Instagram's poll sticker by hand (the API can't add stickers). No options on the picture: the sticker shows them.",
    fields: ["question*", "cls", "subject", "eyebrow", "hook", "tap (the line above the sticker box)", "mood", "cta"],
  },
  spotlight: {
    render: spotlight,
    description: "Feature spotlight: headline, sub line, up to 4 tick chips, one screenshot in a device frame.",
    fields: ["headline*", "sub", "eyebrow", "bullets[]", "screen (asset id)", "mood", "cta"],
  },
  exam: {
    render: exam,
    description: "Exam spotlight: exam tag + classes, headline, up to 3 stat cards (filled from the live catalog), screenshot, exam disclaimer.",
    fields: ["exam (catalog name/slug)*", "headline*", "sub", "stats[] (auto)", "screen", "mood", "cta"],
  },
  baba: {
    render: baba,
    description: "Baba the AI tutor: headline, Baba avatar with a speech bubble line, chat screenshot.",
    fields: ["headline*", "quote", "sub", "screen", "mood", "cta"],
  },
  tip: {
    render: tip,
    description: "Text-only tip / quote of the day for parents: big emoji, headline, short body.",
    fields: ["headline*", "body", "emoji", "mood", "cta"],
  },
  steps: {
    render: steps,
    description: "How it works: headline + 3 numbered steps (defaults to the site's sign-up steps).",
    fields: ["headline*", "steps[{title,text}] (defaults)", "mood", "cta"],
  },
  family: {
    render: family,
    description: "Family hero: someone from Family photos (photo or cartoon) big, headline, optional app screen beside them. Every other template also takes `people` as stickers.",
    fields: ["headline*", "sub", "people[{person, style: cartoon|photo}]*", "screen", "mood", "cta", "peopleLabels (default true)"],
  },
  whatson: {
    render: whatson,
    description: "What's on at SkillStar: a headline and up to 4 cards (emoji, title, one line) for what's live (Talent Exam, festival bonus or wishes banner, grand test, open challenge) or one feature. Facts and dates only from studio_brief.live / the brief; credits never rupees, no countdowns.",
    fields: ["headline (default \"What's on at SkillStar\")", "sub", "items[{emoji, title, text}] (1-4)*", "eyebrow", "mood", "cta"],
  },
  challenge: {
    render: challenge,
    description: "The monthly SkillStar challenge: the question + \"Comment your answer + your SkillStar ID\" (and an optional prize line from SkillStar), or with reveal true the answer, a one-line explanation and \"Winners have been messaged\". Never names a winner; never asks for likes, follows or shares.",
    fields: ["question*", "title (the challenge's)", "prize (e.g. \"50 credits for up to 3 winners\")", "reveal (true = the answer post)", "answer (needed for reveal)", "explanation", "hook", "mood", "cta"],
  },
  scene: {
    render: scene,
    description: "Full-picture poster: a photo, an AI-made background or an app picture behind a headline, one line and up to 4 chips.",
    fields: ["headline*", "sub", "eyebrow", "bullets[]", "background (asset id of a picture without words)", "art (see the art list, instead of background)", "words (top | bottom)", "focus (CSS object-position, e.g. 50% 20%)", "cta"],
  },
  heritage: {
    render: heritage,
    description: "Painted heritage poster: gilded frame, a framed painting on top, words below in the display font. Tips (steps), greetings, events (facts), news and milestones (number).",
    fields: ["headline*", "kicker (small line on top)", "number (e.g. \"1,000\")", "body", "steps[] (numbered) or bullets[]", "facts[{title, text}] (1-3)", "pill (button line)", "art (see the art list)", "palette (a mood)", "background (asset id of a picture to fill the poster)"],
  },
  duo: {
    render: duo,
    description: "Two phones side by side (e.g. parent view + child view) with labels.",
    fields: ["headline*", "sub", "screens[2]*", "labels[2]", "mood", "cta"],
  },
};

// Which templates the current app can use: SkillStar's exam, Baba and challenge posters need its features.
const NEEDS = { exam: "exams", baba: "exams", whatson: "content", challenge: "content", family: "family", heritage: "heritage" };
export const postersFor = () => Object.fromEntries(Object.entries(POSTER_TEMPLATES).filter(([k]) => !NEEDS[k] || has(NEEDS[k])));
