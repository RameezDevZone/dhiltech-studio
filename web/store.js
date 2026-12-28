// 🏪 Store (ASO): listings, searches and positions, other apps, store pictures, experiments.
// 🛠️ SEO tools: page audit, target searches, writing help, structured data, llms.txt.
// The Studio never writes to a store: texts are copied or exported.
import { $, $$, api, app, copy, esc, follow, lib, localStorageGet, localStorageSet, page, press, toast } from "./core.js";
import { screenPicker } from "./phone.js";

const day = (d) => (d ? new Date(d).toLocaleDateString([], { day: "numeric", month: "short" }) : "");
const tone = (s) => (s >= 85 ? "" : s >= 60 ? "mid" : "low");
const meter = (s) => `<div class="inline"><b style="font-size:22px">${s}</b><span class="hint">of 100</span><div class="meter ${tone(s)}" style="flex:1;min-width:80px"><i style="width:${s}%"></i></div></div>`;
const subTabs = (id, views, now) => `<div class="seg sub-tabs" id="${id}">${Object.entries(views).map(([k, l]) => `<button type="button" data-v="${k}" class="${k === now ? "on" : ""}">${l}</button>`).join("")}</div>`;
const table = (head, rows, cls = "") => `<div class="tbl-wrap"><table class="tbl ${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;

// ── 🏪 Store ─────────────────────────────────────────────────────────────────
const VIEWS = { listing: "✍️ Listings", keywords: "🔤 Searches", pictures: "🖼 Store pictures", rivals: "👀 Other apps", tests: "🧪 Experiments", files: "📦 Export and history" };
let view = localStorageGet("studio:storeView") || "listing";
let current = null; // "play:en-US"
let shots = null;
export async function renderStore() {
  const o = await api("/aso");
  if (!VIEWS[view]) view = "listing";
  const links = [o.app.playUrl && `<a class="btn-link" href="${esc(o.app.playUrl)}" target="_blank" rel="noopener">Google Play ↗</a>`, o.app.appStoreUrl && `<a class="btn-link" href="${esc(o.app.appStoreUrl)}" target="_blank" rel="noopener">App Store ↗</a>`].filter(Boolean).join(" ");
  $("#storeBody").innerHTML = `<div class="bar"><h2>Store (ASO)</h2>${links}</div>
    <p class="hint lead">App Store Optimization: being found by people who search the stores, and giving them a reason to install. The Studio checks and stores your texts; you paste them into Play Console and App Store Connect, or export the files.</p>
    ${subTabs("stTabs", VIEWS, view)}<div id="stView"></div>`;
  $$("#stTabs button").forEach((b) => (b.onclick = () => (localStorageSet("studio:storeView", (view = b.dataset.v)), renderStore())));
  ({ listing, keywords, pictures, rivals, tests, files })[view](o, $("#stView"));
}

function issues(c) {
  const CLS = { error: "e", warn: "w", tip: "w" };
  return `<div class="checks">${c.issues.map((i) => `<div class="${CLS[i.level]}">${i.level === "tip" ? "💡 " : ""}${esc(i.message)}</div>`).join("") || `<div class="g">Nothing to fix.</div>`}</div>`;
}
const covered = (c) => (c.coverage.length ? `<h4 style="margin:12px 0 4px">Your searches</h4><div class="chips">${c.coverage.map((k) => `<span class="chip" title="${{ front: "In the name or the line under it: the strongest place", listing: "In the listing", none: "Nowhere: it can't be found for this" }[k.in]}">${{ front: "🟢", listing: "🟡", none: "⚪" }[k.in]} ${esc(k.term)}&nbsp;</span>`).join("")}</div><p class="hint">🟢 name or short line · 🟡 elsewhere in the listing · ⚪ missing</p>` : "");

function listing(o, box) {
  const id = o.listings.some((l) => l.id === current) ? current : o.listings[0]?.id || "play:en-US";
  current = id;
  const [store, locale] = id.split(":");
  const l = o.listings.find((x) => x.id === id) || { store, locale, fields: {}, check: null };
  const def = o.stores[store];
  box.innerHTML = `<div class="inline" style="margin-bottom:10px"><select id="liPick">${o.listings.map((x) => `<option value="${esc(x.id)}" ${x.id === id ? "selected" : ""}>${esc(o.stores[x.store].label)} · ${esc(x.locale)} · ${x.check.score}/100${x.needsNative ? " · needs a native check" : ""}</option>`).join("") || `<option value="play:en-US">Google Play · en-US (new)</option>`}</select>
      <span class="grow"></span><select id="liStore"><option value="play">Google Play</option><option value="ios">App Store</option></select><input id="liLang" placeholder="Language, e.g. hi-IN" style="width:180px"><button class="ghost sm" id="liAdd">➕ Add a language</button></div>
    ${l.needsNative ? `<div class="checks"><div class="w">Someone who speaks this language should read it before it goes to the store.</div></div>` : ""}${l.note ? `<p class="hint">${esc(l.note)}</p>` : ""}
    <div class="duo"><form id="liForm" class="panel" style="margin-top:0">${Object.entries(def.fields).map(([k, d]) => `<label class="field"><span>${esc(d.label)} <em class="count" data-n="${k}" style="float:right;font-style:normal"></em></span>${d.long ? `<textarea data-f="${k}" rows="${k === "full" ? 14 : 4}">${esc(l.fields[k] || "")}</textarea>` : `<input data-f="${k}" value="${esc(l.fields[k] || "")}">`}<a href="#" class="hint" data-copyf="${k}">📋 Copy</a></label>`).join("")}
      <div class="bar"><button type="submit">💾 Save</button>${l.live ? `<span class="ok-t">Marked live since ${day(l.liveAt)}</span>` : l.updatedAt ? `<button type="button" class="ghost" id="liLive" title="After you've pasted it into the store">✓ It's live in the store</button>` : ""}</div></form>
    <div><div class="panel" style="margin-top:0" id="liCheck"><p class="hint">Checking…</p></div>
      <div class="panel"><h3>✨ Three versions by AI</h3><input id="liNote" style="width:100%" placeholder="Anything to aim for? (optional)"><div class="bar" style="margin-top:8px"><button id="liAi" ${o.canWrite ? "" : "disabled title='Choose an AI in Settings → AI: writing'"}>✨ Write</button></div><div class="log" id="liLog" hidden></div><div id="liOut"></div></div></div></div>`;
  const fields = () => Object.fromEntries($$("#liForm [data-f]").map((el) => [el.dataset.f, el.value]));
  const paint = (c) => {
    $("#liCheck").innerHTML = `${meter(c.score)}${issues(c)}${covered(c)}`;
    for (const [k, n] of Object.entries(c.counts)) {
      const el = $(`#liForm [data-n="${k}"]`);
      el.textContent = `${n.used} / ${n.max}`;
      el.classList.toggle("over", n.used > n.max);
    }
  };
  let timer;
  const check = () => api("/aso/listing/check", { method: "POST", body: { store, fields: fields() } }).then((c) => $("#liCheck") && paint(c)).catch((e) => toast(e.message));
  check();
  $("#liForm").oninput = () => (clearTimeout(timer), (timer = setTimeout(check, 350)));
  $("#liPick").onchange = () => ((current = $("#liPick").value), renderStore());
  $("#liAdd").onclick = (e) => press(e.target, async () => {
    const r = await api("/aso/listing", { method: "PUT", body: { store: $("#liStore").value, locale: $("#liLang").value.trim(), fields: {} } });
    current = r.id;
    renderStore();
  });
  const save = (extra = {}) => api("/aso/listing", { method: "PUT", body: { store, locale, fields: fields(), ...extra } });
  $("#liForm").onsubmit = (e) => (e.preventDefault(), press(e.submitter, async () => (await save(), toast("Saved"), renderStore())));
  if ($("#liLive")) $("#liLive").onclick = (e) => press(e.target, async () => (await save({ live: true }), renderStore()));
  $$("[data-copyf]").forEach((a) => (a.onclick = (e) => (e.preventDefault(), copy($(`#liForm [data-f="${a.dataset.copyf}"]`).value))));
  $("#liAi").onclick = (e) => press(e.target, async () => {
    const r = await follow(await api("/aso/listing/suggest", { method: "POST", body: { store, locale, note: $("#liNote").value } }), $("#liLog"));
    $("#liOut").innerHTML = r.options.map((x, i) => `<div class="conn" style="margin-top:8px;background:var(--bg)"><b>${esc(x.fields.title)}</b><div>${esc(x.fields.short || x.fields.subtitle || "")}</div><p class="hint">${esc(x.why)} · ${x.check.score}/100</p><button class="ghost sm" data-take="${i}">Put it in the form</button></div>`).join("");
    $$("[data-take]").forEach((b) => (b.onclick = () => {
      for (const [k, v] of Object.entries(r.options[b.dataset.take].fields)) if ($(`#liForm [data-f="${k}"]`)) $(`#liForm [data-f="${k}"]`).value = v;
      check();
      toast("In the form. Read it, then Save.");
    }));
  }, "⏳ Writing…");
}

