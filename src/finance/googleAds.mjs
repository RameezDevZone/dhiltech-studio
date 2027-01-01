// AdSense and AdMob, read-only. Both APIs work only with a person's own Google sign-in (no service
// account), so the owner connects once and the refresh token is kept sealed.
// The APIs can't change payment details, tax details or bank accounts: those stay in Google's pages.
import { bootstrap } from "../config.mjs";
import { readSecret, replaceAds, saveSecret } from "./store.mjs";

const SCOPES = ["https://www.googleapis.com/auth/adsense.readonly", "https://www.googleapis.com/auth/admob.readonly", "https://www.googleapis.com/auth/admob.report"];
const DAY = 86400_000;
export const adsRedirectUri = () => `${bootstrap.publicUrl}/oauth/google-ads/callback`;

export async function googleStatus() {
  const [client, token] = await Promise.all([readSecret("google-client"), readSecret("google-token")]);
  return { client: client ? `…${client.id.slice(-28)}` : "", connected: !!token, since: token?.at || null, scopes: token?.scope || "", redirectUri: adsRedirectUri() };
}
export async function saveClient({ id, secret }) {
  const clean = String(id || "").trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clean)) throw new Error("The client id ends with .apps.googleusercontent.com.");
  if (!String(secret || "").trim()) throw new Error("Paste the client secret too.");
  await saveSecret("google-client", { id: clean, secret: String(secret).trim() });
  await saveSecret("google-token", null);
}
const clientOrThrow = async () => {
  const c = await readSecret("google-client");
  if (!c) throw new Error("Add the Google client id and secret first (Finance → Setup).");
  return c;
};
export async function adsAuthUrl({ state, challenge }) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id: (await clientOrThrow()).id, redirect_uri: adsRedirectUri(), response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
  return url.toString();
}
async function tokenCall(params) {
  const c = await clientOrThrow();
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...params }), signal: AbortSignal.timeout(20_000) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google sign-in failed (${json.error_description || json.error || res.status}). Connect Google again in Finance → Setup.`);
  return json;
}
export async function finishAds({ code, verifier }) {
  const t = await tokenCall({ code, redirect_uri: adsRedirectUri(), grant_type: "authorization_code", code_verifier: verifier });
  if (!t.refresh_token) throw new Error("Google didn't give a lasting sign-in. Try Connect again.");
  await saveSecret("google-token", { refresh: t.refresh_token, scope: t.scope || "", at: new Date().toISOString() });
}
export async function disconnectAds() {
  const t = await readSecret("google-token");
  if (t) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.refresh }), signal: AbortSignal.timeout(15_000) }).catch(() => {});
  await saveSecret("google-token", null);
}
// call, accessToken and parts are 📣 Ads' too (src/ads/earnings.mjs): one sign-in, read-only, for both.
export async function call(token, url, body) {
  const res = await fetch(url, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(40_000) });
  const json = await res.json().catch(() => ({}));
  const err = (Array.isArray(json) ? json[0] : json)?.error;
  if (!res.ok || err) throw new Error(err?.message || `Google answered ${res.status}`);
  return json;
}
export async function accessToken() {
  const t = await readSecret("google-token");
  if (!t) throw new Error("Google isn't connected.");
  return (await tokenCall({ refresh_token: t.refresh, grant_type: "refresh_token" })).access_token;
}

// "12.34" → millionths, by digits.
export function micros(v) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v ?? "0").trim());
  return m ? (m[1] ? -1 : 1) * (Number(m[2]) * 1e6 + Number((m[3] || "").slice(0, 6).padEnd(6, "0"))) : 0;
}
const count = (v) => Number(v || 0);
export function adsenseRows(report, currency) {
  const at = Object.fromEntries((report.headers || []).map((h, i) => [h.name, i]));
  const cur = report.headers?.find((h) => h.currencyCode)?.currencyCode || currency;
  return (report.rows || []).map(({ cells }) => {
    const v = (k) => cells[at[k]]?.value;
    return { date: v("DATE"), place: v("DOMAIN_NAME") || "website", name: v("DOMAIN_NAME") || "Website", micros: micros(v("ESTIMATED_EARNINGS")), currency: cur, impressions: count(v("IMPRESSIONS")), clicks: count(v("CLICKS")), views: count(v("PAGE_VIEWS")), requests: count(v("AD_REQUESTS")) };
  });
}
export function admobRows(answer, currency) {
  const parts = Array.isArray(answer) ? answer : [answer];
  const cur = parts.find((p) => p.header)?.header?.localizationSettings?.currencyCode || currency;
  return parts.filter((p) => p.row).map(({ row }) => {
    const d = row.dimensionValues || {};
    const m = row.metricValues || {};
    const day = String(d.DATE?.value || "");
    return { date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`, place: d.APP?.value || "app", name: d.APP?.displayLabel || "App", micros: Number(m.ESTIMATED_EARNINGS?.microsValue || 0), currency: cur, impressions: count(m.IMPRESSIONS?.integerValue), clicks: count(m.CLICKS?.integerValue), requests: count(m.AD_REQUESTS?.integerValue), views: 0 };
  });
}

