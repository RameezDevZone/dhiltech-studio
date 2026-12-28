// LinkedIn through the versioned REST API (Posts, Images, Videos).
// With LINKEDIN_ORG_ID: posts as the SkillStar company page (needs the Community
// Management API product on the developer app). Without it: posts as your own
// profile ("Share on LinkedIn" product, self-serve).
// Access tokens last 60 days; `studio doctor` warns before they run out.
import { readFileSync, statSync } from "node:fs";

import { settings } from "../config.mjs";
import { readTokens, saveTokens } from "../settingsStore.mjs";
import { brand } from "../brand.mjs";

const API = "https://api.linkedin.com/rest";

// LinkedIn keeps each monthly API version for at least a year; two months back is safe.
function apiVersion() {
  if (settings.linkedin.apiVersion) return settings.linkedin.apiVersion;
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - 2);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function headers(token, extra = {}) {
  return { Authorization: `Bearer ${token}`, "LinkedIn-Version": apiVersion(), "X-Restli-Protocol-Version": "2.0.0", "Content-Type": "application/json", ...extra };
}

async function li(path, token, { method = "GET", body } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: headers(token), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`LinkedIn: ${json.message || res.status}`);
  return { json, res };
}

export const linkedinRedirectUri = () => `${settings.publicUrl}/oauth/linkedin/callback`;

function clientOrThrow() {
  const { clientId, clientSecret } = settings.linkedin;
  if (!clientId || !clientSecret) throw new Error("Save the LinkedIn client id and secret first (Settings → LinkedIn).");
  return { clientId, clientSecret };
}

// Connect: Settings → LinkedIn → Connect, which comes back to <public url>/oauth/linkedin/callback.
export function linkedinAuthUrl({ state }) {
  const { clientId } = clientOrThrow();
  const scope = settings.linkedin.orgId ? "w_organization_social r_organization_social" : "openid profile w_member_social";
  const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
  url.search = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: linkedinRedirectUri(), state, scope }).toString();
  return url.toString();
}

export async function finishLinkedIn({ code }) {
  const { clientId, clientSecret } = clientOrThrow();
  const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: linkedinRedirectUri(), client_id: clientId, client_secret: clientSecret }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`LinkedIn sign-in failed: ${json.error_description || json.error}`);
  let author;
  if (settings.linkedin.orgId) author = `urn:li:organization:${settings.linkedin.orgId}`;
  else {
    const me = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${json.access_token}` } }).then((r) => r.json());
    if (!me.sub) throw new Error("Couldn't read your LinkedIn member id (needs the openid + profile scopes).");
    author = `urn:li:person:${me.sub}`;
  }
  const expiresAt = new Date(Date.now() + (json.expires_in || 0) * 1000).toISOString();
  await saveTokens({ linkedin: { accessToken: json.access_token, expiresAt, author, connectedAt: new Date().toISOString() } });
  return { connected: true, author, expiresAt };
}

async function creds() {
  const t = (await readTokens()).linkedin;
  if (!t?.accessToken) throw new Error("LinkedIn isn't connected (Settings → LinkedIn → Connect).");
  if (t.expiresAt && Date.parse(t.expiresAt) < Date.now()) throw new Error("The LinkedIn sign-in has expired (60 days). Connect it again in Settings.");
  return t;
}

export async function linkedinStatus() {
  const t = (await readTokens()).linkedin;
  if (!t?.accessToken) return { connected: false };
  const days = t.expiresAt ? Math.floor((Date.parse(t.expiresAt) - Date.now()) / 86400000) : null;
  return { connected: true, author: t.author, expiresInDays: days };
}

// Posts use LinkedIn's "little text" format: reserved characters are escaped and
// hashtags become {hashtag|\#|tag} so they link.
export function littleText(text) {
  const s = String(text);
  const esc = (part) => part.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
  let out = "";
  let last = 0;
  for (const m of s.matchAll(/#([\p{L}\p{M}\p{N}]+)/gu)) {
    out += esc(s.slice(last, m.index)) + `{hashtag|\\#|${m[1]}}`;
    last = m.index + m[0].length;
  }
  return out + esc(s.slice(last));
}

async function uploadImage(file, { accessToken, author }) {
  const { json } = await li("/images?action=initializeUpload", accessToken, { method: "POST", body: { initializeUploadRequest: { owner: author } } });
  const { uploadUrl, image } = json.value;
  const put = await fetch(uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${accessToken}` }, body: readFileSync(file) });
  if (!put.ok) throw new Error(`LinkedIn image upload failed (${put.status}).`);
  return image;
}

async function uploadVideo(file, { accessToken, author }) {
  const size = statSync(file).size;
  const { json } = await li("/videos?action=initializeUpload", accessToken, {
    method: "POST",
    body: { initializeUploadRequest: { owner: author, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false } },
  });
  const { video, uploadInstructions, uploadToken } = json.value;
  const bytes = readFileSync(file);
  const etags = [];
  for (const part of uploadInstructions) {
    const chunk = bytes.subarray(part.firstByte, part.lastByte + 1);
    const put = await fetch(part.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: chunk });
    if (!put.ok) throw new Error(`LinkedIn video upload failed (${put.status}).`);
    etags.push(put.headers.get("etag"));
  }
  await li("/videos?action=finalizeUpload", accessToken, { method: "POST", body: { finalizeUploadRequest: { video, uploadToken: uploadToken || "", uploadedPartIds: etags } } });
  for (let i = 0; i < 40; i += 1) {
    const { json: v } = await li(`/videos/${encodeURIComponent(video)}`, accessToken);
    if (v.status === "AVAILABLE") break;
    if (v.status === "PROCESSING_FAILED") throw new Error("LinkedIn couldn't process the video.");
    await new Promise((r) => setTimeout(r, 4000));
  }
  return video;
}

export async function postLinkedIn({ kind, files, caption, title }) {
  const c = await creds();
  let content;
  if (kind === "video") content = { media: { id: await uploadVideo(files[0], c), title: title || brand.name } };
  else if (files.length > 1) content = { multiImage: { images: await Promise.all(files.slice(0, 9).map(async (f) => ({ id: await uploadImage(f, c) }))) } };
  else content = { media: { id: await uploadImage(files[0], c) } };
  const { res } = await li("/posts", c.accessToken, {
    method: "POST",
    body: {
      author: c.author,
      commentary: littleText(caption),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      content,
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    },
  });
  const urn = res.headers.get("x-restli-id");
  return { id: urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : null };
}
