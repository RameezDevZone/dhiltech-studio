// In-app caption writer (Settings → AI: writing): drafts the post's captions (English,
// or Malayalam / both when the post's caption language says so) and hashtags for a post from its brief, the website's claims and the
// live exam facts. The draft still goes through check_copy and your approval.
// Claude Code doesn't need this; it's for using the Studio on its own.
import Anthropic from "@anthropic-ai/sdk";

import { settings } from "./config.mjs";
import { captionPrompt } from "./appPrompts.mjs";
import { has } from "./brand.mjs";

const ML_STYLE = "natural Malayalam a parent would say (not a word-for-word translation; exam acronyms stay in Latin letters; Baba is written ബബ in Malayalam, never ബാബ)";
const LANG_RULE = {
  en: "Write a warm, honest caption in simple Indian English.",
  ml: `Write a warm, honest caption in ${ML_STYLE}.`,
  both: `Write a warm, honest caption in BOTH ${ML_STYLE} and simple Indian English.`,
};

function prompt({ post, claims, exams, people }) {
  if (!has("exams")) return captionPrompt({ post });
  const system = `You write social media captions for SkillStar, a learning app for Indian children (LKG to Class 12) that makes Olympiad, scholarship and entrance-exam practice feel like play, with Baba, a patient AI tutor. The audience is PARENTS across India (and Indian families in the Gulf), never children.
${LANG_RULE[post.captionLang] || LANG_RULE.en}
Rules: only claims from the facts given; no urgency or countdowns; no promises of marks, ranks or results; no "best"/"No. 1"; never say SkillStar is official or endorsed; "free" only means joining free with welcome credits; credits never in rupees; no competitor brands; no links (added later); no school, home or location of any child.
Shape: a hook line, 2-3 short lines of value, a soft invitation. 60-120 words per language. 3-5 hashtags, most specific first (the exam, the class, the topic; words only, no #): the Studio adds #SkillStar and fills each platform's count.
Reply with only a JSON object: ${post.captionLang === "ml" ? `{"ml": "..."` : post.captionLang === "both" ? `{"en": "...", "ml": "..."` : `{"en": "..."`}, "hashtags": ["SkillStar", ...]}.`;
  const user = `Post: ${post.title}
Theme: ${post.theme || "-"}
Brief: ${post.brief || "-"}
Words already on the poster/video: ${(post.onImageText || []).join(" | ") || "-"}
${post.examNamed ? `Exam: ${post.examNamed}` : ""}
People shown (owner's family, consent given; first names only): ${people.join(", ") || "none"}

Facts you may use:
- ${claims.description}
- Baba: ${claims.babaPoints.join(" ")}
- Parents: ${claims.parentPoints.map((p) => `${p.title}: ${p.text}`).join(" ")}
- Exams live on SkillStar (with tests/syllabus/downloads): ${exams.join(", ")}`;
  return { system, user };
}

// A model reply that isn't one readable JSON object: callers with spare calls ask again.
export class BadReply extends Error {}

// The first complete JSON object in a reply. Models sometimes add a second object or a note
// with braces after it, which a greedy {…} match swallows ("Unexpected non-whitespace character after JSON").
export function firstJsonObject(text) {
  const s = String(text);
  for (let start = s.indexOf("{"); start !== -1; start = s.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < s.length; i += 1) {
      const c = s[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{") depth += 1;
      else if (c === "}" && --depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          break; // braces in prose before the JSON: try the next "{"
        }
      }
    }
  }
  return null;
}

function parse(text) {
  const j = firstJsonObject(text);
  if (!j) throw new BadReply("The writer didn't return a caption. Try again.");
  if (!j.en && !j.ml) throw new Error("The writer returned an empty caption.");
  return { en: String(j.en || ""), ml: String(j.ml || ""), hashtags: Array.isArray(j.hashtags) ? j.hashtags.map(String).slice(0, 10) : [] };
}

async function anthropic({ system, user }) {
  const { apiKey, model } = settings.ai.anthropic;
  if (!apiKey) throw new Error("Add the Anthropic API key in Settings → AI: writing.");
  const client = new Anthropic({ apiKey });
  // Server-side fallback: if the model declines, the API retries on a fallback model.
  const response = await client.beta.messages.create({
    model: model || "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to write this caption. Rephrase the brief.");
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return parse(text);
}

async function openai({ system, user }) {
  const { apiKey, textModel } = settings.ai.openai;
  if (!apiKey) throw new Error("Add the OpenAI API key in Settings.");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: textModel || "gpt-5", response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI: ${json.error?.message || res.status}`);
  return parse(json.choices?.[0]?.message?.content || "");
}

async function gemini({ system, user }) {
  const { apiKey, textModel } = settings.ai.gemini;
  if (!apiKey) throw new Error("Add the Gemini API key in Settings.");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(textModel || "gemini-2.5-pro")}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }], generationConfig: { responseMimeType: "application/json" } }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini: ${json.error?.message || res.status}`);
  return parse((json.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join(""));
}

export async function writeCaptions(ctx) {
  const fn = { anthropic, openai, gemini }[settings.ai.textProvider];
  if (!fn) throw new Error("No caption writer is set up (Settings → AI: writing). Or ask Claude Code with /promo.");
  return fn(prompt(ctx));
}

// Settings → Test buttons: a cheap call that proves the key works.
export async function testProvider(name) {
  if (name === "anthropic") {
    const { apiKey } = settings.ai.anthropic;
    if (!apiKey) throw new Error("No Anthropic key saved.");
    const page = await new Anthropic({ apiKey }).models.list({ limit: 5 });
    return `Key works. Models include: ${page.data.map((m) => m.id).join(", ")}`;
  }
  if (name === "openai") {
    const res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${settings.ai.openai.apiKey}` } });
    if (!res.ok) throw new Error(`OpenAI said ${res.status}`);
    return "Key works.";
  }
  if (name === "gemini") {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=5", { headers: { "x-goog-api-key": settings.ai.gemini.apiKey } });
    if (!res.ok) throw new Error(`Gemini said ${res.status}`);
    return "Key works.";
  }
  if (name === "google") {
    const res = await fetch("https://texttospeech.googleapis.com/v1/voices?languageCode=ml-IN", { headers: { "X-Goog-Api-Key": settings.ai.google.ttsApiKey } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Google TTS said ${j.error?.message || res.status}`);
    return `Key works. Malayalam voices: ${(j.voices || []).map((v) => v.name).join(", ") || "none listed"}`;
  }
  if (name === "elevenlabs") {
    const res = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": settings.ai.elevenlabs.apiKey } });
    if (!res.ok) throw new Error(`ElevenLabs said ${res.status}`);
    return "Key works.";
  }
  throw new Error(`Nothing to test for ${name}.`);
}

// ── Vision + JSON (the correction agent) ─────────────────────────────────────
// images: [{ mime, data (base64) }]. Returns the JSON object the model replied with.
const DEFAULT_MODELS = { anthropic: "claude-opus-5-5", openai: "gpt-5", gemini: "gemini-2.5-pro" };

// The correction agent if one is set, else the caption writer: both can write JSON for the
// maker, the content writer and the reviews drafter.
export function makerProvider() {
  for (const p of [settings.ai.edit.provider, settings.ai.textProvider]) if (p && p !== "none") return p;
  return null;
}

export function editModel(provider) {
  const text = { anthropic: settings.ai.anthropic.model, openai: settings.ai.openai.textModel, gemini: settings.ai.gemini.textModel }[provider];
  return settings.ai.edit.model || text || DEFAULT_MODELS[provider];
}

function jsonFrom(text) {
  const j = firstJsonObject(text);
  if (!j) throw new BadReply("The agent didn't answer with JSON.");
  return j;
}

export async function askVisionJson({ provider = settings.ai.edit.provider, system, text, images = [] }) {
  const model = editModel(provider);
  if (provider === "anthropic") {
    const { apiKey } = settings.ai.anthropic;
    if (!apiKey) throw new Error("Add the Anthropic API key in Settings → AI: writing.");
    const response = await new Anthropic({ apiKey }).beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: [...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data } })), { type: "text", text }] }],
    });
    if (response.stop_reason === "refusal") throw new Error("Claude declined this correction. Rephrase the instruction.");
    return jsonFrom(response.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
  }
  if (provider === "openai") {
    const { apiKey } = settings.ai.openai;
    if (!apiKey) throw new Error("Add the OpenAI API key in Settings → AI: pictures.");
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: [{ type: "text", text }, ...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } }))] },
        ],
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`OpenAI: ${json.error?.message || res.status}`);
    return jsonFrom(json.choices?.[0]?.message?.content || "");
  }
  if (provider === "gemini") {
    const { apiKey } = settings.ai.gemini;
    if (!apiKey) throw new Error("Add the Gemini API key in Settings → AI: pictures.");
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Gemini: ${json.error?.message || res.status}`);
    return jsonFrom((json.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join(""));
  }
  throw new Error("No correction agent is set up (Settings → AI: editing).");
}
