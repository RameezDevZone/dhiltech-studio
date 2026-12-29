// The company's finance records: one business, one GSTIN, one Google publisher account, so they
// live in the company database, not an app's. Sales carry no buyer: no name, email or player id is
// ever asked for or kept. Nothing here is offered to MCP or sent to an AI (test/finance.test.mjs).
import { Binary, ObjectId } from "mongodb";

import { companyCol } from "../db.mjs";
import { appIds, hasApp, profileOf } from "../registry.mjs";
import { open, seal } from "../secretbox.mjs";
import { EXPENSE_KINDS } from "./gst.mjs";
import { convert, isDay, isMonth, quarterOf, splitTax, stateCode, toPaise, validGstin } from "./money.mjs";

const cols = {
  sales: "finance_sales", extras: "finance_sale_extras", ads: "finance_ads", expenses: "finance_expenses", receipts: "finance_receipts",
  filings: "finance_filings", files: "finance_files", config: "config", secrets: "secrets",
};
let ready = null;
export async function fin(name) {
  ready ||= Promise.all([
    companyCol(cols.sales).then((c) => c.createIndex({ at: -1 })),
    companyCol(cols.ads).then((c) => c.createIndex({ date: -1 })),
    companyCol(cols.expenses).then((c) => c.createIndex({ date: -1 })),
  ]).catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return companyCol(cols[name]);
}
export const resetFinance = () => (ready = null); // tests drop the databases

const text = (v, max = 200) => String(v ?? "").trim().slice(0, max);
export const appNames = () => Object.fromEntries(appIds().map((id) => [id, profileOf(id).name]));

// ── Setup ──────────────────────────────────────────────────────────────────
const BLANK = { legalName: "", gstin: "", home: "", registeredFrom: "", filing: "monthly", quarterlyFrom: "", done: {}, appleIndia: "apple", lutArn: "", lutUntil: "", ecoGoogle: "", ecoApple: "", apps: {}, rates: {}, adFinals: {} };
export async function readProfile() {
  const doc = await (await fin("config")).findOne({ _id: "finance" });
  const p = { ...BLANK, ...(doc?.values || {}) };
  // An app's own profile may say what its invoices already use (apps/<id>/app.json → "finance").
  const own = Object.fromEntries(appIds().map((id) => [id, profileOf(id).finance]).filter(([, f]) => f));
  return { ...p, apps: { ...own, ...p.apps } };
}
const saveValues = async (values) => {
  await (await fin("config")).updateOne({ _id: "finance" }, { $set: { ...Object.fromEntries(Object.entries(values).map(([k, v]) => [`values.${k}`, v])), updatedAt: new Date() } }, { upsert: true });
  return readProfile();
};
const gstin = (v, what) => {
  const s = text(v, 20).toUpperCase().replace(/\s/g, "");
  if (s && !validGstin(s)) throw new Error(`${what} isn't a valid GSTIN: check each character.`);
  return s;
};
export async function saveProfile(p) {
  const set = {};
  if ("legalName" in p) set.legalName = text(p.legalName, 120);
  if ("gstin" in p) {
    set.gstin = gstin(p.gstin, "Your GSTIN");
    set.home = set.gstin.slice(0, 2);
  }
  if ("filing" in p) set.filing = p.filing === "quarterly" ? "quarterly" : "monthly";
  if ("appleIndia" in p) set.appleIndia = ["me", "apple"].includes(p.appleIndia) ? p.appleIndia : "";
  if ("registeredFrom" in p) {
    if (p.registeredFrom && !isDay(p.registeredFrom)) throw new Error("The day your registration started must be a date.");
    set.registeredFrom = p.registeredFrom || "";
  }
  if ("quarterlyFrom" in p) {
    if (p.quarterlyFrom && (!isMonth(p.quarterlyFrom) || quarterOf(p.quarterlyFrom)[0] !== p.quarterlyFrom)) throw new Error("Quarterly filing starts in January, April, July or October.");
    set.quarterlyFrom = p.quarterlyFrom || "";
  }
  if (["bank", "play"].includes(p.tick?.id)) set[`done.${p.tick.id}`] = p.tick.on === true;
  if ("lutArn" in p) set.lutArn = text(p.lutArn, 40);
  if ("lutUntil" in p) {
    if (p.lutUntil && !isDay(p.lutUntil)) throw new Error("The LUT's last day must be a date.");
    set.lutUntil = p.lutUntil || "";
  }
  // A store's TCS registration number ends differently from a normal GSTIN, so only its shape is checked.
  for (const k of ["ecoGoogle", "ecoApple"]) {
    if (!(k in p)) continue;
    const s = text(p[k], 20).toUpperCase();
    if (s && !/^\d{2}[A-Z0-9]{13}$/.test(s)) throw new Error("A store's GSTIN has 15 characters.");
    set[k] = s;
  }
  for (const [id, a] of Object.entries(p.apps || {})) {
    if (!hasApp(id)) continue;
    const sac = text(a.sac, 8);
    const rate = Number(a.rate);
    if (sac && !/^99\d{2,4}$/.test(sac)) throw new Error("A service code (SAC) starts with 99 and has 4 to 6 digits.");
    if (!Number.isInteger(rate) || rate < 0 || rate > 40) throw new Error("The GST rate must be a whole number from 0 to 40.");
    set[`apps.${id}`] = { sac, rate, what: text(a.what, 60) || profileOf(id).name };
  }
  return Object.keys(set).length ? saveValues(set) : readProfile();
}
export async function saveRate({ month, currency, rate }) {
  if (!isMonth(month) || !/^[A-Z]{3}$/.test(currency || "")) throw new Error("Choose a month and a currency.");
  if (rate) convert(1, rate);
  return saveValues({ [`rates.${month}:${currency}`]: rate ? String(rate) : null });
}
/** The amount Google finalised for a month (dollars and cents) and the owner's export invoice number. */
export async function saveAdFinal({ month, network, amount, invoiceNo }) {
  if (!isMonth(month) || !["adsense", "admob"].includes(network)) throw new Error("Choose a month and AdSense or AdMob.");
  const value = { invoiceNo: text(invoiceNo, 40), ...(amount === "" || amount == null ? {} : { micros: toPaise(amount, "The final amount") * 10_000 }) };
  return saveValues({ [`adFinals.${month}:${network}`]: value });
}

