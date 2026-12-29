// Google Play's monthly earnings report (Play Console → Download reports → Financial). It knows what
// our own server can't: the buyer's state and Google's fee. It only adds to sales the apps reported.
import { decode, parseCsv, unzip } from "./files.mjs";
import { micros } from "./googleAds.mjs";
import { stateCode } from "./money.mjs";
import { fin, putExtras } from "./store.mjs";

const number = (v) => micros(String(v || "").replace(/,/g, ""));
export function readEarnings(buffer) {
  const files = buffer.subarray(0, 2).toString() === "PK" ? unzip(buffer).filter((f) => /\.csv$/i.test(f.name)).map((f) => f.data) : [buffer];
  const rows = files.flatMap((b) => parseCsv(decode(b)));
  if (!rows.length || !("Transaction Type" in rows[0]) || !("Description" in rows[0])) throw new Error("This isn't Google Play's earnings report (Play Console → Download reports → Financial → Earnings reports).");
  const orders = new Map();
  for (const r of rows) {
    const id = r.Description;
    if (!/^GPA\.[\d-]+/.test(id)) continue;
    const o = orders.get(id) || orders.set(id, { state: null, feeMicros: 0, currency: r["Merchant Currency"] || "" }).get(id);
    if (r["Buyer Country"] === "IN") o.state ||= stateCode(r["Buyer State"]);
    if (/^Google fee/i.test(r["Transaction Type"])) o.feeMicros -= number(r["Amount (Merchant Currency)"]);
  }
  return orders;
}
export async function importEarnings(buffer) {
  const orders = readEarnings(buffer);
  const sales = await (await fin("sales")).find({ channel: "google", reference: { $in: [...orders.keys()] } }, { projection: { reference: 1 } }).toArray();
  await putExtras(sales.map((s) => ({ _id: s._id, feeMicros: orders.get(s.reference).feeMicros, ...(orders.get(s.reference).state ? { state: orders.get(s.reference).state } : {}) })));
  return { orders: orders.size, matched: sales.length, withState: sales.filter((s) => orders.get(s.reference).state).length };
}
