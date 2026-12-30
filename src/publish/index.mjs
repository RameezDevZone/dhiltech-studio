// Publishing an APPROVED post to each of its platforms. Nothing here runs for a
// post you haven't approved on the review page (queue.claimForPublishing refuses).
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { composeCaption, composeYouTube, staleWhatsOn } from "../captions.mjs";
import { bootstrap, paths, relLibrary, settings } from "../config.mjs";
import { addAsset } from "../library.mjs";
import { postGate } from "../content.mjs";
import { claimForPublishing, getPost, listPosts, postsWithAsset, recordResults, recordShared, setHeld, setResultFields } from "../queue.mjs";
import { saveTokens } from "../settingsStore.mjs";
import { ensureLocal, persist } from "../storage.mjs";
import { currentAppId } from "../tenant.mjs";
import { metaStatus, postFacebook, postInstagram } from "./meta.mjs";
import { linkedinStatus, postLinkedIn } from "./linkedin.mjs";
import { makeYouTubePublic, uploadYouTube, youtubeStatus } from "./youtube.mjs";
import { phonesConfigured, phonesStatus, sendToPhones } from "./whatsapp.mjs";

// Which file each platform gets: feed formats for feeds, 9:16 for reels/stories/status.
// Returns asset ids; filesFor() fetches them from storage into local files.
function pickFor(post, platform) {
  // The story poll picture (role "poll") is posted by hand with Instagram's poll sticker, never automatically.
  const assets = (post.assets || []).filter((a) => a.role !== "poll");
  const byRole = (role) => assets.filter((a) => a.role === role);
  if (post.kind === "video") {
    const v = assets.find((a) => /\.mp4$/i.test(a.id) && (platform === "linkedin" || platform === "facebook" ? true : (a.format || "9:16") === "9:16")) || assets.find((a) => /\.mp4$/i.test(a.id));
    if (!v) throw new Error("This video post has no MP4.");
    return [v.id];
  }
  if (platform === "whatsapp") {
    const s = byRole("story")[0] || assets.find((a) => a.format === "story") || assets[0];
    return [s.id];
  }
  const preferred = { instagram: ["portrait", "square"], facebook: ["portrait", "square", "landscape"], linkedin: ["landscape", "square", "portrait"], youtube: [], x: ["landscape", "square", "portrait"] }[platform] || [];
  const slides = byRole("slide");
  if (slides.length > 1) return slides.map((s) => jpegFor(s, platform));
  const main = preferred.map((f) => assets.find((a) => a.format === f && a.role !== "story")).find(Boolean) || assets.find((a) => a.role !== "story") || assets[0];
  return [jpegFor(main, platform)];
}

// Instagram only accepts JPEG; poster renders have a .jpg twin next to the PNG.
function jpegFor(asset, platform) {
  if (platform !== "instagram" || !/\.png$/i.test(asset.id)) return asset.id;
  return asset.id.replace(/\.png$/i, ".jpg");
}

async function filesFor(post, platform) {
  const out = [];
  for (const id of pickFor(post, platform)) {
    // A missing JPEG twin falls back to the PNG.
    out.push(await ensureLocal(id).catch(() => ensureLocal(id.replace(/\.jpg$/i, ".png"))));
  }
  return out;
}

async function exportWhatsApp(post) {
  const dir = path.join(paths.exports, "whatsapp", `${(post.date || new Date().toISOString()).slice(0, 10)}-${post.id}`);
  mkdirSync(dir, { recursive: true });
  const [file] = await filesFor(post, "whatsapp");
  const target = path.join(dir, path.basename(file));
  copyFileSync(file, target);
  const caption = path.join(dir, "caption.txt");
  writeFileSync(caption, composeCaption(post, "whatsapp"));
  await persist(relLibrary(caption));
  await addAsset(relLibrary(target), { source: "export", title: `WhatsApp: ${post.title}` });
  return { id: relLibrary(dir), url: null, note: "Ready to share by hand: open the post in Studio on your phone and tap 💬 Share to WhatsApp." };
}

// 💬 Share: WhatsApp has no API for Status or Channels, so the page hands the phone's
// share sheet these files + caption. Same gate as publishing: approved posts only.
const shareable = (post) => !!post.approvedAt && !["idea", "draft", "rejected"].includes(post.status) && !!post.assets?.length;

export async function whatsappShare(id) {
  const post = await getPost(id);
  if (!shareable(post)) throw new Error("Approve the post first: only approved posts are shared.");
  return { files: pickFor(post, "whatsapp"), caption: composeCaption(post, "whatsapp") };
}

export async function markShared(id) {
  if (!shareable(await getPost(id))) throw new Error("Only approved posts are shared.");
  return recordShared(id, "whatsapp");
}

