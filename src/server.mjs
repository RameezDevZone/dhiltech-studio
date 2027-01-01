// `npm run studio` / the Docker container: review page, Settings, scheduler, HTTP MCP.
// On a laptop it listens on 127.0.0.1; in Docker / the cloud on 0.0.0.0.
// Guards: the Host must be local or listed in STUDIO_ALLOWED_HOSTS (blocks DNS
// rebinding); mutating requests need an X-Studio header (cross-site pages can't
// send it without a CORS preflight we never answer); with STUDIO_PASSWORD set,
// everything except the login page needs the signed session cookie; /mcp needs
// the MCP token from Settings → Access.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import http from "node:http";
import path from "node:path";

import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { adsRoutes } from "./ads/routes.mjs";
import { addQueries, listQueries, removeQuery, runAiVisibility, suggestQueries } from "./aiVisibility.mjs";
import { loadApps } from "./apps.mjs";
import { asoRunning, checkRanks, nextAsoCheck } from "./aso.mjs";
import { boot, bootAll } from "./boot.mjs";
import { brand } from "./brand.mjs";
import { appCaptureReady, captureApp, captureStatus, captureWeb } from "./capture.mjs";
import { bootstrap, paths, settings, shared } from "./config.mjs";
import { addUploadedAsset, assetInfo, correctPostAsset, movePostAsset, removePostAsset, setPostAssetRole, undoPostAsset } from "./editor.mjs";
import { loadClaims, liveExamNames } from "./facts.mjs";
import { librarySummary, listAssets } from "./library.mjs";
import { testProvider, writeCaptions } from "./llm.mjs";
import { addPerson, addPhoto, CARTOON_PROMPT, cartoonify, consentTexts, listPeople, removePerson, removePhoto, updatePhoto } from "./people.mjs";
import { planWeek } from "./planner.mjs";
import { makeOne, makePost, makerProvider, makeWeek, NO_MAKER } from "./maker.mjs";
import { planStatus, setChecklistItem } from "./planStore.mjs";
import { makeProfileKit } from "./profileKit.mjs";
import { assetShare, connections, disconnect, markShared, previewCaptions, publishPost, sendPostToPhones, whatsappShare } from "./publish/index.mjs";
import { handleWebhook, validSignature, verifyChallenge } from "./publish/whatsapp.mjs";
import { cleanCollaborators, connectMeta } from "./publish/meta.mjs";
import { finishLinkedIn, linkedinAuthUrl, linkedinRedirectUri } from "./publish/linkedin.mjs";
import { pkce, randomState } from "./publish/oauth.mjs";
import { finishYouTube, youtubeAuthUrl, youtubeRedirectUri } from "./publish/youtube.mjs";
import { approvePost, cleanCaptionOverrides, deletePost, duePosts, getPost, listPosts, updatePost } from "./queue.mjs";
import { inspectNow, nextScheduledRun, notifyNow, resubmitSitemaps, runSearchCheck, searchOverview, searchRunning, testSearch } from "./search.mjs";
import { searchIdea } from "./searchGaps.mjs";
import { feedbackOverview, setFeedbackDone } from "./feedback.mjs";
import { draftReply, nextReviewsSync, reviewsOverview, reviewsRunning, saveDraft, sendReply, syncReviews, testPlay } from "./reviews.mjs";
import { appIds, hasApp } from "./registry.mjs";
import { companyRoutes, studioRoutes } from "./serverStudio.mjs";
import { currentAppId, perApp, runInApp } from "./tenant.mjs";
import { adsAuthUrl, finishAds } from "./finance/googleAds.mjs";
import { financeRoutes } from "./finance/routes.mjs";
import { financeDue, financeRunning, syncFinance } from "./finance/sync.mjs";
import { refreshSettings, saveSettings, settingsView } from "./settingsStore.mjs";
import { ensureLocal, testStorage } from "./storage.mjs";
import { challengeIdea, checkPost, community, talentExamIdea } from "./studio.mjs";
import { contentRoutes } from "./serverContent.mjs";
import { commentsRunning, dailyComments, nextCommentsFetch, purgeOldEntries } from "./challenges.mjs";
import { autoImportFestivals, festivalImportRunning, nextFestivalImport } from "./importantDays.mjs";
import { upcomingDays } from "./importantDays.mjs";
import { testSkillStar } from "./skillstar.mjs";
import { nextApprovedAt, publishDueContent } from "./content.mjs";
import { nextResultsSync, resultsOverview, resultsRunning, syncResults } from "./insights.mjs";
import { commentsInboxRunning, commentsOverview, draftCommentReply, nextCommentsCheck, saveCommentDraft, sendCommentReply, setCommentSkipped, syncComments } from "./comments.mjs";
import { collabHandles, listPartners, removePartner, savePartner } from "./partners.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
};

// On-demand AWS host (skillstar-infra/terraform/studio): the host stops itself when
// /internal/idle says nobody has used the Studio for a while and nothing is running.
const startedAt = Date.now();
let lastActivity = Date.now();
const publishing = perApp(() => false);
const BUSY_JOB_MAX_MS = 60 * 60 * 1000; // a job stuck longer than this no longer keeps the host awake
const BUSY_JOB_MAX_MS_BY_KIND = { "make-week": 4 * 60 * 60 * 1000, "make-day": 2 * 60 * 60 * 1000 }; // the week's renders, content drafts and their agent calls
const isLoopback = (req) => !req.headers["x-forwarded-for"] && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
// Use = a signed-in request (session cookie, a successful login, or the MCP token).
// Not: anonymous hits (crawlers find the public host name and get the login page),
// loopback calls (the container's healthcheck, host scripts) or the page's auto-refresh.
const markUse = (req) => {
  if (!isLoopback(req) && req.headers["x-studio-background"] !== "1") lastActivity = Date.now();
};

// Work overdue by more than this isn't going to happen by itself (studio-idle.sh thinks the same).
// Reported, it would hide another app's next wake-up, and that app's post would be missed.
const OVERDUE_MS = 30 * 60 * 1000;