// ── Sealed keys (Google sign-in, sales feeds) ──────────────────────────────
export async function readSecret(name) {
  const s = await (await fin("secrets")).findOne({ _id: `finance:${name}` });
  if (!s) return null;
  try {
    return JSON.parse(open(s.value));
  } catch {
    return null; // sealed with another STUDIO_SECRET_KEY: has to be entered again
  }
}
export async function saveSecret(name, value) {
  const c = await fin("secrets");
  if (value === null) await c.deleteOne({ _id: `finance:${name}` });
  else await c.updateOne({ _id: `finance:${name}` }, { $set: { value: seal(JSON.stringify(value)), updatedAt: new Date() } }, { upsert: true });
}

// ── Sales ──────────────────────────────────────────────────────────────────
const APPLE_COUNTRIES = { IND: "IN", USA: "US", GBR: "GB", ARE: "AE", SAU: "SA", QAT: "QA", KWT: "KW", OMN: "OM", BHR: "BH", AUS: "AU", CAN: "CA", SGP: "SG", MYS: "MY", DEU: "DE", FRA: "FR" };
const whole = (v, what) => {
  if (!Number.isSafeInteger(v) || v < 0) throw new Error(`${what} must be a whole number.`);
  return v;
};
/** One row of an app's sales feed as we keep it. Fields are picked one by one: whatever else a feed sends is dropped. */
export function cleanSale(app, r) {
  const at = new Date(r.at);
  const id = text(r.id, 80);
  if (!id || Number.isNaN(at.getTime())) throw new Error("A sale needs an id and a date.");
  if (!["web", "google", "apple"].includes(r.channel)) throw new Error(`Unknown sales channel ${text(r.channel, 20)}.`);
  const country = text(r.country, 3).toUpperCase();
  return {
    _id: `${app}:${r.channel}:${id}`,
    app,
    channel: r.channel,
    at,
    item: text(r.item, 100),
    amountMicros: r.amountMicros === null || r.amountMicros === undefined ? null : whole(r.amountMicros, "An amount"),
    currency: /^[A-Z]{3}$/.test(r.currency || "") ? r.currency : "",
    country: APPLE_COUNTRIES[country] || country,
    state: stateCode(r.state),
    reference: text(r.reference || id, 80),
    invoiceNo: text(r.invoiceNo, 40),
    gstRate: Number.isInteger(r.gstRate) ? r.gstRate : null,
    taxablePaise: Number.isSafeInteger(r.taxablePaise) ? r.taxablePaise : null,
    gstPaise: Number.isSafeInteger(r.gstPaise) ? r.gstPaise : null,
    refunds: (r.refunds || []).slice(0, 50).map((x) => ({ at: new Date(x.at), amountMicros: whole(x.amountMicros, "A refund"), reference: text(x.reference, 80) })),
    test: r.test === true,
  };
}
export async function putSales(rows) {
  if (!rows.length) return 0;
  const now = new Date();
  const r = await (await fin("sales")).bulkWrite(rows.map((s) => ({ replaceOne: { filter: { _id: s._id }, replacement: { ...s, syncedAt: now }, upsert: true } })), { ordered: false });
  return r.upsertedCount;
}
// What only the store's own report knows (buyer's state, Google's fee), kept apart so a sync can't wipe it.
export async function putExtras(rows) {
  if (!rows.length) return;
  await (await fin("extras")).bulkWrite(rows.map(({ _id, ...x }) => ({ updateOne: { filter: { _id }, update: { $set: x }, upsert: true } })), { ordered: false });
}
export async function setSaleState(id, state) {
  const code = stateCode(state);
  if (state && !code) throw new Error("Choose a state from the list.");
  if (!(await (await fin("sales")).findOne({ _id: id }))) throw new Error("Sale not found.");
  await putExtras([{ _id: id, state: code }]);
}
export async function listSales({ from, to } = {}) {
  const when = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
  const q = Object.keys(when).length ? { $or: [{ at: when }, { "refunds.at": when }] } : {};
  const rows = await (await fin("sales")).find(q).sort({ at: -1 }).toArray();
  const extra = new Map((await (await fin("extras")).find({ _id: { $in: rows.map((r) => r._id) } }).toArray()).map((x) => [x._id, x]));
  return rows.map(({ _id, syncedAt, ...s }) => {
    const x = extra.get(_id);
    return { id: _id, ...s, state: s.state || x?.state || null, feeMicros: x?.feeMicros ?? null };
  });
}