// A library file, with the WhatsApp caption when it belongs to an approved post
// (its own render, or the copy in exports/whatsapp/<date>-<post id>/).
export async function assetShare(assetId) {
  const exported = /^exports\/whatsapp\/\d{4}-\d{2}-\d{2}-([^/]+)\//.exec(assetId);
  const candidates = exported ? [await getPost(exported[1]).catch(() => null)].filter(Boolean) : await postsWithAsset(assetId);
  const post = candidates.find(shareable);
  return { files: [assetId], caption: post ? composeCaption(post, "whatsapp") : "", post: post?.id || null };
}

// 📲 The post to the owner's own phones (Settings → WhatsApp), to forward to their Status.
// The 9:16 file, as JPEG when the render has a JPEG twin (smaller; WhatsApp's limit is 5 MB).
async function sendPostFile(post, log) {
  const [id] = pickFor(post, "whatsapp");
  const file = await ensureLocal(id.replace(/\.png$/i, ".jpg")).catch(() => ensureLocal(id));
  return sendToPhones({ postId: post.id, title: post.title, file, caption: composeCaption(post, "whatsapp"), log });
}

/** 📲 button: approved posts only (same gate as publishing and 💬). */
export async function sendPostToPhones(id, { log = () => {} } = {}) {
  const post = await getPost(id);
  if (!shareable(post)) throw new Error("Approve the post first: only approved posts are sent.");
  return sendPostFile(post, log);
}

async function publishWhatsApp(post, log) {
  const exported = await exportWhatsApp(post);
  if (!phonesConfigured()) return exported;
  try {
    const { phones } = await sendPostFile(post, log);
    const failed = phones.filter((p) => p.status !== "sent");
    return { ...exported, note: `📲 Sent to ${phones.filter((p) => p.status === "sent").map((p) => p.name).join(" and ")}: forward it to your Status.${failed.length ? ` Not sent to ${failed.map((p) => `${p.name} (${p.error})`).join(", ")}.` : ""}` };
  } catch (err) {
    throw new Error(`Couldn't send it to your phones (${err.message}). The file + caption are ready for 💬 Share.`);
  }
}

const CONNECTORS = {
  instagram: async (post, log) => {
    const out = await postInstagram({ kind: post.kind === "carousel" ? "image" : post.kind, files: await filesFor(post, "instagram"), caption: composeCaption(post, "instagram"), collaborators: post.collaborators || [], trial: post.trialReel || null, log });
    if (post.collaborators?.length) out.note = `Collab invite sent to @${post.collaborators.join(", @")}: it shows on their profile once they accept.`;
    if (post.trialReel) out.note = [out.note, `🧪 Trial reel: shown to non-followers first. ${post.trialReel === "MANUAL" ? "Share it with your followers from the Instagram app if it does well." : "Instagram shares it with your followers by itself if it does well."}`].filter(Boolean).join(" ");
    // Also a Story with the 9:16 render, when there is one and it's an image post.
    const story = post.kind !== "video" && post.alsoStory !== false ? (post.assets || []).find((a) => a.role === "story" || a.format === "story") : null;
    if (story) {
      const file = await ensureLocal(jpegFor(story, "instagram")).catch(() => ensureLocal(story.id));
      const s = await postInstagram({ kind: "image", files: [file], caption: "", story: true }).catch((e) => ({ error: e.message }));
      out.story = s;
    }
    return out;
  },
  facebook: async (post) => postFacebook({ kind: post.kind === "carousel" ? "image" : post.kind, files: await filesFor(post, "facebook"), caption: composeCaption(post, "facebook"), title: post.title }),
  youtube: async (post) => {
    if (post.kind !== "video") throw new Error("YouTube takes video posts only.");
    const yt = composeYouTube(post);
    return uploadYouTube({ file: (await filesFor(post, "youtube"))[0], ...yt, aiPresenter: post.aiPresenter || post.aiVoice, lang: post.captionLang === "ml" ? "ml" : "en" });
  },
  linkedin: async (post) => postLinkedIn({ kind: post.kind === "carousel" ? "image" : post.kind, files: await filesFor(post, "linkedin"), caption: composeCaption(post, "linkedin"), title: post.title }),
  whatsapp: (post, log) => publishWhatsApp(post, log),
  // X has no free posting API: the file and text are made ready, and the owner posts it, then says so.
  x: async (post) => {
    const text = composeCaption(post, "x");
    const files = await filesFor(post, "x");
    return { byHand: true, text, files: files.map((f) => relLibrary(f)), intent: `https://x.com/intent/post?text=${encodeURIComponent(text)}`, note: "Post it on X yourself: download the picture, open X with the text, then press “I posted it”." };
  },
};

const overall = (platforms, results) => {
  const all = platforms.map((p) => results[p]?.status);
  // Waiting for the owner's hand counts as partly posted, never as posted and never as failed.
  return all.every((s) => s === "posted") ? "posted" : all.some((s) => s === "posted" || s === "by_hand") ? "partly_posted" : "failed";
};

