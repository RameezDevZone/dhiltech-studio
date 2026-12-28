// Routes the merged Studio adds: the company's apps, the overview, 📱 Phone studio, 🎨 posters,
// 🎬 UGC videos, 🏪 Store (ASO) and 🛠 SEO tools. Both functions answer true when they handled the
// request. server.mjs has already checked the host, the login and the X-Studio header.
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { listSets, makePosters, posterOptions, previewPreset, usePoster, usePreset } from "./aiPoster.mjs";
import { createApp, resetApp, saveBrandImage, updateApp } from "./apps.mjs";
import * as aso from "./aso.mjs";
import { brand, brandFile, iconUrl } from "./brand.mjs";
import { paths } from "./config.mjs";
import { overview } from "./overview.mjs";
import * as phone from "./phone.mjs";
import { markPostedByHand } from "./publish/index.mjs";
import { createPost } from "./queue.mjs";
import { appIds, hasApp, profileOf, repoProfile } from "./registry.mjs";
import { nextFreeDay } from "./searchGaps.mjs";
import * as seo from "./seoTools.mjs";
import { listShotSets, renderShots, shotOptions } from "./storeShots.mjs";
import { checkPost, textsOf } from "./studio.mjs";
import { runInApp } from "./tenant.mjs";
import * as ugc from "./ugc.mjs";

const MB = 1048576;
const TYPES = { png: "image/png", webp: "image/webp", jpg: "image/jpeg" };
const typeOf = (b) => (b[0] === 0xff ? TYPES.jpg : b.subarray(0, 4).toString() === "RIFF" ? TYPES.webp : TYPES.png);
function picture(res, buffer, cache = "no-cache") {
  res.writeHead(200, { "Content-Type": typeOf(buffer), "Content-Length": buffer.length, "Cache-Control": cache, "X-Content-Type-Options": "nosniff" });
  res.end(buffer);
  return true;
}

/** /api/overview and /api/apps…: about all apps, so they run in no app's context. */
export async function companyRoutes({ req, res, url, method, send, body, rawBody }) {
  const [a, id, sub] = url.pathname.split("/").filter(Boolean).slice(1);
  const ok = (v, code = 200) => (send(res, code, v), true);
  if (a === "overview" && method === "GET") return ok(await overview());
  if (a !== "apps") return false;
  if (!id && method === "GET") return ok({ apps: appIds().map(profileOf).map((p) => ({ id: p.id, name: p.name, features: p.features })) });
  if (!id && method === "POST") return ok(await createApp(await body(req)), 201);
  if (!id || !hasApp(id)) return ok({ error: "No app with that name." }, 404);
  if (!sub && method === "GET") return ok({ profile: profileOf(id), inRepo: !!repoProfile(id) });
  if (!sub && method === "PATCH") return ok({ profile: await updateApp(id, await body(req)) });
  if (sub === "reset" && method === "POST") return ok({ profile: await resetApp(id) });
  if (sub === "brand" && method === "POST") {
    const type = String(req.headers["content-type"] || "").split(";")[0];
    return ok(await saveBrandImage(id, url.searchParams.get("slot"), await rawBody(req, 8 * MB), type));
  }
  if (sub === "icon" && method === "GET") {
    return runInApp(id, () => {
      const file = brandFile("icon");
      if (file) return picture(res, readFileSync(file));
      const svg = /^data:image\/svg\+xml[^,]*,(.*)$/s.exec(iconUrl() || "");
      if (!svg) return ok({ error: "no icon" }, 404);
      const base64 = /;base64,/.test(iconUrl());
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-cache", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" });
      res.end(base64 ? Buffer.from(svg[1], "base64") : decodeURIComponent(svg[1]));
      return true;
    });
  }
  return false;
}

