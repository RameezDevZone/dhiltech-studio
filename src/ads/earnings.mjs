// What this app's ads brought in: AdMob for the app, AdSense for its website. Read with Finance's Google
// sign-in, read-only, when the owner clicks; kept in the app's own database, one document per network and
// day. Finance keeps its own figures for the whole company: nothing here changes them.
import { brand } from "../brand.mjs";
import { col } from "../db.mjs";
import { accessToken, call, googleStatus, micros, parts } from "../finance/googleAds.mjs";

const DAY = 86400_000;
export const RANGES = [7, 28, 90];
const KEEP = 2 * Math.max(...RANGES); // the longest range and the one before it
const REREAD = 45; // Google corrects recent days
const FIELDS = ["requests", "matched", "impressions", "clicks", "micros", "views"];
const count = (v) => Number(v || 0);
const plain = (html) => String(html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

/** A day in the ad account's own time zone: Google's days are that account's days. */
export function dayIn(date, timeZone) {
  const fmt = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  try {
    return fmt(timeZone || "UTC");
  } catch {
    return fmt("UTC");
  }
}
export const shift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

const hostOf = (v) => String(v || "").toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "").replace(/^www\./, "");
/** Is `domain` this app's website, or a part of it? AdSense may hold other apps' sites too. */
export const isOurSite = (domain, site = brand.site) => {
  const [d, s] = [hostOf(domain), hostOf(site)];
  return !!d && !!s && (d === s || d.endsWith(`.${s}`));
};
/** AdSense approves a whole domain (example.com) for the site on it (game.example.com). */
const covers = (domain, site = brand.site) => isOurSite(domain, site) || isOurSite(site, domain);

/** AdMob's apps that are this app: linked to its Google Play or App Store page. */
export function ourApps(apps, app = brand.app) {
  const ids = [app.playId, app.appStoreId].filter(Boolean).map(String);
  return (apps || []).filter((a) => ids.includes(String(a.linkedAppInfo?.appStoreId || ""))).map((a) => ({
    id: a.appId, platform: a.platform === "IOS" ? "iOS" : "Android", name: a.linkedAppInfo?.displayName || a.manualAppInfo?.displayName || a.appId, store: a.linkedAppInfo.appStoreId, approval: a.appApprovalState || "",
  }));
}

/** AdMob's streamed answer → one flat row per combination of `dims`. */
export function admobTable(answer, dims) {
  const list = Array.isArray(answer) ? answer : [answer];
  const rows = list.filter((p) => p.row).map(({ row }) => {
    const [d, m] = [row.dimensionValues || {}, row.metricValues || {}];
    const day = String(d.DATE?.value || "");
    return {
      date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
      ...Object.fromEntries(Object.entries(dims).map(([k, dim]) => [k, d[dim]?.value || ""])),
      ...Object.fromEntries(Object.entries(dims).map(([k, dim]) => [`${k}Name`, d[dim]?.displayLabel || d[dim]?.value || ""])),
      requests: count(m.AD_REQUESTS?.integerValue), matched: count(m.MATCHED_REQUESTS?.integerValue), impressions: count(m.IMPRESSIONS?.integerValue), clicks: count(m.CLICKS?.integerValue), micros: count(m.ESTIMATED_EARNINGS?.microsValue), views: 0,
    };
  });
  return { rows, currency: list.find((p) => p.header)?.header?.localizationSettings?.currencyCode || "", warnings: list.flatMap((p) => p.footer?.warnings || []).map((w) => plain(w.description)).filter(Boolean) };
}
/** AdSense's answer → the same rows. */
export function adsenseTable(report, dims) {
  const at = Object.fromEntries((report.headers || []).map((h, i) => [h.name, i]));
  const rows = (report.rows || []).map(({ cells }) => {
    const v = (k) => cells[at[k]]?.value;
    return {
      date: v("DATE"),
      ...Object.fromEntries(Object.entries(dims).flatMap(([k, dim]) => [[k, v(dim) || ""], [`${k}Name`, v(dim) || ""]])),
      requests: count(v("AD_REQUESTS")), matched: count(v("MATCHED_AD_REQUESTS")), impressions: count(v("IMPRESSIONS")), clicks: count(v("CLICKS")), micros: micros(v("ESTIMATED_EARNINGS")), views: count(v("PAGE_VIEWS")),
    };
  });
  return { rows, currency: report.headers?.find((h) => h.currencyCode)?.currencyCode || "", warnings: (report.warnings || []).map(plain) };
}