// ── Ads (one row per network, day and app or site) ─────────────────────────
export async function replaceAds(network, from, to, rows) {
  const c = await fin("ads");
  const keep = rows.map((r) => ({ _id: `${network}:${r.date}:${r.place}`, network, ...r }));
  if (keep.length) await c.bulkWrite(keep.map((r) => ({ replaceOne: { filter: { _id: r._id }, replacement: r, upsert: true } })), { ordered: false });
  // Days Google re-counted to nothing.
  await c.deleteMany({ network, date: { $gte: from, $lte: to }, _id: { $nin: keep.map((r) => r._id) } });
}
export const listAds = async ({ from, to }) => (await fin("ads")).find({ date: { $gte: from, $lte: to } }).sort({ date: -1 }).toArray();

// ── Expenses and payouts, typed in by the owner ────────────────────────────
const out = (d) => d && (({ _id, ...x }) => ({ id: String(_id), ...x }))(d);
const oid = (id) => {
  if (!/^[a-f0-9]{24}$/.test(String(id))) throw new Error("Entry not found.");
  return new ObjectId(String(id));
};
export async function cleanExpense(e) {
  const { home } = await readProfile();
  if (!isDay(e.date)) throw new Error("Choose the bill's date.");
  if (!text(e.vendor)) throw new Error("Who is the bill from?");
  if (!EXPENSE_KINDS[e.kind]) throw new Error("Choose the kind of bill.");
  if (e.app && !hasApp(e.app)) throw new Error("Choose an app from the list.");
  const taxable = toPaise(e.taxable, "The amount before GST");
  let tax = { igst: toPaise(e.igst, "IGST"), cgst: toPaise(e.cgst, "CGST"), sgst: toPaise(e.sgst, "SGST") };
  if (taxable <= 0 || Object.values(tax).some((n) => n < 0)) throw new Error("Amounts must be above zero.");
  const vendorGstin = gstin(e.vendorGstin, "The supplier's GSTIN");
  const typed = tax.igst + tax.cgst + tax.sgst > 0;
  if (e.kind === "none") tax = { igst: 0, cgst: 0, sgst: 0 };
  // Under reverse charge the bill shows no GST: 18% is worked out here unless typed in.
  else if (["import", "rcm"].includes(e.kind) && !typed) tax = splitTax(Math.round((taxable * 18) / 100), e.kind === "rcm" && vendorGstin ? vendorGstin.slice(0, 2) : "", home || "-");
  if (e.kind === "domestic" && !typed) throw new Error("Enter the GST on the bill, or choose “No GST on the bill”.");
  return { date: e.date, vendor: text(e.vendor, 100), vendorGstin, invoiceNo: text(e.invoiceNo, 40), what: text(e.what, 100), app: e.app || null, kind: e.kind, taxable, ...tax, claim: e.kind !== "none" && e.claim !== false, autoTax: ["import", "rcm"].includes(e.kind) && !typed };
}
export const PAYERS = { razorpay: "Razorpay", google_play: "Google Play", apple: "Apple", adsense: "AdSense", admob: "AdMob", other: "Other" };
export function cleanReceipt(r) {
  if (!isDay(r.date)) throw new Error("Choose the date the money arrived.");
  if (!PAYERS[r.from]) throw new Error("Choose who paid.");
  const inr = toPaise(r.inr, "The amount received");
  if (inr <= 0) throw new Error("Enter the rupees that reached your bank.");
  const money = { inr, foreign: toPaise(r.foreign, "The foreign amount"), fees: toPaise(r.fees, "Fees"), tds: toPaise(r.tds, "TDS"), tcs: toPaise(r.tcs, "TCS") };
  if (Object.values(money).some((n) => n < 0)) throw new Error("Amounts can't be below zero.");
  return { date: r.date, from: r.from, ...money, currency: /^[A-Z]{3}$/.test(r.currency || "") ? r.currency : "INR", reference: text(r.reference, 80), note: text(r.note, 200) };
}
const REGISTERS = { expenses: cleanExpense, receipts: cleanReceipt };
export async function saveEntry(register, input, id) {
  const doc = await REGISTERS[register](input);
  const c = await fin(register);
  if (!id) return out({ _id: (await c.insertOne({ ...doc, createdAt: new Date() })).insertedId, ...doc });
  const saved = await c.findOneAndUpdate({ _id: oid(id) }, { $set: { ...doc, updatedAt: new Date() } }, { returnDocument: "after" });
  if (!saved) throw new Error("Entry not found.");
  return out(saved);
}
export async function removeEntry(register, id) {
  const gone = await (await fin(register)).findOneAndDelete({ _id: oid(id) });
  if (gone?.file) await (await fin("files")).deleteOne({ _id: gone.file.id });
  return { deleted: !!gone };
}
export async function listEntries(register, { from, to }) {
  return (await (await fin(register)).find({ date: { $gte: from, $lte: to } }).sort({ date: -1, createdAt: -1 }).toArray()).map(out);
}

