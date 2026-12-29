// 💰 Finance: the whole company's money, whichever app is chosen on top. It reads and prepares;
// filing a return, changing a bank account or a payment profile stays on the official sites.
import { $, $$, api, esc, press, sendFile, toast } from "./core.js";

const inr = (paise, d = 2) => `${paise < 0 ? "−" : ""}₹${(Math.abs(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const cur = (micros, c) => (micros === null || micros === undefined ? "?" : new Intl.NumberFormat("en-IN", { style: "currency", currency: c || "INR" }).format(micros / 1e6));
const day = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
const num = (n) => Number(n || 0).toLocaleString("en-IN");
const thisMonth = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const label = (m) => new Date(`${m}-15`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
const WHO = { web: "Website", google: "Google Play", apple: "App Store", adsense: "AdSense", admob: "AdMob" };
const MB8 = 8 * 1048576;

let month = thisMonth();
let part = "overview";
const PARTS = { overview: ["Overview", overview], sales: ["Sales", sales], ads: ["Ads", ads], gst: ["GST figures", gst], file: ["File GST", filing], expenses: ["Expenses", expenses], receipts: ["Payouts", receipts], setup: ["Setup", setup] };

export async function renderFinance() {
  $("#financeBody").innerHTML = `
    <div class="bar"><h2>💰 Finance</h2><span class="hint">All Dhil Tech apps together</span><span class="grow"></span>
      <label class="inline">Month <input type="month" id="fMonth" value="${month}" max="${thisMonth()}"></label>
      <button class="ghost" id="fSync">🔄 Read again</button></div>
    <div class="seg sub-tabs">${Object.entries(PARTS).map(([k, [l]]) => `<button data-part="${k}" class="${k === part ? "on" : ""}">${l}</button>`).join("")}</div>
    <div id="fPart"><p class="hint">Loading…</p></div>`;
  $("#fMonth").onchange = () => $("#fMonth").value && ((month = $("#fMonth").value), renderFinance());
  $("#fSync").onclick = (e) => press(e.currentTarget, sync, "⏳ Reading…");
  $$("#financeBody [data-part]").forEach((b) => (b.onclick = () => go(b.dataset.part)));
  await PARTS[part][1]($("#fPart"));
}
const go = (p) => ((part = p), renderFinance());
async function sync() {
  await api("/finance/sync", { method: "POST", body: {} });
  let s;
  do {
    await new Promise((r) => setTimeout(r, 1500));
    s = await api("/finance/sync");
  } while (s.running);
  const bad = Object.entries(s.sync.sources || {}).filter(([, v]) => v.error);
  toast(bad.length ? `Couldn't read ${bad.map(([k]) => WHO[k] || k).join(", ")}. The reason is under Setup.` : "Up to date ✓", 6000);
  await renderFinance();
}
const table = (head, rows, empty) => (rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr>${head.map((h) => `<th class="${h[0] === ">" ? "n" : ""}">${h.replace(/^>/, "")}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>` : `<p class="hint">${empty}</p>`);
const issues = (list) => `<div class="checks">${list.map((i) => `<div class="${i.level}">${i.level === "e" ? "✖" : "⚠"} ${esc(i.text)} ${i.tab && i.tab !== part ? `<button class="ghost sm" data-go="${i.tab}">Open ${PARTS[i.tab][0]}</button>` : ""}</div>`).join("")}</div>`;
const wireGo = (el) => $$("[data-go]", el).forEach((b) => (b.onclick = () => go(b.dataset.go)));

// ── Overview ──
async function overview(el) {
  const o = await api(`/finance?month=${month}`);
  const p = o.gst.papers;
  const now = o.year.rows.find((r) => r.month === month);
  const sum = (k) => o.year.rows.reduce((n, r) => n + r[k], 0);
  const waiting = [...(o.google.connected ? [] : ["AdSense and AdMob"]), ...o.feeds.filter((f) => !f.ready).map((f) => `${f.name}'s sales`)];
  const broken = Object.entries(o.sync.sources || {}).filter(([, v]) => v.error).map(([k]) => WHO[k] || o.feeds.find((f) => f.app === k)?.name || k);
  el.innerHTML = `
    ${waiting.length ? `<div class="checks"><div class="w">⚠ Not connected yet: ${esc(waiting.join(", "))}. Their money isn't in these figures. <button class="ghost sm" data-go="setup">Open Setup</button></div></div>` : ""}
    ${broken.length ? `<div class="checks"><div class="e">✖ The last read failed for ${esc(broken.join(", "))}, so these figures may be old. <button class="ghost sm" data-go="setup">See why</button></div></div>` : ""}
    <div class="stats">
      <div class="stat"><b>${inr(now?.total, 0)}</b><span>Sales and ads, ${label(month)}</span></div>
      <div class="stat"><b>${inr(sum("total"), 0)}</b><span>This year (${o.year.year})</span></div>
      <div class="stat"><b>${inr(p.gstr3b.cash.total, 0)}</b><span>GST to pay, ${o.gst.quarterly ? "this quarter" : label(month)}</span></div>
      <div class="stat"><b>${p.issues.filter((i) => i.level === "e").length}</b><span>To fix before filing</span></div></div>
    ${o.next ? `<div class="checks"><div class="${o.next.late ? "e" : "w"}">${o.next.late ? "✖" : "⚠"} Next to file: <b>${o.next.form} for ${label(o.next.period)}</b>, due ${day(o.next.due)}${o.next.late ? " (passed)" : ""}. <button class="ghost sm" data-go="file">Show me how</button></div></div>` : ""}
    <h3>Returns</h3>${returns(o.gst)}
    ${p.issues.length ? `<h3>Before you file</h3>${issues(p.issues)}` : ""}
    <h3>Month by month, ${o.year.year}</h3>
    ${table(["Month", ">Website", ">Google Play", ">App Store", ">AdSense", ">AdMob", ">Total", ">GST on sales", ">Spent", ">Reached the bank", ">TDS"],
      [...o.year.rows].reverse().map((r) => `<tr><td class="nowrap">${label(r.month)}${r.leftOut ? ` <span class="warn-t" title="Some amounts are left out: a price or an exchange rate is missing">⚠</span>` : ""}</td>${["web", "google", "apple", "adsense", "admob", "total", "gst", "spent", "received", "tds"].map((k) => `<td class="n">${r[k] ? inr(r[k]) : "–"}</td>`).join("")}</tr>`), "Nothing yet this year.")}
    <p class="hint">What customers and Google paid, GST included, before the stores' fees. Test purchases aren't counted. Last read: ${o.sync.at ? new Date(o.sync.at).toLocaleString() : "never"}.</p>`;
  wireGo(el);
  wireReturns(el);
}

// ── GST ──
function returns(g) {
  return table(["Return", "For", "Due", "Filed", ""], g.returns.map((r) => {
    const late = !r.filedOn && r.due < today();
    return `<tr><td><b>${r.form}</b></td><td>${label(r.period)}</td><td class="${late ? "bad-t" : ""}">${day(r.due)}${late ? " (passed)" : ""}</td>
      <td>${r.filedOn ? `<span class="ok-t">✓ ${day(r.filedOn)}</span> ${esc(r.arn)}${r.changed ? `<br><span class="warn-t">The figures changed after you filed. Correct it in the next return.</span>` : ""}` : "Not marked"}</td>
      <td>${r.filedOn ? `<button class="ghost sm" data-unfile="${r.period}|${r.form}">Undo</button>` : `<button class="ghost sm" data-file="${r.period}|${r.form}">I filed this</button>`}</td></tr>`;
  }), "Nothing is due.");
}
function wireReturns(el) {
  $$("[data-file]", el).forEach((b) => (b.onclick = () => {
    const [period, form] = b.dataset.file.split("|");
    const arn = prompt(`${form} for ${label(period)}: paste the ARN from the GST portal (or leave it empty).`);
    if (arn === null) return;
    const filedOn = prompt("Filed on (YYYY-MM-DD)", today());
    if (filedOn) press(b, async () => (await api("/finance/filed", { method: "POST", body: { period, form, arn, filedOn } }), renderFinance()));
  }));
  $$("[data-unfile]", el).forEach((b) => (b.onclick = () => {
    const [period, form] = b.dataset.unfile.split("|");
    if (confirm(`Mark ${form} for ${label(period)} as not filed? This only changes the Studio, not the GST portal.`)) press(b, async () => (await api(`/finance/filed?period=${period}&form=${form}`, { method: "DELETE" }), renderFinance()));
  }));
}
const taxRow = (name, x) => `<tr><td>${name}</td>${["taxable", "igst", "cgst", "sgst"].map((k) => `<td class="n">${x[k] === undefined ? "" : inr(x[k])}</td>`).join("")}</tr>`;
async function gst(el) {
  const g = await api(`/finance/gst?month=${month}`);
  const p = g.papers;
  const b = p.gstr3b;
  const period = g.quarterly ? `${label(g.months[0])} to ${label(g.months.at(-1))}` : label(month);
  el.innerHTML = `
    <div class="bar"><h3 style="margin:0">Figures for ${period}</h3><span class="grow"></span><a href="/api/finance/pack?month=${month}"><button>⬇ Download everything (zip)</button></a></div>
    <p class="hint lead">The figures behind your return. To file it step by step, open <button class="ghost sm" data-go="file">File GST</button>.</p>
    ${returns(g)}
    ${p.issues.length ? `<h3>Check first</h3>${issues(p.issues)}` : `<div class="checks"><div class="g">✓ Nothing to fix.</div></div>`}
    <h3>GSTR-3B</h3>${table(["Line", ">Taxable value", ">IGST", ">CGST", ">SGST"], [
      taxRow("3.1(a) Taxable sales", b.taxable), taxRow("3.1(b) Exports (zero-rated)", { taxable: b.zeroRated }), taxRow("3.1(d) Reverse charge", b.reverse),
      taxRow("4(A)(2) Credit: services from abroad", b.itc.import), taxRow("4(A)(3) Credit: other reverse charge", b.itc.reverse), taxRow("4(A)(5) Credit: other bills", b.itc.other),
      `<tr><td><b>Left to pay after credit</b></td><td></td>${["igst", "cgst", "sgst"].map((k) => `<td class="n"><b>${inr(b.cash[k])}</b></td>`).join("")}</tr>`,
      `<tr><td><b>Reverse charge, always in cash</b></td><td class="n"><b>${inr(b.cash.reverse)}</b></td><td></td><td></td><td></td></tr>`])}
    <p class="hint">Only this period's credit is used here. Credit carried from earlier months is in your ledger on the GST portal${b.tcs ? `, and so is the ${inr(b.tcs)} TCS the stores took` : ""}.</p>
    <h3>GSTR-1, Table 7: sales to people, by state</h3>${table(["Place of supply", "Sold through", ">Rate", ">Taxable value", ">IGST", ">CGST", ">SGST"], p.gstr1.b2cs.map((x) => `<tr><td>${esc(x.pos)}</td><td>${WHO[x.via] || "Own website"}</td><td class="n">${x.rate}%</td>${["taxable", "igst", "cgst", "sgst"].map((k) => `<td class="n">${inr(x[k])}</td>`).join("")}</tr>`), "No sales in India.")}
    <h3>Table 6A: exports</h3>${table(["Month", "From", "Your invoice", ">Amount", ">In rupees"], p.gstr1.exports.map((x) => `<tr><td>${label(x.month)}</td><td>${WHO[x.from]}</td><td>${esc(x.invoiceNo || "–")}</td><td class="n">${cur(x.micros, x.currency)}</td><td class="n">${inr(x.taxable)}</td></tr>`), "No income from abroad.")}
    <h3>Table 12: by service code</h3>${table(["SAC", "What", ">Quantity", ">Total", ">Rate", ">Taxable value", ">Tax"], p.gstr1.hsn.map((x) => `<tr><td>${esc(x.sac || "not set")}</td><td>${esc(x.what)}</td><td class="n">${x.quantity}</td><td class="n">${inr(x.total)}</td><td class="n">${x.rate}%</td><td class="n">${inr(x.taxable)}</td><td class="n">${inr(x.igst + x.cgst + x.sgst)}</td></tr>`), "No sales in India.")}
    <h3>Table 13: invoice numbers</h3>${table(["Series", "From", "To", ">Numbers", ">Missing"], p.gstr1.docs.map((x) => `<tr><td>${esc(x.series)}</td><td>${esc(x.from)}</td><td>${esc(x.to)}</td><td class="n">${x.total}</td><td class="n">${x.missing}</td></tr>`), "No website invoices.")}
    <h3>Table 14: sales through the app stores</h3>${table(["Store", "Its GSTIN", ">Net value", ">IGST", ">CGST", ">SGST"], p.gstr1.eco.map((x) => `<tr><td>${WHO[x.via]}</td><td>${esc(x.gstin || "not set")}</td>${["taxable", "igst", "cgst", "sgst"].map((k) => `<td class="n">${inr(x[k])}</td>`).join("")}</tr>`), "No store sales in India.")}
    <p class="hint">Store sales are in Table 7 and also in Table 14, as the GST portal asks.</p>`;
  wireGo(el);
  wireReturns(el);
}

// ── File GST: every return since registration, and the clicks for the next one ──
let shown = null;
const boxes = (list) => list.map((b) => `<div class="fill">${b.row ? `<b>${esc(b.row)}</b>` : ""}${b.values.map(([l, v]) => `<span><small>${esc(l)}</small><button type="button" class="ghost sm" data-copy="${esc(v)}" title="Copy">${esc(v)}</button></span>`).join("")}</div>`).join("");
async function filing(el) {
  const f = await api("/finance/filing");
  const key = (r) => `${r.period}|${r.form}`;
  const name = (r) => `${r.form} for ${r.months.length > 1 ? `${label(r.months[0])} to ${label(r.months.at(-1))}` : label(r.period)}`;
  const can = f.returns.filter((r) => r.steps);
  const now = can.find((r) => key(r) === shown) || can.find((r) => r.next) || can[0];
  const late = can.filter((r) => r.late && r.form !== "PMT-06");
  const fees = late.reduce((n, r) => n + r.fee, 0);
  const portal = `<a href="https://www.gst.gov.in" target="_blank" rel="noopener"><button type="button">Open gst.gov.in ↗</button></a>`;
  el.innerHTML = `
    <p class="hint lead">Keep this page and the GST site side by side: it shows what to click, and your own figures to copy into each box. No app can file for you unless a licensed GST provider (GSP) connects it, and a return is due <b>even for a month with no sales</b>.</p>
    ${f.registered ? "" : `<div class="checks"><div class="e">✖ Enter the day your GST registration started, so the Studio knows your returns. <button class="ghost sm" data-go="setup">Open Setup</button></div></div>`}
    ${late.length ? `<div class="checks"><div class="e">✖ ${late.length} return(s) aren't marked as filed and their date has passed. If you filed them already, click “I filed this”. If not, file them oldest first. Late fee: up to about ${inr(fees, 0)} by the usual rules; the portal shows the real one.</div></div>` : ""}
    ${now ? `<div class="panel"><div class="bar"><h3 style="margin:0">${name(now)}${now.nil ? ` <span class="tag">nil</span>` : ""}</h3>${now.open ? "" : `<span class="tag">opens after ${label(now.period)}</span>`}<span class="${now.late ? "bad-t" : "hint"}">Due ${day(now.due)}${now.late ? `, ${now.late} days ago` : ""}</span><span class="grow"></span>${portal}</div>
      ${now.open ? "" : `<div class="checks"><div class="w">⚠ The portal takes this one from the 1st of next month. The figures below are so far, and grow with new sales.</div></div>`}
      ${now.blockedBy ? `<div class="checks"><div class="w">⚠ File ${now.blockedBy.form} for ${label(now.blockedBy.period)} first: the portal takes them in order.</div></div>` : ""}
      ${f.unsure.length ? `<div class="checks"><div class="w">⚠ The Studio can't see ${esc(f.unsure.join(", "))}. ${now.nil ? "File it as nil only if there was no money from there." : "Add that money yourself."}</div></div>` : ""}
      ${now.fix.length ? `<p><b>Fix first</b></p><div class="fix">${issues(now.fix)}</div>` : ""}
      <ol class="steps">${now.steps.map((s) => `<li><b>${esc(s.title)}</b>${s.text ? `<p>${esc(s.text)}</p>` : ""}${boxes(s.boxes)}</li>`).join("")}</ol>
      ${now.lines.length ? `<details class="once" open><summary><b>The sales behind these figures</b></summary>${table(["Date", "App", "Through", "Invoice", "Buyer is in", ">Paid", ">Before GST", ">IGST", ">CGST", ">SGST"], now.lines.map((x) => `<tr><td class="nowrap">${day(x.at)}</td><td>${esc(x.app)}</td><td>${WHO[x.via]}${x.refund ? ` <span class="tag">refund</span>` : ""}</td><td>${esc(x.ref)}</td><td>${x.place ? esc(x.place) : `<span class="warn-t">State unknown</span>`}</td>${["total", "taxable", "igst", "cgst", "sgst"].map((k) => `<td class="n">${inr(x[k])}</td>`).join("")}</tr>`), "")}</details>` : ""}
      <div class="inline">${now.open ? `<button data-file="${key(now)}">✓ I filed this</button>` : ""}<span class="hint">Click a figure to copy it.</span></div></div>` : f.registered ? `<div class="checks"><div class="g">✓ Every return is filed.</div></div>` : ""}
    ${f.registered ? `<h3>All your returns</h3>${table(["Return", "Due", ">Late fee, about", "Filed", ""], f.returns.map((r) => `<tr><td><b>${name(r)}</b>${r.nil && r.open ? ` <span class="tag">nil</span>` : ""}</td><td class="nowrap ${r.late ? "bad-t" : ""}">${day(r.due)}${r.late ? " (passed)" : ""}</td><td class="n">${r.fee ? inr(r.fee, 0) : ""}</td>
      <td>${r.filedOn ? `<span class="ok-t">✓ ${day(r.filedOn)}</span> ${esc(r.arn)}${r.changed ? `<br><span class="warn-t">The figures changed after you filed. Correct it in the next return.</span>` : ""}` : r.open ? "Not marked" : "Opens after the period ends"}</td>
      <td class="nowrap">${r.filedOn ? `${r.nil || r.form === "PMT-06" ? "" : `<button class="ghost sm" data-nil="${key(r)}|${r.filedOn}|${esc(r.arn)}">It was filed as nil</button> `}<button class="ghost sm" data-unfile="${key(r)}">Undo</button>` : `<button class="ghost sm" data-how="${key(r)}">Steps</button>${r.open ? ` <button class="ghost sm" data-file="${key(r)}">I filed this</button>` : ""}`}</td></tr>`), "")}
    <p class="hint">Check it against the Returns Dashboard on the GST site, which shows what is really filed.</p>` : ""}
    <h3>Do once</h3>${f.once.map((o) => `<details class="panel once" ${o.done ? "" : "open"}><summary>${o.done ? "✅" : "⬜"} <b>${esc(o.title)}</b>${o.by && !o.done ? ` <span class="${o.by < f.today ? "bad-t" : "hint"}">by ${day(o.by)}</span>` : ""}</summary>
      <p>${esc(o.why)}</p><p><b>Where:</b> ${esc(o.how)}</p><div class="inline">${o.tick ? `<label class="check"><input type="checkbox" data-tick="${o.id}" ${o.done ? "checked" : ""}> Done</label>` : `<button class="ghost sm" data-go="setup">Enter it in Setup</button>`}${o.link ? `<a class="btn-link" href="${o.link}" target="_blank" rel="noopener">Where this comes from ↗</a>` : ""}</div></details>`).join("")}
    <p class="hint">Steps checked against the GST site's own guides (<a href="https://tutorial.gst.gov.in/userguide/returns/Manual__Filing_Nil_Form_GSTR-1_Online_by_Normal_Taxpayer.htm" target="_blank" rel="noopener">nil GSTR-1 ↗</a>, <a href="https://tutorial.gst.gov.in/userguide/returns/GSTR3B_-_File_Nil_Return.htm" target="_blank" rel="noopener">nil GSTR-3B ↗</a>, <a href="https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm" target="_blank" rel="noopener">GSTR-1 ↗</a>, <a href="https://tutorial.gst.gov.in/userguide/returns/Create_and_Submit_GSTR3B.htm" target="_blank" rel="noopener">GSTR-3B ↗</a>) in December 2026. Stuck? The GST helpdesk is 1800-103-4786.</p>`;
  wireGo(el);
  // A problem in a return is fixed in that return's month, not in the month chosen on top.
  $$(".fix [data-go]", el).forEach((b) => (b.onclick = () => ((month = now.period), go(b.dataset.go))));
  wireReturns(el);
  $$("[data-how]", el).forEach((b) => (b.onclick = async () => ((shown = b.dataset.how), await filing(el), $("#fPart").scrollIntoView({ behavior: "smooth" }))));
  $$("[data-nil]", el).forEach((b) => (b.onclick = () => {
    const [period, form, filedOn, arn] = b.dataset.nil.split("|");
    if (confirm(`${form} for ${label(period)} was filed as nil, though the Studio has sales for it? They move to your next return.`)) press(b, async () => (await api("/finance/filed", { method: "POST", body: { period, form, filedOn, arn, nil: true } }), filing(el)));
  }));
  $$("[data-copy]", el).forEach((b) => (b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast(`Copied ${b.dataset.copy}`), () => toast("Couldn't copy: select it by hand."))));
  $$("[data-tick]", el).forEach((b) => (b.onchange = () => api("/finance/setup", { method: "PATCH", body: { tick: { id: b.dataset.tick, on: b.checked } } }).then(() => filing(el)).catch((e) => toast(e.message, 7000))));
}

// ── Sales ──
let only = "";
async function sales(el) {
  const s = await api(`/finance/sales?month=${month}`);
  const rows = s.sales.filter((x) => !only || x.app === only || x.channel === only || (only === "test" && x.test));
  const seller = (x) => `${WHO[x.channel]}${x.test ? ` <span class="tag">test</span>` : ""}`;
  const states = Object.entries(s.states).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("");
  el.innerHTML = `
    <div class="bar"><select id="fOnly" aria-label="Show"><option value="">All sales</option>${Object.entries(s.names).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("")}<option value="web">Website</option><option value="google">Google Play</option><option value="apple">App Store</option><option value="test">Test purchases</option></select>
      <span class="hint">${rows.length} in ${label(month)}</span><span class="grow"></span>
      <a class="btn-link" href="/api/finance/sales.csv?month=${month}">⬇ This month (CSV)</a><a class="btn-link" href="/api/finance/sales.csv?month=${month}&all=1">⬇ Whole year (CSV)</a></div>
    ${table(["Date", "App", "Through", "Item", "Reference", ">Paid", ">Refunded", "Buyer is in"], rows.map((x) => {
      const back = x.refunds.reduce((n, r) => n + r.amountMicros, 0);
      const india = x.country ? x.country === "IN" : x.currency === "INR";
      return `<tr><td class="nowrap">${day(x.at)}</td><td>${esc(s.names[x.app] || x.app)}</td><td>${seller(x)}</td><td>${esc(x.item)}</td><td>${esc(x.invoiceNo || x.reference)}</td><td class="n">${x.amountMicros === null ? `<span class="warn-t">no price</span>` : cur(x.amountMicros, x.currency)}</td><td class="n">${back ? cur(back, x.currency) : ""}</td>
        <td>${!india ? esc(x.country || "abroad") : x.test ? "India" : `<select data-state="${esc(x.id)}" aria-label="Buyer's state">${x.state ? "" : `<option value="">State unknown</option>`}${states.replace(`value="${x.state}"`, `value="${x.state}" selected`)}</select>`}</td></tr>`;
    }), "No sales read for this month.")}
    <div class="panel"><h3>Google Play's earnings report</h3>
      <p class="hint">Google knows the buyer's state and its own fee; our servers don't. Each month: Play Console → Download reports → Financial → Earnings reports, then add the file here (zip or CSV). It isn't kept.</p>
      <div class="inline"><input type="file" id="fPlay" accept=".zip,.csv"><button id="fPlayGo">Add the report</button></div></div>
    <p class="hint">Buyers' names, emails and player ids never come here. For those, open the order in the app's own admin or in the store.</p>`;
  $("#fOnly").value = only;
  $("#fOnly").onchange = (e) => ((only = e.target.value), sales(el));
  $$("[data-state]", el).forEach((x) => (x.onchange = () => x.value && api("/finance/sales/state", { method: "POST", body: { id: x.dataset.state, state: x.value } }).then(() => toast("Saved")).catch((e) => toast(e.message, 7000))));
  $("#fPlayGo").onclick = (e) => {
    const f = $("#fPlay").files[0];
    if (!f) return toast("Choose the report first.");
    return press(e.currentTarget, async () => {
      const r = await sendFile("/finance/sales/play-report", f);
      toast(`${r.orders} order(s) in the report, ${r.matched} matched, ${r.withState} with a state.`, 8000);
      await sales(el);
    });
  };
}

// ── Ads ──
const LINKS = {
  adsense: [["AdSense home", "https://adsense.google.com/adsense/u/0/home"], ["Payments and tax details", "https://adsense.google.com/adsense/u/0/payments"], ["Sites", "https://adsense.google.com/adsense/u/0/sites/my-sites"]],
  admob: [["AdMob home", "https://admob.google.com/v2/home"], ["Payments", "https://admob.google.com/v2/payments"], ["Apps and ad units", "https://admob.google.com/v2/apps/list"], ["Policy center", "https://admob.google.com/v2/policycenter"]],
};
async function ads(el) {
  const a = await api(`/finance/ads?month=${month}`);
  const net = (k) => a.ads.filter((x) => x.network === k);
  const block = (k) => {
    const rows = net(k);
    const info = a[k];
    const c = rows[0]?.currency || info?.account?.currency || "USD";
    const t = (f) => rows.reduce((n, r) => n + r[f], 0);
    const [money, views, clicks] = [t("micros"), t("impressions"), t("clicks")];
    const final = a.adFinals[`${month}:${k}`] || {};
    const rate = a.rates[`${month}:${c}`] || "";
    const by = Object.values(rows.reduce((m, r) => {
      const x = (m[r.place] ||= { name: r.name, micros: 0, impressions: 0, clicks: 0, requests: 0 });
      for (const f of ["micros", "impressions", "clicks", "requests"]) x[f] += r[f];
      return m;
    }, {})).sort((x, y) => y.micros - x.micros);
    return `<div class="panel"><h3>${WHO[k]}${info?.account?.id ? ` <span class="hint">${esc(info.account.id)}</span>` : ""}</h3>
      <div class="stats"><div class="stat"><b>${cur(money, c)}</b><span>Estimate, ${label(month)}</span></div><div class="stat"><b>${num(views)}</b><span>Ads shown</span></div><div class="stat"><b>${num(clicks)}</b><span>Clicks</span></div><div class="stat"><b>${views ? cur((money / views) * 1000, c) : "–"}</b><span>Per 1,000 shown</span></div></div>
      ${table([k === "adsense" ? "Site" : "App", ">Requests", ">Shown", ">Clicks", ">Estimate"], by.map((x) => `<tr><td>${esc(x.name)}</td><td class="n">${num(x.requests)}</td><td class="n">${num(x.impressions)}</td><td class="n">${num(x.clicks)}</td><td class="n">${cur(x.micros, c)}</td></tr>`), info ? "No ads shown this month." : "Not read yet.")}
      ${(info?.alerts || []).length || (info?.policy || []).length ? `<div class="checks">${(info.alerts || []).map((x) => `<div class="${x.level === "SEVERE" ? "e" : "w"}">${esc(x.text)}</div>`).join("")}${(info.policy || []).map((x) => `<div class="e">Policy problem on ${esc(x.site)}: ${esc(x.action)}</div>`).join("")}</div>` : ""}
      ${(info?.sites || []).length ? `<p class="hint">Sites: ${info.sites.map((s) => `${esc(s.domain)} (${esc(String(s.state).toLowerCase().replaceAll("_", " "))})`).join(", ")}</p>` : ""}
      ${(info?.apps || []).length ? `<p class="hint">Apps: ${info.apps.map((s) => `${esc(s.name)}, ${esc(s.platform)}${s.store ? "" : `: <span class="warn-t">not linked to its store page</span>`} (${(info.units || []).filter((u) => u.app === s.id).length} ad units)`).join(" · ")}</p>` : ""}
      ${(info?.payments || []).length ? `<p class="hint">Payments: ${info.payments.map((p) => `${esc(p.date ? day(p.date) : p.id)} ${esc(p.amount)}`).join(" · ")}</p>` : ""}
      <form class="inline" data-final="${k}" data-cur="${esc(c)}"><label>Final amount (${esc(c)}) <input name="amount" size="9" inputmode="decimal" value="${final.micros === undefined ? "" : (final.micros / 1e6).toFixed(2)}"></label>
        <label>Your export invoice no. <input name="invoiceNo" size="12" value="${esc(final.invoiceNo || "")}"></label>
        <label>₹ for 1 ${esc(c)} <input name="rate" size="8" inputmode="decimal" value="${esc(rate)}"></label><button class="sm">Save</button></form>
      <p class="hint">Google confirms the final amount early next month. For the exchange rate, use the RBI reference rate on the date of your export invoice.</p>
      <div class="chips">${LINKS[k].map(([l, u]) => `<a class="btn-link" href="${u}" target="_blank" rel="noopener">${l} ↗</a>`).join("")}</div></div>`;
  };
  el.innerHTML = `${a.google.connected ? "" : `<div class="checks"><div class="w">⚠ Google isn't connected, so earnings aren't read by themselves. <button class="ghost sm" data-go="setup">Connect in Setup</button></div></div>`}
    ${block("adsense")}${block("admob")}
    <p class="hint">Google lets other apps read these accounts, but not change payments, tax details or ad blocking. Use the links for those.</p>`;
  wireGo(el);
  $$("[data-final]", el).forEach((f) => (f.onsubmit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    press($("button", f), async () => {
      await api("/finance/rate", { method: "POST", body: { month, currency: f.dataset.cur, rate: v.rate } });
      await api("/finance/ad-final", { method: "POST", body: { month, network: f.dataset.final, amount: v.amount, invoiceNo: v.invoiceNo } });
      toast("Saved ✓");
      await ads(el);
    });
  }));
}

// ── Expenses and payouts ──
const rs = (paise) => (paise ? (paise / 100).toFixed(2) : "");
function register(el, kind, { rows, form, head, line, empty }) {
  let editing = null;
  el.innerHTML = `<form class="panel" id="fForm">${form}<div class="inline"><button>💾 Save</button><button type="button" class="ghost" id="fClear" hidden>Cancel</button></div></form>
    ${table([...head, "Paper", ""], rows.map((r) => `<tr>${line(r)}<td>${r.file ? `<a href="/api/finance/files/${r.file.id}">${esc(r.file.name)}</a>` : ""} <label class="btn-link" style="cursor:pointer">${r.file ? "Replace" : "Attach"}<input type="file" hidden accept="application/pdf,image/png,image/jpeg" data-attach="${r.id}"></label></td><td class="nowrap"><button class="ghost sm" data-edit="${r.id}">Edit</button> <button class="ghost sm" data-del="${r.id}">Delete</button></td></tr>`), empty)}`;
  const f = $("#fForm");
  f.onsubmit = (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(f));
    if (f.elements.claim) body.claim = f.elements.claim.checked;
    press(e.submitter, async () => {
      await api(`/finance/${kind}${editing ? `/${editing}` : ""}`, { method: editing ? "PATCH" : "POST", body });
      toast("Saved ✓");
      if (body.date.slice(0, 7) !== month) month = body.date.slice(0, 7);
      await renderFinance();
    });
  };
  $("#fClear").onclick = () => renderFinance();
  $$("[data-edit]", el).forEach((b) => (b.onclick = () => {
    const r = rows.find((x) => x.id === b.dataset.edit);
    editing = r.id;
    for (const i of f.elements) if (i.name) i.type === "checkbox" ? (i.checked = !!r[i.name]) : (i.value = typeof r[i.name] === "number" ? rs(r[i.name]) : (r[i.name] ?? ""));
    // GST the Studio worked out is worked out again from the new amount.
    if (r.autoTax) for (const k of ["igst", "cgst", "sgst"]) f.elements[k].value = "";
    $("#fClear").hidden = false;
    f.scrollIntoView({ behavior: "smooth" });
  }));
  $$("[data-del]", el).forEach((b) => (b.onclick = () => confirm("Delete this entry and its paper?") && press(b, async () => (await api(`/finance/${kind}/${b.dataset.del}`, { method: "DELETE" }), renderFinance()))));
  $$("[data-attach]", el).forEach((i) => (i.onchange = async () => {
    if (i.files[0].size > MB8) return toast("The file is over 8 MB.");
    try {
      await sendFile(`/finance/${kind}/${i.dataset.attach}/file`, i.files[0]);
      toast("Attached ✓");
      await renderFinance();
    } catch (e) {
      toast(e.message, 7000);
    }
  }));
}
const field = (l, name, extra = "") => `<label class="field"><span>${l}</span><input name="${name}" ${extra}></label>`;
const pick = (l, name, options) => `<label class="field"><span>${l}</span><select name="${name}">${options.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join("")}</select></label>`;
const money = 'inputmode="decimal" placeholder="0.00"';
async function expenses(el) {
  const x = await api(`/finance/expenses?month=${month}`);
  register(el, "expenses", {
    rows: x.rows,
    form: `<h3>Add a bill</h3><div class="fin-form">${field("Bill date", "date", `type="date" required value="${today()}"`)}${field("From", "vendor", 'required maxlength="100" placeholder="Google Play, AWS, Razorpay…"')}${pick("Kind", "kind", Object.entries(x.kinds))}${field("What for", "what", 'maxlength="100"')}
      ${field("Bill no.", "invoiceNo", 'maxlength="40"')}${field("Supplier's GSTIN", "vendorGstin", 'maxlength="15"')}${pick("App", "app", [["", "Whole company"], ...Object.entries(x.names)])}${field("Amount before GST (₹)", "taxable", `${money} required`)}${field("IGST (₹)", "igst", money)}${field("CGST (₹)", "cgst", money)}${field("SGST (₹)", "sgst", money)}</div>
      <label class="check"><input type="checkbox" name="claim" checked> Claim the GST as input credit</label>
      <p class="hint">For services from abroad the bill shows no GST: leave the GST boxes empty and 18% is worked out. Convert foreign bills to rupees first.</p>`,
    head: ["Date", "From", "Kind", ">Before GST", ">GST", "Credit"],
    line: (r) => `<td class="nowrap">${day(r.date)}</td><td>${esc(r.vendor)}<br><span class="hint">${esc([r.what, x.names[r.app], r.invoiceNo].filter(Boolean).join(" · "))}</span></td><td>${esc(x.kinds[r.kind])}</td><td class="n">${inr(r.taxable)}</td><td class="n">${inr(r.igst + r.cgst + r.sgst)}</td><td>${r.claim ? "Yes" : "No"}</td>`,
    empty: `No bills for ${label(month)}.`,
  });
}
async function receipts(el) {
  const x = await api(`/finance/receipts?month=${month}`);
  register(el, "receipts", {
    rows: x.rows,
    form: `<h3>Add money that arrived</h3><div class="fin-form">${field("Date", "date", `type="date" required value="${today()}"`)}${pick("From", "from", Object.entries(x.payers))}${field("Reached the bank (₹)", "inr", `${money} required`)}${field("Fees taken (₹)", "fees", money)}${field("TDS taken (₹)", "tds", money)}${field("TCS taken (₹)", "tcs", money)}
      ${field("Foreign amount", "foreign", money)}${pick("Its currency", "currency", ["INR", "USD", "EUR", "GBP", "AED", "SGD"].map((c) => [c, c]))}${field("Bank reference / FIRC no.", "reference", 'maxlength="80"')}${field("Note", "note", 'maxlength="200"')}</div>
      <p class="hint">Attach the payout statement, and the FIRC or bank advice for money from abroad: it proves the export for GST. TDS counts towards your income tax.</p>`,
    head: ["Date", "From", ">Reached the bank", ">Fees", ">TDS", ">TCS", "Reference"],
    line: (r) => `<td class="nowrap">${day(r.date)}</td><td>${esc(x.payers[r.from])}${r.foreign ? `<br><span class="hint">${esc(r.currency)} ${rs(r.foreign)}</span>` : ""}</td><td class="n">${inr(r.inr)}</td><td class="n">${inr(r.fees)}</td><td class="n">${inr(r.tds)}</td><td class="n">${inr(r.tcs)}</td><td>${esc(r.reference)}<br><span class="hint">${esc(r.note)}</span></td>`,
    empty: `No payouts entered for ${label(month)}.`,
  });
}

