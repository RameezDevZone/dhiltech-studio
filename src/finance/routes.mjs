// /api/finance/…: the company's money, so it belongs to no app. server.mjs has already checked the
// host, the login and the X-Studio header. Nothing here is registered in MCP or handed to an AI.
import { zip, csv } from "./files.mjs";
import { disconnectAds, googleStatus, saveClient } from "./googleAds.mjs";
import { filingOf, guide, nextPeriod, onceList, periodOf, schedule } from "./filing.mjs";
import { dueDates, EXPENSE_KINDS, inIndia, sheets, workingPapers } from "./gst.mjs";
import { addMonths, dayOf, financialYear, isMonth, monthOf, monthRange, rupees, STATES, stateName } from "./money.mjs";
import { importEarnings } from "./playEarnings.mjs";
import * as store from "./store.mjs";
import { feeds, financeRunning, syncFinance, syncState } from "./sync.mjs";

const MB = 1048576;
const lastDay = (month) => dayOf(new Date(monthRange(month).to.getTime() - 1));
const span = (months) => ({ from: `${months[0]}-01`, to: lastDay(months.at(-1)) });
const monthOr = (v) => (isMonth(v) ? v : monthOf(new Date()));
export const yearMonths = (month) => {
  const first = `${financialYear(month).slice(0, 4)}-04`;
  return Array.from({ length: 12 }, (_, i) => addMonths(first, i));
};

/** What nil returns left out: {month: the later month whose return takes it}. */
const movedBy = (filings) => Object.assign({}, ...filings.map((f) => f.moved || {}));
async function records(months) {
  const moved = movedBy(await store.listFilings());
  const early = Object.keys(moved).filter((m) => months.includes(moved[m]));
  months = [...early, ...months].sort();
  const { from, to } = span(months);
  const [profile, sales, ads, expenses, receipts] = await Promise.all([
    store.readProfile(), store.listSales({ from: monthRange(months[0]).from, to: monthRange(months.at(-1)).to }), store.listAds({ from, to }), store.listEntries("expenses", { from, to }), store.listEntries("receipts", { from, to }),
  ]);
  return { profile, sales, ads, expenses, receipts, moved, names: store.appNames() };
}
const work = (r, months) => workingPapers({ ...r, months, rates: r.profile.rates, adFinals: r.profile.adFinals });