function keywords(o, box) {
  const rank = (term, store, country) => o.ranks.find((r) => r.term === term && r.store === store && r.country === country);
  const move = (r) => (!r ? `<span class="hint">–</span>` : r.rank == null ? `<span class="hint" title="Not in the list">not found</span>` : `<b>#${r.rank}</b>${r.was != null && r.was !== r.rank ? (r.was > r.rank ? ` <span class="ok-t">▲${r.was - r.rank}</span>` : ` <span class="bad-t">▼${r.rank - r.was}</span>`) : ""}`);
  const front = new Map(o.listings.flatMap((l) => l.check.coverage).sort((a, b) => ["none", "listing", "front"].indexOf(a.in) - ["none", "listing", "front"].indexOf(b.in)).map((c) => [c.term.toLowerCase(), c.in]));
  const c0 = o.countries[0];
  box.innerHTML = `<div class="panel"><h3>Searches you want to be found for</h3>
      <form class="inline" id="kwAdd"><input name="term" class="grow" placeholder="e.g. offline board games" required maxlength="60"><label>Fits <select name="priority"><option value="5">5 · perfectly</option><option value="4">4</option><option value="3" selected>3</option><option value="2">2</option><option value="1">1 · loosely</option></select></label><button type="submit">➕ Add</button><button type="button" class="ghost" id="kwAi" ${o.canWrite ? "" : "disabled"}>✨ Ideas</button></form><div id="kwIdeas"></div></div>
    <div class="bar"><span class="hint">${o.running ? "Checking positions now…" : `App Store positions come from Apple's public search${o.weekly ? `, weekly (next ${day(o.nextCheck)})` : ""}. Google Play has no such service: look it up and type it in.`}</span><span class="grow"></span><button id="kwCheck" ${o.running || !o.keywords.length ? "disabled" : ""}>🔄 Check App Store positions</button></div><div class="log" id="kwLog" hidden></div>
    ${o.keywords.length ? table(["Search", "Fits", "In our listing", ...o.countries.map((c) => `App Store ${c.toUpperCase()}`), "Competition", `Google Play ${c0.toUpperCase()}`, ""], o.keywords.map((k) => {
      const ios = rank(k.id, "ios", c0);
      return `<tr><td><b>${esc(k.term)}</b>${k.note ? `<div class="hint">${esc(k.note)}</div>` : ""}</td><td>${"●".repeat(k.priority)}<span class="hint">${"○".repeat(5 - k.priority)}</span></td><td>${{ front: "🟢 name", listing: "🟡 text", none: "⚪ no" }[front.get(k.id)] || "–"}</td>${o.countries.map((c) => `<td>${move(rank(k.id, "ios", c))}</td>`).join("")}<td title="${esc((ios?.top || []).map((t) => t.name).join(", "))}">${ios?.strength != null ? `${ios.strength}/100` : "–"}</td><td>${move(rank(k.id, "play", c0))} <button class="ghost sm" data-play="${esc(k.id)}">✏️</button></td><td><button class="ghost sm" data-delkw="${esc(k.id)}" title="Remove">✕</button></td></tr>`;
    })) : `<p class="hint">No searches yet. Start with what your app is, in the words people use.</p>`}`;
  $("#kwAdd").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    press(e.submitter, async () => (await api("/aso/keywords", { method: "POST", body: { term: f.get("term"), priority: Number(f.get("priority")) } }), renderStore()));
  };
  $("#kwAi").onclick = (e) => press(e.target, async () => {
    const { suggestions } = await api("/aso/keywords/suggest", { method: "POST", body: {} });
    $("#kwIdeas").innerHTML = `<div class="chips">${suggestions.map((s) => `<button type="button" class="chip add" data-addkw="${esc(s.term)}" data-pr="${s.priority}" title="${esc(s.why)}">➕ ${esc(s.term)}</button>`).join("")}</div><p class="hint">The AI doesn't know how many people search for these.</p>`;
    $$("[data-addkw]").forEach((b) => (b.onclick = async () => (await api("/aso/keywords", { method: "POST", body: { term: b.dataset.addkw, priority: Number(b.dataset.pr) } }), b.remove())));
  }, "⏳ Thinking…");
  $("#kwCheck").onclick = (e) => press(e.target, async () => (await follow(await api("/aso/ranks/check", { method: "POST", body: {} }), $("#kwLog")), renderStore()), "⏳ Checking…");
  $$("[data-delkw]").forEach((b) => (b.onclick = async () => confirm(`Remove “${b.dataset.delkw}”?`) && (await api(`/aso/keywords?id=${encodeURIComponent(b.dataset.delkw)}`, { method: "DELETE" }), renderStore())));
  $$("[data-play]").forEach((b) => (b.onclick = async () => {
    const v = prompt(`Search Google Play for “${b.dataset.play}” in a private window. What position is ${app.name}? (blank = not found)`);
    if (v === null) return;
    await api("/aso/ranks", { method: "POST", body: { term: b.dataset.play, store: "play", country: c0, rank: v.trim() === "" ? null : Number(v) } }).catch((e) => toast(e.message));
    renderStore();
  }));
}

