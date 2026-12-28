// 📱 Phone studio: an Android phone on USB (adb). Screenshots, recordings, a live view with taps, and
// saved flows, all kept in the app's library with source "phone". Only the Studio's own files are ever
// deleted from the phone (studio-rec-*), and only the Studio's own screenrecord is ever stopped.
// Works where adb runs (this computer). An iPhone has no USB capture API here: record its screen on
// the phone and upload the file (importClip).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { brand } from "./brand.mjs";
import { paths, relLibrary, settings } from "./config.mjs";
import { col } from "./db.mjs";
import { addAsset } from "./library.mjs";

export const MAX_RECORD_SECONDS = 600;
const CHUNK_SECONDS = 170; // Android's screenrecord stops at 180
const REMOTE_DIR = "/sdcard/Download";
const SERIAL = /^[A-Za-z0-9._:-]{1,64}$/;
const PACKAGE = /^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── adb ──────────────────────────────────────────────────────────────────────
let adbCache;
export function findAdb() {
  if (adbCache && existsSync(adbCache)) return adbCache;
  const exe = process.platform === "win32" ? "adb.exe" : "adb";
  const places = [process.env.ADB_PATH];
  for (const root of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Android", "Sdk"), path.join(os.homedir(), "Library", "Android", "sdk"), path.join(os.homedir(), "Android", "Sdk")]) {
    if (root) places.push(path.join(root, "platform-tools", exe));
  }
  for (const dir of (process.env.PATH || "").split(path.delimiter)) if (dir) places.push(path.join(dir, exe));
  const winget = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages");
  if (winget && existsSync(winget)) for (const d of readdirSync(winget)) if (d.startsWith("Google.PlatformTools")) places.push(path.join(winget, d, "platform-tools", exe));
  adbCache = places.find((p) => p && existsSync(p)) || null;
  return adbCache;
}

export const ADB_HELP = "adb isn't installed on this computer. Windows: winget install Google.PlatformTools. Mac: brew install android-platform-tools. Then reload this page.";

/** Runs adb. Resolves {code, out (Buffer), err}; `run` can be replaced in tests. */
function realRun(args, { timeout = 20_000, input } = {}) {
  const adb = findAdb();
  if (!adb) return Promise.reject(new Error(ADB_HELP));
  return new Promise((resolve, reject) => {
    const p = spawn(adb, args, { windowsHide: true, stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });
    const out = [];
    let err = "";
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error("The phone didn't answer in time. Unlock it and check the cable."));
    }, timeout);
    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => (clearTimeout(timer), reject(e)));
    p.on("close", (code) => (clearTimeout(timer), resolve({ code, out: Buffer.concat(out), err })));
    if (input) p.stdin.end(input);
  });
}
let run = realRun;
export const useAdbForTests = (fn) => (run = fn || realRun);

function serialOk(serial) {
  if (!SERIAL.test(String(serial || ""))) throw new Error("Pick a phone first.");
  return serial;
}
async function adb(serial, args, opts) {
  const r = await run(["-s", serialOk(serial), ...args], opts);
  if (r.code !== 0) throw new Error(phoneError(r.err || r.out.toString()));
  return r.out;
}
const shell = async (serial, args, opts) => (await adb(serial, ["shell", ...args], opts)).toString("utf8");

function phoneError(text) {
  if (/unauthorized/i.test(text)) return "The phone is asking for permission: unlock it and tap Allow on “Allow USB debugging?”.";
  if (/not found|no devices|offline/i.test(text)) return "The phone isn't connected any more. Check the cable, then try again.";
  return `The phone said: ${String(text).trim().slice(0, 200) || "nothing"}`;
}

export function parseDevices(text) {
  return String(text).split(/\r?\n/).slice(1).map((l) => l.trim()).filter((l) => l && !l.startsWith("*")).map((l) => {
    const [serial, state, ...rest] = l.split(/\s+/);
    const kv = Object.fromEntries(rest.map((x) => x.split(":")).filter((x) => x.length === 2));
    return { serial, state, model: (kv.model || "").replaceAll("_", " ") };
  });
}

