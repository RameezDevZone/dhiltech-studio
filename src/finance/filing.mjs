// Which GST returns exist, when each is due, and the exact clicks on gst.gov.in with the figures to type.
// Pure calculation, like gst.mjs. The Studio can't file: the GST system only accepts returns from its own
// site or from a licensed GST Suvidha Provider. Clicks checked against tutorial.gst.gov.in, 2026-12.
import { dueDates } from "./gst.mjs";
import { addMonths, monthName, monthOf, placeOfSupply, quarterOf, rupees } from "./money.mjs";

const DAY = 86400_000;
/** The first quarter a business may file quarterly: the one it registered in only if it registered in its first month. */
export function firstQuarter(registeredFrom) {
  if (!registeredFrom) return "";
  const month = registeredFrom.slice(0, 7);
  const [first] = quarterOf(month);
  return first === month ? first : addMonths(first, 3);
}
/** How one month is filed. Someone who chose quarterly still files the months before that choice monthly. */
export function filingOf(month, profile) {
  const from = profile.quarterlyFrom || firstQuarter(profile.registeredFrom);
  return profile.filing === "quarterly" && quarterOf(month)[0] >= from ? "quarterly" : "monthly";
}
export const periodOf = (month, profile) => (filingOf(month, profile) === "quarterly" ? quarterOf(month) : [month]);

/** The return that takes what a nil one left out: the next period's, by its last month. */
export function nextPeriod(months, profile) {
  return periodOf(addMonths(months.at(-1), 1), profile).at(-1);
}
/** Nothing sold, nothing from abroad, nothing owed and no credit: the return is a nil one. */
export function isNil(form, p) {
  const { b2cs, exports, docs, eco } = p.gstr1;
  const quiet = !b2cs.length && !exports.length && !docs.length && !eco.length;
  if (form === "GSTR-1") return quiet;
  const some = (x) => x.taxable || x.igst || x.cgst || x.sgst;
  return quiet && !some(p.gstr3b.reverse) && !some(p.gstr3b.itcTotal);
}

/** About what a late return costs: ₹50 a day (₹20 for a nil one), up to ₹2,000 (₹500). The portal has the last word. */
export function lateFee(days, nil) {
  return days > 0 ? Math.min(days * (nil ? 20_00 : 50_00), nil ? 500_00 : 2000_00) : 0;
}

/**
 * Every return from registration to today, oldest first: the order the portal wants them in.
 * papersFor(months) → working papers; filings → Map "period:form" → filing.
 */
export function schedule({ profile, today, papersFor, filings = new Map() }) {
  if (!profile.registeredFrom) return [];
  const out = [];
  const now = today.slice(0, 7);
  for (let month = profile.registeredFrom.slice(0, 7); month <= now; month = addMonths(month, 1)) {
    const months = periodOf(month, profile);
    for (const d of dueDates(month, { filing: filingOf(month, profile), home: profile.home })) {
      const papers = papersFor(d.form === "PMT-06" ? [month] : months);
      const filed = filings.get(`${month}:${d.form}`);
      // A month inside a quarter only needs a payment when there is tax to pay.
      if (d.form === "PMT-06" && !papers.gstr3b.cash.total && !filed) continue;
      const nil = d.form !== "PMT-06" && isNil(d.form, papers);
      const late = filed ? 0 : Math.max(0, Math.round((Date.parse(today) - Date.parse(d.due)) / DAY));
      out.push({ ...d, period: month, months: d.form === "PMT-06" ? [month] : months, nil, open: month < now, late, fee: d.form === "PMT-06" ? 0 : lateFee(late, nil), filedOn: filed?.filedOn || null, arn: filed?.arn || "" });
    }
  }
  const waiting = out.filter((r) => r.open && !r.filedOn);
  // The portal wants returns in order; a monthly payment never holds one up.
  const first = waiting.find((r) => r.form !== "PMT-06");
  return out.map((r) => ({ ...r, next: r === waiting[0], blockedBy: first && r.form !== "PMT-06" && !r.filedOn && r !== first ? { form: first.form, period: first.period } : null }));
}

