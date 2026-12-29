// Money and Indian tax dates. Every amount is whole paise (or millionths of a foreign currency),
// never a float. Months are India's: a sale at 00:30 on 1 April belongs to April.
const IST = 5.5 * 3600_000;

export const STATES = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana",
  "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", 10: "Bihar", 11: "Sikkim", 12: "Arunachal Pradesh", 13: "Nagaland",
  14: "Manipur", 15: "Mizoram", 16: "Tripura", 17: "Meghalaya", 18: "Assam", 19: "West Bengal", 20: "Jharkhand", 21: "Odisha",
  22: "Chhattisgarh", 23: "Madhya Pradesh", 24: "Gujarat", 26: "Dadra and Nagar Haveli and Daman and Diu", 27: "Maharashtra",
  29: "Karnataka", 30: "Goa", 31: "Lakshadweep", 32: "Kerala", 33: "Tamil Nadu", 34: "Puducherry", 35: "Andaman and Nicobar Islands",
  36: "Telangana", 37: "Andhra Pradesh", 38: "Ladakh",
};
const plain = (s) => String(s || "").toLowerCase().replace(/&/g, "and").replace(/\bthe\b/g, "").replace(/[^a-z]/g, "");
const ALIASES = { orissa: "21", pondicherry: "34", newdelhi: "07", nctofdelhi: "07", delhinct: "07", uttaranchal: "05", chattisgarh: "22", damananddiu: "26", dadraandnagarhaveli: "26", jammuandkashmir: "01", andamanandnicobar: "35", tamilnadu: "33" };
const byName = new Map(Object.entries(STATES).map(([c, n]) => [plain(n), c]));

/** A state's GST code from its code or name; null when it isn't one we know (never guessed). */
export function stateCode(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) return STATES[s.padStart(2, "0")] ? s.padStart(2, "0") : null;
  return byName.get(plain(s)) || ALIASES[plain(s)] || null;
}
export const stateName = (code) => STATES[code] || "";
/** "32-Kerala", the way the GST offline tool writes a place of supply. */
export const placeOfSupply = (code) => `${code}-${stateName(code)}`;

export const monthOf = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 7);
export const monthName = (month) => new Date(`${month}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const dayOf = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);
export const isMonth = (m) => /^20\d\d-(0[1-9]|1[0-2])$/.test(String(m || ""));
export const isDay = (d) => /^20\d\d-\d\d-\d\d$/.test(String(d || "")) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
export function addMonths(month, n) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
/** The moments an Indian month starts and ends (end not included). */
export const monthRange = (month) => ({ from: new Date(`${month}-01T00:00:00+05:30`), to: new Date(`${addMonths(month, 1)}-01T00:00:00+05:30`) });
export function financialYear(month) {
  const [y, m] = month.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}
/** The months of the Indian quarter this month is in (Apr-Jun, Jul-Sep, Oct-Dec, Jan-Mar). */
export function quarterOf(month) {
  const [y, m] = month.split("-").map(Number);
  const first = `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}`;
  return [first, addMonths(first, 1), addMonths(first, 2)];
}

export const microsToPaise = (micros) => Math.round(Number(micros || 0) / 10_000);
export const rupees = (paise) => (Number(paise || 0) / 100).toFixed(2);

/** What someone typed ("1,234.5") as paise; throws on anything that isn't money. */
export function toPaise(v, what = "The amount") {
  if (v === "" || v === null || v === undefined) return 0;
  const m = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(v).replace(/[₹,\s]/g, ""));
  if (!m) throw new Error(`${what} must be a number with at most two decimals, like 1234.50.`);
  return (m[1] ? -1 : 1) * (Number(m[2]) * 100 + Number((m[3] || "").padEnd(2, "0")));
}

/** GST inside a tax-inclusive price; the taxable part takes the rounding, so both add up to the price. */
export function insideGst(paise, rate) {
  const gst = Math.sign(paise) * Math.round((Math.abs(paise) * rate) / (100 + rate));
  return { taxable: paise - gst, gst };
}
/** Central + state tax inside the seller's own state, integrated tax anywhere else. */
export function splitTax(gst, place, home) {
  if (place !== home) return { igst: gst, cgst: 0, sgst: 0 };
  const cgst = Math.trunc(gst / 2);
  return { igst: 0, cgst, sgst: gst - cgst };
}
/** Millionths of a foreign currency in paise, at a typed rate such as "84.1250" rupees for one unit. */
export function convert(micros, rate) {
  const m = /^(\d{1,5})(?:\.(\d{1,6}))?$/.exec(String(rate));
  if (!m) throw new Error("The exchange rate must be a number like 84.1250.");
  const r = BigInt(m[1]) * 1_000_000n + BigInt((m[2] || "").padEnd(6, "0"));
  const n = BigInt(Math.round(Number(micros || 0))) * r * 100n;
  const d = 1_000_000_000_000n;
  return Number((n + (n >= 0n ? d / 2n : -d / 2n)) / d);
}
/** The check digit makes a mistyped GSTIN show up before it's on a return. */
export function validGstin(v) {
  const s = String(v || "").toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s) || !STATES[s.slice(0, 2)]) return false;
  const A = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const p = A.indexOf(s[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return A[(36 - (sum % 36)) % 36] === s[14];
}