/** The period a month is filed in: itself, or its quarter. */
export async function period(month) {
  return periodOf(month, await store.readProfile());
}
const figuresOf = (form, p) => JSON.stringify(form === "GSTR-1" ? p.gstr1 : form === "GSTR-3B" ? p.gstr3b : p.gstr3b.cash);
export async function gst(month) {
  const months = await period(month);
  const r = await records(months);
  const papers = work(r, months);
  const filed = new Map((await store.listFilings()).map((f) => [f._id, f]));
  // Nothing is due for months before the registration started.
  const due = months.filter((m) => m >= (r.profile.registeredFrom || "").slice(0, 7));
  const returns = due.flatMap((m) => dueDates(m, { filing: filingOf(m, r.profile), home: r.profile.home }).map((d) => {
    const key = d.form === "PMT-06" ? m : months.at(-1);
    const f = filed.get(`${key}:${d.form}`);
    // PMT-06 is one month's payment, the other two are the whole period's.
    const now = f && figuresOf(d.form, d.form === "PMT-06" ? work(r, [m]) : papers);
    return { ...d, period: key, filedOn: f?.filedOn || null, arn: f?.arn || "", changed: !!f && f.figures !== now };
  }));
  return { month, months, quarterly: months.length > 1, papers, returns };
}
/** Every return since the registration started, the steps for each one that can be filed, and the one-time jobs. */
export async function filing({ steps = true } = {}) {
  const profile = await store.readProfile();
  const today = dayOf(new Date());
  const once = onceList(profile, today);
  if (!profile.registeredFrom) return { today, registered: false, returns: [], once, unsure: [] };
  // Whole quarters, so a quarterly return has all its months.
  const first = profile.registeredFrom.slice(0, 7);
  const span = [];
  for (let m = first; m <= addMonths(monthOf(new Date()), 2); m = addMonths(m, 1)) span.push(m);
  const r = await records(span);
  const made = new Map();
  const papersFor = (months) => made.get(months.join()) || made.set(months.join(), work(r, months)).get(months.join());
  const filings = new Map((await store.listFilings()).map((f) => [f._id, f]));
  const returns = schedule({ profile, today, papersFor, filings }).map((x) => {
    const papers = papersFor(x.months);
    const f = filings.get(`${x.period}:${x.form}`);
    return { ...x, changed: !!f && f.figures !== figuresOf(x.form, papers), fix: papers.issues.filter((i) => i.level === "e"), ...(steps && !x.filedOn ? { steps: guide(x, papers), lines: papers.lines } : {}) };
  });
  // Money the Studio can't see would make a return look nil when it isn't.
  const google = await googleStatus();
  const state = await syncState();
  const unsure = [...(google.connected ? [] : ["AdSense and AdMob (not connected)"]), ...(await feeds()).filter((f) => !f.ready || !state.sources?.[f.app]?.okAt).map((f) => `${f.name}'s sales (not read yet)`)];
  return { today, registered: true, returns, once, unsure };
}
async function file({ period: key, form, filedOn, arn, nil }) {
  if (!isMonth(key)) throw new Error("Choose a month.");
  const months = form === "PMT-06" ? [key] : await period(key);
  const r = await records(months);
  // Filed as nil though there was something: it moves to the next return, and this one stays as filed.
  const moved = nil && form !== "PMT-06" ? Object.fromEntries(months.map((m) => [m, nextPeriod(months, r.profile)])) : null;
  const papers = work({ ...r, moved: { ...r.moved, ...moved } }, months);
  await store.markFiled({ period: key, form, filedOn, arn, moved, figures: figuresOf(form, papers) });
  // The other return of that period was nil too, so it isn't "changed" by the move.
  const other = { "GSTR-1": "GSTR-3B", "GSTR-3B": "GSTR-1" }[form];
  const twin = moved && (await store.listFilings()).find((f) => f._id === `${key}:${other}`);
  if (twin) await store.markFiled({ ...twin, moved, figures: figuresOf(other, papers) });
}

/** Twelve months side by side: what came in, by where it came from, and the GST on it. */
export async function year(month) {
  const months = yearMonths(month);
  const all = await records(months);
  const now = monthOf(new Date());
  const rows = months.filter((m) => m <= now).map((m) => {
    const p = work({ ...all, moved: {} }, [m]); // money by the month it came in, whichever return has it
    const from = { web: 0, google: 0, apple: 0, adsense: 0, admob: 0 };
    for (const x of p.byChannel) from[x.from] += x.paise;
    const spent = all.expenses.filter((e) => e.date.startsWith(m)).reduce((n, e) => n + e.taxable + (e.kind === "domestic" ? e.igst + e.cgst + e.sgst : 0), 0);
    const got = all.receipts.filter((x) => x.date.startsWith(m));
    return { month: m, ...from, total: Object.values(from).reduce((a, b) => a + b, 0), gst: p.gstr3b.output, toPay: p.gstr3b.cash.total, spent, received: got.reduce((n, x) => n + x.inr, 0), tds: got.reduce((n, x) => n + x.tds, 0), leftOut: p.leftOut.unpriced + p.leftOut.noRate };
  });
  return { year: financialYear(month), rows };
}

