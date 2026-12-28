// The MCP server, the prompt pack, the consent words and the move from DHIL Ludo's old Social Studio.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { ludo, star, start, stop } from "./setup.mjs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

const { buildServer } = await import("../src/mcp.mjs");
const { promptPack } = await import("../src/prompts.mjs");
const { consentTexts } = await import("../src/people.mjs");
const { paths } = await import("../src/config.mjs");
const { importLudoPosts } = await import("../src/importLudo.mjs");
const queue = await import("../src/queue.mjs");

before(start);
after(stop);

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer().connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  return client;
}
const names = async (c) => (await c.listTools()).tools.map((t) => t.name);

describe("MCP, one app per connection", () => {
  const CONTENT = ["content_plan", "save_content_draft", "list_challenges", "challenge_draft", "wishes_banner_draft", "list_people"];
  const EVERY = ["studio_brief", "render_poster", "render_video", "queue_post", "aso_report", "aso_save_listing", "store_pictures", "seo_audit_page", "phone_record", "ugc_scripts"];
  it("gives SkillStar its content tools", star(async () => {
    const c = await connect();
    const n = await names(c);
    for (const t of [...CONTENT, ...EVERY]) assert.ok(n.includes(t), t);
    assert.match(c.getInstructions(), /SkillStar/);
  }));
  it("gives DHIL Ludo the shared tools only, and says which app it is", ludo(async () => {
    const c = await connect();
    const n = await names(c);
    for (const t of EVERY) assert.ok(n.includes(t), t);
    for (const t of CONTENT) assert.ok(!n.includes(t), t);
    assert.match(c.getInstructions(), /ONLY on DHIL Ludo/);
    assert.doesNotMatch(c.getInstructions(), /SkillStar/);
    assert.doesNotMatch(JSON.stringify((await c.listTools()).tools), /SkillStar/);
  }));
  it("has no tool that sends a reply, publishes content or approves", star(async () => {
    const n = await names(await connect());
    assert.deepEqual(n.filter((t) => /approve|send|award|publish_(blog|guide|digest|challenge)|activate/.test(t)), []);
  }));
  it("checks copy, queues a draft and refuses to publish it", ludo(async () => {
    const c = await connect();
    const bad = await c.callTool({ name: "check_copy", arguments: { texts: ["Win money every day"] } });
    assert.equal(JSON.parse(bad.content[0].text).ok, false);
    const p = await queue.createPost({ title: "From MCP", captions: { default: { en: "One more game?" } } });
    const r = await c.callTool({ name: "publish_now", arguments: { id: p.id } });
    assert.ok(r.isError || JSON.parse(r.content[0].text).error, JSON.stringify(r));
    assert.notEqual((await queue.getPost(p.id)).status, "posted");
  }));
  it("answers a store report and the brief for both apps", async () => {
    for (const run of [star, ludo]) await run(async () => {
      const c = await connect();
      for (const name of ["aso_report", "studio_brief", "seo_targets", "phone_status"]) {
        const r = await c.callTool({ name, arguments: {} });
        assert.ok(!r.isError, `${name}: ${r.content[0].text}`);
      }
    })();
  });
});

describe("words that name the app", () => {
  it("asks consent for the right app", async () => {
    await ludo(() => assert.ok(Object.values(consentTexts()).every((t) => /DHIL Ludo/.test(t) && !/SkillStar/.test(t))))();
    await star(() => assert.ok(Object.values(consentTexts()).every((t) => /SkillStar/.test(t))))();
  });
  it("writes a prompt pack for the app, without SkillStar's characters", ludo(async () => {
    const r = await promptPack({ topic: "Playing Ludo with grandparents", lang: "en" });
    const text = JSON.stringify(r) + (r.file ? readFileSync(path.join(paths.library, r.file), "utf8") : "");
    assert.match(text, /DHIL Ludo/);
    assert.doesNotMatch(text, /SkillStar|Baba/);
  }));
});

describe("moving in from the old Social Studio", () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64");
  const posted = { state: "posted", link: "https://www.instagram.com/p/x/", id: "178", at: { $date: "2026-12-01T10:00:00Z" } };
  const pending = { state: "pending" };
  const base = { caption: "One more game?", short_caption: "One more?", hashtags: ["DhilLudo"], format: "square", template: "tip", fields: { headline: "Six!", steps: ["Roll", "Move"] }, image_id: "pic1", created_at: { $date: "2026-11-30T10:00:00Z" } };
  const posts = JSON.stringify([
    { ...base, _id: { $oid: "64b000000000000000000001" }, title: "Went out", status: "posted", platforms: ["instagram"], results: { instagram: posted }, posted_at: { $date: "2026-12-01T10:00:00Z" } },
    { ...base, _id: { $oid: "64b000000000000000000002" }, title: "Was scheduled", status: "scheduled", platforms: ["instagram", "x", "youtube"], results: { instagram: pending, x: pending, youtube: pending }, scheduled_at: { $date: "2099-01-01T10:00:00Z" } },
    { ...base, _id: { $oid: "64b000000000000000000003" }, title: "Half", status: "failed", platforms: ["instagram", "facebook"], results: { instagram: posted, facebook: { state: "unknown" } } },
    { ...base, _id: { $oid: "64b000000000000000000004" }, title: "Old", status: "archived", platforms: [], results: {} },
    { ...base, _id: { $oid: "64b000000000000000000005" }, title: "No picture", image_id: null, status: "draft", platforms: ["facebook"], results: { facebook: pending } },
  ]);
  const media = JSON.stringify([{ _id: "pic1", kind: "poster", mime: "image/jpeg", data: { $binary: { base64: jpg, subType: "00" } } }]);
  it("brings posts in safely, once", ludo(async () => {
    const r = await importLudoPosts(posts, media);
    assert.deepEqual([r.imported, r.archived, r.withoutPicture, r.alreadyHere], [4, 1, 1, 0]);
    const get = (n) => queue.getPost(`ludo-64b00000000000000000000${n}`);
    const [out, planned, half, bare] = [await get(1), await get(2), await get(3), await get(5)];
    assert.equal(out.status, "posted");
    assert.equal(out.results.instagram.url, posted.link);
    assert.equal(planned.status, "draft", "the owner approves it again");
    assert.deepEqual(planned.platforms, ["instagram", "x"]);
    assert.equal(planned.date, "2099-01-01T10:00:00.000Z");
    assert.equal(planned.captions.x.en, "One more?");
    assert.deepEqual(half.platforms, ["instagram"], "never post again where we don't know");
    assert.match(half.notes, /facebook/);
    assert.equal(bare.status, "idea");
    assert.ok(existsSync(path.join(paths.library, planned.assets[0].id)));
    assert.equal((await importLudoPosts(posts, media)).alreadyHere, 4);
    assert.ok(!(await queue.duePosts(new Date("2100-01-01"))).some((p) => p.id.startsWith("ludo-")));
  }));
  it("says so when the file isn't an export", ludo(async () => {
    await assert.rejects(importLudoPosts("{}"), /--jsonArray/);
    await assert.rejects(importLudoPosts("nope"), /mongoexport/);
  }));
});
