// SkillStar's behaviour in the shared Studio (the suite it had as its own app).
// npm test needs the Studio's MongoDB (docker compose up -d mongo). Always uses
// its own databases (<name>_test…, dropped before and after), whatever MONGO_URL says, and a temp library. No other network: the catalog URL points
// nowhere, so exam checks fall back to the website's own exam list.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const tmp = mkdtempSync(path.join(os.tmpdir(), "studio-test-"));
// TEST_SHARD lets parts of the suite run side by side, each in its own databases.
const lib = path.join(tmp, "skillstar"); // each app has its own library folder
const COMPANY_DB = `dhiltech_studio_test${process.env.TEST_SHARD || ""}`;
const TEST_DB = `${COMPANY_DB}_skillstar`;
process.env.STUDIO_LIBRARY = tmp;
process.env.SKILLSTAR_STUDIO_CATALOG_URL = "http://127.0.0.1:9/none";
const testUrl = new URL(process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27028/");
testUrl.pathname = `/${COMPANY_DB}`;
process.env.MONGO_URL = testUrl.toString();
process.env.STUDIO_SECRET_KEY = "test-secret-key";
// Keep .env values out of the test database.
for (const k of Object.keys(process.env)) if (/^(STUDIO_CAPTURE|META_|YOUTUBE_|LINKEDIN_|OPENAI_|GOOGLE_TTS|TTS_|ANTHROPIC_|GEMINI_)/.test(k)) delete process.env[k];

const { setDefaultApp } = await import("../src/tenant.mjs");
setDefaultApp("skillstar");
const { getDb, getCompanyDb, closeDb } = await import("../src/db.mjs");
let dbReady = true;
try {
  const db = await getDb();
  assert.equal(db.databaseName, TEST_DB, "tests must never touch the real database");
  await db.dropDatabase();
  await (await getCompanyDb()).dropDatabase();
} catch (err) {
  // The deploy pipeline sets STUDIO_TEST_REQUIRE_DB: there, skipping every test would pass a broken build.
  if (process.env.STUDIO_TEST_REQUIRE_DB) throw err;
  dbReady = false;
  console.warn(`\n⚠ MongoDB not reachable, skipping tests: ${err.message}\n`);
}

const { boot } = await import("../src/boot.mjs");
const { checkCopy } = await import("../src/rules.mjs");
const { composeCaption, composeYouTube } = await import("../src/captions.mjs");
const { littleText } = await import("../src/publish/linkedin.mjs");
const queue = await import("../src/queue.mjs");
const store = await import("../src/settingsStore.mjs");
const { settings } = await import("../src/config.mjs");

const t = (name, fn) => it(name, { skip: !dbReady }, fn);

before(async () => {
  if (dbReady) await boot();
});
after(async () => {
  if (dbReady) await (await getDb()).dropDatabase();
  if (dbReady) await (await getCompanyDb()).dropDatabase();
  await closeDb();
  rmSync(tmp, { recursive: true, force: true });
});

describe("check_copy", () => {
  t("passes honest copy", async () => {
    const r = await checkCopy({ texts: ["Bite-size topics and mock tests marked instantly. Join free at skillstar.in."] });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
  });
  t("blocks urgency, promises, competitors and outside links (English)", async () => {
    const rules = (await checkCopy({ texts: ["Hurry, limited time! Guaranteed top rank. Better than ALLEN. See example.com"] })).errors.map((e) => e.rule);
    for (const want of ["urgency", "results", "competitor", "link"]) assert.ok(rules.includes(want), `${want} missing in ${rules}`);
  });
  it("allows our own Google Play and App Store listings but no other app's", async () => {
    const apple = await checkCopy({ texts: ["Get the app: https://apps.apple.com/in/app/skillstar-the-exam-mentor/id6826316458?ct=facebook_p-1"] });
    assert.ok(!apple.errors.some((e) => e.rule === "link"), JSON.stringify(apple.errors));
    const otherApple = await checkCopy({ texts: ["https://apps.apple.com/us/app/other-app/id111"] });
    assert.ok(otherApple.errors.some((e) => e.rule === "link"));
    const ours = await checkCopy({ texts: ["Get the app: https://play.google.com/store/apps/details?id=in.skillstar.app"] });
    assert.ok(!ours.errors.some((e) => e.rule === "link"));
    const other = await checkCopy({ texts: ["https://play.google.com/store/apps/details?id=com.other.app"] });
    assert.ok(other.errors.some((e) => e.rule === "link"));
    const lookalike = await checkCopy({ texts: ["https://play.google.com/store/apps/details?id=in.skillstar.app.fake"] });
    assert.ok(lookalike.errors.some((e) => e.rule === "link"));
    assert.ok(!(await checkCopy({ texts: ["Now on the App Store too"] })).warnings.some((w) => w.rule === "app-store"));
    assert.ok(!(await checkCopy({ texts: ["Get the SkillStar app on Google Play"] })).warnings.some((w) => w.rule === "app-store"));
  });
  t("blocks urgency and promises in Malayalam", async () => {
    const rules = (await checkCopy({ texts: ["പരിമിത സമയം മാത്രം! റാങ്ക് ഉറപ്പ്!"] })).errors.map((e) => e.rule);
    assert.ok(rules.includes("urgency-ml") && rules.includes("results-ml"), String(rules));
  });
  t("refuses credits in rupees and 'everything free'", async () => {
    const rules = (await checkCopy({ texts: ["Everything is free! 1 credit = ₹1"] })).errors.map((e) => e.rule);
    assert.ok(rules.includes("free") && rules.includes("credit-rupees"), String(rules));
  });
  t("needs an AI disclosure for AI presenters and forbids AI testimonials", async () => {
    const rules = (await checkCopy({ texts: ["My son scored full marks thanks to this app"], aiPresenter: true })).errors.map((e) => e.rule);
    assert.ok(rules.includes("ai-disclosure") && rules.includes("testimonial"), String(rules));
  });
  t("asks for the not-affiliated line when an exam is named", async () => {
    assert.ok((await checkCopy({ texts: ["Practice for NMMS with SkillStar"] })).warnings.some((w) => w.rule === "exam-disclaimer"));
    const r2 = await checkCopy({ texts: ["Practice for NMMS with SkillStar. SkillStar is independent and not affiliated with the organisers."] });
    assert.ok(!r2.warnings.some((w) => w.rule === "exam-disclaimer"));
  });
  t("doesn't treat the not-affiliated line as an official claim", async () => {
    const r = await checkCopy({ texts: ["SkillStar is independent and not affiliated with or endorsed by the exam organisers."] });
    assert.ok(!r.errors.some((e) => e.rule === "official"), JSON.stringify(r.errors));
    assert.ok((await checkCopy({ texts: ["Officially endorsed by SOF"] })).errors.some((e) => e.rule === "official"));
  });
  t("enforces platform limits", async () => {
    assert.ok((await checkCopy({ texts: ["x".repeat(2300)], platform: "instagram" })).errors.some((e) => e.rule === "length"));
  });
});

describe("brand spelling", () => {
  t("Baba is ബബ in Malayalam, never ബാബ", async () => {
    assert.ok((await checkCopy({ texts: ["ബാബയോടൊപ്പം പഠിക്കാം"] })).errors.some((e) => e.rule === "baba-ml"));
    assert.ok(!(await checkCopy({ texts: ["ബബയോടൊപ്പം പഠിക്കാം"] })).errors.some((e) => e.rule === "baba-ml"));
  });
});

describe("captions", () => {
  const post = { id: "p-1", captionLang: "both", captions: { default: { en: "Hello parents", ml: "നമസ്കാരം" } }, hashtags: ["SkillStar", "#Exam Prep", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j"], examNamed: "MSAT", aiPresenter: true, kind: "video", title: "Meet Baba" };
  it("puts Malayalam first, adds disclaimer + AI line + link in bio on Instagram", () => {
    const text = composeCaption(post, "instagram");
    assert.ok(text.indexOf("നമസ്കാരം") < text.indexOf("Hello parents"));
    assert.match(text, /not affiliated/);
    assert.match(text, /AI-generated presenter/);
    assert.match(text, /Link in bio: skillstar\.in/);
    assert.ok((text.match(/#/g) || []).length <= 10);
    assert.match(text, /#ExamPrep/);
  });
  it("links a post's own page when it has one", () => {
    const text = composeCaption({ id: "p-1", captions: { default: { en: "IMO Class 5" } }, linkPath: "/exam-prep/imo/class-5", platforms: ["facebook"] }, "facebook");
    assert.match(text, /skillstar\.in\/exam-prep\/imo\/class-5\?utm_source=facebook/);
  });
  it("adds a UTM link elsewhere and caps hashtags per platform", () => {
    const text = composeCaption(post, "facebook");
    assert.match(text, /utm_source=facebook&utm_medium=social&utm_campaign=p-1/);
    assert.equal((text.match(/#/g) || []).length, 3);
  });
  it("links the Android app on Google Play with an install referrer, and passes the copy check", async () => {
    const text = composeCaption(post, "facebook");
    assert.match(text, /Get the Android app: https:\/\/play\.google\.com\/store\/apps\/details\?id=in\.skillstar\.app&referrer=utm_source%3Dfacebook%26utm_medium%3Dsocial%26utm_campaign%3Dp-1/);
    const r = await checkCopy({ texts: [composeCaption({ id: "p-2", captions: { default: { en: "Bite-size topics for every class." } } }, "whatsapp")], platform: "whatsapp" });
    assert.ok(!r.errors.some((e) => e.rule === "link"), JSON.stringify(r.errors));
  });
  it("links the iPhone app on the App Store with a campaign token", () => {
    const text = composeCaption(post, "facebook");
    assert.match(text, /Get the iPhone app: https:\/\/apps\.apple\.com\/in\/app\/skillstar-the-exam-mentor\/id6826316458\?ct=facebook_p-1/);
  });
  it("asks Instagram readers to search both stores (captions there can't hold links)", () => {
    const text = composeCaption(post, "instagram");
    assert.match(text, /search "SkillStar: The Exam Mentor" on Google Play/);
    assert.match(text, /search "SkillStar: The Exam Mentor" on the App Store/);
    assert.doesNotMatch(text, /play\.google\.com|apps\.apple\.com/);
  });
  it("shortens the post's words, never the links, when a caption is too long", () => {
    const text = composeCaption({ id: "p-3", captions: { default: { en: "Practice every day. ".repeat(60) } } }, "whatsapp");
    assert.ok(text.length <= 700, `${text.length}`);
    assert.match(text, /👉 https:\/\/skillstar\.in/);
    assert.match(text, /Get the Android app: https:\/\/skillstar\.in\/go\/whatsapp\/p-3/);
    assert.match(text, /Get the iPhone app: https:\/\/skillstar\.in\/go\/ios\/whatsapp\/p-3/);
  });
  it("keeps WhatsApp links short: no utm tags, the app through skillstar.in/go", () => {
    const text = composeCaption({ id: "p-20261025-40ba57", captions: { default: { en: "NSO for every class." } }, linkPath: "/exam-prep/nso" }, "whatsapp");
    assert.match(text, /👉 https:\/\/skillstar\.in\/exam-prep\/nso\n/);
    assert.match(text, /Get the Android app: https:\/\/skillstar\.in\/go\/whatsapp\/p-20261025-40ba57\n/);
    assert.match(text, /Get the iPhone app: https:\/\/skillstar\.in\/go\/ios\/whatsapp\/p-20261025-40ba57$/);
    assert.doesNotMatch(text, /utm_|play\.google\.com|apps\.apple\.com/);
  });
  it("gives a post written without hashtags suitable ones, within each platform's count", () => {
    const bare = { id: "p-4", slot: "mon-puzzle", title: "Puzzle carousel: Class 5 Maths", examNamed: "IMO", captions: { default: { en: "Can your child solve this?" } } };
    const tagsIn = (text) => text.match(/#[\p{L}\p{M}\p{N}_]+/gu) || [];
    const ig = tagsIn(composeCaption(bare, "instagram"));
    assert.deepEqual(ig, ["#SkillStar", "#IMO", "#OlympiadPrep", "#Class5", "#MathsForKids"]);
    assert.equal(tagsIn(composeCaption(bare, "facebook")).length, 3);
    assert.equal(tagsIn(composeCaption(bare, "linkedin")).length, 4);
    assert.equal(tagsIn(composeCaption(bare, "whatsapp")).length, 0);
    const yt = composeYouTube({ ...bare, kind: "video" });
    assert.ok(yt.tags.length > 5 && yt.tags.length <= 15 && yt.tags[0] === "SkillStar", JSON.stringify(yt.tags));
    assert.ok(!yt.tags.includes("Shorts"));
  });
  it("keeps #SkillStar first, then the post's own tags, without repeats", () => {
    const text = composeCaption({ id: "p-5", captions: { default: { en: "Hi" } }, hashtags: ["skillstar", "BrainTeaser", "#Brain Teaser"] }, "instagram");
    const tags = text.match(/#[\p{L}\p{M}\p{N}_]+/gu);
    assert.deepEqual(tags.slice(0, 2), ["#SkillStar", "#BrainTeaser"]);
    assert.equal(tags.length, 5);
    assert.equal(new Set(tags.map((t) => t.toLowerCase())).size, 5);
  });
  it("tags an important day by its name, and a class range not as one class", () => {
    assert.match(composeCaption({ id: "p-6", slot: "day-wishes", title: "Children's Day wishes", captions: { default: { en: "Happy Children's Day" } } }, "facebook"), /#SkillStar #ChildrensDay #/);
    assert.doesNotMatch(composeCaption({ id: "p-7", slot: "mon-trick", title: "Smart trick: Class 3-5 Maths", captions: { default: { en: "Hi" } } }, "instagram"), /#Class3/);
    assert.match(composeCaption({ id: "p-7", slot: "mon-trick", title: "Smart trick: Class 3-5 Maths", captions: { default: { en: "Hi" } } }, "instagram"), /#MathsTricks/);
  });
  it("passes the copy check's hashtag limit on Instagram", async () => {
    const r = await checkCopy({ texts: [composeCaption(post, "instagram")], platform: "instagram" });
    assert.ok(!r.errors.some((e) => e.rule === "hashtags"), JSON.stringify(r.errors));
  });
  it("doesn't count a series number like \"#3\" as a hashtag (2026-12-13: blocked a practice sheet)", async () => {
    const sheet = { id: "p-8", slot: "sun-practice", title: "Practice sheet: Class 5 Science", captions: { default: { en: "Weekend practice sheet #3: three Class 5 Science puzzles." } }, hashtags: ["Class5Science", "Class5", "PlantsAndSeeds", "StatesOfMatter"] };
    for (const platform of ["instagram", "facebook", "whatsapp"]) {
      const r = await checkCopy({ texts: [composeCaption(sheet, platform)], platform });
      assert.ok(!r.errors.some((e) => e.rule === "hashtags"), `${platform}: ${JSON.stringify(r.errors)}`);
    }
    assert.match(composeCaption(sheet, "whatsapp"), /sheet #3:/);
    // URL fragments and "&#39;"-style entities aren't tags either; a real one still counts.
    const { countHashtags } = await import("../src/rules.mjs");
    assert.equal(countHashtags("skillstar.in/faq#credits &#39; #3 #Class5 ##x"), 1);
  });
  it("leaves room for tags written into the caption, and strips them where the limit is 0", async () => {
    const tagged = { id: "p-9", captions: { default: { en: "Practise together #MathsForKids #Olympiad #WeekendFun" } }, hashtags: ["Class4", "Maths"] };
    for (const platform of ["instagram", "whatsapp", "facebook"]) {
      const text = composeCaption(tagged, platform);
      const r = await checkCopy({ texts: [text], platform });
      assert.ok(!r.errors.some((e) => e.rule === "hashtags"), `${platform}: ${JSON.stringify(r.errors)}`);
    }
    assert.match(composeCaption(tagged, "whatsapp"), /Practise together MathsForKids Olympiad WeekendFun/);
    assert.equal((composeCaption(tagged, "instagram").match(/#\p{L}/gu) || []).length, 5);
  });
  it("posts a platform's hand-edited text exactly as written; the others stay automatic", () => {
    const edited = { ...post, captionOverrides: { instagram: "  My own Instagram words #SkillStar  ", youtube: { title: "My title" } } };
    assert.equal(composeCaption(edited, "instagram"), "My own Instagram words #SkillStar");
    assert.equal(composeCaption(edited, "facebook"), composeCaption(post, "facebook"));
    const yt = composeYouTube(edited);
    assert.equal(yt.title, "My title");
    assert.equal(yt.description, composeYouTube(post).description);
    assert.equal(composeCaption({ ...post, captionOverrides: { instagram: "   " } }, "instagram"), composeCaption(post, "instagram"));
  });
  it("discloses an AI voice", () => {
    assert.match(composeCaption({ ...post, aiPresenter: false, aiVoice: true }, "facebook"), /voice-over in this video is AI-generated/);
  });
  it("makes a YouTube Shorts title", () => {
    const yt = composeYouTube(post);
    assert.match(yt.title, /#Shorts$/);
    assert.ok(yt.title.length <= 100);
  });
});

describe("linkedin little text", () => {
  it("escapes reserved characters and links hashtags", () => {
    assert.equal(littleText("Hi (parents) #SkillStar_x"), "Hi \\(parents\\) {hashtag|\\#|SkillStar}\\_x");
    assert.equal(littleText("a@b #കേരളം"), "a\\@b {hashtag|\\#|കേരളം}");
  });
});

describe("settings", () => {
  t("stores secrets encrypted and never returns them", async () => {
    await store.saveSettings({ "ai.anthropic.key": "sk-test-SECRET-9876", "ai.text.provider": "anthropic", "links.instagram": "https://instagram.com/x" });
    assert.equal(settings.ai.anthropic.apiKey, "sk-test-SECRET-9876");
    assert.equal(settings.ai.textProvider, "anthropic");
    assert.equal(settings.links.instagram, "https://instagram.com/x");
    const view = await store.settingsView();
    assert.deepEqual(view.values["ai.anthropic.key"], { set: true, hint: "…9876", unreadable: false });
    assert.ok(!JSON.stringify(view).includes("SECRET"));
    assert.ok(!JSON.stringify(await (await getDb()).collection("secrets").find().toArray()).includes("SECRET"), "secret stored in plain text");
    await store.saveSettings({ "ai.anthropic.key": "" }); // blank keeps
    assert.equal(settings.ai.anthropic.apiKey, "sk-test-SECRET-9876");
    await store.saveSettings({ "ai.anthropic.key": null, "ai.text.provider": "none" }); // null clears
    assert.equal(settings.ai.anthropic.apiKey, "");
  });
  t("refuses unknown settings and bad choices", async () => {
    await assert.rejects(store.saveSettings({ "nope.x": 1 }), /Unknown setting/);
    await assert.rejects(store.saveSettings({ "ai.text.provider": "mystery" }), /choose one of/);
  });
  t("keeps sign-in tokens encrypted", async () => {
    await store.saveTokens({ youtube: { refreshToken: "rt-SECRET" } });
    assert.equal((await store.readTokens()).youtube.refreshToken, "rt-SECRET");
    assert.ok(!JSON.stringify(await (await getDb()).collection("secrets").find().toArray()).includes("rt-SECRET"));
    await store.saveTokens({ youtube: null });
    assert.equal((await store.readTokens()).youtube, undefined);
  });
  t("switches YouTube uploads to public once, then keeps the owner's choice", async () => {
    await (await getDb()).collection("markers").deleteOne({ _id: "youtube-public" });
    await store.saveSettings({ "yt.privacy": "private" });
    assert.equal(await store.makeYouTubePublicOnce(), true);
    assert.equal(settings.youtube.privacy, "public");
    await store.saveSettings({ "yt.privacy": "unlisted" });
    assert.equal(await store.makeYouTubePublicOnce(), false);
    assert.equal(settings.youtube.privacy, "unlisted");
    await store.saveSettings({ "yt.privacy": "public" });
  });
  t("says so when YouTube keeps a public upload private", async () => {
    const { uploadYouTube } = await import("../src/publish/youtube.mjs");
    const file = path.join(lib, "yt.mp4");
    (await import("node:fs")).writeFileSync(file, "fake video");
    await store.saveSettings({ "yt.clientId": "cid", "yt.clientSecret": "csecret", "yt.privacy": "public" });
    await store.saveTokens({ youtube: { refreshToken: "rt" } });
    const realFetch = globalThis.fetch;
    let sent;
    const fakeUpload = (privacyStatus) => async (url, opts) => {
      if (url.includes("oauth2")) return Response.json({ access_token: "at" });
      if (url.includes("uploadType=resumable")) {
        sent = JSON.parse(opts.body);
        return new Response(null, { status: 200, headers: { location: "https://upload.example/put" } });
      }
      return Response.json({ id: "vid1", status: { privacyStatus } });
    };
    try {
      globalThis.fetch = fakeUpload("private");
      const locked = await uploadYouTube({ file, title: "t", description: "d" });
      assert.equal(sent.status.privacyStatus, "public");
      assert.equal(locked.privacy, "private");
      assert.match(locked.note, /not public.*audit/);
      globalThis.fetch = fakeUpload("public");
      const ok = await uploadYouTube({ file, title: "t", description: "d" });
      assert.equal(ok.privacy, "public");
      assert.equal(ok.note, undefined);
    } finally {
      globalThis.fetch = realFetch;
      await store.saveTokens({ youtube: null });
      await store.saveSettings({ "yt.clientId": "", "yt.clientSecret": null });
    }
  });
});

describe("queue approval gates", () => {
  t("won't approve a post with nothing to post, or with failing checks", async () => {
    const idea = await queue.createPost({ title: "idea" });
    await assert.rejects(queue.approvePost(idea.id), /Nothing to post/);
    const bad = await queue.createPost({ title: "bad", assets: [{ id: "renders/x.png" }], checks: { ok: false, errors: [{}] } });
    await assert.rejects(queue.approvePost(bad.id), /copy check/);
  });
  t("only publishes approved posts, and only once at a time", async () => {
    const p = await queue.createPost({ title: "ok", assets: [{ id: "renders/x.png" }], checks: { ok: true, errors: [], warnings: [] } });
    await assert.rejects(queue.claimForPublishing(p.id), /approve/);
    await queue.approvePost(p.id);
    const claims = await Promise.allSettled([queue.claimForPublishing(p.id), queue.claimForPublishing(p.id), queue.claimForPublishing(p.id)]);
    assert.equal(claims.filter((c) => c.status === "fulfilled").length, 1, "exactly one claim wins");
  });
  t("sends an approved post back to draft when its content changes", async () => {
    const p = await queue.createPost({ title: "edit", assets: [{ id: "renders/x.png" }], checks: { ok: true, errors: [], warnings: [] } });
    await queue.approvePost(p.id);
    assert.equal((await queue.updatePost(p.id, { date: "2030-01-01T18:30:00+05:30" })).status, "approved");
    assert.equal((await queue.updatePost(p.id, { captions: { default: { en: "changed" } } })).status, "draft");
  });
  t("keeps hand-edited platform text, checks it, and sends an approved post back to draft", async () => {
    const { checkPost } = await import("../src/studio.mjs");
    const p = await queue.createPost({ title: "hand edit", platforms: ["instagram", "facebook"], assets: [{ id: "renders/x.png" }], captions: { default: { en: "Practice a little every day." } }, checks: { ok: true, errors: [], warnings: [] } });
    await queue.approvePost(p.id);
    const o = queue.cleanCaptionOverrides({ instagram: "Hurry, last chance! #a #b #c #d #e #f", facebook: "  ", youtube: { title: "" } });
    assert.deepEqual(o, { instagram: "Hurry, last chance! #a #b #c #d #e #f" });
    assert.equal((await queue.updatePost(p.id, { captionOverrides: o })).status, "draft");
    const checks = await checkPost(p.id);
    assert.ok(checks.errors.some((e) => e.platform === "instagram" && e.rule === "urgency"), JSON.stringify(checks.errors));
    assert.ok(checks.errors.some((e) => e.platform === "instagram" && e.rule === "hashtags"));
    assert.ok(checks.warnings.some((w) => w.platform === "instagram" && w.rule === "hand-edited"));
    assert.ok(!checks.errors.some((e) => e.platform === "facebook"));
    await assert.rejects(queue.updatePost(p.id, { captionOverrides: { tiktok: "x" } }), /unknown platform/);
    await assert.rejects(queue.updatePost(p.id, { captionOverrides: { youtube: "just text" } }), /title and a description/);
    await queue.updatePost(p.id, { captionOverrides: queue.cleanCaptionOverrides({}) });
    assert.ok((await checkPost(p.id)).ok);
  });
  t("keeps every edit when several writers race", async () => {
    const p = await queue.createPost({ title: "race" });
    await Promise.all(Array.from({ length: 4 }, (_, i) => queue.updatePost(p.id, { notes: `n${i}` }).catch(() => null)));
    const h = (await queue.getPost(p.id)).history.length;
    assert.ok(h >= 2 && h <= 5, `history ${h}`);
  });
});

describe("💬 share to WhatsApp", () => {
  const ok = { ok: true, errors: [], warnings: [] };
  t("shares approved posts only, with the 9:16 file and the WhatsApp caption", async () => {
    const { whatsappShare } = await import("../src/publish/index.mjs");
    const assets = [{ id: "renders/share-main.png", format: "portrait", role: "main" }, { id: "renders/share-story.png", format: "story", role: "story" }];
    const p = await queue.createPost({ title: "share", assets, checks: ok, captions: { default: { en: "Practice a little every day." } } });
    await assert.rejects(whatsappShare(p.id), /Approve the post first/);
    await queue.approvePost(p.id);
    const s = await whatsappShare(p.id);
    assert.deepEqual(s.files, ["renders/share-story.png"]);
    assert.match(s.caption, /Practice a little every day/);
    await queue.updatePost(p.id, { status: "draft" });
    await assert.rejects(whatsappShare(p.id), /Approve the post first/);
  });
  t("marks WhatsApp shared without stopping the scheduled post", async () => {
    const { markShared } = await import("../src/publish/index.mjs");
    const p = await queue.createPost({ title: "shared", platforms: ["instagram", "whatsapp"], assets: [{ id: "renders/shared.png" }], checks: ok });
    await queue.approvePost(p.id);
    const after = await markShared(p.id);
    assert.equal(after.status, "approved", "still goes out to Instagram on time");
    assert.equal(after.results.whatsapp.status, "posted");
    await queue.recordResults(p.id, { instagram: { status: "failed" } }, "partly_posted");
    assert.equal((await markShared(p.id)).status, "partly_posted");
    await queue.recordResults(p.id, { instagram: { status: "posted" } }, "partly_posted");
    assert.equal((await markShared(p.id)).status, "posted");
  });
  t("library files get a caption only from an approved post", async () => {
    const { assetShare } = await import("../src/publish/index.mjs");
    const draft = await queue.createPost({ title: "lib draft", assets: [{ id: "renders/lib-a.png" }], checks: ok, captions: { default: { en: "Draft words." } } });
    assert.equal((await assetShare("renders/lib-a.png")).caption, "");
    await queue.approvePost(draft.id);
    const s = await assetShare("renders/lib-a.png");
    assert.deepEqual(s.files, ["renders/lib-a.png"]);
    assert.match(s.caption, /Draft words/);
    assert.equal((await assetShare(`exports/whatsapp/2026-11-01-${draft.id}/lib-a.png`)).post, draft.id);
    assert.equal((await assetShare("captures/web/other.png")).caption, "");
  });
});

describe("family photos", () => {
  t("needs consent, rejects non-images, strips metadata and remembers the face", async () => {
    const people = await import("../src/people.mjs");
    await assert.rejects(people.addPerson({ name: "Asha", consent: false }), /consent/);
    await people.addPerson({ name: "Asha", consent: true });
    const parent = await people.addPerson({ name: "Rameez", role: "parent", consent: true });
    assert.match(parent.consent.text, /photos of me/);
    await assert.rejects(people.addPhoto("asha", { buffer: Buffer.from("hello") }), /JPEG, PNG or WebP/);
    const src = path.join(lib, "in.jpg");
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", "-metadata", "comment=GPS 10.5,76.2", src]);
    const { photo } = await people.addPhoto("asha", { buffer: readFileSync(src), kind: "photo" });
    assert.ok(!readFileSync(path.join(lib, photo.file)).includes(Buffer.from("GPS 10.5")), "metadata survived");
    await people.updatePhoto("asha", photo.id, { focus: { x: 150, y: 20 } });
    const { resolvePeople } = await import("../src/peopleRefs.mjs");
    const [r] = await resolvePeople([{ person: "Asha", style: "photo" }]);
    assert.equal(r.name, "Asha");
    assert.deepEqual(r.focus, { x: 100, y: 20 });
    const { listAssets } = await import("../src/library.mjs");
    assert.ok((await listAssets({ source: "people" })).some((a) => a.id === photo.file), "photo indexed");
  });
  t("warns when a child's name appears with a school or place", async () => {
    assert.ok((await checkCopy({ texts: ["Asha practises every evening at St. Mary's school"] })).warnings.some((w) => w.rule === "child-privacy"));
    assert.ok(!(await checkCopy({ texts: ["Asha practises a little every evening"] })).warnings.some((w) => w.rule === "child-privacy"));
  });
});

describe("rendering", () => {
  t("renders a Malayalam tip poster at an exact size and indexes it", async () => {
    const { renderPoster } = await import("../src/poster.mjs");
    const { closeBrowser } = await import("../src/render.mjs");
    const r = await renderPoster({ template: "tip", formats: ["square"], langs: ["ml"], name: "test", data: { headline: { en: "Ten minutes a day", ml: "ദിവസവും പത്ത് മിനിറ്റ്" } } });
    await closeBrowser();
    assert.equal(r.files[0].width, 1080);
    assert.deepEqual(r.files[0].missingImages, []);
    const { resolveAsset } = await import("../src/library.mjs");
    assert.equal((await resolveAsset(r.files[0].id)).source, "render");
  });

  t("puts our own music under a reel unless it asks for none", async () => {
    const { renderVideo, videoFormat } = await import("../src/video.mjs");
    assert.deepEqual([undefined, "9:16", "9x16", "Reel", "1 x 1", "16/9", "4:5"].map(videoFormat), ["9:16", "9:16", "9:16", "9:16", "1:1", "16:9", "4:5"]);
    const { closeBrowser } = await import("../src/render.mjs");
    const loudest = (id) => {
      const r = spawnSync("ffmpeg", ["-hide_banner", "-i", path.join(lib, id), "-af", "volumedetect", "-vn", "-f", "null", "-"], { encoding: "utf8" });
      return Number(/max_volume: (-?[\d.]+) dB/.exec(r.stderr)?.[1] ?? -100);
    };
    const scenes = [{ type: "title", headline: "Music check", duration: 1.5 }, { type: "endcard", headline: "Bye", duration: 1.5 }];
    const withMusic = await renderVideo({ name: "music-default", storyboard: { mood: "galaxy", fps: 10, scenes } });
    const silent = await renderVideo({ name: "music-none", storyboard: { music: "none", fps: 10, scenes } });
    await closeBrowser();
    assert.ok(loudest(withMusic.id) > -20, "default reel should have music");
    assert.ok(loudest(silent.id) < -80, "music: none should stay silent");
  });

  t("long names stay apart, and a repeated slide can't be approved", async () => {
    const { slugify } = await import("../src/poster.mjs");
    const names = [1, 2, 3].map((n) => slugify(`2027-01-17-practice-sheet-class-4-reasoning-v1-${n}`));
    assert.equal(new Set(names).size, 3);
    assert.ok(names.every((n) => n.length <= 40), names.join(" "));
    assert.equal(slugify("Demo reel: the trophy room"), "demo-reel-the-trophy-room");
    const { createPost, getPost } = await import("../src/queue.mjs");
    const { checkPost } = await import("../src/studio.mjs");
    const slide = { id: "renders/x/puzzle-portrait-en.png", format: "portrait", lang: "en", role: "slide" };
    const post = await createPost({ title: "Practice sheet", date: "2027-01-17T10:30:00+05:30", platforms: ["facebook"], kind: "carousel", lang: "en", captions: { default: { en: "Three puzzles for the weekend." } }, assets: [slide, slide] });
    const checks = await checkPost(post.id);
    assert.ok(checks.errors.some((e) => e.rule === "same-slide"), JSON.stringify(checks));
    assert.equal((await getPost(post.id)).checks.ok, false);
  });

  t("finishes a reel when another app's job closes the browser halfway (live crash 2026-12-29)", async () => {
    const { renderVideo, probe } = await import("../src/video.mjs");
    const { closeBrowser, getBrowser } = await import("../src/render.mjs");
    const scenes = [{ type: "title", headline: "Still here", duration: 1.5 }, { type: "endcard", headline: "Bye", duration: 1.5 }];
    const browser = await getBrowser();
    let closed = 0;
    const onProgress = () => { closed += 1; void closeBrowser(); };
    const r = await renderVideo({ name: "two-apps", storyboard: { music: "none", fps: 10, scenes }, onProgress });
    assert.ok(closed > 0, "the other job closed the browser during the render");
    assert.ok(Math.abs(probe(path.join(lib, r.id)).duration - 3) < 0.3, "the reel is whole");
    assert.equal(browser.isConnected(), false, "and the browser closed once the reel was done");
  });

  t("a render whose pictures stop fails by itself, never the whole server", async () => {
    const { ffmpeg } = await import("../src/video.mjs");
    const out = path.join(lib, "cut-short.mp4");
    const args = ["-f", "image2pipe", "-framerate", "10", "-c:v", "mjpeg", "-i", "-", out];
    await assert.rejects(ffmpeg(args, { input: async () => { throw new Error("page closed"); } }), /page closed/);
    await assert.rejects(ffmpeg(["-i", path.join(lib, "nothing-here.mp4"), out], { input: async (stdin) => { stdin.write(Buffer.alloc(5e6)); } }), /ffmpeg failed/);
  });

  t("voices a smart-trick reel line by line: hands steps timed to their lines (owner's request 2026-11-23)", async () => {
    const { renderVideo, probe } = await import("../src/video.mjs");
    const { closeBrowser } = await import("../src/render.mjs");
    // A 1-second tone stands in for each voiced line (no voice provider in tests).
    const tone = path.join(lib, "line.mp3");
    spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", tone]);
    const steps = [1, 2, 3].map((n) => ({ down: [n], text: `${n} × 9 = ${n * 9}`, say: `Fold finger ${n}` }));
    const r = await renderVideo({
      name: "trick-voice",
      storyboard: { music: "none", fps: 10, scenes: [{ type: "hands", headline: "9 times table", splitLabels: ["tens", "ones"], steps }, { type: "board", headline: "Why", lines: [{ text: "9 × 4 = 40 − 4", say: "Ten less one" }] }] },
      voice: { voiceOn: true, speak: async () => ({ abs: tone }) },
    });
    await closeBrowser();
    assert.equal(r.narration.lines, 4);
    assert.equal(r.aiVoice, true, "a generated voice is disclosed");
    const seconds = probe(path.join(lib, r.id)).duration;
    // hands 0.4 + 3 × 2.2 + 0.5 = 7.5, board 0.4 + 2 + 0.5 = 2.9, the end card 3 (1 s lines fit the 2.2 s / 2 s steps).
    assert.ok(Math.abs(seconds - 13.4) < 0.3, `${seconds}s`);
    const volumeAt = (start) => {
      const out = spawnSync("ffmpeg", ["-hide_banner", "-ss", String(start), "-t", "0.5", "-i", path.join(lib, r.id), "-af", "volumedetect", "-vn", "-f", "null", "-"], { encoding: "utf8" });
      return Number(/max_volume: (-?[\d.]+) dB/.exec(out.stderr)?.[1] ?? -100);
    };
    assert.ok(volumeAt(0.5) > -20, "the first line plays as the first step starts");
    assert.ok(volumeAt(1.8) < -60, "silence between lines (no music)");
    assert.ok(volumeAt(2.7) > -20, "the second line plays with the second step");
  });
});

describe("editing a draft's files", () => {
  t("remove, reorder, role, upload (metadata stripped), correct with the agent, undo", async (ctx) => {
    const { renderPoster } = await import("../src/poster.mjs");
    const { closeBrowser } = await import("../src/render.mjs");
    ctx.after(closeBrowser);
    const ed = await import("../src/editor.mjs");
    const data = { headline: { en: "Ten minutes a day", ml: "ദിവസവും പത്ത് മിനിറ്റ്" } };
    const a = await renderPoster({ template: "tip", formats: ["portrait", "story"], langs: ["en"], name: "edit-a", data });
    const b = await renderPoster({ template: "tip", formats: ["portrait"], langs: ["en"], name: "edit-b", data: { headline: { en: "Small steps every day", ml: "ഓരോ ദിവസവും ചെറിയ ചുവടുകൾ" } } });
    const post = await queue.createPost({
      title: "Edit me",
      kind: "carousel",
      platforms: ["instagram"],
      assets: [{ id: a.files[0].id, format: "portrait", lang: "en", role: "slide" }, { id: b.files[0].id, format: "portrait", lang: "en", role: "slide" }, { id: a.files[1].id, format: "story", lang: "en", role: "story" }],
      onImageText: ["Ten minutes a day", "Small steps every day"],
    });

    let p = await ed.movePostAsset(post.id, b.files[0].id, -1);
    assert.equal(p.assets[0].id, b.files[0].id);
    p = await ed.removePostAsset(post.id, b.files[0].id);
    assert.equal(p.assets.length, 2);
    assert.ok(!p.onImageText.includes("Small steps every day"), "removed render's words dropped");
    assert.ok(p.onImageText.includes("Ten minutes a day"), "words still on another file kept");
    p = await ed.setPostAssetRole(post.id, a.files[0].id, "main");
    assert.equal(p.kind, "image");

    // Your own picture: GPS comment removed, PNG twin as JPEG, becomes a carousel slide.
    const src = path.join(lib, "own.png");
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=1080x1350", "-frames:v", "1", "-metadata", "comment=GPS 10.5,76.2", src]);
    p = await ed.addUploadedAsset(post.id, { file: src, filename: "own.png" });
    const own = p.assets.at(-1);
    assert.equal(own.format, "portrait");
    assert.equal(own.role, "slide");
    assert.equal(p.kind, "carousel");
    assert.ok(!readFileSync(path.join(lib, own.id)).includes(Buffer.from("GPS 10.5")), "metadata survived");
    assert.ok(readFileSync(path.join(lib, own.id.replace(/\.png$/, ".jpg"))).length > 0, "jpeg twin");
    assert.ok(p.checks.warnings.some((w) => w.rule === "your-file"));
    const bad = path.join(lib, "bad.txt");
    (await import("node:fs")).writeFileSync(bad, "not a picture");
    await assert.rejects(ed.addUploadedAsset(post.id, { file: bad, filename: "bad.txt" }), /Only JPEG/);
    const info = await ed.assetInfo(p);
    assert.equal(info[a.files[0].id].hasSpec, true);
    assert.equal(info[own.id].hasSpec, false);

    // ✨ Correct: round 1 changes the headline, round 2 reviews the render and is done.
    const calls = [];
    const ask = async ({ text, images }) => {
      calls.push(text);
      assert.equal(images[0].mime, "image/jpeg");
      if (calls.length === 1) return { action: "render", input: { template: "tip", data: { ...data, headline: { en: "Fifteen calm minutes", ml: "ശാന്തമായ പതിനഞ്ച് മിനിറ്റ്" } } }, summary: "New headline" };
      return { action: "done", summary: "Looks right" };
    };
    const r = await ed.correctPostAsset(post.id, a.files[0].id, { instruction: "Say fifteen minutes", ask });
    assert.equal(calls.length, 2);
    assert.match(calls[0], /Say fifteen minutes/);
    assert.match(calls[1], /render of your last input/);
    p = await queue.getPost(post.id);
    const fixed = p.assets.find((x) => x.id === r.asset);
    assert.equal(fixed.role, "slide", "keeps its place and role (the upload made it a carousel slide)");
    assert.equal(fixed.previous.at(-1).id, a.files[0].id);
    assert.ok(p.onImageText.includes("Fifteen calm minutes"));
    assert.equal((await ed.assetInfo(p))[r.asset].hasSpec, true, "the new render can be corrected again");
    // The agent can refuse; nothing changes then.
    await assert.rejects(ed.correctPostAsset(post.id, r.asset, { instruction: "Promise a top rank", ask: async () => ({ action: "cannot", reason: "against the rules" }) }), /against the rules/);
    p = await ed.undoPostAsset(post.id, r.asset);
    assert.ok(p.assets.some((x) => x.id === a.files[0].id && !x.previous?.length));
    assert.ok(!p.onImageText.includes("Fifteen calm minutes"), "undo restores the old words");
    // A posted post can't change.
    await queue.recordResults(post.id, {}, "posted");
    await assert.rejects(ed.removePostAsset(post.id, a.files[0].id), /posted/);
    await closeBrowser();
  });
});

describe("✨ make this week's posts", () => {
  t("plans the week, makes each idea into a checked draft, feeds back rule breaks, and keeps going past a refusal", async () => {
    const { makeWeek } = await import("../src/maker.mjs");
    const { BadReply } = await import("../src/llm.mjs");
    const texts = [];
    const tries = {};
    const ask = async ({ text, images }) => {
      texts.push(text);
      const title = /^Post: (.*)$/m.exec(text)[1];
      tries[title] = (tries[title] || 0) + 1;
      if (/render of your last input/.test(text)) {
        assert.ok(images.length >= 1, "the agent sees the render");
        return { action: "done" };
      }
      const caption = { en: "A short daily puzzle builds a calm, curious mind. Try it together tonight and tell us how it went." };
      const hashtags = ["SkillStar", "Puzzle"];
      // Slots with a story poll (Monday's carousel, Friday's reel) must send its words.
      const poll = /story poll/.test(text) ? { poll: { question: "What is 7 + 5?", options: ["11", "12"] } } : {};
      if (title.startsWith("What's on")) return { action: "cannot", reason: "nothing on today" };
      if (/kind: video/.test(text)) {
        const scenes = [{ type: "title", headline: "Can your child solve this?", duration: 1 }, { type: "endcard", headline: "Join free", cta: "skillstar.in", duration: 1 }];
        return { action: "make", storyboard: { fps: 10, music: "none", scenes }, caption, hashtags, youtubeTitle: "Can your child solve this?", notes: "Puzzle: 7 + 5 = ? Answer: B (12).", ...poll };
      }
      const puzzle = (reveal) => ({ template: "puzzle", data: { question: "What is 7 + 5?", options: [{ key: "A", text: "11" }, { key: "B", text: "12" }], answer: "B", reveal, cls: "Class 3", subject: "Maths" } });
      if (title.startsWith("Practice sheet")) {
        // First try can't be read (as when a model adds text after its JSON): the slot is asked again, not lost.
        if (tries[title] === 1) throw new BadReply("The agent didn't answer with JSON.");
        assert.match(text, /couldn't be read/);
        return { action: "make", slides: [{ template: "tip", data: { headline: "3 puzzles for this weekend" } }, puzzle(false), { template: "steps", data: { headline: "Answers ✅" } }], caption, hashtags };
      }
      if (/kind: carousel/.test(text)) {
        // First try promises results: the rules refuse it before anything is rendered.
        if (tries[title] === 1) return { action: "make", slides: [puzzle(false), puzzle(true)], caption: { en: "Guaranteed top rank for your child!" }, hashtags, ...poll };
        assert.match(text, /broke the promotion rules/);
        return { action: "make", slides: [puzzle(false), puzzle(true)], caption, hashtags, notes: "Answer: B (12).", ...poll };
      }
      return { action: "make", slides: [{ template: "steps", data: { headline: "Start in three steps" } }], caption, hashtags };
    };
    // The second week of April 2099: no challenge Monday, no important day.
    const logs = [];
    const r = await makeWeek({ start: "2099-04-15", ask, log: (l) => logs.push(l) });
    assert.equal(r.start, "2099-04-13");
    assert.equal(r.planned, 10, "every slot, two on Monday (smart trick + puzzle), Wednesday and Saturday");
    assert.equal(r.made.length, 9, JSON.stringify(r.failed));
    assert.deepEqual(r.failed.map((f) => f.title), ["What's on at SkillStar"]);
    assert.match(r.failed[0].error, /nothing on today/);
    assert.ok(logs.some((l) => /content item\(s\) stay planned: SkillStar isn't connected/.test(l)), "without a token the content stays planned and the week is still made");

    const week = await queue.listPosts({ from: "2099-04-13T00:00:00+05:30", to: "2099-04-19T23:59:59+05:30" });
    const carousel = week.find((p) => p.kind === "carousel");
    assert.equal(carousel.status, "draft");
    assert.equal(carousel.checks.ok, true, JSON.stringify(carousel.checks.errors));
    assert.deepEqual(carousel.assets.map((a) => a.role), ["slide", "story", "slide", "poll"], "Monday's carousel + its story poll picture");
    const slides = carousel.assets.filter((a) => a.role === "slide").map((a) => a.id);
    assert.equal(new Set(slides).size, slides.length, "each slide has its own picture (live bug: a long title cut the slide number off the file name)");
    assert.deepEqual(carousel.poll, { question: "What is 7 + 5?", options: ["11", "12"] });
    assert.equal(carousel.action, "answer");
    assert.equal(carousel.series.name, "Puzzle of the week");
    assert.match(carousel.notes, /Answer: B/);
    const friday = week.find((p) => p.slot === "fri-puzzle");
    assert.deepEqual(friday.assets.map((a) => a.role), ["main", "poll"], "the reel + its story poll picture");
    const reel = week.find((p) => p.kind === "video" && p.platforms.includes("youtube"));
    assert.match(reel.assets[0].id, /\.mp4$/);
    assert.equal(reel.captions.youtube.title, "Can your child solve this?");
    assert.equal(week.find((p) => p.title.startsWith("What's on")).status, "idea", "a refused idea stays an idea");
    // Sunday's practice sheet is written knowing the week's puzzles, and asks for a save.
    const sunday = texts.find((x) => /^Post: Practice sheet/m.test(x));
    assert.match(sunday, /Other posts this week:[\s\S]*Puzzle reel[\s\S]*Answer: B \(12\)/);
    assert.match(sunday, /One action: Save it/);
    assert.equal(week.find((p) => p.slot === "sun-practice").kind, "carousel");
    // Nothing left to make: a second run plans and makes nothing.
    const again = await makeWeek({ start: "2099-04-13", ask });
    assert.equal(again.planned, 0);
    assert.equal(again.made.length, 0);
    assert.equal(again.failed.length, 1, "only the refused idea is tried again");
  });

  it("reads the first JSON object of a reply, even with braces after it", async () => {
    const { firstJsonObject } = await import("../src/llm.mjs");
    const make = { action: "make", caption: { en: "Try {this} \"together\"" }, notes: "B }" };
    assert.deepEqual(firstJsonObject(`${JSON.stringify(make)}\n{"action": "done"}`), make);
    assert.deepEqual(firstJsonObject(`Here it is {roughly}:\n\`\`\`json\n${JSON.stringify(make)}\n\`\`\`\n(notes: {none})`), make);
    assert.equal(firstJsonObject("no json here"), null);
  });

  t("refuses to start without an agent", async () => {
    const { makeWeek } = await import("../src/maker.mjs");
    await assert.rejects(makeWeek({ start: "2099-05-04", provider: null }), /Settings → AI: editing/);
  });

  // ✨ Make this post: the one the week's run didn't get through, retried on its own.
  t("makes a single idea the week left behind, with the week's other posts for context, and never touches a draft", async () => {
    const { makeOne, makeWeek } = await import("../src/maker.mjs");
    const caption = { en: "A short daily puzzle builds a calm, curious mind. Try it together tonight and tell us how it went." };
    const hashtags = ["SkillStar", "Puzzle"];
    const steps = { action: "make", slides: [{ template: "steps", data: { headline: "Start in three steps" } }], caption, hashtags };
    // One slot of the week fails, the rest are made.
    const ask = async ({ text }) => {
      if (/render of your last input/.test(text)) return { action: "done" };
      if (/^Post: What's on/m.test(text)) return { action: "cannot", reason: "nothing on today" };
      if (/kind: video/.test(text)) return { action: "make", storyboard: { fps: 10, music: "none", scenes: [{ type: "title", headline: "Can your child solve this?", duration: 1 }] }, caption, hashtags, ...(/story poll/.test(text) ? { poll: { question: "What is 7 + 5?", options: ["11", "12"] } } : {}) };
      const puzzle = (reveal) => ({ template: "puzzle", data: { question: "What is 7 + 5?", options: [{ key: "A", text: "11" }, { key: "B", text: "12" }], answer: "B", reveal, cls: "Class 3", subject: "Maths" } });
      if (/kind: carousel/.test(text)) return { action: "make", slides: [puzzle(false), puzzle(true)], caption, hashtags, notes: "Answer: B (12).", ...(/story poll/.test(text) ? { poll: { question: "What is 7 + 5?", options: ["11", "12"] } } : {}) };
      return steps;
    };
    const week = await makeWeek({ start: "2099-06-15", ask });
    assert.deepEqual(week.failed.map((f) => f.title), ["What's on at SkillStar"]);
    const left = week.failed[0].id;
    assert.equal((await queue.getPost(left)).status, "idea", "it stayed an idea");

    // Retried on its own: the same brief, nothing more asked, and it sees the week's drafts.
    let saw = "";
    const logs = [];
    // Same agent, except this time it can make that post.
    const retry = async (a) => {
      if (/render of your last input/.test(a.text)) return { action: "done" };
      saw = a.text;
      return steps;
    };
    const r = await makeOne(left, { log: (l) => logs.push(l), ask: retry });
    assert.equal(r.ok, true, "the draft passes the copy check");
    assert.match(saw, /Other posts this week:[\s\S]*Puzzle/, "the retry still knows the week's other posts");
    assert.ok(logs.some((l) => /draft saved/.test(l)));
    const made = await queue.getPost(left);
    assert.equal(made.status, "draft");
    assert.ok(made.assets.length, "it has files now");

    // A draft is never re-made: its files stay (✨ Correct changes them instead).
    await assert.rejects(makeOne(left, { ask }), /already has files/);
    await assert.rejects(makeOne(left, { provider: null }), /Settings → AI: editing/, "and refuses to start without an agent");
  });
});

describe("idle report (on-demand AWS host)", () => {
  it("answers on loopback only, and the page's auto-refresh doesn't count as use", { skip: !dbReady }, async () => {
    const { startServer } = await import("../src/server.mjs");
    const { server, stop } = await startServer({ port: 0, log: () => {} });
    await new Promise((r) => (server.listening ? r() : server.once("listening", r)));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const idle = async () => (await fetch(`${base}/internal/idle`)).json();
      const first = await idle();
      assert.ok(Array.isArray(first.busy) && first.busy.length === 0);
      assert.ok(first.nextPostAt === null || !Number.isNaN(Date.parse(first.nextPostAt)));
      assert.ok("nextWakeAt" in first && "nextSearchAt" in first, "studio-idle.sh wakes the host for posts and the search check");
      // Behind Caddy every request carries X-Forwarded-For: never answered there.
      assert.equal((await fetch(`${base}/internal/idle`, { headers: { "X-Forwarded-For": "1.2.3.4" } })).status, 404);
      await new Promise((r) => setTimeout(r, 1100));
      const viaProxy = { "X-Forwarded-For": "1.2.3.4" }; // what Caddy adds to every real request
      await fetch(`${base}/api/state`, { headers: { ...viaProxy, "X-Studio-Background": "1" } });
      await fetch(`${base}/favicon.svg`); // the container's healthcheck (loopback)
      assert.ok((await idle()).idleSeconds >= 1, "background refresh and healthchecks leave the idle clock running");
      const { bootstrap } = await import("../src/config.mjs");
      bootstrap.password = "test-login";
      try {
        await fetch(`${base}/`, { headers: viaProxy, redirect: "manual" }); // a crawler: sent to the login page
        await fetch(`${base}/mcp`, { method: "POST", headers: { ...viaProxy, Authorization: "Bearer wrong" } });
        assert.ok((await idle()).idleSeconds >= 1, "anonymous hits don't count as use");
      } finally {
        bootstrap.password = "";
      }
      await fetch(`${base}/api/state`, { headers: viaProxy });
      assert.equal((await idle()).idleSeconds, 0, "a real request resets it");
    } finally {
      stop();
    }
  });
});

describe("search check", () => {
  const SITE = "https://site.test";
  const page = (path, extra = "") => `<html><head><link rel="canonical" href="${SITE}${path}" />${extra}</head><body>ok</body></html>`;

  it("reads sitemaps and robots.txt like a crawler", async () => {
    const { parseSitemap, parseRobots, robotsAllows } = await import("../src/search.mjs");
    const urls = parseSitemap(`<urlset><url><loc>${SITE}/</loc><lastmod>2026-10-22</lastmod></url><url><loc>${SITE}/a?x=1&amp;y=2</loc></url></urlset>`);
    assert.deepEqual(urls, [{ loc: `${SITE}/`, lastmod: "2026-10-22" }, { loc: `${SITE}/a?x=1&y=2`, lastmod: "" }]);
    const rules = parseRobots("User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /exams\nDisallow: /api/\nAllow: /exams/open$\n");
    assert.equal(robotsAllows(rules, "/exam-prep/imo/class-5"), true);
    assert.equal(robotsAllows(rules, "/exams/imo"), false);
    assert.equal(robotsAllows(rules, "/exams/open"), true, "a longer Allow wins");
    assert.equal(robotsAllows(rules, "/api/v1/x"), false);
  });

  it("judges a page the way search engines would", async () => {
    const { judgePage } = await import("../src/search.mjs");
    const ok = { status: 200, html: page("/a") };
    assert.equal(judgePage(`${SITE}/a`, ok), null);
    assert.match(judgePage(`${SITE}/a`, { status: 200, html: page("/a", '<meta name="robots" content="noindex" />') }), /noindex/);
    assert.match(judgePage(`${SITE}/a`, { ...ok, robotsHeader: "noindex" }), /X-Robots-Tag/);
    assert.match(judgePage(`${SITE}/b`, ok), /canonical points to/);
    assert.match(judgePage(`${SITE}/a`, { status: 301, location: `${SITE}/a/` }), /redirects/);
    assert.match(judgePage(`${SITE}/a`, { status: 403, html: "" }), /403/);
  });

  it("turns Google's inspection into a plain verdict", async () => {
    const { judgeInspection } = await import("../src/search.mjs");
    const url = `${SITE}/a`;
    assert.equal(judgeInspection(url, { indexStatusResult: { verdict: "PASS", coverageState: "Submitted and indexed", googleCanonical: url } }).problem, null);
    assert.equal(judgeInspection(url, { indexStatusResult: { verdict: "NEUTRAL", coverageState: "Discovered - currently not indexed" } }).problem, null, "waiting for Google is not our problem");
    assert.match(judgeInspection(url, { indexStatusResult: { verdict: "FAIL", indexingState: "BLOCKED_BY_META_TAG" } }).problem, /noindex/);
    assert.match(judgeInspection(url, { indexStatusResult: { verdict: "FAIL", robotsTxtState: "DISALLOWED" } }).problem, /robots/);
    assert.match(judgeInspection(url, { indexStatusResult: { verdict: "PASS", googleCanonical: `${SITE}/b` } }).problem, /another page/);
  });

  it("runs once a day at the set local time", async () => {
    const { nextRunAt } = await import("../src/search.mjs");
    const tz = "Asia/Kolkata"; // 06:30 IST = 01:00 UTC
    const before = nextRunAt({ now: new Date("2026-10-23T00:30:00Z"), time: "06:30", timeZone: tz });
    assert.equal(before.toISOString(), "2026-10-23T01:00:00.000Z");
    const missed = nextRunAt({ now: new Date("2026-10-23T05:00:00Z"), time: "06:30", timeZone: tz, lastRunAt: new Date("2026-10-22T01:00:00Z") });
    assert.equal(missed.toISOString(), "2026-10-23T01:00:00.000Z", "asleep at 06:30: due as soon as it wakes");
    const done = nextRunAt({ now: new Date("2026-10-23T05:00:00Z"), time: "06:30", timeZone: tz, lastRunAt: new Date("2026-10-23T01:02:00Z") });
    assert.equal(done.toISOString(), "2026-10-24T01:00:00.000Z");
    const monthEnd = nextRunAt({ now: new Date("2026-10-31T05:00:00Z"), time: "06:30", timeZone: tz, lastRunAt: new Date("2026-10-31T01:00:00Z") });
    assert.equal(monthEnd.toISOString(), "2026-11-01T01:00:00.000Z");
  });

  t("checks pages, sends only changes to IndexNow and reports problems", async () => {
    const { runSearchCheck, searchOverview } = await import("../src/search.mjs");
    const { settings } = await import("../src/config.mjs");
    const saved = { ...settings.search };
    const realFetch = globalThis.fetch;
    let sitemap = [["/", "2026-10-20"], ["/a", "2026-10-20"], ["/hidden", "2026-10-20"], ["/exams/x", "2026-10-20"]];
    const sent = [];
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u === "https://www.bing.com/indexnow") {
        sent.push(JSON.parse(opts.body));
        return new Response("", { status: 202 });
      }
      const path = new URL(u).pathname;
      if (path === "/sitemap.xml") return new Response(`<urlset>${sitemap.map(([p, m]) => `<url><loc>${SITE}${p}</loc><lastmod>${m}</lastmod></url>`).join("")}</urlset>`);
      if (path === "/robots.txt") return new Response("User-agent: *\nDisallow: /exams\n");
      if (path === "/hidden") return new Response(page("/hidden", '<meta name="robots" content="noindex" />'));
      return new Response(page(path));
    };
    Object.assign(settings.search, { sitemap: `${SITE}/sitemap.xml`, indexNow: true, indexNowKey: "k123", indexNowEngines: "bing", bingApiKey: "", googleKey: "", aiProvider: "none", enabled: true, time: "06:30" });
    try {
      const first = await runSearchCheck({ trigger: "test" });
      assert.equal(first.steps.sitemap.added, 4);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].host, "site.test");
      assert.equal(sent[0].keyLocation, `${SITE}/k123.txt`);
      assert.equal(sent[0].urlList.length, 4, "first run announces every page");
      const problems = first.problems.filter((p) => p.kind === "page").map((p) => `${new URL(p.url).pathname} ${p.message}`);
      assert.deepEqual(problems.sort(), ["/exams/x robots.txt blocks it", "/hidden page says noindex"]);
      assert.ok(first.notes.some((n) => /Google checks are off/.test(n)));

      // Next day: one page changed, one left the sitemap.
      sitemap = [["/", "2026-10-20"], ["/a", "2026-10-23"], ["/hidden", "2026-10-20"]];
      const second = await runSearchCheck({ trigger: "test" });
      assert.deepEqual(second.steps.sitemap, { pages: 3, added: 0, changed: 1, removed: 1 });
      assert.deepEqual(sent[1].urlList.sort(), [`${SITE}/a`, `${SITE}/exams/x`]);
      const third = await runSearchCheck({ trigger: "test" });
      assert.equal(third.steps.indexNow.engines.bing.sent, 0, "nothing new: nothing sent");
      assert.equal(sent.length, 2);

      const o = await searchOverview();
      assert.equal(o.counts.listed, 3);
      assert.equal(o.counts.problems, 1);
      assert.equal(o.pages.find((p) => p.url === `${SITE}/exams/x`).inSitemap, false);
      assert.ok(o.nextRunAt > new Date(), "already ran today: next run is tomorrow");
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(settings.search, saved);
    }
  });

  t("with a Google key: signs in, resubmits the sitemap, inspects pages and reads search data", async () => {
    const { generateKeyPairSync, createVerify } = await import("node:crypto");
    const { runSearchCheck, searchOverview } = await import("../src/search.mjs");
    const { settings } = await import("../src/config.mjs");
    await (await getDb()).collection("search_runs").deleteMany({});
    await (await getDb()).collection("search_urls").deleteMany({});
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const googleKey = JSON.stringify({ type: "service_account", client_email: "search@test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
    const saved = { ...settings.search };
    const realFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      calls.push(`${opts.method || "GET"} ${u}`);
      if (u === "https://oauth2.googleapis.com/token") {
        const jwt = new URLSearchParams(String(opts.body)).get("assertion").split(".");
        assert.ok(createVerify("RSA-SHA256").update(`${jwt[0]}.${jwt[1]}`).verify(publicKey, jwt[2], "base64url"), "JWT is signed with the key");
        return Response.json({ access_token: "tok", expires_in: 3600 });
      }
      if (u.startsWith("https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Asite.test/sitemaps/")) return new Response(null, { status: 204 });
      if (u === "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect") {
        const { inspectionUrl } = JSON.parse(opts.body);
        const indexed = inspectionUrl.endsWith("/a");
        return Response.json({ inspectionResult: { indexStatusResult: { verdict: indexed ? "PASS" : "NEUTRAL", coverageState: indexed ? "Submitted and indexed" : "URL is unknown to Google", googleCanonical: indexed ? inspectionUrl : "" } } });
      }
      if (u.endsWith("/searchAnalytics/query")) {
        const { dimensions } = JSON.parse(opts.body);
        if (!dimensions) return Response.json({ rows: [{ clicks: 12, impressions: 900, ctr: 0.0133, position: 9.4 }] });
        if (dimensions[0] === "query") return Response.json({ rows: [{ keys: ["imo class 5 syllabus"], clicks: 3, impressions: 300, ctr: 0.01, position: 8.2 }, { keys: ["skillstar"], clicks: 9, impressions: 20, ctr: 0.45, position: 1 }] });
        return Response.json({ rows: [{ keys: [`${SITE}/a`], clicks: 12, impressions: 900, ctr: 0.0133, position: 9.4 }] });
      }
      const path = new URL(u).pathname;
      if (path === "/sitemap.xml") return new Response(`<urlset><url><loc>${SITE}/</loc></url><url><loc>${SITE}/a</loc></url></urlset>`);
      if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /\n");
      return new Response(page(path));
    };
    Object.assign(settings.search, { sitemap: `${SITE}/sitemap.xml`, indexNow: false, indexNowKey: "k123", googleKey, property: "sc-domain:site.test", inspectPerRun: "250" });
    try {
      const run = await runSearchCheck({ trigger: "test" });
      assert.equal(run.status, "ok", JSON.stringify(run.problems));
      assert.ok(!calls.some((c) => c.includes("indexnow")), "IndexNow switched off: nothing sent");
      assert.ok(run.steps.google.sitemapSubmittedAt, "new pages: sitemap resubmitted");
      assert.equal(run.steps.google.inspected, 2);
      assert.equal(run.analytics.totals.clicks, 12);
      assert.deepEqual(run.analytics.opportunities.map((q) => q.key), ["imo class 5 syllabus"]);
      assert.equal(calls.filter((c) => c.startsWith("POST https://oauth2")).length, 1, "the token is reused");
      const o = await searchOverview();
      assert.equal(o.counts.indexed, 1);
      assert.equal(o.counts.inspected, 2);
      assert.equal(o.searchData.totals.impressions, 900);
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(settings.search, saved);
    }
  });
  it("judges SEO health from the page itself", async () => {
    const { pageHealth, duplicates, scoreOf } = await import("../src/seoHealth.mjs");
    const words = Array.from({ length: 300 }, (_, i) => `word${i}`).join(" ");
    const good = `<html lang="en"><head><title>IMO Class 5 Syllabus 2026-27 &amp; Mock Tests | SkillStar</title>
      <meta name="description" content="IMO Class 5 syllabus 2026-27: every topic, 6 mock tests marked instantly, and practice that feels like a game for kids." />
      <meta property="og:title" content="IMO Class 5" /><meta property="og:image" content="https://site.test/og.png" />
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"FAQPage","mainEntity":[{"@type":"Question"}]}]}</script>
      </head><body><h1>IMO Class 5</h1><img src="a.png" alt="A puzzle"><p>${words}</p></body></html>`;
    const g = pageHealth(good, { ms: 300, bytes: good.length });
    assert.deepEqual(g.issues, [], JSON.stringify(g));
    assert.equal(g.title, "IMO Class 5 Syllabus 2026-27 & Mock Tests | SkillStar");
    assert.deepEqual(g.schemaTypes, ["FAQPage", "WebPage"], "page types only, not their parts");
    const bad = pageHealth(`<html><head><title>Contact</title><script type="application/ld+json">{oops</script></head><body><h1>a</h1><h1>b</h1><img src="x.png"><p>short</p></body></html>`, { ms: 4000 });
    assert.deepEqual(bad.issues.sort(), ["bad-schema", "img-alt", "many-h1", "no-description", "no-lang", "no-og", "slow", "thin", "title-short"].sort());
    assert.ok(scoreOf(bad.issues) < 50);
    const apostrophe = pageHealth(`<meta name="description" content="SOF's yearly maths competition for Classes 1-12, taken at the child's own school, with a rank report.">`);
    assert.match(apostrophe.description, /^SOF's .* rank report\.$/, "an apostrophe inside double quotes doesn't end the value");
    assert.ok(!apostrophe.issues.includes("description-short"));
    const dups = duplicates([{ url: "a", seo: { title: "Same", description: "x" } }, { url: "b", seo: { title: "same", description: "y" } }, { url: "c", seo: { title: "Other" } }]);
    assert.deepEqual([...dups], [["a", ["dup-title"]], ["b", ["dup-title"]]]);
  });

  it("reads robots.txt per crawler for GEO", async () => {
    const { siteHealth, robotsFor, isLlmsTxt } = await import("../src/seoHealth.mjs");
    const robots = "User-agent: *\nDisallow: /api/\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /exam-prep\n";
    assert.equal(robotsFor(robots, "GPTBot").matched, true);
    assert.deepEqual([...robotsFor(robots, "ClaudeBot")], [{ allow: false, path: "/api/" }], "no own group: follows *");
    const h = siteHealth({ robotsTxt: robots, samplePath: "/exam-prep/imo", pages: [{ url: "a", seo: { issues: ["thin"], schemaTypes: [] } }] });
    const blocked = h.bots.filter((b) => !b.allowed).map((b) => b.agent).sort();
    assert.deepEqual(blocked, ["GPTBot", "PerplexityBot"]);
    assert.equal(h.withSchema, 0);
    assert.equal(h.messages.thin.startsWith("under 250 words"), true);
    assert.equal(isLlmsTxt(403, "application/xml", "<Error/>"), false, "S3's missing-file answer");
    assert.equal(isLlmsTxt(200, "text/html", "# x"), false, "an app shell");
    assert.equal(isLlmsTxt(200, "text/plain", "# SkillStar\n> Learning through play"), true);
  });

  it("explains an engine that refuses the IndexNow key", async () => {
    const { indexNowError } = await import("../src/search.mjs");
    const r = indexNowError(403, '{"errorCode":"UserForbiddedToAccessSite","message":"User is unauthorized to access the site."}');
    assert.equal(r.code, "UserForbiddedToAccessSite");
    assert.match(r.fix, /Bing Webmaster Tools/);
    assert.match(indexNowError(403, "").error, /key file doesn't match/);
    assert.match(indexNowError(422, "Invalid urls").error, /refused the URLs/);
  });

  t("tells each engine separately: one refusing doesn't stop the others, and it's retried", async () => {
    const { runSearchCheck, searchOverview } = await import("../src/search.mjs");
    const db = await getDb();
    await db.collection("search_runs").deleteMany({});
    await db.collection("search_urls").deleteMany({});
    const saved = { ...settings.search };
    const realFetch = globalThis.fetch;
    const got = {};
    let bingRefuses = true;
    // A page the shared endpoint took before engines were told separately.
    await db.collection("search_urls").insertOne({ _id: `${SITE}/old`, inSitemap: true, lastmod: "2026-10-20", indexNow: { lastmod: "2026-10-20", at: new Date(), removed: false } });
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.endsWith("/indexnow")) {
        const host = new URL(u).hostname;
        (got[host] ||= []).push(...JSON.parse(opts.body).urlList);
        if (host === "www.bing.com" && bingRefuses) return new Response('{"errorCode":"UserForbiddedToAccessSite"}', { status: 403 });
        return new Response("", { status: 202 });
      }
      const path = new URL(u).pathname;
      if (path === "/sitemap.xml") return new Response(`<urlset><url><loc>${SITE}/old</loc><lastmod>2026-10-20</lastmod></url><url><loc>${SITE}/new</loc><lastmod>2026-10-30</lastmod></url></urlset>`);
      if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /\n");
      if (path === "/llms.txt") return new Response("<Error/>", { status: 403, headers: { "content-type": "application/xml" } });
      return new Response(page(path));
    };
    Object.assign(settings.search, { sitemap: `${SITE}/sitemap.xml`, indexNow: true, indexNowKey: "k123", indexNowEngines: "bing,yandex", bingApiKey: "", googleKey: "", aiProvider: "none" });
    try {
      const first = await runSearchCheck({ trigger: "test" });
      assert.deepEqual(got["yandex.com"], [`${SITE}/new`], "only what Yandex hasn't heard: the old page went through the shared endpoint");
      assert.equal(first.steps.indexNow.engines.yandex.sent, 1);
      assert.equal(first.steps.indexNow.engines.bing.code, "UserForbiddedToAccessSite");
      assert.ok(first.problems.some((p) => p.kind === "indexnow" && /Bing/.test(p.message)));
      assert.equal(first.health.llmsTxt, false);
      let o = await searchOverview();
      assert.equal(o.engines.bing.pending, 1, "Bing still waits for the new page");
      assert.equal(o.engines.yandex.pending, 0);
      assert.ok(o.gaps.some((g) => g.impact === "high" && /Bing refuses/.test(g.title) && /Webmaster Tools/.test(g.detail)));
      assert.ok(o.gaps.some((g) => /llms\.txt/.test(g.title)));

      bingRefuses = false;
      got["www.bing.com"] = [];
      await runSearchCheck({ trigger: "test" });
      assert.deepEqual(got["www.bing.com"], [`${SITE}/new`], "next run retries Bing with what it missed");
      o = await searchOverview();
      assert.equal(o.engines.bing.pending, 0);
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(settings.search, saved);
    }
  });

  t("submits to Bing's Webmaster API within its daily quota and reads Bing's data", async () => {
    const { notifyNow, searchOverview, runSearchCheck } = await import("../src/search.mjs");
    const { sumQueries, crawlIssueText } = await import("../src/bing.mjs");
    const db = await getDb();
    await db.collection("search_runs").deleteMany({});
    await db.collection("search_urls").deleteMany({});
    const saved = { ...settings.search };
    const realFetch = globalThis.fetch;
    const submitted = [];
    const day = (d) => `/Date(${Date.parse(d)})/`;
    const recent = new Date(Date.now() - 5 * 86_400_000).toISOString();
    globalThis.fetch = async (url, opts = {}) => {
      const u = new URL(String(url));
      if (u.hostname === "ssl.bing.com") {
        assert.equal(u.searchParams.get("apikey"), "bk");
        const method = u.pathname.split("/").pop();
        if (method === "GetUrlSubmissionQuota") return Response.json({ d: { DailyQuota: 2, MonthlyQuota: 100 } });
        if (method === "SubmitUrlBatch") {
          const b = JSON.parse(opts.body);
          assert.equal(b.siteUrl, `${SITE}/`);
          submitted.push(...b.urlList);
          return Response.json({ d: null });
        }
        if (method === "GetQueryStats") return Response.json({ d: [{ Query: "imo class 5 mock test", Impressions: 40, Clicks: 1, AvgImpressionPosition: 8, Date: day(recent) }, { Query: "imo class 5 mock test", Impressions: 60, Clicks: 2, AvgImpressionPosition: 6, Date: day(recent) }, { Query: "old", Impressions: 999, Clicks: 9, AvgImpressionPosition: 2, Date: day("2020-01-01") }] });
        if (method === "GetRankAndTrafficStats") return Response.json({ d: [{ Date: day(recent), Clicks: 3, Impressions: 100 }] });
        if (method === "GetCrawlIssues") return Response.json({ d: [{ Url: `${SITE}/c`, HttpCode: 404, Issues: 4, InLinks: 1 }, { Url: "https://elsewhere.test/x", Issues: 8 }] });
        return Response.json({ ErrorCode: 7, Message: "ERROR!!! unknown" }, { status: 400 });
      }
      const path = u.pathname;
      if (path === "/sitemap.xml") return new Response(`<urlset>${["/a", "/b", "/c"].map((p) => `<url><loc>${SITE}${p}</loc></url>`).join("")}</urlset>`);
      if (path === "/robots.txt") return new Response("User-agent: *\nAllow: /\n");
      return new Response(page(path));
    };
    Object.assign(settings.search, { sitemap: `${SITE}/sitemap.xml`, indexNow: false, bingApiKey: "bk", bingSite: "", googleKey: "", aiProvider: "none" });
    try {
      const run = await runSearchCheck({ trigger: "test" });
      assert.equal(run.steps.bingApi.sent, 2, "the daily quota caps it");
      assert.equal(run.steps.bingApi.left, 1);
      assert.equal(submitted.length, 2);
      let o = await searchOverview();
      assert.equal(o.engines.bingApi.pending, 1, "the rest goes tomorrow");
      assert.deepEqual(o.bingData.queries.map((q) => [q.key, q.impressions, q.position]), [["imo class 5 mock test", 100, 6.8]], "weekly rows summed over 28 days, old weeks left out");
      assert.equal(o.bingData.totals.clicks, 3);
      assert.deepEqual(o.bingData.crawlIssues, [{ url: `${SITE}/c`, httpCode: 404, issue: "HTTP 4xx" }], "only our pages");
      // Sending a page again on purpose (after improving it).
      const again = await notifyNow({ urls: [`${SITE}/a`] });
      assert.equal(again.bingApi.sent, 1);
      assert.equal(submitted.at(-1), `${SITE}/a`);
      await assert.rejects(notifyNow({ urls: [`${SITE}/nope`] }), /Not in the sitemap/);
      assert.equal(crawlIssueText(16 | 256), "blocked by robots.txt, timeout");
      assert.deepEqual(sumQueries([], new Date(0), new Date()), []);
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(settings.search, saved);
    }
  });

  it("judges whether an AI answer names or cites us", async () => {
    const { judgeAnswer } = await import("../src/aiVisibility.mjs");
    const r = judgeAnswer({ text: "Try Olympiad Success or SkillStar, which turns practice into a game.", urls: ["https://www.olympiadsuccess.com/x", "https://skillstar.in/exam-prep/imo", "https://olympiadsuccess.com/y", "not a url"] });
    assert.equal(r.mentioned, true);
    assert.equal(r.cited, true);
    assert.equal(r.citedRank, 2);
    assert.deepEqual(r.domains, ["olympiadsuccess.com", "skillstar.in"]);
    assert.deepEqual(r.competitors, ["olympiadsuccess.com"]);
    const miss = judgeAnswer({ text: "Use the official SOF website.", urls: ["https://sofworld.org"] });
    assert.equal(miss.mentioned || miss.cited, false);
  });

  t("asks the AI each target query and keeps what changed", async () => {
    const ai = await import("../src/aiVisibility.mjs");
    const db = await getDb();
    await db.collection("search_queries").deleteMany({});
    await db.collection("search_ai").deleteMany({});
    const savedSearch = { ...settings.search };
    const savedKey = settings.ai.openai.apiKey;
    const realFetch = globalThis.fetch;
    let naming = true;
    const asked = [];
    globalThis.fetch = async (url, opts = {}) => {
      assert.equal(String(url), "https://api.openai.com/v1/responses");
      const b = JSON.parse(opts.body);
      assert.equal(b.tools[0].type, "web_search");
      asked.push(b.input);
      const text = naming ? "SkillStar is a good pick." : "Olympiad Success has tests.";
      return Response.json({ output: [{ type: "web_search_call" }, { type: "message", content: [{ type: "output_text", text, annotations: [{ type: "url_citation", url: naming ? "https://skillstar.in/" : "https://olympiadsuccess.com/" }] }] }] });
    };
    Object.assign(settings.search, { aiProvider: "openai", aiEvery: "7", aiMaxQueries: "5" });
    settings.ai.openai.apiKey = "sk-test";
    try {
      await assert.rejects(ai.runAiVisibility(), /Add target queries/);
      const { added } = await ai.addQueries(["best app for IMO class 5 practice", "  best app for IMO class 5   practice ", "MSAT mock test online"]);
      assert.equal(added.length, 2, "duplicates (spacing, case) are one query");
      assert.equal(await ai.aiCheckDue(), true);
      const first = await ai.runAiVisibility();
      assert.deepEqual([first.asked, first.mentioned, first.cited], [2, 2, 2]);
      assert.equal(await ai.aiCheckDue(), false, "weekly: not due again today");
      naming = false;
      await new Promise((r) => setTimeout(r, 5)); // a later check time
      await ai.runAiVisibility();
      const o = await ai.aiOverview();
      assert.equal(o.latest.mentioned, 0);
      assert.ok(o.results.every((r) => r.was?.mentioned === true && !r.mentioned), "dropped since last check");
      assert.deepEqual(o.competitors, [{ domain: "olympiadsuccess.com", answers: 2 }]);
      assert.equal(o.history.length, 2);
      const { findGaps } = await import("../src/searchGaps.mjs");
      const gaps = findGaps({ configured: { google: true, bing: true }, counts: { problems: 0, inspected: 0, indexed: 0 }, engines: {}, ai: o });
      assert.equal(gaps.filter((g) => /Dropped out/.test(g.title)).length, 2);
      assert.ok(gaps.every((g) => g.impact === "high" || g.area !== "ai"), "drops rank above the rest");
      await ai.removeQuery("msat mock test ONLINE");
      assert.equal((await ai.listQueries()).length, 1);
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(settings.search, savedSearch);
      settings.ai.openai.apiKey = savedKey;
    }
  });

  it("offers a parent guide for searches we're close on, and reads published guides for posts", async () => {
    const { findGaps } = await import("../src/searchGaps.mjs");
    const gaps = findGaps({ configured: { google: true, bing: true }, counts: { problems: 0, inspected: 0, indexed: 0 }, engines: {}, searchData: { opportunities: [{ key: "imo class 5 syllabus", position: 8, impressions: 300, clicks: 3 }], pages: [] } });
    const g = gaps.find((x) => x.area === "content");
    assert.deepEqual(g.action, { kind: "idea", query: "imo class 5 syllabus", guide: true });
    const { loadGuides } = await import("../src/facts.mjs");
    const realFetch = globalThis.fetch;
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return Response.json([{ slug: "imo-class-5-guide", title: "How to prepare for IMO Class 5", description: "d", examFamilies: [{ name: "IMO", slug: "imo" }] }]);
    };
    try {
      const guides = await loadGuides();
      assert.equal(guides[0].slug, "imo-class-5-guide");
      assert.ok(urls[0].endsWith("/api/v1/public/guides"), "the public guides endpoint next to the catalog");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  t("turns a search into an idea post on the next free day, linking its page", async () => {
    const { searchIdea } = await import("../src/searchGaps.mjs");
    const post = await searchIdea({ query: "imo class 5 syllabus", url: "https://skillstar.in/exam-prep/imo/class-5/" });
    assert.equal(post.status, "idea");
    assert.equal(post.linkPath, "/exam-prep/imo/class-5");
    assert.equal(post.theme, "exam");
    assert.ok(Date.parse(post.date) > Date.now(), "a future day, so ✨ Make this week's posts picks it up");
    const next = await searchIdea({ query: "olympiad tips for parents" });
    assert.notEqual(next.date.slice(0, 10), post.date.slice(0, 10), "one idea per free day");
    assert.equal(next.linkPath, null);
    await assert.rejects(searchIdea({ query: " " }), /Which search/);
    await queue.deletePost(post.id);
    await queue.deletePost(next.id);
  });
});

describe("feedback from families", () => {
  const item = (id, kind, more = {}) => ({ id, kind, message: "", score: null, liked: "", improve: "", platform: "android", appVersion: "1.3.0 (31)", at: "2026-12-30T10:00:00Z", ...more });

  it("lists what SkillStar sends, ticks one off and keeps nothing but the tick", async () => {
    const { feedbackOverview, setFeedbackDone } = await import("../src/feedback.mjs");
    const { col } = await import("../src/db.mjs");
    assert.equal((await feedbackOverview()).connected, false);
    const calls = [];
    const restore = mockSkillStar({
      "GET /studio/feedback": () => ({
        survey: { responses: 3, nps: 33, promoters: 2, passives: 0, detractors: 1 },
        items: [item("n1", "suggestion", { message: "More puzzles", userId: "u1" }), item("s1", "survey", { score: 9, liked: "Baba" })],
      }),
    }, calls);
    try {
      const all = await feedbackOverview({ filter: "all" });
      assert.deepEqual(all.items.map((i) => [i.id, i.kind, i.done]), [["n1", "suggestion", false], ["s1", "survey", false]]);
      assert.equal(all.survey.nps, 33);
      assert.ok(!("userId" in all.items[0]), "only the fields we know are passed on");
      await setFeedbackDone("n1", true);
      await setFeedbackDone("n1", true);
      const fresh = await feedbackOverview();
      assert.deepEqual(fresh.items.map((i) => i.id), ["s1"]);
      assert.deepEqual([fresh.counts.new, fresh.counts.done, fresh.counts.all], [1, 1, 2]);
      const saved = await (await col("family_feedback_done")).find({}).toArray();
      assert.deepEqual(saved.map((d) => Object.keys(d).sort()), [["_id", "at"]]);
      await setFeedbackDone("n1", false);
      assert.equal((await feedbackOverview()).counts.new, 2);
      assert.ok(calls.every((c) => c.method === "GET"), "the Studio only reads feedback");
    } finally {
      restore();
    }
  });
});

describe("google play reviews", () => {
  const PKG = "in.skillstar.app";
  const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}/reviews`;
  const review = (id, { stars = 5, text = "Lovely app", at = 1_793_000_000, reply = null, version = "1.0.0", original } = {}) => ({
    reviewId: id,
    authorName: "Asha K",
    comments: [
      { userComment: { text, ...(original ? { originalText: original } : {}), lastModified: { seconds: String(at) }, starRating: stars, reviewerLanguage: original ? "ml" : "en", appVersionName: version, androidOsVersion: 14, deviceMetadata: { productName: "Pixel 8" } } },
      ...(reply ? [{ developerComment: { text: reply.text, lastModified: { seconds: String(reply.at) } } }] : []),
    ],
  });

  async function withPlay(fn, handler) {
    const { generateKeyPairSync } = await import("node:crypto");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const key = JSON.stringify({ type: "service_account", client_email: "play@test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
    const saved = { play: { ...(settings.play || {}) }, search: { ...settings.search }, edit: settings.ai.edit.provider, text: settings.ai.textProvider };
    const realFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      calls.push({ method: opts.method || "GET", url: u, body: opts.body });
      if (u === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "tok", expires_in: 3600 });
      // Only Play is faked: anything else (the copy rules' catalog lookup) behaves as usual.
      if (!u.startsWith("https://androidpublisher.googleapis.com/")) return realFetch(url, opts);
      return handler(u, opts);
    };
    settings.play = { enabled: true, key, package: PKG };
    settings.search.time = "06:30";
    settings.ai.edit.provider = "anthropic";
    try {
      await fn(calls);
    } finally {
      globalThis.fetch = realFetch;
      settings.play = saved.play;
      Object.assign(settings.search, saved.search);
      settings.ai.edit.provider = saved.edit;
      settings.ai.textProvider = saved.text;
    }
  }

  it("reads Play's review format", async () => {
    const { fromPlay, needsReply } = await import("../src/reviews.mjs");
    const r = fromPlay(review("r1", { stars: 2, text: "Too hard", original: "വളരെ ബുദ്ധിമുട്ട്", reply: { text: "Thanks", at: 1_792_000_000 } }));
    assert.equal(r.rating, 2);
    assert.equal(r.originalText, "വളരെ ബുദ്ധിമുട്ട്");
    assert.equal(r.device, "Pixel 8");
    assert.equal(r.osVersion, "14");
    assert.equal(needsReply(r), true, "they wrote after our reply");
    assert.equal(needsReply({ ...r, reply: { text: "x", at: new Date(1_794_000_000_000) } }), false);
  });

  t("collects every page, keeps edits as history, and waits a day after a failure", async () => {
    const rv = await import("../src/reviews.mjs");
    const db = await getDb();
    await db.collection("play_reviews").deleteMany({});
    await db.collection("markers").deleteOne({ _id: "play-reviews-sync" });
    let pages = { "": { reviews: [review("a", { stars: 1, text: "Crashes on login" })], tokenPagination: { nextPageToken: "p2" } }, p2: { reviews: [review("b")] } };
    let failing = false;
    await withPlay(async (calls) => {
      const first = await rv.syncReviews({ draft: false });
      assert.deepEqual(first, { seen: 2, added: 2, changed: 0 });
      assert.ok(calls.some((c) => c.url.includes("token=p2")), "follows the next page");
      assert.ok(calls.every((c) => !c.url.includes("reviews") || c.url.includes("translationLanguage=en")));
      // The reviewer edits: 1★ → 4★.
      pages = { "": { reviews: [review("a", { stars: 4, text: "Fixed now, thanks", at: 1_793_100_000 })] } };
      const second = await rv.syncReviews({ draft: false });
      assert.equal(second.changed, 1);
      const a = await db.collection("play_reviews").findOne({ _id: "a" });
      assert.equal(a.rating, 4);
      assert.deepEqual(a.history.map((h) => [h.rating, h.text]), [[1, "Crashes on login"]]);
      assert.ok((await rv.nextReviewsSync()) > new Date(), "synced: next one is the next daily slot");
      failing = true;
      await db.collection("markers").deleteOne({ _id: "play-reviews-sync" });
      await assert.rejects(rv.syncReviews({ draft: false }), /permission/);
      assert.ok((await rv.nextReviewsSync()) > new Date(), "a failure is retried tomorrow, not every minute");
      const o = await rv.reviewsOverview({ filter: "all" });
      assert.match(o.lastError, /permission/);
      assert.equal(o.counts.total, 2);
      assert.equal(o.counts.average, 4.5);
    }, (u) => {
      if (failing) return Response.json({ error: { message: "The caller does not have permission" } }, { status: 403 });
      const tok = new URL(u).searchParams.get("token") || "";
      return Response.json(pages[tok]);
    });
  });

  t("drafts a short, checked reply and tags the review; never sends by itself", async () => {
    const rv = await import("../src/reviews.mjs");
    const db = await getDb();
    await db.collection("play_reviews").deleteMany({});
    await db.collection("markers").deleteOne({ _id: "play-reviews-sync" });
    const asked = [];
    const replies = ["x".repeat(400), "Sorry the test froze, and thank you for telling us. Please email support@skillstar.in so we can look into it."];
    const ask = async ({ system, text }) => {
      asked.push({ system, text });
      return { reply: replies.shift(), tags: ["bug", "made-up-tag"], summary: "Test froze", urgent: true };
    };
    await withPlay(async (calls) => {
      const r = await rv.syncReviews({ ask });
      assert.equal(r.drafted, 1, "new reviews get a draft when an AI is set up");
      assert.equal(asked.length, 2, "a reply over 350 characters is asked again");
      assert.ok(!asked.some((a) => /Asha/.test(a.system + a.text)), "the reviewer's name never goes to the AI");
      assert.match(asked[0].text, /Stars: 1\/5/);
      const doc = await db.collection("play_reviews").findOne({ _id: "c" });
      assert.deepEqual(doc.tags, ["bug"]);
      assert.equal(doc.urgent, true);
      assert.equal(doc.draft.checks.ok, true, JSON.stringify(doc.draft.checks));
      assert.ok(!calls.some((c) => c.url.endsWith(":reply")), "drafting never posts");
      const bad = await rv.saveDraft("c", "ബാബയോട് ചോദിക്കൂ!");
      assert.equal(bad.checks.ok, false, "the copy rules apply to replies (Baba is ബബ)");
    }, () => Response.json({ reviews: [review("c", { stars: 1, text: "The test froze" })] }));
  });

  t("sends a reply only when it passes the checks, once", async () => {
    const rv = await import("../src/reviews.mjs");
    const db = await getDb();
    await db.collection("play_reviews").deleteMany({});
    await db.collection("play_reviews").insertOne({ _id: "d", rating: 5, text: "Kids love it", writtenAt: new Date(Date.now() - 60_000), draft: { text: "draft" } });
    let release;
    const gate = new Promise((r) => (release = r));
    await withPlay(async (calls) => {
      await assert.rejects(rv.sendReply("d", "y".repeat(351)), /allows 350/);
      await assert.rejects(rv.sendReply("d", "Guaranteed full marks with SkillStar!"), /results/);
      await assert.rejects(rv.sendReply("d", "  "), /Write a reply/);
      assert.equal(calls.filter((c) => c.url.endsWith(":reply")).length, 0);
      const first = rv.sendReply("d", "Thank you! We're so glad your children enjoy it.");
      await new Promise((r) => setTimeout(r, 20));
      await assert.rejects(rv.sendReply("d", "Thank you again!"), /already being sent/, "a double click never posts twice");
      release();
      const sent = await first;
      assert.equal(sent.reply.text, "Thank you! We're so glad your children enjoy it.");
      const post = calls.find((c) => c.url.endsWith(":reply"));
      assert.equal(post.url, `${API}/d:reply`);
      assert.deepEqual(JSON.parse(post.body), { replyText: "Thank you! We're so glad your children enjoy it." });
      const doc = await db.collection("play_reviews").findOne({ _id: "d" });
      assert.equal(doc.draft, undefined);
      assert.equal(doc.sending, undefined);
      const o = await rv.reviewsOverview({ filter: "needs" });
      assert.equal(o.counts.needsReply, 0);
      assert.equal(o.counts.replyRate, 100);
    }, async (u, opts) => {
      if (u.endsWith(":reply")) {
        await gate;
        return Response.json({ result: { replyText: JSON.parse(opts.body).replyText, lastEdited: { seconds: String(Math.floor(Date.now() / 1000)) } } });
      }
      return Response.json({});
    });
  });
});

describe("Plan tab page", () => {
  // The page has no build step, so its talent card is lifted out of web/app.js and fed the
  // server's own shape: a field the server doesn't send once left the whole tab empty.
  it("draws Talent Exam editions from what the server sends, with or without slots", async () => {
    const { talentExamOut } = await import("../src/studio.mjs");
    const src = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
    const code = src.slice(src.indexOf("const utcDay ="), src.indexOf("function communityCard"));
    const talentRows = new Function("esc", `${code}; return talentRows;`)((x) => String(x ?? ""));
    const edition = { slug: "stse", title: "STSE", phase: "registration_open", registrationFeeCredits: 50, classes: [{ class: "Grade 1" }], registrationOpensAt: "2026-11-14T15:30:00", registrationClosesAt: "2027-01-10T15:30:00" };
    const draw = (slots) => talentRows({ site: "https://skillstar.in", talentExams: [talentExamOut({ ...edition, slots })] })[0];
    assert.match(draw([{ startsAt: "2027-01-01T04:30:00" }, { startsAt: "2027-01-10T04:30:00" }]), /2 slots, 1 Jan 2027 – 10 Jan 2027/);
    assert.match(draw([]), /no slots yet/);
  });
});

describe("social media plan", () => {
  t("is consistent: pillars add up, every slot names a real pillar and template, the view is plain JSON", async () => {
    const plan = await import("../src/socialPlan.mjs");
    const { POSTER_TEMPLATES } = await import("../src/templates/posters.mjs");
    assert.equal(plan.PILLARS.reduce((n, p) => n + p.share, 0), 100);
    const days = plan.WEEK.map((s) => s.day);
    assert.deepEqual([...new Set(days)].sort(), [0, 1, 2, 3, 4, 5, 6], "a slot every day, Sunday too");
    const slotIds = plan.WEEK.map((s) => s.id);
    assert.equal(new Set(slotIds).size, slotIds.length, "slot ids are unique");
    const keys = plan.WEEK.map((s) => `${s.day} ${s.time}`);
    assert.equal(new Set(keys).size, keys.length, "never two slots at the same day and time");
    assert.ok(plan.WEEK.filter((s) => s.day === 6).length === 2 && plan.WEEK.filter((s) => s.day === 3).length === 2, "two slots on Wednesday and Saturday");
    assert.ok(!plan.WEEK.some((s) => s.pillar === "family"), "Our family left the weekly rhythm (owner's request 2026-11-14)");
    assert.ok(plan.PILLARS.find((p) => p.id === "family").onDemand, "...but the family template stays for posts on request");
    const gk = plan.WEEK.find((s) => s.pillar === "gk");
    assert.ok(gk && gk.kind === "video" && gk.platforms.includes("youtube"), "a weekly Did-you-know reel that is also a YouTube Short");
    assert.match(gk.brief({ gk: "space" }), /parents/i);
    assert.match(gk.brief({ gk: "space" }), /never a video aimed at children/);
    assert.deepEqual(plan.WEEK.filter((s) => s.content).map((s) => [s.day, s.time]), [[3, "13:00"], [6, "18:00"]], "blog A on Wednesday, blog B on Saturday evening");
    for (const s of [...Object.values(plan.CHALLENGE_SLOTS), ...Object.values(plan.DAY_SLOTS), ...Object.values(plan.TALENT_SLOTS)]) {
      assert.ok(s.template === "reel" || POSTER_TEMPLATES[s.template], s.template);
      assert.ok(plan.PILLARS.some((p) => p.id === s.pillar), s.pillar);
    }
    assert.match(plan.CHALLENGE_SLOTS.launch.brief({ challenge: null }), /Never ask for likes, follows or shares/);
    for (const s of plan.WEEK) {
      assert.ok(plan.PILLARS.some((p) => p.id === s.pillar), s.pillar);
      assert.ok(s.template === "reel" || POSTER_TEMPLATES[s.template], s.template);
      assert.ok(plan.ACTIONS[s.action], `${s.id} asks for one thing`);
      if (s.poll) assert.equal(s.pillar, "puzzle", "story polls are for puzzles");
      assert.match(s.time, /^\d{2}:\d{2}$/);
      for (const p of s.platforms) assert.ok(queue.PLATFORMS.includes(p), p);
    }
    const ids = plan.CHECKLIST.map((i) => i.id);
    assert.equal(new Set(ids).size, ids.length, "checklist ids are unique");
    const view = plan.planView();
    assert.deepEqual(JSON.parse(JSON.stringify(view)), view);
    assert.ok(view.week.every((s) => typeof s.brief === "string" && s.brief.length > 20));
  });

  t("plan_week follows the weekly rhythm: own time, format and platforms per day, one ask each, numbered series", async () => {
    const { planWeek } = await import("../src/planner.mjs");
    const { WEEK } = await import("../src/socialPlan.mjs");
    // A Wednesday in a plain week (4th Monday, no important day): plans that whole week.
    const r = await planWeek({ start: "2099-03-25" });
    assert.equal(r.start, "2099-03-23");
    assert.equal(r.created.length, WEEK.length);
    for (const c of r.created) {
      const post = await queue.getPost(c.id);
      const slot = WEEK.find((s) => s.id === post.slot);
      assert.ok(slot, `post ${post.title} names its slot`);
      assert.equal(new Date(`${post.date.slice(0, 10)}T00:00:00Z`).getUTCDay(), slot.day);
      assert.ok(post.date.endsWith(`T${slot.time}:00+05:30`), `${post.date} vs ${slot.time}`);
      assert.deepEqual(post.platforms, slot.platforms);
      assert.equal(post.kind, slot.kind);
      assert.equal(post.status, "idea");
    }
    const friday = r.created.find((c) => c.date.startsWith("2099-03-27"));
    const sunday = r.created.find((c) => c.date.startsWith("2099-03-29"));
    assert.ok(sunday, "a Sunday post");
    assert.match(sunday.title, /^Practice sheet: Class \d+ /);
    // Friday's reel gives its own answer now (owner's choice 2026-11-23): never "answer on Sunday".
    assert.match(friday.brief, /The answer is IN the reel/);
    assert.doesNotMatch(friday.brief, /answer on Sunday\)/);
    for (const c of r.created) assert.match(c.brief, /One action: /, `${c.title} names its one ask`);
    const monday = await queue.getPost(r.created.find((c) => c.date.startsWith("2099-03-23T19:30")).id);
    assert.equal(monday.wantsPoll, true);
    assert.equal(monday.action, "answer");
    // The next week's Monday puzzle is the series' next number.
    const next = await planWeek({ start: "2099-03-30" });
    const monday2 = await queue.getPost(next.created.find((c) => c.date.startsWith("2099-03-30T19:30")).id);
    assert.equal(monday2.series.number, monday.series.number + 1);
    assert.match(monday2.brief, new RegExp(`Puzzle of the week #${monday2.series.number}`));
    // The blog posts belong to the week's content items (planned: no token here).
    const wed = (await queue.listPosts({ from: "2099-03-25T00:00:00+05:30", to: "2099-03-25T23:59:59+05:30" }));
    assert.deepEqual(wed.map((p) => p.slot), ["wed-blog", "wed-gk"], "two slots on Wednesday, in time order");
    assert.equal(wed[0].contentId, "c-2099-03-25-blog-a");
    assert.deepEqual(r.content.map((c) => c.kind).sort(), ["blog", "blog", "guide", "newsletter"]);
    // A second run skips the slots it already filled.
    assert.equal((await planWeek({ start: "2099-03-23" })).created.length, 0);
  });

  t("checklist: ticks are saved, unknown items refused, the profile kit ticks itself", async () => {
    const { setChecklistItem, checklistStatus } = await import("../src/planStore.mjs");
    let s = await setChecklistItem("mail-alias", true);
    assert.equal(s.items.find((i) => i.id === "mail-alias").done, true);
    s = await setChecklistItem("mail-alias", false);
    assert.equal(s.items.find((i) => i.id === "mail-alias").done, false);
    await assert.rejects(setChecklistItem("nope", true), /Unknown checklist item/);
    assert.equal((await checklistStatus()).items.find((i) => i.id === "profile-kit").done, false);

    const { makeProfileKit, latestProfileKit } = await import("../src/profileKit.mjs");
    const { closeBrowser } = await import("../src/render.mjs");
    const kit = await makeProfileKit();
    await closeBrowser();
    assert.deepEqual(kit.files.map((f) => [f.kit, f.width, f.height]), [["avatar", 1080, 1080], ["youtube-banner", 2560, 1440], ["facebook-cover", 1640, 624], ["linkedin-cover", 1128, 191]]);
    assert.ok(kit.files.every((f) => !f.missingImages.length));
    assert.equal((await latestProfileKit()).length, 4);
    const item = (await checklistStatus()).items.find((i) => i.id === "profile-kit");
    assert.equal(item.done, true);
    assert.equal(item.doneBy, "studio");
  });

  t("puzzle template: checks its options and answer, renders both slides", async () => {
    const { renderPoster } = await import("../src/poster.mjs");
    const { closeBrowser } = await import("../src/render.mjs");
    const data = { question: "What is 7 × 8?", options: [{ key: "A", text: "54" }, { key: "B", text: "56" }], cls: "Class 3", subject: "Maths" };
    await assert.rejects(renderPoster({ template: "puzzle", data: { ...data, options: [{ key: "A", text: "1" }] } }), /2-4 options/);
    await assert.rejects(renderPoster({ template: "puzzle", data: { ...data, reveal: true, answer: "C" } }), /answer = one of/);
    const q = await renderPoster({ template: "puzzle", formats: ["portrait", "story"], name: "puzzle-test", data });
    const a = await renderPoster({ template: "puzzle", formats: ["portrait"], name: "puzzle-test-answer", data: { ...data, reveal: true, answer: "b", explanation: "7 × 8 = 56." } });
    await closeBrowser();
    assert.equal(q.files.length, 2);
    assert.equal(a.files[0].height, 1350);
    assert.ok([...q.files, ...a.files].every((f) => !f.missingImages.length));
  });
});

describe("📣 SkillStar community (phase 4)", () => {
  // SkillStar's public API, mocked: the Studio only reads it (never writes to SkillStar).
  const soon = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 19); // naive UTC, like the API
  const api = {
    "/api/v1/public/challenges": [
      { slug: "shape-hunt", title: "Shape hunt", kind: "creative", summary: "Find shapes at home.", howToEnter: "Post a photo and tag @skillstar.in", rules: "One entry per family.", platforms: ["instagram"], aiAllowed: false, prizeCredits: 50, maxWinners: 3, startsAt: soon(-1), endsAt: soon(10), phase: "open", winners: 0 },
      { slug: "number-riddle", title: "Number riddle", kind: "puzzle", summary: "s", howToEnter: "h", rules: "r", platforms: [], aiAllowed: true, prizeCredits: 20, maxWinners: 1, startsAt: soon(-9), endsAt: soon(-2), phase: "judging", winners: 0 },
      { slug: "old-one", title: "Old one", kind: "puzzle", phase: "closed", startsAt: soon(-30), endsAt: soon(-20), winners: 1 },
    ],
    "/api/v1/public/newsletters": [
      { slug: "october", subject: "October at SkillStar", preheader: "p", sentAt: "2026-10-30T10:00:00" },
      { slug: "november", subject: "November at SkillStar", preheader: "p", sentAt: "2026-11-06T10:00:00" },
    ],
    "/api/v1/public/guides?kind=blog": [{ slug: "why-puzzles", title: "Why puzzles help", description: "d" }],
    "/api/v1/public/talent-exams": [
      {
        slug: "stse-winter", title: "SkillStar Talent Search Exam - Winter", phase: "registration_open", description: "Our first edition.",
        registrationOpensAt: soon(-1), registrationClosesAt: soon(12), slots: [{ label: "Sat", startsAt: soon(14), full: false }],
        classes: [{ class: "Grade 3" }, { class: "Grade 4" }], registrationFeeCredits: 20, questionCount: 50, durationMinutes: 60,
        marksCorrect: 4, negativeMarks: 1, passPercent: 40, prizeCredits: [100, 50, 20],
        toppers: [{ class: "Grade 3", toppers: [{ rank: 1, name: "Asha N." }] }],
      },
      { slug: "stse-autumn", title: "Autumn", phase: "results_out", slots: [], classes: [], toppers: [] },
    ],
  };
  const mock = (calls, { fail = false } = {}) => async (url, opts) => {
    const u = new URL(String(url));
    calls.push({ path: u.pathname + u.search, method: opts?.method || "GET" });
    if (fail) throw new Error("offline");
    return Response.json(api[u.pathname + u.search] ?? []);
  };

  it("loads live challenges, newsletters and blog posts from the public API, keeping the last list on failure", async () => {
    const { loadBlog, loadChallenges, loadNewsletters } = await import("../src/facts.mjs");
    const realFetch = globalThis.fetch;
    const calls = [];
    try {
      globalThis.fetch = mock(calls);
      const ch = await loadChallenges({ refresh: true });
      assert.deepEqual(ch.map((c) => c.slug), ["shape-hunt", "number-riddle"], "closed challenges are left out");
      assert.equal((await loadNewsletters({ refresh: true })).length, 2);
      assert.equal((await loadBlog({ refresh: true }))[0].slug, "why-puzzles");
      assert.deepEqual(calls.map((c) => c.path).sort(), ["/api/v1/public/challenges", "/api/v1/public/guides?kind=blog", "/api/v1/public/newsletters"]);
      assert.ok(calls.every((c) => c.method === "GET"), "read-only");
      await loadChallenges();
      assert.equal(calls.length, 3, "cached for an hour");
      globalThis.fetch = mock(calls, { fail: true });
      assert.equal((await loadChallenges({ refresh: true })).length, 2, "SkillStar down: the last list stays");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  t("puts them in studio_brief with link paths, and makes a challenge into an idea (never approved)", async () => {
    const { brief, challengeIdea, community } = await import("../src/studio.mjs");
    const realFetch = globalThis.fetch;
    globalThis.fetch = mock([]);
    const { loadBlog, loadChallenges, loadNewsletters } = await import("../src/facts.mjs");
    await Promise.all([loadChallenges({ refresh: true }), loadNewsletters({ refresh: true }), loadBlog({ refresh: true })]);
    try {
      const b = await brief();
      const hunt = b.challenges.find((c) => c.slug === "shape-hunt");
      assert.equal(hunt.linkPath, "/challenges/shape-hunt");
      assert.deepEqual([hunt.prizeCredits, hunt.maxWinners, hunt.endsAt], [50, 3, api["/api/v1/public/challenges"][0].endsAt], "prize and dates exactly as the API says");
      assert.match(b.challengesNote, /never invent/);
      assert.deepEqual(b.newsletters.map((n) => n.linkPath), ["/newsletter/november", "/newsletter/october"], "newest first");
      assert.deepEqual(b.blog, [{ title: "Why puzzles help", description: "d", linkPath: "/blog/why-puzzles" }]);
      const c = await community();
      assert.equal(c.admin.newNewsletter, `${settings.siteUrl}/admin/newsletters/new`);
      assert.equal(c.admin.challenges, `${settings.siteUrl}/admin/challenges`);

      const post = await challengeIdea({ slug: "shape-hunt" });
      assert.equal(post.status, "idea");
      assert.equal(post.linkPath, "/challenges/shape-hunt");
      assert.match(post.brief, /"prizeCredits":50/);
      assert.ok(Date.parse(post.date) < Date.parse(`${hunt.endsAt}Z`), "before it closes");
      await assert.rejects(challengeIdea({ slug: "number-riddle" }), /judging/);
      await assert.rejects(challengeIdea({ slug: "old-one" }), /isn't upcoming or open/);
      await queue.deletePost(post.id);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  t("brings open Talent Exam editions into studio_brief (never toppers) and makes one into an idea", async () => {
    const { brief, talentExamIdea } = await import("../src/studio.mjs");
    const { loadTalentExams } = await import("../src/facts.mjs");
    const realFetch = globalThis.fetch;
    globalThis.fetch = mock([]);
    try {
      assert.deepEqual((await loadTalentExams({ refresh: true })).map((e) => e.slug), ["stse-winter"], "results-out editions are left out");
      const b = await brief();
      const stse = b.talentExams[0];
      assert.equal(stse.linkPath, "/talent-exam");
      assert.deepEqual([stse.registrationFeeCredits, stse.prizeCredits, stse.classes], [20, [100, 50, 20], ["Grade 3", "Grade 4"]]);
      assert.equal(JSON.stringify(b.talentExams).includes("Asha"), false, "a child's name never reaches the brief");
      assert.match(b.talentExamsNote, /never give credits a rupee value/);
      assert.match(b.talentExamsNote, /cash or voucher prizes exactly as given/);
      const post = await talentExamIdea({ slug: "stse-winter" });
      assert.equal(post.status, "idea");
      assert.equal(post.linkPath, "/talent-exam");
      assert.ok(Date.parse(post.date) < Date.parse(`${stse.registrationClosesAt}Z`), "before registration closes");
      await assert.rejects(talentExamIdea({ slug: "stse-autumn" }), /isn't announced or open/);
      await queue.deletePost(post.id);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// ── SkillStar content, challenges, important days (owner's request 2026-11-14) ──────────────
// SkillStar's Studio API is mocked: requests to the API base are answered here, everything else
// goes to the real fetch (which fails fast: the catalog URL points nowhere).
function mockSkillStar(routes, calls = []) {
  const realFetch = globalThis.fetch;
  const base = "https://skillstar.test/api/v1";
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (!u.startsWith(base)) return realFetch(url, opts);
    const path = u.slice(base.length);
    const method = opts.method || "GET";
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ method, path, body, auth: opts.headers?.Authorization });
    for (const [key, fn] of Object.entries(routes)) {
      const [m, p] = key.split(" ");
      const match = new RegExp(`^${p}$`).exec(path);
      if (m === method && match) {
        const r = await fn({ body, match, path });
        if (r instanceof Response) return r;
        return Response.json(r ?? {});
      }
    }
    return Response.json({ detail: `no mock for ${method} ${path}` }, { status: 404 });
  };
  settings.skillstar = { api: base, token: "sst_test_token" };
  return () => {
    globalThis.fetch = realFetch;
    settings.skillstar = { api: base, token: "" };
  };
}

describe("SkillStar Studio API client", () => {
  it("sends the token to /studio/*, explains errors, and refuses without a token", async () => {
    const { skillstar, connected, CONNECT_HELP } = await import("../src/skillstar.mjs");
    const calls = [];
    const restore = mockSkillStar({
      "GET /studio/ping": () => ({ ok: true, label: "Studio" }),
      "POST /studio/guides": () => Response.json({ detail: [{ loc: ["body", "title"], msg: "too short" }] }, { status: 422 }),
      "GET /studio/members/BAD22222": () => Response.json({ detail: "Unknown", code: "studio_token_invalid" }, { status: 401 }),
    }, calls);
    try {
      assert.equal(connected(), true);
      assert.deepEqual(await skillstar.ping(), { ok: true, label: "Studio" });
      assert.equal(calls[0].auth, "Bearer sst_test_token");
      await assert.rejects(skillstar.createGuide({ title: "x" }), /title: too short/);
      await assert.rejects(skillstar.member("BAD22222"), (e) => e.status === 401 && /admin\/studio-connection/.test(e.message));
    } finally {
      restore();
    }
    assert.equal(connected(), false);
    await assert.rejects(skillstar.ping(), (e) => e.message === CONNECT_HELP);
  });
});

describe("📰 content plan rhythm", () => {
  t("blog A Wed, guide Thu (exam guide and app how-to in turn), blog B Sat, digest Sun, challenge on the first Monday", async () => {
    const { contentSlotsForWeek, weekIndex } = await import("../src/content.mjs");
    const exam = { name: "IMO", slug: "imo" };
    // 2099-06-01 is the first Monday of June 2099.
    const first = contentSlotsForWeek("2099-06-01", { exam });
    const byKind = Object.fromEntries(first.map((i) => [i.slot, i]));
    assert.equal(byKind["blog-a"].plannedFor, "2099-06-03T07:00:00+05:30");
    assert.equal(byKind.guide.plannedFor, "2099-06-04T07:00:00+05:30");
    assert.equal(byKind["blog-b"].plannedFor, "2099-06-06T07:00:00+05:30");
    assert.equal(byKind.digest.plannedFor, "2099-06-07T17:00:00+05:30");
    const ch = byKind.challenge;
    assert.ok(ch, "a challenge on the first Monday");
    assert.deepEqual([ch.startsAt, ch.endsAt, ch.resultsOn], ["2099-06-01T19:30:00+05:30", "2099-06-08T19:30:00+05:30", "2099-06-15T19:30:00+05:30"], "open 7 days, the answer the Monday after it closes");
    assert.ok(!contentSlotsForWeek("2099-06-08", { exam }).some((i) => i.kind === "challenge"), "only the first Monday");
    const kinds = ["2099-06-01", "2099-06-08", "2099-06-15", "2099-06-22"].map((m) => contentSlotsForWeek(m, { exam }).find((i) => i.kind === "guide").guideKind);
    assert.ok(kinds.includes("exam") && kinds.includes("app"));
    for (let i = 1; i < kinds.length; i += 1) assert.notEqual(kinds[i], kinds[i - 1], "exam guide and app guide alternate");
    assert.equal(weekIndex("2099-06-08") - weekIndex("2099-06-01"), 1);
    // Ids are fixed per slot: planning twice never doubles anything.
    assert.deepEqual(contentSlotsForWeek("2099-06-01", { exam }).map((i) => i._id), first.map((i) => i._id));
  });

  t("an important day takes a blog slot; science news only with a web search, and never without sources", async () => {
    const { BLOG_TOPICS, contentSlotsForWeek, findNews } = await import("../src/content.mjs");
    const days = [{ name: "Children's Day", date: "2099-11-14", note: "Nehru's birthday." }]; // a Saturday
    const week = contentSlotsForWeek("2099-11-09", { days });
    assert.equal(week.find((i) => i.slot === "blog-b").topicFamily, "day");
    assert.notEqual(week.find((i) => i.slot === "blog-a").topicFamily, "day");
    assert.deepEqual(week.find((i) => i.kind === "newsletter").days.map((d) => d.name), ["Children's Day"], "the digest has a Days this week part");
    // Over many weeks, no news family is planned without a search provider.
    const newsIdx = BLOG_TOPICS.findIndex((f) => f.id === "news");
    assert.ok(newsIdx >= 0);
    for (let w = 0; w < 30; w += 1) {
      const monday = new Date(Date.UTC(2100, 0, 4 + w * 7)).toISOString().slice(0, 10);
      assert.ok(!contentSlotsForWeek(monday, { newsOk: false }).some((i) => i.topicFamily === "news"));
    }
    assert.ok(Array.from({ length: 30 }, (_, w) => new Date(Date.UTC(2100, 0, 4 + w * 7)).toISOString().slice(0, 10)).some((m) => contentSlotsForWeek(m, { newsOk: true }).some((i) => i.topicFamily === "news")));
    await assert.rejects(findNews({ search: async () => ({ text: "Something happened.", urls: [] }) }), /without sources/);
    const ok = await findNews({ search: async () => ({ text: "ISRO launched a satellite.", urls: ["https://www.isro.gov.in/news", "not a url"] }) });
    assert.deepEqual(ok.urls, ["https://www.isro.gov.in/news"]);
  });

  t("✅ Approve: it goes out by itself at its planned time, once; a failure waits 15 minutes; checks must pass", async () => {
    const content = await import("../src/content.mjs");
    const db = await getDb();
    const past = "2000-01-05T07:00:00+05:30";
    const future = "2099-12-30T07:00:00+05:30";
    const base = { kind: "blog", slot: "blog-a", topic: "Calm mornings", title: "Calm mornings", status: "drafted", weekOf: "2000-01-03", history: [], createdAt: new Date(), updatedAt: new Date() };
    await db.collection("content").insertMany([
      { ...base, _id: "c-test-due", plannedFor: past, skillstarId: "g9" },
      { ...base, _id: "c-test-later", plannedFor: future, skillstarId: "g9" },
      { ...base, _id: "c-test-badchecks", plannedFor: past, skillstarId: "g8" },
      { ...base, _id: "c-test-fails", plannedFor: past, skillstarId: "g7" },
    ]);
    let published = 0;
    const restore = mockSkillStar({
      "GET /studio/guides/g[0-9]": ({ path }) => ({ id: path.split("/").pop(), checks: path.endsWith("g8") ? { ok: false, errors: ["The description is too short."], warnings: [] } : { ok: true, errors: [], warnings: [] } }),
      "POST /studio/guides/g9/publish": async () => {
        published += 1;
        await new Promise((r) => setTimeout(r, 30));
        return { id: "g9", slug: "calm-mornings", status: "published" };
      },
      "POST /studio/guides/g7/publish": () => Response.json({ detail: "SkillStar is down", code: "boom" }, { status: 503 }),
    });
    try {
      await assert.rejects(content.approveItem("c-test-badchecks"), /description is too short/, "SkillStar's checks must pass before approving");
      // Two clicks at once approve once.
      const twice = await Promise.allSettled([content.approveItem("c-test-due"), content.approveItem("c-test-due")]);
      assert.equal(twice.filter((x) => x.status === "fulfilled").length, 1);
      await content.approveItem("c-test-later");
      await content.approveItem("c-test-fails");
      assert.equal((await content.getItem("c-test-due")).status, "approved");
      // Only what's due goes out; the future one waits for its time.
      assert.deepEqual((await content.dueItems()).map((i) => i.id).sort(), ["c-test-due", "c-test-fails"]);
      assert.equal((await content.nextApprovedAt()).getTime(), Date.parse(past));
      const logs = [];
      const done = await Promise.all([content.publishDueContent({ log: (l) => logs.push(l) }), content.publishDueContent()]);
      assert.equal(published, 1, "published once, even with two scheduler runs at once");
      assert.deepEqual(done.flat().map((r) => r.id), ["c-test-due"]);
      assert.equal((await content.getItem("c-test-due")).status, "published");
      // A failure stays approved, says why, and waits 15 minutes before the next try.
      const failed = await content.getItem("c-test-fails");
      assert.equal(failed.status, "approved");
      assert.match(failed.lastError, /SkillStar is down/);
      assert.ok(logs.some((l) => /trying again in 15 minutes/.test(l)));
      assert.deepEqual((await content.dueItems()).map((i) => i.id), [], "not due again until 15 minutes pass");
      assert.deepEqual((await content.dueItems(new Date(Date.now() + 16 * 60_000))).map((i) => i.id), ["c-test-fails"]);
      // Failing for more than an hour: still retried, but it no longer keeps the host awake.
      const later = Date.parse((await content.getItem("c-test-later")).plannedFor);
      await db.collection("content").updateOne({ _id: "c-test-fails" }, { $set: { nextTryAt: new Date(Date.parse(past) + 30 * 60_000) } });
      assert.equal((await content.nextApprovedAt()).getTime(), Date.parse(past) + 30 * 60_000);
      await db.collection("content").updateOne({ _id: "c-test-fails" }, { $set: { nextTryAt: new Date(Date.parse(past) + 2 * 3_600_000) } });
      assert.equal((await content.nextApprovedAt()).getTime(), later);
      // Unapprove: back to a draft, nothing goes out.
      await content.unapproveItem("c-test-later");
      assert.equal((await content.getItem("c-test-later")).status, "drafted");
      await assert.rejects(content.unapproveItem("c-test-due"), /isn't waiting as approved/, "a published item can't be unapproved");
    } finally {
      restore();
      await db.collection("content").deleteMany({ _id: /^c-test-/ });
    }
  });

  t("a newsletter's dates are judged on the day it's sent, not the day it's written", async () => {
    const { staleDates } = await import("../src/sendDate.mjs");
    const at = Date.parse("2027-01-24T17:00:00+05:30");
    const girl = [{ name: "National Girl Child Day", date: "2027-01-24" }];
    // Lines from the real January 2027 drafts, written on 29 December.
    assert.match(staleDates("Every family can claim 20 bonus credits in the app until 4 January.", { at }).join(), /“4 January” has passed, so it can't be a last day: this goes out on Sunday 24 January 2027/);
    assert.equal(staleDates("On 1 January we'll send New Year wishes to every family. On 12 January we’ll celebrate National Youth Day.", { at }).length, 2);
    const republic = { at: Date.parse("2027-01-31T17:00:00+05:30"), days: [{ name: "Republic Day", date: "2027-01-26" }] };
    assert.match(staleDates("Republic Day is coming up, and our new article explains it.", republic).join(), /Republic Day.*coming up/);
    const pongal = { at: Date.parse("2027-01-17T17:00:00+05:30"), days: [{ name: "Pongal / Makar Sankranti", date: "2027-01-15" }] };
    assert.equal(staleDates("Makar Sankranti is coming up.", pongal).length, 1, "either name of the day");
    assert.match(staleDates("On 12 January, India celebrates National Youth Day. Read his story, and one thing you can do together that day.", pongal).join(), /that day/);
    assert.equal(staleDates("Claim it until 31 December 2026.", { at: Date.parse("2027-01-03T17:00:00+05:30") }).length, 1, "a date in last year");
    assert.equal(staleDates("Claim it until January 2nd.", { at: Date.parse("2027-01-03T17:00:00+05:30") }).length, 1);
    // What's still true on the day is left alone.
    for (const [text, when] of [
      ["National Girl Child Day (24 January): every girl's right to learn. You can join until 24 January.", { at, days: girl }],
      ["Republic Day was on 26 January, and our new article explains why India celebrates it. It also suggests one thing you can do together.", republic],
      ["Pongal was on 15 January, and Republic Day is coming up on 26 January.", pongal],
      ["The challenge opened on 4 January and you can answer until 31 January.", { at }],
      ["We'll read about the Constitution, in force since 26 January 1950. All 5 may join until the end.", republic],
      ["Read it here: https://skillstar.in/blog/republic-day-is-coming-up", republic],
      ["In the new year we'll add more guides.", { at: Date.parse("2027-01-03T17:00:00+05:30"), days: [{ name: "New Year", date: "2027-01-01" }] }],
    ]) assert.deepEqual(staleDates(text, when), [], text);
  });

  t("the digest is written for its send day: ended offers left out, passed days in the past, and checked again at approval and sending", async () => {
    const content = await import("../src/content.mjs");
    const { resetLiveCache } = await import("../src/facts.mjs");
    const { addDays, istAt, istYmd, mondayOf } = await import("../src/dates.mjs");
    const db = await getDb();
    const monday = addDays(mondayOf(istYmd()), 28); // the digest of a week four weeks from now
    const send = istAt(addDays(monday, 6), "17:00");
    const long = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
    const utc = (ymd, hhmm) => new Date(Date.parse(istAt(ymd, hhmm))).toISOString().slice(0, 19); // as SkillStar's API writes it: UTC, no zone
    const dayGone = addDays(monday, 1);
    const calls = [];
    let saved = null;
    let sends = 0;
    const restore = mockSkillStar({
      "GET /studio/live": () => ({
        promotions: [
          { id: "p1", title: "Festival gift", credits: 20, message: "Merry Christmas!", status: "running", startsAt: utc(addDays(istYmd(), -2), "00:00"), endsAt: utc(addDays(istYmd(), 6), "00:00") },
          { id: "p2", title: "Reading week", credits: 0, status: "upcoming", startsAt: utc(addDays(monday, 5), "00:00"), endsAt: utc(addDays(monday, 9), "00:00") },
        ],
        grandTests: [{ id: "g1", title: "Old test", classes: ["Class 5"], status: "upcoming", startsAt: utc(addDays(monday, -3), "10:00"), endsAt: utc(addDays(monday, -3), "12:00") }],
        classGroups: { enabled: true, activeClasses: 3 },
        newContent: [{ kind: "exam", name: "NMMS", publishedAt: utc(addDays(istYmd(), -1), "10:00") }],
        referral: { inviteCredits: 30 },
      }),
      "GET /studio/newsletters": () => (saved ? [saved] : []),
      "POST /studio/newsletters": ({ body }) => (saved = { id: "n1", slug: "digest", status: "draft", ...body }),
      "PATCH /studio/newsletters/n1": ({ body }) => (saved = { ...saved, ...body }),
      "POST /studio/newsletters/n1/send": () => ((sends += 1), { ...saved, status: "sent" }),
    }, calls);
    resetLiveCache();
    try {
      await db.collection("content").insertOne({ _id: "c-test-digest", kind: "newsletter", slot: "digest", topic: "The weekly digest", status: "planned", plannedFor: send, weekOf: "2000-01-03", days: [{ name: "Kite Day", date: dayGone, note: "Kites." }], history: [], createdAt: new Date(), updatedAt: new Date() });
      const now = (await content.whatsOnFacts()).join("\n");
      assert.match(now, /Festival gift.*running now/);
      assert.match(now, /3 classes practising together this week/, "true this week");
      assert.match(now, /New on SkillStar: NMMS/);
      const tip = "Try one small puzzle together after dinner, let your child explain each step out loud, and finish while it is still fun. ".repeat(5);
      const good = { subject: "One small puzzle a day", preheader: "A calm idea for the week", heading: "A calm idea", body: `Hello from SkillStar!\n\n${tip}\n\nThis week's special days\nKite Day was on ${long(dayGone)}.\n\nWith warm wishes,\nThe SkillStar team`, ctaLabel: "", ctaUrl: "" };
      const asks = [];
      const ask = async ({ text }) => {
        asks.push(text);
        return asks.length === 1 ? { ...good, body: good.body.replace(`Kite Day was on ${long(dayGone)}.`, "Kite Day is coming up.") } : good;
      };
      const drafted = await content.draftItem("c-test-digest", { ask, provider: "anthropic" });
      assert.match(asks[0], new RegExp(`Sent to parents on: Sunday ${long(send.slice(0, 10))} \\d{4}, 17:00 India time`));
      assert.match(asks[0], /Kite Day \(Tuesday .*already past when this is read\)/);
      assert.match(asks[0], new RegExp(`Reading week.*running now, Saturday ${long(addDays(monday, 5))} \\d{4} to Tuesday ${long(addDays(monday, 8))} `), "on by then, in India time, and midnight ends the day before");
      assert.match(asks[0], /both families get 30 credits/);
      assert.doesNotMatch(asks[0], /Festival gift|Christmas|Old test|practising together this week|NMMS/, "over, or only true this week");
      assert.match(asks[1], /“Kite Day” has passed/, "the check is fed back to the AI");
      assert.equal(drafted.status, "drafted");

      // Changed by hand in SkillStar into something out of date: it can't be approved until it's fixed.
      const body = saved.body;
      saved = { ...saved, body: body.replace("With warm wishes", `Claim your gift until ${long(dayGone)}.\n\nWith warm wishes`) };
      await assert.rejects(content.approveItem("c-test-digest"), /would be out of date.*can't be a last day/);
      saved = { ...saved, body };
      assert.equal((await content.approveItem("c-test-digest")).status, "approved");

      // Held back past its day (a page it links wasn't published): what was right on the day no longer is.
      const yesterday = addDays(istYmd(), -1);
      saved = { ...saved, body: `${body}\n\nYou can join until ${long(yesterday)}.` };
      await db.collection("content").updateOne({ _id: "c-test-digest" }, { $set: { plannedFor: istAt(yesterday, "17:00") } });
      await assert.rejects(content.publishItem("c-test-digest"), /would be out of date/);
      assert.equal(sends, 0);
      const held = await content.getItem("c-test-digest");
      assert.deepEqual([held.status, held.claim], ["approved", undefined], "still approved, and free to send once it's fixed");
      saved = { ...saved, body };
      assert.equal((await content.publishItem("c-test-digest")).status, "sent");
      assert.equal(sends, 1);
    } finally {
      restore();
      resetLiveCache();
      await db.collection("content").deleteMany({ _id: /^c-test-/ });
    }
  });

  t("Saturday's What's on is planned for the day it goes out: what's over by then is left out, dates in India time", async () => {
    const { planWeek, whatsOnBrief } = await import("../src/planner.mjs");
    const { loadChallenges, loadTalentExams, resetLiveCache } = await import("../src/facts.mjs");
    // The real January 2027 case: exam days 1-10 January, registration until 10 January, the puzzle 4-11 January.
    const talent = { slug: "annual-2027", title: "Annual Talent Championship 2027", phase: "registration_open", registrationOpensAt: "2026-11-14T15:30:00", registrationClosesAt: "2027-01-08T15:30:00", registrationFeeCredits: 50, prizes: [], slots: [{ startsAt: "2026-12-31T18:30:00", endsAt: "2026-12-31T19:30:00" }, { startsAt: "2027-01-10T17:30:00", endsAt: "2027-01-10T18:30:00" }] };
    const puzzle = { slug: "storybook", title: "Storybook Puzzle", phase: "upcoming", startsAt: "2027-01-04T14:00:00", endsAt: "2027-01-11T18:30:00", prizeCredits: 50, maxWinners: 3 };
    const restore = mockSkillStar({
      "GET /studio/live": () => ({
        promotions: [{ id: "p1", title: "Christmas gift", credits: 20, status: "running", startsAt: "2026-12-22T18:30:00", endsAt: "2027-01-04T18:30:00" }],
        grandTests: [], newContent: [], classGroups: { enabled: true, activeClasses: 3 }, referral: { inviteCredits: 30 },
      }),
    });
    const api = globalThis.fetch;
    const lists = { "/api/v1/public/talent-exams": [talent], "/api/v1/public/challenges": [puzzle] };
    globalThis.fetch = async (url, opts) => {
      const { pathname } = new URL(String(url));
      return pathname.startsWith("/api/v1/public/") ? Response.json(lists[pathname] || []) : api(url, opts);
    };
    resetLiveCache();
    try {
      await loadTalentExams({ refresh: true });
      await loadChallenges({ refresh: true });
      const on = async (ymd) => (await whatsOnBrief(1, { at: Date.parse(`${ymd}T11:00:00+05:30`) }));
      const jan2 = await on("2027-01-02");
      assert.match(jan2.text, /^on Saturday 2 January 2027, when this post goes out/);
      assert.match(jan2.text, /registration open; registration Saturday 14 November 2026 to Friday 8 January 2027/);
      assert.match(jan2.text, /Christmas gift.*running now, Wednesday 23 December 2026 to Monday 4 January 2027/, "India time: the 23rd, not the 22nd");
      assert.match(jan2.text, /Storybook Puzzle” \(opens Monday 4 January 2027\)/);
      assert.equal(jan2.linkPath, "/talent-exam");
      const jan9 = await on("2027-01-09");
      assert.match(jan9.text, /exam days now/, "registration closed on the 8th, exams until the 10th");
      assert.match(jan9.text, /Storybook Puzzle” \(open\), until Monday 11 January 2027/, "midnight ends the day before");
      assert.doesNotMatch(jan9.text, /Christmas|registration open;/);
      // Nothing with a date left: an everyday feature, not the same invite post every week.
      const jan16 = await on("2027-01-16");
      assert.doesNotMatch(jan16.text, /Talent|Puzzle|Christmas|this week/);
      assert.match(jan16.text, /^Baba, the patient AI tutor.*Only if the post is about it: .*30 credits/);
      assert.equal(jan16.linkPath, null);
      // plan_week asks for that week's own Saturday, however early it's planned.
      const week = await planWeek({ start: "2099-05-11" });
      const sat = await queue.getPost(week.created.find((p) => p.title === "What's on at SkillStar").id);
      assert.equal(sat.date.slice(0, 10), "2099-05-16");
      assert.doesNotMatch(sat.brief, /Talent Championship|Christmas gift|Storybook|practising together this week/);
      assert.equal(sat.linkPath || null, null);
      for (const p of week.created) await queue.deletePost(p.id);
    } finally {
      for (const k of Object.keys(lists)) lists[k] = [];
      await loadTalentExams({ refresh: true });
      await loadChallenges({ refresh: true });
      restore();
      resetLiveCache();
      await (await getDb()).collection("content").deleteMany({ weekOf: "2099-05-11" });
    }
  });

  t("a What's on post that would be out of date is refused: by the maker, at approval, and if it was held back too long", async () => {
    const { checkPost } = await import("../src/studio.mjs");
    const { publishPost } = await import("../src/publish/index.mjs");
    const { makePost } = await import("../src/maker.mjs");
    const base = { theme: "whatson", platforms: ["instagram", "facebook"], assets: [{ id: "renders/x.png", role: "main" }] };
    const said = (en) => ({ default: { en, ml: "" } });
    const old = await queue.createPost({ ...base, title: "What's on", date: "2099-01-16T11:00:00+05:30", captions: said("The Talent Championship is on. Registration is open until 10 January."), onImageText: ["Get ready for 9 January"] });
    const checks = await checkPost(old.id);
    assert.deepEqual(checks.errors.filter((e) => e.rule === "out-of-date").map((e) => /“(.*?)” has passed/.exec(e.message)[1]), ["10 January", "9 January"], "the caption and the picture's words");
    await assert.rejects(queue.approvePost(old.id), /check|error|fix/i);
    await queue.updatePost(old.id, { date: "2099-01-08T11:00:00+05:30" });
    assert.ok(!(await checkPost(old.id)).errors.some((e) => e.rule === "out-of-date"), "right on an earlier Saturday");
    const other = await queue.createPost({ ...base, theme: "gk", title: "Did you know?", date: "2099-01-16T11:00:00+05:30", captions: said("The fair ran until 10 January.") });
    assert.ok(!(await checkPost(other.id)).errors.some((e) => e.rule === "out-of-date"), "only What's on posts");

    const day = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
    const late = await queue.createPost({ ...base, title: "Held back", date: new Date(Date.now() - 5 * 86_400_000).toISOString(), captions: said(`Claim your gift until ${day(-2)}.`), checks: { ok: true, errors: [], warnings: [] } });
    await queue.approvePost(late.id);
    await assert.rejects(publishPost(late.id), /would be out of date.*can't be a last day/);
    const held = await queue.getPost(late.id);
    assert.equal(held.status, "approved");
    assert.match(held.held.reason, /Unapprove it and fix its words/);

    const idea = await queue.createPost({ theme: "whatson", title: "What's on at SkillStar", brief: "x", kind: "image", platforms: ["instagram"], date: "2099-01-16T11:00:00+05:30", status: "idea" });
    const asks = [];
    const ask = async ({ text }) => {
      asks.push(text);
      if (/render of your last input/.test(text)) return { action: "done" };
      const caption = { en: asks.length === 1 ? "The gift is here for every family until 4 January. Take a look together this weekend." : "Baba explains one topic at a time. Take a look together this weekend." };
      return { action: "make", slides: [{ template: "whatson", data: { headline: "What's on at SkillStar", items: [{ emoji: "🦉", title: "Learn with Baba", text: "One topic at a time" }] } }], caption, hashtags: ["SkillStar"] };
    };
    const made = await makePost(idea.id, { ask, provider: "anthropic" });
    assert.match(asks[1], /would be out of date when the post goes out: “4 January” has passed/);
    assert.ok(!made.checks.errors.some((e) => e.rule === "out-of-date"));
    for (const p of [old, other, late, idea]) await queue.deletePost(p.id);
  });

  t("drafts a blog in SkillStar (checks fed back to the AI), links its posts, and publishing is one click", async () => {
    const content = await import("../src/content.mjs");
    const { postGate } = content;
    const { planWeek } = await import("../src/planner.mjs");
    const calls = [];
    let published = 0;
    const restore = mockSkillStar({
      "GET /studio/guides(\\?kind=blog)?": () => [{ id: "g0", title: "Why puzzles help children think", slug: "why-puzzles" }],
      "POST /studio/guides": ({ body }) => ({ id: "g1", slug: "calm-exam-mornings", title: body.title, checks: { ok: true, errors: [], warnings: [] } }),
      "POST /studio/guides/g1/publish": async () => {
        published += 1;
        await new Promise((r) => setTimeout(r, 50));
        return { id: "g1", slug: "calm-exam-mornings", status: "published" };
      },
    }, calls);
    try {
      await planWeek({ start: "2099-07-13" });
      const item = await content.getItem("c-2099-07-15-blog-a");
      assert.equal(item.status, "planned");
      const post = (await queue.listPosts({ status: "idea" })).find((p) => p.contentId === item.id);
      assert.ok(post && !post.linkPath, "the Wednesday post waits for its article");
      const para = "Short practice spread over the week is remembered better than one long evening of cramming, so keep sessions small and kind. ".repeat(6);
      const body = `## Start small\n\n${para}\n\n## Keep it calm\n\n${para}\n\n## Celebrate effort\n\n${para}\n\n## Every day\n\n${para}\n\n## With SkillStar\n\n${para}\n\n## One more idea\n\n${para}`;
      const good = { title: "Calm exam mornings: a simple routine for parents", description: "A calm, simple morning routine that helps children walk into an exam relaxed, focused and ready to do their best.", body, faq: [{ q: "When should we wake up?", a: "Early enough that nobody rushes." }, { q: "Should we revise?", a: "Only a light look at notes." }, { q: "What about breakfast?", a: "Something familiar and light." }], examFamilies: [], socialHook: "A calm morning beats last-minute cramming" };
      const asks = [];
      const ask = async ({ text }) => {
        asks.push(text);
        return asks.length === 1 ? { ...good, title: "Short", body: "Too short. Guaranteed full marks!" } : good;
      };
      const drafted = await content.draftItem(item.id, { ask, provider: "anthropic" });
      assert.match(asks[1], /title is 5 characters/);
      assert.match(asks[1], /Promises results/);
      assert.match(asks[0], /Why puzzles help children think/, "the AI is told which titles SkillStar already has");
      assert.equal(drafted.status, "drafted");
      assert.equal(drafted.linkPath, "/blog/calm-exam-mornings");
      const sent = calls.find((c) => c.method === "POST" && c.path === "/studio/guides");
      assert.equal(sent.body.kind, "blog");
      assert.ok(!calls.some((c) => /publish|send|award|activate/.test(c.path)), "drafting never publishes");
      assert.equal((await queue.getPost(post.id)).linkPath, "/blog/calm-exam-mornings", "the social post now links the article");
      // The link gate: the article isn't published, so the post must wait.
      const gate = await postGate(await queue.getPost(post.id));
      assert.equal(gate.ok, false);
      assert.match(gate.message, /Publish the blog in the Content tab first/);
      // Publishing is one action per click: two clicks at once publish once.
      const results = await Promise.allSettled([content.publishItem(item.id), content.publishItem(item.id)]);
      assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
      assert.match(results.find((x) => x.status === "rejected").reason.message, /already being published|already published/);
      assert.equal(published, 1);
      assert.equal((await content.getItem(item.id)).status, "published");
      await assert.rejects(content.publishItem(item.id), /already published/);
      // Published, but the website hasn't built its page yet: the post still waits.
      content.setPageProbe(async () => false);
      const building = await postGate(await queue.getPost(post.id));
      assert.equal(building.ok, false);
      assert.equal(building.rule, "link-building");
      assert.match(building.message, /still building its page/);
      content.setPageProbe(async (path) => path === "/blog/calm-exam-mornings");
      assert.equal((await postGate(await queue.getPost(post.id))).ok, true, "a published article whose page opens lets its post go out");
    } finally {
      content.setPageProbe(null);
      restore();
    }
  });

  t("an approved post whose blog isn't published is held, not published or failed", async () => {
    const { publishPost } = await import("../src/publish/index.mjs");
    const post = await queue.createPost({ title: "Blog post", date: new Date(Date.now() - 60_000).toISOString(), linkPath: "/blog/not-yet-published", assets: [{ id: "renders/x.png", role: "main" }], checks: { ok: true, errors: [], warnings: [] } });
    await queue.approvePost(post.id);
    await assert.rejects(publishPost(post.id), /Publish the blog in the Content tab first/);
    const after = await queue.getPost(post.id);
    assert.equal(after.status, "approved");
    assert.match(after.held.reason, /isn't published yet/);
    assert.ok(!(await queue.duePosts()).some((p) => p.id === post.id), "a held post isn't retried every minute");
    assert.ok((await queue.duePosts(new Date(Date.now() + 16 * 60_000))).some((p) => p.id === post.id), "...it's looked at again after 15 minutes");
    await queue.deletePost(post.id);
  });
});

describe("✨ plan a day", () => {
  t("replaces the day's ideas and drafts, keeps approved posts and published content, follows the AI's plan", async () => {
    const { planDay } = await import("../src/planDay.mjs");
    const db = await getDb();
    const day = "2099-09-16"; // a Wednesday
    const idea = await queue.createPost({ title: "Old idea", date: `${day}T13:00:00+05:30`, status: "idea" });
    const approved = await queue.createPost({ title: "Approved", date: `${day}T19:30:00+05:30`, assets: [{ id: "renders/x.png" }], checks: { ok: true, errors: [], warnings: [] } });
    await queue.approvePost(approved.id);
    await db.collection("content").insertOne({ _id: "c-2099-09-16-blog-a", kind: "blog", slot: "blog-a", plannedFor: `${day}T07:00:00+05:30`, weekOf: "2099-09-14", status: "drafted", skillstarId: "g9", topic: "t", brief: "b", history: [] });
    const ask = async ({ text }) => {
      assert.match(text, /Focus on NMMS/);
      assert.match(text, /Already approved or posted that day[\s\S]*Approved/);
      return { posts: [{ slot: "wed-blog", time: "12:30", title: "NMMS: what parents ask", brief: "An NMMS tip post.", kind: "image", template: "tip", platforms: ["instagram", "facebook"] }, { slot: "extra", time: "18:00", title: "NMMS reel", brief: "A short NMMS reel.", kind: "video", template: "reel", platforms: ["instagram", "youtube"] }], content: [{ id: "c-2099-09-16-blog-a", note: "About NMMS preparation." }], notes: "NMMS day" };
    };
    const r = await planDay({ date: day, prompt: "Focus on NMMS", ask, provider: "anthropic" });
    assert.deepEqual(r.removed.map((x) => x.id), [idea.id]);
    assert.deepEqual(r.kept.map((x) => x.id), [approved.id]);
    assert.deepEqual(r.created.map((c) => c.title), ["NMMS: what parents ask", "NMMS reel"]);
    assert.equal((await queue.getPost(approved.id)).status, "approved", "an approved post is never touched");
    const item = await db.collection("content").findOne({ _id: "c-2099-09-16-blog-a" });
    assert.equal(item.status, "planned", "a drafted item goes back to planned (its SkillStar draft is updated, not doubled)");
    assert.equal(item.skillstarId, "g9");
    assert.match(item.ownerNote, /Focus on NMMS.*About NMMS preparation/);
    // Published content is left alone.
    await db.collection("content").updateOne({ _id: "c-2099-09-16-blog-a" }, { $set: { status: "published" } });
    await planDay({ date: day, prompt: "Again", ask: async () => ({ posts: [] }), provider: "anthropic" });
    assert.equal((await db.collection("content").findOne({ _id: "c-2099-09-16-blog-a" })).status, "published");
    for (const p of await queue.listPosts({ from: `${day}T00:00:00+05:30`, to: `${day}T23:59:59+05:30` })) await queue.deletePost(p.id);
  });

  t("keys slots by date and time: a post at another time never blocks a slot", async () => {
    const { planWeek, taken } = await import("../src/planner.mjs");
    const other = await queue.createPost({ title: "Mine", date: "2099-10-14T09:15:00+05:30" }); // a Wednesday
    const r = await planWeek({ start: "2099-10-12" });
    assert.ok(r.created.some((c) => c.date === "2099-10-14T13:00:00+05:30") && r.created.some((c) => c.date === "2099-10-14T19:30:00+05:30"));
    assert.equal(taken([{ date: "2099-10-14T07:30:00Z", status: "draft" }], { date: "2099-10-14T13:00:00+05:30", slot: "wed-blog" }), true, "the same instant in another offset counts");
    assert.equal(taken([{ date: "2099-10-14T13:00:00+05:30", status: "rejected" }], { date: "2099-10-14T13:00:00+05:30" }), false);
    await queue.deletePost(other.id);
  });

  t("📣 Make launch posts: a poster + a YouTube Short for a hand-made challenge, once, at 7:30 PM on its opening day", async () => {
    const ch = await import("../src/challenges.mjs");
    const { linkLaunchPost } = ch;
    // Timing: 7:30 PM IST on the opening day; never before it opens, never in the past.
    const open = Date.parse("2099-11-15T00:00:00+05:30");
    assert.equal(new Date(ch.launchTime("2099-11-15T00:00:00+05:30", "2099-11-22T00:00:00+05:30", open - 86_400_000)).toISOString(), "2099-11-15T14:00:00.000Z");
    assert.equal(new Date(ch.launchTime("2099-11-15T20:15:00+05:30", "2099-11-22T00:00:00+05:30", open - 86_400_000)).toISOString(), "2099-11-15T14:45:00.000Z", "opens after 7:30 PM: goes out when it opens");
    assert.equal(new Date(ch.launchTime("2099-11-15T00:00:00+05:30", "2099-11-22T00:00:00+05:30", Date.parse("2099-11-16T21:00:00+05:30"))).toISOString(), "2099-11-17T14:00:00.000Z", "already open and past 7:30 PM: tomorrow");
    assert.throws(() => ch.launchTime("2099-11-15T00:00:00+05:30", "2099-11-22T00:00:00+05:30", Date.parse("2099-11-23T00:00:00+05:30")), /ended/);
    const challenge = { id: "chX", slug: "mirror-number", title: "The Mirror Number Mystery", summary: "I'm a two-digit number…", answer: "47 | forty-seven", prizeCredits: 10, maxWinners: 3, startsAt: "2099-11-15T00:00:00+05:30", endsAt: "2099-11-22T00:00:00+05:30", status: "draft", postLinks: [] };
    const calls = [];
    const restore = mockSkillStar({
      "GET /studio/challenges": () => [challenge],
      "PATCH /studio/challenges/chX": ({ body }) => Object.assign(challenge, body),
    }, calls);
    try {
      const posts = await ch.launchPosts("chX", { now: open - 86_400_000 });
      const poster = posts.find((p) => p.slot === "challenge-launch");
      const short = posts.find((p) => p.slot === "challenge-short");
      assert.equal(poster.kind, "image");
      assert.deepEqual(poster.platforms, ["instagram", "facebook", "whatsapp"]);
      assert.equal(poster.date, "2099-11-15T19:30:00+05:30");
      assert.equal(short.kind, "video");
      assert.deepEqual(short.platforms, ["youtube"]);
      assert.equal(short.date, "2099-11-15T20:00:00+05:30");
      for (const p of posts) {
        assert.equal(p.status, "idea", "ideas only: never approved here");
        assert.equal(p.challengeId, "chX");
        assert.equal(p.linkPath, "/challenges/mirror-number");
        assert.match(p.brief, /I'm a two-digit number/);
        assert.doesNotMatch(p.brief, /forty-seven|\b47\b/, "never the answer");
        assert.match(p.brief, /never ask for likes, follows or shares/i);
      }
      await assert.rejects(ch.launchPosts("chX", { now: open - 86_400_000 }), /already in the Calendar/, "once per challenge");
      // Published, its ids become the challenge's comment sources (no Content item needed).
      const n = await linkLaunchPost({ ...short, results: { youtube: { status: "posted", id: "yt123", url: "https://youtube.com/shorts/yt123" } } });
      assert.equal(n, 1);
      assert.ok(calls.some((c) => c.method === "PATCH" && c.path === "/studio/challenges/chX" && JSON.stringify(c.body).includes("yt123")));
      for (const p of posts) await queue.deletePost(p.id);
    } finally {
      restore();
    }
  });

  t("while a Talent Exam edition is announced, every week gets its poster (Thu) and YouTube Short (Sun) until the last exam day", async () => {
    const { postsForDate } = await import("../src/planner.mjs");
    const talent = {
      title: "SkillStar Annual Talent Championship 2027", kind: "annual", angle: "the prizes and the certificate for everyone who passes",
      prizes: ["1st place: ₹1,000 cash prize", "3rd place: 100 SkillStar credits"], registrationFeeCredits: 50,
      categories: [{ name: "Grades 1-4", classes: ["Grade 1", "Grade 2", "Grade 3", "Grade 4"] }], lastYmd: "2099-06-14", linkPath: "/talent-exam",
    };
    const env = { week: 1, exam: null, bySlot: {}, days: [], whatsOn: { text: "x", linkPath: null }, live: null, challenge: null, talent };
    const thu = postsForDate("2099-06-11", env).find((p) => p.slot === "talent-poster");
    assert.ok(thu, "a Thursday poster");
    assert.equal(thu.kind, "image");
    assert.equal(thu.linkPath, "/talent-exam");
    assert.equal(thu.date, "2099-06-11T12:30:00+05:30");
    assert.match(thu.brief, /₹1,000 cash prize/, "cash prizes exactly as SkillStar gives them");
    assert.match(thu.brief, /never give credits a rupee value/);
    assert.match(thu.title, /Talent Exam poster/);
    const sun = postsForDate("2099-06-14", env).find((p) => p.slot === "talent-short");
    assert.ok(sun && sun.kind === "video" && sun.platforms.includes("youtube"), "a Sunday YouTube Short");
    assert.match(sun.brief, /never a video aimed at children/);
    assert.ok(!postsForDate("2099-06-18", env).some((p) => p.theme === "talent-exam"), "nothing after the last exam day");
    assert.ok(!postsForDate("2099-06-11", { ...env, talent: null }).some((p) => p.theme === "talent-exam"), "nothing without an edition");
  });

  t("the first Monday launches the challenge and the third gives its answer", async () => {
    const { planWeek } = await import("../src/planner.mjs");
    await planWeek({ start: "2099-11-02" }); // first Monday of November 2099
    await planWeek({ start: "2099-11-16" }); // third Monday
    const launch = (await queue.listPosts({ from: "2099-11-02T00:00:00+05:30", to: "2099-11-02T23:59:59+05:30" })).find((p) => p.slot === "challenge-launch");
    assert.ok(launch, "the Monday puzzle carousel became the challenge launch");
    assert.equal(launch.theme, "challenge-launch");
    assert.equal(launch.contentId, "c-2099-11-challenge");
    assert.equal(launch.kind, "image", "the launch is always a poster");
    assert.match(launch.brief, /challenge template/);
    assert.ok(!launch.platforms.includes("youtube"));
    const short = (await queue.listPosts({ from: "2099-11-02T00:00:00+05:30", to: "2099-11-02T23:59:59+05:30" })).find((p) => p.slot === "challenge-short");
    assert.ok(short, "plus a YouTube Short of the same puzzle");
    assert.equal(short.kind, "video");
    assert.deepEqual(short.platforms, ["youtube"]);
    assert.equal(short.theme, "challenge-launch", "its comments count and it waits for the challenge page too");
    assert.equal(short.contentId, "c-2099-11-challenge");
    assert.equal(short.date, "2099-11-02T20:00:00+05:30");
    const results = (await queue.listPosts({ from: "2099-11-16T00:00:00+05:30", to: "2099-11-16T23:59:59+05:30" })).find((p) => p.slot === "challenge-results");
    assert.equal(results?.contentId, "c-2099-11-challenge");
    const { postGate } = await import("../src/content.mjs");
    assert.match((await postGate(launch)).message, /Challenges tab/, "the launch needs its published challenge");
  });
});

describe("🎉 important days", () => {
  t("seeds once, never guesses a festival date, imports dates from Google, and reminds about major days", async () => {
    const days = await import("../src/importantDays.mjs");
    const { istYmd, addDays } = await import("../src/dates.mjs");
    const db = await getDb();
    const list = await days.listImportantDays();
    assert.ok(list.find((d) => d.name === "Children's Day" && d.md === "11-14" && d.tier === "major"));
    assert.ok(list.find((d) => d.name === "Diwali" && !d.md && !d.dates.length), "moving festivals start without a date");
    // Seeding again adds nothing, even after the owner removed a day.
    await days.removeImportantDay("fixed-03-14");
    assert.equal(await days.seedImportantDays(), 0);
    assert.ok(!(await days.listImportantDays()).some((d) => d.id === "fixed-03-14"));
    // An unconfirmed date never drives anything.
    const today = istYmd();
    await days.setDayDate("moving-holi", addDays(today, 3), { confirmed: false });
    assert.ok(!(await days.occurrences(today, addDays(today, 10))).some((o) => o.dayId === "moving-holi"));
    await days.setDayDate("moving-holi", addDays(today, 3), { confirmed: true });
    assert.ok((await days.occurrences(today, addDays(today, 10))).some((o) => o.dayId === "moving-holi"));
    // Google's Holidays in India calendar: only festivals on our list, each date once.
    const ev = (summary, date) => ({ summary, start: { date } });
    const r = await days.importFromGoogle({ fetchEvents: async () => [ev("Diwali/Deepavali", "2099-11-10"), ev("Diwali/Deepavali", "2099-11-10"), ev("Some local holiday", "2099-11-11")] });
    assert.equal(r.added, 1);
    assert.deepEqual((await days.listImportantDays()).find((d) => d.id === "moving-diwali").dates, [{ date: "2099-11-10", confirmed: true, source: "google" }]);
    // Reminders: major days within 14 days without a plan; minor days never; beyond 14 days not yet.
    const near = await days.addImportantDay({ name: "Test major soon", date: addDays(today, 5), tier: "major", kind: "national" });
    const far = await days.addImportantDay({ name: "Test major later", date: addDays(today, 18), tier: "major", kind: "national" });
    await days.addImportantDay({ name: "Test minor soon", date: addDays(today, 5), tier: "minor" });
    const u = await days.upcomingDays();
    assert.ok(u.reminders.some((x) => x.dayId === near.id));
    assert.ok(!u.reminders.some((x) => x.dayId === far.id) && u.days.some((x) => x.dayId === far.id), "in the list, not yet a reminder");
    assert.ok(!u.reminders.some((x) => x.name === "Test minor soon"));
    await days.skipWishes(near.id, addDays(today, 5));
    assert.ok(!(await days.upcomingDays()).reminders.some((x) => x.dayId === near.id), "No banner stops the reminder");
    await db.collection("important_days").deleteMany({ name: /^Test / });
  });

  t("the week with an important day gets a wishes poster and a reel (Wednesday's reel slot)", async () => {
    const days = await import("../src/importantDays.mjs");
    const { planWeek } = await import("../src/planner.mjs");
    const d = await days.addImportantDay({ name: "Test Science Fair Day", date: "2099-12-09", tier: "minor", kind: "observance", note: "A test day." }); // a Wednesday
    const r = await planWeek({ start: "2099-12-07" });
    const wed = (await queue.listPosts({ from: "2099-12-09T00:00:00+05:30", to: "2099-12-09T23:59:59+05:30" }));
    assert.deepEqual(wed.map((p) => p.slot), ["day-wishes", "wed-blog", "day-reel"], "wishes at 9, the blog at 1 PM, the day's reel in the 7:30 PM reel slot");
    const reel = wed.find((p) => p.slot === "day-reel");
    assert.ok(reel.platforms.includes("youtube"));
    assert.match(reel.brief, /talks to parents/);
    assert.ok(r.days.some((x) => x.name === "Test Science Fair Day"));
    await days.removeImportantDay(d.id);
  });

  t("a removed festival date stays removed; the weekly import runs only while a festival has no next date", async () => {
    const days = await import("../src/importantDays.mjs");
    const { istYmd, addDays } = await import("../src/dates.mjs");
    const db = await getDb();
    const today = istYmd();
    const soon = addDays(today, 30);
    const ev = (summary, date) => ({ summary, start: { date } });
    const markers = db.collection("markers");
    const savedMarker = await markers.findOne({ _id: "important-days-google" });
    const savedKey = settings.search.googleKey;
    const savedDays = await db.collection("important_days").find({ md: { $exists: false } }).toArray();
    try {
      // Every Google-datable festival gets a date, except Holi, which we then fix by hand.
      await db.collection("important_days").updateMany({ md: { $exists: false } }, { $set: { dates: [{ date: addDays(today, 60), confirmed: true, source: "google" }], rejected: [] } });
      await db.collection("important_days").updateOne({ _id: "moving-holi" }, { $set: { dates: [] } });
      await days.importFromGoogle({ fetchEvents: async () => [ev("Holi", soon)] });
      assert.ok((await days.listImportantDays()).find((d) => d.id === "moving-holi").dates.some((x) => x.date === soon));
      // Google's date is a day off: remove it, add the right one; importing again never brings it back.
      await days.setDayDate("moving-holi", soon, { remove: true });
      await days.setDayDate("moving-holi", addDays(soon, 1));
      const again = await days.importFromGoogle({ fetchEvents: async () => [ev("Holi", soon)] });
      assert.equal(again.added, 0);
      const holi = (await days.listImportantDays()).find((d) => d.id === "moving-holi");
      assert.deepEqual(holi.dates.map((x) => x.date), [addDays(soon, 1)], "one Holi, the owner's");
      assert.deepEqual(holi.rejected, [soon]);
      // Adding a removed date back by hand un-rejects it.
      await days.setDayDate("moving-holi", soon);
      assert.deepEqual((await days.listImportantDays()).find((d) => d.id === "moving-holi").rejected, []);

      // The weekly import: nothing to do while every festival has its next date …
      settings.search.googleKey = "{}";
      assert.equal(await days.nextFestivalImport(), null);
      // … due once one has none (its date passed), never more than once a week …
      await db.collection("important_days").updateOne({ _id: "moving-holi" }, { $set: { dates: [{ date: addDays(today, -1), confirmed: true, source: "google" }] } });
      assert.deepEqual((await days.festivalsMissingDates()).map((d) => d.id), ["moving-holi"]);
      await markers.deleteOne({ _id: "important-days-google" });
      const due = await days.nextFestivalImport();
      assert.ok(due && due.getTime() - Date.now() < 86_400_000 + 60_000, "due at the next daily slot");
      const r = await days.autoImportFestivals({ fetchEvents: async () => { throw new Error("Calendar API is off"); } });
      assert.match(r.error, /Calendar API is off/, "a failure is logged, never thrown");
      const next = await days.nextFestivalImport();
      assert.ok(next.getTime() - Date.now() > 6 * 86_400_000, "a failed try waits about a week");
      // … and never without a Google key.
      settings.search.googleKey = "";
      assert.equal(await days.nextFestivalImport(), null);
    } finally {
      settings.search.googleKey = savedKey;
      for (const d of savedDays) await db.collection("important_days").replaceOne({ _id: d._id }, d);
      if (savedMarker) await markers.replaceOne({ _id: savedMarker._id }, savedMarker, { upsert: true });
      else await markers.deleteOne({ _id: "important-days-google" });
    }
  });

  t("✨ Write with AI fills the wishes from the AI, and sends back money or credit talk on a wishes-only day", async () => {
    const days = await import("../src/importantDays.mjs");
    const d = await days.addImportantDay({ name: "Test Wishes Day", date: "2099-12-10", tier: "major", kind: "national", note: "A test day." });
    try {
      const asked = [];
      const replies = [
        { title: "Happy Test Wishes Day!", message: "Enjoy 50 credits worth ₹50 today!", emoji: "🎉" },
        { title: "Happy Test Wishes Day!", message: "Warm wishes to your family on Test Wishes Day!", emoji: "🌟", badgeName: "Test Day Star", badgeIcon: "⭐" },
      ];
      const ask = async ({ text }) => (asked.push(text), replies.shift());
      const r = await days.suggestWishes(d.id, "2099-12-10", { credits: 0, hint: "keep it short", ask });
      assert.equal(asked.length, 2, "the first reply (money, credits on a wishes-only day) goes back for a fix");
      assert.match(asked[0], /wishes only/);
      assert.match(asked[0], /keep it short/);
      assert.match(asked[1], /Fix these problems/);
      assert.equal(r.message, "Warm wishes to your family on Test Wishes Day!");
      assert.equal(r.badgeName, "Test Day Star");
      // With credits the AI is told the exact number; it never gives up silently.
      const told = [];
      await assert.rejects(
        days.suggestWishes(d.id, "2099-12-10", { credits: 25, badge: true, ask: async ({ text }) => (told.push(text), { title: "x", message: "" }) }),
        /didn't pass the checks/,
      );
      assert.match(told[0], /25 credits/);
      assert.match(told[0], /Day badge/);
      assert.equal(told.length, 3, "three tries, then the owner writes it");
    } finally {
      await days.removeImportantDay(d.id);
    }
  });

  t("a wishes banner is a SkillStar draft; activating is one owner click", async () => {
    const days = await import("../src/importantDays.mjs");
    const { istYmd, addDays } = await import("../src/dates.mjs");
    const calls = [];
    let activations = 0;
    const restore = mockSkillStar({
      "POST /studio/promotions": ({ body }) => ({ id: "promo1", active: false, ...body }),
      "PATCH /studio/promotions/promo1": ({ body }) => ({ id: "promo1", active: false, ...body }),
      "POST /studio/promotions/promo1/activate": async () => {
        activations += 1;
        await new Promise((r) => setTimeout(r, 50));
        return { id: "promo1", active: true };
      },
    }, calls);
    try {
      const date = addDays(istYmd(), 4);
      const d = await days.addImportantDay({ name: "Test Day", date, tier: "major", kind: "national" });
      const plan = await days.planWishes(d.id, date, { message: "Happy Test Day!" });
      assert.equal(plan.status, "draft");
      const sent = calls.find((c) => c.method === "POST" && c.path === "/studio/promotions").body;
      assert.equal(sent.credits, 0, "wishes only unless the owner chooses credits");
      assert.equal(sent.push, false);
      assert.equal(sent.kind, "special_day");
      assert.equal(sent.dayBadge, null);
      assert.ok(!("active" in sent));
      assert.ok(!calls.some((c) => /activate/.test(c.path)), "planning never activates");
      await days.planWishes(d.id, date, { message: "Edited", credits: 20, badge: true, badgeName: "Test star", badgeIcon: "🌟" });
      const patched = calls.find((c) => c.method === "PATCH").body;
      assert.deepEqual([patched.credits, patched.push, patched.dayBadge.name], [20, true, "Test star"], "credits default the push on; the same draft is updated");
      const two = await Promise.allSettled([days.setPlanActive(d.id, date, true), days.setPlanActive(d.id, date, true)]);
      assert.equal(two.filter((x) => x.status === "fulfilled").length, 1, "one activation per click");
      assert.equal(activations, 1);
      assert.equal((await days.upcomingDays()).days.find((x) => x.dayId === d.id).plan.status, "active");
      await days.removeImportantDay(d.id);
    } finally {
      restore();
    }
  });
});

describe("🏆 challenges", () => {
  it("reads SkillStar IDs from comments: any case, spaces, hyphens and labels; words aren't IDs", async () => {
    const { parseSkillstarId, ID_ALPHABET } = await import("../src/challenges.mjs");
    assert.equal(ID_ALPHABET, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
    const cases = [
      ["Answer 12, ID: abcd 2345", "ABCD2345", "Answer 12,"],
      ["12 skillstar id - XYZW-2345", "XYZW2345", "12"],
      ["twelve 🙂 KLMN2345", "KLMN2345", "twelve 🙂"],
      ["SkillStar ID is pqrs tuvw. My son says 12", "PQRSTUVW", ". My son says 12"],
      ["answered quickly", "", "answered quickly"],
      ["ID: ABCD1234", "", "ID: ABCD1234"], // 1 isn't in the alphabet
      ["ID: ABCDEFGHIJ", "", "ID: ABCDEFGHIJ"],
      ["Answer 12, ID: abc 2345", "ABC2345", "Answer 12,"], // today's invite codes are 7 characters
      ["30 abc-d2fg", "ABCD2FG", "30"],
      ["SEVENTY", "", "SEVENTY"], // an answer on its own isn't an ID
    ];
    for (const [text, id, rest] of cases) {
      const r = parseSkillstarId(text);
      assert.equal(r.id, id, text);
      assert.equal(r.rest, rest, text);
    }
  });

  it("judges answers by a normalised comparison; an answer inside a longer text is for the owner", async () => {
    const { judgeAnswer, normaliseAnswer, suggestWinners } = await import("../src/challenges.mjs");
    assert.equal(normaliseAnswer("Twelve!! 🎉"), "12");
    assert.equal(judgeAnswer("My answer is twelve", "12"), true);
    assert.equal(judgeAnswer("42.", "42"), true);
    assert.equal(judgeAnswer("1,000", "1000"), true);
    assert.equal(judgeAnswer("The Moon!", "moon | the moon"), true);
    assert.equal(judgeAnswer("13", "12"), false);
    assert.equal(judgeAnswer("I think 12 or maybe 13", "12"), null);
    assert.equal(judgeAnswer("anything", ""), null);
    const e = (id, at, correct, skillstarId, eligible = true) => ({ id, commentedAt: at, correct, skillstarId, member: { valid: true, eligible } });
    const winners = suggestWinners([e("c", "2099-01-01T10:03:00Z", true, "CCCC2222"), e("a", "2099-01-01T10:01:00Z", true, "AAAA2222"), e("a2", "2099-01-01T10:02:00Z", true, "AAAA2222"), e("x", "2099-01-01T10:00:00Z", false, "XXXX2222"), e("n", "2099-01-01T10:00:30Z", true, "NNNN2222", false), e("d", "2099-01-01T10:04:00Z", true, "")], 2);
    assert.deepEqual(winners, ["a", "c"], "earliest right answers with an eligible ID, one per family");
  });

  t("fetches comments, checks IDs, keeps out late ones and sends entries; MCP never sends; awarding is one click", async () => {
    const ch = await import("../src/challenges.mjs");
    const calls = [];
    let awards = 0;
    const challenge = { id: "ch1", title: "Missing number", slug: "missing-number", summary: "2, 6, 12, 20, ?", answer: "30 | thirty", startsAt: "2099-02-01T14:00:00", endsAt: "2099-02-08T14:00:00", maxWinners: 2, postLinks: [{ platform: "youtube", externalId: "vid1", url: "" }, { platform: "instagram", externalId: "ig1", url: "" }] };
    const restore = mockSkillStar({
      "GET /studio/challenges": () => [challenge],
      "GET /studio/members/AAAA2222": () => ({ valid: true, eligible: true, reason: null }),
      "GET /studio/members/BBBB3333": () => ({ valid: false, eligible: false, reason: "not_found" }),
      "POST /studio/challenges/ch1/entries": ({ body }) => ({ added: body.entries.length, updated: 0, entries: body.entries.map((x, i) => ({ id: `e${i}`, ...x })) }),
      "POST /studio/challenges/ch1/entries/e0/award": async () => {
        awards += 1;
        await new Promise((r) => setTimeout(r, 50));
        return { entry: {}, paid: 50, method: "credited" };
      },
    }, calls);
    try {
      const fetchers = {
        youtube: async () => [
          { id: "y1", text: "Thirty! ID: aaaa 2222", author: "Parent One", at: "2099-02-02T10:00:00Z", link: "https://youtube.com/x" },
          { id: "y2", text: "28 BBBB3333", author: "Parent Two", at: "2099-02-02T11:00:00Z" },
          { id: "y3", text: "30 AAAA2222", author: "Late", at: "2099-02-09T11:00:00Z" },
        ],
        instagram: async () => [{ id: "i1", text: "maybe 30 or 32?", author: "insta", at: "2099-02-03T10:00:00Z" }],
      };
      const dry = await ch.fetchComments("ch1", { send: false, fetchers });
      assert.equal(dry.sent, null);
      assert.ok(!calls.some((c) => c.method === "POST" && /entries/.test(c.path)), "the MCP read sends nothing to SkillStar");
      const r = await ch.fetchComments("ch1", { fetchers });
      assert.deepEqual([r.comments, r.late, r.inWindow, r.withId, r.validIds, r.correct, r.unsure], [4, 1, 3, 2, 1, 1, 1]);
      const sent = calls.filter((c) => c.method === "POST" && c.path === "/studio/challenges/ch1/entries").at(-1).body.entries;
      assert.deepEqual(sent.map((x) => [x.externalId, x.skillstarId, x.correct]), [["y1", "AAAA2222", true], ["y2", "BBBB3333", false], ["i1", "", null]]);
      const summary = await ch.entriesSummary("ch1");
      assert.equal(JSON.stringify(summary).includes("Parent One"), false, "no handles in the summary");
      const two = await Promise.allSettled([ch.awardEntry("ch1", "e0"), ch.awardEntry("ch1", "e0")]);
      assert.equal(two.filter((x) => x.status === "fulfilled").length, 1);
      assert.match(two.find((x) => x.status === "rejected").reason.message, /awarded already/);
      assert.equal(awards, 1, "one award per click");
      // Studio copies go 90 days after the challenge ends.
      assert.equal(await ch.purgeOldEntries(Date.parse("2099-03-01T00:00:00Z")), 0);
      assert.equal(await ch.purgeOldEntries(Date.parse("2099-05-10T00:00:00Z")), 3, "the late comment was never kept");
    } finally {
      restore();
    }
  });

  it("turns pasted post links into the ids the APIs need", async () => {
    const { parsePostUrl } = await import("../src/challenges.mjs");
    assert.deepEqual(await parsePostUrl("https://youtube.com/shorts/AbC123xyz"), { platform: "youtube", externalId: "AbC123xyz", url: "https://youtube.com/shorts/AbC123xyz" });
    assert.equal((await parsePostUrl("https://youtu.be/AbC123xyz?si=1")).externalId, "AbC123xyz");
    assert.equal((await parsePostUrl("https://www.instagram.com/reel/Cx1/", { igLookup: async (c) => `media-${c}` })).externalId, "media-Cx1");
    assert.equal((await parsePostUrl("https://www.facebook.com/123/posts/456")).externalId, "123_456");
    assert.equal((await parsePostUrl("https://www.facebook.com/watch/?v=789")).externalId, "789");
    await assert.rejects(parsePostUrl("https://example.com/x"), /Paste a link/);
  });

  t("the copy rules block cheating wording and follow-to-enter", async () => {
    const bad = await checkCopy({ texts: ["Exam cheat codes for Class 5! Follow us to enter and win."] });
    assert.ok(bad.errors.some((e) => e.rule === "cheating") && bad.errors.some((e) => e.rule === "follow-to-enter"));
    const good = await checkCopy({ texts: ["Calm exam-day strategies. Comment your answer and your SkillStar ID to enter."] });
    assert.ok(!good.errors.some((e) => ["cheating", "follow-to-enter"].includes(e.rule)), JSON.stringify(good.errors));
  });
});

describe("📲 approved posts to the owner's own phones (WhatsApp Cloud API)", () => {
  const ok = { ok: true, errors: [], warnings: [] };
  const crypto = () => import("node:crypto");
  // A fake Cloud API: records uploads and messages, answers with ids.
  let fakeRun = 0;
  function fakeWhatsApp() {
    fakeRun += 1;
    const run = fakeRun;
    const calls = { uploads: 0, messages: [] };
    let sent = 0;
    const fetch = async (url, opts = {}) => {
      const u = String(url);
      assert.match(opts.headers?.Authorization || "", /^Bearer wa-token$/);
      if (u.endsWith("/PNID/media")) {
        calls.uploads += 1;
        assert.equal(opts.body.get("messaging_product"), "whatsapp");
        return Response.json({ id: `media-${calls.uploads}` });
      }
      if (u.endsWith("/PNID/messages")) {
        const m = JSON.parse(opts.body);
        calls.messages.push(m);
        if (m.to === "910000000000") return Response.json({ error: { message: "Recipient not in allowed list", code: 131030 } }, { status: 400 });
        return Response.json({ messages: [{ id: `wamid.${run}.${(sent += 1)}` }] });
      }
      throw new Error(`unexpected ${u}`);
    };
    return { calls, fetch };
  }
  async function withPhones(fn, extra = {}) {
    const { settings } = await import("../src/config.mjs");
    const saved = { whatsapp: { ...settings.whatsapp }, metaSecret: settings.meta.appSecret };
    const realFetch = globalThis.fetch;
    const fake = fakeWhatsApp();
    globalThis.fetch = fake.fetch;
    Object.assign(settings.whatsapp, { phoneNumberId: "PNID", token: "wa-token", recipients: "Me: +91 98765 43210, Wife: +91 91234 56789", templateImage: "", templateVideo: "", templateLang: "en", verifyToken: "vt-123", appSecret: "", ...extra });
    settings.meta.appSecret = "app-secret";
    try {
      return await fn(fake.calls, settings);
    } finally {
      globalThis.fetch = realFetch;
      Object.assign(settings.whatsapp, saved.whatsapp);
      settings.meta.appSecret = saved.metaSecret;
    }
  }
  async function approvedPost(name, extra = {}) {
    const fs = await import("node:fs");
    fs.mkdirSync(path.join(lib, "renders"), { recursive: true });
    fs.writeFileSync(path.join(lib, "renders", `${name}-story.png`), "png bytes");
    fs.writeFileSync(path.join(lib, "renders", `${name}-story.jpg`), "jpeg bytes");
    const p = await queue.createPost({ title: `Puzzle\nof the day ${name}`, platforms: ["whatsapp"], assets: [{ id: `renders/${name}-main.png`, format: "portrait", role: "main" }, { id: `renders/${name}-story.png`, format: "story", role: "story" }], checks: ok, captions: { default: { en: "Try this puzzle with your child tonight." } }, ...extra });
    await queue.approvePost(p.id);
    return p;
  }
  const idFor = async (postId, name) => (await (await (await import("../src/db.mjs")).col("whatsapp_messages")).findOne({ postId, name, kind: "full" }, { sort: { sentAt: 1 } }))._id;
  const statusEvent = (id, status, { code, at = Date.now() } = {}) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "PNID" }, statuses: [{ id, status, timestamp: String(Math.floor(at / 1000)), ...(code ? { errors: [{ code, title: "Re-engagement message" }] } : {}) }] } }] }] });

  t("reads the numbers to send to, and refuses bad ones without echoing the number", async () => {
    const { parseRecipients } = await import("../src/publish/whatsapp.mjs");
    assert.deepEqual(parseRecipients("Me: +91 98765 43210; Wife = +91-91234-56789\n+971 50 123 4567, Me again: 919876543210"), [
      { name: "Me", to: "919876543210", last4: "3210" },
      { name: "Wife", to: "919123456789", last4: "6789" },
      { name: "…4567", to: "971501234567", last4: "4567" },
    ]);
    const err = await (async () => parseRecipients("Me: 55512"))().catch((e) => e);
    assert.match(err.message, /country code/);
    assert.doesNotMatch(err.message, /55512/, "never repeats a number in an error");
  });

  t("📲 sends approved posts only: one upload, the 9:16 JPEG + caption to each number", async () => {
    const { sendPostToPhones } = await import("../src/publish/index.mjs");
    await withPhones(async (calls) => {
      const draft = await queue.createPost({ title: "draft", assets: [{ id: "renders/x.png" }], checks: ok });
      await assert.rejects(sendPostToPhones(draft.id), /Approve the post first/);
      const p = await approvedPost("ph1");
      const r = await sendPostToPhones(p.id);
      assert.deepEqual(r.phones.map((x) => [x.name, x.status]), [["Me", "sent"], ["Wife", "sent"]]);
      assert.equal(calls.uploads, 1, "uploaded once for everyone");
      assert.deepEqual(calls.messages.map((m) => m.to), ["919876543210", "919123456789"]);
      assert.equal(calls.messages[0].type, "image");
      assert.equal(calls.messages[0].image.id, "media-1");
      assert.match(calls.messages[0].image.caption, /Try this puzzle/);
      assert.match(calls.messages[0].image.caption, /skillstar\.in\/go\/whatsapp\//, "the WhatsApp caption with its short links");
      const after = await queue.getPost(p.id);
      assert.deepEqual(after.phoneDelivery.map((d) => [d.name, d.status]), [["Me", "sent"], ["Wife", "sent"]]);
      const { getDb } = await import("../src/db.mjs");
      const stored = await (await getDb()).collection("whatsapp_messages").findOne({ postId: p.id });
      assert.equal(stored.last4, "3210");
      assert.ok(!JSON.stringify(stored).includes("9876543210"), "the number itself stays only in Settings");
    });
  });

  t("a caption over 1024 characters follows the file as text; one bad number doesn't stop the other", async () => {
    const { sendToPhones } = await import("../src/publish/whatsapp.mjs");
    await withPhones(async (calls) => {
      const p = await approvedPost("ph2");
      const r = await sendToPhones({ postId: p.id, title: p.title, file: path.join(lib, "renders", "ph2-story.jpg"), caption: "Practice a little every day. ".repeat(50) });
      assert.deepEqual(r.phones.map((x) => x.status), ["sent", "failed"]);
      assert.match(r.phones[1].error, /not in allowed list/);
      assert.equal(calls.messages[0].image.caption, undefined);
      assert.equal(calls.messages[1].type, "text");
      assert.ok(calls.messages[1].text.body.length > 1024);
      const big = path.join(lib, "renders", "ph2-big.jpg");
      (await import("node:fs")).writeFileSync(big, Buffer.alloc(5 * 1024 * 1024 + 1));
      const uploads = calls.uploads;
      await assert.rejects(sendToPhones({ postId: p.id, title: p.title, file: big, caption: "c" }), /pictures up to 5 MB/);
      assert.equal(calls.uploads, uploads, "never uploads a file WhatsApp would refuse");
    }, { recipients: "Me: +91 98765 43210, Test: +91 0000000000" });
  });

  t("publishing a WhatsApp post sends it to the phones; nothing set up = the old export only", async () => {
    const { publishPost } = await import("../src/publish/index.mjs");
    const plain = await approvedPost("ph3");
    const before = await publishPost(plain.id);
    assert.equal(before.results.whatsapp.status, "posted");
    assert.match(before.results.whatsapp.note, /💬 Share/);
    await withPhones(async (calls) => {
      const p = await approvedPost("ph4");
      const after = await publishPost(p.id);
      assert.equal(after.status, "posted");
      assert.match(after.results.whatsapp.note, /Sent to Me and Wife/);
      assert.equal(calls.messages.length, 2);
    });
    await withPhones(async () => {
      const p = await approvedPost("ph5");
      const after = await publishPost(p.id);
      assert.equal(after.results.whatsapp.status, "failed");
      assert.match(after.results.whatsapp.error, /ready for 💬 Share/);
    }, { recipients: "Test: +91 0000000000" });
  });

  t("webhook: only Meta-signed calls, the verify handshake, ticks never go backwards", async () => {
    const { handleWebhook, validSignature, verifyChallenge, sendToPhones } = await import("../src/publish/whatsapp.mjs");
    await withPhones(async () => {
      const raw = Buffer.from('{"entry":[]}');
      const sig = `sha256=${(await crypto()).createHmac("sha256", "app-secret").update(raw).digest("hex")}`;
      assert.equal(validSignature(raw, sig), true, "falls back to the Meta app secret");
      assert.equal(validSignature(raw, sig.replace(/.$/, "0")), false);
      assert.equal(validSignature(raw, ""), false);
      assert.equal(verifyChallenge(new URLSearchParams("hub.mode=subscribe&hub.verify_token=vt-123&hub.challenge=42")), "42");
      assert.equal(verifyChallenge(new URLSearchParams("hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42")), null);

      const p = await approvedPost("ph6");
      await sendToPhones({ postId: p.id, title: p.title, file: path.join(lib, "renders", "ph6-story.jpg"), caption: "c" });
      await handleWebhook(statusEvent(await idFor(p.id, "Me"), "read"));
      await handleWebhook(statusEvent(await idFor(p.id, "Me"), "delivered"));
      await handleWebhook(statusEvent(await idFor(p.id, "Wife"), "delivered"));
      const after = await queue.getPost(p.id);
      assert.deepEqual(after.phoneDelivery.map((d) => [d.name, d.status]), [["Me", "read"], ["Wife", "delivered"]]);
    });
  });

  t("outside the 24-hour window: the fallback template once, then the full post when they write back", async () => {
    const { handleWebhook, sendToPhones } = await import("../src/publish/whatsapp.mjs");
    await withPhones(async (calls) => {
      const p = await approvedPost("ph7");
      await sendToPhones({ postId: p.id, title: p.title, file: path.join(lib, "renders", "ph7-story.jpg"), caption: "Full caption" });
      calls.messages.length = 0;
      const me = await idFor(p.id, "Me");
      await handleWebhook(statusEvent(me, "failed", { code: 131047 }));
      await handleWebhook(statusEvent(me, "failed", { code: 131047 })); // Meta retries
      assert.equal(calls.messages.length, 1, "one template, even when the webhook repeats");
      const tpl = calls.messages[0];
      assert.equal(tpl.to, "919876543210");
      assert.equal(tpl.template.name, "post_image");
      assert.equal(tpl.template.components[0].parameters[0].image.id, "media-1", "same file, no new upload");
      assert.equal(tpl.template.components[1].parameters[0].text, "Puzzle of the day ph7", "one line: templates refuse line breaks");
      let after = await queue.getPost(p.id);
      assert.equal(after.phoneDelivery.find((d) => d.name === "Me").kind, "template");

      // An old (retried) event never sends; a stranger's message is ignored.
      const inbound = (from, at = Date.now()) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "PNID" }, messages: [{ from, timestamp: String(Math.floor(at / 1000)), type: "text" }] } }] }] });
      await handleWebhook(inbound("919876543210", Date.now() - 2 * 60 * 60_000));
      await handleWebhook(inbound("919999999999"));
      assert.equal(calls.messages.length, 1);
      await handleWebhook(inbound("919876543210"));
      await handleWebhook(inbound("919876543210"));
      assert.equal(calls.messages.length, 2, "the full post once");
      assert.equal(calls.messages[1].image.caption, "Full caption");
      after = await queue.getPost(p.id);
      assert.equal(after.phoneDelivery.find((d) => d.name === "Me").kind, "full");
    }, { templateImage: "post_image" });
  });

  t("outside the window with no template: says how to open it, sends nothing", async () => {
    const { handleWebhook, sendToPhones } = await import("../src/publish/whatsapp.mjs");
    await withPhones(async (calls) => {
      const p = await approvedPost("ph8");
      await sendToPhones({ postId: p.id, title: p.title, file: path.join(lib, "renders", "ph8-story.jpg"), caption: "c" });
      calls.messages.length = 0;
      await handleWebhook(statusEvent(await idFor(p.id, "Wife"), "failed", { code: 131047 }));
      assert.equal(calls.messages.length, 0);
      const d = (await queue.getPost(p.id)).phoneDelivery.find((x) => x.name === "Wife");
      assert.equal(d.status, "failed");
      assert.match(d.error, /send any message to the sender number/);
    });
  });
});

describe("🚀 growth: one ask, results, comments, partners (owner's request 2026-11-23)", () => {
  const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
  const posted = (id, results, extra = {}) =>
    queue.createPost({ id, title: `Posted ${id}`, status: "posted", kind: "image", platforms: Object.keys(results), assets: [{ id: "renders/x.png" }], results, notes: "Puzzle: 7 + 5 = ? Answer: B (12), because 7 + 5 = 12.", ...extra });

  // Meta connected (tokens only) and Graph faked; anything else goes through as usual.
  async function withMeta(fn, handler) {
    const realFetch = globalThis.fetch;
    const calls = [];
    await store.saveTokens({ meta: { pageId: "PG", pageName: "SkillStar", pageToken: "ptok", igUserId: "IGU", igUsername: "skillstar.in", permissions: ["instagram_manage_insights", "read_insights", "pages_manage_engagement", "pages_read_user_content", "instagram_manage_comments"], connectedAt: new Date().toISOString() } });
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (!u.startsWith("https://graph.facebook.com/")) return realFetch(url, opts);
      const parsed = new URL(u);
      const body = opts.body ? Object.fromEntries(new URLSearchParams(String(opts.body))) : {};
      calls.push({ method: opts.method || "GET", path: parsed.pathname.replace(/^\/v[\d.]+/, ""), query: Object.fromEntries(parsed.searchParams), body });
      return handler(calls.at(-1));
    };
    try {
      await fn(calls);
    } finally {
      globalThis.fetch = realFetch;
      await store.saveTokens({ meta: null });
    }
  }

  t("the copy check blocks engagement bait, never a real ask", async () => {
    for (const bait of ["Like and share with every parent!", "Tag 3 friends who need this", "Comment YES if your child got it", "Follow for follow 🙏", "Type DONE below to get the answer"]) {
      assert.ok((await checkCopy({ texts: [bait] })).errors.some((e) => e.rule === "engagement-bait"), bait);
    }
    for (const fine of ["Which answer did your child pick, and how did they work it out? 👇", "Comment B below if you got it", "Save this for practice time 📌", "Share this with your child tonight", "A new puzzle every Monday: follow so you don't miss one"]) {
      assert.ok(!(await checkCopy({ texts: [fine] })).errors.some((e) => e.rule === "engagement-bait"), fine);
    }
  });

  t("Instagram collabs and trial reels: up to 3 clean usernames, trials only on reels, the queue refuses the rest", async () => {
    const { cleanCollaborators, instagramExtras } = await import("../src/publish/meta.mjs");
    assert.deepEqual(cleanCollaborators(["@Maths.With.Anu", "maths.with.anu", " tuition_hub "]), ["maths.with.anu", "tuition_hub"]);
    assert.throws(() => cleanCollaborators(["a", "b", "c", "d"]), /up to 3/);
    assert.throws(() => cleanCollaborators(["anu@gmail.com"]), /isn't an Instagram username/);
    assert.deepEqual(instagramExtras({ kind: "video", collaborators: ["anu"], trial: "MANUAL" }), { collaborators: ["anu"], trial_params: { graduation_strategy: "MANUAL" } });
    assert.deepEqual(instagramExtras({ kind: "image", story: true, collaborators: ["anu"] }), {}, "stories take neither");
    assert.throws(() => instagramExtras({ kind: "image", trial: "MANUAL" }), /Only reels/);
    await assert.rejects(queue.createPost({ title: "t", kind: "image", trialReel: "MANUAL" }), /Only reels/);
    await assert.rejects(queue.createPost({ title: "t", collaborators: ["a", "b", "c", "d"] }), /up to 3/);
    const ok = await queue.createPost({ title: "t", kind: "video", trialReel: "SS_PERFORMANCE", collaborators: ["anu"] });
    assert.equal(ok.trialReel, "SS_PERFORMANCE");
  });

  t("Instagram reels: a failed upload starts again with a new container, and the reel is published once", async () => {
    const { postInstagram } = await import("../src/publish/meta.mjs");
    const file = path.join(lib, "reel-retry.mp4");
    writeFileSync(file, "not really a video");
    const realFetch = globalThis.fetch;
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
    const FAILED = () => json({ debug_info: { retriable: false, type: "ProcessingFailedError", message: "Request processing failed" } }, 400);
    const OK = () => json({ success: true });
    // uploads: what each upload answers; statuses: each container's status_code.
    const run = async (uploads, statuses = []) => {
      const seen = { containers: 0, uploads: [], published: [], log: [] };
      globalThis.fetch = async (url, opts = {}) => {
        const u = new URL(String(url));
        if (u.hostname === "rupload.facebook.com") {
          seen.uploads.push(u.pathname.split("/").pop());
          assert.equal(opts.headers.file_size, "18");
          return uploads[seen.uploads.length - 1]();
        }
        if (u.hostname !== "graph.facebook.com") return realFetch(url, opts);
        if (u.pathname.endsWith("/IGU/media")) return json({ id: `C${(seen.containers += 1)}` });
        if (u.pathname.endsWith("/IGU/media_publish")) {
          seen.published.push(new URLSearchParams(String(opts.body)).get("creation_id"));
          return json({ id: "M1" });
        }
        if (/\/C\d+$/.test(u.pathname)) return json({ status_code: statuses[seen.containers - 1] || "FINISHED" });
        return json({ permalink: "https://www.instagram.com/reel/x/" });
      };
      seen.result = await postInstagram({ kind: "video", files: [file], caption: "c", log: (l) => seen.log.push(l), uploadWaits: [0, 0, 0] }).catch((err) => err);
      return seen;
    };
    await store.saveTokens({ meta: { pageId: "PG", pageToken: "ptok", igUserId: "IGU" } });
    try {
      let r = await run([FAILED, () => { throw new TypeError("fetch failed"); }, OK]);
      assert.equal(r.result.url, "https://www.instagram.com/reel/x/");
      assert.deepEqual(r.uploads, ["C1", "C2", "C3"], "a new container each time");
      assert.deepEqual(r.published, ["C3"], "published once, from the upload that worked");
      assert.equal(r.log.length, 2);

      r = await run([OK, OK], ["ERROR"]);
      assert.deepEqual(r.published, ["C2"], "a container Instagram couldn't process is made again too");

      r = await run([FAILED, FAILED, FAILED, FAILED]);
      assert.match(r.result.message, /Request processing failed \(tried 4 times\)/);
      assert.deepEqual(r.published, []);

      r = await run([() => json({ debug_info: { message: "unauthorized user request" } }, 400)]);
      assert.match(r.result.message, /unauthorized/);
      assert.equal(r.uploads.length, 1, "a refused login isn't retried");
    } finally {
      globalThis.fetch = realFetch;
      await store.saveTokens({ meta: null });
    }
  });

  t("focus (Settings → Growth): puzzles for one group only; blank rotates through everyone", async () => {
    const { planWeek, puzzleRotation } = await import("../src/planner.mjs");
    assert.equal(puzzleRotation().focused, false);
    const saved = settings.plan;
    settings.plan = { focusClasses: "Class 4, Class 5", focusSubjects: "Maths" };
    try {
      const r = await planWeek({ start: "2099-06-08" });
      const puzzles = r.created.filter((c) => /^(Puzzle|Practice sheet)/.test(c.title));
      assert.ok(puzzles.length >= 2, JSON.stringify(r.created.map((c) => c.title)));
      for (const p of puzzles) assert.match(p.title, /: Class [45] Maths$/, p.title);
    } finally {
      settings.plan = saved;
    }
  });

  t("weekly review: this week vs last, installs per post, and notes only where the numbers say so", async () => {
    const { buildReview } = await import("../src/insights.mjs");
    const now = Date.parse("2099-07-10T12:00:00Z");
    const day = 86_400_000;
    const posts = [
      { id: "r1", title: "Puzzle reel", slot: "fri-puzzle", kind: "video", postedAt: now - 1 * day },
      { id: "r2", title: "Practice sheet", slot: "sun-practice", kind: "carousel", postedAt: now - 2 * day },
      { id: "r3", title: "Blog tip", slot: "wed-blog", kind: "image", postedAt: now - 3 * day },
      { id: "r4", title: "Old demo", slot: "tue-demo", kind: "video", postedAt: now - 9 * day },
      { id: "r5", title: "Old tip", slot: "wed-blog", kind: "image", postedAt: now - 10 * day },
    ];
    const rows = [
      { postId: "r1", platform: "instagram", metrics: { views: 900, reach: 800, likes: 20, comments: 6, saved: 2, shares: 1, reels_skip_rate: 62 } },
      { postId: "r1", platform: "youtube", metrics: { views: 300, likes: 5, comments: 1, avgViewPercent: 35, subscribersGained: 0 } },
      { postId: "r2", platform: "instagram", metrics: { views: 400, reach: 350, likes: 15, comments: 2, saved: 40, shares: 12, follows: 6, profile_visits: 30 } },
      { postId: "r3", platform: "instagram", metrics: { views: 200, reach: 180, likes: 5, comments: 0, saved: 1, shares: 0, follows: 0, profile_visits: 5 } },
      { postId: "r4", platform: "instagram", metrics: { views: 150, reach: 120, likes: 3, comments: 0, saved: 0, shares: 0 } },
      { postId: "r5", platform: "instagram", metrics: { views: 100, reach: 90, likes: 2, comments: 0, saved: 1, shares: 0, follows: 1, profile_visits: 4 } },
      { postId: "r3", platform: "facebook", error: "Meta: (#10) permission" },
    ];
    const growth = { installs: [{ campaign: "r2", installs: 4, platform: "android", source: "instagram" }, { campaign: "zz", installs: 9, platform: "android", source: "x" }], daily: [{ date: "2099-07-08", newFamilies: 3, visitors: 50, mockTestsTaken: 9 }, { date: "2099-07-01", newFamilies: 1, visitors: 20, mockTestsTaken: 2 }] };
    const r = buildReview({ posts, rows, growth, now, days: 7 });
    assert.equal(r.week.posts, 3);
    assert.equal(r.previous.posts, 2);
    assert.equal(r.week.views, 900 + 300 + 400 + 200);
    assert.equal(r.week.installs, 4, "installs come from the post's own utm_campaign");
    assert.equal(r.week.newFamilies, 3);
    assert.equal(r.previous.newFamilies, 1);
    const seen = r.notes.map((n) => n.seen);
    assert.ok(seen.includes("People leave the reel early"), "skip rate 62% / 35% watched");
    assert.deepEqual(r.notes.find((n) => n.seen === "People leave the reel early").posts.map((p) => p.id), ["r1"]);
    assert.ok(seen.includes("Lots of saves") && seen.includes("Lots of shares"), JSON.stringify(seen));
    assert.equal(r.best[0].id, "r2");
    assert.deepEqual(r.posts.find((p) => p.id === "r3").errors, ["facebook: Meta: (#10) permission"]);
    assert.equal(r.slots.find((s) => s.slot === "sun-practice").installs, 4);
    // A new page (fewer than 3 posts with numbers) gets numbers, not advice built on two posts.
    assert.equal(buildReview({ posts: posts.slice(1, 3), rows, now }).adviceNeedsHistory, true);
  });

  t("results: reads Instagram and Facebook numbers for recent posts and keeps errors per post", async () => {
    const { resultsOverview, syncResults } = await import("../src/insights.mjs");
    await posted("res1", { instagram: { status: "posted", id: "IGM1", at: ago(60 * 24) }, facebook: { status: "posted", id: "PG_1", at: ago(60 * 24) }, whatsapp: { status: "posted", id: "exports/x", at: ago(60 * 24) } });
    await withMeta(async (calls) => {
      const r = await syncResults({ log: () => {} });
      assert.equal(r.read, 2, JSON.stringify(r));
      assert.ok(!calls.some((c) => /exports/.test(c.path)), "WhatsApp has nothing to read");
      const o = await resultsOverview({ days: 7 });
      const row = o.posts.find((p) => p.id === "res1");
      assert.equal(row.views, 500);
      assert.equal(row.saves, 25);
      assert.equal(row.shares, 7 + 3);
      assert.equal(row.likes, 40 + 11);
    }, ({ path: p, query }) => {
      if (p === "/IGM1/insights") return Response.json({ data: query.metric.split(",").map((name) => ({ name, values: [{ value: { views: 500, reach: 420, saved: 25, shares: 7, likes: 40, comments: 4, total_interactions: 76, follows: 2, profile_visits: 9 }[name] ?? 0 }] })) });
      if (p === "/PG_1") return Response.json({ shares: { count: 3 }, reactions: { summary: { total_count: 11 } }, comments: { summary: { total_count: 1 } } });
      return Response.json({ error: { message: "(#100) The value must be a valid insights metric" } }, { status: 400 });
    });
  });

  t("comments: read after posting, drafted without names, sent once by the owner's click, never on challenge posts", async () => {
    const { draftCommentReply, nextCommentsCheck, sendCommentReply, setCommentSkipped, syncComments, commentsOverview } = await import("../src/comments.mjs");
    await posted("cm1", { instagram: { status: "posted", id: "IGC1", at: ago(50) } });
    await posted("cm2", { instagram: { status: "posted", id: "IGCH", at: ago(50) } }, { theme: "challenge-launch" });
    assert.ok((await nextCommentsCheck()).getTime() <= Date.now(), "the +45 min check is due");
    const savedProvider = settings.ai.edit.provider;
    settings.ai.edit.provider = "anthropic";
    const told = [];
    const ask = async ({ text }) => (told.push(text), /Comment: 12/.test(text) ? { reply: "Yes, 12 is right! 7 + 5 = 12. Well done to your little one 🌟" } : { skip: true, why: "just an emoji" });
    try {
      await withMeta(async (calls) => {
        const r = await syncComments({ ask, log: () => {} });
        assert.equal(r.added, 3, JSON.stringify(r)); // c4 is our own; c3 arrives already answered
        assert.ok(!calls.some((c) => c.path.startsWith("/IGCH")), "a challenge post's comments are entries, never replied to");
        assert.ok(told.every((x) => !/asha\.mum|grandpa_k/.test(x)), "commenters' names never go to the AI");
        assert.ok(told.some((x) => /Answer: B \(12\)/.test(x)), "the AI knows the puzzle's answer from the post's notes");
        const o = await commentsOverview({ filter: "new" });
        assert.equal(o.counts.new, 2);
        const right = o.comments.find((c) => c.text === "12");
        assert.match(right.draft.text, /12 is right/);
        assert.equal(o.counts.replied, 1, "one we had already answered in the app");
        await assert.rejects(sendCommentReply(right.id, "Like and share with your friends!"), /Engagement bait/);
        await sendCommentReply(right.id, right.draft.text);
        const sent = calls.filter((c) => c.method === "POST");
        assert.equal(sent.length, 1);
        assert.equal(sent[0].path, "/c1/replies");
        assert.match(sent[0].body.message, /12 is right/);
        await assert.rejects(sendCommentReply(right.id, "Again"), /already answered/);
        const emoji = o.comments.find((c) => c.text === "🔥");
        assert.equal((await draftCommentReply(emoji.id, { ask })).skip, true);
        await setCommentSkipped(emoji.id, true);
        assert.equal((await commentsOverview({ filter: "new" })).counts.new, 0);
      }, ({ method, path: p }) => {
        if (method === "GET" && p === "/IGC1/comments") {
          return Response.json({ data: [
            { id: "c1", text: "12", username: "asha.mum", timestamp: ago(30) },
            { id: "c2", text: "🔥", username: "grandpa_k", timestamp: ago(20) },
            { id: "c3", text: "Thanks!", username: "dad.of.two", timestamp: ago(40), replies: { data: [{ username: "skillstar.in" }] } },
            { id: "c4", text: "Our own note", username: "skillstar.in", timestamp: ago(45) },
          ] });
        }
        if (method === "POST" && p === "/c1/replies") return Response.json({ id: "r1" });
        return Response.json({ data: [] });
      });
    } finally {
      settings.ai.edit.provider = savedProvider;
    }
  });

  t("partners: public details only; agreed Instagram partners feed the collab picker", async () => {
    const { collabHandles, listPartners, removePartner, savePartner } = await import("../src/partners.mjs");
    await assert.rejects(savePartner({ name: "" }), /name/);
    await assert.rejects(savePartner({ name: "Anu", handle: "anu@gmail.com" }), /never an email/);
    await assert.rejects(savePartner({ name: "Anu", handle: "9876543210" }), /never an email or a phone number/);
    const a = await savePartner({ name: "Anu's Maths Tuition", platform: "instagram", handle: "@Maths.With.Anu", kind: "tuition" });
    assert.equal(a.status, "idea");
    assert.deepEqual(await collabHandles(), []);
    await savePartner({ id: a.id, status: "agreed" });
    assert.deepEqual(await collabHandles(), [{ handle: "maths.with.anu", name: "Anu's Maths Tuition" }]);
    assert.equal((await listPartners()).length, 1);
    await removePartner(a.id);
    assert.equal((await listPartners()).length, 0);
  });

  t("a story poll's words follow the same rules", async () => {
    const { checkPost } = await import("../src/studio.mjs");
    const p = await queue.createPost({ title: "poll", assets: [{ id: "renders/x.png" }], poll: { question: "Guaranteed full marks?", options: ["Yes", "No"] } });
    const c = await checkPost(p.id);
    assert.ok(c.errors.some((e) => e.platform === "story poll" && e.rule === "results"), JSON.stringify(c.errors));
    await assert.rejects(queue.createPost({ title: "bad poll", poll: { question: "Q", options: ["only one"] } }), /exactly 2 answers/);
  });
});

describe("🪄 smart tricks: voiced reels for every class and subject (owner's request 2026-11-23)", () => {
  t("the Monday trick reel rotates through every class band and subject, with a voice-over", async () => {
    const plan = await import("../src/socialPlan.mjs");
    const slot = plan.WEEK.find((s) => s.id === "mon-trick");
    assert.ok(slot && slot.kind === "video" && slot.template === "reel" && slot.pillar === "tricks" && slot.platforms.includes("youtube"));
    const pairs = new Set();
    for (let w = 0; w < plan.TRICK_CLASSES.length * plan.TRICK_SUBJECTS.length; w += 1) {
      const x = plan.trickFor(w);
      pairs.add(`${x.trickCls}|${x.trickSubject}`);
    }
    assert.equal(pairs.size, plan.TRICK_CLASSES.length * plan.TRICK_SUBJECTS.length, "every class band meets every subject before one repeats");
    assert.ok(plan.TRICK_CLASSES.includes("LKG-UKG") && plan.TRICK_CLASSES.includes("Class 11-12"), "LKG to Class 12");
    for (const idea of plan.TRICK_IDEAS) assert.ok(plan.TRICK_CLASSES.includes(idea.cls) && plan.TRICK_SUBJECTS.includes(idea.subject), idea.idea);
    const brief = slot.brief({ ...plan.trickFor(30), tricksDone: ["the planets in order"] });
    assert.match(brief, /Class 3-4 Maths/);
    assert.match(brief, /9 times table on ten fingers/);
    assert.match(brief, /never repeat: the planets in order/);
    assert.match(brief, /"say"/);
    assert.match(brief, /never a video aimed at children/);
    for (const s of [plan.WEEK.find((x) => x.id === "wed-gk"), plan.DAY_SLOTS.reel]) assert.match(s.brief({ gk: "space", day: { name: "Children's Day", note: "" } }), /"say"/, `${s.id} is voiced too`);
  });

  t("the 9 times table on fingers: one finger down shows the fingers before (tens) and after (ones)", async () => {
    const { splitOf, downOf, reelHtml } = await import("../src/templates/reel.mjs");
    for (let n = 1; n <= 10; n += 1) {
      const s = splitOf({ down: [n] });
      assert.equal(s.left * 10 + s.right, n * 9, `${n} × 9`);
    }
    assert.equal(splitOf({ down: [3, 4] }), null, "two fingers down: no split");
    assert.equal(splitOf({ down: [3] }, { split: false }), null);
    assert.deepEqual(downOf({ down: [0, 3, "4", 11, 3] }), [3, 4]);
    const html = reelHtml({ storyboard: { scenes: [{ type: "hands", duration: 5, steps: [{ down: [3], text: "3 × 9 = 27" }] }, { type: "board", duration: 4, lines: ["23 × 11", { text: "2 (2+3) 3 = 253" }] }] }, width: 1080, height: 1920 });
    assert.equal((html.match(/class="fg"/g) || []).length, 10, "ten fingers");
    assert.match(html, /3 × 9 = 27/);
    assert.equal((html.match(/class="bline"/g) || []).length, 2);
    assert.match(html, /"stepStarts":\[0\.4/);
  });

  t("narration voices each line and stretches its scene or step to fit; skipped without a voice provider", async () => {
    const { narrate } = await import("../src/video.mjs");
    const make = () => ({
      lang: "en",
      scenes: [
        { type: "title", headline: "Hook", duration: 2.5, say: "Here's a trick." },
        { type: "hands", duration: 3, steps: [{ down: [1], say: "One." }, { down: [2] }, { down: [3], say: "Three." }] },
        { type: "endcard", duration: 3 },
      ],
    });
    const spoken = [];
    const sb = make();
    const r = await narrate(sb, { voiceOn: true, speak: async (text, lang) => (spoken.push([text, lang]), { abs: `/v/${spoken.length}.mp3` }), measure: () => 3 });
    assert.deepEqual(spoken.map((x) => x[0]), ["Here's a trick.", "One.", "Three."]);
    assert.equal(sb.scenes[0].duration, 3.8, "the title lasts 0.3 s + its 3 s line + 0.5 s");
    assert.deepEqual(sb.scenes[1]._stepStarts, [0.4, 3.75, 5.95], "a voiced step lasts its line + 0.35 s; a silent one 2.2 s");
    assert.equal(sb.scenes[1].duration, 9.8, "the last step's end + 0.5 s");
    assert.deepEqual(r.lines.map((l) => l.at), [0.3, 4.2, 9.75], "each line starts with its scene or step");
    const none = make();
    const skipped = await narrate(none, { voiceOn: false, speak: async () => assert.fail("no provider: nothing is voiced") });
    assert.match(skipped.skipped, /No voice provider/);
    assert.equal(none.scenes[0].duration, 2.5, "timing unchanged");
    const own = await narrate({ ...make(), voiceover: "inbox/me.mp3" }, { voiceOn: true, speak: async () => assert.fail("the owner's own voice-over wins") });
    assert.match(own.skipped, /own voiceover/);
  });

  t("spoken lines and step texts go through the copy check", async () => {
    const { textsOf } = await import("../src/studio.mjs");
    const words = textsOf({ scenes: [{ type: "hands", say: "Hi", steps: [{ down: [1], text: "1 × 9 = 9", say: "Fold finger one" }] }, { type: "board", lines: [{ text: "VIBGYOR", say: "Violet first" }] }] });
    for (const w of ["Hi", "1 × 9 = 9", "Fold finger one", "VIBGYOR", "Violet first"]) assert.ok(words.includes(w), w);
    const r = await checkCopy({ texts: ["This cheat code makes tables easy"], platform: "instagram" });
    assert.ok(r.errors.some((e) => e.rule === "cheating"), "tricks are never called cheat codes");
  });

  t("plan_week makes the trick idea on Monday 17:30 with its class band and subject", async () => {
    const { planWeek } = await import("../src/planner.mjs");
    const r = await planWeek({ start: "2099-05-04" });
    const trick = r.created.find((c) => c.date.startsWith("2099-05-04T17:30"));
    assert.ok(trick, "a smart trick on Monday");
    assert.match(trick.title, /^Smart trick: (LKG-UKG|Class \d+-\d+) /);
    const post = await queue.getPost(trick.id);
    assert.equal(post.action, "save");
    assert.equal(post.series.name, "Smart trick");
    // A one-off trick made by hand (theme "tricks", no slot) counts in the series and is never repeated.
    await queue.createPost({ title: "Smart trick: Class 3-4 Maths", theme: "tricks", kind: "video", date: "2099-05-14T17:30:00+05:30", status: "draft", notes: "the 9 times table on ten fingers" });
    const next = await planWeek({ start: "2099-05-18" });
    const trick2 = await queue.getPost(next.created.find((c) => c.date.startsWith("2099-05-18T17:30")).id);
    assert.equal(trick2.series.number, post.series.number + 2, "the slot post and the one-off both count");
    assert.match(trick2.brief, /never repeat: .*the 9 times table on ten fingers/);
  });
});

describe("every module loads", () => {
  // A syntax error in a module no test imports (2026-11-24: mcp.mjs) broke every MCP call after deploy.
  it("every file under src/ and bin/ parses, and the MCP server module imports", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(path.join(dir, n)).isDirectory() ? walk(path.join(dir, n)) : /\.m?js$/.test(n) ? [path.join(dir, n)] : []));
    const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
    const files = [...walk(path.join(here, "../src")), ...walk(path.join(here, "../bin"))];
    assert.ok(files.length > 40, `found ${files.length} files`);
    for (const f of files) {
      const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
      assert.equal(r.status, 0, `${path.relative(here, f)}: ${r.stderr.split("\n").slice(-3).join(" ")}`);
    }
    await import("../src/mcp.mjs");
  });
});
