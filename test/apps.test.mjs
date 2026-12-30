// One Studio, many apps: each app's data, settings, brand, rules and files stay its own.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { COMPANY_DB, getDb, inApp, ludo, star, start, stop, tmp } from "./setup.mjs";

const { brand } = await import("../src/brand.mjs");
const { settings, paths } = await import("../src/config.mjs");
const { currentAppId } = await import("../src/tenant.mjs");
const queue = await import("../src/queue.mjs");
const store = await import("../src/settingsStore.mjs");
const { checkCopy } = await import("../src/rules.mjs");
const { composeCaption } = await import("../src/captions.mjs");
const apps = await import("../src/apps.mjs");
const { planWeek } = await import("../src/planner.mjs");
const { planStatus } = await import("../src/planStore.mjs");
const { startServer } = await import("../src/server.mjs");

before(start);
after(stop);

describe("feedback from any app", () => {
  it("is read beside the sales feed, with the same token, and never from another address", async () => {
    const { feedbackFeed, feedbackOverview, setFeedbackDone } = await import("../src/feedback.mjs");
    const seen = [];
    let status = 200;
    const srv = createServer((req, res) => {
      seen.push([req.url, req.headers.authorization]);
      if (status === 302) return res.writeHead(302, { Location: "/elsewhere" }).end();
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ app: "dhil-ludo", items: [
        { id: "f1", kind: "suggestion", message: "A board with trains", platform: "android", appVersion: "1.2.0", at: "2026-12-30T06:00:00Z", playerId: "p1", name: "A Player" },
        { id: "f2", kind: "problem", message: "No sound", platform: "ios", appVersion: "1.2.0", at: "2026-12-29T06:00:00Z" }] }));
    });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    const ludoDo = (fn) => inApp("dhil-ludo", async () => { await store.refreshSettings(); return fn(); });
    try {
      const off = await ludoDo(() => feedbackOverview());
      assert.equal(off.connected, false);
      assert.doesNotMatch(off.help, /SkillStar/);
      await inApp("dhil-ludo", () => store.saveSettings({ "sales.url": `${base}/api/v1/studio/finance/sales`, "sales.token": "feed-token" }));
      const all = await ludoDo(() => feedbackOverview({ filter: "all" }));
      assert.deepEqual(seen, [["/api/v1/studio/feedback", "Bearer feed-token"]]);
      assert.deepEqual(all.items.map((i) => [i.id, i.kind]), [["f1", "suggestion"], ["f2", "problem"]]);
      assert.equal(all.survey, null);
      assert.ok(!JSON.stringify(all).includes("A Player") && !JSON.stringify(all).includes("playerId"));
      await ludoDo(() => setFeedbackDone("f1", true));
      assert.deepEqual((await ludoDo(() => feedbackOverview())).items.map((i) => i.id), ["f2"]);
      for (const [code, say] of [[401, /refused the token/], [404, /no feedback feed yet/], [500, /500/]]) { status = code; await assert.rejects(ludoDo(() => feedbackOverview()), say); }
      status = 302; seen.length = 0;
      await assert.rejects(ludoDo(() => feedbackOverview()));
      assert.equal(seen.length, 1, "a redirect is not followed");
      await inApp("dhil-ludo", () => store.saveSettings({ "feedback.url": "http://example.com/feedback" }));
      await assert.rejects(ludoDo(() => feedbackOverview()), /https/);
      await inApp("dhil-ludo", () => store.saveSettings({ "feedback.url": "", "sales.url": "https://example.com/sales" }));
      assert.equal(await ludoDo(() => feedbackFeed().url), "", "nothing is guessed from another kind of address");
    } finally {
      await inApp("dhil-ludo", () => store.saveSettings({ "sales.url": "", "sales.token": "", "feedback.url": "" }));
      srv.close();
    }
  });
});

