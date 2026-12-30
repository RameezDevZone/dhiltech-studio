// render_video: a storyboard (scenes + copy + real screens/clips + optional
// voice-over and music) → MP4 (H.264 + AAC, yuv420p: what every platform takes).
// Frames are posed with window.__seek(t) and screenshotted, then piped to ffmpeg.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { has, pick, VIDEO_FORMATS } from "./brand.mjs";
import { paths, relLibrary, shared } from "./config.mjs";
import { addAsset, resolveAsset } from "./library.mjs";
import { persist } from "./storage.mjs";
import { resolvePeople } from "./peopleRefs.mjs";
import { slugify } from "./poster.mjs";
import { openPage } from "./render.mjs";
import { STEP_LEAD, reelHtml, stepsOf } from "./templates/reel.mjs";
import { hasVoice, speakLine } from "./voice.mjs";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

export function probe(file) {
  const r = spawnSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffprobe failed on ${path.basename(file)}: ${r.stderr}`);
  const j = JSON.parse(r.stdout);
  return { duration: Number(j.format?.duration || 0), hasAudio: (j.streams || []).some((s) => s.codec_type === "audio"), hasVideo: (j.streams || []).some((s) => s.codec_type === "video") };
}

// `input` writes to ffmpeg's stdin. If it fails, the promise rejects with its error: uncaught it would
// stop the whole server, and swallowed it would leave a video that is cut short.
export function ffmpeg(args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: [input ? "pipe" : "ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    let inputError = null;
    p.on("close", (code) => (inputError ? reject(inputError) : code === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${err.slice(-800)}`))));
    if (!input) return;
    p.stdin.on("error", () => {}); // ffmpeg stopped early: its own message, on close, says why
    Promise.resolve()
      .then(() => input(p.stdin))
      .catch((e) => {
        inputError = e;
        p.kill();
      });
  });
}

// Chromium (Playwright's build has no H.264) plays WebM, so other clips are
// converted once and cached.
async function webmFor(abs) {
  if (/\.webm$/i.test(abs)) return abs;
  const st = statSync(abs);
  const key = createHash("sha1").update(`${abs}:${st.size}:${st.mtimeMs}`).digest("hex").slice(0, 16);
  const out = path.join(paths.cache, "clips", `${key}.webm`);
  if (!existsSync(out)) {
    mkdirSync(path.dirname(out), { recursive: true });
    await ffmpeg(["-i", abs, "-an", "-c:v", "libvpx", "-b:v", "6M", "-deadline", "realtime", "-cpu-used", "8", "-auto-alt-ref", "0", out]);
  }
  return out;
}

// Background music. Our own tracks (brand/music, composed by
// scripts/make-music.py, so no licence and nothing for Content ID to claim) play
// under every reel unless the storyboard picks another: music = "none" for
// silence, a track name ("bright", "warm", "curious", "playful") or an audio
// asset id from the library (licensed tracks only).
export const MUSIC_TRACKS = ["bright", "warm", "curious", "playful"];
const MOOD_MUSIC = { sunrise: "bright", jungle: "bright", cream: "warm", galaxy: "curious", ocean: "playful" };

async function musicFor(sb) {
  const pick = sb.music === undefined || sb.music === null || sb.music === "" ? MOOD_MUSIC[sb.mood] || (has("heritage") ? "warm" : "bright") : String(sb.music);
  if (pick === "none" || sb.music === false) return null;
  const name = pick.replace(/^brand:/, "");
  if (MUSIC_TRACKS.includes(name)) {
    const abs = path.join(shared.music, `${name}.m4a`);
    if (!existsSync(abs)) throw new Error(`Music track ${name} is missing (run scripts/make-music.py).`);
    return { abs, brand: true };
  }
  return resolveAsset(pick);
}

export const SCENE_TYPES = ["title", "text", "screen", "clip", "person", "hands", "board", "ugc", "endcard"];
const STEP_SECONDS = { hands: 2.2, board: 2 };

