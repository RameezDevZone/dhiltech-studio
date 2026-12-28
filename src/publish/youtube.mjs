// YouTube Shorts / videos through the YouTube Data API (resumable upload).
// Connect: Settings → YouTube → Connect (a normal Google sign-in that comes back to
// <public url>/oauth/youtube/callback). Uploads use the "Upload as" setting (public).
// Until Google audits the API project, YouTube keeps uploads private anyway: the
// result's note says so, since the post still counts as posted.
import { readFileSync, statSync } from "node:fs";

import { settings } from "../config.mjs";
import { readTokens, saveTokens } from "../settingsStore.mjs";
import { perApp } from "../tenant.mjs";

// upload = post Shorts; force-ssl = read comments (challenges), reply to them and set a video public
// (owner's request 2026-11-14); yt-analytics.readonly = each Short's watch time, average view
// percentage and subscribers gained for 📈 Results (owner's request 2026-11-23). Connections made
// before a scope was added must reconnect (youtubeStatus says which).
export const AUDIT_FORM = "https://support.google.com/youtube/contact/yt_api_form";
const SCOPE_UPLOAD = "https://www.googleapis.com/auth/youtube.upload";
const SCOPE_MANAGE = "https://www.googleapis.com/auth/youtube.force-ssl";
const SCOPE_ANALYTICS = "https://www.googleapis.com/auth/yt-analytics.readonly";
const SCOPE = `${SCOPE_UPLOAD} ${SCOPE_MANAGE} ${SCOPE_ANALYTICS}`;
export const youtubeRedirectUri = () => `${settings.publicUrl}/oauth/youtube/callback`;

function clientOrThrow() {
  const { clientId, clientSecret } = settings.youtube;
  if (!clientId || !clientSecret) throw new Error("Save the YouTube OAuth client id and secret first (Settings → YouTube).");
  return { clientId, clientSecret };
}

export function youtubeAuthUrl({ state, challenge }) {
  const { clientId } = clientOrThrow();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: youtubeRedirectUri(),
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

export async function finishYouTube({ code, verifier }) {
  const { clientId, clientSecret } = clientOrThrow();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: youtubeRedirectUri(), grant_type: "authorization_code", code_verifier: verifier }),
  });
  const json = await res.json();
  if (!res.ok || !json.refresh_token) throw new Error(`Google sign-in failed: ${json.error_description || json.error || "no refresh token returned"}`);
  await saveTokens({ youtube: { refreshToken: json.refresh_token, scope: json.scope || "", connectedAt: new Date().toISOString() } });
  return { connected: true };
}

export async function accessToken() {
  const { clientId, clientSecret } = clientOrThrow();
  const t = (await readTokens()).youtube;
  if (!t?.refreshToken) throw new Error("YouTube isn't connected (Settings → YouTube → Connect).");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: t.refreshToken, grant_type: "refresh_token" }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`YouTube sign-in expired or was revoked (${json.error_description || json.error}). Connect it again in Settings.`);
  return json.access_token;
}

export async function youtubeStatus() {
  const t = (await readTokens()).youtube;
  if (!t?.refreshToken) return { connected: false };
  const comments = String(t.scope || "").includes(SCOPE_MANAGE);
  const analytics = String(t.scope || "").includes(SCOPE_ANALYTICS);
  const why = [comments ? "" : "read and reply to comments and make videos public", analytics ? "" : "read each Short's watch time for 📈 Results"].filter(Boolean).join(", and ");
  return { connected: true, since: t.connectedAt, privacy: settings.youtube.privacy, comments, analytics, ...(why ? { reconnect: `Reconnect YouTube (Settings → YouTube → Reconnect) so the Studio can ${why}.` } : {}), auditForm: AUDIT_FORM };
}

