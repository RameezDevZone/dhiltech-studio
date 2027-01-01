// 📣 Ads: Google's answers → this app's figures, ad videos and their words, campaigns, and who can reach it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { ludo, star, start, stop, tmp } from "./setup.mjs";

const e = await import("../src/ads/earnings.mjs");
const p = await import("../src/ads/places.mjs");
const cr = await import("../src/ads/creatives.mjs");
const ca = await import("../src/ads/campaigns.mjs");
const { brand } = await import("../src/brand.mjs");
const { paths } = await import("../src/config.mjs");
const { col } = await import("../src/db.mjs");
const { saveSecret } = await import("../src/finance/store.mjs");
const { startServer } = await import("../src/server.mjs");

before(start);
after(stop);

const realFetch = globalThis.fetch;
const NOW = new Date("2027-01-01T06:00:00Z");
const compact = (d) => d.replaceAll("-", "");
const dv = (value, displayLabel) => ({ value, ...(displayLabel ? { displayLabel } : {}) });
const admobRow = (date, dims, [requests, matched, shown, clicks, earned]) => ({ row: {
  dimensionValues: { DATE: dv(compact(date)), ...dims },
  metricValues: { AD_REQUESTS: { integerValue: String(requests) }, MATCHED_REQUESTS: { integerValue: String(matched) }, IMPRESSIONS: { integerValue: String(shown) }, CLICKS: { integerValue: String(clicks) }, ESTIMATED_EARNINGS: { microsValue: String(earned) } },
} });

// Google, played by this test. `google.on[part of the address]` overrides one answer.
const google = { seen: [], on: {} };
function fakeGoogle(playId) {
  google.seen = [];
  google.on = {};
  const unit = (id, name, format) => ({ APP: dv("app-1", "Ours"), AD_UNIT: dv(id, name), FORMAT: dv(format), PLATFORM: dv("Android") });
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith("http://127.0.0.1")) return realFetch(input, init);
    const body = init?.body && typeof init.body === "string" ? JSON.parse(init.body) : null;
    google.seen.push({ url, body, method: init?.method });
    const reply = (json, status = 200) => new Response(JSON.stringify(json), { status });
    for (const [k, v] of Object.entries(google.on)) if (url.includes(k)) return reply(v.json ?? v, v.status || 200);
    if (url.includes("oauth2.googleapis.com/token")) return reply({ access_token: "t" });
    if (/admob.*\/accounts$/.test(url)) return reply({ account: [{ name: "accounts/pub-1", publisherId: "pub-1", currencyCode: "INR", reportingTimeZone: "Asia/Kolkata" }] });
    if (/admob.*\/apps\?/.test(url)) return reply({ apps: [
      { appId: "app-1", platform: "ANDROID", linkedAppInfo: { appStoreId: playId, displayName: "Ours" }, appApprovalState: "APPROVED" },
      { appId: "app-9", platform: "ANDROID", linkedAppInfo: { appStoreId: "com.other.app", displayName: "Other" }, appApprovalState: "ACTION_REQUIRED" },
      { appId: "app-8", platform: "IOS", manualAppInfo: { displayName: "Loose" } },
    ] });
    if (/admob.*\/adUnits\?/.test(url)) return reply({ adUnits: [{ adUnitId: "u-b", appId: "app-1", displayName: "Banner", adFormat: "BANNER" }, { adUnitId: "u-q", appId: "app-1", displayName: "Quiet", adFormat: "NATIVE" }, { adUnitId: "u-x", appId: "app-9", displayName: "Not ours" }] });
    if (url.includes("networkReport:generate")) {
      const dims = body.reportSpec.dimensions;
      const rows = dims.includes("COUNTRY")
        ? [admobRow("2026-12-30", { APP: dv("app-1"), COUNTRY: dv("IN", "India") }, [1000, 100, 90, 1, 500_000])]
        : [admobRow("2026-12-30", unit("u-b", "Banner", "banner"), [1000, 100, 80, 1, 200_000]), admobRow("2026-12-31", unit("u-r", "Video", "rewarded"), [200, 180, 20, 1, 300_000]), admobRow("2026-12-20", unit("u-b", "Banner", "banner"), [1000, 700, 600, 4, 1_000_000]), admobRow("2027-01-01", unit("u-b", "Banner", "banner"), [5, 5, 5, 0, 7000])];
      return reply([{ header: { localizationSettings: { currencyCode: "INR" } } }, ...rows, { footer: { matchingRowCount: "4" } }]);
    }
    if (/adsense.*\/accounts$/.test(url)) return reply({ accounts: [{ name: "accounts/pub-2", state: "READY", timeZone: { id: "Asia/Kolkata" } }] });
    if (url.endsWith("/sites")) return reply({ sites: [{ domain: "elsewhere.example", state: "READY" }] });
    if (url.endsWith("/payments")) return reply({ payments: [{ name: "accounts/pub-2/payments/unpaid", amount: "₹10.00" }, { name: "accounts/pub-2/payments/youtube-unpaid", amount: "₹99.00" }, { name: "accounts/pub-2/payments/2026-12-21", amount: "₹8,000.00", date: { year: 2026, month: 12, day: 21 } }] });
    if (url.endsWith("/alerts")) return reply({ alerts: [{ severity: "INFO", message: "Check <b>your</b> address" }] });
    if (url.endsWith("/policyIssues")) return reply({});
    throw new Error(`unexpected ${url}`);
  };
}

