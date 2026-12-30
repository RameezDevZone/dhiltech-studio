#!/usr/bin/env node
// SkillStar media kit: captures real screenshots (and walkthrough videos) of the web
// app as the demo family, for promo videos, ads and store art. See README.md.
//
//   node capture.mjs                       every scene, every device
//   node capture.mjs --only home,child-mock-test --devices phone
//   node capture.mjs --video               walkthrough videos instead of stills
//   node capture.mjs --base-url http://localhost:5173
//
// Read-only by design: it signs in, reads, and signs out again. It never submits a
// test, spends credits or buys anything. (Opening Baba's parent chat starts a free
// session the first time; see scenes.config.mjs.)

import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { chromium, devices as pwDevices } from "playwright";

import { devices, flows, scenes, videoDevices } from "./scenes.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(here, ".env"));
} catch {
  // No .env: settings come from the shell.
}

const { values: args } = parseArgs({
  options: {
    "base-url": { type: "string" },
    "api-url": { type: "string" },
    only: { type: "string" },
    devices: { type: "string" },
    video: { type: "boolean", default: false },
    out: { type: "string" },
    headed: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (args.help) {
  console.log(`Usage: node capture.mjs [--only a,b] [--devices desktop,tablet,phone] [--video]
                         [--base-url URL] [--api-url URL] [--out DIR] [--headed]
Env (or .env): SHOTS_BASE_URL, SHOTS_API_URL, SHOTS_EMAIL, SHOTS_PASSWORD`);
  process.exit(0);
}

const BASE = (args["base-url"] || process.env.SHOTS_BASE_URL || "https://skillstar.in").replace(/\/$/, "");
// The QA website (qa.skillstar.in) sits on the same CloudFront distribution as live, so
// its /api/v1 is the LIVE backend; QA's own API is /qa/api/v1 (CLAUDE.md §17). Default to
// it for a qa. host so a QA capture can never sign in to live by accident.
const DEFAULT_API = /^https?:\/\/qa\./.test(BASE) ? `${BASE}/qa/api/v1` : `${BASE}/api/v1`;
const API = (args["api-url"] || process.env.SHOTS_API_URL || DEFAULT_API).replace(/\/$/, "");
const EMAIL = process.env.SHOTS_EMAIL;
const PASSWORD = process.env.SHOTS_PASSWORD;
const ONLY = args.only ? new Set(args.only.split(",").map((s) => s.trim())) : null;
const DEVICE_NAMES = args.devices ? args.devices.split(",").map((s) => s.trim()) : Object.keys(devices);
const RUN = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const OUT = path.resolve(args.out || path.join(here, "out", RUN));
// "headless" in the user agent makes the backend skip page-view counting
// (usage_service._BOT_PATTERN), so captures never inflate Audience Insights.
const UA_SUFFIX = " SkillStarMediaKit/1 (headless capture)";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ── API (Node side, read-only) ────────────────────────────────────────────
async function login() {
  if (!EMAIL || !PASSWORD) {
    throw new Error("Set SHOTS_EMAIL and SHOTS_PASSWORD (the demo family's login) in tools/media-kit/.env");
  }
  const res = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login failed (${res.status}): ${await res.text()}`);
  return res.json(); // { accessToken, refreshToken }
}

async function logout(tokens) {
  if (!tokens?.refreshToken) return;
  await fetch(`${API}/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.accessToken}` },
    body: JSON.stringify({ refreshToken: tokens.refreshToken }),
  }).catch(() => {});
}

function apiClient(accessToken) {
  const cache = new Map();
  const get = async (p) => {
    if (cache.has(p)) return cache.get(p);
    const res = await fetch(`${API}${p}`, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
    const body = res.ok ? await res.json() : null;
    cache.set(p, body);
    return body;
  };
  return { get };
}

// Helpers the scene config uses to pick real pages to show. Memoised per learner.
function dataHelpers(api) {
  const memo = new Map();
  const once = (key, fn) => {
    if (!memo.has(key)) memo.set(key, fn());
    return memo.get(key);
  };
  const q = (learner) => (learner.child ? `?childId=${learner.child.id}` : "");

  const playableExam = (learner) =>
    once(`playable:${learner.key}`, async () => {
      // An exam for the learner's own class first, and its practice tests before past papers: an exam
      // open to every class (RMO) looked wrong in a reel about a Class 3 child.
      const rank = (e) => (e.classes?.length ? 0 : 2) + (/practice/i.test(e.category || "") ? 0 : 1);
      const exams = [...((await api.get(`/exams${q(learner)}`)) || [])].sort((a, b) => rank(a) - rank(b));
      for (const exam of exams.slice(0, 40)) {
        const rows = (await api.get(`/exams/${exam.id}/contents${q(learner)}`)) || [];
        const playable = rows.some((r) => r.type === "mocktest" && r.access !== "locked" && !r.draft);
        if (playable && exam.category) {
          const enc = encodeURIComponent;
          return { exam, path: `/exams/${enc(exam.examFamily)}/${enc(exam.category)}/${exam.id}` };
        }
      }
      return null;
    });

  return {
    playableExam,
    firstFamily: (learner) =>
      once(`family:${learner.key}`, async () => {
        const playable = await playableExam(learner);
        if (playable) return playable.exam.examFamily;
        const exams = (await api.get(`/exams${q(learner)}`)) || [];
        return exams.find((e) => e.examFamily)?.examFamily ?? null;
      }),
    publicFamilySlug: () =>
      once("publicSlug", async () => {
        const families = (await api.get("/public/exam-catalog")) || [];
        const good = families.find((f) => f.topicCount > 0 && f.mockTestCount > 0) ||
          families.find((f) => f.topicCount > 0 || f.mockTestCount > 0 || f.downloadCount > 0);
        return good?.slug ?? null;
      }),
  };
}

function learnerFor(as, children, userId) {
  if (as === "public") return { key: "public", child: null };
  if (as === "family") return { key: "family", child: null, userId };
  const index = as === "child" ? 0 : Number(as.split(":")[1]) - 1;
  const child = children[index];
  if (!child) return null;
  return { key: child.id, child, userId };
}

const resolve = async (value, ctx) => (typeof value === "function" ? value(ctx) : value);

// ── Browser side ──────────────────────────────────────────────────────────
// Puts the app's own persisted state in place (CLAUDE.md §7/§19/§20): the session
// (only if the page doesn't already hold a newer, rotated one), the active child or
// Family view, Baba's window, and list-page view state. Done on a same-origin page
// that doesn't boot the app, so the app then starts exactly in that state.
async function primeState(page, { tokens, learner, baba, view }) {
  await page.goto(`${BASE}/robots.txt`);
  await page.evaluate(
    ({ tokens, learner, baba, view }) => {
      sessionStorage.clear();
      if (tokens) {
        const current = JSON.parse(localStorage.getItem("skillstar-auth") || "null");
        // The app rotates the refresh token on its own; re-using the old one would
        // trip reuse detection and revoke the session.
        if (!current?.state?.accessToken) {
          localStorage.setItem(
            "skillstar-auth",
            JSON.stringify({ state: { user: null, ...tokens }, version: 0 }),
          );
        }
        localStorage.setItem(
          "skillstar-active-child",
          JSON.stringify({
            state: { activeChildId: learner.child?.id ?? null, activeChild: learner.child ?? null, browseClass: "" },
            version: 0,
          }),
        );
      } else {
        localStorage.removeItem("skillstar-auth");
        localStorage.removeItem("skillstar-active-child");
      }
      const learnerKey = learner.child?.id ?? "family";
      if (baba) {
        sessionStorage.setItem(
          "skillstar-baba-widget",
          JSON.stringify({
            state: { open: true, conversation: baba === "parent" ? { kind: "parent" } : null, learnerKey },
            version: 0,
          }),
        );
      }
      for (const [key, value] of Object.entries(view || {})) {
        sessionStorage.setItem(`skillstar:view:${key}`, JSON.stringify(value));
      }
    },
    { tokens, learner, baba, view },
  );
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  // Let Framer Motion entrances finish (cards spring in, the theme fades in).
  await pause(1500);
}

async function currentTokens(page) {
  return page
    .evaluate(() => JSON.parse(localStorage.getItem("skillstar-auth") || "null")?.state)
    .catch(() => null);
}

// A visible pointer for videos (Playwright's recordings don't show the mouse).
const POINTER_SCRIPT = `
  window.addEventListener("DOMContentLoaded", () => {
    const dot = document.createElement("div");
    dot.style.cssText = "position:fixed;z-index:2147483647;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:rgba(255,143,94,.55);border:3px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.25);pointer-events:none;left:-100px;top:-100px;transition:transform .15s";
    document.body.appendChild(dot);
    addEventListener("mousemove", (e) => { dot.style.left = e.clientX + "px"; dot.style.top = e.clientY + "px"; }, true);
    addEventListener("mousedown", () => (dot.style.transform = "scale(.7)"), true);
    addEventListener("mouseup", () => (dot.style.transform = "scale(1)"), true);
  });
`;

// QA builds show a "QA server" pill on every screen (components/ServerBadge.jsx). It
// mustn't appear in promo pictures, so captures hide it (it carries data-server-badge;
// older builds are matched by role + text).
const HIDE_BADGE_SCRIPT = `
(() => {
  const hide = () => {
    for (const el of document.querySelectorAll("[data-server-badge], [role=status]")) {
      if (el.hasAttribute("data-server-badge") || /^\\s*QA server\\s*$/i.test(el.textContent || "")) el.style.display = "none";
    }
  };
  new MutationObserver(hide).observe(document, { childList: true, subtree: true });
  document.addEventListener("DOMContentLoaded", hide);
})();
`;

function contextOptions(spec, extra = {}) {
  const base = spec.isMobile ? pwDevices["Pixel 7"].userAgent : pwDevices["Desktop Chrome"].userAgent;
  return { ...spec, userAgent: base + UA_SUFFIX, locale: "en-IN", timezoneId: "Asia/Kolkata", ...extra };
}

// ── Stills ────────────────────────────────────────────────────────────────
async function captureStills(browser, plan, manifest) {
  for (const deviceName of DEVICE_NAMES) {
    const spec = devices[deviceName];
    if (!spec) throw new Error(`Unknown device "${deviceName}" (have: ${Object.keys(devices).join(", ")})`);
    const forDevice = plan.filter((s) => !s.devices || s.devices.includes(deviceName));
    if (!forDevice.length) continue;
    await mkdir(path.join(OUT, deviceName), { recursive: true });

    // Signed-out scenes and signed-in scenes use separate windows, and each device
    // signs in on its own, so no two windows ever share (and rotate) one session.
    for (const signedIn of [false, true]) {
      const group = forDevice.filter((s) => (s.as !== "public") === signedIn);
      if (!group.length) continue;
      const tokens = signedIn ? await login() : null;
      const context = await browser.newContext(contextOptions(spec));
      await context.addInitScript(HIDE_BADGE_SCRIPT);
      const page = await context.newPage();
      try {
        for (const scene of group) {
          const file = path.join(deviceName, `${scene.name}.png`);
          try {
            await primeState(page, { tokens, learner: scene.learner, baba: scene.baba, view: scene.view });
            await page.goto(`${BASE}${scene.path}`);
            await settle(page);
            if (scene.steps) {
              await scene.steps({ page, pause, tap: (sel) => tapOn(page, sel) });
              await settle(page);
            }
            await page.screenshot({ path: path.join(OUT, file), fullPage: !!scene.fullPage });
            manifest.push(entry(scene, deviceName, file));
            console.log(`  ✓ ${file}`);
          } catch (err) {
            console.log(`  ✗ ${file}: ${err.message.split("\n")[0]}`);
          }
        }
      } finally {
        if (signedIn) await logout((await currentTokens(page)) || tokens);
        await context.close();
      }
    }
  }
}

function entry(scene, device, file) {
  const { width, height } = (devices[device] || videoDevices[device]).viewport;
  return {
    file: file.split(path.sep).join("/"),
    scene: scene.name,
    device,
    size: `${width}x${height}`,
    as: scene.as,
    path: scene.path,
    title: scene.title,
    caption: scene.caption ?? "",
  };
}

async function tapOn(page, selector) {
  const locator =
    typeof selector === "string" ? page.locator(selector).first() : page.getByRole(selector.role, { name: selector.name }).first();
  const box = await locator.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
  await pause(250);
  await locator.click();
}

// ── Videos ────────────────────────────────────────────────────────────────
async function captureVideos(browser, plan, manifest, helpers, children, userId) {
  const dir = path.join(OUT, "video");
  await mkdir(dir, { recursive: true });
  for (const flow of plan) {
    const spec = videoDevices[flow.device] || devices[flow.device];
    const learner = learnerFor(flow.as, children, userId);
    if (!learner) {
      console.log(`  – ${flow.name}: skipped (no ${flow.as} in the demo family)`);
      continue;
    }
    const tokens = flow.as === "public" ? null : await login();
    const context = await browser.newContext(
      contextOptions(spec, { recordVideo: { dir, size: spec.viewport } }),
    );
    await context.addInitScript(POINTER_SCRIPT);
    await context.addInitScript(HIDE_BADGE_SCRIPT);
    const page = await context.newPage();
    // Prime state on a throwaway page so the recording starts on the app itself.
    const prep = await context.newPage();
    await primeState(prep, { tokens, learner });
    const prepVideo = prep.video();
    await prep.close();
    await prepVideo?.delete().catch(() => {});
    try {
      await flow.run({
        page,
        pause,
        data: helpers,
        learner,
        go: async (p) => {
          await page.goto(`${BASE}${p}`);
          await settle(page);
        },
        tap: (sel) => tapOn(page, sel),
        scroll: async (px) => {
          for (let i = 0; i < 20; i += 1) {
            await page.mouse.wheel(0, px / 20);
            await pause(40);
          }
        },
      });
    } catch (err) {
      console.log(`  ✗ ${flow.name}: ${err.message.split("\n")[0]}`);
    } finally {
      if (tokens) await logout((await currentTokens(page)) || tokens);
      const video = page.video();
      await context.close();
      if (video) {
        const file = path.join("video", `${flow.name}.webm`);
        await rename(await video.path(), path.join(OUT, file));
        manifest.push(entry({ ...flow, path: "(walkthrough)", caption: "" }, flow.device, file));
        console.log(`  ✓ ${file}`);
      }
    }
  }
}

// ── Brief for AI apps ─────────────────────────────────────────────────────
function shotsMarkdown(manifest) {
  const lines = [
    "# SkillStar screenshots",
    "",
    `Captured ${new Date().toISOString().slice(0, 10)} from ${BASE} as a demo family (fictional children).`,
    "",
    "SkillStar is a learning app for children aged about 4 to 16 preparing for competitive exams",
    "(Olympiads, MSAT, scholarship exams) through play: mock tests that are auto-marked, previous-year",
    "papers, a syllabus checklist, XP, badges and streaks, and Baba, an AI tutor that teaches one topic",
    "at a time. Parents use a Family view to see every class, buy content with credits and track",
    "progress. Web app at skillstar.in, plus Android and iOS apps.",
    "",
    "Rules for anything written from these: target parents, not children; no urgency or",
    "pressure wording; don't claim results or rankings; exam names belong to their organisers",
    "and SkillStar is not affiliated with them.",
    "",
    "| File | Device | Viewer | Screen | Suggested caption |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const m of manifest) {
    const viewer = { public: "Signed out", family: "Parent", child: "Child" }[m.as.split(":")[0]] ?? m.as;
    lines.push(`| ${m.file} | ${m.device} ${m.size} | ${viewer} | ${m.title} | ${m.caption} |`);
  }
  return lines.join("\n") + "\n";
}

// ── Main ──────────────────────────────────────────────────────────────────
async function main() {
  console.log(`SkillStar media kit → ${BASE} (API ${API})\nOutput: ${OUT}\n`);
  await mkdir(OUT, { recursive: true });

  // One short sign-in to look up the demo family and pick real pages to show.
  const needsLogin = (args.video ? flows : scenes).some((s) => s.as !== "public" && (!ONLY || ONLY.has(s.name)));
  const tokens = needsLogin ? await login() : null;
  const api = apiClient(tokens?.accessToken);
  const helpers = dataHelpers(api);
  const me = tokens ? await api.get("/auth/me") : null;
  const children = tokens ? (await api.get("/children")) || [] : [];
  if (me && me.role !== "parent") {
    console.log(`⚠ ${EMAIL} is a ${me.role} account. Use the demo family (a parent), so no admin UI shows.\n`);
  }

  const manifest = [];
  const browser = await chromium.launch({ headless: !args.headed });
  try {
    if (args.video) {
      const plan = flows.filter((f) => !ONLY || ONLY.has(f.name));
      await logout(tokens);
      await captureVideos(browser, plan, manifest, helpers, children, me?.id);
    } else {
      const plan = [];
      for (const scene of scenes) {
        if (ONLY && !ONLY.has(scene.name)) continue;
        const learner = learnerFor(scene.as, children, me?.id);
        if (!learner) {
          console.log(`  – ${scene.name}: skipped (no ${scene.as} in the demo family)`);
          continue;
        }
        const ctx = { data: helpers, learner };
        const scenePath = await resolve(scene.path, ctx);
        if (!scenePath) {
          console.log(`  – ${scene.name}: skipped (nothing suitable to show for ${scene.as})`);
          continue;
        }
        plan.push({ ...scene, learner, path: scenePath, view: await resolve(scene.view, ctx) });
      }
      await logout(tokens);
      await captureStills(browser, plan, manifest);
    }
  } finally {
    await browser.close();
  }

  await writeFile(path.join(OUT, "manifest.json"), JSON.stringify({ base: BASE, captured: RUN, shots: manifest }, null, 2));
  await writeFile(path.join(OUT, "SHOTS.md"), shotsMarkdown(manifest));
  console.log(`\nDone: ${manifest.length} file(s). Brief for AI apps: ${path.join(OUT, "SHOTS.md")}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