function defaultDuration(s) {
  if (s.type === "hands" || s.type === "board") return STEP_LEAD + stepsOf(s).length * STEP_SECONDS[s.type] + 0.6;
  return s.type === "endcard" ? 3 : s.type === "title" ? 2.5 : 3;
}

const sayOf = (x, lang) => (x && typeof x === "object" && x.say != null ? pick(x.say, lang === "both" ? "ml" : lang).trim() : "");

/**
 * Voiced reels (owner's request 2026-11-23): every scene's `say` (and every hands step's / board line's)
 * is voiced on its own, and that scene or step lasts at least as long as its line, so the voice
 * and the picture stay together. Sets `duration` and `_stepStarts` on the prepared scenes and
 * returns where each line plays ({abs, at}), or why there is no narration.
 * `speak(text, lang)` → {abs} and `measure(abs)` → seconds stand in for the voice provider in tests.
 */
export async function narrate(sb, { speak = speakLine, measure = (abs) => probe(abs).duration, voiceOn = hasVoice() } = {}) {
  const lang = sb.lang === "en" || !sb.lang ? "en" : "ml";
  const wanted = sb.scenes.some((s) => sayOf(s, sb.lang) || stepsOf(s).some((x) => sayOf(x, sb.lang)));
  if (!wanted) return { lines: [], skipped: null };
  if (sb.voiceover) return { lines: [], skipped: "The storyboard has its own voiceover, so the say lines aren't voiced." };
  if (!voiceOn) return { lines: [], skipped: "No voice provider (Settings → AI: voice): the reel was made without a voice-over." };
  const line = async (text) => {
    const r = await speak(text, lang);
    return { abs: r.abs, seconds: Number(measure(r.abs)) || 0 };
  };
  const placed = [];
  let t = 0;
  for (const s of sb.scenes) {
    const steps = stepsOf(s);
    if (steps.length) {
      const starts = [];
      let at = STEP_LEAD;
      for (const step of steps) {
        starts.push(at);
        const text = sayOf(step, sb.lang);
        const min = Number(step?.duration) || STEP_SECONDS[s.type];
        if (text) {
          const v = await line(text);
          placed.push({ abs: v.abs, at: t + at });
          at += Math.max(min, v.seconds + 0.35);
        } else at += min;
      }
      s._stepStarts = starts;
      s.duration = Math.max(Number(s.duration) || 0, at + 0.5);
    }
    const own = sayOf(s, sb.lang);
    if (own && !steps.length) {
      const v = await line(own);
      placed.push({ abs: v.abs, at: t + 0.3 });
      s.duration = Math.max(s.duration, 0.3 + v.seconds + 0.5);
    }
    t += s.duration;
  }
  return { lines: placed, skipped: null };
}

async function prepareStoryboard(sb) {
  if (!Array.isArray(sb.scenes) || !sb.scenes.length) throw new Error("A storyboard needs at least one scene.");
  const scenes = [];
  for (const raw of sb.scenes) {
    const s = { ...raw };
    if (!SCENE_TYPES.includes(s.type)) throw new Error(`Unknown scene type "${s.type}" (${SCENE_TYPES.join(", ")}).`);
    if (s.type === "hands" && !(Array.isArray(s.steps) && s.steps.length)) throw new Error("A hands scene needs steps, e.g. [{ down: [3], text: \"3 × 9 = 27\", say: \"...\" }].");
    if (s.type === "board" && !(Array.isArray(s.lines) && s.lines.length)) throw new Error("A board scene needs lines (one per step).");
    if (s.type === "person") {
      s._people = await resolvePeople(s.people || s.person);
      if (!s._people.length) throw new Error("A person scene needs people, e.g. [{ person: \"raba\", style: \"cartoon\" }].");
    }
    if (s.sticker) s._sticker = (await resolvePeople(s.sticker))[0];
    if (s.asset) {
      const a = await resolveAsset(s.asset);
      s._source = a;
      if (s.type === "clip" || s.type === "ugc") {
        if (!a.isVideo) throw new Error(`Clip scene needs a video asset, got ${a.id || a.title}`);
        const abs = a.abs || path.resolve(paths.library, a.id);
        const info = probe(abs);
        s._abs = abs;
        s._info = info;
        const webm = await webmFor(abs);
        s._asset = { ...a, url: pathToFileURL(webm).href, isVideo: true };
        const clipStart = Number(s.clipStart || 0);
        s.duration = Math.min(Number(s.duration || info.duration - clipStart), Math.max(0.5, info.duration - clipStart), 90);
      } else {
        s._asset = a;
      }
    }
    if (s.type === "ugc") {
      if (!s._asset) throw new Error("A ugc scene needs asset: the creator's video.");
      if (s.screen) {
        const sc = await resolveAsset(s.screen);
        s._screen = sc.isVideo ? { ...sc, url: pathToFileURL(await webmFor(sc.abs)).href, isVideo: true } : sc;
      }
    }
    if (s.type === "screen" && !s._asset) throw new Error("A screen scene needs an asset (a captured screenshot).");
    s.duration = Number(s.duration || defaultDuration(s));
    scenes.push(s);
  }
  // Every reel ends on the end card: it carries the sign-up line and both store badges.
  if (!scenes.some((s) => s.type === "endcard")) scenes.push({ type: "endcard", duration: 3 });
  return { ...sb, scenes };
}