describe("ads: earnings", () => {
  before(async () => {
    await saveSecret("google-client", { id: "123-abc.apps.googleusercontent.com", secret: "s" });
    await saveSecret("google-token", { refresh: "r" });
  });
  after(() => (globalThis.fetch = realFetch));

  it("finds the app by its store page and its website, never by name", ludo(() => {
    assert.ok(brand.app.playId);
    const apps = e.ourApps([{ appId: "a", platform: "IOS", linkedAppInfo: { appStoreId: String(brand.app.appStoreId || "none") } }, { appId: "b", linkedAppInfo: { appStoreId: "com.someone.else", displayName: brand.name } }, { appId: "c", manualAppInfo: { displayName: brand.name } }]);
    assert.ok(apps.every((a) => a.id === "a"));
    assert.equal(e.isOurSite("www.game.example.com", "https://game.example.com/"), true);
    assert.equal(e.isOurSite("notgame.example.com", "game.example.com"), false);
    assert.equal(e.isOurSite("example.com", "game.example.com"), false); // the whole domain holds other apps too
    assert.equal(e.isOurSite("", ""), false);
  }));

  it("reads both, keeps this app's only, and compares with the days before", ludo(async () => {
    fakeGoogle(brand.app.playId);
    assert.equal((await e.earnings({ now: NOW })).admob.figures, null);
    await e.readEarnings({ now: NOW });
    const spec = google.seen.find((s) => s.body?.reportSpec).body.reportSpec;
    assert.deepEqual(spec.dimensionFilters, [{ dimension: "APP", matchesAny: { values: ["app-1"] } }]);
    assert.deepEqual(spec.dateRange.endDate, { year: 2027, month: 1, day: 1 });
    const r = await e.earnings({ days: 7, now: NOW });
    const t = r.admob.figures.total;
    assert.deepEqual([r.admob.figures.from, r.admob.figures.to], ["2026-12-25", "2026-12-31"]);
    assert.deepEqual([t.requests, t.matched, t.impressions, t.micros], [1200, 280, 100, 500_000]);
    assert.equal(t.matchRate, 280 / 1200);
    assert.equal(t.showRate, 100 / 280);
    assert.equal(t.ecpm, 5_000_000);
    assert.equal(r.admob.figures.before.micros, 1_000_000);
    assert.equal(r.admob.figures.today.micros, 7000);
    assert.equal(r.admob.figures.days.length, 7);
    assert.deepEqual(r.admob.figures.units.map((u) => u.name), ["Video", "Banner"]);
    assert.deepEqual(r.admob.figures.countries.map((c) => c.name), ["India"]);
    assert.deepEqual(r.admob.units.map((u) => u.name), ["Banner", "Quiet"]);
    assert.equal(r.admob.unlinked, 1);
    // AdSense: another website's account says nothing about this app, and no report is asked for.
    assert.equal(r.adsense.sites.length, 0);
    assert.ok(!google.seen.some((s) => s.url.includes("reports:generate")));
    assert.deepEqual(r.adsense.payments.map((x) => x.date), [null, "2026-12-21"]);
    assert.equal(r.adsense.alerts[0].text, "Check your address");
  }));

  it("says what is worth a look, with the reason", ludo(async () => {
    const { hints } = await e.earnings({ days: 7, now: NOW });
    const all = hints.map((h) => h.text).join("\n");
    assert.match(all, /Banner \(Android\): Google had an ad for 10%/);
    assert.match(all, /No requests at all from: Quiet/);
    assert.match(all, /50% below/);
    assert.doesNotMatch(all, /Video .*shown/); // a reward video waits for a tap
    assert.doesNotMatch(all, /Other/);
    assert.ok(hints.every((h) => h.why));
  }));

  it("reads only recent days the next time and keeps the older ones", ludo(async () => {
    fakeGoogle(brand.app.playId);
    await (await col("ads_days")).insertOne({ _id: "admob:2026-10-01", network: "admob", date: "2026-10-01", main: [], countries: [] });
    await e.readEarnings({ now: NOW });
    assert.deepEqual(google.seen.find((s) => s.body?.reportSpec).body.reportSpec.dateRange.startDate, { year: 2026, month: 11, day: 17 });
    const c = await col("ads_days");
    assert.equal(await c.countDocuments({ date: "2026-10-01" }), 1);
    assert.equal(await c.countDocuments({ network: "admob" }), 5);
  }));

  it("keeps the old figures when one network fails, and still reads the other", ludo(async () => {
    fakeGoogle(brand.app.playId);
    google.on["admob.googleapis.com"] = { status: 403, json: { error: { message: "AdMob API has not been used" } } };
    const site = new URL(brand.site.startsWith("http") ? brand.site : `https://${brand.site}`).hostname;
    google.on["/sites"] = { sites: [{ domain: site, state: "GETTING_READY" }] };
    google.on["reports:generate"] = { headers: ["DATE", "DOMAIN_NAME", "PLATFORM_TYPE_NAME", "ESTIMATED_EARNINGS", "PAGE_VIEWS", "AD_REQUESTS", "MATCHED_AD_REQUESTS", "IMPRESSIONS", "CLICKS"].map((name) => ({ name, ...(name === "ESTIMATED_EARNINGS" ? { currencyCode: "INR" } : {}) })), rows: [[site, "1.25"], ["other.example", "9.00"]].map(([d, v]) => ({ cells: ["2026-12-31", d, "Mobile", v, "40", "50", "45", "44", "2"].map((value) => ({ value })) })) };
    await e.readEarnings({ now: NOW });
    const r = await e.earnings({ days: 7, now: NOW });
    assert.match(r.admob.error, /has not been used/);
    assert.equal(r.admob.figures.total.micros, 500_000);
    assert.equal(r.adsense.figures.total.micros, 1_250_000); // the other website's 9.00 is left out
    assert.equal(r.adsense.figures.total.views, 40);
    assert.match(r.hints.map((h) => h.text).join(), /isn't approved yet/);
  }));

  it("keeps one app's figures out of another's", star(async () => assert.equal((await e.earnings({ now: NOW })).admob.figures, null)));
});

describe("ads: where a video and a text may run", () => {
  const fits = (shape, seconds, youtube = "") => p.placesFor({ shape, seconds, youtube }).filter((x) => x.ok).map((x) => x.id);
  it("knows the shapes", () => {
    assert.deepEqual([[1080, 1920], [1920, 1080], [1080, 1080], [1080, 1350], [1000, 1100]].map(([w, h]) => p.shapeOf(w, h)), ["9:16", "16:9", "1:1", "4:5", "other"]);
  });
  it("knows the lengths, with a little slack for the sound", () => {
    assert.deepEqual(fits("9:16", 15.05), ["google-app", "yt-nonskip", "yt-shorts", "meta-reels"]);
    assert.deepEqual(fits("1:1", 6), ["yt-bumper", "yt-nonskip", "meta-feed"]);
    assert.deepEqual(fits("16:9", 30), ["google-app"]);
    assert.deepEqual(fits("4:5", 20), ["meta-feed"]);
    assert.match(p.placesFor({ shape: "9:16", seconds: 15 })[0].todo, /YouTube/);
    assert.equal(p.placesFor({ shape: "9:16", seconds: 15, youtube: "https://youtu.be/abcdefghijk" })[0].todo, "");
  });
  it("counts characters and refuses gambling words in a game with game money", ludo(async () => {
    const check = async (field, text) => (await p.checkTexts({ texts: { [field]: [text] } })).map((x) => x.level);
    assert.deepEqual(await check("headlines", "Ludo with the whole family"), []);
    assert.deepEqual(await check("headlines", "x".repeat(31)), ["e"]);
    assert.ok((await check("primary", "Win gold every day")).includes("e"));
    assert.ok((await check("descriptions", "Earn cash with Ludo")).includes("e"));
    assert.deepEqual(await check("descriptions", "Move your coin home first"), []);
    assert.deepEqual(await check("headlines", "Roll the dice!"), ["w"]);
    assert.equal(p.length("മലയാളം"), 6);
    assert.throws(() => p.cleanTexts({ headlines: ["1", "2", "3", "4", "5", "6"] }), /5 headlines at most/);
  }));
  it("reads any usual YouTube link and refuses others", () => {
    for (const l of ["https://youtu.be/abcdefghijk", "youtube.com/watch?v=abcdefghijk&t=3", "https://www.youtube.com/shorts/abcdefghijk?feature=share"]) assert.equal(cr.youtubeLink(l), "https://youtu.be/abcdefghijk");
    assert.equal(cr.youtubeLink(" "), "");
    for (const l of ["https://youtube.com.evil.example/watch?v=abcdefghijk", "https://example.com/abcdefghijk", "javascript:alert(1)"]) assert.throws(() => cr.youtubeLink(l), /YouTube/);
  });
});

// Short real videos: the shape and the length come from ffprobe.
const folder = path.join(tmp, "ads-in");
const film = (name, size, seconds, colour = "red") => execFileSync(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=${colour}:s=${size}:r=5:d=${seconds}`, "-pix_fmt", "yuv420p", path.join(folder, name)]);
const manifest = (creatives) => writeFileSync(path.join(folder, "creatives.json"), JSON.stringify({ creatives }));
const NIGHT = { id: "family-night", name: "Family night", hook: "The family phone is a board game now", notes: "n", aiLabel: true, texts: { headlines: ["Ludo with the whole family"] }, files: [{ file: "a-9x16.mp4", shape: "9:16" }, { file: "a-1x1.mp4", shape: "9:16" }] };

describe("ads: videos", () => {
  before(() => {
    mkdirSync(folder, { recursive: true });
    film("a-9x16.mp4", "90x160", 12);
    film("a-1x1.mp4", "100x100", 5);
    manifest([NIGHT]);
  });
  const stored = () => readdirSync(path.join(paths.library, "ads", "family-night"));

  it("imports a folder, and again without doubling anything", ludo(async () => {
    const said = [];
    assert.deepEqual(await cr.importFolder(folder, { log: (l) => said.push(l) }), { creatives: 1, added: 2, same: 0 });
    assert.match(said.join("\n"), /a-1x1\.mp4 is 100×100 \(1:1\), not 9:16/);
    let [c] = await cr.listCreatives();
    const tall = c.files.find((f) => f.shape === "9:16");
    assert.deepEqual([tall.width, tall.height, tall.seconds, tall.sound], [90, 160, 12, false]);
    assert.equal(tall.places.find((x) => x.id === "google-app").ok, true);
    assert.equal((await (await col("assets")).findOne({ _id: tall.id })).source, "ad");
    // What the owner set by hand survives the next import, except what the file itself says.
    await cr.setYoutube(c.id, tall.id, "https://youtu.be/abcdefghijk");
    await cr.saveCreative({ id: c.id, status: "ready", texts: { primary: ["One phone, four players"] } });
    assert.deepEqual(await cr.importFolder(folder), { creatives: 1, added: 0, same: 2 });
    [c] = await cr.listCreatives();
    assert.deepEqual([c.status, c.files[1].youtube || c.files[0].youtube, c.texts.primary[0], c.texts.headlines[0]], ["ready", "https://youtu.be/abcdefghijk", "One phone, four players", "Ludo with the whole family"]);
    assert.equal(stored().length, 2);
  }));
  it("replaces a new cut, drops the old file and its YouTube link", ludo(async () => {
    film("a-9x16.mp4", "90x160", 14, "blue");
    assert.deepEqual(await cr.importFolder(folder), { creatives: 1, added: 1, same: 1 });
    const [c] = await cr.listCreatives();
    const tall = c.files.find((f) => f.shape === "9:16");
    assert.deepEqual([tall.seconds, tall.youtube, c.files.length, stored().length], [14, "", 2, 2]);
    assert.ok(existsSync(path.join(paths.library, tall.id)));
  }));
  it("refuses a folder that isn't right, before saving anything", ludo(async () => {
    for (const [list, re] of [[[{ ...NIGHT, id: "b", files: [{ file: "../x.mp4" }] }], /without folders/], [[{ ...NIGHT, id: "b", files: [{ file: "gone.mp4" }] }], /isn't in/], [[NIGHT, NIGHT], /twice/], [[{ id: "B x", name: "n" }], /small letters/], [[], /needs a list/]]) {
      manifest(list);
      await assert.rejects(cr.importFolder(folder), re);
    }
    writeFileSync(path.join(folder, "text.mp4"), "not a video");
    await assert.rejects(cr.addFile("family-night", { file: path.join(folder, "text.mp4"), filename: "text.mp4" }), /isn't a video/);
    await assert.rejects(cr.addFile("family-night", { file: path.join(folder, "text.mp4"), filename: "x.html" }), /MP4/);
    assert.equal((await cr.listCreatives()).length, 1);
  }));
  it("lets nothing be Ready with a wrong word or without a video", ludo(async () => {
    const c = await cr.saveCreative({ name: "Empty one" });
    await assert.rejects(cr.saveCreative({ id: c.id, status: "ready" }), /video file first/);
    await assert.rejects(cr.saveCreative({ id: "family-night", status: "running", texts: { headlines: ["Win cash now"] } }), /Fix its words/);
    assert.equal((await cr.saveCreative({ id: "family-night", texts: { headlines: ["Win cash now"] } })).status, "draft");
    await cr.deleteCreative(c.id);
  }));
  it("isn't seen by another app", star(async () => {
    assert.equal((await cr.listCreatives()).length, 0);
    await assert.rejects(cr.getCreative("family-night"), /not found/);
  }));
});

describe("ads: campaigns", () => {
  const base = { platform: "google", name: "India test", currency: "inr", countries: "in, ae", start: "2027-01-02", end: "2027-01-09", dailyBudget: "500", spent: "1,234.50", impressions: "10000", clicks: "200", installs: "50" };
  it("works out the sums, and a missing number is not zero", ludo(async () => {
    const c = await ca.saveCampaign({ ...base, creatives: ["family-night", "gone"] });
    assert.deepEqual([c.spent, c.perInstall, c.clickRate, c.countries, c.creatives], [123450, 2469, 0.02, ["IN", "AE"], ["family-night"]]);
    await ca.saveCampaign({ ...base, name: "New", spent: "100", impressions: "", clicks: "", installs: "" });
    await ca.saveCampaign({ ...base, name: "Gulf", currency: "AED", spent: "10" });
    const { totals, providers } = await ca.listCampaigns();
    const inr = totals.find((t) => t.currency === "INR");
    assert.equal(totals.length, 2);
    assert.deepEqual([inr.spent, inr.installs, inr.perInstall], [133450, 50, 2469]); // the one without installs doesn't make an install dearer
    assert.ok(providers.every((x) => x.connected === false && !("sync" in x)));
    const changed = await ca.saveCampaign({ ...base, installs: "100" }, c.id);
    assert.equal(changed.perInstall, 1234.5);
    assert.equal(changed.id, c.id);
  }));
  it("refuses what can't be right", ludo(async () => {
    for (const [x, re] of [[{ name: "" }, /name/], [{ platform: "tv" }, /where/], [{ currency: "rupee1" }, /three letters|currency/i], [{ countries: "India" }, /two letters/], [{ end: "2027-01-01" }, /before the first/], [{ installs: "1.5" }, /whole/], [{ clicks: "-1" }, /whole/], [{ spent: "abc" }, /./], [{ clicks: "20000" }, /more clicks/]]) await assert.rejects(ca.saveCampaign({ ...base, ...x }), re, JSON.stringify(x));
    await assert.rejects(ca.deleteCampaign("nope"), /not found/);
  }));
  it("loses only the link when an ad video is deleted", ludo(async () => {
    await cr.deleteCreative("family-night");
    const { campaigns } = await ca.listCampaigns();
    assert.ok(campaigns.length === 3 && campaigns.every((c) => !c.creatives.length));
    assert.equal(await (await col("assets")).countDocuments({ source: "ad" }), 0);
  }));
});

describe("ads: the Studio", () => {
  let base;
  let running;
  before(async () => {
    running = await startServer({ port: 0, log: () => {} });
    if (!running.server.listening) await new Promise((r) => running.server.once("listening", r));
    base = `http://127.0.0.1:${running.server.address().port}`;
  });
  after(() => running.stop());
  const H = { "X-Studio-App": "dhil-ludo", "X-Studio": "1" };
  const get = (u, headers = H) => realFetch(`${base}${u}`, { headers });
  const status = async (answer) => { // reads the answer to its end, or the connection keeps the test running
    const r = await answer;
    await r.arrayBuffer();
    return r.status;
  };

  it("sends, lists, and deletes a video", async () => {
    const c = await (await realFetch(`${base}/api/ads/creatives`, { method: "PUT", headers: H, body: JSON.stringify({ name: "Sent" }) })).json();
    const r = await realFetch(`${base}/api/ads/creatives/${c.id}/files`, { method: "POST", headers: { ...H, "X-Filename": "a.mp4" }, body: readFileSync(path.join(folder, "a-1x1.mp4")) });
    assert.equal(r.status, 201);
    const [f] = (await r.json()).files;
    const film = await get(`/library/dhil-ludo/${f.id}`);
    assert.equal(film.status, 200);
    assert.equal((await film.arrayBuffer()).byteLength, f.bytes);
    assert.equal((await (await get("/api/ads/creatives")).json()).creatives.length, 1);
    assert.equal(await status(realFetch(`${base}/api/ads/creatives/${c.id}`, { method: "DELETE", headers: H })), 200);
    assert.equal(await status(get(`/library/dhil-ludo/${f.id}`)), 404);
  });
  it("needs an app and the Studio's own page", async () => {
    assert.notEqual(await status(get("/api/ads/creatives", {})), 200);
    assert.equal(await status(realFetch(`${base}/api/ads/campaigns`, { method: "POST", headers: { "X-Studio-App": "dhil-ludo" }, body: "{}" })), 403);
    assert.equal(await status(get("/api/ads/nothing")), 404);
  });
  it("shows a game with game money its own rules, and links only to places that exist", async () => {
    const ludoList = await (await get("/api/ads/checklist")).json();
    const other = await (await get("/api/ads/checklist", { ...H, "X-Studio-App": "skillstar" })).json();
    assert.match(ludoList.sections[0].title, /game money/);
    assert.doesNotMatch(JSON.stringify(other.sections), /Gold|Cowr/);
    assert.match(ludoList.adSwitch, /^https:/);
    assert.equal(other.adSwitch, "");
    for (const k of [...ludoList.sections.flatMap((s) => s.items.flatMap((i) => i.links || [])), ...ludoList.consoles.flatMap((c) => c.links)]) assert.ok(ludoList.links[k], k);
    const src = readFileSync(new URL("../src/ads/earnings.mjs", import.meta.url), "utf8");
    for (const [, k] of src.matchAll(/"((?:admob|adsense)[A-Z]\w+)"\)/g)) assert.ok(ludoList.links[k], k);
  });
  it("brings the owner back to Ads after Google's sign-in, and only to an app that exists", async () => {
    const begin = (q) => realFetch(`${base}/oauth/google-ads/start${q}`, { redirect: "manual" });
    const back = async (r) => {
      const state = new URL(r.headers.get("location")).searchParams.get("state");
      return (await realFetch(`${base}/oauth/google-ads/callback?state=${state}&error=access_denied`, { redirect: "manual" })).headers.get("location");
    };
    assert.match(await back(await begin("?app=dhil-ludo")), /^\/\?app=dhil-ludo&tab=ads&msg=/);
    assert.match(await back(await begin("?app=//evil.example")), /^\/\?tab=finance&msg=/);
    assert.match(await back(await begin("")), /^\/\?tab=finance&msg=/);
  });
  it("is not in MCP and not given to an AI", () => {
    const root = new URL("../src/", import.meta.url);
    for (const f of readdirSync(root)) if (/mcp|^ai|llm|prompt/i.test(f) && f.endsWith(".mjs")) assert.doesNotMatch(readFileSync(new URL(f, root), "utf8"), /\.\/ads\//, f);
    for (const f of readdirSync(new URL("ads/", root))) assert.doesNotMatch(readFileSync(new URL(`ads/${f}`, root), "utf8"), /from "\.\.\/(ai|llm|mcp|openai|claude)/i, f);
  });
});
