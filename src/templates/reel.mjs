// The reel page: every scene is a layer, and window.__seek(t) poses the whole
// page for time t (seconds) without CSS animations, so each frame is exact and
// repeatable. The video engine screenshots one frame per step.
import { BABA_SVG, aiLabel, ctaRow, decorations, device, disclaimer, esc, logo, page, personHtml, textLines } from "./parts.mjs";
import { brand, moodOf, pick } from "../brand.mjs";

const FADE = 0.35;

function layout(W, H) {
  const vertical = H > W * 1.2;
  const square = !vertical && Math.abs(W - H) < 50;
  return { vertical, square, wide: !vertical && !square, pad: Math.round(Math.min(W, H) * 0.066) };
}

function captionBlock(scene, lang, L, W, H) {
  if (!scene.caption) return "";
  const size = L.vertical ? 76 : L.square ? 60 : 64;
  const box = L.wide
    ? `left:${L.pad}px;top:${Math.round(H * 0.22)}px;width:${Math.round(W * 0.42)}px;height:${Math.round(H * 0.56)}px`
    : `left:${L.pad}px;right:${L.pad}px;top:${L.vertical ? 170 : 110}px;height:${L.vertical ? 380 : 250}px`;
  return `<div class="cap" style="position:absolute;${box};z-index:8;display:flex;flex-direction:column;justify-content:${L.wide ? "center" : "flex-start"}">
  ${textLines(scene.caption, lang, { size, subSize: Math.round(size * 0.52), style: `max-height:${L.vertical ? 300 : 200}px;overflow:hidden` })}</div>`;
}

function deviceLayer(scene, L, W, H) {
  const asset = scene._asset;
  if (!asset) return "";
  const frame = scene.frame || (asset.device === "desktop" || (asset.isVideo && asset.device !== "phone") ? "browser" : asset.device === "tablet" ? "tablet" : "phone");
  let box;
  if (L.wide) box = frame === "browser" ? { left: W * 0.47, top: H * 0.16, width: W * 0.48 } : { left: W * 0.6, top: H * 0.07, width: W * 0.26 };
  else if (L.vertical) box = frame === "browser" ? { left: L.pad, top: H * 0.36, width: W - L.pad * 2 } : { left: W * 0.17, top: H * 0.31, width: W * 0.66 };
  else box = frame === "browser" ? { left: L.pad, top: H * 0.33, width: W - L.pad * 2 } : { left: W * 0.29, top: H * 0.3, width: W * 0.42 };
  return `<div class="dev" style="position:absolute;left:${Math.round(box.left)}px;top:${Math.round(box.top)}px;width:${Math.round(box.width)}px;z-index:5;transform-origin:50% 0%">${device(asset, { frame })}</div>`;
}

// ── Hands: ten fingers, numbered 1-10 from the left pinky to the right pinky (owner's request
// 2026-11-23: finger tricks like the 9 times table). Each step folds the fingers in `down`; with
// exactly one finger down (and split not false) it shows how many fingers stand on each side of it.
const HAND = { L: 228, R: 772, base: 450, palmY: 410, w: 54 };
export const FINGERS = (() => {
  const straight = (n, c, dx, h) => ({ n, x: c + dx, h, angle: 0, bx: c + dx, by: HAND.base });
  const thumb = (n, c, side) => ({ n, thumb: true, angle: 38 * side, h: 150, bx: c + 118 * side, by: 520 });
  return [
    straight(1, HAND.L, -100, 140), straight(2, HAND.L, -45, 195), straight(3, HAND.L, 12, 220), straight(4, HAND.L, 68, 190), thumb(5, HAND.L, 1),
    thumb(6, HAND.R, -1), straight(7, HAND.R, -68, 190), straight(8, HAND.R, -12, 220), straight(9, HAND.R, 45, 195), straight(10, HAND.R, 100, 140),
  ].map((f) => {
    const rad = (f.angle * Math.PI) / 180;
    const tip = f.h + 34;
    return { ...f, labelX: Math.round(f.bx + Math.sin(rad) * tip), labelY: Math.round(f.by - Math.cos(rad) * tip), minScale: f.thumb ? 0.4 : 120 / (f.h + 50) };
  });
})();