const money = (l, paise) => [l, rupees(paise)];
const four = (x) => [money("Taxable value", x.taxable), money("Integrated tax", x.igst), money("Central tax", x.cgst), money("State/UT tax", x.sgst)];
const quarterName = (month) => `Quarter ${[4, 1, 2, 3][Math.floor((Number(month.slice(5)) - 1) / 3)]}`;
const fy = (month) => {
  const y = Number(month.slice(0, 4)) - (Number(month.slice(5)) < 4 ? 1 : 0);
  return `${y}-${String(y + 1).slice(-2)}`;
};
const step = (title, text = "", boxes = []) => ({ title, text, boxes });

/** The clicks for one return. `boxes`: [{ row, values: [[portal's label, figure]] }], exactly what to type or compare. */
export function guide(r, papers) {
  if (r.form === "PMT-06") return pay(r, papers);
  const last = r.months.at(-1);
  const open = [
    step("Sign in", "Go to gst.gov.in and sign in with the user name and password you got when you registered."),
    step("Open the return", `Services → Returns → Returns Dashboard. Choose the values below, click SEARCH, then PREPARE ONLINE on the ${r.form} tile.`, [
      { row: "", values: [["Financial Year", fy(last)], ["Quarter", quarterName(last)], ["Period", monthName(last).split(" ")[0]]] }]),
  ];
  return [...open, ...(r.form === "GSTR-1" ? gstr1(r.nil, papers) : gstr3b(r.nil, papers)), step("Tell the Studio", "The portal shows an ARN, a receipt number. Copy it, click “I filed this” here and paste it.")];
}

const sign = (form) => step("Sign with a code", `Tick the declaration, choose your name as authorised signatory, click FILE ${form} WITH EVC (or FILE WITH EVC), type the code sent to your mobile and email, then VERIFY.`);

function gstr1(nil, p) {
  if (nil) return [step("Say it's nil", "Tick “File Nil GSTR-1”, then click FILE STATEMENT."), sign("GSTR-1")];
  const { b2cs, exports, hsn, docs, eco } = p.gstr1;
  const out = [];
  if (b2cs.length) {
    // The portal keeps one line per state and rate, whichever shop sold it.
    const rows = new Map();
    for (const x of b2cs) {
      const k = `${x.pos}|${x.rate}`;
      const t = rows.get(k) || rows.set(k, { pos: x.pos, rate: x.rate, taxable: 0, igst: 0, cgst: 0, sgst: 0 }).get(k);
      for (const f of ["taxable", "igst", "cgst", "sgst"]) t[f] += x[f];
    }
    out.push(step("Tile “7 - B2C (Others)”", "ADD DETAILS. For each state: choose the place of supply, type the taxable value next to its rate, check the tax the portal works out, then SAVE. It keeps central and state tax equal, so a paisa or two of difference is fine: keep the portal's figure, here and in the next tiles. BACK when done.", [...rows.values()].map((x) => ({ row: `${x.pos}, ${x.rate}%`, values: four(x) }))));
  }
  if (exports.length) out.push(step("Tile “6A - Export Invoices”", "ADD DETAILS once for each line. Choose GST Payment “Without payment of tax” (that's what your LUT allows). Shipping bill boxes stay empty for services. An export needs your own invoice.", exports.map((x) => ({ row: { adsense: "AdSense", admob: "AdMob", google: "Google Play, buyers abroad", apple: "App Store, buyers abroad", web: "Website, buyers abroad" }[x.from] + `, ${monthName(x.month)}`, values: [["Invoice No.", x.invoiceNo || "your export invoice number"], money("Total Invoice Value", x.taxable), money("Taxable value", x.taxable)] }))));
  if (hsn.length) out.push(step("Tile “12 - HSN-wise summary of outward supplies”", `Tab B2C. One record for each code; the unit for services is “NA”.${exports.length ? " Exports belong in this table too. Sources disagree on which tab, so if the portal asks for them, add them under B2C with rate 0." : ""}`, hsn.map((x) => ({ row: `${x.sac || "code not set"} ${x.what}, ${x.rate}%`, values: four(x) }))));
  if (docs.length) out.push(step("Tile “13 - Documents Issued”", "Under “Invoices for outward supply”, ADD DOCUMENT for each series, then SAVE.", docs.map((x) => ({ row: "", values: [["From", x.from], ["To", x.to], ["Total number", String(x.total)], ["Cancelled", String(x.missing)]] }))));
  if (eco.length) out.push(step("Tile “14 - Supplies made through ECO”", "First tab, “u/s 52 (TCS)”. ADD RECORD for each store. These sales are in tile 7 already; this doesn't add tax.", eco.map((x) => ({ row: x.via === "google" ? "Google Play" : "App Store", values: [["GSTIN of e-commerce operator", x.gstin || "not set, see Setup"], money("Net value of supplies", x.taxable), ...four(x).slice(1)] }))));
  out.push(step("Check the summary", "GENERATE SUMMARY, wait a minute, then PROCEED TO FILE. The totals should match these figures, give or take a few paise.", [{ row: "Total", values: [...four(p.gstr3b.taxable), ...(exports.length ? [money("Exports", p.gstr3b.zeroRated)] : [])] }]));
  return [...out, sign("GSTR-1")];
}