function pictures(o, box) {
  const s = o.shots;
  shots ||= [{ headline: "", sub: "", layout: "top" }, { headline: "", sub: "", layout: "top" }, { headline: "", sub: "", layout: "top" }];
  const sel = (list, now, none) => `${none ? `<option value="">${none}</option>` : ""}${list.map((x) => `<option value="${esc(x.id || x)}" ${(x.id || x) === now ? "selected" : ""}>${esc(x.label || x)}</option>`).join("")}`;
  box.innerHTML = `<p class="hint lead">Say one benefit per picture, best one first: most people only see the first two or three. Real screens only.</p>
    <div class="cards" id="shList">${shots.map((x, i) => `<div class="conn" data-i="${i}"><div class="bar"><b>Picture ${i + 1}</b><span class="grow"></span><button class="ghost sm" data-del="${i}">✕</button></div><input data-k="headline" style="width:100%" maxlength="60" placeholder="Headline, 3 to 6 words" value="${esc(x.headline)}"><input data-k="sub" style="width:100%;margin-top:6px" maxlength="80" placeholder="Smaller line (optional)" value="${esc(x.sub || "")}"><div class="field"><span>Screen</span><div data-pick="${i}"></div></div><div class="inline"><select data-k="layout">${Object.entries(s.layouts).map(([k, l]) => `<option value="${k}" ${k === x.layout ? "selected" : ""}>${esc(l)}</option>`).join("")}</select><select data-k="mood">${sel(s.moods, x.mood, "Colours")}</select>${s.art.length ? `<select data-k="art">${sel(s.art, x.art, "Plain back")}</select>` : ""}</div></div>`).join("")}</div>
    <div class="panel"><div class="inline">${Object.entries(s.sizes).map(([k, z]) => `<label class="check"><input type="checkbox" data-size="${k}" ${k === "play-phone" || k === "iphone-69" ? "checked" : ""}> ${esc(z.label)} <span class="hint">${z.width}×${z.height}</span></label>`).join("")}</div>
      <div class="bar" style="margin:10px 0 0"><button class="ghost" id="shAdd" ${shots.length >= 10 ? "disabled" : ""}>➕ Picture</button><span class="grow"></span><button id="shGo">🖼 Make the pictures</button></div><div class="log" id="shLog" hidden></div></div>
    ${s.sets.map((set) => `<h3>${day(set.at)}</h3><div class="pics" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${set.files.map((f) => `<div class="pic"><img src="${lib(f.jpeg || f.id)}" loading="lazy" alt="" data-big="${esc(f.id)}"><a class="btn-link" href="${lib(f.jpeg || f.id)}" download="${esc(f.size)}-${f.n}.jpg">⬇ ${esc(s.sizes[f.size]?.label || f.size)} ${f.n}</a></div>`).join("")}</div>`).join("")}`;
  $$("#shList [data-pick]").forEach((el) => screenPicker(el, { value: shots[el.dataset.pick].screen, stills: true, videos: false, onPick: (v) => (shots[el.dataset.pick].screen = v) }));
  $$("#shList [data-k]").forEach((el) => (el.oninput = () => (shots[el.closest("[data-i]").dataset.i][el.dataset.k] = el.value || undefined)));
  $$("#shList [data-del]").forEach((b) => (b.onclick = () => (shots.splice(b.dataset.del, 1), pictures(o, box))));
  $("#shAdd").onclick = () => (shots.push({ headline: "", sub: "", layout: "top" }), pictures(o, box));
  $("#shGo").onclick = (e) => press(e.target, async () => {
    await follow(await api("/aso/shots", { method: "POST", body: { shots: shots.filter((x) => x.headline), sizes: $$("[data-size]:checked").map((x) => x.dataset.size) } }), $("#shLog"));
    renderStore();
  }, "⏳ Drawing…");
  $$("[data-big]", box).forEach((img) => (img.onclick = () => page.openViewer([{ id: img.dataset.big, kind: "image", title: "Store picture", source: "render", device: "" }], 0)));
}