/** The fingers down in a step, as whole numbers 1-10. */
export const downOf = (step) => [...new Set((Array.isArray(step?.down) ? step.down : step?.down != null ? [step.down] : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 10))];

/** One finger down → the fingers standing on each side of it ({left, right, leftX, rightX}), else null. */
export function splitOf(step, scene = {}) {
  const down = downOf(step);
  if (scene.split === false || step?.split === false || down.length !== 1) return null;
  const k = down[0];
  const xs = (from, to) => FINGERS.filter((f) => f.n >= from && f.n <= to).map((f) => f.labelX);
  const mid = (a, fallback) => (a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : fallback);
  const at = FINGERS[k - 1].labelX;
  const left = xs(1, k - 1);
  const right = xs(k + 1, 10);
  return { left: k - 1, right: 10 - k, leftX: mid(left, at - 90), rightX: mid(right, at + 90), leftSpan: left.length ? [Math.min(...left), Math.max(...left)] : null, rightSpan: right.length ? [Math.min(...right), Math.max(...right)] : null };
}

function handsSvg(scene, lang) {
  const steps = scene.steps || [];
  const fingers = FINGERS.map((f) => {
    const nail = `<rect class="nail" x="${-HAND.w / 2 + 12}" y="${-f.h + 8}" width="${HAND.w - 24}" height="30" rx="12" fill="#FBE3CF"/>`;
    const finger = `<g class="fg" data-f="${f.n}" data-min="${f.minScale.toFixed(3)}" style="transform-box:fill-box;transform-origin:50% 100%"><rect class="skin" x="${-HAND.w / 2}" y="${-f.h}" width="${HAND.w}" height="${f.h + 50}" rx="${HAND.w / 2}" fill="#F2B98A" stroke="#C98A5B" stroke-width="4"/>${nail}</g>`;
    return `<g transform="translate(${f.bx} ${f.by}) rotate(${f.angle})">${finger}</g>`;
  }).join("");
  const palms = [HAND.L, HAND.R].map((c) => `<rect x="${c - 135}" y="${HAND.palmY}" width="270" height="290" rx="100" fill="#F2B98A" stroke="#C98A5B" stroke-width="4"/>`).join("");
  const numbers = scene.numbers === false ? "" : FINGERS.map((f) => `<text class="fnum" data-f="${f.n}" x="${f.labelX}" y="${f.labelY}" text-anchor="middle" font-size="40" font-weight="900" fill="#4A2C1A">${f.n}</text>`).join("");
  const labels = Array.isArray(scene.splitLabels) ? scene.splitLabels.map((l) => pick(l, lang === "both" ? "ml" : lang)) : [];
  const pill = (x, n, colour, label) => `<circle cx="${x}" cy="62" r="50" fill="${colour}"/><text x="${x}" y="80" text-anchor="middle" font-size="54" font-weight="900" fill="#fff">${n}</text>${label ? `<text x="${x}" y="142" text-anchor="middle" font-size="30" font-weight="800" fill="${colour}">${esc(label)}</text>` : ""}`;
  const band = (span, colour) => (span ? `<rect x="${span[0] - 40}" y="160" width="${span[1] - span[0] + 80}" height="560" rx="40" fill="${colour}" opacity=".14"/>` : "");
  const splits = steps.map((st, k) => {
    const s = splitOf(st, scene);
    if (!s) return "";
    return `<g class="hsplit" data-i="${k}" opacity="0">${band(s.leftSpan, "#FF8A3D")}${band(s.rightSpan, "#5B5BD6")}${pill(s.leftX, s.left, "#FF8A3D", labels[0])}${pill(s.rightX, s.right, "#5B5BD6", labels[1])}</g>`;
  }).join("");
  return `<svg viewBox="0 0 1000 720" width="100%" style="display:block;overflow:visible">${splits}${fingers}${palms}${numbers}</svg>`;
}