export async function phoneStatus() {
  const base = { adb: !!findAdb() || run !== realRun, help: "", devices: [], appId: settings.appId || brand.app.playId || "", recording: recordingState() };
  if (!base.adb) return { ...base, help: ADB_HELP };
  const r = await run(["devices", "-l"]);
  const devices = parseDevices(r.out.toString());
  for (const d of devices) {
    if (d.state === "device") Object.assign(d, await deviceInfo(d.serial).catch(() => ({})));
    else d.help = d.state === "unauthorized" ? "Unlock the phone and tap Allow on “Allow USB debugging?”." : "Unplug the cable and plug it in again.";
  }
  if (!devices.length) base.help = "No phone found. On the phone: Settings → About phone → tap Build number 7 times, then Settings → Developer options → USB debugging on. Plug in the cable and tap Allow.";
  return { ...base, devices };
}

async function deviceInfo(serial) {
  const [size, sdk, pkg] = await Promise.all([
    shell(serial, ["wm", "size"]),
    shell(serial, ["getprop", "ro.build.version.release"]),
    PACKAGE.test(settings.appId || "") ? shell(serial, ["pm", "list", "packages", settings.appId]) : "",
  ]);
  const m = /Override size: (\d+)x(\d+)/.exec(size) || /Physical size: (\d+)x(\d+)/.exec(size);
  return { width: Number(m?.[1]) || null, height: Number(m?.[2]) || null, android: sdk.trim(), appInstalled: String(pkg).split(/\r?\n/).some((l) => l.trim() === `package:${settings.appId}`) };
}

// ── Pictures ─────────────────────────────────────────────────────────────────
const isPng = (b) => b.length > 24 && b.readUInt32BE(0) === 0x89504e47;

export async function frame(serial) {
  const png = await adb(serial, ["exec-out", "screencap", "-p"], { timeout: 15_000 });
  if (!isPng(png)) throw new Error("The phone sent no picture. Unlock it and try again.");
  return png;
}

const clean = (s, fallback) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 80) || fallback;
const stamp = () => new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "phone";
const dirFor = () => {
  const dir = path.join(paths.captures, "phone", new Date().toISOString().slice(0, 10));
  mkdirSync(dir, { recursive: true });
  return dir;
};

export async function screenshot(serial, { title } = {}) {
  const png = await frame(serial);
  const name = clean(title, "Phone screenshot");
  const file = path.join(dirFor(), `${stamp()}-${slug(name)}.png`);
  writeFileSync(file, png);
  const doc = await addAsset(relLibrary(file), { source: "phone", device: png.readUInt32BE(16) > png.readUInt32BE(20) * 0.7 ? "tablet" : "phone", scene: slug(name), title: name, extra: { width: png.readUInt32BE(16), height: png.readUInt32BE(20) } });
  return { id: doc._id, title: doc.title };
}

// ── Touch ────────────────────────────────────────────────────────────────────
const KEYS = { back: 4, home: 3, recents: 187, enter: 66, delete: 67, wake: 224 };
const int = (v, max, what) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`${what} is outside the screen.`);
  return String(n);
};

/** `input text` goes through the phone's shell: quote it, and only plain characters are supported. */
export function textArg(text) {
  const t = String(text ?? "");
  if (!t || t.length > 200) throw new Error("Type 1 to 200 characters.");
  if (!/^[\x20-\x7e]+$/.test(t)) throw new Error("Android can only type plain English letters, digits and signs this way. Type anything else on the phone.");
  return `'${t.replaceAll("'", "'\\''").replaceAll(" ", "%s")}'`;
}

export async function act(serial, step) {
  const s = step || {};
  if (s.type === "tap") return void (await shell(serial, ["input", "tap", int(s.x, 10_000, "That point"), int(s.y, 10_000, "That point")]));
  if (s.type === "swipe") return void (await shell(serial, ["input", "swipe", int(s.x, 10_000, "That point"), int(s.y, 10_000, "That point"), int(s.x2, 10_000, "That point"), int(s.y2, 10_000, "That point"), int(s.ms ?? 300, 5000, "The swipe time")]));
  if (s.type === "text") return void (await shell(serial, ["input", "text", textArg(s.text)]));
  if (s.type === "key") {
    if (!KEYS[s.key]) throw new Error(`Keys: ${Object.keys(KEYS).join(", ")}`);
    return void (await shell(serial, ["input", "keyevent", String(KEYS[s.key])]));
  }
  if (s.type === "open") return openApp(serial, s.package);
  if (s.type === "wait") return void (await sleep(Math.min(30_000, Math.max(0, Number(s.ms) || 0))));
  throw new Error("Unknown phone action.");
}