function rivals(o, box) {
  box.innerHTML = `<div class="panel"><h3>Apps people compare you with</h3><form class="inline" id="cmAdd"><input name="link" class="grow" placeholder="App Store link" required><button type="submit">➕ Watch</button></form><p class="hint">For your eyes only. Their names are never used in our listing or posts: stores remove apps for that.</p></div>
    ${o.competitors.length ? table(["App", "Ratings", "Version", "Lately changed", ""], o.competitors.map((c) => {
      const h = c.history?.at(-1);
      return `<tr><td>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}<div class="hint">${esc(c.by || "")}</div></td><td>${h?.stars ? `${h.stars.toFixed(1)}★ · ${h.ratings.toLocaleString()}` : "–"}</td><td>${esc(c.version || "–")}</td><td>${(c.changes || []).slice(-3).reverse().map((x) => `<div>${esc(x.field)} <span class="hint">${day(x.at)}</span></div>`).join("") || `<span class="hint">nothing yet</span>`}</td><td><button class="ghost sm" data-delcm="${esc(c.id)}">✕</button></td></tr>`;
    })) : ""}
    ${o.gaps.length ? `<h3>Words they use and we don't</h3><div class="chips">${o.gaps.map((g) => `<button type="button" class="chip add" data-gap="${esc(g.term)}">➕ ${esc(g.term)} <span class="hint">${g.apps}</span></button>`).join("")}</div>` : ""}`;
  $("#cmAdd").onsubmit = (e) => {
    e.preventDefault();
    const link = new FormData(e.target).get("link");
    press(e.submitter, async () => (await api("/aso/competitors", { method: "POST", body: { link } }), renderStore()));
  };
  $$("[data-delcm]").forEach((b) => (b.onclick = async () => (await api(`/aso/competitors?id=${encodeURIComponent(b.dataset.delcm)}`, { method: "DELETE" }), renderStore())));
  $$("[data-gap]").forEach((b) => (b.onclick = async () => {
    try {
      await api("/aso/keywords", { method: "POST", body: { term: b.dataset.gap, priority: 3 } });
      toast("Added to your searches");
      b.remove();
    } catch (e) {
      toast(e.message);
    }
  }));
}