function stepHeader(scene, lang, L, W, H) {
  const head = scene.headline || scene.caption;
  if (!head) return "";
  return `<div class="pop" style="position:absolute;left:${L.pad}px;right:${L.pad}px;top:${L.vertical ? 150 : 70}px;height:${Math.round(H * (L.vertical ? 0.13 : 0.16))}px;display:flex;flex-direction:column;justify-content:center;text-align:center;z-index:8">
  ${textLines(head, lang, { size: L.vertical ? 74 : 56 })}
  ${scene.sub ? `<div style="margin-top:12px">${textLines(scene.sub, lang, { cls: "sub", size: L.vertical ? 38 : 30, fit: false })}</div>` : ""}</div>`;
}

function handsScene(scene, lang, L, W, H) {
  const width = L.vertical ? W - L.pad * 2 : Math.round(W * 0.46);
  const top = Math.round(H * (L.vertical ? 0.24 : 0.28));
  const svgH = Math.round(width * 0.72);
  const textTop = top + svgH + (L.vertical ? 30 : 0);
  const texts = (scene.steps || []).map((st, k) => (st.text
    ? `<div class="hstep" data-i="${k}" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;opacity:0">
  <div style="background:var(--card);color:var(--brown);border-radius:32px;padding:18px 36px;box-shadow:0 14px 30px rgba(0,0,0,.18);max-width:100%">${textLines(st.text, lang, { size: L.vertical ? 92 : 64 })}</div></div>`
    : "")).join("");
  const textBox = L.wide
    ? `left:${Math.round(W * 0.54)}px;right:${L.pad}px;top:${Math.round(H * 0.3)}px;height:${Math.round(H * 0.4)}px`
    : `left:${L.pad}px;right:${L.pad}px;top:${textTop}px;height:${Math.round(H * 0.17)}px`;
  return `${decorations(W, H)}${stepHeader(scene, lang, L, W, H)}
<div class="hands" style="position:absolute;left:${L.wide ? L.pad : L.pad + Math.round((W - L.pad * 2 - width) / 2)}px;top:${top}px;width:${width}px;z-index:7;background:var(--card);border-radius:44px;padding:${Math.round(width * 0.03)}px;box-sizing:border-box;box-shadow:0 18px 40px rgba(0,0,0,.18)">${handsSvg(scene, lang)}</div>
<div style="position:absolute;${textBox};z-index:8">${texts}</div>`;
}

// ── Board: a written method or a memory hook, one line at a time; earlier lines stay, the newest is highlighted.
function boardScene(scene, lang, L, W, H) {
  const lines = scene.lines || [];
  const n = lines.length;
  const size = Math.round((L.vertical ? 1 : 0.68) * (n <= 3 ? 76 : n <= 5 ? 64 : 52));
  const rows = lines.map((ln, k) => {
    const t = typeof ln === "object" && ln && !ln.en && !ln.ml ? ln.text : ln;
    return `<div class="bline" data-i="${k}" style="opacity:0;border-radius:22px;padding:12px 22px;transform-origin:0 50%">${textLines(t, lang, { size, fit: false })}</div>`;
  }).join("");
  const top = Math.round(H * (L.vertical ? 0.25 : 0.27));
  return `${decorations(W, H)}${stepHeader(scene, lang, L, W, H)}
<div style="position:absolute;left:${L.pad}px;right:${L.pad}px;top:${top}px;max-height:${Math.round(H * (L.vertical ? 0.55 : 0.65))}px;z-index:7;background:var(--card);color:var(--brown);border-radius:44px;padding:${L.vertical ? 44 : 30}px;box-sizing:border-box;box-shadow:0 18px 40px rgba(0,0,0,.18);display:flex;flex-direction:column;justify-content:center;gap:${L.vertical ? 18 : 10}px;overflow:hidden">${rows}</div>`;
}