// An AI often writes "9x16" or "reel": those mean 9:16, no reason to send the whole post back.
export function videoFormat(f) {
  const v = String(f || "9:16").trim().replace(/\s*[x×/]\s*/i, ":");
  if (VIDEO_FORMATS[v]) return v;
  return /^(reel|short|story|vertical|portrait)s?$/i.test(v) ? "9:16" : f;
}

// `voice` ({speak, measure, voiceOn}) stands in for the voice provider in tests (see narrate).
export async function renderVideo({ storyboard: asked, name, onProgress, voice: voiceOpts } = {}) {
  const storyboard = { ...asked, format: videoFormat(asked?.format) };
  const fmt = VIDEO_FORMATS[storyboard.format || "9:16"];
  if (!fmt) throw new Error(`Unknown video format ${storyboard.format}. Use ${Object.keys(VIDEO_FORMATS).join(", ")}.`);
  const fps = Math.min(60, Math.max(15, Number(storyboard.fps || 30)));
  const sb = await prepareStoryboard(storyboard);
  const narration = await narrate(sb, voiceOpts);

  // Voice-over decides the length: stretch the last scene so nothing is cut off.
  let voice = null;
  if (sb.voiceover) {
    const a = await resolveAsset(sb.voiceover);
    voice = { abs: a.abs, aiVoice: a.source === "tts", ...probe(a.abs) };
    const total = sb.scenes.reduce((s, x) => s + x.duration, 0);
    if (voice.duration + 0.6 > total) sb.scenes[sb.scenes.length - 1].duration += voice.duration + 0.6 - total;
  }
  const total = sb.scenes.reduce((s, x) => s + x.duration, 0);
  if (total > 180) throw new Error(`Video is ${total.toFixed(1)}s; keep reels and Shorts under 3 minutes (90s or less works best).`);

  const slug = slugify(name || sb.title || "reel");
  const dir = path.join(paths.renders, `${new Date().toISOString().slice(0, 10)}-${slug}`);
  mkdirSync(dir, { recursive: true });
  const lang = sb.lang || "en";
  const base = `reel-${(storyboard.format || "9:16").replace(":", "x")}-${lang}`;
  const silent = path.join(paths.tmp, `${slug}-${Date.now()}-silent.mp4`);
  const out = path.join(dir, `${base}.mp4`);
  mkdirSync(paths.tmp, { recursive: true });

  const { page, cleanup } = await openPage(reelHtml({ storyboard: sb, width: fmt.width, height: fmt.height }), fmt);
  const frames = Math.round(total * fps);
  try {
    await page.evaluate(async () => {
      await Promise.all(
        [...document.querySelectorAll("video")].map((v) => (v.readyState >= 1 ? null : new Promise((r) => { v.addEventListener("loadedmetadata", r, { once: true }); setTimeout(r, 5000); }))),
      );
    });
    await ffmpeg(
      ["-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-r", String(fps), "-movflags", "+faststart", silent],
      {
        input: async (stdin) => {
          try {
            for (let f = 0; f < frames; f += 1) {
              await page.evaluate((t) => window.__seek(t), f / fps);
              const buf = await page.screenshot({ type: "jpeg", quality: 92 });
              if (!stdin.write(buf)) await new Promise((r) => stdin.once("drain", r));
              if (onProgress && f % fps === 0) onProgress({ frame: f, frames });
            }
          } finally {
            stdin.end();
          }
        },
      },
    );
  } finally {
    await cleanup();
  }

  // Audio: the voice-over, music under it, and the sound of any clip scene that
  // has its own (an own-voice recording). Always a track, even if silent.
  const inputs = ["-i", silent];
  const filters = [];
  const mix = [];
  let n = 1;
  let t = 0;
  for (const s of sb.scenes) {
    if ((s.type === "clip" || s.type === "ugc") && s._info?.hasAudio && s.useAudio !== false) {
      inputs.push("-ss", String(Number(s.clipStart || 0)), "-t", String(s.duration), "-i", s._abs);
      const ms = Math.round(t * 1000);
      filters.push(`[${n}:a]aresample=48000,adelay=${ms}|${ms},volume=${Number(s.volume ?? 1)}[c${n}]`);
      mix.push(`[c${n}]`);
      n += 1;
    }
    t += s.duration;
  }
  for (const ln of narration.lines) {
    inputs.push("-i", ln.abs);
    const ms = Math.round(ln.at * 1000);
    filters.push(`[${n}:a]aresample=48000,adelay=${ms}|${ms},volume=1.0[n${n}]`);
    mix.push(`[n${n}]`);
    n += 1;
  }
  if (voice) {
    inputs.push("-i", voice.abs);
    filters.push(`[${n}:a]aresample=48000,volume=1.0[v${n}]`);
    mix.push(`[v${n}]`);
    n += 1;
  }
  const music = await musicFor(sb);
  if (music) {
    inputs.push("-stream_loop", "-1", "-i", music.abs);
    const vol = Number(sb.musicVolume ?? (voice || mix.length ? 0.16 : music.brand ? 0.85 : 0.6));
    filters.push(`[${n}:a]aresample=48000,volume=${vol},afade=t=in:d=0.8,afade=t=out:st=${Math.max(0, total - 1.5)}:d=1.5[m${n}]`);
    mix.push(`[m${n}]`);
    n += 1;
  }
  const audioArgs = [];
  if (mix.length) {
    filters.push(`${mix.join("")}amix=inputs=${mix.length}:duration=longest:normalize=0,apad[aout]`);
    audioArgs.push("-filter_complex", filters.join(";"), "-map", "0:v", "-map", "[aout]");
  } else {
    inputs.push("-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
    audioArgs.push("-map", "0:v", "-map", `${n}:a`);
  }
  await ffmpeg([...inputs, ...audioArgs, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", total.toFixed(3), "-movflags", "+faststart", out]);
  rmSync(silent, { force: true });

  // A poster frame for YouTube / the review page.
  const thumb = path.join(dir, `${base}-cover.jpg`);
  await ffmpeg(["-ss", Math.min(1.2, total / 2).toFixed(2), "-i", out, "-frames:v", "1", "-q:v", "3", thumb]).catch(() => {});

  const aiVoice = !!voice?.aiVoice || narration.lines.length > 0;
  await addAsset(relLibrary(out), { source: "render", scene: path.basename(dir), title: `${base}.mp4`, extra: { format: storyboard.format || "9:16", lang, seconds: Number(total.toFixed(2)), aiVoice, cover: existsSync(thumb) ? relLibrary(thumb) : null, spec: { storyboard, name: name || null } } });
  if (existsSync(thumb)) await persist(relLibrary(thumb));
  return { id: relLibrary(out), cover: existsSync(thumb) ? relLibrary(thumb) : null, seconds: Number(total.toFixed(2)), width: fmt.width, height: fmt.height, fps, lang, aiVoice, narration: { lines: narration.lines.length, ...(narration.skipped ? { skipped: narration.skipped } : {}) } };
}