function tests(o, box) {
  const n = (k, l, v) => `<label class="field"><span>${l}</span><input type="number" min="0" name="${k}" value="${v ?? ""}"></label>`;
  const form = (x = {}) => `<form class="panel" data-x="${esc(x.id || "")}">${x.id ? "" : "<h3>New experiment</h3>"}<label class="field"><span>What did you change?</span><input name="what" required maxlength="200" value="${esc(x.what || "")}" placeholder="e.g. First picture: offline instead of friends"></label>
    <div class="inline"><select name="store"><option value="play" ${x.store !== "ios" ? "selected" : ""}>Google Play</option><option value="ios" ${x.store === "ios" ? "selected" : ""}>App Store</option></select><label>Since <input type="date" name="startedAt" value="${(x.startedAt || new Date().toISOString()).slice(0, 10)}"></label></div>
    <div class="cards">${n("visitorsA", "Visitors before", x.visitorsA)}${n("installsA", "Installs before", x.installsA)}${n("visitorsB", "Visitors after", x.visitorsB)}${n("installsB", "Installs after", x.installsB)}</div>
    ${x.result ? `<div class="checks"><div class="${x.result.sure ? "g" : "w"}">${x.result.before}% → ${x.result.after}% installed. ${esc(x.result.verdict)}</div></div>` : ""}
    <div class="bar"><button type="submit">💾 Save</button>${x.id ? `<button type="button" class="ghost sm" data-delx="${esc(x.id)}">Delete</button>` : ""}</div></form>`;
  box.innerHTML = `<p class="hint lead">Change one thing at a time. Copy the visitor and install numbers from Play Console (Store listing experiments) or App Store Connect (Product Page Optimization), and the Studio says whether the difference is real.</p>${form()}${o.experiments.map(form).join("")}`;
  $$("form", box).forEach((f) => (f.onsubmit = (e) => (e.preventDefault(), press(e.submitter, async () => (await api("/aso/experiments", { method: "PUT", body: { ...(f.dataset.x ? { id: f.dataset.x } : {}), ...Object.fromEntries(new FormData(f)) } }), renderStore())))));
  $$("[data-delx]").forEach((b) => (b.onclick = async () => confirm("Delete this experiment?") && (await api(`/aso/experiments?id=${encodeURIComponent(b.dataset.delx)}`, { method: "DELETE" }), renderStore())));
}

