// make_voiceover: text → MP3 through the provider chosen in Settings → AI: voice
// (Google Cloud TTS, OpenAI, ElevenLabs). Generated voices are recorded as "tts"
// assets, so a reel using one says "voice-over is AI-generated" in its captions.
// Without a provider: record your own voice and drop it into library/inbox/.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { paths, relLibrary, settings } from "./config.mjs";
import { addAsset, resolveAsset } from "./library.mjs";
import { slugify } from "./poster.mjs";

async function google(text, lang, voice, speakingRate) {
  const { ttsApiKey, voiceEn, voiceMl } = settings.ai.google;
  if (!ttsApiKey) throw new Error("Add the Google Cloud TTS key in Settings → AI: voice.");
  const body = {
    input: /<speak>/.test(text) ? { ssml: text } : { text },
    voice: { languageCode: lang === "ml" ? "ml-IN" : "en-IN", name: voice || (lang === "ml" ? voiceMl : voiceEn) },
    audioConfig: { audioEncoding: "MP3", speakingRate, sampleRateHertz: 48000 },
  };
  const res = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": ttsApiKey },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google TTS: ${json.error?.message || res.status}`);
  return { audio: Buffer.from(json.audioContent, "base64"), voice: body.voice.name };
}

async function openai(text, lang, voice, speakingRate) {
  const { apiKey, ttsModel, ttsVoice } = settings.ai.openai;
  if (!apiKey) throw new Error("Add the OpenAI API key in Settings (AI: pictures holds it).");
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: ttsModel || "gpt-4o-mini-tts",
      voice: voice || ttsVoice || "alloy",
      input: text,
      response_format: "mp3",
      speed: speakingRate,
      ...(String(ttsModel).includes("gpt-4o") ? { instructions: lang === "ml" ? "Speak natural Kerala Malayalam, warm and friendly, like a parent talking to another parent." : "Warm, friendly Indian English, like a parent talking to another parent." } : {}),
    }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(`OpenAI TTS: ${j.error?.message || res.status}`);
  }
  return { audio: Buffer.from(await res.arrayBuffer()), voice: voice || ttsVoice };
}

async function elevenlabs(text, lang, voice) {
  const { apiKey, voiceId, model } = settings.ai.elevenlabs;
  if (!apiKey || !(voice || voiceId)) throw new Error("Add the ElevenLabs API key and voice id in Settings → AI: voice.");
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice || voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "xi-api-key": apiKey },
    body: JSON.stringify({ text, model_id: model || "eleven_multilingual_v2" }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(`ElevenLabs: ${j.detail?.message || j.detail || res.status}`);
  }
  return { audio: Buffer.from(await res.arrayBuffer()), voice: voice || voiceId };
}

export async function makeVoiceover({ text, lang = "en", voice, speakingRate = 1.0, name } = {}) {
  if (!text?.trim()) throw new Error("No text for the voice-over.");
  const provider = settings.ai.voiceProvider;
  const fn = { google, openai, elevenlabs }[provider];
  if (!fn) throw new Error("No voice provider is set up (Settings → AI: voice). Or record the voice-over yourself and put the file in library/inbox/.");
  const { audio, voice: used } = await fn(text, lang, voice, speakingRate);
  const dir = path.join(paths.inbox, "voiceovers");
  mkdirSync(dir, { recursive: true });
  const abs = path.join(dir, `${new Date().toISOString().slice(0, 10)}-${slugify(name || text.slice(0, 30))}-${lang}-${Date.now().toString(36)}.mp3`);
  writeFileSync(abs, audio);
  const rel = relLibrary(abs);
  await addAsset(rel, { source: "tts", title: `Voice-over (${provider}, ${lang})`, extra: { provider, voice: used, lang, text: text.slice(0, 500) } });
  return { id: rel, lang, provider, voice: used, aiVoice: true };
}

/** Is a voice provider set up (Settings → AI: voice)? */
export const hasVoice = () => ["google", "openai", "elevenlabs"].includes(settings.ai.voiceProvider);

// One narrated line of a reel (a scene's or a step's `say`, owner's request 2026-11-23). Lines are
// cached by provider + voice + language + text, so a re-render (✨ Correct, a fix round) never pays twice.
export async function speakLine(text, lang = "en") {
  const words = String(text || "").trim();
  if (!words) throw new Error("No text for the voice line.");
  const provider = settings.ai.voiceProvider;
  const fn = { google, openai, elevenlabs }[provider];
  if (!fn) throw new Error("No voice provider is set up (Settings → AI: voice).");
  const voice = { google: [settings.ai.google?.voiceEn, settings.ai.google?.voiceMl], openai: [settings.ai.openai?.ttsModel, settings.ai.openai?.ttsVoice], elevenlabs: [settings.ai.elevenlabs?.voiceId, settings.ai.elevenlabs?.model] }[provider];
  const key = createHash("sha1").update(JSON.stringify([provider, voice, lang, words])).digest("hex").slice(0, 24);
  const abs = path.join(paths.inbox, "voiceovers", "lines", `${key}.mp3`);
  const rel = relLibrary(abs);
  const cached = await resolveAsset(rel).catch(() => null);
  if (cached?.abs) return { id: rel, abs: cached.abs, cached: true };
  const { audio, voice: used } = await fn(words, lang, undefined, 1.0);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, audio);
  await addAsset(rel, { source: "tts", title: `Voice line (${provider}, ${lang})`, extra: { provider, voice: used, lang, text: words.slice(0, 500), line: true } });
  return { id: rel, abs, cached: false };
}
