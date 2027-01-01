// 📣 Ads of the app on top: what its ads bring in (AdMob, AdSense), the videos and words for adverts we
// pay for, and what those cost. Nothing is changed at Google or Meta from here (docs/ads.md).
import { $, $$, api, app, copy, esc, follow, lib, pageFor, press, sendFile, toast } from "./core.js";

const num = (n) => Number(n || 0).toLocaleString("en-IN");
const money = (v, c) => (v === null || v === undefined ? "–" : new Intl.NumberFormat("en-IN", { style: "currency", currency: c || "USD" }).format(v));
const micro = (m, c) => (m === null || m === undefined ? "–" : money(m / 1e6, c));
const cents = (v, c) => (v === null || v === undefined ? "–" : money(v / 100, c));
const pct = (v, d = 0) => (v === null || v === undefined ? "–" : `${(v * 100).toFixed(d)}%`);
const day = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const chip = (cls, text) => `<span class="st ${cls}">${esc(text)}</span>`;
const table = (head, rows, empty = "Nothing yet.") => (rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr>${head.map((h) => `<th class="${h[0] === ">" ? "n" : ""}">${h.replace(/^>/, "")}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>` : `<p class="hint">${empty}</p>`);
const ext = (link, label) => (link ? `<a href="${esc(link[1])}" target="_blank" rel="noopener" class="btn-link">${esc(label || link[0])} ↗</a>` : "");

let part = "earnings";
let days = 28;
const PARTS = { earnings: ["Earnings", earnings], videos: ["Ad videos", videos], campaigns: ["Campaigns", campaigns], before: ["Before you publish", before] };

export async function renderAds() {
  $("#adsBody").innerHTML = `
    <div class="bar"><h2>📣 Ads</h2><span class="hint">${esc(app.name)}</span></div>
    <div class="seg sub-tabs">${Object.entries(PARTS).map(([k, [l]]) => `<button data-part="${k}" class="${k === part ? "on" : ""}">${l}</button>`).join("")}</div>
    <div id="adsPart"><p class="hint">Loading…</p></div>`;
  $$("#adsBody [data-part]").forEach((b) => (b.onclick = () => ((part = b.dataset.part), renderAds())));
  const shown = part;
  const el = $("#adsPart");
  await PARTS[part][1](el, () => shown === part && el.isConnected);
}

// ── Earnings ──
// "▲ 12%" next to the same number of days before. Rates move in points, not in percent of a percent.
function change(now, was, rate) {
  if (now === null || was === null || (!rate && !was)) return "";
  const d = rate ? now - was : now / was - 1;
  const text = rate ? `${Math.abs(d * 100).toFixed(1)} points` : `${Math.abs(Math.round(d * 100))}%`;
  return `<small>${Math.abs(d) < 0.0005 ? "no change" : `${d > 0 ? "▲" : "▼"} ${text}`}</small>`;
}
const tile = (value, label, delta = "", title = "") => `<div class="stat" title="${esc(title)}"><b>${value}</b><span>${label}</span>${delta}</div>`;
const HEAD = [">Estimated", ">Before", ">Requests", ">Filled", ">Shown", ">eCPM", ">Clicked"];
const figs = (r, c) => `<td class="n"><b>${micro(r.micros, c)}</b></td><td class="n">${micro(r.before.micros, c)}</td><td class="n">${num(r.requests)}</td><td class="n">${pct(r.matchRate)}</td><td class="n">${num(r.impressions)}</td><td class="n">${micro(r.ecpm, c)}</td><td class="n">${pct(r.clickRate, 1)}</td>`;
const split = (title, rows, c, sub) => `<h4>${title}</h4>${table([title.replace(/^By /, "").replace(/^./, (x) => x.toUpperCase()), ...HEAD], rows.slice(0, 12).map((r) => `<tr><td>${esc(r.name)}${sub ? `<br><small class="hint">${esc(sub(r))}</small>` : ""}</td>${figs(r, c)}</tr>`), "No ads in this time.")}${rows.length > 12 ? `<p class="hint">The first 12 of ${rows.length}.</p>` : ""}`;
function figures(f, c, { views } = {}) {
  const [t, b] = [f.total, f.before];
  return `
    <div class="stats ad-stats">
      ${tile(micro(t.micros, c), "Estimated earnings", change(t.micros, b.micros))}
      ${tile(num(t.impressions), "Ads shown", change(t.impressions, b.impressions))}
      ${tile(micro(t.ecpm, c), "eCPM", change(t.ecpm, b.ecpm), "Earnings for every 1,000 ads shown")}
      ${tile(pct(t.matchRate), "Filled", change(t.matchRate, b.matchRate, true), "Match rate: requests for which Google had an ad")}
      ${views ? tile(num(t.views), "Page views", change(t.views, b.views)) : tile(pct(t.showRate), "Shown of filled", change(t.showRate, b.showRate, true), "Show rate: ads that arrived and were shown")}
      ${tile(pct(t.clickRate, 1), "Clicked", change(t.clickRate, b.clickRate, true))}
    </div>
    <p class="hint">${day(f.from)} to ${day(f.to)}, next to as many days before. Today so far: ${micro(f.today.micros, c)}, ${num(f.today.impressions)} shown (Google adds the rest later).</p>`;
}
const byDay = (f, c) => `<details><summary>Day by day</summary>${table(["Day", ">Estimated", ">Requests", ">Filled", ">Shown", ">eCPM", ">Clicks"], [...f.days].reverse().map((d) => `<tr><td class="nowrap">${day(d.date)}</td><td class="n">${micro(d.micros, c)}</td><td class="n">${num(d.requests)}</td><td class="n">${pct(d.matchRate)}</td><td class="n">${num(d.impressions)}</td><td class="n">${micro(d.ecpm, c)}</td><td class="n">${num(d.clicks)}</td></tr>`))}</details>`;
const APPROVAL = { APPROVED: ["posted", "approved"], IN_REVIEW: ["draft", "in review"], ACTION_REQUIRED: ["failed", "needs something from you"] };
const SITE = { READY: ["posted", "ready"], GETTING_READY: ["draft", "being reviewed"], REQUIRES_REVIEW: ["draft", "review not asked for"], NEEDS_ATTENTION: ["failed", "needs attention"] };
const failed = (x) => (x.error ? `<div class="checks"><div class="e">✖ The last read failed: ${esc(x.error)}${x.okAt ? " The figures below are from before." : ""}</div></div>` : "");
const when = (x) => (x.okAt ? `Read ${new Date(x.okAt).toLocaleString()}` : "");

async function earnings(el, still) {
  const e = await api(`/ads/earnings?days=${days}`);
  if (!still()) return;
  const [m, s] = [e.admob, e.adsense];
  const read = m.at || s.at;
  el.innerHTML = `
    <div class="bar"><div class="seg">${e.ranges.map((d) => `<button data-days="${d}" class="${d === e.days ? "on" : ""}">${d} days</button>`).join("")}</div><span class="grow"></span>
      ${e.google.connected ? `<button id="aRead">🔄 Read from Google</button>` : ""}</div>
    <div class="log" id="aLog" hidden></div>
    ${e.google.connected ? "" : `<div class="panel"><h3>Connect Google</h3><p class="lead">AdMob and AdSense are read with one Google sign-in, the same that 💰 Finance uses. The Studio can only read: it can't change ads or payments.</p>${e.google.client ? `<a href="/oauth/google-ads/start?app=${encodeURIComponent(app.id)}"><button>Connect Google</button></a>` : `<p>First add the Google client under <a href="${pageFor(app.id, "finance")}">Finance → Setup</a>. The steps are written there.</p>`}</div>`}
    ${e.google.connected && !read ? `<p class="lead">Connected. Click “Read from Google” to fetch the last months.</p>` : ""}
    ${e.hints.length ? `<h3>Worth a look</h3><div class="checks">${e.hints.map((h) => `<div class="${h.level}">${h.level === "e" ? "✖" : "⚠"} <b>${esc(h.text)}</b> ${esc(h.why)} ${ext(e.links[h.link])}</div>`).join("")}</div><p class="hint">Fixed rules on the figures below, no AI.</p>` : read && e.google.connected && !m.error && !s.error ? `<div class="checks"><div class="g">✓ Nothing stands out.</div></div>` : ""}
    ${m.at ? `<div class="panel"><div class="bar"><h3>AdMob, ads in the app</h3><span class="grow"></span><span class="hint">${when(m)}</span></div>${failed(m)}
      ${m.apps?.length ? `<div class="chips">${m.apps.map((x) => chip(...(APPROVAL[x.approval] || ["draft", "state not given"]).map((v, i) => (i ? `${x.platform}: ${v}` : v)))).join("")}</div>` : m.error ? "" : `<p>None of the AdMob apps is linked to this app's store page, so there is nothing to show. ${ext(e.links.admobApps)}</p>`}
      ${(m.warnings || []).map((w) => `<p class="hint">Google says: ${esc(w)}</p>`).join("")}
      ${m.figures ? `${figures(m.figures, m.currency)}${split("By ad unit", m.figures.units, m.currency, (r) => `${r.platform}, ${r.format}`)}${split("By format", m.figures.formats, m.currency)}${split("By platform", m.figures.platforms, m.currency)}${split("By country", m.figures.countries, m.currency)}${byDay(m.figures, m.currency)}` : m.apps?.length ? `<p class="hint">No ads asked for yet.</p>` : ""}</div>` : ""}
    ${s.at ? `<div class="panel"><div class="bar"><h3>AdSense, ads on ${esc(e.site || "the website")}</h3><span class="grow"></span><span class="hint">${when(s)}</span></div>${failed(s)}
      ${s.sites?.length ? `<div class="chips">${s.sites.map((x) => chip(...(SITE[x.state] || ["draft", "state not given"]).map((v, i) => (i ? `${x.domain}: ${v}` : v)))).join("")}</div>` : s.error ? "" : `<p>This website isn't in AdSense. That's fine when it shows no ads. ${ext(e.links.adsenseSites)}</p>`}
      ${(s.warnings || []).map((w) => `<p class="hint">Google says: ${esc(w)}</p>`).join("")}
      ${s.figures ? `${figures(s.figures, s.currency, { views: true })}${split("By device", s.figures.platforms, s.currency)}${split("By country", s.figures.countries, s.currency)}${byDay(s.figures, s.currency)}` : s.sites?.length ? `<p class="hint">No ads shown yet.</p>` : ""}
      ${s.alerts?.length ? `<h4>Messages from AdSense</h4><p class="hint">About the company's whole account, not only this app.</p><div class="checks">${s.alerts.map((a) => `<div class="${a.level === "SEVERE" ? "e" : "w"}">${esc(a.text)}</div>`).join("")}</div>` : ""}
      ${s.payments?.length ? `<h4>Payments</h4><p class="hint">All websites of the company together. AdMob's own payments can't be read: ${ext(e.links.admobPayments)}</p>${table(["When", ">Amount"], s.payments.map((p) => `<tr><td>${p.date ? day(p.date) : "Not paid yet"}</td><td class="n">${esc(p.amount)}</td></tr>`))}` : ""}</div>` : ""}
    ${read ? `<p class="hint lead">All amounts are Google's estimates, by the day of the ad account's own time zone. What is paid is settled at the end of the month; that is under 💰 Finance.</p>` : ""}`;
  $$("[data-days]", el).forEach((b) => (b.onclick = () => ((days = Number(b.dataset.days)), renderAds())));
  const go = (run) => press($("#aRead"), async () => (await follow(await run, $("#aLog")), await renderAds()), "⏳ Reading…");
  if ($("#aRead")) $("#aRead").onclick = () => go(api("/ads/earnings", { method: "POST", body: {} }));
}

// ── Ad videos ──
const size = (b) => `${(b / 1048576).toFixed(1)} MB`;
const count = (s) => [...s].length;
let data = null;
const open = new Set();
async function videos(el, still) {
  data = await api("/ads/creatives");
  if (!still()) return;
  el.innerHTML = `
    <form class="bar" id="vNew"><input name="name" placeholder="Name of a new ad video" maxlength="80" required class="grow"><button>➕ Add</button>
      <label class="btn-link">📂 Import a folder's files<input type="file" id="vImport" multiple accept=".json,video/*" hidden></label></form>
    <p class="hint lead">One ad video is one idea, with a file for each shape (9:16, 1:1, 16:9) and its words. Import: choose creatives.json and its videos together. Importing again updates them.</p>
    <div class="log" id="vLog" hidden></div>
    <div id="vList">${data.creatives.map(creative).join("") || `<p class="hint">No ad videos yet.</p>`}</div>`;
  $("#vNew").onsubmit = (ev) => {
    ev.preventDefault();
    press($("#vNew button"), async () => {
      const c = await api("/ads/creatives", { method: "PUT", body: { name: new FormData(ev.target).get("name") } });
      open.add(c.id);
      await renderAds();
    });
  };
  $("#vImport").onchange = (ev) => importFiles([...ev.target.files]).catch((e) => toast(e.message, 9000)).finally(() => (ev.target.value = ""));
  data.creatives.forEach(wire);
}
async function importFiles(files) {
  const json = files.find((f) => /\.json$/i.test(f.name));
  if (!json) throw new Error("Choose creatives.json together with its videos.");
  let manifest;
  try {
    manifest = JSON.parse(await json.text());
  } catch {
    throw new Error("creatives.json isn't valid JSON.");
  }
  const { creatives } = await api("/ads/creatives/manifest", { method: "POST", body: manifest });
  const missing = creatives.flatMap((c) => c.files.map((f) => f.file)).filter((n) => !files.some((f) => f.name === n));
  if (missing.length) throw new Error(`Also choose: ${missing.join(", ")}`);
  const log = $("#vLog");
  log.hidden = false;
  const say = (t) => (log.textContent += `${t}\n`);
  log.textContent = "";
  for (const c of creatives) {
    await api("/ads/creatives", { method: "PUT", body: c.fields });
    for (const { file } of c.files) {
      say(`Sending ${file}…`);
      await sendFile(`/ads/creatives/${c.id}/files`, files.find((f) => f.name === file), "video/mp4");
    }
    say(`✓ ${c.fields.name}`);
  }
  toast(`${creatives.length} ad video(s) imported ✓`);
  await renderAds();
}
const PILL = { draft: "draft", ready: "approved", running: "posted", stopped: "planned" };
function place(f) {
  const groups = Object.groupBy ? Object.groupBy(f.places, (p) => p.group) : f.places.reduce((m, p) => ((m[p.group] ||= []).push(p), m), {});
  return Object.values(groups).flat().map((p) => `<li class="${p.ok ? "fit" : "nofit"}">${p.ok ? "✓" : "✕"} ${esc(p.label)}${p.why ? `: ${esc(p.why)}` : ""}</li>`).join("");
}
const fileCard = (c, f) => `
  <div class="pic ad-file" data-file="${esc(f.id)}">
    <video src="${lib(f.id)}" controls preload="metadata" playsinline class="${f.shape === "9:16" ? "tall" : ""}"></video>
    <p><b>${esc(f.shape === "other" ? "Unusual shape" : f.shape)}</b> · ${f.width}×${f.height} · ${f.seconds} s · ${size(f.bytes)}${f.sound ? "" : " · no sound"}<br><small class="hint">${esc(f.name)}</small></p>
    <ul class="fits">${place(f)}</ul>
    <label class="field"><span>YouTube link</span><input data-yt value="${esc(f.youtube)}" placeholder="https://youtu.be/…"></label>
    ${f.places.some((p) => p.todo) ? `<p class="hint">Google Ads takes videos only from YouTube: upload it there, then paste the link.</p>` : ""}
    <div class="inline"><a class="btn-link" href="${lib(f.id)}" download="${esc(f.name)}">⬇ Download</a><button class="ghost sm" data-drop>🗑 Delete</button></div>
  </div>`;
const line = (k, spec, v, i) => `<div class="ad-line"><div class="inline"><input data-text="${k}" data-i="${i}" value="${esc(v)}" aria-label="${esc(`${spec.platform}, ${spec.label} ${i + 1}`)}"><span class="count ${count(v) > spec.max ? "over" : ""}">${count(v)}/${spec.max}</span><button type="button" class="ghost sm" data-copy title="Copy">📋</button></div><div class="say"></div></div>`;
function creative(c) {
  const errors = c.problems.filter((p) => p.level === "e").length;
  const words = Object.values(c.texts).flat().length;
  return `
  <details class="panel ad" id="ad-${c.id}" ${open.has(c.id) || data.creatives.length === 1 ? "open" : ""}>
    <summary><b>${esc(c.name)}</b> ${chip(PILL[c.status], data.statuses[c.status])} <span class="hint">${c.files.map((f) => f.shape).join(", ") || "no file yet"} · ${words} text${words === 1 ? "" : "s"}${errors ? ` · <span class="bad-t">${errors} to fix</span>` : ""}</span></summary>
    <div class="pics">${c.files.map((f) => fileCard(c, f)).join("")}
      <label class="pic ad-add">➕ Add a video file<small class="hint">MP4. The same file name replaces the old one.</small><input type="file" accept="video/*" data-add hidden></label></div>
    <form data-form>
      <div class="fin-form">
        <label class="field"><span>Name</span><input name="name" value="${esc(c.name)}" maxlength="80" required></label>
        <label class="field"><span>Status</span><select name="status">${Object.entries(data.statuses).map(([k, l]) => `<option value="${k}" ${k === c.status ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
      <label class="field"><span>Hook: what stops the thumb in the first 2 seconds</span><input name="hook" value="${esc(c.hook)}" maxlength="200"></label><div class="say" data-hook></div>
      <div class="duo">${Object.entries(data.texts).map(([k, spec]) => `<div><h4>${esc(spec.platform)}: ${esc(spec.label.toLowerCase())} <span class="hint">${spec.max} characters, ${spec.count} at most</span></h4>${Array.from({ length: spec.count }, (_, i) => line(k, spec, c.texts[k][i] || "", i)).join("")}</div>`).join("")}</div>
      <label class="field"><span>Notes</span><textarea name="notes" rows="2" maxlength="2000">${esc(c.notes)}</textarea></label>
      <label class="check"><input type="checkbox" name="aiLabel" ${c.aiLabel ? "checked" : ""}><span>Made partly with AI: switch on the AI label in Google Ads and Ads Manager</span></label>
      <div class="inline"><button>💾 Save</button><button type="button" class="ghost" data-delete>🗑 Delete this ad video</button></div>
    </form>
  </details>`;
}
const textsOf = (box) => Object.fromEntries(Object.keys(data.texts).map((k) => [k, $$(`[data-text="${k}"]`, box).map((i) => i.value)]));
function showProblems(box, problems) {
  $$(".say", box).forEach((s) => (s.innerHTML = ""));
  for (const p of problems) {
    // Empty boxes are left out when the server counts, so find the line by its place among the filled ones.
    const at = p.field === "hook" ? $("[data-hook]", box) : $$(`[data-text="${p.field}"]`, box).filter((i) => i.value.trim())[p.index]?.closest(".ad-line").querySelector(".say");
    at?.insertAdjacentHTML("beforeend", `<small class="${p.level === "e" ? "bad-t" : "warn-t"}">${p.level === "e" ? "✖" : "⚠"} ${esc(p.message)}</small>`);
  }
}
function wire(c) {
  const box = $(`#ad-${c.id}`);
  const form = $("[data-form]", box);
  const base = `/ads/creatives/${c.id}`;
  let timer;
  showProblems(box, c.problems);
  box.ontoggle = () => (box.open ? open.add(c.id) : open.delete(c.id));
  const redraw = async () => (open.add(c.id), renderAds());
  form.oninput = (ev) => {
    const k = ev.target.dataset.text;
    if (k) {
      const n = ev.target.parentElement.querySelector(".count");
      n.textContent = `${count(ev.target.value)}/${data.texts[k].max}`;
      n.classList.toggle("over", count(ev.target.value) > data.texts[k].max);
    }
    if (!k && ev.target.name !== "hook") return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const r = await api("/ads/creatives/check", { method: "POST", body: { hook: form.hook.value, texts: textsOf(box) } }).catch(() => null);
      if (r && box.isConnected) showProblems(box, r.problems);
    }, 600);
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    press($("button:not([type])", form), async () => {
      await api("/ads/creatives", { method: "PUT", body: { id: c.id, name: form.name.value, hook: form.hook.value, notes: form.notes.value, aiLabel: form.aiLabel.checked, texts: textsOf(box), ...(form.status.value !== c.status ? { status: form.status.value } : {}) } });
      toast("Saved ✓");
      await redraw();
    });
  };
  $$("[data-copy]", box).forEach((b) => (b.onclick = () => copy(b.parentElement.querySelector("input").value)));
  $("[data-delete]", box).onclick = (ev) => confirm(`Delete “${c.name}” with its ${c.files.length} file(s)? Adverts already running at Google or Meta are not touched.`) && press(ev.target, async () => (await api(base, { method: "DELETE" }), open.delete(c.id), renderAds()));
  $("[data-add]", box).onchange = async (ev) => {
    const label = $(".ad-add", box);
    label.firstChild.textContent = "⏳ Sending…";
    try {
      await sendFile(`${base}/files`, ev.target.files[0], "video/mp4");
    } catch (e) {
      toast(e.message, 9000);
    }
    await redraw();
  };
  $$("[data-file]", box).forEach((card) => {
    const file = card.dataset.file;
    $("[data-yt]", card).onchange = (ev) => api(`${base}/files`, { method: "PATCH", body: { file, youtube: ev.target.value } }).then(() => (toast("Saved ✓"), redraw()), (e) => toast(e.message, 8000));
    $("[data-drop]", card).onclick = (ev) => confirm("Delete this video file from the Studio?") && press(ev.target, async () => (await api(`${base}/files?file=${encodeURIComponent(file)}`, { method: "DELETE" }), redraw()));
  });
}

// ── Campaigns ──
let editing = null;
async function campaigns(el, still) {
  const [c, v] = await Promise.all([api("/ads/campaigns"), api("/ads/creatives")]);
  if (!still()) return;
  const name = Object.fromEntries(c.providers.map((p) => [p.id, p.label]));
  const video = Object.fromEntries(v.creatives.map((x) => [x.id, x.name]));
  const it = c.campaigns.find((x) => x.id === editing) || { platform: "google", currency: c.campaigns[0]?.currency || "INR", countries: [], creatives: [] };
  const dec = (n) => (n === null || n === undefined ? "" : (n / 100).toFixed(2));
  const f = (key, label, value, attrs = "") => `<label class="field"><span>${label}</span><input name="${key}" value="${esc(value ?? "")}" ${attrs}></label>`;
  el.innerHTML = `
    ${c.totals.map((t) => `<div class="stats">${tile(cents(t.spent, t.currency), `Spent (${t.campaigns} campaign${t.campaigns === 1 ? "" : "s"})`)}${tile(num(t.installs), "Installs")}${tile(cents(t.perInstall, t.currency), "Cost per install")}${tile(pct(t.clickRate, 1), "Click rate")}</div>`).join("")}
    ${table(["Campaign", "Dates", ">A day", ">Spent", ">Shown", ">Clicks", ">Click rate", ">Installs", ">Per install", ""], c.campaigns.map((x) => `<tr><td><b>${esc(x.name)}</b><br><small class="hint">${esc([name[x.platform], x.countries.join(", "), ...x.creatives.map((i) => video[i])].filter(Boolean).join(" · "))}</small>${x.note ? `<br><small>${esc(x.note)}</small>` : ""}</td><td class="nowrap">${day(x.start)}${x.end ? `<br>to ${day(x.end)}` : ""}</td><td class="n">${cents(x.dailyBudget, x.currency)}</td><td class="n">${cents(x.spent, x.currency)}</td><td class="n">${x.impressions === null ? "–" : num(x.impressions)}</td><td class="n">${x.clicks === null ? "–" : num(x.clicks)}</td><td class="n">${pct(x.clickRate, 1)}</td><td class="n">${x.installs === null ? "–" : num(x.installs)}</td><td class="n"><b>${cents(x.perInstall, x.currency)}</b></td><td class="nowrap"><button class="ghost sm" data-edit="${x.id}">Change</button> <button class="ghost sm" data-del="${x.id}" aria-label="Delete ${esc(x.name)}">🗑</button></td></tr>`), "No campaigns yet. Add the first one below.")}
    <form class="panel" id="cForm"><h3>${it.id ? `Change “${esc(it.name)}”` : "Add a campaign"}</h3>
      <p class="hint">Copy the numbers from Google Ads or Ads Manager. Leave empty what you don't know: empty isn't counted as zero.</p>
      <div class="fin-form">${f("name", "Name", it.name, 'required maxlength="100"')}
        <label class="field"><span>Where</span><select name="platform">${c.providers.map((p) => `<option value="${p.id}" ${p.id === it.platform ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select></label>
        ${f("countries", "Countries", it.countries.join(", "), 'placeholder="IN, AE"')}${f("currency", "Currency", it.currency, 'maxlength="3" required')}
        ${f("start", "First day", it.start, 'type="date"')}${f("end", "Last day", it.end, 'type="date"')}
        ${f("dailyBudget", "Budget a day", dec(it.dailyBudget), 'inputmode="decimal"')}${f("spent", "Spent so far", dec(it.spent), 'inputmode="decimal"')}
        ${f("impressions", "Times shown", it.impressions, 'inputmode="numeric"')}${f("clicks", "Clicks", it.clicks, 'inputmode="numeric"')}${f("installs", "Installs", it.installs, 'inputmode="numeric"')}</div>
      ${v.creatives.length ? `<div class="chips">${v.creatives.map((x) => `<label class="check"><input type="checkbox" name="creatives" value="${x.id}" ${it.creatives.includes(x.id) ? "checked" : ""}> ${esc(x.name)}</label>`).join("")}</div>` : ""}
      <label class="field"><span>Note</span><textarea name="note" rows="2" maxlength="1000">${esc(it.note || "")}</textarea></label>
      <div class="inline"><button>💾 ${it.id ? "Save" : "Add"}</button>${it.id ? `<button type="button" class="ghost" id="cNew">Cancel</button>` : ""}</div></form>
    <div class="panel" id="calc"><h3>What could a budget bring?</h3>
      <p class="hint">Type what you expect one install to cost. Your own campaigns above are the best guide; the Studio doesn't guess a price.</p>
      <div class="fin-form"><label class="field"><span>Budget a day</span><input id="kDay" inputmode="decimal"></label><label class="field"><span>Days</span><input id="kDays" inputmode="numeric" value="7"></label><label class="field"><span>Cost of one install</span><input id="kCost" inputmode="decimal"></label></div>
      <p id="kOut" aria-live="polite"></p></div>
    <div class="panel"><h3>Reading campaigns by itself</h3><p>Google Ads and Meta are <b>not connected yet</b>: these numbers are typed in by hand. To connect them later, each needs:</p>
      ${c.providers.filter((p) => p.needs.length).map((p) => `<p><b>${esc(p.label)}</b>: ${esc(p.needs.join("; "))}. ${ext(["", p.console], "Open")}</p>`).join("")}</div>`;
  $$("[data-edit]", el).forEach((b) => (b.onclick = async () => ((editing = b.dataset.edit), await renderAds(), $("#cForm").scrollIntoView({ block: "start" }))));
  $$("[data-del]", el).forEach((b) => (b.onclick = () => confirm("Delete this campaign from the Studio? At Google or Meta it stays as it is.") && press(b, async () => (await api(`/ads/campaigns/${b.dataset.del}`, { method: "DELETE" }), renderAds()))));
  if ($("#cNew")) $("#cNew").onclick = () => ((editing = null), renderAds());
  $("#cForm").onsubmit = (ev) => {
    ev.preventDefault();
    const d = new FormData(ev.target);
    press($("#cForm button"), async () => {
      await api(`/ads/campaigns${it.id ? `/${it.id}` : ""}`, { method: it.id ? "PATCH" : "POST", body: { ...Object.fromEntries(d), creatives: d.getAll("creatives") } });
      editing = null;
      toast("Saved ✓");
      await renderAds();
    });
  };
  const n = (id) => Number($(id).value.replace(/[,\s]/g, ""));
  $("#calc").oninput = () => {
    const [perDay, d, cost] = [n("#kDay"), n("#kDays"), n("#kCost")];
    $("#kOut").innerHTML = perDay > 0 && d > 0 && cost > 0 ? `${num(Math.round(perDay * d * 100) / 100)} in all ÷ ${num(cost)} = about <b>${num(Math.floor((perDay * d) / cost))} installs</b>` : "";
  };
}

// ── Before you publish ──
async function before(el, still) {
  const c = await api("/ads/checklist");
  if (!still()) return;
  el.innerHTML = `
    <p class="hint lead">Read from the platforms' pages on ${day(c.checked)}. Rules change, and the official page counts. This isn't legal advice.</p>
    ${c.sections.map((s) => `<div class="panel"><h3>${esc(s.title)}</h3><ul class="ad-list">${s.items.map((i) => `<li>${esc(i.text)} ${(i.links || []).map((l) => ext(c.links[l])).join(" ")}</li>`).join("")}</ul></div>`).join("")}
    <div class="panel"><h3>Where to change things</h3><p class="lead">The Studio only reads Google's figures. Ad units, blocked categories and payments are changed there:</p>
      ${c.consoles.map((g) => `<p><b>${esc(g.title)}</b><br>${g.links.map((l) => ext(c.links[l])).join(" ")}</p>`).join("")}
      ${c.adSwitch ? `<p><b>Ads on or off for everybody</b><br>In the app's own admin portal. ${ext(["", c.adSwitch], "Open Admin → Ads")}</p>` : ""}</div>`;
}