async function keepDays(network, from, to, tables) {
  const days = new Map();
  for (const [name, rows] of Object.entries(tables)) {
    for (const { date, ...r } of rows) {
      if (!days.has(date)) days.set(date, { _id: `${network}:${date}`, network, date, ...Object.fromEntries(Object.keys(tables).map((k) => [k, []])) });
      days.get(date)[name].push(r);
    }
  }
  const c = await col("ads_days");
  await c.deleteMany({ network, date: { $gte: from, $lte: to } });
  if (days.size) await c.insertMany([...days.values()]);
  await c.deleteMany({ network, date: { $lt: shift(to, -KEEP - 10) } });
  return days.size;
}

const stateOf = async () => (await (await col("ads_state")).findOne({ _id: "earnings" })) || {};
const saveState = async (values) => (await col("ads_state")).updateOne({ _id: "earnings" }, { $set: values }, { upsert: true });

const spanFor = (old, timeZone, now) => {
  const to = dayIn(now, timeZone);
  return { from: shift(to, old?.okAt ? -REREAD : -KEEP), to };
};

async function readAdmob(token, old, now) {
  const base = "https://admob.googleapis.com/v1";
  const account = (await call(token, `${base}/accounts`)).account?.[0];
  if (!account) throw new Error("This Google account has no AdMob account.");
  const list = async (kind) => {
    const all = [];
    for (let page = "", i = 0; i < 20; i += 1) {
      const r = await call(token, `${base}/${account.name}/${kind}?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      all.push(...(r[kind] || []));
      page = r.nextPageToken;
      if (!page) break;
    }
    return all;
  };
  const [all, units] = await Promise.all([list("apps"), list("adUnits")]);
  const apps = ourApps(all);
  const info = {
    account: { id: account.publisherId, currency: account.currencyCode || "", timeZone: account.reportingTimeZone || "" },
    apps, unlinked: all.filter((a) => !a.linkedAppInfo?.appStoreId).length,
    units: units.filter((u) => apps.some((a) => a.id === u.appId)).map((u) => ({ id: u.adUnitId, name: u.displayName, app: u.appId, format: u.adFormat })),
  };
  if (!apps.length) return { ...info, days: 0 };
  // An app that wasn't there at the last read needs its older days too.
  const known = apps.every((a) => (old?.apps || []).some((x) => x.id === a.id));
  const { from, to } = spanFor(known ? old : null, account.reportingTimeZone, now);
  const report = (dimensions) => call(token, `${base}/${account.name}/networkReport:generate`, { reportSpec: {
    dateRange: { startDate: parts(from), endDate: parts(to) }, dimensions, metrics: ["AD_REQUESTS", "MATCHED_REQUESTS", "IMPRESSIONS", "CLICKS", "ESTIMATED_EARNINGS"],
    dimensionFilters: [{ dimension: "APP", matchesAny: { values: apps.map((a) => a.id) } }],
  } });
  const [u, c] = await Promise.all([report(["DATE", "APP", "AD_UNIT", "FORMAT", "PLATFORM"]), report(["DATE", "APP", "COUNTRY"])]);
  const [main, countries] = [admobTable(u, { app: "APP", unit: "AD_UNIT", format: "FORMAT", platform: "PLATFORM" }), admobTable(c, { app: "APP", country: "COUNTRY" })];
  const days = await keepDays("admob", from, to, { main: main.rows, countries: countries.rows });
  return { ...info, currency: main.currency || account.currencyCode || "USD", warnings: main.warnings, days };
}

async function readAdsense(token, old, now) {
  const base = "https://adsense.googleapis.com/v2";
  const account = (await call(token, `${base}/accounts`)).accounts?.[0];
  if (!account) throw new Error("This Google account has no AdSense account.");
  const [sites, payments, alerts, policy] = await Promise.all([
    call(token, `${base}/${account.name}/sites`), call(token, `${base}/${account.name}/payments`), call(token, `${base}/${account.name}/alerts`), call(token, `${base}/${account.name}/policyIssues`).catch(() => ({})),
  ]);
  const ours = (sites.sites || []).filter((s) => covers(s.domain));
  const { from, to } = spanFor(ours.length && old?.sites?.length ? old : null, account.timeZone?.id, now);
  const report = (dimension) => {
    const q = new URLSearchParams({ dateRange: "CUSTOM", reportingTimeZone: "ACCOUNT_TIME_ZONE", limit: "50000" });
    for (const [k, d] of [["startDate", from], ["endDate", to]]) for (const [p, n] of Object.entries(parts(d))) q.set(`${k}.${p}`, String(n));
    for (const d of ["DATE", "DOMAIN_NAME", dimension]) q.append("dimensions", d);
    for (const m of ["ESTIMATED_EARNINGS", "PAGE_VIEWS", "AD_REQUESTS", "MATCHED_AD_REQUESTS", "IMPRESSIONS", "CLICKS"]) q.append("metrics", m);
    return call(token, `${base}/${account.name}/reports:generate?${q}`);
  };
  const info = {
    account: { id: account.name.split("/").pop(), state: account.state || "", timeZone: account.timeZone?.id || "" },
    sites: ours.map((s) => ({ domain: s.domain, state: s.state || "", autoAds: !!s.autoAdsEnabled })),
    // The AdSense account is the company's: its payments and alerts are about all sites together.
    payments: (payments.payments || []).filter((p) => !p.name.includes("youtube")).map((p) => ({ amount: p.amount, date: p.date?.year ? `${p.date.year}-${String(p.date.month).padStart(2, "0")}-${String(p.date.day).padStart(2, "0")}` : null })).sort((a, b) => (b.date || "9").localeCompare(a.date || "9")).slice(0, 6),
    alerts: (alerts.alerts || []).map((a) => ({ level: a.severity || "", text: plain(a.message) })),
    policy: (policy.policyIssues || []).filter((p) => covers(p.site)).map((p) => ({ site: p.site, action: p.action || "", topics: (p.policyTopics || []).map((t) => t.topic).filter(Boolean) })),
  };
  if (!ours.length) return { ...info, days: 0 };
  const [p, c] = await Promise.all([report("PLATFORM_TYPE_NAME"), report("COUNTRY_NAME")]);
  const own = (t) => t.rows.filter((r) => isOurSite(r.site));
  const [main, countries] = [adsenseTable(p, { site: "DOMAIN_NAME", platform: "PLATFORM_TYPE_NAME" }), adsenseTable(c, { site: "DOMAIN_NAME", country: "COUNTRY_NAME" })];
  const days = await keepDays("adsense", from, to, { main: own(main), countries: own(countries) });
  return { ...info, currency: main.currency || "USD", warnings: main.warnings, days };
}

/** Reads both networks. One that fails keeps what was read before and says why. */
export async function readEarnings({ log = () => {}, now = new Date() } = {}) {
  const before = await stateOf();
  const token = await accessToken();
  for (const [network, name, read] of [["admob", "AdMob", readAdmob], ["adsense", "AdSense", readAdsense]]) {
    const old = before[network];
    try {
      const got = await read(token, old, now);
      await saveState({ [network]: { ...got, at: now, okAt: got.days || got.apps?.length || got.sites?.length ? now : null, error: null } });
      log(`✓ ${name}: ${got.days ? `${got.days} day(s) with ads` : "nothing for this app"}`);
    } catch (e) {
      await saveState({ [network]: { ...old, at: now, error: e.message } });
      log(`✗ ${name}: ${e.message}`);
    }
  }
  return { ok: true };
}

// ── The figures ─────────────────────────────────────────────────────────────
const zero = () => Object.fromEntries(FIELDS.map((f) => [f, 0]));
const add = (a, r) => {
  for (const f of FIELDS) a[f] += r[f] || 0;
  return a;
};
const share = (a, b) => (b ? a / b : null);
/** Rates come from the sums, never from averaging Google's daily rates. */
export const rates = (t) => ({ ...t, matchRate: share(t.matched, t.requests), showRate: share(t.impressions, t.matched), clickRate: share(t.clicks, t.impressions), ecpm: t.impressions ? (t.micros / t.impressions) * 1000 : null });
const total = (rows) => rates(rows.reduce(add, zero()));
function grouped(now, before, key, name = `${key}Name`) {
  const m = new Map();
  for (const [slot, rows] of [["t", now], ["b", before]]) {
    for (const r of rows) {
      const k = r[key] || "?";
      if (!m.has(k)) m.set(k, { id: k, name: r[name] || k, platform: r.platformName || "", format: r.formatName || "", t: zero(), b: zero() });
      add(m.get(k)[slot], r);
    }
  }
  return [...m.values()].map(({ t, b, ...x }) => ({ ...x, ...rates(t), before: rates(b) })).sort((a, b) => b.micros - a.micros || b.requests - a.requests);
}

/** One network for the last `days` full days, next to as many days before them. */
export function summarize(docs, { days, today }) {
  const [to, from] = [shift(today, -1), shift(today, -days)];
  const [beforeTo, beforeFrom] = [shift(from, -1), shift(from, -days)];
  const rows = (name, a, b) => docs.filter((d) => d.date >= a && d.date <= b).flatMap((d) => (d[name] || []).map((r) => ({ ...r, date: d.date })));
  const [now, before] = [rows("main", from, to), rows("main", beforeFrom, beforeTo)];
  const byDay = Object.fromEntries(Array.from({ length: days }, (_, i) => [shift(from, i), zero()]));
  for (const r of now) add(byDay[r.date], r);
  return {
    from, to, total: total(now), before: total(before), today: total(rows("main", today, today)),
    days: Object.entries(byDay).map(([date, t]) => ({ date, ...rates(t) })),
    units: grouped(now, before, "unit"), formats: grouped(now, before, "format"), platforms: grouped(now, before, "platform"), countries: grouped(rows("countries", from, to), rows("countries", beforeFrom, beforeTo), "country"),
  };
}

const pc = (v) => `${Math.round(v * 100)}%`;
const unitsText = (n, one, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
/**
 * "Worth a look": fixed rules, each with its reason, so the owner can judge. No AI, no benchmark claimed.
 * Small numbers say nothing, so every rule about a rate needs a minimum.
 */
export function worthALook({ admob, adsense, a, s, days, app = brand.app }) {
  const out = [];
  const note = (level, text, why, link) => out.push({ level, text, why, ...(link ? { link } : {}) });
  if (admob && !admob.error && admob.at) {
    for (const [id, platform, store] of [[app.playId, "Android", "Google Play"], [app.appStoreId, "iOS", "App Store"]]) {
      if (id && !admob.apps.some((x) => x.platform === platform)) note("w", `AdMob has no ${platform} app linked to this app's ${store} page.`, `Its ads can't be found here, and AdMob limits ads in an app that isn't linked.${admob.unlinked ? ` The account has ${unitsText(admob.unlinked, "app")} without a store link.` : ""} No ads on ${platform}? Then ignore this.`, "admobApps");
    }
    for (const x of admob.apps) {
      if (x.approval === "ACTION_REQUIRED") note("e", `AdMob wants something done before it approves ${x.name} (${x.platform}).`, "Until then it shows few ads or none.", "admobApps");
      if (x.approval === "IN_REVIEW") note("w", `AdMob is still reviewing ${x.name} (${x.platform}).`, "Ads are limited until the review is over. Nothing to do but wait.", "admobApps");
    }
  }
  if (a) {
    for (const p of a.platforms) if (p.requests >= 100 && !p.impressions) note("w", `${p.name}: ${unitsText(p.requests, "request")}, no ad shown.`, "Normal while that version is only with testers. In a public app, check its approval and app-ads.txt.", "admobApps");
    const quiet = new Set(a.platforms.filter((p) => !p.impressions).map((p) => p.name));
    for (const u of a.units) {
      if (quiet.has(u.platform)) continue; // said once, for the platform
      const name = `${u.name} (${u.platform})`;
      if (!u.requests && u.before.requests >= 100) note("e", `${name}: no requests in these ${days} days, ${unitsText(u.before.requests, "request")} before.`, "The app stopped asking for this ad. Was it switched off, or did an update break it?");
      else if (u.requests >= 100 && u.matchRate < 0.5) note("w", `${name}: Google had an ad for ${pc(u.matchRate)} of the requests.`, "Common in a new app. Otherwise look at blocked categories, the rating limit and a price floor.", "admobBlocking");
      // A reward video waits for the player's tap, so many are loaded and never shown.
      if (u.matched >= 100 && u.showRate < 0.3 && !/reward/i.test(`${u.format} ${u.id}`)) note("w", `${name}: only ${pc(u.showRate)} of the ads that arrived were shown.`, "The app loads ads it doesn't show. A very low share can make Google send fewer.");
      if (u.impressions >= 100 && u.clickRate > 0.1) note("e", `${name}: ${pc(u.clickRate)} of the ads shown were clicked.`, "That's high enough to look like accidental taps, which AdMob punishes. Is a button too close to the ad?", "admobPolicy");
    }
    if (admob?.units?.length) {
      const silent = admob.units.filter((u) => !a.units.some((x) => x.id === u.id));
      if (silent.length) note("w", `No requests at all from: ${silent.map((u) => u.name).join(", ")}.`, "These ad units exist in AdMob, but the app didn't ask for them in this or the previous period.", "admobApps");
    }
    if (a.before.impressions >= 500 && a.total.micros < a.before.micros * 0.7) note("w", `AdMob is ${pc(1 - a.total.micros / a.before.micros)} below the ${days} days before.`, a.total.impressions < a.before.impressions * 0.8 ? "Fewer ads were shown: fewer players, or ads switched off." : "About as many ads were shown, but each brought less. Prices also fall by themselves, for example in January.");
  }
  if (adsense && !adsense.error) {
    for (const x of adsense.sites || []) {
      if (x.state === "NEEDS_ATTENTION") note("e", `AdSense: ${x.domain} needs attention.`, "No ads are shown until it's fixed.", "adsenseSites");
      if (x.state === "REQUIRES_REVIEW" || x.state === "GETTING_READY") note("w", `AdSense: ${x.domain} isn't approved yet.`, x.state === "REQUIRES_REVIEW" ? "Ask for the review on the Sites page." : "Google is reviewing it. This can take days or weeks.", "adsenseSites");
    }
    for (const p of adsense.policy || []) note("e", `AdSense: a policy problem on ${p.site}.`, [p.topics.join(", "), { WARNED: "A warning: ads still run, until the date Google gives.", AD_SERVED_WITH_CLICK_CONFIRMATION: "Every click has to be confirmed first.", AD_SERVING_RESTRICTED: "Ads are limited there.", AD_SERVING_DISABLED: "No ads are shown there.", AD_PERSONALIZATION_RESTRICTED: "No personalised ads there." }[p.action]].filter(Boolean).join(". "), "adsensePolicy");
    if (s && s.total.impressions >= 100 && s.total.clickRate > 0.1) note("e", `AdSense: ${pc(s.total.clickRate)} of the ads shown were clicked.`, "That's high enough to look like accidental clicks, which Google punishes.", "adsensePolicy");
  }
  return out.sort((x, y) => (x.level === y.level ? 0 : x.level === "e" ? -1 : 1));
}

/** Everything the Earnings page shows. Reads the database only. */
export async function earnings({ days = 28, now = new Date() } = {}) {
  const range = RANGES.includes(Number(days)) ? Number(days) : 28;
  const [google, state, docs] = await Promise.all([googleStatus(), stateOf(), (await col("ads_days")).find({}).sort({ date: 1 }).toArray()]);
  const view = (network) => {
    const x = state[network];
    if (!x) return { info: null, figures: null };
    const mine = docs.filter((d) => d.network === network);
    return { info: x, figures: mine.length ? summarize(mine, { days: range, today: dayIn(now, x.account?.timeZone) }) : null };
  };
  const [m, s] = [view("admob"), view("adsense")];
  return {
    days: range, ranges: RANGES, site: brand.site, google: { connected: google.connected, client: !!google.client },
    admob: { ...m.info, figures: m.figures }, adsense: { ...s.info, figures: s.figures },
    hints: worthALook({ admob: m.info, adsense: s.info, a: m.figures, s: s.figures, days: range }),
  };
}
