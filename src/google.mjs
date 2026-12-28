// Google APIs with a service account key (Search Console), no SDK: a signed JWT is
// swapped for a one-hour access token. The key lives in Settings → Search, sealed.
import { createSign } from "node:crypto";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const tokens = new Map(); // `${client_email} ${scope}` -> { token, exp }

/** Parses a pasted service account key; a clear message instead of a JSON error. */
export function parseServiceAccount(text) {
  let key;
  try {
    key = JSON.parse(String(text || "").trim());
  } catch {
    throw new Error("The Google key isn't valid JSON: paste the whole service account key file.");
  }
  if (key.type !== "service_account" || !key.client_email || !key.private_key) {
    throw new Error("That JSON isn't a service account key (it needs type, client_email and private_key).");
  }
  return key;
}

const b64url = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

export async function accessToken(key, scope) {
  const cacheKey = `${key.client_email} ${scope}`;
  const hit = tokens.get(cacheKey);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url({ iss: key.client_email, scope, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`Google sign-in failed: ${body.error_description || body.error || res.status}`);
  tokens.set(cacheKey, { token: body.access_token, exp: Date.now() + (body.expires_in || 3600) * 1000 });
  return body.access_token;
}

/** JSON call to a Google API; errors carry Google's own message. */
export async function googleJson(url, { token, method = "GET", body } = {}) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  if (!res.ok) throw Object.assign(new Error(json.error?.message || `Google answered ${res.status}`), { status: res.status });
  return json;
}