function gstr3b(nil, p) {
  if (nil) return [
    step("Say it's nil", "Answer Yes to “Do you want to file Nil return?”, then NEXT. If the portal doesn't offer it, a late fee is usually waiting: answer No, leave the tables empty, click SAVE GSTR3B and PROCEED TO PAYMENT, pay the fee (CREATE CHALLAN: UPI, card or net banking), then file."),
    step("Check the draft", "PREVIEW DRAFT GSTR-3B. Every figure should be zero."), sign("GSTR-3B"),
  ];
  const b = p.gstr3b;
  const away = p.gstr1.b2cs.filter((x) => x.igst);
  const credit = b.itcTotal.igst || b.itcTotal.cgst || b.itcTotal.sgst;
  const c = (x) => four(x).slice(1);
  const out = [
    step("Answer the questions", "Answer No to the nil question, and Yes only for the parts listed below. NEXT."),
    step("Tile 3.1, sales and reverse charge", "Lines (a) and (b) are filled from your GSTR-1. If they differ by more than a few paise, stop: correct them with form GSTR-1A first, because they can't be changed here. Type line (d) yourself. CONFIRM.", [
      { row: "(a) Taxable supplies", values: four(b.taxable) }, { row: "(b) Zero rated", values: [money("Taxable value", b.zeroRated), money("Integrated tax", 0)] }, ...(b.reverse.taxable ? [{ row: "(d) Reverse charge", values: four(b.reverse) }] : [])]),
  ];
  if (away.length) {
    const by = new Map();
    for (const x of away) by.set(x.place, { taxable: (by.get(x.place)?.taxable || 0) + x.taxable, igst: (by.get(x.place)?.igst || 0) + x.igst });
    out.push(step("Tile 3.2, sales to other states", "Filled from your GSTR-1. Compare, then CONFIRM.", [...by].map(([place, x]) => ({ row: placeOfSupply(place), values: [money("Taxable value", x.taxable), money("Integrated tax", x.igst)] }))));
  }
  if (credit) out.push(step("Tile 4, credit for GST you paid", "Compare with what the portal took from your suppliers. Claim only bills that are in its GSTR-2B statement. CONFIRM.", [["4A(2) Import of services", b.itc.import], ["4A(3) Reverse charge", b.itc.reverse], ["4A(5) All other credit", b.itc.other]].filter(([, x]) => x.igst || x.cgst || x.sgst).map(([row, x]) => ({ row, values: c(x) }))));
  out.push(step("Tile 5.1, interest and late fee", `The portal fills this in. If you're late with tax to pay, tick the declaration and click RE-COMPUTE INTEREST.${p.missed.length ? " It may ask which month the tax belongs to: use the lines below." : ""} CONFIRM.`, p.missed.map((x) => ({ row: `From ${monthName(x.month)}, filed as nil`, values: [money("Taxable value", x.taxable), money("Tax", x.tax)] }))));
  out.push(step("Pay", `SAVE GSTR3B, then PROCEED TO PAYMENT. If your cash ledger is short, click CREATE CHALLAN and pay by UPI, card or net banking, come back, then MAKE PAYMENT / POST CREDIT TO LEDGER. The portal rounds tax to whole rupees. ${p.months.length > 1 ? "What you paid with PMT-06 is in your cash ledger already. " : ""}Older credit${b.tcs ? " and the TCS the stores took" : ""} can lower this.`, [
    { row: "About what you pay", values: [money("Integrated tax", b.cash.igst), money("Central tax", b.cash.cgst), money("State/UT tax", b.cash.sgst), ...(b.cash.reverse ? [money("Reverse charge, in cash", b.cash.reverse)] : [])] }]));
  return [...out, sign("GSTR-3B")];
}

