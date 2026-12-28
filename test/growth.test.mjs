// The new tools: Store (ASO), SEO tools, Phone studio, AI posters and UGC videos.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { ludo, star, start, stop } from "./setup.mjs";

const aso = await import("../src/aso.mjs");
const seo = await import("../src/seoTools.mjs");
const phone = await import("../src/phone.mjs");
const ugc = await import("../src/ugc.mjs");
const posters = await import("../src/aiPoster.mjs");
const { shotProblems, renderShots, SHOT_SIZES } = await import("../src/storeShots.mjs");
const { paths, relLibrary } = await import("../src/config.mjs");
const { addAsset } = await import("../src/library.mjs");
const queue = await import("../src/queue.mjs");
const { ffmpeg, probe } = await import("../src/video.mjs");

let clip; // a 3-second test video with sound
async function testClip() {
  if (clip) return clip;
  mkdirSync(paths.inbox, { recursive: true });
  const f = path.join(paths.inbox, "clip.mp4");
  await ffmpeg(["-f", "lavfi", "-i", "testsrc2=size=540x960:rate=30:duration=3", "-f", "lavfi", "-i", "sine=frequency=300:duration=3", "-metadata", "location=+10.0+76.0/", "-metadata", "title=secret", "-pix_fmt", "yuv420p", "-shortest", f]);
  await addAsset(relLibrary(f), { source: "camera", title: "clip" });
  return (clip = { abs: f, id: relLibrary(f) });
}
async function testScreen() {
  const f = path.join(paths.inbox, "screen.png");
  mkdirSync(paths.inbox, { recursive: true });
  await ffmpeg(["-f", "lavfi", "-i", "color=c=0x2C3A86:size=1080x2340", "-frames:v", "1", f]);
  await addAsset(relLibrary(f), { source: "phone", device: "phone", title: "screen" });
  return relLibrary(f);
}

before(start);
after(stop);