/** The owner posted it by hand (X): remember where, once it's really out. */
export async function markPostedByHand(id, platform, link = "") {
  const post = await getPost(id);
  if (post.results?.[platform]?.status !== "by_hand") throw new Error("This post isn't waiting to be posted by hand there.");
  const clean = String(link || "").trim();
  if (clean && !/^https:\/\/([a-z0-9-]+\.)*(x|twitter)\.com\/\S+$/i.test(clean)) throw new Error("Paste the post's address on X (https://x.com/…), or leave it empty.");
  const results = { [platform]: { status: "posted", at: new Date().toISOString(), url: clean || null, byHand: true } };
  return recordResults(id, results, overall(post.platforms, { ...post.results, ...results }));
}

export async function publishPost(id, { platforms, log = () => {} } = {}) {
  // A post that links a blog article, guide or challenge waits until that page is published
  // (it stays approved, marked `held`, and is looked at again every 15 minutes).
  const before = await getPost(id);
  const gate = await postGate(before);
  if (!gate.ok) {
    await setHeld(id, gate.message);
    throw new Error(gate.message);
  }
  // A "What's on" post that waited too long: what it offers may be over by now.
  const stale = staleWhatsOn(before);
  if (stale.length) {
    const message = `This post would be out of date: ${stale.join(" ")} Unapprove it and fix its words, or delete it.`;
    await setHeld(id, message);
    throw new Error(message);
  }
  if (before.held) await setHeld(id, null);
  const post = await claimForPublishing(id);
  const targets = (platforms?.length ? platforms : post.platforms).filter((p) => post.results?.[p]?.status !== "posted");
  const results = {};
  for (const platform of targets) {
    try {
      log(`→ ${platform}`);
      const r = await CONNECTORS[platform](post, log);
      results[platform] = { status: r.byHand ? "by_hand" : "posted", at: new Date().toISOString(), ...r };
      log(`  ✓ ${platform} ${r.url || r.id || ""}`);
    } catch (err) {
      results[platform] = { status: "failed", at: new Date().toISOString(), error: err.message };
      log(`  ✗ ${platform}: ${err.message}`);
    }
  }
  const merged = { ...(post.results || {}), ...results };
  const status = overall(post.platforms, merged);
  const saved = await recordResults(id, results, status);
  // The challenge launch post: its platforms' ids become the challenge's comment sources.
  if (post.theme === "challenge-launch" && (post.contentId || post.challengeId)) {
    const { linkLaunchPost } = await import("../challenges.mjs");
    await linkLaunchPost(saved).then((n) => n && log(`  linked ${n} post(s) to the challenge for its comments`)).catch((e) => log(`  couldn't link the challenge: ${e.message}`));
  }
  return saved;
}

// ── YouTube privacy (owner's request 2026-11-14: everything public) ──
const isPrivate = (r) => r?.status === "posted" && r.id && r.privacy && r.privacy !== "public";

/** Videos YouTube kept private (until Google's API audit passes). */
export async function privateYouTubePosts() {
  return (await listPosts({ status: ["posted", "partly_posted"] })).filter((p) => isPrivate(p.results?.youtube));
}

/** "Make public": the owner's click. Works once the audit passes; otherwise says why. */
export async function makePostPublic(id) {
  const post = await getPost(id);
  const yt = post.results?.youtube;
  if (!yt?.id) throw new Error("This post has no YouTube video.");
  const r = await makeYouTubePublic(yt.id);
  await setResultFields(id, "youtube", { privacy: r.privacy, ...(r.note ? { note: r.note } : { note: null }) });
  if (r.privacy !== "public") throw new Error(r.note);
  return r;
}

export async function makeAllPublic() {
  const outList = [];
  for (const p of await privateYouTubePosts()) {
    try {
      outList.push({ id: p.id, title: p.title, ...(await makePostPublic(p.id)) });
    } catch (err) {
      outList.push({ id: p.id, title: p.title, error: err.message });
    }
  }
  return { tried: outList.length, public: outList.filter((x) => x.privacy === "public").length, results: outList };
}

export async function connections() {
  const [instagram_facebook, youtube, linkedin] = await Promise.all([metaStatus(), youtubeStatus(), linkedinStatus()]);
  const phones = phonesStatus();
  return { instagram_facebook, youtube, linkedin, whatsapp: { connected: true, note: "One-tap share from your phone (💬 on approved posts).", link: settings.links.whatsapp || null, phones, webhookUrl: `${bootstrap.publicUrl}/webhooks/whatsapp/${currentAppId()}` } };
}

export async function disconnect(platform) {
  const key = { meta: "meta", instagram_facebook: "meta", youtube: "youtube", linkedin: "linkedin" }[platform];
  if (!key) throw new Error(`Unknown connection ${platform}`);
  await saveTokens({ [key]: null });
  return connections();
}

// `automatic`: what each platform would get without the owner's hand edits (the drawer's ↩︎ Automatic).
export async function previewCaptions(id, { automatic = false } = {}) {
  const fetched = await getPost(id);
  const post = automatic ? { ...fetched, captionOverrides: null } : fetched;
  const out = {};
  for (const p of post.platforms) out[p] = p === "youtube" ? composeYouTube(post) : composeCaption(post, p);
  return out;
}