export async function openApp(serial, pkg = settings.appId || brand.app.playId) {
  if (!PACKAGE.test(String(pkg || ""))) throw new Error("This app has no Android package yet (All apps → Edit).");
  const out = await shell(serial, ["monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"]);
  if (/No activities found|monkey aborted/i.test(out)) throw new Error(`${pkg} isn't installed on this phone.`);
}

/** A clean status bar (9:30, full battery, no notifications) while filming. Off puts the real one back. */
export async function cleanStatusBar(serial, on) {
  const demo = (...a) => shell(serial, ["am", "broadcast", "-a", "com.android.systemui.demo", ...a]);
  if (!on) return void (await demo("-e", "command", "exit"));
  await shell(serial, ["settings", "put", "global", "sysui_demo_allowed", "1"]);
  await demo("-e", "command", "enter");
  await demo("-e", "command", "clock", "-e", "hhmm", "0930");
  await demo("-e", "command", "battery", "-e", "level", "100", "-e", "plugged", "false");
  await demo("-e", "command", "network", "-e", "wifi", "show", "-e", "level", "4");
  await demo("-e", "command", "notifications", "-e", "visible", "false");
}

// ── Recording ────────────────────────────────────────────────────────────────
let rec = null; // one recording at a time on this computer: {serial, app, startedAt, seconds, stop}
export const recordingState = () => (rec ? { serial: rec.serial, app: rec.app, startedAt: rec.startedAt, seconds: rec.seconds, stopping: rec.stop } : null);

/** Asks the running recording to finish. The clip so far is kept. */
export async function stopRecording() {
  if (!rec) throw new Error("Nothing is being recorded.");
  rec.stop = true;
  await rec.interrupt?.();
  return recordingState();
}

/**
 * Records the screen for up to `seconds` and saves one MP4. Runs as a job (long). Android limits one
 * recording to 3 minutes, so longer ones are taken in parts and joined.
 */
export async function record(serial, { seconds = 20, title, steps = [], statusBar = true, open = false, log = () => {} } = {}) {
  serialOk(serial);
  if (rec) throw new Error("A recording is already running.");
  const want = Math.round(Number(seconds));
  if (!(want >= 2 && want <= MAX_RECORD_SECONDS)) throw new Error(`Record between 2 seconds and ${MAX_RECORD_SECONDS / 60} minutes.`);
  const id = randomBytes(4).toString("hex");
  rec = { serial, app: brand.id, startedAt: new Date().toISOString(), seconds: want, stop: false };
  const mine = rec;
  const remote = [];
  const local = [];
  mkdirSync(paths.tmp, { recursive: true });
  try {
    if (open) {
      await openApp(serial);
      await sleep(2500);
    }
    if (statusBar) await cleanStatusBar(serial, true).catch(() => log("  the clean status bar isn't supported on this phone"));
    log(`● recording for up to ${want} s`);
    const played = playSteps(serial, steps, mine, log);
    let left = want;
    for (let part = 0; left > 0 && !mine.stop; part += 1) {
      const file = `${REMOTE_DIR}/studio-rec-${id}-${part}.mp4`;
      remote.push(file);
      const t = Math.min(CHUNK_SECONDS, left);
      // The phone's own shell gives us screenrecord's process id, so stopping never touches another one.
      let pid = null;
      mine.interrupt = async () => {
        pid ||= (await shell(serial, ["cat", `${file}.pid`]).catch(() => "")).trim();
        if (/^\d+$/.test(pid)) await shell(serial, ["kill", "-2", pid]).catch(() => {});
      };
      const r = await run(["-s", serial, "shell", `echo $$ > ${file}.pid; exec screenrecord --time-limit ${t} --bit-rate 12000000 ${file}`], { timeout: (t + 25) * 1000 });
      await run(["-s", serial, "shell", "rm", "-f", `${file}.pid`]).catch(() => {});
      if (r.code !== 0 && !mine.stop) throw new Error(phoneError(r.err || r.out.toString()));
      left -= t;
    }
    mine.interrupt = null;
    mine.stop = true;
    await played;
    await sleep(800); // the phone finishes writing the file
    for (const [i, f] of remote.entries()) {
      const to = path.join(paths.tmp, `studio-rec-${id}-${i}.mp4`);
      await adb(serial, ["pull", f, to], { timeout: 180_000 });
      local.push(to);
    }
    log("  saving the clip…");
    return await saveClip(local, { title: clean(title, "Phone recording"), log });
  } finally {
    if (statusBar) await cleanStatusBar(serial, false).catch(() => {});
    for (const f of remote) await run(["-s", serial, "shell", "rm", "-f", f]).catch(() => {});
    for (const f of local) rmSync(f, { force: true });
    rec = null;
  }
}