describe("each app is its own", () => {
  it("refuses to run without an app", () => {
    assert.throws(() => brand.name);
    assert.throws(() => currentAppId());
  });
  it("keeps brand, folders and databases apart, also at the same time", async () => {
    const seen = await Promise.all(["skillstar", "dhil-ludo"].map((id) => inApp(id, async () => {
      await new Promise((r) => setTimeout(r, 5));
      return { name: brand.name, lib: path.relative(tmp, paths.library), db: (await getDb()).databaseName };
    })));
    assert.deepEqual(seen, [
      { name: "SkillStar", lib: "skillstar", db: `${COMPANY_DB}_skillstar` },
      { name: "DHIL Ludo", lib: "dhil-ludo", db: `${COMPANY_DB}_dhil_ludo` },
    ]);
  });
  it("never shows one app's posts in another", async () => {
    const p = await inApp("dhil-ludo", () => queue.createPost({ title: "Only Ludo" }));
    assert.equal((await inApp("skillstar", () => queue.listPosts())).length, 0);
    await assert.rejects(inApp("skillstar", () => queue.getPost(p.id)));
  });
  it("shares AI keys across apps but never social accounts", async () => {
    await inApp("skillstar", () => store.saveSettings({ "ai.anthropic.key": "sk-shared", "meta.appId": "111" }));
    await inApp("dhil-ludo", () => store.refreshSettings());
    assert.equal(await inApp("dhil-ludo", async () => settings.ai.anthropic.apiKey), "sk-shared");
    assert.ok(!(await inApp("dhil-ludo", async () => settings.meta.appId)));
    await inApp("skillstar", () => store.saveSettings({ "ai.anthropic.key": "", "meta.appId": "" }));
    await inApp("dhil-ludo", () => store.refreshSettings());
  });
});

describe("DHIL Ludo's rules", () => {
  const errors = async (text, extra) => (await checkCopy({ texts: [text], ...extra })).errors.map((e) => e.rule);
  it("passes honest words", ludo(async () => assert.deepEqual(await errors("One more game, together. Play Ludo offline with the family on one phone."), [])));
  it("blocks real-money words", ludo(async () => {
    for (const t of ["Win money playing Ludo", "Earn cash every day", "Withdraw your winnings"]) assert.ok((await errors(t)).length, t);
  }));
  it("allows saying Gold has no cash value", ludo(async () => assert.deepEqual(await errors("Win 5,000 Gold. Gold and Cowries are game money with no cash value."), [])));
  it("blocks competitors and other apps' links", ludo(async () => {
    assert.ok((await errors("Better than Ludo King")).includes("competitor"));
    assert.ok((await errors("https://play.google.com/store/apps/details?id=com.other.app")).includes("link"));
    assert.deepEqual(await errors("https://play.google.com/store/apps/details?id=com.dhiltech.ludo"), []);
  }));
  it("doesn't use SkillStar's rules, and SkillStar doesn't use Ludo's", async () => {
    assert.ok(!(await inApp("skillstar", () => errors("Ludo King"))).includes("competitor"));
    assert.ok((await inApp("skillstar", () => errors("Better than ALLEN"))).includes("competitor"));
  });
});