export async function uploadYouTube({ file, title, description, tags = [], aiPresenter = false, lang = "en" }) {
  const token = await accessToken();
  const size = statSync(file).size;
  const meta = {
    snippet: { title, description, tags, categoryId: "27", defaultLanguage: lang === "ml" ? "ml" : "en", defaultAudioLanguage: lang === "ml" ? "ml" : "en" },
    status: {
      privacyStatus: settings.youtube.privacy,
      // Made for PARENTS: our videos advertise to adults (DPDP / COPPA), never to children.
      selfDeclaredMadeForKids: false,
      // YouTube's "altered or synthetic content" disclosure for realistic AI people / voices.
      containsSyntheticMedia: !!aiPresenter,
    },
  };
  const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(size),
    },
    body: JSON.stringify(meta),
  });
  if (!init.ok) {
    const j = await init.json().catch(() => ({}));
    throw new Error(`YouTube refused the upload: ${j.error?.message || init.status}`);
  }
  const location = init.headers.get("location");
  const put = await fetch(location, { method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Length": String(size) }, body: readFileSync(file) });
  const video = await put.json().catch(() => ({}));
  if (!put.ok || !video.id) throw new Error(`YouTube upload failed: ${video.error?.message || put.status}`);
  const asked = settings.youtube.privacy;
  const privacy = video.status?.privacyStatus || asked;
  const note = privacy !== asked
    ? `YouTube made this ${privacy}, not ${asked}: the API project isn't audited yet. Make it ${asked} in YouTube Studio, and apply for Google's audit.`
    : undefined;
  return { id: video.id, url: `https://www.youtube.com/shorts/${video.id}`, privacy, ...(note ? { note } : {}) };
}

const ytApi = "https://www.googleapis.com/youtube/v3";

/** videos.update status.privacyStatus = public (keeps made-for-kids false). The owner's click only. */
export async function makeYouTubePublic(videoId) {
  const token = await accessToken();
  const get = await fetch(`${ytApi}/videos?part=status&id=${encodeURIComponent(videoId)}`, { headers: { Authorization: `Bearer ${token}` } });
  const cur = await get.json().catch(() => ({}));
  if (!get.ok) throw new Error(`YouTube: ${cur.error?.message || get.status}${get.status === 403 ? ". Reconnect YouTube (Settings → YouTube) to give the Studio the manage scope." : ""}`);
  const status = cur.items?.[0]?.status;
  if (!status) throw new Error("YouTube can't find that video (deleted?).");
  if (status.privacyStatus === "public") return { privacy: "public" };
  const res = await fetch(`${ytApi}/videos?part=status`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ id: videoId, status: { privacyStatus: "public", selfDeclaredMadeForKids: false, embeddable: status.embeddable ?? true, license: status.license || "youtube", publicStatsViewable: status.publicStatsViewable ?? true } }),
  });
  const j = await res.json().catch(() => ({}));
  const privacy = j.status?.privacyStatus || status.privacyStatus;
  if (!res.ok || privacy !== "public") {
    return { privacy, note: `YouTube kept this video ${privacy}${j.error?.message ? ` (${j.error.message})` : ""}: Google keeps API videos private until the Studio's Google Cloud project passes the YouTube API audit (${AUDIT_FORM}). Until then make it public by hand in YouTube Studio.` };
  }
  return { privacy };
}

// Our own channel id (to tell our replies from everyone else's), asked once per process.
const ownChannel = perApp(() => null);
async function myChannelId(token) {
  if (ownChannel.value) return ownChannel.value;
  const res = await fetch(`${ytApi}/channels?part=id&mine=true`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({}));
  ownChannel.value = j.items?.[0]?.id || null;
  return ownChannel.value;
}

/**
 * Top-level comments on one of our videos: {id, text, author, at, link, ours, repliedByUs}. Needs force-ssl.
 * `ours` = our own channel wrote it; `repliedByUs` = our channel already replied under it.
 */
