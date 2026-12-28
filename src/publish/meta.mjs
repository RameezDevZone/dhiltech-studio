// Facebook Page + Instagram (professional account linked to that Page) through
// the Graph API. Posting to our own accounts works while the Meta app is in
// development mode, as long as you have a role on the app; no Meta review needed.
//
// Instagram fetches images from a public URL. We don't host one: each image is
// first uploaded to the Facebook Page as an UNPUBLISHED photo, and Instagram is
// given that photo's CDN address. Reels use Instagram's resumable upload, so the
// file goes straight from this laptop. Temporary photos are deleted afterwards.
import { readFileSync } from "node:fs";
import path from "node:path";

import { settings } from "../config.mjs";
import { readTokens, saveTokens } from "../settingsStore.mjs";

const graph = (p) => `https://graph.facebook.com/${settings.meta.graphVersion}${p}`;
const graphVideo = (p) => `https://graph-video.facebook.com/${settings.meta.graphVersion}${p}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, { method = "GET", params, form } = {}) {
  const u = new URL(url);
  if (params && method === "GET") for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  const init = { method };
  if (form) init.body = form;
  else if (params && method !== "GET") init.body = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)]));
  const res = await fetch(u, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    throw new Error(`Meta: ${e.message || res.status}${e.error_user_msg ? ` (${e.error_user_msg})` : ""}`);
  }
  return json;
}

async function creds() {
  const t = (await readTokens()).meta || {};
  if (!t.pageToken || !t.pageId) throw new Error("Instagram/Facebook aren't connected. Connect them in Settings → Instagram + Facebook.");
  return t;
}

function fileBlob(file) {
  const ext = path.extname(file).toLowerCase();
  const type = ext === ".png" ? "image/png" : ext === ".mp4" ? "video/mp4" : "image/jpeg";
  return new Blob([readFileSync(file)], { type });
}

// ── Connecting ──────────────────────────────────────────────────────────────
// Takes a short-lived USER token from the Graph API Explorer, exchanges it for a
// long-lived one, and keeps the Page token (which then doesn't expire) and the
// linked Instagram account id.
export async function connectMeta({ userToken, pageId } = {}) {
  const { appId, appSecret } = settings.meta;
  if (!appId || !appSecret) throw new Error("Save the Meta app id and app secret first (Settings → Instagram + Facebook).");
  if (!userToken) throw new Error("Paste the user access token from the Graph API Explorer.");
  const long = await call(graph("/oauth/access_token"), {
    params: { grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: userToken },
  });
  const pages = await call(graph("/me/accounts"), { params: { access_token: long.access_token, fields: "id,name,access_token,instagram_business_account{id,username}" } });
  const wanted = pageId || settings.meta.pageId;
  const list = pages.data || [];
  const page = wanted ? list.find((p) => p.id === wanted) : list.length === 1 ? list[0] : null;
  if (!page) {
    throw new Error(
      list.length
        ? `This token can see more than one Page. Put the number of the one to post to in Settings → Instagram + Facebook → Facebook Page ID, save, then Connect again: ${list.map((p) => `${p.id} (${p.name})`).join(", ")}`
        : `That token can't see any Facebook Page. Give it ${META_SCOPES.join(", ")}.`,
    );
  }
  const ig = page.instagram_business_account || null;
  // Which permissions the token really has: challenge comments need the two comment ones.
  const perms = await call(graph("/me/permissions"), { params: { access_token: long.access_token } }).catch(() => ({ data: [] }));
  const granted = (perms.data || []).filter((p) => p.status === "granted").map((p) => p.permission);
  await saveTokens({ meta: { pageId: page.id, pageName: page.name, pageToken: page.access_token, igUserId: ig?.id || null, igUsername: ig?.username || null, permissions: granted, connectedAt: new Date().toISOString() } });
  return { page: page.name, pageId: page.id, instagram: ig ? `@${ig.username}` : "not linked (link an Instagram professional account to the Page)" };
}

/**
 * A Page token this app already had somewhere else (DHIL Ludo's old Social Studio), handed over once
 * in the environment: <APP>_META_PAGE_ID and <APP>_META_PAGE_TOKEN. It is checked with Meta and kept
 * sealed like any other; after that the two values can leave the environment. A connection made in
 * Settings is never replaced.
 */