export async function studioRoutes({ req, res, url, method, parts, send, body, receiveFile, startJob, jobs }) {
  const [a, b, c] = parts;
  const ok = (v, code = 200) => (send(res, code, v), true);
  const q = (k) => url.searchParams.get(k) || "";
  const job = (kind, fn, extra) => ok(startJob(kind, fn, extra), 202);
  const busy = (kind) => [...jobs.values()].some((j) => j.kind === kind && j.status === "running");
  const upload = async (limit, fn) => {
    const file = await receiveFile(req, limit);
    try {
      return await fn(file);
    } finally {
      rmSync(file, { force: true });
    }
  };

  if (a === "profile" && method === "GET") {
    return ok({ id: brand.id, name: brand.name, kind: brand.kind, features: brand.features, app: brand.app, site: brand.site, hashtag: brand.hashtags.brand, platforms: ["instagram", "facebook", "youtube", "linkedin", "x", "whatsapp"], consent: ugc.CONSENT_TEXT, relations: Object.fromEntries(Object.entries(ugc.RELATIONS).map(([k, v]) => [k, { label: v.label, needsConsent: !!v.needsConsent }])) });
  }
  if (a === "art" && b && method === "GET") {
    const art = brand.art.find((x) => x.id === b);
    const file = art && path.join(paths.appHome, art.file);
    return file && existsSync(file) ? picture(res, readFileSync(file), "max-age=3600") : ok({ error: "not found" }, 404);
  }
  // X and anything else the Studio can't post to: the owner posted it and says so.
  if (a === "posts" && c === "by-hand" && method === "POST") {
    const { platform, link } = await body(req);
    return ok(await markPostedByHand(b, platform, link));
  }

  // ── 📱 Phone studio ──
  if (a === "phone") {
    if (method === "GET" && !b) return ok({ ...(await phone.phoneStatus()), flows: await phone.listFlows() });
    if (method === "GET" && b === "frame") return picture(res, await phone.frame(q("serial")), "no-store");
    if (method === "GET" && b === "camera") return ok({ files: await phone.cameraRoll(q("serial")) });
    if (method === "POST" && b === "act") {
      const { serial, step } = await body(req);
      await phone.act(serial, step);
      return ok({ ok: true });
    }
    if (method === "POST" && b === "screenshot") {
      const { serial, title } = await body(req);
      return ok(await phone.screenshot(serial, { title }), 201);
    }
    if (method === "POST" && b === "record") {
      const { serial, seconds, title, flow, statusBar, open } = await body(req);
      if (phone.recordingState()) throw new Error("A recording is already running.");
      let steps = [];
      if (flow) {
        const f = (await phone.listFlows()).find((x) => x.id === flow);
        if (!f) throw new Error("That flow isn't saved any more.");
        const dev = (await phone.phoneStatus()).devices.find((d) => d.serial === serial);
        steps = phone.scaleSteps(f, dev || {});
      }
      return job("phone-record", (log) => phone.record(serial, { seconds, title, steps, statusBar: statusBar !== false, open: !!open, log }));
    }
    if (method === "POST" && b === "stop") return ok(await phone.stopRecording());
    if (method === "POST" && b === "import") {
      const { serial, name, title } = await body(req);
      return job("phone-import", (log) => phone.importFromPhone(serial, name, { title, log }));
    }
    if (method === "POST" && b === "upload") {
      return ok(await upload(600 * MB, (file) => phone.importClip(file, { title: q("title"), kind: q("kind") === "screen" ? "screen" : "camera" })), 201);
    }
    if (method === "PUT" && b === "flows") return ok({ flows: await phone.saveFlow(await body(req)) });
    if (method === "DELETE" && b === "flows" && c) return ok({ flows: await phone.deleteFlow(c) });
    if (method === "POST" && b === "promo") {
      const input = await body(req);
      const { resolveAsset } = await import("./library.mjs");
      const { checkCopy } = await import("./rules.mjs");
      const { probe, renderVideo } = await import("./video.mjs");
      const clip = await resolveAsset(input.clip);
      if (!clip?.isVideo) throw new Error("Pick a recording first.");
      const storyboard = phone.promoStoryboard({ ...input, clip: input.clip, seconds: Math.min(Number(input.seconds) || 60, probe(clip.abs).duration) });
      const words = await checkCopy({ texts: [...textsOf(storyboard), input.caption].filter(Boolean) });
      if (!words.ok) throw new Error(words.errors.map((e) => `${e.message}${e.match ? ` (“${e.match}”)` : ""}`).join(" "));
      return job("phone-promo", async (log) => {
        log("🎬 rendering the reel (a minute or two)…");
        const r = await renderVideo({ storyboard, name: `phone-${input.hook}` });
        const post = await createPost({
          title: String(input.hook).slice(0, 80),
          theme: "demo",
          brief: "Made in Phone studio from a USB recording.",
          date: await nextFreeDay(),
          platforms: ["instagram", "facebook", "youtube"],
          kind: "video",
          assets: [{ id: r.id, format: storyboard.format, lang: "en", role: "main", ...(r.cover ? { cover: r.cover } : {}) }],
          captions: { default: { en: String(input.caption || input.hook) }, youtube: { title: String(input.hook).slice(0, 90) } },
          onImageText: textsOf(storyboard),
          status: "draft",
          by: "phone studio",
        });
        await checkPost(post.id);
        log("✓ draft saved");
        return { postId: post.id, file: r.id };
      });
    }
  }

  // ── 🎨 Posters ──
  if (a === "posters") {
    if (method === "GET" && !b) return ok({ ...posterOptions(), sets: await listSets() });
    if (method === "POST" && b === "ai") {
      const input = await body(req);
      if (busy("ai-posters")) throw new Error("Posters are already being made. Wait for them to finish.");
      return job("ai-posters", (log) => makePosters({ idea: input.idea, count: input.count, format: input.format, useAiPictures: input.useAiPictures !== false, log }));
    }
    if (method === "POST" && b === "use") return ok(await usePoster(await body(req)), 201);
    if (method === "POST" && b === "preview") return ok(await previewPreset(await body(req)));
    if (method === "POST" && b === "preset") return ok(await usePreset(await body(req)), 201);
  }

  // ── 🎬 UGC videos ──
  if (a === "ugc") {
    if (method === "GET" && !b) return ok({ scripts: await ugc.listScripts(), relations: Object.fromEntries(Object.entries(ugc.RELATIONS).map(([k, v]) => [k, { label: v.label, needsConsent: !!v.needsConsent }])), consent: ugc.CONSENT_TEXT, layouts: ugc.LAYOUTS });
    if (method === "POST" && b === "write") {
      const input = await body(req);
      return job("ugc-write", (log) => ugc.writeScripts({ idea: input.idea, count: input.count, seconds: input.seconds, relation: input.relation, log }));
    }
    if (method === "PUT" && !b) return ok(await ugc.saveScript(await body(req)));
    if (method === "DELETE" && b) return ok((await ugc.deleteScript(b), { ok: true }));
    if (method === "POST" && c === "clip") {
      const s = await ugc.getScript(b);
      const clip = await upload(600 * MB, (file) => phone.importClip(file, { title: `${s.title} (camera)`, kind: "camera" }));
      return ok(await ugc.saveScript({ id: b, clip: clip.id }));
    }
    if (method === "POST" && c === "render") {
      const { hooks, platforms } = await body(req);
      await ugc.getScript(b);
      return job("ugc-render", (log) => ugc.renderUgc(b, { hooks, platforms, log }));
    }
  }

  // ── 🏪 Store (ASO) ──
  if (a === "aso") {
    if (method === "GET" && !b) return ok({ ...(await aso.asoOverview()), shots: { ...shotOptions(), sets: await listShotSets() } });
    if (b === "listing") {
      if (method === "PUT") {
        const { store, locale, fields, note, live } = await body(req);
        return ok(await aso.saveListing({ store, locale, fields, note, live }));
      }
      if (method === "DELETE") return ok((await aso.deleteListing(q("store"), q("locale")), { ok: true }));
      if (method === "POST" && c === "check") {
        const { store, fields } = await body(req);
        return ok(await aso.checkListing({ store, fields, keywords: await aso.listKeywords() }));
      }
      if (method === "POST" && c === "suggest") {
        const { store, locale, note } = await body(req);
        return job("aso-write", (log) => aso.suggestListing({ store, locale, note, log }));
      }
    }
    if (b === "keywords") {
      if (method === "POST" && c === "suggest") return ok({ suggestions: await aso.suggestKeywords() });
      if (method === "POST") return ok({ keywords: await aso.saveKeyword(await body(req)) });
      if (method === "DELETE") return ok({ keywords: await aso.removeKeyword(q("id")) });
    }
    if (b === "ranks" && method === "POST") {
      if (c === "check") {
        if (aso.asoRunning()) throw new Error("A store check is already running.");
        return job("aso-ranks", (log) => aso.checkRanks({ log }));
      }
      await aso.recordRank(await body(req));
      return ok({ ranks: await aso.rankTable() });
    }
    if (b === "competitors") {
      if (method === "POST") return ok({ competitors: await aso.addCompetitor((await body(req)).link) });
      if (method === "DELETE") return ok({ competitors: await aso.removeCompetitor(q("id")) });
    }
    if (b === "experiments") {
      if (method === "PUT") return ok({ experiments: await aso.saveExperiment(await body(req)) });
      if (method === "DELETE") return ok({ experiments: await aso.deleteExperiment(q("id")) });
    }
    if (b === "export" && method === "GET") return ok({ files: await aso.exportListings(q("format") || "fastlane") });
    if (b === "shots" && method === "POST") {
      const input = await body(req);
      if (busy("store-pictures")) throw new Error("Store pictures are already being made.");
      return job("store-pictures", (log) => renderShots({ ...input, log }));
    }
  }

  // ── 🛠 SEO tools ──
  if (a === "seo") {
    if (method === "GET" && !b) return ok(await seo.seoToolsOverview());
    if (method === "POST" && b === "audit") return ok(await seo.auditPage(await body(req)));
    if (method === "POST" && b === "targets") return ok({ targets: await seo.saveTarget(await body(req)) });
    if (method === "DELETE" && b === "targets") return ok({ targets: await seo.removeTarget(q("id")) });
    if (method === "POST" && b === "schema") {
      const { type, input } = await body(req);
      return ok({ html: seo.schemaTag(type, input || {}) });
    }
    if (method === "GET" && b === "llms") return ok({ text: await seo.llmsTxt() });
    if (method === "POST" && b === "meta") return ok({ options: await seo.writeMeta(await body(req)) });
    if (method === "POST" && b === "brief") return ok(await seo.contentBrief(await body(req)));
  }
  return false;
}
