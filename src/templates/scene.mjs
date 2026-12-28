// Full-picture poster for any app: a photo, an AI background or an app picture behind the words.
// The picture never carries text; every word is drawn here.
import { artUrl, brand, FORMATS, pick } from "../brand.mjs";
import { ctaRow, esc, fitZone, logo, page } from "./parts.mjs";

export function scene(data, fmt) {
  const { width: W, height: H } = FORMATS[fmt];
  const lang = data.lang === "both" ? "ml" : data.lang;
  const t = (v) => esc(pick(v, lang));
  const wide = W / H > 1.2;
  const src = data.background?.url || artUrl(data.art);
  const pad = wide ? Math.round(H * 0.08) : 72;
  const top = fmt === "story" ? 220 : pad;
  const foot = fmt === "story" ? 420 : wide ? Math.round(H * 0.22) : 240;
  const high = data.words === "top";
  const box = wide ? { x: pad, y: top + 70, w: Math.round(W * 0.56), h: H - top - 70 - foot } : { x: pad, y: high ? top + 90 : Math.round(H * 0.42), w: W - pad * 2, h: high ? Math.round(H * 0.36) : H - Math.round(H * 0.42) - foot };
  const shade = wide ? "90deg,rgba(8,10,24,.86) 0%,rgba(8,10,24,.62) 45%,rgba(8,10,24,.05) 100%" : high ? "180deg,rgba(8,10,24,.86) 0%,rgba(8,10,24,.6) 40%,rgba(8,10,24,0) 62%,rgba(8,10,24,.72) 100%" : "180deg,rgba(8,10,24,.25) 0%,rgba(8,10,24,0) 28%,rgba(8,10,24,.72) 56%,rgba(8,10,24,.92) 100%";
  const bullets = (data.bullets || []).slice(0, 4);
  const inner = `<div style="margin:${high || wide ? "0" : "auto 0 0"};color:#fff;display:flex;flex-direction:column;gap:.28em;align-items:flex-start">
${data.eyebrow || data.kicker ? `<div class="chip" style="font-size:.34em;background:${brand.colors.accent || brand.colors.orange};color:#1b1b1b">${t(data.eyebrow || data.kicker)}</div>` : ""}
<div class="head" style="font-size:1em;text-wrap:balance">${t(data.headline)}</div>
${data.sub || data.body ? `<div class="sub" style="font-size:.42em;font-weight:600;max-width:24em">${t(data.sub || data.body)}</div>` : ""}
${bullets.length ? `<div style="display:flex;flex-wrap:wrap;gap:.4em;font-size:.32em">${bullets.map((b) => `<div class="chip" style="color:#fff">✓ ${t(b)}</div>`).join("")}</div>` : ""}</div>`;
  const body = `${src ? `<img src="${esc(src)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:${esc(data.focus || "50% 30%")}">` : ""}
<div style="position:absolute;inset:0;background:linear-gradient(${shade})"></div>
<div style="position:absolute;left:${pad}px;top:${top}px;z-index:8">${logo({ height: wide ? 44 : 56 })}</div>
${fitZone(box, wide ? Math.round(H * 0.12) : fmt === "square" ? 86 : 100, inner)}
<div style="position:absolute;left:${pad}px;right:${pad}px;bottom:${fmt === "story" ? 230 : Math.round(pad * 0.7)}px;z-index:8;color:#fff">${ctaRow(pick(data.cta || brand.cta, lang), wide ? 26 : 34)}</div>`;
  return page({ width: W, height: H, mood: data.mood, body });
}