export async function importPageToken({ pageId, pageToken }) {
  if (!pageId || !pageToken || (await readTokens()).meta?.pageToken) return null;
  const page = await call(graph(`/${pageId}`), { params: { access_token: pageToken, fields: "id,name,instagram_business_account{id,username}" } });
  const ig = page.instagram_business_account || null;
  const seen = await call(graph("/debug_token"), { params: { input_token: pageToken, access_token: pageToken } }).catch(() => ({}));
  await saveTokens({ meta: { pageId: page.id, pageName: page.name, pageToken, igUserId: ig?.id || null, igUsername: ig?.username || null, permissions: seen.data?.scopes || [], connectedAt: new Date().toISOString() } });
  return { page: page.name, instagram: ig ? `@${ig.username}` : null };
}

// What the Graph API Explorer token must have. pages_read_user_content + instagram_manage_comments
// read challenge comments (owner's request 2026-11-14); instagram_manage_insights + read_insights
// read each post's results and pages_manage_engagement sends the owner's comment replies (owner's
// request 2026-11-23). Connections made before then lack them and must connect again.
export const META_SCOPES = ["pages_show_list", "pages_manage_posts", "pages_read_engagement", "pages_read_user_content", "pages_manage_engagement", "read_insights", "instagram_basic", "instagram_content_publish", "instagram_manage_comments", "instagram_manage_insights"];
const COMMENT_SCOPES = ["pages_read_user_content", "instagram_manage_comments"];
const INSIGHT_SCOPES = ["instagram_manage_insights", "read_insights", "pages_manage_engagement"];
const PERMISSION_ERROR = /permission|\(#10\)|\(#200\)/i;

export async function metaStatus() {
  const t = (await readTokens()).meta;
  if (!t?.pageToken) return { connected: false, scopes: META_SCOPES };
  const missing = COMMENT_SCOPES.filter((p) => !(t.permissions || []).includes(p));
  const missingInsights = INSIGHT_SCOPES.filter((p) => !(t.permissions || []).includes(p));
  const all = [...missing, ...missingInsights];
  const why = [missing.length ? "read challenge comments" : "", missingInsights.length ? "read each post's results and send your comment replies" : ""].filter(Boolean).join(" and ");
  return { connected: true, page: t.pageName, instagram: t.igUsername ? `@${t.igUsername}` : null, since: t.connectedAt, comments: !missing.length, insights: !missingInsights.length, scopes: META_SCOPES, ...(all.length ? { reconnect: `Connect again with ${all.join(", ")} so the Studio can ${why}.` } : {}) };
}

// ── Comments (challenges) ────────────────────────────────────────────────────
/**
 * Top-level comments on one of our Facebook posts / videos or Instagram media: {id, text, author, at, link}.
 * `ours` = written by our own account; `repliedByUs` = we already replied (in the app or from the Studio).
 */
export async function fetchMetaComments(platform, objectId, { max = 2000 } = {}) {
  const { pageToken, pageId, igUsername } = await creds();
  const fields = platform === "instagram" ? "id,text,timestamp,username,replies{username}" : "id,message,created_time,from{id,name},permalink_url,comments{from{id}}";
  let url = graph(`/${objectId}/comments`);
  let params = { access_token: pageToken, fields, limit: 100, ...(platform === "facebook" ? { filter: "toplevel", order: "chronological" } : {}) };
  const outList = [];
  for (let i = 0; i < 30 && url && outList.length < max; i += 1) {
    const j = await call(url, { params }).catch((err) => {
      throw new Error(`${err.message}${/permission|scope|\(#10\)|\(#200\)/i.test(err.message) ? ` Connect Instagram + Facebook again with ${COMMENT_SCOPES.join(" and ")}.` : ""}`);
    });
    for (const c of j.data || []) {
      outList.push(platform === "instagram"
        ? { id: c.id, text: c.text || "", author: c.username || "", at: c.timestamp || null, link: "", ours: !!igUsername && c.username === igUsername, repliedByUs: !!igUsername && (c.replies?.data || []).some((r) => r.username === igUsername) }
        : { id: c.id, text: c.message || "", author: c.from?.name || "", at: c.created_time || null, link: c.permalink_url || "", ours: c.from?.id === pageId, repliedByUs: (c.comments?.data || []).some((r) => r.from?.id === pageId) });
    }
    url = j.paging?.next || null;
    params = undefined; // `next` carries every parameter
  }
  return outList;
}

/** An Instagram post URL (…/p/<code>/ or /reel/<code>/) → its media id, from our recent media. */
export async function instagramMediaId(shortcode) {
  const { pageToken, igUserId } = await creds();
  if (!igUserId) throw new Error("No Instagram professional account is linked to the Facebook Page.");
  let url = graph(`/${igUserId}/media`);
  let params = { access_token: pageToken, fields: "id,permalink,shortcode", limit: 50 };
  for (let i = 0; i < 6 && url; i += 1) {
    const j = await call(url, { params });
    const hit = (j.data || []).find((m) => m.shortcode === shortcode || String(m.permalink || "").includes(`/${shortcode}`));
    if (hit) return hit.id;
    url = j.paging?.next || null;
    params = undefined;
  }
  throw new Error("That Instagram post isn't one of our account's recent posts.");
}

/** The owner's reply under one comment (💬 Comments → Send only). Returns the new comment's id. */
export async function replyMetaComment(platform, commentId, message) {
  const { pageToken } = await creds();
  const edge = platform === "instagram" ? "replies" : "comments";
  const r = await call(graph(`/${commentId}/${edge}`), { method: "POST", params: { access_token: pageToken, message } }).catch((err) => {
    throw new Error(`${err.message}${PERMISSION_ERROR.test(err.message) ? " Connect Instagram + Facebook again with pages_manage_engagement and instagram_manage_comments." : ""}`);
  });
  return { id: r.id };
}

// ── Results (📈, owner's request 2026-11-23) ─────────────────────────────────
// Instagram's media insights. A metric a media type doesn't support fails the whole request, so
// the core set goes first and anything refused is asked for one by one.
const IG_METRICS = {
  video: ["views", "reach", "saved", "shares", "likes", "comments", "total_interactions", "ig_reels_avg_watch_time"],
  image: ["views", "reach", "saved", "shares", "likes", "comments", "total_interactions", "follows", "profile_visits"],
};
const IG_EXTRA = { video: ["reels_skip_rate"], image: [] };
const metricValue = (m) => m?.values?.[0]?.value ?? m?.total_value?.value ?? null;

async function igInsights(mediaId, metrics, pageToken) {
  const j = await call(graph(`/${mediaId}/insights`), { params: { access_token: pageToken, metric: metrics.join(",") } });
  return Object.fromEntries((j.data || []).map((m) => [m.name, metricValue(m)]).filter(([, v]) => v != null));
}

/** {views, reach, saved, shares, likes, comments, …} for one of our Instagram posts or reels. */
export async function instagramResults(mediaId, kind) {
  const { pageToken } = await creds();
  const k = kind === "video" ? "video" : "image";
  let out = {};
  try {
    out = await igInsights(mediaId, IG_METRICS[k], pageToken);
  } catch (err) {
    if (PERMISSION_ERROR.test(err.message) && !/viewers/i.test(err.message)) throw new Error(`${err.message} Connect Instagram + Facebook again with instagram_manage_insights.`);
    for (const m of IG_METRICS[k]) Object.assign(out, await igInsights(mediaId, [m], pageToken).catch(() => ({})));
  }
  for (const m of IG_EXTRA[k]) Object.assign(out, await igInsights(mediaId, [m], pageToken).catch(() => ({})));
  // Average watch time comes in milliseconds.
  if (out.ig_reels_avg_watch_time != null) out.avgWatchSeconds = Math.round(out.ig_reels_avg_watch_time / 100) / 10;
  return out;
}

/** Facebook: reactions, comments and shares on the post (+ views/reach where Meta still reports them). */
export async function facebookResults(objectId, kind) {
  const { pageToken } = await creds();
  const out = {};
  if (kind === "video") {
    const v = await call(graph(`/${objectId}/video_insights`), { params: { access_token: pageToken, metric: "total_video_views,total_video_avg_time_watched,total_video_impressions_unique" } }).catch(() => ({ data: [] }));
    for (const m of v.data || []) {
      const val = metricValue(m);
      if (val == null) continue;
      if (m.name === "total_video_views") out.views = val;
      if (m.name === "total_video_avg_time_watched") out.avgWatchSeconds = Math.round(val / 100) / 10;
      if (m.name === "total_video_impressions_unique") out.reach = val;
    }
    const f = await call(graph(`/${objectId}`), { params: { access_token: pageToken, fields: "likes.summary(total_count).limit(0),comments.summary(total_count).limit(0)" } }).catch(() => ({}));
    if (f.likes?.summary) out.likes = f.likes.summary.total_count;
    if (f.comments?.summary) out.comments = f.comments.summary.total_count;
    return out;
  }
  const f = await call(graph(`/${objectId}`), { params: { access_token: pageToken, fields: "shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)" } }).catch(() => ({}));
  if (f.reactions?.summary) out.likes = f.reactions.summary.total_count;
  if (f.comments?.summary) out.comments = f.comments.summary.total_count;
  out.shares = f.shares?.count ?? 0;
  // Meta keeps renaming post metrics: try the current names, keep whichever answers.
  for (const [metric, key] of [["post_media_view", "views"], ["post_impressions_unique", "reach"], ["post_clicks", "clicks"]]) {
    const r = await call(graph(`/${objectId}/insights`), { params: { access_token: pageToken, metric } }).catch(() => null);
    const val = metricValue(r?.data?.[0]);
    if (val != null) out[key] = val;
  }
  return out;
}

// ── Facebook ────────────────────────────────────────────────────────────────
async function uploadPhoto(file, { published, caption } = {}) {
  const { pageId, pageToken } = await creds();
  const form = new FormData();
  form.set("access_token", pageToken);
  form.set("published", published ? "true" : "false");
  if (caption) form.set("caption", caption);
  form.set("source", fileBlob(file), path.basename(file));
  return call(graph(`/${pageId}/photos`), { method: "POST", form });
}

export async function postFacebook({ kind, files, caption, title }) {
  const { pageId, pageToken } = await creds();
  if (kind === "video") {
    const form = new FormData();
    form.set("access_token", pageToken);
    form.set("description", caption);
    if (title) form.set("title", title);
    form.set("source", fileBlob(files[0]), path.basename(files[0]));
    const r = await call(graphVideo(`/${pageId}/videos`), { method: "POST", form });
    return { id: r.id, url: `https://www.facebook.com/${pageId}/videos/${r.id}` };
  }
  if (files.length === 1) {
    const r = await uploadPhoto(files[0], { published: true, caption });
    const postId = r.post_id || r.id;
    return { id: postId, url: `https://www.facebook.com/${postId}` };
  }
  const ids = [];
  for (const f of files.slice(0, 10)) ids.push((await uploadPhoto(f, { published: false })).id);
  const params = { access_token: pageToken, message: caption };
  ids.forEach((id, i) => (params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })));
  const r = await call(graph(`/${pageId}/feed`), { method: "POST", params });
  return { id: r.id, url: `https://www.facebook.com/${r.id}` };
}