function files(o, box) {
  box.innerHTML = `<div class="panel"><h3>Export</h3><p class="hint">For the tools that send texts to the stores. Expo: <code>eas metadata:push</code> (App Store). fastlane: <code>supply</code> and <code>deliver</code> (both).</p><div class="inline"><button class="ghost" data-exp="fastlane">fastlane files</button><button class="ghost" data-exp="expo">Expo store.config.json</button></div><div id="exOut"></div></div>
    <h3>History</h3>${o.history.map((h) => `<details class="panel"><summary>${esc(o.stores[h.store]?.label || h.store)} · ${esc(h.locale)} · ${day(h.at)} <span class="hint">${esc(Object.keys(h.changed).map((k) => o.stores[h.store]?.fields[k]?.label || k).join(", "))}</span></summary>${Object.entries(h.changed).map(([k, c]) => `<p class="hint">${esc(o.stores[h.store]?.fields[k]?.label || k)}</p><pre class="code">− ${esc(c.from)}\n+ ${esc(c.to)}</pre>`).join("")}</details>`).join("") || `<p class="hint">No changes saved yet.</p>`}`;
  $$("[data-exp]").forEach((b) => (b.onclick = () => press(b, async () => {
    const r = await api(`/aso/export?format=${b.dataset.exp}`);
    $("#exOut").innerHTML = r.files.map((f, i) => `<div class="bar" style="margin:10px 0 4px"><code>${esc(f.path)}</code><span class="grow"></span><button class="ghost sm" data-cp="${i}">📋 Copy</button></div><pre class="code">${esc(f.text)}</pre>`).join("");
    $$("[data-cp]").forEach((x) => (x.onclick = () => copy(r.files[x.dataset.cp].text)));
  })));
}