describe("store listings", () => {
  const codes = async (store, fields, keywords = []) => (await aso.checkListing({ store, fields, keywords })).issues;
  it("starts with Ludo's researched texts, and they pass", ludo(async () => {
    const list = await aso.listListings();
    assert.equal(list.length, 6);
    for (const l of list.filter((x) => /^en/.test(x.locale))) {
      const { check } = await aso.getListing(l.store, l.locale);
      assert.deepEqual(check.issues.filter((i) => i.level === "error"), [], `${l.store} ${l.locale}`);
      assert.ok(check.score >= 80, `${l.store} ${l.locale} ${check.score} ${JSON.stringify(check.issues)}`);
    }
    assert.equal(list.filter((l) => l.needsNative).length, 3);
  }));
  // The live text says "official links for each exam": the rule flags it for the owner to decide. Nothing else may be wrong.
  it("starts SkillStar from its own listing, within the stores' limits", star(async () => {
    const list = await aso.listListings();
    assert.deepEqual(list.map((l) => l.store).sort(), ["ios", "play"]);
    for (const l of list) assert.deepEqual((await aso.getListing(l.store, l.locale)).check.issues.filter((i) => i.level === "error" && !/“official”/.test(i.message)), [], l.store);
  }));
  it("finds what stores reject", ludo(async () => {
    const e = (await codes("play", { title: "Best Ludo Game #1 Free Ludo King!!", short: "Install now 🎲", full: "x" })).filter((i) => i.level === "error").map((i) => i.message).join("\n");
    for (const want of [/limit is 30/, /Best/, /another app's name/, /Install now/, /emoji/i]) assert.match(e, want);
  }));
  it("finds hidden competitor names and wasted keywords", ludo(async () => {
    const list = await codes("ios", { title: "DHIL Ludo: Offline Board Games", subtitle: "Ludo with friends", keywords: "ludo king,dice, dices,games", full: "Play." });
    const text = list.map((i) => i.message).join("\n");
    assert.match(text, /another app's name/);
    assert.match(text, /spaces after commas/);
    assert.match(text, /Said twice.*ludo/);
    assert.match(text, /Same word twice/);
    assert.match(text, /Already in the name or subtitle: games/);
  }));
  it("matches searches by words, plurals included", () => {
    assert.ok(aso.covers("DHIL Ludo: Offline Board Games", "board game offline"));
    assert.ok(!aso.covers("DHIL Ludo: Offline Board Games", "chess offline"));
    assert.ok(aso.covers("സാപ് ലൂഡോ ഗെയിം", "ലൂഡോ"));
  });
  it("keeps history, and a change is no longer marked live", ludo(async () => {
    await aso.saveListing({ store: "play", locale: "en-US", live: true });
    const l = await aso.saveListing({ store: "play", locale: "en-US", fields: { short: "Ludo with family, online or offline, and seven more board games in one place." } });
    assert.equal(l.live, false);
    const [h] = await aso.listingHistory();
    assert.match(h.changed.short.from, /with friends or offline/);
    await assert.rejects(aso.saveListing({ store: "play", locale: "../x", fields: {} }));
  }));
  it("exports for fastlane and Expo, never over a limit", ludo(async () => {
    const f = await aso.exportListings("fastlane");
    assert.ok(f.some((x) => x.path === "metadata/android/en-US/title.txt"));
    assert.ok(f.some((x) => x.path === "metadata/en-GB/keywords.txt"));
    assert.ok(JSON.parse((await aso.exportListings("expo"))[0].text).apple.info["en-US"].keywords.includes("pachisi"));
  }));
});

describe("positions and competitors", () => {
  const apps = [{ trackId: 1, trackName: "Ludo Offline Classic", artistName: "A", userRatingCount: 100000, averageUserRating: 4.6 }, { trackId: 6852496347, trackName: "DHIL Ludo", artistName: "D" }];
  const fake = (seen) => async (url) => {
    seen.push(url);
    const lookup = url.includes("/lookup");
    return { ok: true, status: 200, json: async () => ({ results: lookup ? [{ trackId: 999999, trackName: "Rival Dice", artistName: "R", version: String(seen.filter((u) => u.includes("/lookup")).length), description: "Rainy evening puzzles. Rainy evening fun.", screenshotUrls: [] }] : apps }) };
  };
  it("finds our place and the competition from Apple's search", ludo(async () => {
    const seen = [];
    await aso.checkRanks({ fetcher: fake(seen), terms: ["ludo offline"] });
    assert.equal(seen.length, 3); // one per country
    assert.ok(seen.every((u) => /^https:\/\/itunes\.apple\.com\/search\?term=ludo\+offline&country=(in|us|ae)&entity=software/.test(u)), seen.join());
    const r = (await aso.rankTable()).find((x) => x.store === "ios" && x.country === "in");
    assert.equal(r.rank, 2);
    assert.ok(r.strength > 0 && r.strength <= 100);
  }));
  it("keeps Play positions typed by hand", ludo(async () => {
    await aso.recordRank({ term: "ludo offline", store: "play", country: "in", rank: 41 });
    assert.equal((await aso.rankTable()).find((x) => x.store === "play").rank, 41);
    await assert.rejects(aso.recordRank({ term: "x", rank: -3 }));
  }));
  it("watches a competitor and says what changed", ludo(async () => {
    const seen = [];
    const f = fake(seen);
    const [c] = await aso.addCompetitor("https://apps.apple.com/in/app/rival/id999999", { fetcher: f });
    assert.equal(c.name, "Rival Dice");
    assert.equal(c.changes.length, 0);
    await aso.checkRanks({ fetcher: f, terms: [] });
    assert.deepEqual((await aso.listCompetitors())[0].changes.map((x) => x.field), ["version"]);
    assert.ok((await aso.keywordGaps()).some((g) => g.term === "rainy evening"));
    await assert.rejects(aso.addCompetitor("6852496347"));
  }));
  it("doesn't check by itself unless switched on", ludo(async () => assert.equal(await aso.nextAsoCheck(), null)));
  it("refuses another app's name as a keyword", ludo(async () => assert.rejects(aso.saveKeyword({ term: "ludo king" }))));
  it("only calls a test won when it's sure", () => {
    assert.equal(aso.compare({ visitorsA: 100, installsA: 5, visitorsB: 100, installsB: 9 }).sure, false);
    assert.equal(aso.compare({ visitorsA: 2000, installsA: 200, visitorsB: 2000, installsB: 280 }).verdict, "Better: keep the change.");
    assert.equal(aso.compare({ visitorsA: 10, installsA: 20, visitorsB: 1, installsB: 0 }), null);
  });
});

describe("store pictures", () => {
  it("refuses words stores reject", ludo(async () => {
    assert.ok((await shotProblems([{ headline: "The best Ludo" }])).length);
    assert.ok((await shotProblems([{ headline: "Win cash" }])).length);
    assert.deepEqual(await shotProblems([{ headline: "Play offline with family" }]), []);
  }));
  it("makes exact sizes", ludo(async () => {
    const screen = await testScreen();
    const { files } = await renderShots({ shots: [{ headline: "Play offline with family", sub: "No internet needed", screen, mood: "teal" }], sizes: ["play-phone", "iphone-69", "feature"] });
    assert.equal(files.length, 3);
    const { readFileSync } = await import("node:fs");
    for (const f of files) {
      const b = readFileSync(path.join(paths.library, f.id));
      assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [SHOT_SIZES[f.size].width, SHOT_SIZES[f.size].height]);
      assert.deepEqual(f.missing, []);
    }
  }));
});

describe("SEO tools", () => {
  const publicDns = async () => [{ address: "93.184.216.34" }];
  it("only fetches the app's own public pages", ludo(async () => {
    assert.equal((await seo.ownPage("/rules.html", { resolve: publicDns })).href, "https://ludo.dhiltech.com/rules.html");
    for (const bad of ["https://example.com/", "http://169.254.169.254/latest", "https://ludo.dhiltech.com.evil.com/", "file:///etc/passwd", "https://ludo.dhiltech.com:8443/"]) await assert.rejects(seo.ownPage(bad, { resolve: publicDns }), bad);
    await assert.rejects(seo.ownPage("/", { resolve: async () => [{ address: "10.0.0.5" }] }), /private/);
    await assert.rejects(seo.ownPage("/", { resolve: async () => [{ address: "::ffff:127.0.0.1" }] }), /private/);
  }));
  it("audits a page against a search", ludo(async () => {
    const html = `<html lang="en"><head><title>Ludo rules for the whole family, explained</title><meta name="viewport" content="x"></head><body><h1>Ludo rules</h1><p>How to play ludo.</p></body></html>`;
    const r = seo.auditHtml(html, { url: "https://ludo.dhiltech.com/rules.html", query: "ludo rules" });
    assert.equal(r.match.title, true);
    assert.ok(r.issues.some((i) => i.code === "no-description"));
    assert.ok(r.issues.some((i) => i.code === "no-smart-banner"));
    const n = seo.auditHtml(html.replace("<head>", '<head><meta name="robots" content="noindex">'), { url: "https://ludo.dhiltech.com/rules.html", query: "chess clock" });
    assert.ok(n.issues.some((i) => i.code === "noindex") && n.issues.some((i) => i.code === "query-body"));
    assert.ok(n.score < r.score);
  }));
  it("writes structured data that can't break out of its tag, without ratings", ludo(async () => {
    const app = seo.structuredData("app");
    assert.equal(app.applicationCategory, "GameApplication");
    assert.ok(!("aggregateRating" in app));
    const tag = seo.schemaTag("faq", { items: [{ q: "Free?", a: "</script><script>alert(1)</script>" }] });
    assert.equal((tag.match(/<\/script>/g) || []).length, 1);
    assert.throws(() => seo.structuredData("faq", { items: [] }));
  }));
  it("writes llms.txt from the facts", ludo(async () => assert.match(await seo.llmsTxt(), /^# DHIL Ludo\n[\s\S]*## Facts[\s\S]*no cash value/)));
});

describe("Phone studio", () => {
  const calls = [];
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 56, 0, 0, 9, 36]), Buffer.alloc(20)]);
  const ok = (out = "") => ({ code: 0, out: Buffer.isBuffer(out) ? out : Buffer.from(out), err: "" });
  before(() => phone.useAdbForTests(async (args) => {
    calls.push(args.join(" "));
    const a = args.join(" ");
    if (args[0] === "devices") return ok("List of devices attached\nABC123 device product:x model:Pixel_8 device:y\nZZZ unauthorized usb:1\n");
    if (a.includes("wm size")) return ok("Physical size: 1080x2340\n");
    if (a.includes("pm list")) return ok("package:com.dhiltech.ludo\n");
    if (a.includes("screencap")) return ok(png);
    if (args[2] === "pull") {
      const { copyFileSync } = await import("node:fs");
      copyFileSync(clip.abs, args[4]);
    }
    return ok();
  }));
  after(() => phone.useAdbForTests(null));
  it("lists phones and says what a locked one needs", ludo(async () => {
    const s = await phone.phoneStatus();
    assert.equal(s.devices[0].model, "Pixel 8");
    assert.equal(s.devices[0].appInstalled, true);
    assert.match(s.devices[1].help, /Allow/);
  }));
  it("never lets typed text or ids reach the phone's shell as commands", ludo(async () => {
    assert.equal(phone.textArg("a b'; rm -rf /"), "'a%sb'\\'';%srm%s-rf%s/'");
    await assert.rejects(phone.act("ABC123; reboot", { type: "key", key: "home" }));
    await assert.rejects(phone.act("ABC123", { type: "tap", x: "1; reboot", y: 1 }));
    await assert.rejects(phone.act("ABC123", { type: "key", key: "power" }));
    await assert.rejects(phone.openApp("ABC123", "com.x; reboot"));
    await assert.rejects(phone.importFromPhone("ABC123", "../../data/x.mp4"));
  }));
  it("saves a screenshot in the library", ludo(async () => {
    const s = await phone.screenshot("ABC123", { title: "Home" });
    const { listAssets } = await import("../src/library.mjs");
    assert.ok((await listAssets({ source: "phone" })).some((x) => x.id === s.id));
  }));
  it("records, saves without metadata, and deletes only its own files from the phone", ludo(async () => {
    await testClip();
    calls.length = 0;
    const r = await phone.record("ABC123", { seconds: 200, title: "Game", statusBar: false });
    assert.equal(calls.filter((c) => c.includes("screenrecord")).length, 2); // 170 s + 30 s
    assert.ok(Math.abs(r.seconds - 6) < 0.3, String(r.seconds));
    for (const c of calls.filter((x) => / rm /.test(x))) assert.match(c, /rm -f \/sdcard\/Download\/studio-rec-[0-9a-f]{8}-\d\.mp4(\.pid)?$/);
    assert.equal(phone.recordingState(), null);
  }));
  it("drops location and title from imported clips", ludo(async () => {
    const c = await testClip();
    const r = await phone.importClip(c.abs, { title: "Me", kind: "camera" });
    const { spawnSync } = await import("node:child_process");
    const meta = spawnSync(process.env.FFPROBE_PATH || "ffprobe", ["-v", "error", "-show_entries", "format_tags", "-of", "json", path.join(paths.library, r.id)], { encoding: "utf8" }).stdout;
    assert.doesNotMatch(meta, /location|secret/);
    assert.equal(r.hasAudio, true);
    const bad = path.join(paths.inbox, "x.mp4");
    writeFileSync(bad, "not a video");
    await assert.rejects(phone.importClip(bad), /isn't a video/);
  }));
  it("replays a flow scaled to another phone", () => {
    const s = phone.scaleSteps({ width: 1000, height: 2000, steps: [{ type: "tap", x: 100, y: 200 }] }, { width: 500, height: 1000 });
    assert.deepEqual([s[0].x, s[0].y], [50, 100]);
  });
});

describe("AI posters", () => {
  const good = { angle: "Family", template: "scene", data: { headline: "One more game, together", sub: "Eight board games on one phone" }, background: "An old wooden table with a board, evening light", caption: "Call the cousins and open the board. Who starts?", hashtags: ["Ludo"] };
  it("sends back what breaks the rules, then makes a draft from the one you pick", ludo(async () => {
    const asked = [];
    const ask = async ({ text }) => {
      asked.push(text);
      return { posters: asked.length === 1 ? [{ ...good, data: { headline: "Win cash with Ludo King" } }] : [good] };
    };
    const set = await posters.makePosters({ idea: "Family night", count: 1, ask, paint: async () => testScreen() });
    assert.equal(asked.length, 2);
    assert.match(asked[1], /refused/);
    assert.equal(set.variants[0].aiBackground, true);
    const p = await posters.usePoster({ set: set.id, n: 0 });
    assert.equal(p.status, "draft");
    const saved = await queue.getPost(p.id);
    assert.ok(saved.checks.ok, JSON.stringify(saved.checks));
    assert.ok(saved.checks.warnings.some((w) => w.rule === "ai-background"));
  }));
  it("makes every ready-made Ludo poster", ludo(async () => {
    const { brand } = await import("../src/brand.mjs");
    for (const p of brand.presets) {
      const r = await posters.previewPreset({ preset: p.id });
      assert.ok(r.checks.ok, `${p.id}: ${JSON.stringify(r.checks.errors)}`);
    }
    const d = posters.presetData(brand.presets.find((p) => p.id === "event"), { facts: "When: Sat, 6:30 pm\nPrize: 5,000 Gold" });
    assert.deepEqual(d.facts[0], { title: "When", text: "Sat, 6:30 pm" });
  }));
});

describe("UGC videos", () => {
  const base = { title: "House rules", hooks: ["Which house rule starts the fight?", "My uncle always wins"], lines: ["Everyone plays Ludo differently.", "Here you choose the rules.", "Then no one can argue."], caption: "What is your house rule?", hashtags: ["Ludo"] };
  it("refuses an AI or a narrator claiming to use the app", ludo(async () => {
    assert.ok((await ugc.scriptProblems({ relation: "ai", lines: ["I love this game"] })).length);
    assert.ok((await ugc.scriptProblems({ relation: "voice", lines: ["My family plays every night"] })).length);
    assert.deepEqual(await ugc.scriptProblems({ relation: "team", lines: ["We made this game for family nights"] }), []);
  }));
  it("needs a paid creator's consent before using their face", ludo(async () => {
    const c = await testClip();
    const s = await ugc.saveScript({ ...base, relation: "paid", clip: c.id });
    await assert.rejects(ugc.renderUgc(s.id), /consent/);
  }));
  it("times subtitles to the words", () => {
    const t = ugc.subtitleTimes(["one two", "one two three four"], 6);
    assert.deepEqual(t, [0, 2]);
    assert.deepEqual(ugc.subtitleTimes(["a", "b"], 6, [0, 3]), [0, 3]);
  });
  it("makes one draft per hook, marked as an ad", ludo(async () => {
    const c = await testClip();
    const s = await ugc.saveScript({ ...base, relation: "paid", clip: c.id, consent: true, screen: await testScreen(), layout: "pip" });
    const made = await ugc.renderUgc(s.id, { hooks: [0], platforms: ["instagram", "youtube"] });
    const p = await queue.getPost(made[0].postId);
    assert.equal(p.status, "draft");
    assert.equal(p.disclosure, "paid");
    assert.ok(p.checks.ok, JSON.stringify(p.checks.errors));
    const info = probe(path.join(paths.library, made[0].file));
    assert.ok(info.hasAudio && Math.abs(info.duration - 6) < 0.3, String(info.duration));
  }));
});
