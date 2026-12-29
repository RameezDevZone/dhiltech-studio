// 💰 Finance: every figure on a return, the sales feed, Google's answers, and who can reach it.
import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";

import { inApp, start, stop } from "./setup.mjs";

const m = await import("../src/finance/money.mjs");
const g = await import("../src/finance/gst.mjs");
const f = await import("../src/finance/filing.mjs");
const files = await import("../src/finance/files.mjs");
const store = await import("../src/finance/store.mjs");
const ads = await import("../src/finance/googleAds.mjs");
const { readEarnings } = await import("../src/finance/playEarnings.mjs");
const { syncFinance } = await import("../src/finance/sync.mjs");
const { startServer } = await import("../src/server.mjs");
const settingsStore = await import("../src/settingsStore.mjs");

before(start);
after(stop);

const HOME = "32"; // Kerala
// A made-up number with a correct check digit.
const GSTIN = (() => {
  for (const c of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (m.validGstin(`32ABCDE1234F1Z${c}`)) return `32ABCDE1234F1Z${c}`;
  throw new Error("none");
})();
const profile = { gstin: GSTIN, home: HOME, apps: { skillstar: { sac: "999293", rate: 18, what: "Learning" }, "dhil-ludo": { sac: "998439", rate: 18, what: "Game" } }, appleIndia: "me", lutUntil: "2027-03-31", ecoGoogle: "29AAAAA0000A1C5", ecoApple: "29BBBBB0000B1C5" };
let n = 0;
const sale = (x) => ({ app: "skillstar", channel: "web", at: new Date("2026-12-10T06:00:00Z"), item: "Credits", amountMicros: 300_000_000, currency: "INR", country: "IN", state: HOME, reference: `r${(n += 1)}`, invoiceNo: "", gstRate: null, taxablePaise: null, gstPaise: null, refunds: [], test: false, ...x });
const papers = (x) => g.workingPapers({ months: ["2026-12"], profile, ...x });
const errs = (p) => p.issues.filter((i) => i.level === "e").map((i) => i.text);

describe("finance: GST figures", () => {
  it("splits an inclusive price by the buyer's state and always adds up", () => {
    const p = papers({ sales: [sale({ invoiceNo: "SKS/1" }), sale({ invoiceNo: "SKS/2", state: "29" })] });
    assert.deepEqual(p.gstr1.b2cs.map((x) => [x.pos.slice(0, 2), x.taxable, x.igst, x.cgst, x.sgst]), [["29", 25424, 4576, 0, 0], ["32", 25424, 0, 2288, 2288]]);
    assert.equal(p.gstr3b.taxable.taxable + p.gstr3b.output, 60000);
    assert.deepEqual(errs(p), []);
  });
  it("uses the invoice's own split, so the return matches the buyer's paper", () => {
    const p = papers({ sales: [sale({ invoiceNo: "A1", taxablePaise: 25423, gstPaise: 4577 })] });
    assert.equal(p.gstr3b.taxable.taxable, 25423);
  });
  it("counts a refund in the month it was made, not the sale's month", () => {
    const s = sale({ at: new Date("2026-11-20T06:00:00Z"), invoiceNo: "A1", refunds: [{ at: new Date("2026-12-05T06:00:00Z"), amountMicros: 100_000_000 }] });
    const dec = papers({ sales: [s] });
    assert.equal(dec.sales.count, 0);
    assert.equal(dec.sales.total, -10000);
    assert.equal(g.workingPapers({ months: ["2026-11"], profile, sales: [s] }).sales.total, 30000);
  });
  it("puts a sale just after midnight in India in the right month", () => {
    assert.equal(papers({ sales: [sale({ at: new Date("2026-11-30T18:31:00Z"), invoiceNo: "A1" })] }).sales.count, 1);
    assert.equal(papers({ sales: [sale({ at: new Date("2026-12-31T18:31:00Z"), invoiceNo: "A1" })] }).sales.count, 0);
  });
  it("never counts test purchases", () => assert.equal(papers({ sales: [sale({ test: true })] }).sales.total, 0));
  it("leaves App Store sales in India out until the owner says who pays the GST", () => {
    const sales = [sale({ channel: "apple" })];
    const ask = papers({ sales, profile: { ...profile, appleIndia: "" } });
    assert.equal(ask.leftOut.undecided, 1);
    assert.ok(errs(ask).some((t) => /App Store/.test(t)));
    const theirs = papers({ sales, profile: { ...profile, appleIndia: "apple" } });
    assert.equal(theirs.gstr3b.output, 0);
    assert.deepEqual(theirs.byChannel, [{ from: "apple", paise: 30000 }]); // still income
    assert.equal(papers({ sales }).gstr3b.output, 4576);
  });
  it("reports store sales by store for Table 14, and in Table 7 as well", () => {
    const p = papers({ sales: [sale({ channel: "google", app: "dhil-ludo" }), sale({ channel: "google", app: "dhil-ludo" })] });
    assert.deepEqual(p.gstr1.eco.map((x) => [x.via, x.taxable, x.cgst]), [["google", 50848, 4576]]);
    assert.equal(p.gstr1.b2cs[0].via, "google");
    assert.equal(p.gstr1.hsn[0].quantity, 2);
  });
  it("treats ads and buyers abroad as exports in rupees, at the typed rate", () => {
    const row = { network: "admob", date: "2026-12-03", app: "x", micros: 1_234_560_000, currency: "USD" };
    const without = papers({ ads: [row] });
    assert.equal(without.gstr1.exports.length, 0);
    assert.ok(errs(without).some((t) => /exchange rate/.test(t)));
    const p = papers({ ads: [row], rates: { "2026-12:USD": "84.125" }, sales: [sale({ country: "AE", currency: "USD", amountMicros: 1_000_000 })] });
    assert.equal(p.gstr3b.zeroRated, 10385736 + 8413);
    assert.equal(p.gstr3b.output, 0);
    assert.ok(p.issues.some((i) => /estimate/.test(i.text)));
    const final = papers({ ads: [row], rates: { "2026-12:USD": "84" }, adFinals: { "2026-12:admob": { micros: 1_000_000_000, invoiceNo: "EXP/1" } } });
    assert.equal(final.gstr3b.zeroRated, 8400000);
  });
  it("says so when there's no LUT, or it has run out", () => {
    const x = { ads: [{ network: "adsense", date: "2026-12-03", micros: 1e6, currency: "USD" }], rates: { "2026-12:USD": "84" } };
    assert.ok(errs(papers({ ...x, profile: { ...profile, lutUntil: "" } })).some((t) => /LUT/.test(t)));
    assert.ok(errs(papers({ ...x, profile: { ...profile, lutUntil: "2026-03-31" } })).some((t) => /LUT/.test(t)));
  });
  it("flags what would make a return wrong", () => {
    const p = papers({ sales: [sale({ state: null, invoiceNo: "SKS/1" }), sale({ invoiceNo: "SKS/4" }), sale({ amountMicros: null }), sale({ amountMicros: 120_000_000_000, state: "29", invoiceNo: "SKS/5" })] });
    const all = errs(p).join("\n");
    for (const want of [/no buyer's state/, /2 missing number/, /didn't report a price/, /Table 5/]) assert.match(all, want);
    assert.equal(p.leftOut.unpriced, 1);
  });
  it("uses credit in the lawful order and never CGST against SGST", () => {
    assert.deepEqual(g.settle({ igst: 100, cgst: 50, sgst: 50 }, { igst: 120, cgst: 80, sgst: 0 }), { igst: 0, cgst: 0, sgst: 50, left: { igst: 0, cgst: 50, sgst: 0 } });
  });
  it("keeps reverse-charge tax payable in cash even when there's credit", () => {
    const e = { date: "2026-12-02", vendor: "Google", kind: "import", taxable: 10000, igst: 1800, cgst: 0, sgst: 0, claim: true };
    const p = papers({ expenses: [e] });
    assert.equal(p.gstr3b.cash.reverse, 1800);
    assert.equal(p.gstr3b.cash.total, 1800);
    assert.equal(p.gstr3b.itc.import.igst, 1800);
    assert.equal(p.gstr3b.creditLeft.igst, 1800);
  });
  it("knows the due dates for monthly and quarterly filers", () => {
    assert.deepEqual(g.dueDates("2026-12"), [{ form: "GSTR-1", due: "2027-01-11" }, { form: "GSTR-3B", due: "2027-01-20" }]);
    assert.deepEqual(g.dueDates("2026-11", { filing: "quarterly", home: HOME }), [{ form: "PMT-06", due: "2026-12-25" }]);
    assert.deepEqual(g.dueDates("2026-12", { filing: "quarterly", home: HOME }).map((d) => d.due), ["2027-01-13", "2027-01-22"]);
  });
});

describe("finance: filing", () => {
  const mine = { ...profile, registeredFrom: "2026-09-25", appleIndia: "apple" };
  const make = (data = {}, p = mine) => (months) => g.workingPapers({ months, profile: p, ...data });
  const plan = (x = {}) => f.schedule({ profile: mine, today: "2026-12-29", papersFor: make(), ...x });
  const short = (list) => list.map((r) => `${r.period} ${r.form}`);

  it("lists every return since the registration, oldest first, even without sales", () => {
    const r = plan();
    assert.deepEqual(short(r), ["2026-09", "2026-10", "2026-11", "2026-12"].flatMap((p) => [`${p} GSTR-1`, `${p} GSTR-3B`]));
    assert.ok(r.every((x) => x.nil));
    assert.deepEqual([r[0].due, r[0].late, r[0].fee, r[0].next, r[0].blockedBy], ["2026-10-11", 79, 50000, true, null]);
    assert.deepEqual([r[5].due, r[5].late, r[5].fee], ["2026-12-20", 9, 18000]);
    assert.deepEqual(r[5].blockedBy, { form: "GSTR-1", period: "2026-09" });
    assert.deepEqual([r[7].open, r[7].late, r[7].blockedBy], [false, 0, { form: "GSTR-1", period: "2026-09" }]);
    assert.deepEqual(f.schedule({ profile: { ...mine, registeredFrom: "" }, today: "2026-12-29", papersFor: make() }), []);
  });
  it("moves on to the next return once one is filed", () => {
    const r = plan({ filings: new Map([["2026-09:GSTR-1", { filedOn: "2026-12-29", arn: "AA1" }]]) });
    assert.deepEqual([r[0].fee, r[0].arn, r[0].next, r[1].next], [0, "AA1", false, true]);
  });
  it("files the months before a quarterly choice monthly", () => {
    const q = { ...mine, filing: "quarterly" };
    assert.equal(f.firstQuarter("2026-09-25"), "2026-10");
    assert.equal(f.firstQuarter("2026-10-05"), "2026-10");
    assert.deepEqual(["2026-09", "2026-10"].map((x) => f.filingOf(x, q)), ["monthly", "quarterly"]);
    const later = { ...q, quarterlyFrom: "2027-01" };
    assert.deepEqual(["2026-12", "2027-01"].map((x) => f.filingOf(x, later)), ["monthly", "quarterly"]);
    assert.deepEqual(f.periodOf("2027-02", later), ["2027-01", "2027-02", "2027-03"]);
    // Inside a quarter only a month with tax to pay needs a payment.
    const sales = [sale({ at: new Date("2027-01-10T06:00:00Z"), invoiceNo: "A1" })];
    const r = f.schedule({ profile: later, today: "2027-04-02", papersFor: make({ sales }, later) }).filter((x) => x.period >= "2027-01");
    assert.deepEqual(short(r), ["2027-01 PMT-06", "2027-03 GSTR-1", "2027-03 GSTR-3B", "2027-04 PMT-06"].slice(0, 3));
    assert.deepEqual([r[1].due, r[2].due, r[2].nil], ["2027-04-13", "2027-04-22", false]);
    assert.match(JSON.stringify(f.guide(r[0], make({ sales }, later)(["2027-01"]))), /Create Challan.*22\.88/);
  });
  it("carries what a nil return left out into the next one", () => {
    const q = { ...mine, filing: "quarterly", quarterlyFrom: "2026-10" };
    assert.equal(f.nextPeriod(["2026-09"], q), "2026-12");
    assert.equal(f.nextPeriod(["2026-09"], mine), "2026-10");
    const sales = [sale({ at: new Date("2026-09-27T06:00:00Z"), invoiceNo: "S/1", amountMicros: 100_000_000 }), sale({ at: new Date("2026-10-09T06:00:00Z"), invoiceNo: "S/2", amountMicros: 99_000_000 })];
    const papersFor = make({ sales, moved: { "2026-09": "2026-12" } }, q);
    assert.ok(f.isNil("GSTR-1", papersFor(["2026-09"])));
    assert.equal(papersFor(["2026-10"]).gstr3b.taxable.taxable, 8390); // the monthly payment is October's own
    const quarter = papersFor(["2026-10", "2026-11", "2026-12"]);
    assert.equal(quarter.gstr3b.taxable.taxable, 8475 + 8390);
    assert.deepEqual(quarter.missed, [{ month: "2026-09", count: 1, taxable: 8475, tax: 1525 }]);
    assert.deepEqual([quarter.gstr1.docs[0].from, quarter.gstr1.docs[0].total], ["S/1", 2]);
    const filings = new Map(["GSTR-1", "GSTR-3B"].map((x) => [`2026-09:${x}`, { filedOn: "2026-10-18", arn: "A" }]));
    const r = f.schedule({ profile: q, today: "2026-12-29", papersFor, filings });
    assert.deepEqual(short(r), ["2026-09 GSTR-1", "2026-09 GSTR-3B", "2026-10 PMT-06", "2026-12 GSTR-1", "2026-12 GSTR-3B"]);
    assert.deepEqual([r[2].next, r[2].late, r[2].fee, r[3].due, r[3].open, r[3].blockedBy, r[4].due], [true, 34, 0, "2027-01-13", false, null, "2027-01-22"]);
    assert.match(JSON.stringify(f.guide(r[4], quarter)), /From September 2026, filed as nil.*84\.75.*15\.25/);
  });
  it("leaves sales from before the registration out, and says so", () => {
    const old = sale({ at: new Date("2026-09-24T06:00:00Z"), invoiceNo: "A1", taxablePaise: 25424, gstPaise: 4576 });
    const p = make({ sales: [old, sale({ at: new Date("2026-09-25T06:00:00Z"), invoiceNo: "A2" })] })(["2026-09"]);
    assert.equal(p.sales.count, 1);
    assert.ok(errs(p).some((t) => /before your GST registration.*show GST/.test(t)));
    assert.equal(p.byChannel.find((x) => x.from === "web").paise, 60000);
    assert.ok(make({ sales: [{ ...old, taxablePaise: null, gstPaise: null }] })(["2026-09"]).issues.some((i) => i.level === "w" && /before your GST/.test(i.text)));
  });
  const steps = (form, data, months = ["2026-12"]) => {
    const p = make(data)(months);
    return f.guide({ form, period: months.at(-1), months, nil: f.isNil(form, p) }, p);
  };
  it("gives the nil steps when there is nothing to report", () => {
    for (const [form, re] of [["GSTR-1", /File Nil GSTR-1/], ["GSTR-3B", /file Nil return/]]) {
      const s = steps(form, {});
      assert.match(JSON.stringify(s), re);
      assert.deepEqual(s[1].boxes[0].values, [["Financial Year", "2026-27"], ["Quarter", "Quarter 3"], ["Period", "December"]]);
      assert.match(s.at(-1).text, /ARN/);
    }
    assert.deepEqual(steps("GSTR-1", {}, ["2027-02"])[1].boxes[0].values.map((v) => v[1]), ["2026-27", "Quarter 4", "February"]);
  });
  it("puts the right figure next to each of the portal's boxes", () => {
    const data = {
      sales: [sale({ invoiceNo: "SKS/1" }), sale({ channel: "google", app: "dhil-ludo" }), sale({ channel: "google", app: "dhil-ludo", state: "29" }), sale({ channel: "apple" })],
      ads: [{ network: "admob", date: "2026-12-02", currency: "USD", micros: 100_000_000 }], adFinals: { "2026-12:admob": { micros: 100_000_000, invoiceNo: "EXP/1" } }, rates: { "2026-12:USD": "85" },
      expenses: [{ date: "2026-12-05", vendor: "Google", kind: "import", claim: true, taxable: 10000, igst: 1800, cgst: 0, sgst: 0 }],
    };
    const tile = (list, re) => list.find((s) => re.test(s.title));
    const one = steps("GSTR-1", data);
    // Website and Google Play sales in one state share the portal's line.
    assert.deepEqual(tile(one, /^Tile “7/).boxes.map((b) => [b.row, b.values.map((v) => v[1])]), [["29-Karnataka, 18%", ["254.24", "45.76", "0.00", "0.00"]], ["32-Kerala, 18%", ["508.48", "0.00", "45.76", "45.76"]]]);
    assert.deepEqual(tile(one, /6A/).boxes[0].values, [["Invoice No.", "EXP/1"], ["Total Invoice Value", "8500.00"], ["Taxable value", "8500.00"]]);
    assert.deepEqual(tile(one, /“13/).boxes[0].values.map((v) => v[1]), ["SKS/1", "SKS/1", "1", "0"]);
    assert.equal(tile(one, /“14/).boxes.length, 1); // Apple reports its own sales
    const lines = make(data)(["2026-12"]).lines;
    assert.deepEqual([lines.length, lines.reduce((n, l) => n + l.taxable, 0), lines[0].ref], [3, 76272, "SKS/1"]);
    const three = steps("GSTR-3B", data);
    assert.deepEqual(tile(three, /3\.1/).boxes.map((b) => b.values[0][1]), ["762.72", "8500.00", "100.00"]);
    assert.deepEqual(tile(three, /3\.2/).boxes.map((b) => [b.row, b.values[1][1]]), [["29-Karnataka", "45.76"]]);
    assert.deepEqual(tile(three, /Tile 4/).boxes.map((b) => [b.row, b.values[0][1]]), [["4A(2) Import of services", "18.00"]]);
    assert.equal(tile(three, /^Pay/).boxes[0].values.at(-1)[1], "18.00");
  });
  it("lists the one-time jobs with their last day", () => {
    const by = (today, p = mine) => Object.fromEntries(f.onceList(p, today).map((o) => [o.id, o]));
    const now = by("2026-12-29");
    assert.deepEqual([now.bank.by, now.bank.done, now.lut.done], ["2026-10-25", false, true]);
    assert.deepEqual([now.filing.by, now.filing.title.includes("January 2027")], ["2027-01-31", true]);
    assert.equal(by("2027-01-20").filing.by, "2027-01-31");
    assert.equal(by("2027-02-01").filing.by, "2027-04-30");
    assert.equal(by("2027-04-01").lut.done, false);
    assert.equal(by("2026-12-29", { ...mine, done: { bank: true } }).bank.done, true);
  });
});

describe("finance: files", () => {
  it("writes a zip it can read back, and a real unzip can too", () => {
    const made = files.zip([{ name: "a.csv", data: Buffer.from("x,y\r\n1,2") }, { name: "bills/ബിൽ.pdf", data: Buffer.from("%PDF-1") }]);
    assert.deepEqual(files.unzip(made).map((f) => [f.name, f.data.toString()]), [["a.csv", "x,y\r\n1,2"], ["bills/ബിൽ.pdf", "%PDF-1"]]);
    assert.throws(() => files.unzip(Buffer.from("not a zip at all, really")), /isn.t a zip/);
    const broken = Buffer.from(made);
    broken.writeUInt32LE(0x7fffffff, broken.length - 6);
    assert.throws(() => files.unzip(broken), /damaged/);
  });
  it("stops a supplier's name running as a formula in Excel", () => {
    const t = files.csv([["=HYPERLINK(1)", "+1", "-2+3", "-12.50", "@x", 'a"b,c']]);
    assert.equal(t, `\uFEFF'=HYPERLINK(1),'+1,'-2+3,-12.50,'@x,"a""b,c"\r\n`);
    assert.deepEqual(files.parseCsv('a,b\r\n"1,2","say ""hi"""\r\n'), [{ a: "1,2", b: 'say "hi"' }]);
  });
  it("reads the buyer's state and Google's fee from Play's earnings report", () => {
    const text = "Description,Transaction Type,Buyer Country,Buyer State,Merchant Currency,Amount (Merchant Currency)\nGPA.1111-2222,Charge,IN,Karnataka,INR,254.24\nGPA.1111-2222,Google fee,IN,Karnataka,INR,-38.14\n";
    const o = readEarnings(files.zip([{ name: "e.csv", data: Buffer.from(`\uFEFF${text}`, "utf16le") }])).get("GPA.1111-2222");
    assert.deepEqual(o, { state: "29", feeMicros: 38_140_000, currency: "INR" });
    assert.throws(() => readEarnings(Buffer.from("a,b\n1,2\n")), /earnings report/);
  });
  it("reads AdSense and AdMob answers", () => {
    assert.equal(ads.micros("12.3456789"), 12_345_678);
    assert.equal(ads.micros("-0.05"), -50_000);
    const a = ads.adsenseRows({ headers: [{ name: "DATE" }, { name: "DOMAIN_NAME" }, { name: "ESTIMATED_EARNINGS", currencyCode: "USD" }, { name: "CLICKS" }], rows: [{ cells: [{ value: "2026-12-01" }, { value: "skillstar.in" }, { value: "1.25" }, { value: "3" }] }] }, "INR");
    assert.deepEqual([a[0].date, a[0].place, a[0].micros, a[0].currency, a[0].clicks], ["2026-12-01", "skillstar.in", 1_250_000, "USD", 3]);
    const b = ads.admobRows([{ header: { localizationSettings: { currencyCode: "USD" } } }, { row: { dimensionValues: { DATE: { value: "20261201" }, APP: { value: "ca-app", displayLabel: "Ludo" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "6500000" }, IMPRESSIONS: { integerValue: "8" } } } }, { footer: {} }], "INR");
    assert.deepEqual([b.length, b[0].date, b[0].name, b[0].micros, b[0].impressions], [1, "2026-12-01", "Ludo", 6_500_000, 8]);
  });
});

describe("finance: the Studio", () => {
  let base;
  let running;
  let feed;
  let answer = [];
  const seen = [];
  before(async () => {
    feed = http.createServer((req, res) => {
      seen.push({ url: req.url, auth: req.headers.authorization });
      if (req.headers.authorization !== "Bearer good-token") return res.writeHead(401).end("{}");
      res.end(JSON.stringify({ app: "x", sales: answer }));
    });
    await new Promise((r) => feed.listen(0, "127.0.0.1", r));
    running = await startServer({ port: 0, log: () => {} });
    if (!running.server.listening) await new Promise((r) => running.server.once("listening", r));
    base = `http://127.0.0.1:${running.server.address().port}`;
  });
  after(() => (running.stop(), feed.close()));
  const call = async (p, method = "GET", body) => {
    const r = await fetch(`${base}/api/finance${p}`, { method, headers: method === "GET" ? {} : { "X-Studio": "1" }, body: body && JSON.stringify(body) });
    const json = await r.json();
    return r.ok ? json : { error: json.error, status: r.status };
  };

  it("checks and keeps the setup", async () => {
    assert.match((await call("/setup", "PATCH", { gstin: "32ABCDE1234F1Z0".replace(/.$/, GSTIN.endsWith("0") ? "1" : "0") })).error, /GSTIN/);
    const { profile: p } = await call("/setup", "PATCH", { gstin: GSTIN.toLowerCase(), appleIndia: "me", lutUntil: "2027-03-31", apps: { skillstar: { sac: "999293", rate: 18 }, "dhil-ludo": { sac: "998439", rate: 18 }, nope: { sac: "1" } } });
    assert.equal(p.home, HOME);
    assert.deepEqual(Object.keys(p.apps).sort(), ["dhil-ludo", "skillstar"]);
    assert.match((await call("/setup", "PATCH", { apps: { skillstar: { sac: "12", rate: 18 } } })).error, /99/);
    assert.match((await call("/setup", "PATCH", { quarterlyFrom: "2026-11" })).error, /January, April/);
  });
  it("lists the returns to file with their steps, and remembers what was done", async () => {
    assert.equal((await call("/filing")).registered, false);
    await call("/setup", "PATCH", { registeredFrom: "2026-09-25", tick: { id: "bank", on: true } });
    const a = await call("/filing");
    assert.deepEqual([a.returns[0].form, a.returns[0].period, a.returns[0].next], ["GSTR-1", "2026-09", true]);
    assert.ok(a.returns[0].steps.length > 3 && a.unsure.length > 0);
    assert.equal(a.once.find((o) => o.id === "bank").done, true);
    await call("/filed", "POST", { period: "2026-09", form: "GSTR-1", filedOn: "2026-12-29", arn: "AA32" });
    const b = await call("/filing");
    assert.deepEqual([b.returns[0].arn, b.returns[0].changed, b.returns[0].steps, b.returns[1].next], ["AA32", false, undefined, true]);
    assert.equal((await call("?month=2026-12")).next.form, "GSTR-3B");
    assert.equal((await call("/gst?month=2026-08")).returns.length, 0);
    await store.markFiled({ period: "2026-09", form: "GSTR-3B", filedOn: "2026-12-29", arn: "AA33", figures: "old" });
    await call("/filed", "POST", { period: "2026-09", form: "GSTR-1", filedOn: "2026-12-29", arn: "AA32", nil: true });
    const c = (await call("/filing")).returns;
    assert.deepEqual([c[0].changed, c[1].changed, c[1].arn], [false, false, "AA33"]);
    await call("/filed?period=2026-09&form=GSTR-3B", "DELETE");
    await call("/filed?period=2026-09&form=GSTR-1", "DELETE");
  });
  it("reads an app's sales, drops anything personal, and keeps the token off other addresses", async () => {
    const url = `http://127.0.0.1:${feed.address().port}/sales`;
    // The SkillStar token must not go to an address outside SkillStar's own API.
    await inApp("skillstar", () => settingsStore.saveSettings({ "sales.url": url, "skillstar.token": "good-token" }));
    await syncFinance();
    assert.equal(seen.length, 0);
    await inApp("skillstar", () => settingsStore.saveSettings({ "sales.token": "good-token" }));
    answer = [
      { id: "o1", channel: "web", at: "2026-12-10T06:00:00Z", item: "300 credits", amountMicros: 300_000_000, currency: "INR", country: "IN", state: "32", invoiceNo: "SKS/1", gstRate: 18, taxablePaise: 25424, gstPaise: 4576, refunds: [], email: "parent@example.com", name: "A Parent" },
      { id: "o2", channel: "apple", at: "2026-12-11T06:00:00Z", amountMicros: 1_000_000, currency: "USD", country: "ARE", refunds: [] },
      { id: "o3", channel: "google", at: "2026-12-12T06:00:00Z", amountMicros: 99_000_000, currency: "INR", country: "IN", reference: "GPA.1111-2222", refunds: [], test: true },
    ];
    const s = await syncFinance();
    assert.equal(s.sources.skillstar.error, null, JSON.stringify(s));
    assert.ok(seen[0].url.includes("from=2025-") || seen[0].url.includes("from=20"));
    const { sales } = await call("/sales?month=2026-12");
    assert.equal(sales.length, 3);
    assert.ok(!JSON.stringify(sales).includes("arent"));
    assert.equal(sales.find((x) => x.id.endsWith("o2")).country, "AE");
    // Read again: still three, and a state typed by hand survives.
    await call("/sales/state", "POST", { id: "skillstar:google:o3", state: "29" });
    await syncFinance();
    const again = (await call("/sales?month=2026-12")).sales;
    assert.equal(again.length, 3);
    assert.equal(again.find((x) => x.id.endsWith("o3")).state, "29");
    assert.match((await call("/sales/state", "POST", { id: "skillstar:google:o3", state: "zz" })).error, /list/);
  });
  it("keeps the old sales and says why when a feed fails", async () => {
    await inApp("skillstar", () => settingsStore.saveSettings({ "sales.token": "bad" }));
    const s = await syncFinance();
    assert.match(s.sources.skillstar.error, /refused the token/);
    assert.ok(s.sources.skillstar.okAt);
    assert.equal((await call("/sales?month=2026-12")).sales.length, 3);
  });
  it("takes a bill with its paper, only as a PDF or picture", async () => {
    assert.match((await call("/expenses", "POST", { date: "2026-12-02", vendor: "Host", kind: "domestic", taxable: "100" })).error, /GST on the bill/);
    const e = await call("/expenses", "POST", { date: "2026-12-02", vendor: "Google Play", kind: "import", taxable: "1000" });
    assert.equal(e.igst, 18000);
    assert.deepEqual([e.autoTax, (await call(`/expenses/${e.id}`, "PATCH", { ...e, taxable: "1300", igst: "", cgst: "", sgst: "" })).igst], [true, 23400]);
    const put = (buf) => fetch(`${base}/api/finance/expenses/${e.id}/file`, { method: "POST", headers: { "X-Studio": "1", "X-Filename": "bill.pdf" }, body: buf });
    assert.equal((await put("<html><script>alert(1)</script></html>")).status, 400);
    assert.equal((await put("%PDF-1.4 a bill")).status, 200);
    const [row] = (await call("/expenses?month=2026-12")).rows;
    const f = await fetch(`${base}/api/finance/files/${row.file.id}`);
    assert.match(f.headers.get("content-disposition"), /^attachment/);
    assert.equal(await f.text(), "%PDF-1.4 a bill");
    assert.equal((await call("/expenses/nonsense", "DELETE")).status, 404);
  });
  it("gives one zip with the tables, the records and the bills", async () => {
    const r = await fetch(`${base}/api/finance/pack?month=2026-12`);
    assert.equal(r.status, 200);
    const names = files.unzip(Buffer.from(await r.arrayBuffer())).map((f) => f.name);
    for (const want of ["gstr1-table7-b2cs.csv", "gstr3b-summary.csv", "check-before-filing.csv", "sales.csv", "bills/2026-12-02 bill.pdf"]) assert.ok(names.includes(want), names.join());
  });
  it("remembers what was filed and notices a later change", async () => {
    const one = async () => (await call("/gst?month=2026-12")).returns.find((x) => x.form === "GSTR-3B");
    assert.equal((await one()).filedOn, null);
    await call("/filed", "POST", { period: "2026-12", form: "GSTR-3B", filedOn: "2027-01-15", arn: "AA32" });
    assert.deepEqual([(await one()).filedOn, (await one()).changed], ["2027-01-15", false]);
    await call("/expenses", "POST", { date: "2026-12-20", vendor: "AWS", kind: "import", taxable: "500" });
    assert.equal((await one()).changed, true);
  });
  it("shows the year and answers every page", async () => {
    const o = await call("?month=2026-12");
    assert.equal(o.year.year, "2026-27");
    const dec = o.year.rows.find((r) => r.month === "2026-12");
    if (dec) assert.equal(dec.web, 30000);
    for (const p of ["/setup", "/sales", "/ads", "/gst", "/expenses", "/receipts", "/sync"]) assert.ok(!(await call(p)).error, p);
    assert.equal((await call("/nothing")).status, 404);
  });
  it("seals the Google keys and never sends them back", async () => {
    assert.match((await call("/google/client", "POST", { id: "x", secret: "y" })).error, /googleusercontent/);
    const s = await call("/google/client", "POST", { id: "123-abc.apps.googleusercontent.com", secret: "very-secret" });
    assert.ok(!JSON.stringify(s).includes("very-secret"));
    const raw = await (await store.fin("secrets")).findOne({ _id: "finance:google-client" });
    assert.ok(!raw.value.includes("very-secret"));
    const r = await fetch(`${base}/oauth/google-ads/start`, { redirect: "manual" });
    const to = new URL(r.headers.get("location"));
    assert.equal(to.hostname, "accounts.google.com");
    assert.ok(to.searchParams.get("scope").split(" ").every((x) => /readonly|report$/.test(x)));
    const forged = await fetch(`${base}/oauth/google-ads/callback?state=nope&code=1`, { redirect: "manual" });
    assert.match(decodeURIComponent(forged.headers.get("location")), /expired/);
  });
  it("needs the X-Studio header to change anything", async () => {
    assert.equal((await fetch(`${base}/api/finance/setup`, { method: "PATCH", body: "{}" })).status, 403);
  });
  it("isn't offered to Claude or any other AI", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const src = new URL("../src/", import.meta.url);
    for (const f of readdirSync(src).filter((x) => x.endsWith(".mjs") && x !== "server.mjs")) assert.ok(!/finance\//.test(readFileSync(new URL(f, src), "utf8")), `${f} reads finance`);
  });
});
