// The pages the merged Studio adds: 🏠 All apps, 🎨 Posters and 🎬 UGC videos. 📱 Phone studio is in
// phone.js, 🏪 Store and 🛠️ SEO tools in store.js. Plain JS, no build step.
import { $, $$, api, app, copy, esc, follow, ICON, lib, page, pageFor, press, sendFile, toast } from "./core.js";
import { screenPicker } from "./phone.js";

export { renderPhone } from "./phone.js";
export { renderSeo, renderStore } from "./store.js";

const when = (d) => (d ? new Date(d).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const lines = (v) => String(v || "").split("\n").map((x) => x.trim()).filter(Boolean);

// ── 🏠 All apps ──────────────────────────────────────────────────────────────
let editing = null; // an app id, "" for a new app, null for the list
export async function renderApps() {
  if (editing !== null) return appForm(editing);
  const o = await api("/overview");
  $("#appsBody").innerHTML = `
    <div class="bar"><h2>All apps</h2><span class="grow"></span><button id="newApp">➕ Add an app</button></div>
    <p class="hint lead">Every app keeps its own calendar, accounts, library, rules, keywords and settings. Nothing is shared between them.</p>
    <div class="cards">${o.apps.map(card).join("")}</div>`;
  $("#newApp").onclick = () => ((editing = ""), renderApps());
  $$("#appsBody [data-edit]").forEach((b) => (b.onclick = () => ((editing = b.dataset.edit), renderApps())));
}
function card(a) {
  const w = a.week || {};
  const go = (tab, label) => `<a href="${pageFor(a.id, tab)}"><button class="ghost sm" type="button">${label}</button></a>`;
  const store = (a.aso?.stores || []).map((s) => `${s.store === "ios" ? "App Store" : "Google Play"} listing ${s.score ? `${s.score}/100` : "not written yet"}`).join(" · ");
  return `<div class="conn appcard"><div class="appcard-h"><img src="/api/apps/${encodeURIComponent(a.id)}/icon" alt=""><div><h3>${esc(a.name)}</h3><span class="hint">${esc(a.site || "no website yet")}</span></div></div>
    ${a.error ? `<div class="checks"><div class="e">${esc(a.error)}</div></div>` : `
    <div>${w.total ? `<b>This week:</b> ${[[w.review, "to review"], [w.approved, "approved"], [w.posted, "posted"], [w.ideas, "ideas"], [w.problems, "failed"]].filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(", ")}` : "Nothing planned this week."}</div>
    <div class="hint">${a.next ? `Next: ${esc(a.next.title)}, ${esc(when(a.next.date))}` : "Nothing approved and waiting."}</div>
    <div class="hint">${a.connected?.length ? `Connected: ${a.connected.map((c) => esc(c.replace("instagram_facebook", "Instagram + Facebook").replace("youtube", "YouTube").replace("linkedin", "LinkedIn").replace("whatsapp", "WhatsApp sharing"))).join(", ")}` : "No accounts connected yet."}</div>
    ${store ? `<div class="hint">${esc(store)}</div>` : ""}
    ${a.waiting?.comments || a.waiting?.reviews ? `<div><span class="st draft">${[a.waiting.comments && `${a.waiting.comments} comments`, a.waiting.reviews && `${a.waiting.reviews} reviews`].filter(Boolean).join(", ")} waiting</span></div>` : ""}`}
    <div class="inline"><a href="${pageFor(a.id, "calendar")}"><button type="button">Open</button></a>${go("posters", "🎨 Poster")}${go("store", "🏪 Store")}<button class="ghost sm" type="button" data-edit="${esc(a.id)}">✏️ Edit</button></div></div>`;
}

async function appForm(id) {
  const [o, got] = await Promise.all([api("/overview"), id ? api(`/apps/${id}`) : { profile: {}, inRepo: false }]);
  const p = got.profile;
  const val = (v) => esc(typeof v === "object" && v ? v.en || "" : v || "");
  const f = (key, label, v, extra = "") => `<label class="field"><span>${label}</span><input data-k="${key}" value="${val(v)}" ${extra}></label>`;
  const area = (key, label, v, hint = "", rows = 3) => `<label class="field"><span>${label}</span><textarea data-k="${key}" rows="${rows}" style="min-height:0">${val(v)}</textarea>${hint ? `<span class="hint" style="text-transform:none;letter-spacing:0;font-weight:400">${hint}</span>` : ""}</label>`;
  $("#appsBody").innerHTML = `
    <div class="bar"><button class="ghost" id="back">‹ All apps</button><h2>${id ? `Edit ${esc(p.name)}` : "Add an app"}</h2></div>
    <form id="appForm">
      <div class="panel"><h3>What it is</h3><div class="duo">
        ${f("name", "Name", p.name, 'required maxlength="60"')}${f("siteUrl", "Website", p.siteUrl, 'placeholder="https://…"')}
        ${area("description", "What the app does, in one or two sentences", p.description)}${area("audience", "Who it's for", p.audience)}
        ${area("voice", "How it should sound", p.voice)}${area("facts", "Facts, one per line", (p.facts || []).join("\n"), "Posts and AI texts may only claim what stands here.", 6)}
        ${f("tagline", "Line on end cards", p.tagline, 'maxlength="80"')}${f("cta", "Button words", p.cta, 'maxlength="40"')}</div></div>
      <div class="panel"><h3>Stores</h3><div class="duo">
        ${f("app.playId", "Android package", p.app?.playId, 'placeholder="com.company.app"')}${f("app.appStoreId", "App Store id (the number)", p.app?.appStoreId, 'placeholder="1234567890"')}
        ${f("app.country", "Main store country (two letters)", p.app?.country || "in", 'maxlength="2"')}<label class="field"><span>Kind</span><select data-k="kind"><option value="app" ${p.kind !== "game" ? "selected" : ""}>App</option><option value="game" ${p.kind === "game" ? "selected" : ""}>Game</option></select></label></div></div>
      <div class="panel"><h3>Look</h3><div class="duo">
        <label class="field"><span>Main colour</span><input type="color" data-k="colors.primary" value="${esc(p.colors?.primary || "#4F46E5")}"></label>
        <label class="field"><span>Second colour</span><input type="color" data-k="colors.accent" value="${esc(p.colors?.accent || p.colors?.orange || "#F59E0B")}"></label>
        <label class="field"><span>Letters</span><select data-k="fontSet">${Object.entries(o.fonts).map(([k, l]) => `<option value="${k}" ${p.fontSet === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        ${id ? `<div class="field"><span>Icon and logo (PNG, JPEG, WebP)</span><div class="inline"><img src="/api/apps/${encodeURIComponent(id)}/icon?${Date.now()}" alt="" style="width:52px;height:52px;border-radius:14px;object-fit:cover"><label class="btn-link">Icon <input type="file" data-slot="icon" accept="image/png,image/jpeg,image/webp"></label><label class="btn-link">Logo <input type="file" data-slot="logo" accept="image/png,image/jpeg,image/webp"></label></div></div>` : `<p class="hint">Add the app first, then upload its icon here.</p>`}</div></div>
      <div class="panel"><h3>Rules for its words</h3><div class="duo">
        <div class="field"><span>Rule sets</span>${Object.entries(o.ruleSets).map(([k, l]) => `<label class="check"><input type="checkbox" data-set="${k}" ${p.copyRules?.sets?.includes(k) ? "checked" : ""}> ${esc(l)}</label>`).join("")}</div>
        ${area("copyRules.competitors", "Other apps never to name, one per line", (p.copyRules?.competitors || []).join("\n"))}
        ${area("copyRules.blocked", "Other words to block, one per line", (p.copyRules?.blocked || []).join("\n"))}
        ${area("disclaimer", "Line to add to posts (optional)", p.disclaimer)}</div></div>
      <details class="panel"><summary><b>Extra parts</b></summary>${Object.entries(o.features).map(([k, l]) => `<label class="check"><input type="checkbox" data-feature-on="${k}" ${p.features?.includes(k) ? "checked" : ""}> ${esc(l)}</label>`).join("")}<p class="hint">Exams and Content belong to SkillStar's own website; leave them off for other apps.</p></details>
      <div class="bar"><button type="submit">${id ? "💾 Save" : "➕ Add the app"}</button>${got.inRepo ? `<button type="button" class="ghost" id="resetApp" title="Back to the profile kept in the project">↩︎ Undo my edits</button>` : ""}</div>
    </form>`;
  $("#back").onclick = () => ((editing = null), renderApps());
  $("#appForm").onsubmit = (e) => {
    e.preventDefault();
    press(e.submitter, async () => {
      const g = (k) => $(`#appForm [data-k="${k}"]`).value.trim();
      const body = {
        ...Object.fromEntries(["name", "siteUrl", "description", "audience", "voice", "fontSet", "kind"].map((k) => [k, g(k)])),
        ...Object.fromEntries(["tagline", "cta", "disclaimer"].map((k) => [k, g(k) ? { ...(typeof p[k] === "object" ? p[k] : {}), en: g(k) } : ""])),
        facts: lines(g("facts")),
        app: { ...(p.app || {}), name: g("name"), playId: g("app.playId"), appStoreId: g("app.appStoreId"), country: g("app.country").toLowerCase() || "in" },
        copyRules: { sets: $$("[data-set]:checked").map((x) => x.dataset.set), competitors: lines(g("copyRules.competitors")), blocked: lines(g("copyRules.blocked")) },
        features: $$("[data-feature-on]:checked").map((x) => x.dataset.featureOn),
      };
      // The store addresses follow the ids.
      if (body.app.playId !== p.app?.playId) delete body.app.playUrl;
      if (body.app.appStoreId !== p.app?.appStoreId || body.app.country !== p.app?.country) delete body.app.appStoreUrl;
      if (id) body.app.name = p.app?.name || body.name;
      // Untouched colours stay as they are, so an app's own palette isn't replaced by saving its name.
      const colors = Object.fromEntries(["primary", "accent"].map((k) => [k, g(`colors.${k}`)]));
      const before = { primary: p.colors?.primary || "#4F46E5", accent: p.colors?.accent || p.colors?.orange || "#F59E0B" };
      if (!id || colors.primary.toLowerCase() !== before.primary.toLowerCase() || colors.accent.toLowerCase() !== before.accent.toLowerCase()) body.colors = { ...(id ? p.colors : {}), ...colors, orange: colors.accent, indigo: colors.primary };
      const r = id ? await api(`/apps/${id}`, { method: "PATCH", body }) : { profile: await api("/apps", { method: "POST", body }) };
      toast(id ? "Saved" : `${r.profile.name} added. Upload its icon, then open it.`, 5000);
      editing = r.profile.id;
      if (!id) $("#appPick").insertAdjacentHTML("beforeend", `<option value="${esc(r.profile.id)}">${esc(r.profile.name)}</option>`);
      renderApps();
    });
  };
  $$("#appForm [data-slot]").forEach((i) => (i.onchange = async () => {
    try {
      await sendFile(`/apps/${id}/brand?slot=${i.dataset.slot}`, i.files[0]);
      toast("Uploaded ✓");
      renderApps();
    } catch (e) {
      toast(e.message, 7000);
    }
  }));
  if ($("#resetApp")) $("#resetApp").onclick = async () => {
    if (!confirm("Go back to the profile kept in the project? Your edits on this page are lost.")) return;
    await api(`/apps/${id}/reset`, { method: "POST", body: {} });
    renderApps();
  };
}