/** Every app's report as one: the host sleeps only when all of them are idle. */
async function idleReport() {
  const now = Date.now();
  const all = [];
  for (const id of appIds()) all.push({ id, ...(await runInApp(id, appIdle).catch((e) => ({ busy: [], error: e.message }))) });
  const first = (k) => all.map((r) => r[k]).filter(Boolean).sort()[0] || null;
  return {
    idleSeconds: Math.round((now - lastActivity) / 1000),
    uptimeSeconds: Math.round((now - startedAt) / 1000),
    busy: [...all.flatMap((r) => r.busy.map((b) => `${r.id}:${b}`)), ...(financeRunning() ? ["company:finance"] : [])],
    nextPostAt: first("nextPostAt"),
    nextSearchAt: first("nextSearchAt"),
    nextWakeAt: first("nextWakeAt"),
  };
}

async function appIdle() {
  const now = Date.now();
  const runningJobs = [...jobs.value.values()].filter((j) => j.status === "running" && now - Date.parse(j.startedAt) < (BUSY_JOB_MAX_MS_BY_KIND[j.kind] || BUSY_JOB_MAX_MS)).map((j) => j.kind);
  const captures = await captureStatus().catch(() => ({}));
  const capturing = Object.entries(captures).filter(([, v]) => v).map(([k]) => `capture-${k}`);
  await refreshSettings({ maxAgeMs: 60_000 });
  let nextPostAt = null;
  if (settings.autoPublish) {
    // A held post (its page isn't published yet) doesn't need the host awake.
    const times = (await listPosts({ status: "approved" })).filter((p) => !p.held).map((p) => Date.parse(p.date)).filter((t) => Number.isFinite(t));
    if (times.length) nextPostAt = new Date(Math.min(...times)).toISOString();
  }
  // The daily search check wakes the host too (studio-idle.sh reads nextWakeAt).
  const searchAt = await nextScheduledRun().catch(() => null);
  // Play reviews share the search check's daily slot, so this is the same wake when both are on.
  const reviewsAt = await nextReviewsSync().catch(() => null);
  // Challenge comments too (an open or judging challenge with linked posts), same slot.
  const commentsAt = await nextCommentsFetch().catch(() => null);
  // Festival dates from Google (weekly, only while one is missing), same slot.
  const festivalsAt = await nextFestivalImport().catch(() => null);
  // Approved Content items (blog, guide, digest, challenge) publish at their planned time.
  const contentAt = settings.autoPublish ? await nextApprovedAt().catch(() => null) : null;
  // 📈 Results (daily, the search check's slot) and 💬 Comments (+45 min / +3 h after a post, and daily).
  const asoAt = await nextAsoCheck().catch(() => null);
  const resultsAt = await nextResultsSync().catch(() => null);
  const inboxAt = await nextCommentsCheck().catch(() => null);
  const wakes = [contentAt && contentAt.getTime(), nextPostAt && Date.parse(nextPostAt), searchAt && searchAt.getTime(), reviewsAt && reviewsAt.getTime(), commentsAt && commentsAt.getTime(), festivalsAt && festivalsAt.getTime(), resultsAt && resultsAt.getTime(), inboxAt && inboxAt.getTime(), asoAt && asoAt.getTime()].filter((t) => t && t > now - OVERDUE_MS);
  return {
    busy: [...runningJobs, ...new Set(capturing), ...(publishing.value ? ["publishing"] : []), ...(searchRunning() ? ["search-check"] : []), ...(reviewsRunning() ? ["play-reviews"] : []), ...(commentsRunning() ? ["challenge-comments"] : []), ...(festivalImportRunning() ? ["festival-dates"] : []), ...(resultsRunning() ? ["post-results"] : []), ...(asoRunning() ? ["store-check"] : []), ...(commentsInboxRunning() ? ["social-comments"] : [])],
    nextPostAt,
    nextSearchAt: searchAt ? searchAt.toISOString() : null,
    nextWakeAt: wakes.length ? new Date(Math.min(...wakes)).toISOString() : null,
  };
}

// Long jobs (captures, publishing, cartoons) run in the background; the page polls them.
const jobs = perApp(() => new Map());
// `extra` labels the job (e.g. the post a make-post job is for), so a second click on the
// same thing finds the one already running.
function startJob(kind, fn, extra = {}) {
  const id = `${kind}-${Date.now().toString(36)}`;
  const job = { id, kind, ...extra, status: "running", log: [], startedAt: new Date().toISOString(), result: null, error: null };
  jobs.value.set(id, job);
  const log = (l) => {
    job.log.push(l);
    if (job.log.length > 400) job.log.shift();
  };
  // The job keeps the app it was started for (AsyncLocalStorage follows the promise).
  fn(log)
    .then((r) => Object.assign(job, { status: "done", result: r }))
    .catch((e) => Object.assign(job, { status: "failed", error: e.message }))
    .finally(() => (job.finishedAt = new Date().toISOString()));
  return job;
}

function send(res, code, body) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function redirect(res, to) {
  res.writeHead(302, { Location: to });
  res.end();
}

function serveFile(req, res, file) {
  if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, { error: "not found" });
  const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
  const size = statSync(file).size;
  const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
  createReadStream(file).pipe(res);
}

function inside(root, rel) {
  const abs = path.resolve(root, rel);
  return abs === root || abs.startsWith(root + path.sep) ? abs : null;
}

async function body(req, limit = 2_000_000) {
  const raw = await rawBody(req, limit);
  return raw.length ? JSON.parse(raw.toString("utf8")) : {};
}