// ── UGC: a person talking to the camera, with the app beside them. layout: "pip" (the person fills the
// frame, the app sits in a corner), "split" (person above, app below) or "full" (the person only).
// `hook` is the big line of the first seconds, `lines` the subtitles, `label` the disclosure.
function ugcScene(scene, lang, L, W, H) {
  const mode = scene._screen ? scene.layout || "pip" : "full";
  const t = (v) => esc(pick(v, lang === "both" ? "ml" : lang));
  const face = (style) => `<video class="clipv" src="${esc(scene._asset.url)}" muted playsinline preload="auto" style="position:absolute;object-fit:cover;object-position:${esc(scene.focus || "50% 35%")};${style}"></video>`;
  const app = scene._screen;
  const start = Number(scene.screenStart || 0);
  const media = !app ? "" : device({ ...app }, { frame: app.device === "desktop" ? "browser" : "phone" }).replace("<video ", `<video data-start="${start}" `);
  let base;
  if (mode === "split") {
    const cut = Math.round(H * (L.vertical ? 0.5 : 1));
    base = L.vertical
      ? `${face(`left:0;top:0;width:100%;height:${cut}px`)}<div style="position:absolute;left:0;right:0;top:${cut}px;bottom:0;overflow:hidden"><div class="dev" style="position:absolute;left:${Math.round(W * 0.21)}px;top:${Math.round(H * 0.05)}px;width:${Math.round(W * 0.58)}px;transform-origin:50% 0">${media}</div></div>`
      : `${face(`left:0;top:0;width:55%;height:100%`)}<div class="dev" style="position:absolute;left:${Math.round(W * 0.64)}px;top:${Math.round(H * 0.08)}px;width:${Math.round(H * 0.42)}px">${media}</div>`;
  } else {
    base = face("inset:0;width:100%;height:100%");
    if (mode === "pip") base += `<div class="dev" style="position:absolute;right:${L.pad}px;top:${Math.round(H * (L.vertical ? 0.235 : 0.12))}px;width:${Math.round(W * (L.vertical ? 0.34 : 0.2))}px;z-index:6;filter:drop-shadow(0 18px 40px rgba(0,0,0,.45))">${media}</div>`;
  }
  const size = L.vertical ? 56 : 42;
  const low = mode === "split" && L.vertical ? Math.round(H * 0.4) : Math.round(H * (L.vertical ? 0.68 : 0.76));
  const lines = (scene.lines || []).map((ln, i) => `<div class="line" data-i="${i}" style="position:absolute;left:${L.pad}px;right:${L.pad}px;top:${low}px;text-align:center;opacity:0;z-index:9">
  <span style="display:inline;background:rgba(0,0,0,.74);color:#fff;border-radius:14px;padding:8px 18px;font-weight:900;font-size:${size}px;line-height:1.5;-webkit-box-decoration-break:clone;box-decoration-break:clone">${t(typeof ln === "object" && ln.text !== undefined ? ln.text : ln)}</span></div>`).join("");
  const hook = scene.hook
    ? `<div class="ughook" data-until="${Number(scene.hookSeconds || 3)}" style="position:absolute;left:${L.pad}px;right:${L.pad}px;top:${Math.round(H * (L.vertical ? 0.13 : 0.08))}px;z-index:10;text-align:center"><span class="head" style="display:inline-block;background:#fff;color:#111;border-radius:22px;padding:18px 28px;font-size:${L.vertical ? 66 : 48}px;line-height:1.18;box-shadow:0 14px 34px rgba(0,0,0,.35)">${t(scene.hook)}</span></div>`
    : "";
  const label = scene.label ? `<div style="position:absolute;left:${L.pad}px;top:${Math.round(H * (L.vertical ? 0.075 : 0.03))}px;z-index:11;background:rgba(0,0,0,.6);color:#fff;border-radius:999px;padding:8px 20px;font-weight:800;font-size:${L.vertical ? 30 : 24}px">${t(scene.label)}</div>` : "";
  return `${base}${lines}${hook}${label}${scene.presenter === "ai" ? aiLabel(lang, `top:${Math.round(H * 0.075)}px;right:${L.pad}px`) : ""}`;
}