// ── Setup ──
async function setup(el) {
  const s = await api("/finance/setup");
  const p = s.profile;
  const state = (k) => {
    const v = s.sync.sources?.[k];
    return !v ? "Not read yet" : v.error ? `<span class="bad-t">${esc(v.error)}</span>${v.okAt ? `<br>Last read ${new Date(v.okAt).toLocaleString()}` : ""}` : `<span class="ok-t">✓ ${esc(v.message)}</span><br>${new Date(v.at).toLocaleString()}`;
  };
  const f = (l, k, extra = "") => `<label class="field"><span>${l}</span><input data-k="${k}" value="${esc(p[k])}" ${extra}></label>`;
  const sel = (l, k, o) => `<label class="field"><span>${l}</span><select data-k="${k}">${o.map(([v, t]) => `<option value="${v}" ${p[k] === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
  el.innerHTML = `
    <form class="panel" id="fSetup"><h3>Your business</h3><div class="fin-form">
      ${f("Legal name", "legalName", 'maxlength="120"')}${f(`GSTIN${p.home ? ` (${esc(s.states[p.home])})` : ""}`, "gstin", 'maxlength="15" autocapitalize="characters"')}${f("GST registration valid from", "registeredFrom", 'type="date"')}${sel("I file", "filing", [["monthly", "Every month"], ["quarterly", "Every quarter (QRMP)"]])}${f("Quarterly starting with", "quarterlyFrom", 'type="month"')}
      ${sel("App Store sales in India: who pays the GST?", "appleIndia", [["apple", "Apple does"], ["me", "I do"]])}
      ${f("LUT number (ARN)", "lutArn", 'maxlength="40"')}${f("LUT valid until", "lutUntil", 'type="date"')}${f("Google Play's GSTIN (TCS)", "ecoGoogle", 'maxlength="15"')}${f("Apple's GSTIN (TCS)", "ecoApple", 'maxlength="15"')}</div>
      <h3>Each app</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>App</th><th>Service code (SAC)</th><th>GST %</th><th>Description</th></tr></thead><tbody>${Object.entries(s.apps).map(([id, name]) => {
        const a = p.apps[id] || {};
        return `<tr data-app="${esc(id)}"><td>${esc(name)}</td><td><input data-a="sac" size="8" value="${esc(a.sac || "")}"></td><td><input data-a="rate" size="4" value="${esc(a.rate ?? 18)}"></td><td><input data-a="what" value="${esc(a.what || name)}" maxlength="60"></td></tr>`;
      }).join("")}</tbody></table></div>
      <p class="hint">Apple collects and pays the GST on App Store sales in India, for Indian developers too (<a href="https://developer.apple.com/support/downloads/terms/exhibits/Exhibits-to-Schedule-2-and-3-English.pdf" target="_blank" rel="noopener">its agreement ↗</a>, Exhibit B). On Google Play you pay it.</p><button>💾 Save</button></form>
    <div class="panel"><h3>AdSense and AdMob</h3>
      <p>${s.google.connected ? `<span class="ok-t">✓ Connected</span> since ${day(s.google.since)}. The Studio can only read.` : "Not connected."}</p>
      ${s.google.connected ? `<div class="duo"><p class="hint">AdSense: ${state("adsense")}</p><p class="hint">AdMob: ${state("admob")}</p></div>` : ""}
      <details ${s.google.client ? "" : "open"}><summary><b>1. Google sign-in client</b> ${s.google.client ? `<span class="hint">saved (${esc(s.google.client)})</span>` : ""}</summary>
        <ol class="plan-list"><li>In <a href="https://console.cloud.google.com/apis/library" target="_blank" rel="noopener">Google Cloud ↗</a>, turn on <b>AdSense Management API</b> and <b>AdMob API</b>.</li><li>Under Google Auth Platform → Clients, make a client of type <b>Web application</b> with this redirect address: <code>${esc(s.google.redirectUri)}</code></li><li>Set the app's audience to <b>In production</b>. In “Testing”, Google ends the sign-in after 7 days.</li><li>Paste both values here.</li></ol>
        <form id="fClient" class="inline"><input name="id" placeholder="Client id" size="36" required><input name="secret" type="password" placeholder="Client secret" autocomplete="off" required><button class="sm">Save</button></form></details>
      <p><b>2. Sign in</b> with the Google account that owns AdSense and AdMob.</p>
      <div class="inline">${s.google.client ? `<a href="/oauth/google-ads/start"><button>${s.google.connected ? "Connect again" : "Connect Google"}</button></a>` : `<button disabled>Connect Google</button>`}${s.google.connected ? `<button class="ghost" id="fOff">Disconnect</button>` : ""}</div></div>
    <div class="panel"><h3>Sales from each app</h3>${table(["App", "Feed", "Last read"], s.feeds.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.ready ? `<span class="ok-t">✓ Set</span>` : `<span class="warn-t">${x.url ? "Needs its token" : "Needs an address and token"}</span>`} <a href="/?app=${encodeURIComponent(x.app)}&tab=settings">Settings → Sales</a></td><td>${state(x.app)}</td></tr>`), "No apps.")}</div>`;
  $("#fSetup").onsubmit = (e) => {
    e.preventDefault();
    const body = Object.fromEntries($$("[data-k]", el).map((i) => [i.dataset.k, i.value.trim()]));
    body.apps = Object.fromEntries($$("[data-app]", el).map((r) => [r.dataset.app, Object.fromEntries($$("[data-a]", r).map((i) => [i.dataset.a, i.value.trim()]))]));
    press(e.submitter, async () => (await api("/finance/setup", { method: "PATCH", body }), toast("Saved ✓"), setup(el)));
  };
  $("#fClient").onsubmit = (e) => {
    e.preventDefault();
    press(e.submitter, async () => (await api("/finance/google/client", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }), toast("Saved. Now click Connect Google."), setup(el)));
  };
  if ($("#fOff")) $("#fOff").onclick = (e) => confirm("Disconnect AdSense and AdMob? What was read so far stays.") && press(e.currentTarget, async () => (await api("/finance/google", { method: "DELETE" }), setup(el)));
}