// ── 🛠️ SEO tools ─────────────────────────────────────────────────────────────
const SEO = { audit: "🔍 Check a page", targets: "🎯 Target searches", write: "✍️ Write", schema: "🧩 Structured data", llms: "🤖 llms.txt" };
let seoView = localStorageGet("studio:seoView") || "audit";
export async function renderSeo() {
  const o = await api("/seo");
  if (!SEO[seoView]) seoView = "audit";
  $("#seoBody").innerHTML = `<h2>SEO tools</h2><p class="hint lead">Work on one page of <b>${esc(o.site.replace(/^https?:\/\//, "") || "your website")}</b> at a time. The daily check of every page, Google's and Bing's numbers and AI answers are in 🔎 Search.</p>
    ${o.site ? "" : `<div class="checks"><div class="w">This app has no website yet: All apps → Edit.</div></div>`}${subTabs("seTabs", SEO, seoView)}<div id="seView"></div>`;
  $$("#seTabs button").forEach((b) => (b.onclick = () => (localStorageSet("studio:seoView", (seoView = b.dataset.v)), renderSeo())));
  ({ audit, targets, write, schema, llms })[seoView](o, $("#seView"));
}
function audit(o, box, url = "", query = "") {
  box.innerHTML = `<form class="panel" id="auForm"><div class="duo"><label class="field"><span>Page</span><input name="url" value="${esc(url || `${o.site}/`)}" required></label><label class="field"><span>The search it should answer (optional)</span><input name="query" value="${esc(query)}" placeholder="e.g. how to play pallankuzhi"></label></div><button type="submit">🔍 Check</button></form><div id="auOut"></div>
    ${o.audits.length ? `<h3>Checked before</h3>${table(["Page", "Score", "To fix", "When"], o.audits.map((a) => `<tr><td><a href="#" data-au="${esc(a.url)}" data-q="${esc(a.query)}">${esc(a.url.replace(o.site, "") || "/")}</a></td><td>${a.score}</td><td>${a.issues}</td><td>${day(a.at)}</td></tr>`))}` : ""}`;
  $("#auForm").onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    press(e.submitter, async () => {
      const r = await api("/seo/audit", { method: "POST", body: f });
      $("#auOut").innerHTML = `<div class="duo"><div class="panel">${meter(r.score)}<div class="checks">${r.issues.map((i) => `<div class="${i.cost >= 10 ? "e" : "w"}">${esc(i.message)}</div>`).join("") || `<div class="g">Nothing to fix.</div>`}</div></div>
        <div class="panel"><h3>In Google it looks like this</h3><div style="color:var(--blue);font-size:18px">${esc((r.title || "(no title)").slice(0, 62))}</div><div class="ok-t" style="font-weight:400;font-size:13px">${esc(r.url)}</div><div style="font-size:14px">${esc((r.description || "(no description)").slice(0, 158))}</div>
          <p class="hint">${r.words} words · ${r.ms} ms · ${r.schemaTypes.length ? `structured data: ${esc(r.schemaTypes.join(", "))}` : "no structured data"}</p>
          ${r.match ? `<p>“${esc(r.match.query)}”: ${[["title", "title"], ["description", "description"], ["heading", "heading"], ["body", "text"], ["url", "address"]].map(([k, l]) => `${r.match[k] ? "✅" : "⬜"} ${l}`).join(" · ")}</p>` : ""}
          <details><summary class="hint">Headings</summary>${r.headings.map((h) => `<div>${esc(h)}</div>`).join("")}</details></div></div>`;
    }, "⏳ Reading the page…");
  };
  $$("[data-au]").forEach((a) => (a.onclick = (e) => (e.preventDefault(), audit(o, box, a.dataset.au, a.dataset.q), $("#auForm button").click())));
}
function targets(o, box) {
  box.innerHTML = `<form class="panel inline" id="tgAdd"><input name="query" class="grow" placeholder="A search people make" required maxlength="120"><input name="page" class="grow" placeholder="Our page for it, e.g. /games/chess"><button type="submit">➕ Add</button></form>
    ${o.targets.length ? table(["Search", "Our page", "Google position", "Clicks", "Seen", ""], o.targets.map((t) => `<tr><td><b>${esc(t.query)}</b></td><td>${t.page ? esc(t.page) : `<span class="hint">none yet</span>`}</td><td>${t.position ?? "–"}</td><td>${t.clicks ?? "–"}</td><td>${t.impressions ?? "–"}</td><td class="nowrap">${t.page ? `<button class="ghost sm" data-chk="${esc(t.id)}">🔍 Check</button>` : `<button class="ghost sm" data-brief="${esc(t.id)}" ${o.canWrite ? "" : "disabled"}>✍️ Plan an article</button>`} <button class="ghost sm" data-deltg="${esc(t.id)}">✕</button></td></tr>`)) : `<p class="hint">Add the searches the website should answer.</p>`}
    <p class="hint">${o.searchOn ? "The numbers are Google's own, for the last 28 days." : "Positions appear once Search Console is connected (Settings → Search)."}</p>`;
  $("#tgAdd").onsubmit = (e) => (e.preventDefault(), press(e.submitter, async () => (await api("/seo/targets", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }), renderSeo())));
  const t = (id) => o.targets.find((x) => x.id === id);
  $$("[data-chk]").forEach((b) => (b.onclick = () => {
    localStorageSet("studio:seoView", (seoView = "audit"));
    renderSeo().then(() => {
      $("#auForm [name=url]").value = `${o.site}${t(b.dataset.chk).page}`;
      $("#auForm [name=query]").value = t(b.dataset.chk).query;
      $("#auForm button").click();
    });
  }));
  $$("[data-brief]").forEach((b) => (b.onclick = () => press(b, async () => {
    await api("/seo/brief", { method: "POST", body: { query: t(b.dataset.brief).query } });
    localStorageSet("studio:seoView", (seoView = "write"));
    renderSeo();
  }, "⏳ Planning…")));
  $$("[data-deltg]").forEach((b) => (b.onclick = async () => (await api(`/seo/targets?id=${encodeURIComponent(b.dataset.deltg)}`, { method: "DELETE" }), renderSeo())));
}
function write(o, box) {
  const off = o.canWrite ? "" : "disabled";
  const brief = ({ brief: r, query, at }) => {
    const text = [`# ${r.title}`, r.description, "", r.answer, "", ...(r.outline || []).flatMap((s) => [`## ${s.heading}`, ...(s.points || []).map((p) => `- ${p}`), ""]), ...(r.questions || []).flatMap((q) => [`**${q.q}**`, q.a, ""]), r.about_app ? `About the app: ${r.about_app}` : ""].join("\n");
    return `<details class="panel"><summary><b>${esc(r.title)}</b> <span class="hint">“${esc(query)}” · ${day(at)}</span></summary><pre class="code">${esc(text)}</pre><button class="ghost sm" data-cp="${esc(text)}">📋 Copy</button></details>`;
  };
  box.innerHTML = `${o.canWrite ? "" : `<div class="checks"><div class="w">These need an AI: Settings → AI: writing.</div></div>`}
    <form class="panel" id="wrMeta"><h3>Title and description for a page</h3><div class="duo"><label class="field"><span>What the page is about</span><input name="topic" required></label><label class="field"><span>The search it answers</span><input name="query"></label></div><button type="submit" ${off}>✨ Write three</button><div id="wrOut"></div></form>
    <form class="panel" id="wrBrief"><h3>Plan an article that answers a search</h3><div class="inline"><input name="query" class="grow" placeholder="e.g. how to teach a child chess" required><button type="submit" ${off}>✨ Plan it</button></div><p class="hint">A person writes the article. Places marked [check] need looking up.</p></form>${o.briefs.map(brief).join("")}`;
  $("#wrMeta").onsubmit = (e) => (e.preventDefault(), press(e.submitter, async () => {
    const { options } = await api("/seo/meta", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
    $("#wrOut").innerHTML = options.map((x) => `<div class="conn" style="margin-top:8px;background:var(--bg)"><b>${esc(x.title)}</b> <span class="count ${x.titleLength > 65 ? "over" : ""}">${x.titleLength}</span><div>${esc(x.description)} <span class="count ${x.descriptionLength > 165 ? "over" : ""}">${x.descriptionLength}</span></div>${x.checks.errors.map((m) => `<div class="bad-t">${esc(m.message)}</div>`).join("")}<button type="button" class="ghost sm" data-cp="${esc(`${x.title}\n${x.description}`)}">📋 Copy</button></div>`).join("");
    copies(box);
  }, "⏳ Writing…"));
  $("#wrBrief").onsubmit = (e) => (e.preventDefault(), press(e.submitter, async () => (await api("/seo/brief", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }), renderSeo()), "⏳ Planning…"));
  copies(box);
}
const copies = (box) => $$("[data-cp]", box).forEach((b) => (b.onclick = () => copy(b.dataset.cp)));
function schema(o, box) {
  const FORMS = {
    faq: `<label class="field"><span>Questions and answers: a question, its answer on the next line, then an empty line</span><textarea data-k="faq" rows="8"></textarea></label>`,
    howto: `<label class="field"><span>Title</span><input data-k="name"></label><label class="field"><span>Steps, one per line</span><textarea data-k="steps" rows="6"></textarea></label>`,
    breadcrumbs: `<label class="field"><span>Pages above this one, one per line: Name | /path</span><textarea data-k="crumbs" rows="4">Home | /</textarea></label>`,
    video: `<div class="duo"><label class="field"><span>Title</span><input data-k="name"></label><label class="field"><span>Date</span><input type="date" data-k="uploadDate"></label><label class="field"><span>Description</span><input data-k="description"></label><label class="field"><span>Picture's address</span><input data-k="thumbnailUrl"></label><label class="field"><span>Video's page or player address</span><input data-k="embedUrl"></label></div>`,
    app: `<div class="duo"><label class="field"><span>Price to install (0 = free to install; blank = leave out)</span><input data-k="price" type="number" min="0" value="0"></label><label class="field"><span>Currency</span><input data-k="currency" value="INR" maxlength="3"></label></div>`,
  };
  box.innerHTML = `<div class="panel"><label class="field"><span>What does the page show?</span><select id="scType">${Object.entries(o.schemas).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label><div id="scForm"></div><button id="scGo">🧩 Make the code</button><p class="hint">Paste it into the page's head. Only describe what visitors can see on the page. Star ratings are left out on purpose: Google penalises made-up ones.</p><div id="scOut"></div></div>`;
  const pick = () => ($("#scForm").innerHTML = FORMS[$("#scType").value] || "");
  pick();
  $("#scType").onchange = pick;
  $("#scGo").onclick = (e) => press(e.target, async () => {
    const v = Object.fromEntries($$("#scForm [data-k]").map((el) => [el.dataset.k, el.value]));
    const input = { ...v, ...(v.faq !== undefined ? { items: v.faq.split(/\n\s*\n/).map((b) => b.trim().split("\n")).map(([q, ...a]) => ({ q, a: a.join(" ") })) } : {}), ...(v.steps !== undefined ? { steps: v.steps.split("\n") } : {}), ...(v.crumbs !== undefined ? { items: v.crumbs.split("\n").map((l) => l.split("|").map((x) => x.trim())).map(([name, path]) => ({ name, path })) } : {}) };
    const { html } = await api("/seo/schema", { method: "POST", body: { type: $("#scType").value, input } });
    $("#scOut").innerHTML = `<pre class="code">${esc(html)}</pre><button type="button" class="ghost sm" data-cp="${esc(html)}">📋 Copy</button>`;
    copies(box);
  });
}
async function llms(o, box) {
  box.innerHTML = `<p class="hint">Reading…</p>`;
  try {
    const { text } = await api("/seo/llms");
    box.innerHTML = `<p class="hint lead">A short, honest summary for AI assistants. Put it on the website as <code>/llms.txt</code>. Not every assistant reads it, but it's cheap to have. After a 🔎 Search check it lists your pages too.</p><pre class="code">${esc(text)}</pre><button class="ghost sm" data-cp="${esc(text)}">📋 Copy</button>`;
    copies(box);
  } catch (e) {
    box.innerHTML = `<div class="checks"><div class="w">${esc(e.message)}</div></div>`;
  }
}