const WHO = { web: "Website", google: "Google Play", apple: "App Store" };
const money = (micros) => (micros === null || micros === undefined ? "" : (micros / 1e6).toFixed(2));
const salesSheet = (sales, names) => [["Date (India)", "App", "Sold through", "Item", "Reference", "Invoice no.", "Currency", "Price paid", "Refunded", "Buyer's country", "Buyer's state", "Store fee", "Test purchase"],
  ...sales.map((s) => [dayOf(s.at), names[s.app] || s.app, WHO[s.channel], s.item, s.reference, s.invoiceNo, s.currency, money(s.amountMicros), money(s.refunds.reduce((n, r) => n + r.amountMicros, 0)), s.country || (inIndia(s) ? "IN" : ""), stateName(s.state), money(s.feeMicros), s.test ? "yes" : ""])];
const expenseSheet = (rows, names) => [["Date", "Supplier", "Supplier's GSTIN", "Bill no.", "For", "App", "Kind", "Before GST", "IGST", "CGST", "SGST", "Credit claimed", "Bill attached"],
  ...rows.map((e) => [e.date, e.vendor, e.vendorGstin, e.invoiceNo, e.what, names[e.app] || "Company", EXPENSE_KINDS[e.kind], rupees(e.taxable), rupees(e.igst), rupees(e.cgst), rupees(e.sgst), e.claim ? "yes" : "no", e.file?.name || ""])];
const receiptSheet = (rows) => [["Date", "From", "Reached the bank (INR)", "Currency", "Foreign amount", "Fees", "TDS", "TCS", "Reference / FIRC", "Note", "Paper attached"],
  ...rows.map((r) => [r.date, store.PAYERS[r.from], rupees(r.inr), r.currency, rupees(r.foreign), rupees(r.fees), rupees(r.tds), rupees(r.tcs), r.reference, r.note, r.file?.name || ""])];
const adSheet = (rows) => [["Day", "Network", "App or site", "Currency", "Google's estimate", "Requests", "Impressions", "Clicks"], ...rows.map((a) => [a.date, a.network, a.name, a.currency, (a.micros / 1e6).toFixed(6), a.requests, a.impressions, a.clicks])];

/** Everything for one filing period in one zip: the tables, the records behind them and the papers. */
export async function pack(month) {
  const months = await period(month);
  const r = await records(months);
  const papers = work(r, months);
  const all = { ...sheets(papers, { names: r.names }), sales: salesSheet(r.sales, r.names), ads: adSheet(r.ads), expenses: expenseSheet(r.expenses, r.names), payouts: receiptSheet(r.receipts) };
  const files = Object.entries(all).map(([name, rows]) => ({ name: `${name}.csv`, data: Buffer.from(csv(rows)) }));
  const seen = new Set();
  let size = 0;
  for (const [folder, rows] of [["bills", r.expenses], ["payout-papers", r.receipts]]) {
    for (const e of rows.filter((x) => x.file)) {
      const f = await store.readFile(String(e.file.id));
      size += f.buffer.length;
      if (size > 150 * MB) throw new Error("The attached papers are over 150 MB: download them one by one.");
      let name = `${folder}/${e.date} ${f.name}`;
      for (let i = 2; seen.has(name); i += 1) name = `${folder}/${e.date} (${i}) ${f.name}`;
      seen.add(name);
      files.push({ name, data: f.buffer });
    }
  }
  return { name: `gst-${months.length > 1 ? `${months[0]}-to-${months.at(-1)}` : month}.zip`, buffer: zip(files) };
}