export async function fetchYouTubeComments(videoId, { max = 1000 } = {}) {
  const token = await accessToken();
  const me = await myChannelId(token).catch(() => null);
  const outList = [];
  let pageToken = "";
  for (let i = 0; i < 20 && outList.length < max; i += 1) {
    const q = new URLSearchParams({ part: "snippet,replies", videoId, maxResults: "100", order: "time", textFormat: "plainText", ...(pageToken ? { pageToken } : {}) });
    const res = await fetch(`${ytApi}/commentThreads?${q}`, { headers: { Authorization: `Bearer ${token}` } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`YouTube comments: ${j.error?.message || res.status}${res.status === 403 ? ". Reconnect YouTube (Settings → YouTube) for the comments scope." : ""}`);
    for (const t of j.items || []) {
      const c = t.snippet?.topLevelComment;
      const sn = c?.snippet || {};
      const replies = t.replies?.comments || [];
      outList.push({
        id: c?.id || t.id,
        text: sn.textOriginal || sn.textDisplay || "",
        author: sn.authorDisplayName || "",
        at: sn.publishedAt || null,
        link: `https://www.youtube.com/watch?v=${videoId}&lc=${c?.id || t.id}`,
        ours: !!me && sn.authorChannelId?.value === me,
        repliedByUs: !!me && replies.some((r) => r.snippet?.authorChannelId?.value === me),
      });
    }
    pageToken = j.nextPageToken || "";
    if (!pageToken) break;
  }
  return outList;
}

/** The owner's reply under one comment (💬 Comments → Send only). */
export async function replyYouTubeComment(parentId, text) {
  const token = await accessToken();
  const res = await fetch(`${ytApi}/comments?part=snippet`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { parentId, textOriginal: text } }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`YouTube reply: ${j.error?.message || res.status}${res.status === 403 ? ". Reconnect YouTube (Settings → YouTube) for the comments scope." : ""}`);
  return { id: j.id };
}

// ── Results (📈) ─────────────────────────────────────────────────────────────
const isoSeconds = (d) => {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || "");
  return m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : null;
};

/** {views, likes, comments, durationSeconds} + with the Analytics scope avgWatchSeconds, avgViewPercent, subscribersGained, shares. */
export async function youtubeResults(videoId, { since } = {}) {
  const token = await accessToken();
  const res = await fetch(`${ytApi}/videos?part=statistics,contentDetails&id=${encodeURIComponent(videoId)}`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`YouTube: ${j.error?.message || res.status}`);
  const v = j.items?.[0];
  if (!v) throw new Error("YouTube can't find that video (deleted?).");
  const st = v.statistics || {};
  const out = { views: Number(st.viewCount || 0), likes: Number(st.likeCount || 0), comments: Number(st.commentCount || 0) };
  const duration = isoSeconds(v.contentDetails?.duration);
  if (duration != null) out.durationSeconds = duration;
  const t = (await readTokens()).youtube;
  if (!String(t?.scope || "").includes(SCOPE_ANALYTICS)) return out;
  const start = (since ? new Date(since) : new Date(Date.now() - 35 * 86400000)).toISOString().slice(0, 10);
  const end = new Date().toISOString().slice(0, 10);
  const q = new URLSearchParams({ ids: "channel==MINE", startDate: start, endDate: end, metrics: "views,averageViewDuration,averageViewPercentage,subscribersGained,shares", filters: `video==${videoId}` });
  const a = await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  const aj = await a.json().catch(() => ({}));
  const row = aj.rows?.[0];
  if (a.ok && row) {
    const cols = (aj.columnHeaders || []).map((h) => h.name);
    const val = (name) => row[cols.indexOf(name)];
    out.avgWatchSeconds = Number(val("averageViewDuration") || 0);
    out.avgViewPercent = Math.round(Number(val("averageViewPercentage") || 0));
    out.subscribersGained = Number(val("subscribersGained") || 0);
    out.shares = Number(val("shares") || 0);
  }
  return out;
}