const iso = (d) => new Date(d).toISOString().slice(0, 10);
export const parts = (d) => ({ year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)), day: Number(d.slice(8, 10)) });

export async function syncGoogle({ step, now = new Date() }) {
  if (!(await readSecret("google-token"))) return;
  const { fin } = await import("./store.mjs");
  const keep = async (id, value) => (await fin("config")).updateOne({ _id: `finance-${id}` }, { $set: { ...value, at: now } }, { upsert: true });
  let token;
  const auth = async () => (token ||= await accessToken());
  // Google corrects a month until it's paid: re-read about 100 days, a year the first time.
  const span = (old) => ({ from: iso(now.getTime() - (old.okAt ? 100 : 400) * DAY), to: iso(now) });
  await step("adsense", async (old) => {
    const t = await auth();
    const base = "https://adsense.googleapis.com/v2";
    const account = (await call(t, `${base}/accounts`)).accounts?.[0];
    if (!account) throw new Error("This Google account has no AdSense account.");
    const { from, to } = span(old);
    const q = new URLSearchParams({ dateRange: "CUSTOM", reportingTimeZone: "ACCOUNT_TIME_ZONE", limit: "50000" });
    for (const [k, d] of [["startDate", from], ["endDate", to]]) for (const [p, n] of Object.entries(parts(d))) q.set(`${k}.${p}`, String(n));
    for (const d of ["DATE", "DOMAIN_NAME"]) q.append("dimensions", d);
    for (const m of ["ESTIMATED_EARNINGS", "PAGE_VIEWS", "AD_REQUESTS", "IMPRESSIONS", "CLICKS"]) q.append("metrics", m);
    const [report, sites, payments, alerts, policy] = await Promise.all([
      call(t, `${base}/${account.name}/reports:generate?${q}`), call(t, `${base}/${account.name}/sites`), call(t, `${base}/${account.name}/payments`), call(t, `${base}/${account.name}/alerts`), call(t, `${base}/${account.name}/policyIssues`).catch(() => ({})),
    ]);
    const rows = adsenseRows(report, "USD");
    await replaceAds("adsense", from, to, rows);
    await keep("adsense", {
      account: { id: account.name.split("/").pop(), name: account.displayName || "", state: account.state || "", timeZone: account.timeZone?.id || "" },
      sites: (sites.sites || []).map((s) => ({ domain: s.domain, state: s.state, autoAds: !!s.autoAdsEnabled })),
      payments: (payments.payments || []).map((p) => ({ id: p.name.split("/").pop(), amount: p.amount, date: p.date ? `${p.date.year}-${String(p.date.month).padStart(2, "0")}-${String(p.date.day).padStart(2, "0")}` : null })),
      alerts: (alerts.alerts || []).map((a) => ({ level: a.severity, text: a.message })),
      policy: (policy.policyIssues || []).map((p) => ({ site: p.site, action: p.action })),
    });
    return `${rows.length} day row(s)`;
  });
  await step("admob", async (old) => {
    const t = await auth();
    const base = "https://admob.googleapis.com/v1";
    const account = (await call(t, `${base}/accounts`)).account?.[0];
    if (!account) throw new Error("This Google account has no AdMob account.");
    const { from, to } = span(old);
    const [report, apps, units] = await Promise.all([
      call(t, `${base}/${account.name}/networkReport:generate`, { reportSpec: { dateRange: { startDate: parts(from), endDate: parts(to) }, dimensions: ["DATE", "APP"], metrics: ["ESTIMATED_EARNINGS", "AD_REQUESTS", "IMPRESSIONS", "CLICKS"] } }),
      call(t, `${base}/${account.name}/apps`), call(t, `${base}/${account.name}/adUnits`),
    ]);
    const rows = admobRows(report, account.currencyCode || "USD");
    await replaceAds("admob", from, to, rows);
    await keep("admob", {
      account: { id: account.publisherId, currency: account.currencyCode, timeZone: account.reportingTimeZone },
      apps: (apps.apps || []).map((a) => ({ id: a.appId, platform: a.platform, name: a.linkedAppInfo?.displayName || a.manualAppInfo?.displayName || a.appId, store: a.linkedAppInfo?.appStoreId || "", approval: a.appApprovalState || "" })),
      units: (units.adUnits || []).map((u) => ({ name: u.displayName, app: u.appId, format: u.adFormat })),
    });
    return `${rows.length} day row(s)`;
  });
}