// ── 🎨 Posters ───────────────────────────────────────────────────────────────
let preset = null;
export async function renderPosters() {
  const o = await api("/posters");
  $("#postersBody").innerHTML = `
    <h2>Posters</h2>
    <div class="panel"><h3>✨ From an idea</h3>
      ${o.canWrite ? "" : `<div class="checks"><div class="w">No AI chosen yet: Settings → AI: writing. ${o.presets.length ? "The ready-made posters below work without one." : ""}</div></div>`}
      <label class="field"><span>What is the poster about?</span><textarea id="poIdea" rows="3" style="min-height:0" maxlength="1500" placeholder="One idea in your own words: a feature, a day, a problem the app solves"></textarea></label>
      <div class="inline">
        <label>How many <select id="poCount"><option>1</option><option>2</option><option selected>3</option><option>4</option></select></label>
        <label>Size <select id="poFormat">${o.formats.map((f) => `<option ${f === "portrait" ? "selected" : ""}>${esc(f)}</option>`).join("")}</select></label>
        <label class="check"><input type="checkbox" id="poPaint" ${o.canPaint ? "checked" : "disabled"}> Paint AI backgrounds${o.canPaint ? "" : " (choose a Picture maker in Settings first)"}</label>
        <span class="grow"></span><button id="poGo" ${o.canWrite ? "" : "disabled"}>✨ Make posters</button></div>
      <p class="hint">The AI writes the words and may paint a background. The Studio draws the words itself, so they are always sharp and spelled right, and checks them against the app's rules.</p>
      <div class="log" id="poLog" hidden></div></div>
    ${o.presets.length ? `<div class="panel"><h3>Ready-made posters</h3><div class="seg" id="poPresets">${o.presets.map((p) => `<button type="button" data-p="${esc(p.id)}">${esc(p.name)}</button>`).join("")}</div><div id="poPreset"></div></div>` : ""}
    <h3>Made earlier</h3>${o.sets.length ? o.sets.map((s) => `<p class="hint" style="margin:14px 0 6px">“${esc(s.idea)}” · ${esc(when(s.createdAt))}</p><div class="pics">${s.variants.map((v) => variant(s, v)).join("")}</div>`).join("") : `<p class="hint">Nothing yet.</p>`}`;
  $("#poGo").onclick = (e) => press(e.target, async () => {
    await follow(await api("/posters/ai", { method: "POST", body: { idea: $("#poIdea").value, count: Number($("#poCount").value), format: $("#poFormat").value, useAiPictures: $("#poPaint").checked } }), $("#poLog"));
    toast("Posters ready ✓");
    renderPosters();
  }, "⏳ Making…");
  $$("#postersBody [data-use]").forEach((b) => (b.onclick = () => press(b, async () => {
    const post = await api("/posters/use", { method: "POST", body: { set: b.dataset.use, n: Number(b.dataset.n) } });
    toast("Draft saved ✓");
    page.openPost(post.id);
  })));
  wirePics();
  $$("#poPresets button").forEach((b) => (b.onclick = () => showPreset(o, b.dataset.p)));
  if (o.presets.length) showPreset(o, o.presets.some((p) => p.id === preset) ? preset : o.presets[0].id);
}
const variant = (s, v) => `<div class="pic"><img src="${lib(v.file)}" alt="" loading="lazy" data-big="${esc(v.file)}"><b>${esc(v.angle || v.template)}</b>${v.aiBackground ? `<span class="hint">AI background</span>` : ""}<details><summary class="hint">Caption</summary><p>${esc(v.caption)}</p></details><button class="sm" data-use="${esc(s.id)}" data-n="${v.n}">Use it: make a draft</button></div>`;
function wirePics(root = document) {
  $$("[data-big]", root).forEach((img) => (img.onclick = () => page.openViewer([{ id: img.dataset.big, kind: "image", title: img.dataset.big.split("/").pop(), source: "render", device: "" }], 0)));
}
function showPreset(o, id) {
  preset = id;
  const p = o.presets.find((x) => x.id === id);
  $$("#poPresets button").forEach((b) => b.classList.toggle("on", b.dataset.p === id));
  const start = (f) => (f.kind === "facts" ? (p.data[f.key] || []).map((x) => `${x.title}: ${x.text}`).join("\n") : f.kind === "lines" ? (p.data[f.key] || []).join("\n") : p.data[f.key] || "");
  const opt = (list, now) => list.map((x) => `<option value="${esc(x.id || x)}" ${(x.id || x) === now ? "selected" : ""}>${esc(x.label || x)}</option>`).join("");
  $("#poPreset").innerHTML = `<div class="duo"><form id="prForm">
      ${p.fields.map((f) => `<label class="field"><span>${esc(f.label)}</span>${f.kind === "line" ? `<input data-f="${esc(f.key)}" maxlength="${f.max || 200}" value="${esc(start(f))}">` : `<textarea data-f="${esc(f.key)}" rows="3" style="min-height:0">${esc(start(f))}</textarea>`}${f.hint ? `<small class="hint">${esc(f.hint)}</small>` : ""}</label>`).join("")}
      <div class="duo">${o.art.length ? `<label class="field"><span>Picture</span><select data-f="art">${opt(o.art, p.data.art)}</select></label>` : ""}<label class="field"><span>Colours</span><select data-f="palette">${opt(o.moods, p.data.palette)}</select></label></div>
      ${p.ideas?.length ? `<label class="field"><span>Caption</span><select id="prIdea">${p.ideas.map((x, i) => `<option value="${i}">Text ${i + 1}: ${esc(x.caption.slice(0, 60))}…</option>`).join("")}</select></label>` : ""}
      <label class="field"><span>${p.ideas?.length ? "" : "Caption"}</span><textarea id="prCaption" rows="5" style="min-height:0">${esc(p.ideas?.[0]?.caption || "")}</textarea></label>
      <div class="bar"><button type="button" class="ghost" id="prShow">👁 Show me</button><button type="submit">Make a draft</button></div></form>
    <div id="prOut"><p class="hint">👁 Show me draws it with your words.</p></div></div>`;
  let idea = p.ideas?.[0] || {};
  if ($("#prIdea")) $("#prIdea").onchange = () => ((idea = p.ideas[Number($("#prIdea").value)]), ($("#prCaption").value = idea.caption));
  const values = () => Object.fromEntries($$("#prForm [data-f]").map((el) => [el.dataset.f, el.value]));
  const show = () => press($("#prShow"), async () => {
    const r = await api("/posters/preview", { method: "POST", body: { preset: id, values: values() } });
    const words = [...r.checks.errors.map((e) => `<div class="e">${esc(e.message)}${e.match ? ` (“${esc(e.match)}”)` : ""}</div>`), ...r.checks.warnings.map((e) => `<div class="w">${esc(e.message)}</div>`)].join("");
    $("#prOut").innerHTML = `<div class="pic" style="max-width:420px"><img src="${lib(r.file)}?${Date.now()}" alt="" data-big="${esc(r.file)}"></div><div class="checks">${words || `<div class="g">The words pass the app's rules.</div>`}</div>`;
    wirePics($("#prOut"));
  }, "⏳ Drawing…");
  $("#prShow").onclick = show;
  $("#prForm").onsubmit = (e) => {
    e.preventDefault();
    press(e.submitter, async () => {
      const mine = $("#prCaption").value.trim();
      const post = await api("/posters/preset", { method: "POST", body: { preset: id, values: values(), caption: mine, ...(mine === idea.caption ? { short: idea.short } : { short: "" }), hashtags: idea.hashtags } });
      toast("Draft saved ✓");
      page.openPost(post.id);
    });
  };
}