async function playSteps(serial, steps, state, log) {
  for (const s of steps || []) {
    await sleep(Math.min(30_000, Math.max(0, Number(s.after) || 0)));
    if (state.stop) return;
    await act(serial, s).catch((e) => log(`  ✗ ${s.type}: ${e.message}`));
  }
}

/** Joins parts, evens the frame rate out (screenrecord's varies) and drops location and other metadata. */
async function saveClip(files, { title, device = "phone", source = "phone", keepAudio = false, log = () => {} }) {
  const { ffmpeg, probe } = await import("./video.mjs");
  const out = path.join(dirFor(), `${stamp()}-${slug(title)}.mp4`);
  const n = files.length;
  const inputs = files.flatMap((f) => ["-i", f]);
  const video = n > 1 ? ["-filter_complex", `${files.map((_, i) => `[${i}:v]`).join("")}concat=n=${n}:v=1:a=0[v]`, "-map", "[v]"] : ["-map", "0:v:0", ...(keepAudio ? ["-map", "0:a:0?"] : [])];
  // Phone cameras film in up to 4K: 1920 on the long side is all a reel needs.
  const scale = n > 1 ? [] : ["-vf", "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'"];
  await ffmpeg([...inputs, ...video, ...scale, "-map_metadata", "-1", "-map_chapters", "-1", "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", ...(keepAudio ? ["-c:a", "aac", "-b:a", "160k"] : ["-an"]), "-movflags", "+faststart", out]);
  const info = probe(out);
  if (!info.hasVideo || info.duration < 0.3) {
    rmSync(out, { force: true });
    throw new Error("The recording came out empty. Keep the screen on and unlocked while it records.");
  }
  const doc = await addAsset(relLibrary(out), { source, device, scene: slug(title), title, extra: { seconds: Number(info.duration.toFixed(2)), hasAudio: info.hasAudio } });
  log(`  ✓ ${title}: ${info.duration.toFixed(1)} s`);
  return { id: doc._id, title: doc.title, seconds: Number(info.duration.toFixed(2)), hasAudio: info.hasAudio };
}

/** A video you filmed or an iPhone screen recording. `kind`: "screen" | "camera". */
export async function importClip(file, { title, kind = "camera", log } = {}) {
  const { probe } = await import("./video.mjs");
  let info;
  try {
    info = probe(file);
  } catch {
    throw new Error("That file isn't a video the Studio can read (MP4, MOV or WebM).");
  }
  if (!info.hasVideo) throw new Error("That file has no picture in it.");
  if (info.duration > 600) throw new Error("Keep clips under 10 minutes.");
  return saveClip([file], { title: clean(title, kind === "screen" ? "Screen recording" : "Camera clip"), device: kind === "screen" ? "phone" : "none", source: kind === "screen" ? "phone" : "camera", keepAudio: true, log });
}

/** Photos and videos already on the phone's camera roll, newest first (names only). */
export async function cameraRoll(serial, { limit = 30 } = {}) {
  const out = await shell(serial, ["ls", "-t", "/sdcard/DCIM/Camera"]).catch(() => "");
  return out.split(/\r?\n/).map((s) => s.trim()).filter((n) => /^[\w .()-]+\.(mp4|mov)$/i.test(n)).slice(0, limit);
}