async function rawBody(req, limit = 2_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("Request too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// 📲 Meta's WhatsApp webhook: public (Meta can't sign in), so it only acts on requests signed
// with the app secret, and never counts as use (the host may sleep). Answers 200 fast either way
// for signed calls so Meta doesn't retry; unsigned ones get 401.
// /webhooks/whatsapp/<app> is one app's; the older /webhooks/whatsapp finds the app whose verify
// token or signature matches, so a webhook set up before the merge keeps working.
async function forApps(pathname, fn) {
  const wanted = pathname.split("/")[3];
  for (const id of wanted ? [wanted].filter(hasApp) : appIds()) {
    const r = await runInApp(id, fn);
    if (r !== null) return { id, r };
  }
  return null;
}

async function whatsappWebhook(req, res, url, log) {
  if (req.method === "GET") {
    const challenge = (await forApps(url.pathname, async () => verifyChallenge(url.searchParams)))?.r ?? null;
    if (challenge === null) return send(res, 403, { error: "wrong verify token" });
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end(challenge);
  }
  if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
  const raw = await rawBody(req, 1_000_000);
  const match = await forApps(url.pathname, async () => (validSignature(raw, String(req.headers["x-hub-signature-256"] || "")) ? true : null));
  if (!match) return send(res, 401, { error: "bad signature" });
  let payload;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    return send(res, 400, { error: "not JSON" });
  }
  await runInApp(match.id, () => handleWebhook(payload, { log })).catch((e) => log(`📲 webhook: ${e.message}`));
  return send(res, 200, { ok: true });
}

// Raw file upload (a draft's own picture/video) streamed to a temp file, size-capped.
async function receiveFile(req, limit) {
  mkdirSync(paths.tmp, { recursive: true });
  const file = path.join(paths.tmp, `upload-${randomBytes(6).toString("hex")}`);
  let size = 0;
  const cap = new Transform({
    transform(chunk, _enc, cb) {
      size += chunk.length;
      cb(size > limit ? new Error(`That file is over ${Math.round(limit / 1048576)} MB.`) : null, chunk);
    },
  });
  try {
    await pipeline(req, cap, createWriteStream(file));
  } catch (err) {
    rmSync(file, { force: true });
    throw err;
  }
  if (!size) {
    rmSync(file, { force: true });
    throw new Error("Empty file.");
  }
  return file;
}

// ── Login (only when STUDIO_PASSWORD is set) ───────────────────────────────
const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];
const secret = () => bootstrap.sessionSecret || createHmac("sha256", "dhiltech-studio").update(`${bootstrap.password}:${bootstrap.secretKey}`).digest("hex");
const sign = (v) => createHmac("sha256", secret()).update(v).digest("base64url");
const SESSION_DAYS = 14;

