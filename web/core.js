// Shared by the page's modules: which app we're on, requests, small helpers. No build step.
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const ICON = { instagram: "📸", facebook: "📘", youtube: "▶️", linkedin: "💼", x: "𝕏", whatsapp: "💬" };
export const PLATFORMS = Object.keys(ICON);

export function localStorageGet(k) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
export function localStorageSet(k, v) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private window */
  }
}

// The app this page works on. It's in the address (?app=…), so two browser tabs can hold two apps;
// the last one used is the default. Switching app loads the page again: nothing of the old app stays.
export const app = { id: "", name: "", features: [], app: {}, site: "", hashtag: "" };
export const has = (feature) => app.features.includes(feature);
export const lib = (id) => `/library/${encodeURIComponent(app.id)}/${id.split("/").map(encodeURIComponent).join("/")}`;
export const pageFor = (id, tab) => `/?app=${encodeURIComponent(id)}${tab ? `&tab=${encodeURIComponent(tab)}` : ""}`;

// Set while the 30-second auto-refresh runs: those requests don't count as use, so a
// forgotten open tab doesn't keep the on-demand AWS host awake.
export const net = { background: false };
const headers = (method) => ({ ...(app.id ? { "X-Studio-App": app.id } : {}), ...(method !== "GET" ? { "X-Studio": "1" } : {}), ...(net.background ? { "X-Studio-Background": "1" } : {}) });

async function answer(res, path) {
  if (res.status === 401 && path !== "/login") {
    location.href = "/login.html";
    throw new Error("Please sign in");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || res.statusText), { status: res.status, data: json });
  return json;
}
export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`/api${path}`, { method, headers: { "Content-Type": "application/json", ...headers(method) }, body: body ? JSON.stringify(body) : undefined });
  return answer(res, path);
}
/** Sends one file as the request body. */
export async function sendFile(path, file, type) {
  const res = await fetch(`/api${path}`, { method: "POST", headers: { ...headers("POST"), "X-Filename": encodeURIComponent(file.name || "file"), "Content-Type": type || file.type || "application/octet-stream" }, body: file });
  return answer(res, path);
}
/** A picture that needs the app header (the phone's live screen). */
export async function pictureUrl(path) {
  const res = await fetch(`/api${path}`, { headers: headers("GET") });
  if (!res.ok) await answer(res, path);
  return URL.createObjectURL(await res.blob());
}

export function toast(msg, ms = 3200) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), ms);
}

/** Runs a click handler with the button locked, and shows what went wrong. */
export async function press(btn, fn, label = "⏳ Working…") {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    return await fn();
  } catch (e) {
    toast(e.message, 9000);
    return undefined;
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}
/** Follows a job to its end, writing its log into `box`. Throws when it failed. */
export async function follow(job, box) {
  let j = job;
  if (box) box.hidden = false;
  while (j.status === "running") {
    if (box) {
      box.textContent = j.log?.join("\n") || "Starting…";
      box.scrollTop = box.scrollHeight;
    }
    await new Promise((r) => setTimeout(r, 1200));
    j = await api(`/jobs/${job.id}`);
  }
  if (box) box.textContent = (j.log || []).join("\n");
  if (j.status !== "done") throw new Error(j.error || "It didn't work.");
  if (box && !j.log?.length) box.hidden = true;
  return j.result;
}
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied ✓");
  } catch {
    prompt("Copy this:", text);
  }
}

// Filled by app.js: what the other modules need from it.
export const page = { openPost: null, openViewer: null, showTab: null };
