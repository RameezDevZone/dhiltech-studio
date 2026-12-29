// The GST working papers for a month (or a quarter): what goes in each table of GSTR-1 and GSTR-3B.
// Pure calculation: records in, figures out, nothing read or saved here (test/finance.test.mjs).
// It prepares, the owner files (steps: filing.mjs): nothing is ever sent to the GST portal.
//
// Who owes GST on a sale made in India (checked against Google's help pages, 2026-12):
//  - web: we sell, we owe it.
//  - Google Play: a developer located in India owes it. Google only withholds TCS and income tax.
//  - Apple: Apple does, for developers in India too (its Paid Apps Agreement, Schedule 2 Exhibit B, 2026-11-18).
//    Setup can say otherwise (`appleIndia`); left undecided, those sales stay out, with an error.
// Buyers abroad and AdSense / AdMob income (paid by Google in Singapore) are shown as exports.
import { convert, dayOf, insideGst, microsToPaise, monthName, monthOf, placeOfSupply, rupees, splitTax, stateName } from "./money.mjs";

const B2CL_LIMIT = 100_000_00; // an interstate sale above this has its own table (5)
export const EXPENSE_KINDS = {
  domestic: "Bill with GST from an Indian supplier",
  import: "Service from abroad (I pay the GST: reverse charge)",
  rcm: "Reverse charge, Indian supplier",
  none: "No GST on the bill",
};

export const inIndia = (s) => (s.country ? s.country === "IN" : s.currency === "INR");
const taxes = () => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0 });
const add = (to, x) => {
  for (const k of ["taxable", "igst", "cgst", "sgst"]) to[k] += x[k] || 0;
  return to;
};
const taxOf = (x) => x.igst + x.cgst + x.sgst;
const group = (rows, key) => {
  const m = new Map();
  for (const r of rows) (m.get(key(r)) || m.set(key(r), []).get(key(r))).push(r);
  return [...m.values()];
};

/** A sale and its refunds as signed lines, each in the month it happened (a refund reduces that month). */
function linesOf(sale, inReturn) {
  if (sale.test) return [];
  const out = [];
  if (inReturn(monthOf(sale.at))) out.push({ sale, month: monthOf(sale.at), micros: sale.amountMicros, refund: false });
  for (const r of sale.refunds || []) if (inReturn(monthOf(r.at))) out.push({ sale, month: monthOf(r.at), micros: -r.amountMicros, refund: true });
  return out;
}

/**
 * profile: { gstin, home, registeredFrom, apps: {id: {sac, rate, what}}, appleIndia, lut, ecoGoogle, ecoApple }
 * moved: {"2026-09": "2026-12"}: that month was filed as nil, so what it had goes in the later month's return
 * sales / ads / expenses / receipts: as stored (store.mjs) · rates: {"2026-12:USD": "84.10"}
 */