function sessionCookie(req) {
  const exp = String(Date.now() + SESSION_DAYS * 86400000);
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  return `studio_session=${exp}.${sign(exp)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

function signedIn(req) {
  if (!bootstrap.password) return true;
  const m = /(?:^|;\s*)studio_session=(\d+)\.([\w-]+)/.exec(req.headers.cookie || "");
  if (!m || Number(m[1]) < Date.now()) return false;
  const a = Buffer.from(m[2]);
  const b = Buffer.from(sign(m[1]));
  return a.length === b.length && timingSafeEqual(a, b);
}

const safeEqual = (x, y) => {
  const a = Buffer.from(String(x));
  const b = Buffer.from(String(y));
  return a.length === b.length && timingSafeEqual(a, b);
};

const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  attempts.set(ip, list);
  return list.length >= 8;
}

// ── MCP over HTTP (hosted Studio): stateless, one server per request ──────
async function handleMcp(req, res) {
  await refreshSettings({ maxAgeMs: 5000 });
  if (!settings.mcpToken) return send(res, 404, { error: "MCP over HTTP is off (generate a token in Settings → Access)" });
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ") || !safeEqual(auth.slice(7), settings.mcpToken)) return send(res, 401, { error: "bad token" });
  markUse(req);
  const { buildServer } = await import("./mcp.mjs");
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });
  await server.connect(transport);
  const parsed = req.method === "POST" ? await body(req, 20_000_000) : undefined;
  await transport.handleRequest(req, res, parsed);
}

// ── In-app social sign-in (YouTube / LinkedIn come back to /oauth/*/callback) ──
const oauthStates = new Map();
function newOauthState(platform, extra = {}) {
  const state = randomState();
  oauthStates.set(state, { platform, app: currentAppId(), exp: Date.now() + 10 * 60 * 1000, ...extra });
  for (const [k, v] of oauthStates) if (v.exp < Date.now()) oauthStates.delete(k);
  return state;
}

async function handleOauth(req, res, url) {
  const [, , platform, step] = url.pathname.split("/");
  if (platform === "google-ads") return financeOauth(res, url, step);
  // The app comes from the page (start) or from our own state (callback), never from the platform.
  const app = step === "callback" ? oauthStates.get(url.searchParams.get("state") || "")?.app : url.searchParams.get("app");
  if (!app || !hasApp(app)) return redirect(res, `/?msg=${encodeURIComponent("This sign-in link expired. Open the app's Settings and click Connect again.")}`);
  return runInApp(app, () => oauthStep(req, res, url, platform, step));
}

// 💰 Finance reads AdSense and AdMob with the owner's own Google sign-in: the company's, not an app's.
async function financeOauth(res, url, step) {
  // 📣 Ads starts the same sign-in and wants the owner back on its own page. Only an app's id is taken from the address.
  let ads = step === "start" && url.searchParams.get("app");
  const back = (msg) => redirect(res, `/?${hasApp(ads) ? `app=${ads}&tab=ads` : "tab=finance"}&msg=${encodeURIComponent(msg)}`);
  try {
    if (step === "start") {
      const { verifier, challenge } = pkce();
      const state = randomState();
      oauthStates.set(state, { platform: "google-ads", verifier, ads, exp: Date.now() + 10 * 60 * 1000 });
      return redirect(res, await adsAuthUrl({ state, challenge }));
    }
    const key = url.searchParams.get("state") || "";
    const st = oauthStates.get(key);
    oauthStates.delete(key);
    ads = st?.ads;
    if (!st || st.platform !== "google-ads" || st.exp < Date.now()) throw new Error("this sign-in link expired. Click Connect again.");
    if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error"));
    await finishAds({ code: url.searchParams.get("code"), verifier: st.verifier });
    syncFinance().catch(() => {});
    return back("AdSense and AdMob connected. Reading your earnings…");
  } catch (err) {
    return back(`Google: ${err.message}`);
  }
}

async function oauthStep(req, res, url, platform, step) {
  if (step === "start") {
    await refreshSettings();
    // A missing client id/secret comes back to Settings as a message, not a bare JSON page.
    try {
      if (platform === "youtube") {
        const { verifier, challenge } = pkce();
        return redirect(res, youtubeAuthUrl({ state: newOauthState("youtube", { verifier }), challenge }));
      }
      if (platform === "linkedin") return redirect(res, linkedinAuthUrl({ state: newOauthState("linkedin") }));
    } catch (err) {
      return redirect(res, `/?app=${currentAppId()}&tab=settings&msg=${encodeURIComponent(err.message)}`);
    }
  }
  if (step === "callback") {
    const st = oauthStates.get(url.searchParams.get("state") || "");
    oauthStates.delete(url.searchParams.get("state") || "");
    let msg;
    try {
      if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error_description") || url.searchParams.get("error"));
      if (!st || st.platform !== platform || st.exp < Date.now()) throw new Error("This sign-in link expired. Click Connect again.");
      const code = url.searchParams.get("code");
      if (platform === "youtube") await finishYouTube({ code, verifier: st.verifier });
      else if (platform === "linkedin") await finishLinkedIn({ code });
      msg = `${platform} connected`;
    } catch (err) {
      msg = `${platform}: ${err.message}`;
    }
    return redirect(res, `/?app=${currentAppId()}&tab=settings&msg=${encodeURIComponent(msg)}`);
  }
  return send(res, 404, { error: "unknown sign-in step" });
}

async function peopleOut() {
  return (await listPeople()).map((p) => ({ ...p, photos: p.photos.map((x) => ({ ...x, url: `/library/${currentAppId()}/${x.file}` })) }));
}

async function api(req, res, url) {
  const method = req.method;
  const parts = url.pathname.split("/").filter(Boolean).slice(1); // after "api"
  const [a, b, c] = parts;

  if (method === "GET" && a === "state") {
    return send(res, 200, {
      connections: await connections(),
      library: await librarySummary(),
      app: appCaptureReady(),
      captures: await captureStatus(),
      settings: { captureBaseUrl: settings.captureBaseUrl, timezone: settings.timezone, autoPublish: settings.autoPublish, site: settings.siteUrl, login: !!bootstrap.password, storage: settings.storage.driver, writer: settings.ai.textProvider, editAgent: settings.ai.edit.provider, pictureEditor: settings.ai.edit.pictureProvider },
    });
  }

  // ── Settings ──
  if (a === "settings") {
    if (method === "GET" && !b) {
      return send(res, 200, {
        ...(await settingsView()),
        bootstrap: { publicUrl: bootstrap.publicUrl, mongo: bootstrap.mongoUrl.replace(/\/\/[^@]*@/, "//***@"), bind: bootstrap.bind, login: !!bootstrap.password, allowedHosts: bootstrap.allowedHosts },
        redirectUris: { youtube: youtubeRedirectUri(), linkedin: linkedinRedirectUri() },
        mcpUrl: `${bootstrap.publicUrl}/mcp/${currentAppId()}`,
        brokenSecrets: settings.brokenSecrets || [],
      });
    }
    if (method === "PATCH" && !b) {
      const { values } = await body(req);
      await saveSettings(values || {}, { by: "owner (settings page)" });
      return send(res, 200, await settingsView());
    }
    if (method === "POST" && b === "mcp-token") {
      const token = `sst_${randomBytes(24).toString("base64url")}`;
      await saveSettings({ "access.mcpToken": token }, { by: "owner (generated)" });
      return send(res, 200, { token, url: `${bootstrap.publicUrl}/mcp/${currentAppId()}` });
    }
    if (method === "POST" && b === "test") {
      if (c === "storage") return send(res, 200, await testStorage());
      if (c === "search") return send(res, 200, { ok: true, message: await testSearch() });
      if (c === "play") return send(res, 200, { ok: true, message: await testPlay() });
      if (c === "skillstar") return send(res, 200, { ok: true, message: await testSkillStar() });
      return send(res, 200, { ok: true, message: await testProvider(c) });
    }
  }

  // ── Social connections ──
  if (a === "connect") {
    if (method === "POST" && b === "meta") {
      const { userToken, pageId } = await body(req);
      return send(res, 200, await connectMeta({ userToken, pageId }));
    }
    if (method === "DELETE" && b) return send(res, 200, await disconnect(b));
  }

  if (method === "GET" && a === "posts" && !b) {
    return send(res, 200, await listPosts({ from: url.searchParams.get("from") || undefined, to: url.searchParams.get("to") || undefined }));
  }
  if (a === "posts" && b) {
    if (method === "GET" && !c) {
      const post = await getPost(b);
      let captions = {};
      try {
        captions = await previewCaptions(b);
      } catch (e) {
        captions = { error: e.message };
      }
      let autoCaptions = captions;
      if (post.captionOverrides) autoCaptions = await previewCaptions(b, { automatic: true }).catch(() => captions);
      return send(res, 200, { post, captions, autoCaptions, assetInfo: await assetInfo(post) });
    }
    // ── Files in a draft (asset ids carry slashes, so they go in the body / query) ──
    if (c === "assets") {
      const sub = parts[3];
      if (method === "POST" && !sub) {
        const file = await receiveFile(req, 300 * 1048576);
        try {
          const filename = decodeURIComponent(req.headers["x-filename"] || "upload").slice(0, 120);
          await addUploadedAsset(b, { file, filename, role: url.searchParams.get("role") || "auto" });
        } finally {
          rmSync(file, { force: true });
        }
        return send(res, 200, await getPost(b));
      }
      if (method === "DELETE" && !sub) return send(res, 200, await removePostAsset(b, url.searchParams.get("asset") || ""));
      const args = method === "POST" ? await body(req) : {};
      if (method === "POST" && sub === "move") return send(res, 200, await movePostAsset(b, args.asset, args.delta));
      if (method === "POST" && sub === "role") return send(res, 200, await setPostAssetRole(b, args.asset, args.role));
      if (method === "POST" && sub === "undo") return send(res, 200, await undoPostAsset(b, args.asset));
      if (method === "POST" && sub === "correct") {
        await getPost(b);
        const mode = ["auto", "rerender", "picture"].includes(args.mode) ? args.mode : "auto";
        return send(res, 202, startJob("correct", (log) => correctPostAsset(b, args.asset, { instruction: args.instruction, mode, log })));
      }
    }
    if (method === "PATCH" && !c) {
      const patch = await body(req);
      const allowed = ["title", "date", "platforms", "captions", "captionOverrides", "hashtags", "captionLang", "notes", "aiPresenter", "aiVoice", "alsoStory", "linkPath", "collaborators", "trialReel", "poll"];
      const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)));
      if ("collaborators" in clean) clean.collaborators = cleanCollaborators(clean.collaborators);
      if ("trialReel" in clean) clean.trialReel = clean.trialReel || null;
      if ("captionOverrides" in clean) clean.captionOverrides = cleanCaptionOverrides(clean.captionOverrides);
      await updatePost(b, clean, { by: "you" });
      await checkPost(b);
      return send(res, 200, await getPost(b));
    }
    if (method === "DELETE" && !c) return send(res, 200, await deletePost(b));
    if (method === "POST" && c === "check") return send(res, 200, await checkPost(b));
    // ✨ Make this post: one idea the week's run didn't get through, made again from the
    // same brief with no further questions. Never a draft (that keeps its files).
    if (method === "POST" && c === "make") {
      await getPost(b);
      if (!makerProvider()) return send(res, 400, { error: NO_MAKER, code: "no_maker" });
      const busy = [...jobs.value.values()].find((j) => j.status === "running" && (j.kind === "make-week" || j.kind === "make-day" || (j.kind === "make-post" && j.postId === b)));
      if (busy) return send(res, 409, { error: busy.kind === "make-post" ? "This post is already being made." : "Posts are being made already: wait for that to finish.", code: "make_running", job: busy.id });
      return send(res, 202, startJob("make-post", (log) => makeOne(b, { log }), { postId: b }));
    }
    if (method === "POST" && c === "write-captions") {
      const post = await getPost(b);
      const draft = await writeCaptions({ post, claims: await loadClaims(), exams: await liveExamNames(), people: (await listPeople()).map((p) => p.name) });
      await updatePost(b, { captions: { ...post.captions, default: { en: draft.en, ml: draft.ml } }, captionOverrides: null, hashtags: draft.hashtags.length ? draft.hashtags : post.hashtags }, { by: `writer (${settings.ai.textProvider})`, event: "captions drafted" });
      await checkPost(b);
      return send(res, 200, await getPost(b));
    }
    if (method === "POST" && c === "approve") {
      await checkPost(b);
      return send(res, 200, await approvePost(b, { by: "you" }));
    }
    if (method === "POST" && c === "reject") return send(res, 200, await updatePost(b, { status: "rejected" }, { by: "you" }));
    if (method === "POST" && c === "unapprove") return send(res, 200, await updatePost(b, { status: "draft" }, { by: "you" }));
    if (method === "POST" && c === "publish") {
      const { platforms } = await body(req);
      await getPost(b);
      return send(res, 202, startJob("publish", (log) => publishPost(b, { platforms, log })));
    }
    if (method === "GET" && c === "share") return send(res, 200, await whatsappShare(b));
    if (method === "POST" && c === "shared") return send(res, 200, await markShared(b));
    if (method === "POST" && c === "phones") {
      await getPost(b);
      return send(res, 202, startJob("whatsapp-phones", (log) => sendPostToPhones(b, { log })));
    }
  }

  // ── Family photos ──
  if (a === "people") {
    if (method === "GET" && !b) return send(res, 200, { people: await peopleOut(), consent: consentTexts(), cartoonPrompt: CARTOON_PROMPT, imageProvider: settings.ai.imageProvider });
    if (method === "POST" && !b) {
      const { name, role, consent } = await body(req);
      await addPerson({ name, role, consent: consent === true, consentBy: "owner (review page)" });
      return send(res, 200, await peopleOut());
    }
    if (method === "DELETE" && b && !c) {
      await removePerson(b);
      return send(res, 200, await peopleOut());
    }
    if (method === "POST" && b && c === "photos") {
      const { dataUrl, kind, focus } = await body(req, 40_000_000);
      const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/s.exec(dataUrl || "");
      if (!m) throw new Error("Send the image as a JPEG/PNG/WebP data URL.");
      await addPhoto(b, { buffer: Buffer.from(m[2], "base64"), kind: kind === "cartoon" ? "cartoon" : "photo", source: "upload", focus });
      return send(res, 200, await peopleOut());
    }
    const photoId = parts[3];
    if (method === "PATCH" && c === "photos" && photoId) {
      await updatePhoto(b, photoId, await body(req));
      return send(res, 200, await peopleOut());
    }
    if (method === "DELETE" && c === "photos" && photoId) {
      await removePhoto(b, photoId);
      return send(res, 200, await peopleOut());
    }
    if (method === "POST" && c === "cartoonify") {
      const { photoId: pid } = await body(req);
      const r = await cartoonify(b, pid);
      return send(res, 200, { result: r, people: await peopleOut() });
    }
  }

  // ── Search (daily search-engine check, indexing controls, AI visibility) ──
  if (a === "search") {
    if (method === "GET" && !b) return send(res, 200, await searchOverview());
    if (method === "POST" && b === "run") {
      if (searchRunning()) return send(res, 409, { error: "A search check is already running." });
      return send(res, 202, startJob("search-check", (log) => runSearchCheck({ log, trigger: "manual" })));
    }
    if (method === "POST" && b === "notify") {
      const { urls, pendingOnly } = await body(req);
      return send(res, 200, await notifyNow({ urls, pendingOnly: !!pendingOnly }));
    }
    if (method === "POST" && b === "inspect") return send(res, 200, await inspectNow((await body(req)).urls));
    if (method === "POST" && b === "sitemap") return send(res, 200, await resubmitSitemaps());
    if (b === "queries") {
      if (method === "GET" && c === "suggest") return send(res, 200, await suggestQueries({ searchQueries: (await searchOverview()).searchData?.queries || [] }));
      if (method === "GET" && !c) return send(res, 200, await listQueries());
      if (method === "POST" && !c) return send(res, 200, await addQueries((await body(req)).queries));
      if (method === "DELETE" && !c) return send(res, 200, await removeQuery(url.searchParams.get("q") || ""));
    }
    if (method === "POST" && b === "ai-check") {
      if (searchRunning()) return send(res, 409, { error: "A search or AI check is already running." });
      return send(res, 202, startJob("ai-visibility", (log) => runAiVisibility({ log })));
    }
    // ✨ Make a post from a search: an idea on the next free day, made into a draft now
    // when the Studio has a maker (it never approves or publishes).
    if (method === "POST" && b === "idea") {
      const { query, url: page, make } = await body(req);
      const post = await searchIdea({ query, url: page });
      const job = make && makerProvider() ? startJob("make-post", (log) => makePost(post.id, { log }), { postId: post.id }) : null;
      return send(res, 200, { post, job, message: job ? "Idea added; the Studio is making it into a draft." : `Idea added for ${post.date.slice(0, 10)}.${make ? ` ${NO_MAKER}` : ""}` });
    }
  }

  // ── 📈 Results: each post's numbers + what posts led to on SkillStar (aggregates only). ──
  if (a === "results") {
    if (method === "GET" && !b) return send(res, 200, await resultsOverview({ days: Math.min(28, Math.max(7, Number(url.searchParams.get("days") || 7))) }));
    if (method === "POST" && b === "sync") {
      if (resultsRunning()) return send(res, 409, { error: "Results are already being read." });
      return send(res, 202, startJob("post-results", (log) => syncResults({ log })));
    }
  }

  // ── 💬 Comments: drafts by AI; a reply is posted only by this owner's Send click. ──
  if (a === "comments") {
    if (method === "GET" && !b) return send(res, 200, await commentsOverview({ filter: url.searchParams.get("filter") || "new" }));
    if (method === "POST" && b === "sync") {
      if (commentsInboxRunning()) return send(res, 409, { error: "Comments are already being read." });
      return send(res, 202, startJob("social-comments", (log) => syncComments({ log })));
    }
    if (method === "POST" && b && c === "draft") return send(res, 200, await draftCommentReply(decodeURIComponent(b)));
    if (method === "PUT" && b && c === "draft") return send(res, 200, await saveCommentDraft(decodeURIComponent(b), (await body(req)).text));
    if (method === "POST" && b && c === "reply") return send(res, 200, await sendCommentReply(decodeURIComponent(b), (await body(req)).text));
    if (method === "POST" && b && c === "skip") return send(res, 200, await setCommentSkipped(decodeURIComponent(b), true));
    if (method === "POST" && b && c === "unskip") return send(res, 200, await setCommentSkipped(decodeURIComponent(b), false));
  }

  // ── 🤝 Partners (Plan tab): who to co-post with. ──
  if (a === "partners") {
    if (method === "GET" && !b) return send(res, 200, { partners: await listPartners(), collab: await collabHandles() });
    if (method === "POST" && !b) return send(res, 200, await savePartner(await body(req)));
    if (method === "DELETE" && b) return send(res, 200, await removePartner(b));
  }

  // ── What families write in the app (⭐ Reviews tab). ──
  if (a === "feedback") {
    if (method === "GET" && !b) return send(res, 200, await feedbackOverview({ filter: url.searchParams.get("filter") || "new" }));
    if (method === "POST" && b && c === "done") return send(res, 200, await setFeedbackDone(decodeURIComponent(b), (await body(req)).done !== false));
  }

  // ── Google Play reviews (⭐ Reviews tab). Sending a reply is only ever this owner's click. ──
  if (a === "reviews") {
    if (method === "GET" && !b) return send(res, 200, await reviewsOverview({ filter: url.searchParams.get("filter") || "needs" }));
    if (method === "POST" && b === "sync") {
      if (reviewsRunning()) return send(res, 409, { error: "Reviews are already being collected." });
      return send(res, 202, startJob("play-reviews", (log) => syncReviews({ log })));
    }
    if (method === "POST" && b && c === "draft") return send(res, 200, await draftReply(b));
    if (method === "PUT" && b && c === "draft") return send(res, 200, await saveDraft(b, (await body(req)).text));
    if (method === "POST" && b && c === "reply") return send(res, 200, await sendReply(b, (await body(req)).text));
  }

  // 📣 SkillStar community (Plan tab): challenges, newsletters and blog read from SkillStar's
  // public API (drafts and owner clicks go through serverContent.mjs); ✨ Make a post only adds an idea here
  // (made into a draft when there's a maker), never approved.
  if (a === "community") {
    if (method === "GET" && !b) return send(res, 200, await community());
    if (method === "POST" && b === "challenge-idea") {
      const { slug, make } = await body(req);
      const post = await challengeIdea({ slug });
      const job = make && makerProvider() ? startJob("make-post", (log) => makePost(post.id, { log }), { postId: post.id }) : null;
      return send(res, 200, { post, job, message: job ? "Idea added; the Studio is making it into a draft." : `Idea added for ${post.date.slice(0, 10)}.${make ? ` ${NO_MAKER}` : ""}` });
    }
    if (method === "POST" && b === "talent-exam-idea") {
      const { slug, make } = await body(req);
      const post = await talentExamIdea({ slug });
      const job = make && makerProvider() ? startJob("make-post", (log) => makePost(post.id, { log }), { postId: post.id }) : null;
      return send(res, 200, { post, job, message: job ? "Idea added; the Studio is making it into a draft." : `Idea added for ${post.date.slice(0, 10)}.${make ? ` ${NO_MAKER}` : ""}` });
    }
  }

  // 🎬 Phone studio, ✨ AI posters, 🎤 UGC, 🏪 ASO, SEO tools (serverStudio.mjs).
  if (await studioRoutes({ req, res, url, method, parts, send, body, receiveFile, startJob, jobs: jobs.value })) return;

  if (await adsRoutes({ req, res, url, method, parts, send, body, receiveFile, startJob, jobs: jobs.value })) return;

  // 📰 Content, 🏆 Challenges, important days, ✨ Plan this day, YouTube privacy (serverContent.mjs).
  {
    let parsed;
    const handled = await contentRoutes({ method, parts, url, body: async () => (parsed ??= await body(req)), send: (code, x) => send(res, code, x), startJob, jobs: jobs.value });
    if (handled !== false) return handled;
  }
  if (method === "GET" && a === "reminders") {
    // The tab badges: major important days without a banner plan (14 days ahead).
    const u = await upcomingDays().catch(() => ({ reminders: [] }));
    return send(res, 200, { days: u.reminders.length, reminders: u.reminders });
  }

  // Social media plan (Plan tab): the plan, the setup checklist, the profile kit.
  if (a === "plan") {
    if (method === "GET" && !b) return send(res, 200, await planStatus());
    if (method === "PUT" && b === "checklist") {
      const { id, done } = await body(req);
      return send(res, 200, await setChecklistItem(id, !!done));
    }
  }
  if (method === "POST" && a === "profile-kit") {
    return send(res, 202, startJob("profile-kit", async (log) => {
      log("Rendering the profile picture and covers…");
      const r = await makeProfileKit();
      log(`Done: ${r.files.length} files in ${r.dir}`);
      return r;
    }));
  }
  if (method === "POST" && a === "plan-week") {
    const { start, langs } = await body(req);
    return send(res, 200, await planWeek({ start, langs }));
  }
  if (method === "POST" && a === "make-week") {
    const { start, langs } = await body(req);
    const running = [...jobs.value.values()].find((j) => j.kind === "make-week" && j.status === "running");
    if (running) return send(res, 409, { error: "This week's posts are already being made.", code: "make_week_running", job: running.id });
    if (!makerProvider()) return send(res, 400, { error: NO_MAKER, code: "no_maker" });
    return send(res, 202, startJob("make-week", (log) => makeWeek({ start, langs, log })));
  }
  if (method === "GET" && a === "assets" && b === "share") return send(res, 200, await assetShare(url.searchParams.get("id") || ""));
  if (method === "GET" && a === "assets") {
    const q = Object.fromEntries(url.searchParams);
    return send(res, 200, await listAssets({ source: q.source || undefined, device: q.device || undefined, latestOnly: q.all !== "1", limit: Number(q.limit || 300) }));
  }
  if (method === "POST" && a === "capture") {
    const opts = await body(req);
    if (b === "web" || b === "app") {
      // Already running (here, or started by Claude / the CLI): don't start another.
      if ((await captureStatus())[b]) {
        const job = [...jobs.value.values()].reverse().find((j) => j.kind === `capture-${b}` && j.status === "running");
        return send(res, 409, { error: `A ${b} capture is already running.`, code: "capture_running", job: job?.id || null });
      }
      const run = b === "web" ? captureWeb : captureApp;
      return send(res, 202, startJob(`capture-${b}`, (log) => run({ ...opts, onLine: log })));
    }
  }
  if (method === "GET" && a === "jobs") {
    if (b) return jobs.value.has(b) ? send(res, 200, jobs.value.get(b)) : send(res, 404, { error: "no such job" });
    return send(res, 200, [...jobs.value.values()].slice(-20).reverse());
  }
  return send(res, 404, { error: "unknown endpoint" });
}

export async function startServer({ port = bootstrap.port, log = console.log } = {}) {
  const remoteHosts = bootstrap.allowedHosts.filter((h) => !LOCAL_HOSTS.includes(h));
  if (remoteHosts.length && !bootstrap.password) {
    throw new Error(`STUDIO_ALLOWED_HOSTS lets ${remoteHosts.join(", ")} in, so set STUDIO_PASSWORD (a long random one) first.`);
  }
  await bootAll({ log });
  for (const id of appIds()) await runInApp(id, () => purgeOldEntries()).catch(() => {});
  const publicHost = new URL(bootstrap.publicUrl).hostname.toLowerCase();
  const hosts = new Set([...LOCAL_HOSTS, ...bootstrap.allowedHosts, ...(LOCAL_HOSTS.includes(publicHost) ? [] : bootstrap.password ? [publicHost] : [])]);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const host = (req.headers.host || "").replace(/:\d+$/, "").toLowerCase();
    if (!hosts.has(host)) return send(res, 403, { error: "host not allowed" });
    try {
      if (url.pathname === "/healthz") return send(res, 200, { ok: true });
      if (url.pathname === "/internal/idle") return isLoopback(req) ? send(res, 200, await idleReport()) : send(res, 404, { error: "not found" });
      if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
        const id = url.pathname.split("/")[2];
        if (!id || !hasApp(id)) return send(res, 404, { error: "Use /mcp/<app> (the address is in the app's Settings → Access)" });
        return await runInApp(id, () => handleMcp(req, res));
      }
      if (/^\/webhooks\/whatsapp(\/[a-z0-9-]+)?$/.test(url.pathname)) return await whatsappWebhook(req, res, url, log);
      if (url.pathname === "/api/login" && req.method === "POST") {
        const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress;
        if (tooManyAttempts(ip)) return send(res, 429, { error: "Too many tries. Wait 10 minutes." });
        const { password } = await body(req);
        if (!bootstrap.password || !safeEqual(password || "", bootstrap.password)) {
          attempts.get(ip).push(Date.now());
          return send(res, 401, { error: "Wrong password" });
        }
        markUse(req);
        res.setHeader("Set-Cookie", sessionCookie(req));
        return send(res, 200, { ok: true });
      }
      if (url.pathname === "/api/logout" && req.method === "POST") {
        res.setHeader("Set-Cookie", "studio_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
        return send(res, 200, { ok: true });
      }
      const open = ["/login.html", "/style.css", "/favicon.svg"].includes(url.pathname) || url.pathname.startsWith("/fonts/");
      if (!open && !signedIn(req)) {
        if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/library/")) return send(res, 401, { error: "sign in" });
        return redirect(res, "/login.html");
      }
      if (!open) markUse(req);
      if (url.pathname.startsWith("/oauth/")) return await handleOauth(req, res, url);
      if (url.pathname.startsWith("/api/")) {
        if (req.method !== "GET" && req.headers["x-studio"] !== "1") return send(res, 403, { error: "missing X-Studio header" });
        // The company's own pages (the apps, the overview) belong to no app.
        if (await companyRoutes({ req, res, url, method: req.method, send, body, rawBody })) return;
        if (await financeRoutes({ req, res, url, method: req.method, send, body, rawBody })) return;
        // Everything else is one app's, named by the page on every request. No default: a request
        // without it must fail rather than act on another app's posts or accounts.
        const id = String(req.headers["x-studio-app"] || url.searchParams.get("app") || "");
        if (!hasApp(id)) return send(res, 400, { error: "Choose an app first.", code: "no_app" });
        return await runInApp(id, async () => {
          await boot({ log });
          return api(req, res, url);
        });
      }
      if (url.pathname.startsWith("/library/")) {
        // /library/<app>/<file>
        const [id, ...rest] = decodeURIComponent(url.pathname.slice("/library/".length)).split("/");
        if (!hasApp(id)) return send(res, 404, { error: "not found" });
        return await runInApp(id, async () => {
          const rel = rest.join("/");
          if (!inside(paths.library, rel)) return send(res, 403, { error: "outside library" });
          return serveFile(req, res, await ensureLocal(rel).catch(() => path.join(paths.library, rel)));
        });
      }
      if (url.pathname.startsWith("/fonts/")) {
        const file = inside(shared.fonts, decodeURIComponent(url.pathname.slice("/fonts/".length)));
        return file ? serveFile(req, res, file) : send(res, 403, { error: "forbidden" });
      }
      const rel = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
      const file = inside(shared.web, rel);
      return file ? serveFile(req, res, file) : send(res, 403, { error: "forbidden" });
    } catch (err) {
      if (res.headersSent) return res.end();
      return send(res, /No post|not found|No one called/i.test(err.message) ? 404 : 400, { error: err.message });
    }
  });
  server.listen(port, bootstrap.bind, () =>
    log(`Dhil Tech Studio → ${bootstrap.publicUrl}${bootstrap.password ? " (login on)" : ""} · apps: ${appIds().join(", ")}`),
  );

  // Scheduler: every minute, publish approved posts whose time has come. The
  // setting is read each tick, so switching it in Settings takes effect at once.
  // Same tick: start the daily search check once its time has come (search.mjs).
  // One app after the other, each on its own: one app's error never stops another's posts.
  const tick = async () => {
    await loadApps();
    for (const id of appIds()) {
      await runInApp(id, async () => {
        await boot({ log });
        await appTick((l) => log(`[${brand.name}] ${l}`));
      }).catch((e) => log(`scheduler (${id}): ${e.message}`));
    }
    // Finance once a day, only while the Studio is on anyway: it never sets a wake-up.
    if (await financeDue()) syncFinance({ log: (l) => log(`💰 ${l}`) }).catch((e) => log(`💰 ${e.message}`));
  };
  const appTick = async (log) => {
    await refreshSettings();
    const searchAt = await nextScheduledRun().catch(() => null);
    if (searchAt && searchAt.getTime() <= Date.now() && !searchRunning()) {
      log("🔎 daily search check is due — running");
      startJob("search-check", (l) => runSearchCheck({ log: l, trigger: "schedule" }));
    }
    const reviewsAt = await nextReviewsSync().catch(() => null);
    if (reviewsAt && reviewsAt.getTime() <= Date.now() && !reviewsRunning()) {
      log("⭐ collecting Google Play reviews");
      startJob("play-reviews", (l) => syncReviews({ log: l }));
    }
    const commentsAt = await nextCommentsFetch().catch(() => null);
    if (commentsAt && commentsAt.getTime() <= Date.now() && !commentsRunning()) {
      log("🏆 reading challenge comments");
      startJob("challenge-comments", (l) => dailyComments({ log: l }));
    }
    const festivalsAt = await nextFestivalImport().catch(() => null);
    if (festivalsAt && festivalsAt.getTime() <= Date.now() && !festivalImportRunning()) {
      log("📥 importing festival dates from Google");
      startJob("festival-dates", (l) => autoImportFestivals({ log: l }));
    }
    const resultsAt = await nextResultsSync().catch(() => null);
    if (resultsAt && resultsAt.getTime() <= Date.now() && !resultsRunning()) {
      log("📈 reading post results");
      startJob("post-results", (l) => syncResults({ log: l }));
    }
    const asoAt = await nextAsoCheck().catch(() => null);
    if (asoAt && asoAt.getTime() <= Date.now() && !asoRunning()) {
      log("🏪 weekly App Store positions");
      startJob("aso-ranks", (l) => checkRanks({ log: l }));
    }
    const inboxAt = await nextCommentsCheck().catch(() => null);
    if (inboxAt && inboxAt.getTime() <= Date.now() && !commentsInboxRunning()) {
      log("💬 reading new comments");
      startJob("social-comments", (l) => syncComments({ log: l }));
    }
    if (!settings.autoPublish || publishing.value) return;
    publishing.value = true;
    try {
      for (const post of await duePosts()) {
        log(`⏰ ${post.id} "${post.title}" is due — publishing`);
        await publishPost(post.id, { log }).catch((e) => log(`  ✗ ${e.message}`));
      }
      // Approved blog posts, guides, digests and challenges go out at their planned time too.
      await publishDueContent({ log }).catch((e) => log(`  ✗ content: ${e.message}`));
    } finally {
      publishing.value = false;
    }
  };
  const timer = setInterval(() => tick().catch((e) => log(`scheduler: ${e.message}`)), 60_000);
  tick().catch(() => {});
  return { server, stop: () => (clearInterval(timer), server.close()) };
}