function sceneHtml(scene, i, ctx) {
  const { W, H, lang, L } = ctx;
  const id = `s${i}`;
  let inner = "";
  if (scene.type === "title" || scene.type === "text") {
    const size = L.vertical ? 112 : L.square ? 92 : 96;
    inner = `${decorations(W, H)}
<div style="position:absolute;left:${L.pad}px;top:${L.pad}px;z-index:9">${logo({ height: L.vertical ? 64 : 52 })}</div>
<div class="pop" style="position:absolute;left:${L.pad}px;right:${L.pad}px;top:${Math.round(H * (L.vertical ? 0.28 : 0.22))}px;bottom:${Math.round(H * 0.2)}px;display:flex;flex-direction:column;justify-content:center;z-index:8">
  ${scene.emoji ? `<div style="font-size:${size * 1.5}px;line-height:1;margin-bottom:24px">${esc(scene.emoji)}</div>` : ""}
  ${scene.baba ? `<div style="width:${size * 1.8}px;height:${size * 1.8}px;margin-bottom:28px;border-radius:50%;box-shadow:0 14px 30px rgba(0,0,0,.2)">${BABA_SVG}</div>` : ""}
  ${textLines(scene.headline, lang, { size, style: `max-height:${Math.round(H * 0.34)}px;overflow:hidden` })}
  ${scene.sub ? `<div style="margin-top:24px">${textLines(scene.sub, lang, { cls: "sub", size: Math.round(size * 0.42), fit: false })}</div>` : ""}
</div>`;
  } else if (scene.type === "screen") {
    const st = scene._sticker;
    const sz = L.vertical ? 300 : 220;
    const sticker = st ? `<div class="stk" style="position:absolute;left:${L.pad}px;bottom:${Math.round(H * (L.vertical ? 0.14 : 0.08))}px;z-index:9;transform-origin:50% 100%">${personHtml(st, { size: sz, cutoutHeight: Math.round(sz * 1.6), label: scene.stickerLabel !== false })}</div>` : "";
    inner = `${decorations(W, H)}${captionBlock(scene, lang, L, W, H)}${deviceLayer(scene, L, W, H)}${sticker}`;
  } else if (scene.type === "person") {
    const people = scene._people || [];
    const heroH = Math.round(H * (L.vertical ? 0.52 : 0.6));
    const size = Math.round(Math.min(W * (L.wide ? 0.32 : 0.62), heroH * 0.9) * (people.length > 1 ? 0.78 : 1));
    const heroes = people
      .map((p) => personHtml(p, { size, cutoutHeight: Math.round(heroH * (people.length > 1 ? 0.85 : 1)), label: scene.label !== false }))
      .join(`<div style="width:${Math.round(W * 0.02)}px"></div>`);
    // UGC: `lines` are what the person says, shown one after another as subtitles
    // (timed evenly, or by each line's own `at` seconds), while they "talk" (bob).
    const lines = (scene.lines || []).map((ln, i) => {
      const t = typeof ln === "object" && !ln.en && !ln.ml ? ln.text : ln;
      const both = lang === "both" && typeof t === "object" && t.en && t.ml;
      const main = typeof t === "string" ? t : lang === "en" ? t.en || t.ml : t.ml || t.en;
      return `<div class="line" data-i="${i}" style="position:absolute;left:${L.pad}px;right:${L.pad}px;top:${L.vertical ? 210 : 120}px;text-align:center;opacity:0;z-index:9">
  <span style="display:inline-block;background:var(--card);color:var(--brown);border-radius:28px;padding:18px 28px;font-weight:900;font-size:${L.vertical ? 58 : 44}px;line-height:1.3;box-shadow:0 12px 30px rgba(0,0,0,.18)">${esc(main)}</span>
  ${both ? `<div style="margin-top:12px"><span style="display:inline-block;background:rgba(0,0,0,.55);color:#fff;border-radius:16px;padding:8px 18px;font-weight:800;font-size:${L.vertical ? 34 : 28}px">${esc(t.en)}</span></div>` : ""}</div>`;
    });
    inner = `${decorations(W, H)}${lines.length ? lines.join("") : captionBlock(scene, lang, L, W, H)}
<div class="hero" style="position:absolute;left:0;right:0;${L.wide ? `left:${Math.round(W * 0.48)}px;` : ""}bottom:${Math.round(H * (L.vertical ? 0.1 : 0.08))}px;display:flex;justify-content:center;align-items:flex-end;z-index:7;transform-origin:50% 100%">${heroes}</div>`;
  } else if (scene.type === "clip") {
    const a = scene._asset;
    if (scene.fullBleed !== false && a?.device !== "desktop") {
      const sub = scene.caption
        ? `<div style="position:absolute;left:${L.pad}px;right:${L.pad}px;bottom:${Math.round(H * (L.vertical ? 0.22 : 0.1))}px;z-index:9;text-align:center">
  <span style="display:inline-block;background:rgba(0,0,0,.62);color:#fff;border-radius:18px;padding:14px 22px;font-weight:900;font-size:${L.vertical ? 52 : 40}px;line-height:1.3">${esc(pick(scene.caption, lang === "both" ? "ml" : lang))}</span>
  ${lang === "both" && typeof scene.caption === "object" && scene.caption.en && scene.caption.ml ? `<div style="margin-top:10px"><span style="display:inline-block;background:rgba(0,0,0,.5);color:#fff;border-radius:14px;padding:8px 16px;font-weight:800;font-size:${L.vertical ? 34 : 28}px">${esc(scene.caption.en)}</span></div>` : ""}</div>`
        : "";
      inner = `<video class="clipv" src="${esc(a?.url)}" muted playsinline preload="auto" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video>${sub}
${scene.presenter === "ai" ? aiLabel(lang, `top:${L.pad}px;left:${L.pad}px`) : ""}`;
    } else {
      inner = `${decorations(W, H)}${captionBlock(scene, lang, L, W, H)}${deviceLayer({ ...scene, frame: scene.frame || "browser" }, L, W, H)}`;
    }
  } else if (scene.type === "ugc") {
    inner = ugcScene(scene, lang, L, W, H);
  } else if (scene.type === "hands") {
    inner = handsScene(scene, lang, L, W, H);
  } else if (scene.type === "board") {
    inner = boardScene(scene, lang, L, W, H);
  } else if (scene.type === "endcard") {
    const size = L.vertical ? 96 : 80;
    inner = `${decorations(W, H)}
<div class="pop" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:${L.pad}px;z-index:8;gap:${L.vertical ? 40 : 26}px">
  ${logo({ height: L.vertical ? 110 : 84 })}
  ${textLines(scene.headline || brand.tagline, lang, { size, fit: false })}
  ${ctaRow(pick(scene.cta || brand.cta, lang === "both" ? "ml" : lang), L.vertical ? 46 : 36, { stack: true, align: "center" })}
  ${scene.disclaimer ? `<div style="max-width:${Math.round(W * 0.8)}px;color:inherit">${disclaimer(lang, `font-size:${L.vertical ? 24 : 18}px`)}</div>` : ""}
</div>`;
  }
  return `<section id="${id}" class="scene" style="position:absolute;inset:0;opacity:0;background:${ctx.bg}">${inner}</section>`;
}

