// Reads each app's sales. Every app offers the same small feed (docs/finance.md):
//   GET <sales.url>?from=…&to=…   Authorization: Bearer <token>   →   { sales: [...] }
// so a new app joins with an address and a token in its Settings, and no code here.
import { settings } from "../config.mjs";
import { appIds, profileOf } from "../registry.mjs";
import { refreshSettings } from "../settingsStore.mjs";
import { runInApp } from "../tenant.mjs";
import { syncGoogle } from "./googleAds.mjs";
import { cleanSale, fin, putSales } from "./store.mjs";

const DAY = 86400_000;
const EVERY = 20 * 3600_000;
const REREAD = 120 * DAY; // refunds change older sales

// The content API's token opens the feed too, but only when the feed is part of that same API.
function feed() {
  const url = String(settings.sales?.url || "").trim();
  const api = String(settings.skillstar?.api || "").replace(/\/+$/, "");
  const same = api && url.startsWith(`${api}/`);
  return { url, token: String(settings.sales?.token || (same && settings.skillstar?.token) || "").trim() };
}
export async function feeds() {
  const out = [];
  for (const id of appIds()) {
    const f = await runInApp(id, async () => (await refreshSettings({ maxAgeMs: 5000 }), feed()));
    out.push({ app: id, name: profileOf(id).name, url: f.url, ready: !!(f.url && f.token) });
  }
  return out;
}

async function readFeed(app, from, to) {
  const { url, token } = feed();
  const u = new URL(url);
  if (u.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(u.hostname)) throw new Error("The sales feed's address must start with https://.");
  u.searchParams.set("from", from.toISOString());
  u.searchParams.set("to", to.toISOString());
  // No redirects: the token must only ever reach the address the owner typed.
  const res = await fetch(u, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(45_000) });
  if (res.status === 401) throw new Error("it refused the token (Settings → Sales)");
  if (res.status === 404) throw new Error("it has no sales feed yet");
  if (!res.ok) throw new Error(`it answered ${res.status}`);
  const { sales } = await res.json();
  if (!Array.isArray(sales)) throw new Error("its answer has no list of sales");
  return sales.map((s) => cleanSale(app, s));
}

const stateId = "finance-sync";
export const syncState = async () => (await (await fin("config")).findOne({ _id: stateId })) || { sources: {} };
const note = async (source, value) => (await fin("config")).updateOne({ _id: stateId }, { $set: { [`sources.${source}`]: value } }, { upsert: true });

let running = null;
export const financeRunning = () => !!running;
/** Reads everything that's connected. One source's failure never stops another's. */
export function syncFinance({ log = () => {} } = {}) {
  running ||= (async () => {
    const now = new Date();
    const before = await syncState();
    const step = async (source, fn) => {
      const old = before.sources?.[source] || {};
      try {
        const message = await fn(old);
        await note(source, { okAt: now, at: now, message, error: null });
        log(`✓ ${source}: ${message}`);
      } catch (e) {
        await note(source, { ...old, at: now, error: e.message });
        log(`✗ ${source}: ${e.message}`);
      }
    };
    for (const f of await feeds()) {
      if (!f.ready) continue;
      await step(f.app, async (old) => {
        // The first time from the start of the last financial year, then the last four months.
        const from = old.okAt ? new Date(new Date(old.okAt).getTime() - REREAD) : new Date(Date.UTC(now.getUTCFullYear() - 1, 2, 31, 18, 30));
        const rows = await runInApp(f.app, () => readFeed(f.app, from, now));
        const added = await putSales(rows);
        return `${rows.length} sale(s) read, ${added} new`;
      });
    }
    await syncGoogle({ step, now });
    await (await fin("config")).updateOne({ _id: stateId }, { $set: { at: now } }, { upsert: true });
    return syncState();
  })().finally(() => (running = null));
  return running;
}
/** Once a day while the Studio is on. It never wakes the host: opening the page reads what's missing. */
export async function financeDue() {
  const s = await syncState();
  return !running && (!s.at || Date.now() - new Date(s.at).getTime() > EVERY);
}