describe("captions", () => {
  const post = { id: "p-1", title: "Cup", captions: { default: { en: "Win 5,000 Gold this weekend." } }, hashtags: ["LudoCup"], platforms: ["instagram", "x"] };
  it("adds Ludo's own links and the no-cash line, nothing of SkillStar's", ludo(async () => {
    const c = composeCaption(post, "facebook");
    assert.match(c, /no cash value/);
    assert.match(c, /com\.dhiltech\.ludo/);
    assert.doesNotMatch(c, /skillstar/i);
  }));
  it("fits X with the link and the line kept", ludo(async () => {
    const { xLength } = await import("../src/rules.mjs");
    const c = composeCaption({ ...post, captions: { default: { en: `Win 5,000 Gold. ${"A long story about the game. ".repeat(20)}` } } }, "x");
    assert.ok(xLength(c) <= 280, String(xLength(c)));
    assert.match(c, /no cash value/);
    assert.match(c, /https:\/\//);
  }));
  it("says when a creator was paid, and stays inside Instagram's 5 tags", ludo(async () => {
    const c = composeCaption({ ...post, disclosure: "paid", hashtags: ["a1", "b1", "c1", "d1", "e1"] }, "instagram");
    assert.match(c, /#ad/);
    assert.ok((await checkCopy({ texts: [c], platform: "instagram" })).ok);
  }));
});

describe("a week from the profile", () => {
  it("plans Ludo's own slots once", ludo(async () => {
    const r = await planWeek({ start: "2030-01-07" });
    assert.equal(r.created.length, 4);
    assert.ok(r.created.every((p) => !/SkillStar|\bparents?\b|exam|\{topic\}/i.test(`${p.title} ${p.brief}`)), JSON.stringify(r.created));
    assert.equal((await planWeek({ start: "2030-01-07" })).created.length, 0);
    const other = await planWeek({ start: "2030-01-14" });
    assert.notEqual(other.created[0].title, r.created[0].title);
  }));
  it("gives Ludo its own plan page and checklist", ludo(async () => {
    const { plan, checklist } = await planStatus();
    assert.ok(plan.generic);
    assert.doesNotMatch(JSON.stringify({ plan, checklist }), /SkillStar|Olympiad/i);
  }));
});

describe("a new app", () => {
  it("works with only a name, and rejects unsafe input", async () => {
    await assert.rejects(apps.createApp({ name: "123" }));
    await assert.rejects(apps.createApp({ name: "Bad", colors: { primary: "red;}" } }));
    await assert.rejects(apps.createApp({ name: "Bad", settings: {} }));
    const p = await apps.createApp({ name: "Trip Buddy", description: "Plans weekend trips.", facts: ["Works offline."], colors: { primary: "#0F766E", accent: "#F59E0B" } });
    assert.equal(p.id, "trip-buddy");
    await assert.rejects(apps.createApp({ name: "Trip Buddy" }));
    await inApp("trip-buddy", async () => {
      const { boot } = await import("../src/boot.mjs");
      await boot();
      assert.equal((await planWeek({ start: "2030-01-07" })).created.length, 3);
      const { renderPoster } = await import("../src/poster.mjs");
      const r = await renderPoster({ template: "tip", data: { headline: "Pack light", bullets: ["One bag", "One jacket"] } });
      assert.equal(r.files[0].missingImages.length, 0);
      assert.ok(existsSync(path.join(paths.library, r.files[0].id)));
    });
  });
  it("only takes real pictures as a logo", async () => {
    await assert.rejects(async () => apps.saveBrandImage("trip-buddy", "logo", Buffer.from("<svg onload=alert(1)>"), "image/png"));
    await assert.rejects(async () => apps.saveBrandImage("trip-buddy", "../x", Buffer.alloc(10), "image/png"));
  });
});

describe("the server", () => {
  let base;
  let running;
  before(async () => {
    running = await startServer({ port: 0, log: () => {} });
    if (!running.server.listening) await new Promise((r) => running.server.once("listening", r));
    base = `http://127.0.0.1:${running.server.address().port}`;
  });
  after(() => running.stop());
  const get = (p, h = {}) => fetch(`${base}/api${p}`, { headers: h });
  it("needs an app for an app's data, and never guesses one", async () => {
    assert.equal((await get("/posts")).status, 400);
    assert.equal((await get("/posts", { "X-Studio-App": "nope" })).status, 400);
    assert.equal((await get("/posts", { "X-Studio-App": "dhil-ludo" })).status, 200);
  });
  it("shows every app in the overview", async () => {
    const o = await (await get("/overview")).json();
    assert.deepEqual(o.apps.slice(0, 2).map((a) => a.id), ["skillstar", "dhil-ludo"]);
    assert.ok(o.apps.every((a) => !a.error), JSON.stringify(o.apps.map((a) => a.error)));
  });
  it("answers every new tab for both apps", async () => {
    for (const id of ["skillstar", "dhil-ludo"]) for (const p of ["/profile", "/phone", "/posters", "/ugc", "/aso", "/seo", "/plan", "/state", "/settings", "/results", "/comments", "/reviews", "/search"]) {
      const r = await get(p, { "X-Studio-App": id });
      assert.equal(r.status, 200, `${id} ${p}: ${await r.text()}`);
    }
  });
  it("needs the X-Studio header to change anything", async () => {
    const r = await fetch(`${base}/api/apps`, { method: "POST", body: JSON.stringify({ name: "Evil" }) });
    assert.equal(r.status, 403);
  });
  it("wakes the host for the next app's post even when another app has one long overdue", async () => {
    const soon = new Date(Date.now() + 2 * 3600e3).toISOString();
    const mk = (id, date) => inApp(id, async () => { const p = await queue.createPost({ title: "Wake", date, assets: [{ id: "renders/x.png", format: "square" }] }); await (await getDb()).collection("posts").updateOne({ _id: p.id }, { $set: { status: "approved" } }); return p.id; });
    const [old, next] = [await mk("skillstar", new Date(Date.now() - 5 * 86400e3).toISOString()), await mk("dhil-ludo", soon)];
    const r = await (await fetch(`${base}/internal/idle`)).json();
    await inApp("skillstar", () => queue.deletePost(old));
    await inApp("dhil-ludo", () => queue.deletePost(next));
    assert.ok(Date.parse(r.nextWakeAt) > Date.now(), r.nextWakeAt);
    assert.ok(Date.parse(r.nextWakeAt) <= Date.parse(soon), r.nextWakeAt);
  });
  it("shares a moved-in app's AI keys once, and never overwrites the company's", async () => {
    const { seal } = await import("../src/secretbox.mjs");
    await inApp("skillstar", async () => (await getDb()).collection("secrets").insertOne({ _id: "setting:ai.gemini.key", value: seal("old-gemini") }));
    assert.deepEqual(await inApp("skillstar", () => store.shareSettings()), ["ai.gemini.key"]);
    await inApp("dhil-ludo", async () => { await store.refreshSettings(); assert.equal(settings.ai.gemini.apiKey, "old-gemini"); });
    assert.deepEqual(await inApp("skillstar", () => store.shareSettings()), []);
    await inApp("skillstar", () => store.saveSettings({ "ai.gemini.key": null }));
  });
  it("takes over a Facebook Page token handed over in the environment, once, and keeps it sealed", async () => {
    const { importPageToken } = await import("../src/publish/meta.mjs");
    const real = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async (u) => { calls += 1; return new Response(JSON.stringify(/debug_token/.test(u) ? { data: { scopes: ["pages_manage_posts"] } } : { id: "1", name: "Ludo Page", instagram_business_account: { id: "2", username: "ludo" } })); };
    try {
      await inApp("dhil-ludo", async () => {
        assert.equal(await importPageToken({ pageId: "", pageToken: "" }), null);
        assert.deepEqual(await importPageToken({ pageId: "1", pageToken: "PAGE-TOKEN-1" }), { page: "Ludo Page", instagram: "@ludo" });
        assert.equal(await importPageToken({ pageId: "1", pageToken: "OTHER" }), null, "never replaces a connection");
        assert.equal(calls, 2);
        assert.doesNotMatch(JSON.stringify(await (await getDb()).collection("secrets").find().toArray()), /PAGE-TOKEN/);
        await store.saveTokens({ meta: null });
      });
    } finally {
      globalThis.fetch = real;
    }
  });
  it("keeps files inside their app's folder", async () => {
    for (const p of ["/library/dhil-ludo/..%2Fskillstar%2Fx.png", "/library/nope/x.png", "/library/dhil-ludo/%2e%2e/%2e%2e/package.json"]) assert.ok([403, 404].includes((await fetch(base + p)).status), p);
  });
  it("serves app icons and art as pictures only", async () => {
    const icon = await get("/apps/dhil-ludo/icon");
    assert.match(icon.headers.get("content-type"), /^image\//);
    const art = await get("/art/palace?app=dhil-ludo");
    assert.equal(art.headers.get("content-type"), "image/webp");
    assert.equal((await get("/art/..%2Fapp?app=dhil-ludo")).status, 404);
  });
});