/** Answers true when it handled the request. */
export async function financeRoutes({ req, res, url, method, send, body, rawBody }) {
  const [, a, b, c, d] = url.pathname.split("/").filter(Boolean);
  if (a !== "finance") return false;
  const ok = (v, code = 200) => (send(res, code, v), true);
  const q = (k) => url.searchParams.get(k) || "";
  const month = monthOr(q("month"));
  const download = (name, type, buffer) => {
    // Always a download, never shown in the page: an attached file can't run as part of the Studio.
    res.writeHead(200, { "Content-Type": type, "Content-Length": buffer.length, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": `attachment; filename="${name.replace(/[^\w .()-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}` });
    res.end(buffer);
    return true;
  };
  const get = method === "GET";
  const post = method === "POST";

  if (get && !b) return ok({ month, running: financeRunning(), sync: await syncState(), feeds: await feeds(), google: await googleStatus(), year: await year(month), gst: await gst(month), next: (await filing({ steps: false })).returns.find((x) => x.next) || null });
  if (b === "sync" && post) {
    syncFinance().catch(() => {});
    return ok({ running: true }, 202);
  }
  if (b === "sync" && get) return ok({ running: financeRunning(), sync: await syncState() });

  if (b === "setup" && get) return ok({ profile: await store.readProfile(), states: STATES, apps: store.appNames(), feeds: await feeds(), google: await googleStatus(), sync: await syncState() });
  if (b === "setup" && method === "PATCH") return ok({ profile: await store.saveProfile(await body(req)) });
  if (b === "rate" && post) return ok({ profile: await store.saveRate(await body(req)) });
  if (b === "ad-final" && post) return ok({ profile: await store.saveAdFinal(await body(req)) });
  if (b === "google" && c === "client" && post) {
    await saveClient(await body(req));
    return ok(await googleStatus());
  }
  if (b === "google" && method === "DELETE") {
    await disconnectAds();
    return ok(await googleStatus());
  }

  if (b === "sales" && !c && get) return ok({ month, sales: await store.listSales(monthRange(month)), states: STATES, names: store.appNames() });
  if (b === "sales" && c === "state" && post) {
    const { id, state } = await body(req);
    await store.setSaleState(String(id), state);
    return ok({ ok: true });
  }
  if (b === "sales" && c === "play-report" && post) return ok(await importEarnings(await rawBody(req, 20 * MB)));

  if (b === "ads" && get) {
    const months = [month];
    const { profile, ads } = await records(months);
    const config = await store.fin("config");
    const [adsense, admob] = await Promise.all(["finance-adsense", "finance-admob"].map((_id) => config.findOne({ _id })));
    return ok({ month, ads, adsense, admob, rates: profile.rates, adFinals: profile.adFinals, google: await googleStatus(), sync: await syncState() });
  }
  if (b === "gst" && get) return ok(await gst(month));
  if (b === "filing" && get) return ok(await filing());
  if (b === "filed" && post) {
    await file(await body(req));
    return ok({ ok: true });
  }
  if (b === "filed" && method === "DELETE") {
    await store.unmarkFiled(q("period"), q("form"));
    return ok({ ok: true });
  }
  if (b === "pack" && get) {
    const p = await pack(month);
    return download(p.name, "application/zip", p.buffer);
  }
  if (b === "sales.csv" && get) {
    const months = q("all") ? yearMonths(month) : [month];
    const rows = await store.listSales({ from: monthRange(months[0]).from, to: monthRange(months.at(-1)).to });
    return download(`sales-${q("all") ? financialYear(month) : month}.csv`, "text/csv; charset=utf-8", Buffer.from(csv(salesSheet(rows, store.appNames()))));
  }

  if (b === "expenses" || b === "receipts") {
    if (get && !c) return ok({ month, rows: await store.listEntries(b, q("year") ? span(yearMonths(month)) : span([month])), kinds: EXPENSE_KINDS, payers: store.PAYERS, names: store.appNames() });
    if (post && !c) return ok(await store.saveEntry(b, await body(req)), 201);
    if (c && method === "PATCH") return ok(await store.saveEntry(b, await body(req), c));
    if (c && method === "DELETE") return ok(await store.removeEntry(b, c));
    if (c && d === "file" && post) {
      const name = decodeURIComponent(String(req.headers["x-filename"] || "bill"));
      return ok(await store.attachFile(b, c, { name, buffer: await rawBody(req, 9 * MB) }));
    }
  }
  if (b === "files" && c && get) {
    const f = await store.readFile(c);
    return download(f.name, f.type, f.buffer);
  }
  return ok({ error: "not found" }, 404);
}