// ── Instagram ───────────────────────────────────────────────────────────────
async function publicImageUrl(file) {
  const { pageToken } = await creds();
  const photo = await uploadPhoto(file, { published: false });
  const info = await call(graph(`/${photo.id}`), { params: { access_token: pageToken, fields: "images" } });
  const best = (info.images || []).sort((a, b) => b.width - a.width)[0];
  if (!best?.source) throw new Error("Couldn't get a hosted copy of the image for Instagram.");
  return { url: best.source, tempId: photo.id };
}

async function waitForContainer(id, token, { tries = 60 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const s = await call(graph(`/${id}`), { params: { access_token: token, fields: "status_code,status" } });
    if (s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw Object.assign(new Error(`Instagram couldn't process the media: ${s.status || s.status_code}`), { retryUpload: true });
    await sleep(5000);
  }
  throw new Error("Instagram is still processing the video after 5 minutes; try publishing again later.");
}

async function cleanup(tempIds) {
  const { pageToken } = await creds();
  for (const id of tempIds) await call(graph(`/${id}`), { method: "DELETE", params: { access_token: pageToken } }).catch(() => {});
}

/**
 * Up to 3 Instagram usernames (no @) that agreed to co-post (owner's request 2026-11-23). Instagram
 * sends them an invite; the post shows on their profile once they accept. Not for Stories.
 */
export function cleanCollaborators(list) {
  const out = [...new Set((list || []).map((u) => String(u).trim().replace(/^@/, "").toLowerCase()).filter(Boolean))];
  const bad = out.find((u) => !/^[a-z0-9._]{1,30}$/.test(u));
  if (bad) throw new Error(`"${bad}" isn't an Instagram username (letters, numbers, dots and underscores).`);
  if (out.length > 3) throw new Error("Instagram allows up to 3 collaborators on a post.");
  return out;
}
export const TRIAL_STRATEGIES = ["MANUAL", "SS_PERFORMANCE"];

/** The extra container parameters: collaborators (feed posts, carousels, reels) and trial_params (reels). */
export function instagramExtras({ kind, story = false, collaborators = [], trial = null } = {}) {
  if (story) return {};
  const out = {};
  const collab = cleanCollaborators(collaborators);
  if (collab.length) out.collaborators = collab;
  if (trial) {
    if (kind !== "video") throw new Error("Only reels can be trial reels.");
    if (!TRIAL_STRATEGIES.includes(trial)) throw new Error(`Trial reel: ${TRIAL_STRATEGIES.join(" or ")}.`);
    out.trial_params = { graduation_strategy: trial };
  }
  return out;
}

// Instagram's upload server now and then refuses a good reel ("Request processing failed"), and the same
// file goes through minutes later. Its "retriable" flag says false even then, so it isn't used. Every try
// starts a new container (a failed one can't be reused); nothing is public before media_publish, which is
// never repeated, so a retry can't post the reel twice.
const UPLOAD_WAITS = [15_000, 45_000, 90_000];

async function uploadReel(file, { igUserId, pageToken, params, log, waits }) {
  const body = readFileSync(file);
  for (let attempt = 0; ; attempt += 1) {
    try {
      const init = await call(graph(`/${igUserId}/media`), { method: "POST", params });
      const up = await fetch(init.uri || `https://rupload.facebook.com/ig-api-upload/${settings.meta.graphVersion}/${init.id}`, {
        method: "POST",
        headers: { Authorization: `OAuth ${pageToken}`, offset: "0", file_size: String(body.length) },
        body,
      }).catch((err) => {
        throw Object.assign(new Error(`Instagram upload failed: ${err.message}`), { retryUpload: true });
      });
      const json = await up.json().catch(() => ({}));
      if (!up.ok || json.success === false) {
        const message = json.debug_info?.message || String(up.status);
        // A refused login fails the same way every time.
        const refused = up.status === 401 || up.status === 403 || /unauthori[sz]ed|access token/i.test(message);
        throw Object.assign(new Error(`Instagram upload failed: ${message}`), { retryUpload: !refused });
      }
      await waitForContainer(init.id, pageToken);
      return init.id;
    } catch (err) {
      if (!err.retryUpload) throw err;
      if (attempt >= waits.length) throw new Error(`${err.message} (tried ${attempt + 1} times)`);
      log(`  ${err.message}. Trying again in ${Math.round(waits[attempt] / 1000)} s (${attempt + 2} of ${waits.length + 1})`);
      await sleep(waits[attempt]);
    }
  }
}

export async function postInstagram({ kind, files, caption, story = false, collaborators = [], trial = null, log = () => {}, uploadWaits = UPLOAD_WAITS }) {
  const { pageToken, igUserId } = await creds();
  if (!igUserId) throw new Error("No Instagram professional account is linked to the Facebook Page.");
  const extras = instagramExtras({ kind, story, collaborators, trial });
  const temp = [];
  try {
    let creationId;
    if (kind === "video") {
      creationId = await uploadReel(files[0], {
        igUserId,
        pageToken,
        log,
        waits: uploadWaits,
        params: { access_token: pageToken, media_type: story ? "STORIES" : "REELS", upload_type: "resumable", ...(story ? {} : { caption, share_to_feed: "true" }), ...extras },
      }).catch((err) => {
        // Meta documents trial_params for the standard (video_url) upload; the Studio uploads the file itself.
        if (extras.trial_params && /trial/i.test(err.message)) throw new Error(`${err.message} Instagram refused the trial setting for this upload: untick 🧪 Trial reel to post it normally, or post it as a trial reel from the Instagram app.`);
        throw err;
      });
    } else if (files.length > 1 && !story) {
      const children = [];
      for (const f of files.slice(0, 10)) {
        const { url, tempId } = await publicImageUrl(f);
        temp.push(tempId);
        const c = await call(graph(`/${igUserId}/media`), { method: "POST", params: { access_token: pageToken, image_url: url, is_carousel_item: "true" } });
        children.push(c.id);
      }
      for (const c of children) await waitForContainer(c, pageToken, { tries: 24 });
      const car = await call(graph(`/${igUserId}/media`), { method: "POST", params: { access_token: pageToken, media_type: "CAROUSEL", children: children.join(","), caption, ...extras } });
      await waitForContainer(car.id, pageToken, { tries: 24 });
      creationId = car.id;
    } else {
      const { url, tempId } = await publicImageUrl(files[0]);
      temp.push(tempId);
      const params = { access_token: pageToken, image_url: url };
      if (story) params.media_type = "STORIES";
      else Object.assign(params, { caption }, extras);
      const c = await call(graph(`/${igUserId}/media`), { method: "POST", params });
      await waitForContainer(c.id, pageToken, { tries: 24 });
      creationId = c.id;
    }
    const pub = await call(graph(`/${igUserId}/media_publish`), { method: "POST", params: { access_token: pageToken, creation_id: creationId } });
    const info = await call(graph(`/${pub.id}`), { params: { access_token: pageToken, fields: "permalink" } }).catch(() => ({}));
    return { id: pub.id, url: info.permalink || null };
  } finally {
    await cleanup(temp);
  }
}