function pay(r, p) {
  const c = p.gstr3b.cash;
  return [
    step("Open a challan", "Sign in at gst.gov.in, then Services → Payments → Create Challan. Reason: “Monthly payment for quarterly taxpayer”, then “Challan on self-assessment basis”.", [{ row: "", values: [["Financial Year", fy(r.period)], ["Period", monthName(r.period).split(" ")[0]]] }]),
    step("Type the tax and pay", "GENERATE CHALLAN, then pay by UPI, card or net banking. Past the 25th there is no late fee, only interest at 18% a year, which the quarter's GSTR-3B asks for.", [{ row: "", values: [money("Integrated tax", c.igst), money("Central tax", c.cgst), money("State/UT tax", c.sgst), ...(c.reverse ? [money("of which reverse charge", c.reverse)] : [])] }]),
    step("Tell the Studio", "Click “I filed this” here and paste the challan number (CPIN)."),
  ];
}

/** Things done once (or once a year) at the portal, with where to click. `done` comes from the owner's own ticks. */
export function onceList(profile, today) {
  const done = profile.done || {};
  const now = monthOf(new Date(`${today}T12:00:00+05:30`));
  // Open until the last day of a quarter's first month, so in that month it's still this quarter's choice.
  const [current] = quarterOf(now);
  const first = firstQuarter(profile.registeredFrom);
  const nextQuarter = current === now && now >= first ? now : addMonths(current, 3);
  const items = [
    { id: "bank", title: "Add your bank account to the registration", by: profile.registeredFrom ? new Date(Date.parse(profile.registeredFrom) + 30 * DAY).toISOString().slice(0, 10) : "", why: "Due within 30 days of registering or before the first GSTR-1. Without it the registration is suspended automatically.", how: "Services → Registration → Amendment of Registration Non-Core Fields → Bank Accounts → ADD NEW. Then Verification, sign with EVC.", link: "https://www.taxmann.com/post/blog/gstn-enables-auto-suspension-of-gst-registration-for-missing-bank-details-under-rule-10a/" },
    { id: "lut", title: `File the LUT for ${fy(now)}`, by: "", why: "It lets you receive AdSense, AdMob and other money from abroad without paying IGST first. File it before that income starts, and again every April.", how: `Services → User Services → Furnish Letter of Undertaking (LUT). Choose ${fy(now)}, tick the three declarations, enter two witnesses and the place, sign with EVC. Then put the ARN and last day in Setup.`, link: "https://www.setindiabiz.com/blog/how-to-file-gst-lut", done: !!profile.lutUntil && profile.lutUntil >= today },
    { id: "filing", title: profile.filing === "quarterly" ? `Quarterly returns, from ${monthName(profile.quarterlyFrom || first)}` : `Choose quarterly returns from ${monthName(nextQuarter)}, if you like`, by: `${nextQuarter}-${nextQuarter.endsWith("-04") ? "30" : "31"}`, why: "Two returns every three months instead of two every month. Tax, if any, is still paid monthly. The portal only offers it when your last due GSTR-3B is filed.", how: "Services → Returns → Opt-in for Quarterly Return. Then choose “Every quarter” and its first month in Setup.", link: "https://tutorial.gst.gov.in/userguide/returns/FAQs_change_profile.htm", done: profile.filing === "quarterly" },
    { id: "play", title: "Let your apps' servers read Google Play prices", by: "", why: "Without it, new Google Play purchases arrive here without a price.", how: "Play Console → Users and permissions → the service account → tick “View financial data”.", link: "" },
  ];
  return items.map((i) => ({ ...i, done: i.done ?? !!done[i.id], tick: i.done === undefined }));
}
