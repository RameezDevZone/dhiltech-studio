// Posts from DHIL Ludo's old Social Studio (its admin panel, `studio_posts` + `studio_media`),
// brought in once: docs/moving-in.md. Reads two `mongoexport --jsonArray` files.
//  - Run it again and nothing doubles: ids come from the old ids, and a post already here is left alone.
//  - A post that was approved or scheduled comes in as a DRAFT: the owner approves it again here.
//  - What already went out stays marked as posted, so it can never go out twice. A platform whose
//    result was never known ("unknown", "publishing") is left out and said in the notes.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { BSON } from "mongodb";

import { absLibrary } from "./config.mjs";
import { addAsset } from "./library.mjs";
import { createPost, getPost, PLATFORMS } from "./queue.mjs";

const EXT = { "image/jpeg": "jpg", "image/png": "png" };
const FORMATS = ["square", "portrait", "story"];
const iso = (d) => (d ? new Date(d).toISOString() : null);
const parse = (text, what) => {
  if (!text) return [];
  let v;
  try {
    v = BSON.EJSON.parse(text, { relaxed: true });
  } catch (e) {
    throw new Error(`The ${what} file isn't a mongoexport JSON file: ${e.message}`);
  }
  if (!Array.isArray(v)) throw new Error(`Export the ${what} with --jsonArray.`);
  return v;
};
const bytes = (data) => (data?.buffer ? Buffer.from(data.buffer) : Buffer.from(String(data || ""), "base64"));
const sniff = (b) => (b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : b.subarray(0, 4).toString("latin1") === "\x89PNG" ? "image/png" : null);

/** @param postsText the studio_posts export  @param mediaText the studio_media export (optional) */
export async function importLudoPosts(postsText, mediaText = "") {
  const media = new Map(parse(mediaText, "pictures").map((m) => [String(m._id), m]));
  const report = { imported: 0, alreadyHere: 0, archived: 0, withoutPicture: 0, notes: [] };
  for (const old of parse(postsText, "posts")) {
    const id = `ludo-${String(old._id).toLowerCase().replace(/[^a-z0-9-]/g, "")}`;
    if (old.status === "archived") {
      report.archived += 1;
      continue;
    }
    if (await getPost(id).catch(() => null)) {
      report.alreadyHere += 1;
      continue;
    }
    const title = String(old.title || "Untitled post").slice(0, 200);
    const notes = [];
    const results = {};
    const platforms = [];
    for (const p of old.platforms || []) {
      const r = old.results?.[p] || {};
      if (!PLATFORMS.includes(p)) continue;
      if (r.state === "posted") {
        results[p] = { status: "posted", at: iso(r.at), url: r.link || null, ...(r.id ? { id: r.id } : {}), note: "Posted from the old Social Studio" };
        platforms.push(p);
      } else if (["unknown", "publishing"].includes(r.state)) notes.push(`${p}: the old Studio never learned whether this went out. Look at the page before posting it again.`);
      else if (p === "youtube") notes.push("youtube: left out, YouTube takes videos and this post is a picture.");
      else platforms.push(p);
    }
    const all = platforms.length > 0 && platforms.every((p) => results[p]);
    const some = Object.keys(results).length > 0;

    const assets = [];
    const pic = old.image_id && media.get(String(old.image_id));
    const data = pic ? bytes(pic.data) : null;
    const mime = data && sniff(data);
    if (mime) {
      const rel = `renders/${id}/poster.${EXT[mime]}`;
      mkdirSync(path.dirname(absLibrary(rel)), { recursive: true });
      writeFileSync(absLibrary(rel), data);
      await addAsset(rel, { source: "render", title, scene: "old-studio", createdAt: iso(old.created_at), extra: { external: true, from: "DHIL Ludo Social Studio" } });
      const format = FORMATS.includes(old.format) ? old.format : "square";
      assets.push({ id: rel, format, lang: "en", role: format === "story" ? "story" : "main", external: true });
    } else {
      report.withoutPicture += 1;
      notes.push("The picture wasn't in the export: make it again with a preset or ✨ Poster.");
    }

    const words = Object.values(old.fields || {}).flat().filter((w) => typeof w === "string" && w.trim());
    const was = old.status === "posted" ? "" : `Was "${old.status}" in the old Studio${old.scheduled_at ? `, planned for ${iso(old.scheduled_at)}` : ""}.`;
    await createPost({
      id,
      title,
      theme: old.template || "",
      // Something that already went out keeps its day; a plan that has passed doesn't come back by itself.
      date: iso(all ? old.posted_at || old.scheduled_at : old.scheduled_at && new Date(old.scheduled_at) > new Date() ? old.scheduled_at : null),
      platforms,
      kind: "image",
      captions: { default: { en: old.caption || "" }, ...(old.short_caption ? { x: { en: old.short_caption } } : {}) },
      hashtags: (old.hashtags || []).map((t) => String(t).replace(/^#/, "")),
      onImageText: words,
      assets,
      alsoStory: false,
      status: all ? "posted" : some ? "partly_posted" : assets.length ? "draft" : "idea",
      results,
      notes: [was, ...notes].filter(Boolean).join("\n"),
      createdAt: iso(old.created_at) || undefined,
      by: "import",
    });
    report.imported += 1;
    if (notes.length) report.notes.push(`${title}: ${notes.join(" ")}`);
  }
  return report;
}