const SEEK_SCRIPT = `
const SCENES = window.__SCENES;
const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
window.__seek = async (t) => {
  const waits = [];
  SCENES.forEach((s, i) => {
    const el = document.getElementById("s" + i);
    const lt = t - s.start;
    const on = lt >= -0.0001 && lt < s.duration;
    let op = 0;
    if (on) {
      op = 1;
      if (i > 0 && lt < ${FADE}) op = lt / ${FADE};
      if (i < SCENES.length - 1 && s.duration - lt < ${FADE}) op = Math.min(op, (s.duration - lt) / ${FADE});
    }
    el.style.opacity = op;
    el.style.visibility = op > 0 ? "visible" : "hidden";
    if (!on) return;
    const p = Math.min(1, Math.max(0, lt / s.duration));
    const dev = el.querySelector(".dev");
    if (dev) {
      const enter = ease(lt / 0.7);
      const m = s.motion || "zoom";
      const sc = m === "zoom" ? 1 + 0.07 * p : 1;
      const ty = m === "pan" ? -0.12 * p * dev.offsetHeight : 0;
      dev.style.transform = "translateY(" + ((1 - enter) * 160 + ty) + "px) scale(" + sc + ")";
      dev.style.opacity = enter;
    }
    const cap = el.querySelector(".cap");
    if (cap) {
      const e = ease((lt - 0.15) / 0.5);
      cap.style.opacity = e;
      cap.style.transform = "translateY(" + (1 - e) * 40 + "px)";
    }
    const lineEls = el.querySelectorAll(".line");
    if (lineEls.length) {
      const starts = s.lineStarts || [...lineEls].map((_, k) => (k * s.duration) / lineEls.length);
      let cur = 0;
      starts.forEach((st, k) => { if (lt >= st) cur = k; });
      lineEls.forEach((ln, k) => {
        const e = k === cur ? ease((lt - starts[k]) / 0.3) : 0;
        ln.style.opacity = e;
        ln.style.transform = "translateY(" + (1 - e) * 24 + "px)";
      });
    }
    // Steps (hands / board): the current step by its start; the change eases in over 0.35 s.
    if (s.stepStarts) {
      let cur = 0;
      s.stepStarts.forEach((st, k) => { if (lt >= st) cur = k; });
      const started = lt >= s.stepStarts[0];
      const e = started ? ease((lt - s.stepStarts[cur]) / 0.35) : 0;
      el.querySelectorAll(".hstep, .hsplit").forEach((n) => {
        const k = Number(n.dataset.i);
        const v = started && k === cur ? e : 0;
        n.style.opacity = v;
        if (n.classList.contains("hstep")) n.style.transform = "translateY(" + (1 - v) * 30 + "px) scale(" + (0.94 + 0.06 * v) + ")";
      });
      if (s.steps) {
        const now = started ? (s.steps[cur] || []) : [];
        const before = started && cur > 0 ? (s.steps[cur - 1] || []) : [];
        el.querySelectorAll(".fg").forEach((g) => {
          const f = Number(g.dataset.f);
          const a = before.includes(f);
          const b = now.includes(f);
          const fold = b ? (a ? 1 : e) : a ? 1 - e : 0;
          const min = Number(g.dataset.min);
          g.style.transform = "scaleY(" + (1 - (1 - min) * fold) + ")";
          const skin = g.querySelector(".skin");
          const mix = (x, y) => Math.round(x + (y - x) * fold);
          skin.setAttribute("fill", "rgb(" + mix(242, 205) + "," + mix(185, 146) + "," + mix(138, 104) + ")");
          g.querySelector(".nail").style.opacity = 1 - fold;
          const num = el.querySelector('.fnum[data-f="' + f + '"]');
          if (num) num.style.opacity = 1 - 0.7 * fold;
        });
      }
      el.querySelectorAll(".bline").forEach((n) => {
        const k = Number(n.dataset.i);
        const shown = started && k <= cur;
        const v = !shown ? 0 : k === cur ? e : 1;
        n.style.opacity = !shown ? 0 : k === cur ? v : 0.62;
        n.style.background = shown && k === cur ? "rgba(255,138,61,.16)" : "transparent";
        n.style.transform = "translateX(" + (1 - v) * 40 + "px)";
      });
    }
    const hook = el.querySelector(".ughook");
    if (hook) {
      const until = Number(hook.dataset.until);
      hook.style.opacity = lt < until ? 1 : Math.max(0, 1 - (lt - until) / 0.3);
    }
    const hero = el.querySelector(".hero");
    if (hero) {
      const e = ease(lt / 0.7);
      const bob = lineEls.length ? Math.sin(lt * 7) * 5 + Math.abs(Math.sin(lt * 3.1)) * -8 : Math.sin(lt * 2.4) * 6;
      hero.style.opacity = e;
      hero.style.transform = "translateY(" + ((1 - e) * 120 + bob) + "px) scale(" + (0.9 + 0.1 * e) + ")";
    }
    const stk = el.querySelector(".stk");
    if (stk) {
      const e = ease((lt - 0.45) / 0.45);
      stk.style.opacity = e;
      stk.style.transform = "scale(" + (0.6 + 0.4 * e) + ") rotate(" + (1 - e) * -8 + "deg)";
    }
    const pop = el.querySelector(".pop");
    if (pop) {
      const e = ease(lt / 0.6);
      pop.style.opacity = e;
      pop.style.transform = "scale(" + (0.92 + 0.08 * e) + ")";
    }
    el.querySelectorAll(".deco").forEach((d, k) => {
      d.style.transform = "translate(" + Math.sin(t * 0.6 + k) * 18 + "px," + Math.cos(t * 0.5 + k) * 14 + "px)";
    });
    el.querySelectorAll("video").forEach((v) => {
      const target = (v.dataset.start !== undefined ? Number(v.dataset.start) : s.clipStart || 0) + lt;
      if (Math.abs(v.currentTime - target) > 0.001) {
        waits.push(new Promise((r) => {
          const done = () => requestAnimationFrame(() => requestAnimationFrame(r));
          v.addEventListener("seeked", done, { once: true });
          v.currentTime = Math.min(target, Math.max(0, (v.duration || target) - 0.04));
          setTimeout(r, 1500);
        }));
      }
    });
  });
  await Promise.all(waits);
};
`;