// Bills and certificates sit in the database, so the nightly backup has them too.
const KINDS = [["application/pdf", (b) => b.subarray(0, 5).toString() === "%PDF-"], ["image/png", (b) => b.readUInt32BE(0) === 0x89504e47], ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8]];
export async function attachFile(register, id, { name, buffer }) {
  if (buffer.length > 8 * 1048576) throw new Error("The file is over 8 MB.");
  const type = buffer.length > 8 && KINDS.find(([, is]) => is(buffer))?.[0];
  if (!type) throw new Error("Attach a PDF, PNG or JPEG.");
  const c = await fin(register);
  const entry = await c.findOne({ _id: oid(id) });
  if (!entry) throw new Error("Entry not found.");
  const files = await fin("files");
  const { insertedId } = await files.insertOne({ name: text(name, 120).replace(/[^\p{L}\p{N} ._()-]/gu, "_") || "bill", type, data: new Binary(buffer), at: new Date() });
  const file = { id: insertedId, name: text(name, 120), type };
  await c.updateOne({ _id: entry._id }, { $set: { file } });
  if (entry.file) await files.deleteOne({ _id: entry.file.id });
  return file;
}
export async function readFile(id) {
  const f = await (await fin("files")).findOne({ _id: oid(id) });
  if (!f) throw new Error("File not found.");
  return { name: f.name, type: f.type, buffer: Buffer.from(f.data.buffer) };
}

// ── What was filed ─────────────────────────────────────────────────────────
export const FORMS = ["GSTR-1", "GSTR-3B", "PMT-06"];
export async function markFiled({ period, form, filedOn, arn, figures, moved = null }) {
  if (!FORMS.includes(form) || !isDay(filedOn)) throw new Error("Choose the return and the day you filed it.");
  await (await fin("filings")).updateOne({ _id: `${period}:${form}` }, { $set: { period, form, filedOn, arn: text(arn, 40), figures, moved, at: new Date() } }, { upsert: true });
}
export const unmarkFiled = async (period, form) => (await fin("filings")).deleteOne({ _id: `${period}:${form}` });
export const listFilings = async () => (await fin("filings")).find({}).sort({ _id: -1 }).toArray();