export async function importFromPhone(serial, name, { title, log } = {}) {
  if (!/^[\w .()-]+\.(mp4|mov)$/i.test(String(name || ""))) throw new Error("Pick a video from the list.");
  mkdirSync(paths.tmp, { recursive: true });
  const to = path.join(paths.tmp, `studio-cam-${randomBytes(4).toString("hex")}${path.extname(name)}`);
  try {
    await adb(serial, ["pull", `/sdcard/DCIM/Camera/${name}`, to], { timeout: 600_000 });
    return await importClip(to, { title: title || name.replace(/\.\w+$/, ""), kind: "camera", log });
  } finally {
    rmSync(to, { force: true });
  }
}

// ── Saved flows: steps recorded once, replayed while filming ─────────────────
const STEP_TYPES = ["tap", "swipe", "text", "key", "open", "wait"];
export function cleanSteps(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 100) throw new Error("A flow has 1 to 100 steps.");
  return steps.map((s) => {
    if (!STEP_TYPES.includes(s?.type)) throw new Error("Unknown step in the flow.");
    const o = { type: s.type, after: Math.min(30_000, Math.max(0, Math.round(Number(s.after) || 0))) };
    for (const k of ["x", "y", "x2", "y2", "ms"]) if (s[k] !== undefined) o[k] = Math.round(Number(s[k])) || 0;
    if (s.type === "text") textArg((o.text = String(s.text)));
    if (s.type === "key") o.key = String(s.key);
    if (s.type === "open" && s.package) o.package = String(s.package);
    return o;
  });
}
export const listFlows = async () => (await (await col("phone_flows")).find({}).sort({ name: 1 }).toArray()).map((d) => ({ id: d._id, name: d.name, steps: d.steps, width: d.width, height: d.height }));
export async function saveFlow({ name, steps, width, height }) {
  const n = clean(name, "");
  if (!n) throw new Error("Give the flow a name.");
  await (await col("phone_flows")).replaceOne({ _id: slug(n) }, { _id: slug(n), name: n, steps: cleanSteps(steps), width: Number(width) || null, height: Number(height) || null, updatedAt: new Date() }, { upsert: true });
  return listFlows();
}
export async function deleteFlow(id) {
  await (await col("phone_flows")).deleteOne({ _id: String(id) });
  return listFlows();
}
/** Touch points were saved for one screen size; another phone gets them scaled. */
export function scaleSteps(flow, { width, height }) {
  const kx = flow.width && width ? width / flow.width : 1;
  const ky = flow.height && height ? height / flow.height : 1;
  return flow.steps.map((s) => ({ ...s, ...(s.x !== undefined ? { x: Math.round(s.x * kx), y: Math.round(s.y * ky) } : {}), ...(s.x2 !== undefined ? { x2: Math.round(s.x2 * kx), y2: Math.round(s.y2 * ky) } : {}) }));
}

// ── A promo reel from a clip ─────────────────────────────────────────────────
/** Hook, the clip in a phone frame with captions, end card. `points` split the clip evenly. */
export function promoStoryboard({ clip, seconds, hook, points = [], cta, format = "9:16", music, mood }) {
  const said = points.map((p) => String(p || "").trim()).filter(Boolean).slice(0, 5);
  if (!String(hook || "").trim()) throw new Error("Write the first line people see (the hook).");
  const use = Math.min(Number(seconds) || 15, 60);
  const n = Math.max(1, said.length);
  const each = Math.max(1.5, use / n);
  return {
    format,
    lang: "en",
    ...(mood ? { mood } : {}),
    ...(music ? { music } : {}),
    scenes: [
      { type: "title", headline: String(hook).trim(), duration: 2 },
      ...Array.from({ length: n }, (_, i) => ({ type: "clip", asset: clip, frame: "phone", fullBleed: false, clipStart: Number((i * (use / n)).toFixed(2)), duration: Number(each.toFixed(2)), useAudio: false, ...(said[i] ? { caption: said[i] } : {}) })),
      { type: "endcard", duration: 3, ...(cta ? { cta: String(cta).trim() } : {}) },
    ],
  };
}