export function workingPapers({ months, profile, sales = [], ads = [], adFinals = {}, expenses = [], receipts = [], rates = {}, names = {}, moved = {} }) {
  const inReturn = (m) => months.includes(moved[m] || m);
  const issues = [];
  const say = (level, text, tab) => issues.push({ level, text, tab });
  const income = []; // everything customers and Google paid, whoever owes the GST on it
  const home = profile.home;
  const appOf = (id) => ({ sac: "", rate: 18, what: names[id] || id, ...(profile.apps?.[id] || {}) });
  const domestic = [];
  const exports = [];
  const left = { undecided: 0, theirs: 0, unpriced: 0, early: 0, earlyGst: 0 };
  const noRate = new Set();
  const noState = { web: 0, google: 0, apple: 0 };
  const toInr = (micros, currency, month) => {
    if (currency === "INR") return microsToPaise(micros);
    const rate = rates[`${month}:${currency}`];
    if (rate) return convert(micros, rate);
    noRate.add(`${currency} for ${monthName(month)}`);
    return null;
  };

  // Sold before the registration started: not part of any return, and never invoiced with GST.
  const early = (s) => !!profile.registeredFrom && dayOf(s.at) < profile.registeredFrom;
  for (const l of sales.flatMap((s) => linesOf(s, inReturn))) {
    if (early(l.sale)) {
      left.early += 1;
      if (l.sale.gstPaise > 0) left.earlyGst += 1;
      const paid = Number.isFinite(l.sale.amountMicros) && l.sale.currency ? toInr(l.micros, l.sale.currency, l.month) : null;
      if (paid !== null) income.push({ from: l.sale.channel, paise: paid });
      continue;
    }
    const s = l.sale;
    if (!Number.isFinite(s.amountMicros) || !s.currency) {
      left.unpriced += 1;
      continue;
    }
    if (inIndia(s) && s.channel === "apple" && profile.appleIndia !== "me") {
      left[profile.appleIndia === "apple" ? "theirs" : "undecided"] += 1;
      const paid = toInr(l.micros, s.currency, l.month);
      if (paid !== null) income.push({ from: "apple", paise: paid });
      continue;
    }
    const total = toInr(l.micros, s.currency, l.month);
    if (total === null) continue;
    if (!inIndia(s)) {
      exports.push({ from: s.channel, app: s.app, month: l.month, taxable: total, currency: s.currency, micros: l.micros, count: l.refund ? 0 : 1 });
      continue;
    }
    if (!s.state) noState[s.channel] += 1;
    const rate = s.gstRate ?? appOf(s.app).rate;
    const place = s.state || home;
    // The invoice's own split when there is one, so the return matches the paper the buyer has.
    const inv = !l.refund && Number.isFinite(s.gstPaise) && s.taxablePaise + s.gstPaise === total ? { taxable: s.taxablePaise, gst: s.gstPaise } : insideGst(total, rate);
    domestic.push({ ...l, app: s.app, channel: s.channel, place, rate, total, taxable: inv.taxable, ...splitTax(inv.gst, place, home) });
    if (s.channel === "web" && place !== home && total > B2CL_LIMIT) say("e", `Invoice ${s.invoiceNo || s.reference} is above ₹1,00,000 to another state: it goes in Table 5 with its own line, not in Table 7.`, "sales");
  }

  // Ads: one line per network and month. The final figure Google paid replaces the estimate.
  const adRows = group(ads.filter((a) => inReturn(a.date.slice(0, 7))), (a) => `${a.network}|${a.date.slice(0, 7)}|${a.currency}`);
  for (const rows of adRows) {
    const { network, currency } = rows[0];
    const month = rows[0].date.slice(0, 7);
    const estimate = rows.reduce((n, r) => n + r.micros, 0);
    const final = adFinals[`${month}:${network}`];
    const micros = final?.micros ?? estimate;
    if (!micros) continue;
    if (final?.micros === undefined) say("w", `${network === "adsense" ? "AdSense" : "AdMob"} for ${monthName(month)} is still Google's estimate: enter the final amount.`, "ads");
    const inr = toInr(micros, currency, month);
    if (inr !== null) exports.push({ from: network, app: null, month, taxable: inr, currency, micros, count: 1, invoiceNo: final?.invoiceNo || "", final: final?.micros !== undefined });
  }

  // GSTR-1
  const b2cs = group(domestic, (d) => `${d.place}|${d.rate}|${d.channel === "web" ? "" : d.channel}`)
    .map((g) => ({ place: g[0].place, pos: g[0].place ? placeOfSupply(g[0].place) : "Your state isn't set", rate: g[0].rate, via: g[0].channel === "web" ? "" : g[0].channel, ...g.reduce(add, taxes()) }))
    .sort((a, b) => a.place.localeCompare(b.place) || a.via.localeCompare(b.via));
  const exp = group(exports, (e) => `${e.from}|${e.app}|${e.month}|${e.currency}`)
    .map((g) => ({ ...g[0], taxable: g.reduce((n, e) => n + e.taxable, 0), micros: g.reduce((n, e) => n + e.micros, 0), count: g.reduce((n, e) => n + e.count, 0) }));
  const hsn = group(domestic, (d) => `${appOf(d.app).sac}|${d.rate}`)
    .map((g) => ({ sac: appOf(g[0].app).sac, what: [...new Set(g.map((d) => appOf(d.app).what))].join(", "), rate: g[0].rate, quantity: g.filter((d) => !d.refund).length, total: g.reduce((n, d) => n + d.total, 0), ...g.reduce(add, taxes()) }));
  const eco = group(domestic.filter((d) => d.channel !== "web"), (d) => d.channel)
    .map((g) => ({ via: g[0].channel, gstin: (g[0].channel === "google" ? profile.ecoGoogle : profile.ecoApple) || "", ...g.reduce(add, taxes()) }));
  const docs = documents(domestic, say);
  income.push(...domestic.map((d) => ({ from: d.channel, paise: d.total })), ...exports.map((e) => ({ from: e.from, paise: e.taxable })));

  // GSTR-3B
  const out = domestic.reduce(add, taxes());
  const mine = expenses.filter((e) => inReturn(e.date.slice(0, 7)));
  const reverse = mine.filter((e) => ["import", "rcm"].includes(e.kind)).reduce(add, taxes());
  const credit = (kinds) => mine.filter((e) => e.claim && kinds.includes(e.kind)).reduce(add, taxes());
  const itc = { import: credit(["import"]), reverse: credit(["rcm"]), other: credit(["domestic"]) };
  const itcTotal = [itc.import, itc.reverse, itc.other].reduce(add, taxes());
  const paid = receipts.filter((r) => months.includes(r.date.slice(0, 7)));
  const tcs = paid.reduce((n, r) => n + (r.tcs || 0), 0);
  const zero = exp.reduce((n, e) => n + e.taxable, 0);
  const cash = settle(out, itcTotal);

  // Left out of an earlier nil return: declared here, with interest from that month's due date.
  const missed = group([...domestic, ...exports].filter((d) => moved[d.month]), (d) => d.month)
    .map((g) => ({ month: g[0].month, count: g.length, taxable: g.reduce((n, d) => n + d.taxable, 0), tax: g.reduce((n, d) => n + (d.igst || 0) + (d.cgst || 0) + (d.sgst || 0), 0) }));

  checks();
  return {
    missed,
    months, issues,
    sales: { count: domestic.filter((d) => !d.refund).length, total: domestic.reduce((n, d) => n + d.total, 0), refunds: -domestic.filter((d) => d.refund).reduce((n, d) => n + d.total, 0) },
    gstr1: { b2cs, exports: exp, hsn, docs, eco },
    // The sales behind those tables, to check them one by one.
    lines: domestic.map((d) => ({ at: d.sale.at, app: names[d.app] || d.app, via: d.channel, ref: d.sale.invoiceNo || d.sale.reference, item: d.sale.item, refund: d.refund, place: d.sale.state ? stateName(d.place) : "", total: d.total, taxable: d.taxable, igst: d.igst, cgst: d.cgst, sgst: d.sgst })),
    gstr3b: { taxable: out, zeroRated: zero, reverse, itc, itcTotal, tcs, output: taxOf(out), cash: { ...cash, reverse: taxOf(reverse), total: cash.igst + cash.cgst + cash.sgst + taxOf(reverse) }, creditLeft: cash.left },
    leftOut: { ...left, noRate: noRate.size },
    byChannel: group(income, (x) => x.from).map((g) => ({ from: g[0].from, paise: g.reduce((n, x) => n + x.paise, 0) })),
  };

  function checks() {
    if (!profile.gstin) say("e", "Your GSTIN isn't set.", "setup");
    if (!home) say("e", "Your own state isn't set, so CGST + SGST and IGST can't be told apart.", "setup");
    if (left.undecided) say("e", `${left.undecided} App Store sale(s) in India are left out: say in Setup who pays the GST on them, you or Apple.`, "setup");
    for (const x of missed) say("w", `${monthName(x.month)} was filed as nil, but it had ${x.count} sale(s) with ₹${rupees(x.tax)} GST. They are included in this return, and the portal adds a little interest.`);
    if (left.early) say(left.earlyGst ? "e" : "w", `${left.early} sale line(s) are from before your GST registration (${profile.registeredFrom}) and are left out.${left.earlyGst ? ` ${left.earlyGst} of their invoices show GST, which you couldn't charge yet: correct or refund them.` : ""}`, "sales");
    if (left.unpriced) say("e", `${left.unpriced} sale(s) are left out because the store didn't report a price. Look them up in the store's own console.`, "sales");
    for (const r of noRate) say("e", `No exchange rate for ${r}: those amounts are left out.`, "ads");
    if (noState.web) say("e", `${noState.web} website sale line(s) have no buyer's state. They are counted in ${stateName(home) || "your state"}, but the invoice must show the buyer's state.`, "sales");
    if (noState.google + noState.apple) say("w", `${noState.google + noState.apple} store sale line(s) have no buyer's state and are counted in ${stateName(home) || "your state"}. Google's monthly earnings report has it: import it under Sales.`, "sales");
    for (const id of new Set(domestic.map((d) => d.app))) if (!appOf(id).sac) say("e", `${appOf(id).what} has no service code (SAC).`, "setup");
    if (zero && !profile.lutUntil) say("e", "You have income from abroad but no LUT on record. Without one, exports are filed with IGST paid.", "setup");
    else if (zero && profile.lutUntil < `${months[0]}-01`) say("e", `Your LUT ended on ${profile.lutUntil}: file a new one.`, "setup");
    if (exp.some((e) => ["adsense", "admob"].includes(e.from) && !e.invoiceNo)) say("w", "Ad income needs your own export invoice number for Table 6A.", "ads");
    if (eco.some((e) => !e.gstin)) say("w", "Table 14 needs the store's GSTIN. It's on the TCS certificate or in the GST portal's TCS details.", "setup");
    if (domestic.some((d) => d.channel === "google") && !mine.some((e) => /google/i.test(e.vendor) && ["import", "rcm"].includes(e.kind))) say("w", "Google Play sold for you, but its service fee isn't under Expenses. You may owe GST on it under reverse charge.", "expenses");
    const bad = mine.filter((e) => e.claim && e.kind === "domestic" && !e.vendorGstin).length;
    if (bad) say("w", `${bad} bill(s) claim credit without the supplier's GSTIN.`, "expenses");
  }
}

// Table 13: the invoice numbers used, one line per series, and any number that's missing in between.
function documents(domestic, say) {
  const web = domestic.filter((d) => d.channel === "web");
  const refunds = web.filter((d) => d.refund).length;
  if (refunds) say("w", `${refunds} refund(s) of website sales: Table 13 also wants the credit notes' numbers.`, "sales");
  const missing = web.filter((d) => !d.refund && !/\d+$/.test(d.sale.invoiceNo || "")).length;
  if (missing) say("e", `${missing} website sale(s) have no invoice number.`, "sales");
  const parsed = web.filter((d) => !d.refund).map((d) => /^(.*?)(\d+)$/.exec(d.sale.invoiceNo || "")).filter(Boolean);
  return group(parsed, (m) => m[1]).map((g) => {
    const sorted = g.sort((a, b) => Number(a[2]) - Number(b[2]));
    const [first, last] = [sorted[0], sorted.at(-1)];
    const span = Number(last[2]) - Number(first[2]) + 1;
    const gaps = span - new Set(sorted.map((m) => Number(m[2]))).size;
    if (gaps) say("e", `Invoice series ${first[1]} has ${gaps} missing number(s) between ${first[2]} and ${last[2]}.`, "sales");
    return { series: first[1], from: first[0], to: last[0], total: span, missing: gaps };
  });
}

/** Tax left to pay after credit: IGST credit first (against any tax), then CGST and SGST credit (never against each other). */
export function settle(out, credit) {
  const due = { igst: Math.max(0, out.igst), cgst: Math.max(0, out.cgst), sgst: Math.max(0, out.sgst) };
  const have = { igst: credit.igst, cgst: credit.cgst, sgst: credit.sgst };
  const use = (from, to) => {
    const n = Math.max(0, Math.min(have[from], due[to]));
    have[from] -= n;
    due[to] -= n;
  };
  for (const [from, to] of [["igst", "igst"], ["igst", "cgst"], ["igst", "sgst"], ["cgst", "cgst"], ["cgst", "igst"], ["sgst", "sgst"], ["sgst", "igst"]]) use(from, to);
  return { ...due, left: have };
}

/** When each return is due. Quarterly filers pay monthly (PMT-06) and file after the quarter. */
export function dueDates(month, { filing = "monthly", home = "" } = {}) {
  const [y, m] = month.split("-").map(Number);
  const next = (d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
  if (filing !== "quarterly") return [{ form: "GSTR-1", due: next(11) }, { form: "GSTR-3B", due: next(20) }];
  if (m % 3) return [{ form: "PMT-06", due: next(25) }];
  const early = ["22", "23", "24", "26", "27", "29", "30", "31", "32", "33", "34", "35", "36", "37"];
  return [{ form: "GSTR-1", due: next(13) }, { form: "GSTR-3B", due: next(early.includes(home) ? 22 : 24) }];
}

const R = rupees;
/** The same figures as rows for a spreadsheet, one sheet per table. */
export function sheets(p, { names = {} } = {}) {
  const who = { google: "Google Play", apple: "App Store", web: "Website", adsense: "AdSense", admob: "AdMob" };
  const g = p.gstr3b;
  const row = (k, x) => [k, R(x.taxable), R(x.igst), R(x.cgst), R(x.sgst)];
  return {
    "gstr1-table7-b2cs": [["Place of supply", "Rate %", "Sold through", "Taxable value", "IGST", "CGST", "SGST"], ...p.gstr1.b2cs.map((x) => [x.pos, x.rate, who[x.via] || "Own website", R(x.taxable), R(x.igst), R(x.cgst), R(x.sgst)])],
    "gstr1-table6a-exports": [["Month", "From", "App", "Your invoice no.", "Currency", "Amount", "Value in INR", "IGST"], ...p.gstr1.exports.map((x) => [x.month, who[x.from], names[x.app] || "", x.invoiceNo || "", x.currency, (x.micros / 1e6).toFixed(2), R(x.taxable), "0.00"])],
    "gstr1-table12-sac": [["SAC", "Description", "Quantity", "Total value", "Rate %", "Taxable value", "IGST", "CGST", "SGST"], ...p.gstr1.hsn.map((x) => [x.sac, x.what, x.quantity, R(x.total), x.rate, R(x.taxable), R(x.igst), R(x.cgst), R(x.sgst)])],
    "gstr1-table13-documents": [["Series", "From", "To", "Total numbers", "Missing"], ...p.gstr1.docs.map((x) => [x.series, x.from, x.to, x.total, x.missing])],
    "gstr1-table14-stores": [["Store", "Store's GSTIN", "Net value", "IGST", "CGST", "SGST"], ...p.gstr1.eco.map((x) => [who[x.via], x.gstin, R(x.taxable), R(x.igst), R(x.cgst), R(x.sgst)])],
    "gstr3b-summary": [["Line", "Taxable value", "IGST", "CGST", "SGST"], row("3.1(a) Taxable sales", g.taxable), row("3.1(b) Zero-rated (exports)", { taxable: g.zeroRated, igst: 0, cgst: 0, sgst: 0 }), row("3.1(d) Reverse charge", g.reverse),
      row("4(A)(2) Credit: services from abroad", g.itc.import), row("4(A)(3) Credit: reverse charge", g.itc.reverse), row("4(A)(5) Credit: other bills", g.itc.other),
      row("Left to pay in cash after this period's credit", { taxable: 0, ...g.cash }), ["Reverse charge, always in cash", "", R(g.cash.reverse), "", ""], ["TCS taken by the stores", "", R(g.tcs), "", ""]],
    "check-before-filing": [["Level", "What"], ...p.issues.map((i) => [i.level === "e" ? "Fix" : "Check", i.text])],
  };
}
