// Bing Webmaster Tools API with an API key (Settings → Search), no SDK. A second road into
// Bing next to IndexNow: URL submission for a verified site doesn't depend on the IndexNow
// key file, and it brings Bing's own search data (queries, clicks, crawl issues).
// JSON endpoint: answers {"d": …}; errors {"ErrorCode", "Message"}; dates "/Date(ms)/".
const BASE = "https://ssl.bing.com/webmaster/api.svc/json";

export async function bingCall(method, { apiKey, query = {}, body } = {}) {
  const url = `${BASE}/${method}?${new URLSearchParams({ ...query, apikey: apiKey })}`;
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json; charset=utf-8" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { Message: text.slice(0, 200) };
  }
  if (!res.ok || json.ErrorCode) {
    const why = String(json.Message || res.status).replace(/^ERROR!+\s*/, "");
    throw Object.assign(new Error(`Bing ${method}: ${why}`), { status: res.status, code: json.ErrorCode });
  }
  return json.d;
}

export const bingDate = (v) => {
  const ms = /\/Date\((-?\d+)/.exec(String(v || ""))?.[1];
  return ms ? new Date(Number(ms)) : null;
};

/** Weekly query rows → one row per query over [from, to], in the same shape as Google's. */
export function sumQueries(rows, from, to) {
  const by = new Map();
  for (const r of rows || []) {
    const d = bingDate(r.Date);
    if (d && (d < from || d > to)) continue;
    const q = by.get(r.Query) || { key: r.Query, clicks: 0, impressions: 0, posSum: 0 };
    q.clicks += r.Clicks || 0;
    q.impressions += r.Impressions || 0;
    q.posSum += (r.AvgImpressionPosition || 0) * (r.Impressions || 0);
    by.set(r.Query, q);
  }
  return [...by.values()]
    .map(({ posSum, ...q }) => ({ ...q, ctr: q.impressions ? Math.round((q.clicks / q.impressions) * 10000) / 100 : 0, position: q.impressions ? Math.round((posSum / q.impressions) * 10) / 10 : 0 }))
    .sort((a, b) => b.impressions - a.impressions);
}

// Bing's UrlWithCrawlIssues.CrawlIssues is a flags enum; the JSON gives its number.
const CRAWL_FLAGS = { 1: "HTTP 301", 2: "HTTP 302", 4: "HTTP 4xx", 8: "HTTP 5xx", 16: "blocked by robots.txt", 32: "contains malware", 64: "important URL blocked by robots.txt", 128: "DNS failure", 256: "timeout" };
export function crawlIssueText(n) {
  if (typeof n === "string") return n;
  const parts = Object.entries(CRAWL_FLAGS).filter(([bit]) => Number(n) & Number(bit)).map(([, t]) => t);
  return parts.join(", ") || `issue ${n}`;
}
