// Fresh real screens from QA. Web: tools/media-kit (Playwright). App: the Maestro
// flow in apps/<id>/maestro on a USB Android phone with the QA build
// installed (no emulator, no local build: CLAUDE.md §24).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { paths, relLibrary, settings } from "./config.mjs";
import { indexCaptureRun } from "./library.mjs";
import { col } from "./db.mjs";

// One capture of each kind at a time, across every process (review page, Claude's MCP
// server, CLI): a lock document in MongoDB. A lock older than 40 minutes belongs to a
// crashed run and is taken over.
const LOCK_MINUTES = 40;

async function withCaptureLock(kind, fn) {
  const locks = await col("locks");
  const id = `capture-${kind}`;
  const take = () => locks.insertOne({ _id: id, at: new Date(), until: new Date(Date.now() + LOCK_MINUTES * 60000) });
  try {
    await take();
  } catch (err) {
    if (err.code !== 11000) throw err;
    const stale = await locks.deleteOne({ _id: id, until: { $lt: new Date() } });
    if (!stale.deletedCount) throw Object.assign(new Error(`A ${kind} capture is already running. It will finish on its own; try again afterwards.`), { code: "capture_running" });
    await take();
  }
  try {
    return await fn();
  } finally {
    await locks.deleteOne({ _id: id });
  }
}

export async function captureStatus() {
  const locks = await col("locks");
  const now = new Date();
  const running = async (kind) => {
    const l = await locks.findOne({ _id: `capture-${kind}` });
    return l && l.until > now ? { since: l.at } : null;
  };
  return { web: await running("web"), app: await running("app") };
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

function run(cmd, args, { cwd, env, onLine } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, shell: process.platform === "win32" });
    let log = "";
    const take = (chunk) => {
      const s = chunk.toString();
      log += s;
      if (onLine) s.split("\n").filter(Boolean).forEach(onLine);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", (err) => resolve({ code: -1, log: log + `\n${err.message}` }));
    child.on("close", (code) => resolve({ code, log }));
  });
}

function requireLogin() {
  if (!settings.captureEmail || !settings.capturePassword) {
    throw new Error("Set the QA account email and password in Settings → Capture.");
  }
}

export async function captureWeb(opts = {}) {
  return withCaptureLock("web", () => runCaptureWeb(opts));
}

async function runCaptureWeb({ only, devices, video = false, onLine } = {}) {
  requireLogin();
  if (!existsSync(path.join(paths.mediaKit, "node_modules", "playwright"))) {
    throw new Error("tools/media-kit isn't installed (npm run setup, or use the Docker image).");
  }
  const out = path.join(paths.captures, `${stamp()}-web${video ? "-video" : ""}`);
  const args = ["capture.mjs", "--base-url", settings.captureBaseUrl, "--out", out];
  if (only?.length) args.push("--only", only.join(","));
  if (devices?.length) args.push("--devices", devices.join(","));
  if (video) args.push("--video");
  const res = await run(process.execPath, args, {
    cwd: paths.mediaKit,
    env: { SHOTS_EMAIL: settings.captureEmail, SHOTS_PASSWORD: settings.capturePassword, SHOTS_BASE_URL: settings.captureBaseUrl },
    onLine,
  });
  const manifestFile = path.join(out, "manifest.json");
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")) : { shots: [] };
  const skipped = res.log.split("\n").filter((l) => /✗|skipped/.test(l)).map((l) => l.trim());
  const indexed = existsSync(out) ? await indexCaptureRun(out) : 0;
  return { ok: res.code === 0 && manifest.shots.length > 0, run: relLibrary(out), shots: manifest.shots.length, indexed, skipped, logTail: res.log.split("\n").slice(-15).join("\n") };
}

export function appCaptureReady() {
  const maestro = spawnSync("maestro", ["--version"], { encoding: "utf8", shell: process.platform === "win32" });
  const adb = spawnSync("adb", ["devices"], { encoding: "utf8" });
  const devicesList = (adb.stdout || "").split("\n").slice(1).filter((l) => /\tdevice$/.test(l)).map((l) => l.split("\t")[0]);
  return {
    maestro: maestro.status === 0 ? maestro.stdout.trim() : null,
    adb: adb.status === 0,
    devices: devicesList,
  };
}

export async function captureApp(opts = {}) {
  return withCaptureLock("app", () => runCaptureApp(opts));
}

async function runCaptureApp({ device, onLine } = {}) {
  requireLogin();
  const ready = appCaptureReady();
  if (!ready.maestro) throw new Error("Maestro isn't installed (https://docs.maestro.dev/getting-started/installing-maestro).");
  if (!ready.devices.length) throw new Error("No Android phone found over USB. Plug it in with USB debugging on, then check `adb devices`.");

  // The checked-in flow targets the preview app; run a copy aimed at the build on the
  // phone (the QA build uses the store id). It sits next to the original so its
  // subflows resolve, and is removed afterwards.
  const maestroDir = paths.maestro;
  const flow = readFileSync(path.join(maestroDir, "screenshots.yaml"), "utf8").replace(/^appId:.*$/m, `appId: ${settings.appId}`);
  const tmpFlow = path.join(maestroDir, "_studio-screenshots.yaml");
  writeFileSync(tmpFlow, flow);

  const out = path.join(paths.captures, `${stamp()}-app`, "app");
  mkdirSync(out, { recursive: true });
  try {
    const args = ["test", ...(device ? ["--device", device] : []), tmpFlow];
    const res = await run("maestro", args, {
      cwd: out,
      env: { MAESTRO_DEMO_EMAIL: settings.captureEmail, MAESTRO_DEMO_PASSWORD: settings.capturePassword },
      onLine,
    });
    const indexed = await indexCaptureRun(out);
    return { ok: res.code === 0, run: relLibrary(path.dirname(out)), indexed, logTail: res.log.split("\n").slice(-20).join("\n") };
  } finally {
    rmSync(tmpFlow, { force: true });
  }
}