/** The steps of a hands or board scene, as a list (hands: steps, board: lines). */
export const stepsOf = (s) => (s.type === "hands" ? s.steps || [] : s.type === "board" ? s.lines || [] : []);
export const STEP_LEAD = 0.4; // the scene fades in before its first step

// When each step starts inside its scene: the narration's own timing (`_stepStarts`, set by
// render_video), else the scene's time shared evenly after the lead-in.
function stepTiming(s) {
  const steps = stepsOf(s);
  if (!steps.length) return {};
  const starts = Array.isArray(s._stepStarts) && s._stepStarts.length === steps.length
    ? s._stepStarts
    : steps.map((_, k) => STEP_LEAD + (k * Math.max(0.5, s.duration - STEP_LEAD)) / steps.length);
  return { stepStarts: starts, ...(s.type === "hands" ? { steps: steps.map(downOf) } : {}) };
}

export function reelHtml({ storyboard, width: W, height: H }) {
  const lang = storyboard.lang || "en";
  const mood = moodOf(storyboard.mood);
  const L = layout(W, H);
  const ctx = { W, H, lang, L, bg: mood.bg };
  let t = 0;
  const timing = storyboard.scenes.map((s) => {
    const at = (s.lines || []).map((ln) => (typeof ln === "object" && typeof ln.at === "number" ? ln.at : null));
    const item = { start: t, duration: s.duration, motion: s.motion, clipStart: s.clipStart || 0, lineStarts: at.length && at.every((x) => x !== null) ? at : null, ...stepTiming(s) };
    t += s.duration;
    return item;
  });
  const body =
    storyboard.scenes.map((s, i) => sceneHtml(s, i, ctx)).join("\n") +
    (storyboard.aiPresenter && !storyboard.scenes.some((s) => s.presenter === "ai") ? aiLabel(lang, `top:${L.pad}px;right:${L.pad}px`) : "");
  return page({
    width: W,
    height: H,
    mood: storyboard.mood,
    css: `.scene { will-change: opacity; } video { background:#000; }`,
    body,
    script: `window.__SCENES = ${JSON.stringify(timing)};\n${SEEK_SCRIPT}`,
  });
}
