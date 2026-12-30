// render_poster: template + copy + real screens → exact-size PNGs (plus JPEG
// twins, which Instagram needs) in library/renders/<date>-<slug>/.
import { createHash } from "node:crypto";
import path from "node:path";

import { FORMATS } from "./brand.mjs";
import { paths, relLibrary } from "./config.mjs";
import { examStats, findExam, loadClaims } from "./facts.mjs";
import { addAsset, resolveAsset } from "./library.mjs";
import { persist } from "./storage.mjs";
import { resolvePeople } from "./peopleRefs.mjs";
import { renderImage } from "./render.mjs";
import { POSTER_TEMPLATES } from "./templates/posters.mjs";

// At most 40 characters. A longer name keeps a code made from all of it: cut off, "…-1" and "…-2"
// became the same folder, and each slide of a carousel overwrote the one before.
export function slugify(s) {
  const slug = String(s || "post").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "post";
  if (slug.length <= 40) return slug;
  return `${slug.slice(0, 33).replace(/-+$/, "")}-${createHash("sha1").update(slug).digest("hex").slice(0, 6)}`;
}

const today = () => new Date().toISOString().slice(0, 10);

async function prepare(template, data) {
  const d = { ...data };
  if (d.screen) d.screen = await resolveAsset(d.screen);
  if (d.background) d.background = await resolveAsset(d.background);
  if (Array.isArray(d.screens)) d.screens = await Promise.all(d.screens.map(resolveAsset));
  if (d.people) d.people = await resolvePeople(d.people);
  if (template === "family" && !d.people?.length) throw new Error("The family template needs people, e.g. [{ person: \"raba\", style: \"cartoon\" }].");
  if (template === "exam") {
    const exam = d.exam && typeof d.exam === "string" ? await findExam(d.exam) : d.exam;
    if (!exam) throw new Error(`Unknown exam: ${data.exam}. Use a name from studio_brief's exam list.`);
    if (!exam.live) throw new Error(`${exam.name} can't be promoted (no live content yet, or a competitor's exam). Pick an advertisable exam from studio_brief.`);
    d.exam = { short: exam.name, name: exam.fullName, classes: exam.classes };
    if (!d.stats) d.stats = examStats(exam);
    d._examFacts = exam;
  }
  if (template === "puzzle") {
    const opts = Array.isArray(d.options) ? d.options : [];
    if (!d.question) throw new Error("The puzzle template needs a question.");
    if (opts.length < 2 || opts.length > 4 || opts.some((o) => !o?.key || !o?.text)) throw new Error("The puzzle template needs 2-4 options, each { key: \"A\", text: \"…\" }.");
    const keys = opts.map((o) => String(o.key).trim().toUpperCase());
    if (new Set(keys).size !== keys.length) throw new Error("Puzzle option keys must be different (A, B, C, D).");
    if (d.reveal && !keys.includes(String(d.answer || "").trim().toUpperCase())) throw new Error(`The answer slide needs answer = one of the option keys (${keys.join(", ")}).`);
  }
  if (template === "whatson") {
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length || items.length > 4 || items.some((it) => !it?.title)) throw new Error("The whatson template needs 1-4 items, each { emoji, title, text }.");
  }
  if (template === "challenge") {
    if (!d.question) throw new Error("The challenge template needs the question.");
    if (d.reveal && !d.answer) throw new Error("The challenge answer post needs answer.");
  }
  if (template === "steps" && !d.steps) {
    const claims = await loadClaims();
    if (!claims.steps.length) throw new Error("The steps template needs steps: [{ title, text }] (2-4).");
    d.steps = claims.steps.map((s, i) => ({ title: { en: s.title, ml: STEPS_ML[i]?.title }, text: { en: s.text, ml: STEPS_ML[i]?.text } }));
  }
  return d;
}

// Malayalam versions of the site's three sign-up steps (copy.js STEPS).
const STEPS_ML = [
  { title: "കുടുംബ അക്കൗണ്ട് തുടങ്ങൂ", text: "ഇമെയിലോ Google-ഓ ഉപയോഗിച്ച് ഒരു മിനിറ്റിൽ സൗജന്യമായി ചേരാം, തുടങ്ങാൻ വെൽക്കം ക്രെഡിറ്റുകളും കിട്ടും." },
  { title: "കുട്ടികളെ ചേർക്കൂ", text: "പേര്, ജനനത്തീയതി, ക്ലാസ് — പിന്നെ അവർക്കിഷ്ടമുള്ള ലോകം: സ്പേസ്, ജംഗിൾ, ഓഷ്യൻ..." },
  { title: "കളിച്ച് പഠിച്ച് വളരട്ടെ", text: "വിഷയങ്ങൾ പഠിക്കാം, ബബയോടൊപ്പം സംശയം തീർക്കാം, മോക്ക് ടെസ്റ്റുകൾ എഴുതാം — ഒപ്പം സ്റ്റാറുകളും ബാഡ്ജുകളും." },
];

export async function renderPoster({ template, data = {}, formats = ["portrait"], langs, name, outDir }) {
  const tpl = POSTER_TEMPLATES[template];
  if (!tpl) throw new Error(`Unknown template "${template}". Templates: ${Object.keys(POSTER_TEMPLATES).join(", ")}`);
  const bad = formats.filter((f) => !FORMATS[f]);
  if (bad.length) throw new Error(`Unknown format(s): ${bad.join(", ")}. Formats: ${Object.keys(FORMATS).join(", ")}`);
  const languages = langs?.length ? langs : [data.lang || "en"];
  const prepared = await prepare(template, data);
  const dir = outDir || path.join(paths.renders, `${today()}-${slugify(name || (typeof data.headline === "string" ? data.headline : data.headline?.en) || template)}`);

  const files = [];
  for (const lang of languages) {
    for (const fmt of formats) {
      const html = tpl.render({ ...prepared, lang }, fmt);
      const out = path.join(dir, `${template}-${fmt}-${lang}.png`);
      const { width, height } = FORMATS[fmt];
      const res = await renderImage(html, { width, height, out, jpeg: true });
      await addAsset(relLibrary(out), { source: "render", scene: path.basename(dir), title: `${template} ${fmt} ${lang}`, extra: { template, format: fmt, lang, spec: { template, data, format: fmt, lang, name: name || null } } });
      if (res.jpegOut) await persist(relLibrary(res.jpegOut));
      files.push({
        id: relLibrary(out),
        jpeg: res.jpegOut ? relLibrary(res.jpegOut) : null,
        format: fmt,
        lang,
        width,
        height,
        missingImages: res.missingImages,
      });
    }
  }
  return { dir: relLibrary(dir), files, exam: prepared._examFacts || null };
}
