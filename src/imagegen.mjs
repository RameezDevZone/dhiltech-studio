// Cartoon versions of family photos through the configured image provider
// (Settings → AI: pictures). "none" means the owner uses ChatGPT by hand.
import { settings } from "./config.mjs";

export const CARTOON_PROMPT =
  "Turn this photo into a friendly, colourful 3D animated cartoon character in a warm Pixar-like style. Keep the person's recognisable face, hairstyle, skin tone and expression, and the same clothing colours. Show the head and upper body, facing the viewer, smiling. Transparent background (PNG). No text, no logos, no school badges or uniform crests, nothing else in the picture.";

async function openai(photo, prompt, { model, mime = "image/jpeg", size = "1024x1536", background = "transparent" } = {}) {
  const { apiKey, imageModel } = settings.ai.openai;
  if (!apiKey) throw new Error("Add the OpenAI API key in Settings → AI: pictures.");
  const form = new FormData();
  model ||= imageModel || "gpt-image-1";
  form.set("model", model);
  form.set("prompt", prompt);
  form.set("size", size);
  form.set("background", background);
  form.set("output_format", "png");
  form.set("quality", "high");
  form.set("image", new Blob([photo], { type: mime }), mime === "image/png" ? "image.png" : "image.jpg");
  const res = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.data?.[0]?.b64_json) throw new Error(`OpenAI image API: ${json.error?.message || res.status}`);
  return { buffer: Buffer.from(json.data[0].b64_json, "base64"), source: model };
}

async function gemini(photo, prompt, { model, mime = "image/jpeg" } = {}) {
  const { apiKey, imageModel } = settings.ai.gemini;
  if (!apiKey) throw new Error("Add the Gemini API key in Settings → AI: pictures.");
  model ||= imageModel || "gemini-2.5-flash-image";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: mime, data: Buffer.from(photo).toString("base64") } }] }] }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini image API: ${json.error?.message || res.status}`);
  const part = (json.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData || p.inline_data);
  const data = part?.inlineData?.data || part?.inline_data?.data;
  if (!data) throw new Error("Gemini returned no image (it may have declined the request).");
  return { buffer: Buffer.from(data, "base64"), source: model };
}

export async function makeCartoon(photoBuffer) {
  const provider = settings.ai.imageProvider;
  if (provider === "openai") return openai(photoBuffer, CARTOON_PROMPT);
  if (provider === "gemini") return gemini(photoBuffer, CARTOON_PROMPT);
  return null;
}

// "Edit the picture" on a draft (Settings → AI: editing → Picture editor): the image
// AI changes pixels only. Words stay as they are; templates draw text, never this.
export const EDIT_RULES =
  "Keep everything else exactly as it is: layout, colours, framing and every face unchanged. Do not add, remove, translate or rewrite any words, letters or numbers; leave all existing text pixel-for-pixel as it is. Do not add people, children, logos, watermarks or new text.";

export async function editPicture(buffer, { mime, instruction }) {
  const provider = settings.ai.edit.pictureProvider;
  const prompt = `${instruction.trim()}\n\n${EDIT_RULES}`;
  const model = settings.ai.edit.pictureModel || undefined;
  if (provider === "openai") return openai(buffer, prompt, { model, mime, size: "auto", background: "auto" });
  if (provider === "gemini") return gemini(buffer, prompt, { model, mime });
  throw new Error("No picture editor is set up (Settings → AI: editing → Picture editor).");
}

// ── A picture from words (poster backgrounds) ────────────────────────────────
// Never text, logos or real-looking children: words are drawn by the templates, and an AI may not
// invent a child or a customer.
export const BACKGROUND_RULES =
  "This is a background for a poster. Absolutely no text, letters, numbers, logos, watermarks, user interfaces or phone screens with writing. No real or recognisable people, no children, no brand names. Leave a calm, darker, uncluttered area where words will be placed later. One clear subject, rich light, professional finish.";

const SIZES = { portrait: "1024x1536", story: "1024x1536", square: "1024x1024", landscape: "1536x1024" };

export const canMakePictures = () => ["openai", "gemini"].includes(settings.ai.imageProvider);

export async function makeBackground({ prompt, format = "portrait", space = "bottom" }) {
  const ask = String(prompt || "").trim().slice(0, 1200);
  if (!ask) throw new Error("Describe the background.");
  const shape = { portrait: "tall 2:3 picture", story: "tall 2:3 picture", square: "square picture", landscape: "wide 3:2 picture" }[format] || "tall 2:3 picture";
  const text = `${ask}\n\n${BACKGROUND_RULES} Make it a ${shape}; keep the ${space === "top" ? "upper" : "lower"} half calm and dark enough for white words.`;
  const provider = settings.ai.imageProvider;
  if (provider === "openai") {
    const { apiKey, imageModel } = settings.ai.openai;
    if (!apiKey) throw new Error("Add the OpenAI API key in Settings → AI: pictures.");
    const model = imageModel || "gpt-image-1";
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, prompt: text, size: SIZES[format] || SIZES.portrait, quality: "high", output_format: "png" }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.data?.[0]?.b64_json) throw new Error(`OpenAI image API: ${json.error?.message || res.status}`);
    return { buffer: Buffer.from(json.data[0].b64_json, "base64"), model };
  }
  if (provider === "gemini") {
    const { apiKey, imageModel } = settings.ai.gemini;
    if (!apiKey) throw new Error("Add the Gemini API key in Settings → AI: pictures.");
    const model = imageModel || "gemini-2.5-flash-image";
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text }] }] }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Gemini image API: ${json.error?.message || res.status}`);
    const data = (json.candidates?.[0]?.content?.parts || []).map((p) => p.inlineData?.data || p.inline_data?.data).find(Boolean);
    if (!data) throw new Error("Gemini returned no picture (it may have declined the request).");
    return { buffer: Buffer.from(data, "base64"), model };
  }
  throw new Error("No picture maker is set up (Settings → AI: pictures).");
}