// ── 🎬 UGC videos ────────────────────────────────────────────────────────────
let ugcOpen = null;
export async function renderUgc() {
  const o = await api("/ugc");
  const who = Object.entries(o.relations).map(([k, r]) => `<option value="${k}">${esc(r.label)}</option>`).join("");
  $("#ugcBody").innerHTML = `
    <h2>UGC videos</h2>
    <p class="hint lead">Short videos of a real person talking plainly about the app. Write a script, film it here with the words on screen (or upload a clip), add a phone recording, and the Studio cuts one reel per opening line, with subtitles and an end card.</p>
    <div class="panel"><h3>✨ Write scripts</h3>
      <label class="field"><span>What should the video be about?</span><input id="ugIdea" maxlength="1000" placeholder="e.g. Playing with grandparents who live far away"></label>
      <div class="inline"><label>On camera <select id="ugWho">${who}</select></label><label>Length <select id="ugSec"><option value="15">15 s</option><option value="20" selected>20 s</option><option value="30">30 s</option><option value="45">45 s</option></select></label><label>Scripts <select id="ugN"><option>1</option><option selected>2</option><option>3</option></select></label>
        <span class="grow"></span><button class="ghost" id="ugBlank">➕ Blank script</button><button id="ugGo">✨ Write</button></div>
      <div class="log" id="ugLog" hidden></div></div>
    <div id="ugList">${o.scripts.map((s) => script(s, o)).join("") || `<p class="hint">No scripts yet.</p>`}</div>`;
  $("#ugGo").onclick = (e) => press(e.target, async () => {
    const r = await follow(await api("/ugc/write", { method: "POST", body: { idea: $("#ugIdea").value, count: Number($("#ugN").value), seconds: Number($("#ugSec").value), relation: $("#ugWho").value } }), $("#ugLog"));
    ugcOpen = r[0]?.id;
    renderUgc();
  }, "⏳ Writing…");
  $("#ugBlank").onclick = (e) => press(e.target, async () => {
    const s = await api("/ugc", { method: "PUT", body: { title: $("#ugIdea").value || "New video", idea: $("#ugIdea").value, relation: $("#ugWho").value, seconds: Number($("#ugSec").value), hooks: ["Your first line"], lines: ["Say one thing per line."] } });
    ugcOpen = s.id;
    renderUgc();
  });
  o.scripts.forEach((s) => wireScript(s, o));
}
const tick = (on) => (on ? "✅" : "⬜");
function script(s, o) {
  const r = o.relations[s.relation];
  const camera = s.relation !== "voice";
  return `<details class="panel" data-script="${esc(s.id)}" ${s.id === ugcOpen ? "open" : ""}><summary><b>${esc(s.title)}</b> <span class="hint">${esc(r.label)} · ${s.seconds} s · ${camera ? `${tick(s.clip)} filmed · ` : ""}${tick(s.renders?.length)} ${s.renders?.length || 0} reels made</span></summary>
    <div class="duo"><div>
      <label class="field"><span>Title</span><input data-s="title" value="${esc(s.title)}" maxlength="90"></label>
      <label class="field"><span>Opening lines, one per line (each makes its own reel)</span><textarea data-s="hooks" rows="3" style="min-height:0">${esc(s.hooks.join("\n"))}</textarea></label>
      <label class="field"><span>What they say, one breath per line</span><textarea data-s="lines" rows="6">${esc(s.lines.join("\n"))}</textarea></label>
      ${s.shots?.length ? `<details><summary class="hint">What to show</summary><ol class="plan-list">${s.shots.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></details>` : ""}
      <label class="field"><span>Caption</span><textarea data-s="caption" rows="4" style="min-height:0">${esc(s.caption)}</textarea></label></div>
    <div>
      <label class="field"><span>On camera</span><select data-s="relation">${Object.entries(o.relations).map(([k, v]) => `<option value="${k}" ${k === s.relation ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>
      ${r.needsConsent ? `<label class="field"><span>Creator's name (only for you)</span><input data-s="creator" value="${esc(s.creator)}"></label><label class="check"><input type="checkbox" data-s="consent" ${s.consent ? "checked" : ""}> ${esc(o.consent)}</label>` : ""}
      ${camera ? `<div class="field"><span>The video</span>${s.clip ? `<video src="${lib(s.clip)}#t=0.5" controls preload="metadata" style="width:180px;border-radius:12px"></video>` : `<p class="hint">Not filmed yet.</p>`}
        <div class="inline"><button type="button" class="ghost sm" data-a="film">🎥 Film with teleprompter</button><label class="btn-link">⬆ Upload a clip <input type="file" accept="video/*" data-a="upload" hidden></label></div></div>` : `<p class="hint">The Studio reads the lines with the voice chosen in Settings → AI: voice, over your phone recording.</p>`}
      <div class="field"><span>Phone screen to show (optional)</span><div data-pick></div></div>
      ${camera ? `<label class="field"><span>Layout</span><select data-s="layout"><option value="pip" ${s.layout === "pip" ? "selected" : ""}>Person, with the phone beside them</option><option value="split" ${s.layout === "split" ? "selected" : ""}>Half person, half phone</option><option value="full" ${s.layout === "full" ? "selected" : ""}>Person only</option></select></label>` : ""}
    </div></div>
    <div class="log" data-log hidden></div>
    <div class="bar"><button type="button" class="ghost" data-a="save">💾 Save</button><button type="button" data-a="render">🎬 Make ${s.hooks.length} reel${s.hooks.length === 1 ? "" : "s"}</button><span class="grow"></span>${(s.renders || []).slice(-5).map((x) => `<button type="button" class="ghost sm" data-post="${esc(x.postId)}">Reel ${x.hook + 1}</button>`).join("")}<button type="button" class="danger sm" data-a="delete">Delete</button></div></details>`;
}
function wireScript(s, o) {
  const box = $(`[data-script="${s.id}"]`);
  const q = (a) => $(`[data-a="${a}"]`, box);
  let screen = s.screen;
  screenPicker($("[data-pick]", box), { value: s.screen, onPick: (id) => (screen = id) });
  const save = () => {
    const v = (k) => $(`[data-s="${k}"]`, box);
    const l = lines(v("lines").value);
    return api("/ugc", { method: "PUT", body: { id: s.id, title: v("title").value, hooks: lines(v("hooks").value), lines: l, caption: v("caption").value, relation: v("relation").value, screen, ...(v("layout") ? { layout: v("layout").value } : {}), ...(v("consent") ? { consent: v("consent").checked, creator: v("creator").value } : {}), ...(l.join("\n") !== s.lines.join("\n") ? { lineTimes: [] } : {}) } });
  };
  const again = () => ((ugcOpen = s.id), renderUgc());
  $('[data-s="relation"]', box).onchange = async () => (await save().catch((e) => toast(e.message)), again());
  q("save").onclick = (e) => press(e.target, async () => (await save(), toast("Saved"), again()));
  q("render").onclick = (e) => press(e.target, async () => {
    const now = await save();
    const made = await follow(await api(`/ugc/${s.id}/render`, { method: "POST", body: { hooks: now.hooks.map((_, i) => i) } }), $("[data-log]", box));
    toast(`${made.length} draft${made.length === 1 ? "" : "s"} in the Calendar ✓`, 5000);
    again();
  }, "⏳ Cutting…");
  q("delete").onclick = async () => {
    if (!confirm("Delete this script? The clips stay in the Library.")) return;
    await api(`/ugc/${s.id}`, { method: "DELETE" });
    renderUgc();
  };
  $$("[data-post]", box).forEach((b) => (b.onclick = () => page.openPost(b.dataset.post).catch(() => toast("That post isn't there any more."))));
  if (q("upload")) q("upload").onchange = async (e) => {
    toast("Uploading and cleaning the clip…", 60000);
    try {
      await save();
      await sendFile(`/ugc/${s.id}/clip`, e.target.files[0]);
      toast("Clip added ✓");
      again();
    } catch (err) {
      toast(err.message, 8000);
    }
  };
  if (q("film")) q("film").onclick = async () => {
    const now = await save().catch((e) => toast(e.message, 7000));
    if (now) film(now, again);
  };
}

// 🎥 The teleprompter: the camera, the words, one tap per line. The taps time the subtitles.
async function film(s, done) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1080 }, height: { ideal: 1920 }, facingMode: "user" }, audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return toast(navigator.mediaDevices ? "Allow the camera and microphone for this page, then try again." : "The camera needs https or localhost.", 8000);
  }
  const say = [s.hooks[0], ...s.lines.filter((l) => l !== s.hooks[0])].map((l) => l.replace(/\[creator confirms\]/gi, "").trim());
  const el = document.createElement("div");
  el.className = "prompter";
  el.innerHTML = `<video autoplay muted playsinline></video><div class="say"><div class="now"></div><div class="next"></div></div><div class="ctl"><button class="ghost" data-x="close">✕ Close</button><button data-x="go">● Start</button><button data-x="next" hidden>Next line ›</button><button class="danger" data-x="stop" hidden>■ Done</button></div>`;
  document.body.append(el);
  const b = (x) => $(`[data-x="${x}"]`, el);
  $("video", el).srcObject = stream;
  let i = 0;
  let t0 = 0;
  let times = [];
  let rec = null;
  let chunks = [];
  const show = () => {
    $(".now", el).textContent = say[i] || "Smile, hold for a second, then Done.";
    $(".next", el).textContent = say[i + 1] || "";
  };
  show();
  const next = () => {
    if (!rec || i >= say.length) return;
    i += 1;
    if (i < say.length) times.push((performance.now() - t0) / 1000);
    show();
  };
  const keys = (e) => {
    if (e.key === "Escape") return close();
    if (["ArrowRight", " ", "PageDown"].includes(e.key)) {
      e.preventDefault();
      next();
    }
  };
  const close = () => {
    if (rec?.state === "recording") {
      rec.onstop = null;
      rec.stop();
    }
    stream.getTracks().forEach((t) => t.stop());
    document.removeEventListener("keydown", keys);
    el.remove();
  };
  document.addEventListener("keydown", keys);
  b("close").onclick = close;
  b("next").onclick = next;
  b("go").onclick = async () => {
    b("go").hidden = true;
    for (const n of [3, 2, 1]) {
      $(".now", el).textContent = n;
      await new Promise((r) => setTimeout(r, 800));
      if (!el.isConnected) return;
    }
    const type = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((x) => MediaRecorder.isTypeSupported(x));
    rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start(1000);
    t0 = performance.now();
    i = 0;
    times = [0];
    show();
    b("next").hidden = b("stop").hidden = false;
  };
  b("stop").onclick = () => {
    b("stop").disabled = true;
    rec.onstop = async () => {
      toast("Saving your clip…", 60000);
      try {
        await sendFile(`/ugc/${s.id}/clip`, new Blob(chunks, { type: rec.mimeType }), rec.mimeType.split(";")[0]);
        // The opening line is drawn as the hook, so the subtitles start at the second line.
        const own = say.length === s.lines.length ? times : times.slice(1);
        await api("/ugc", { method: "PUT", body: { id: s.id, lineTimes: own.length === s.lines.length ? own : [] } });
        toast("Filmed ✓");
      } catch (e) {
        toast(e.message, 9000);
      }
      close();
      done();
    };
    rec.stop();
  };
}
