// prompt_pack: ready-to-paste prompts for the outside tools (ChatGPT images,
// OpenArt image-to-video, HeyGen-style AI presenters, CapCut, your own phone),
// each carrying our rules so what comes back can be used as-is.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { brand, has } from "./brand.mjs";
import { paths, relLibrary } from "./config.mjs";
import { addAsset, resolveAsset } from "./library.mjs";
import { slugify } from "./poster.mjs";

const skillstarRules = () => `Rules (SkillStar is a learning app for children; adverts talk to PARENTS):
- No text, letters, logos or numbers inside generated images or video (SkillStar adds all words itself).
- No realistic children's faces. Show hands, a phone, a cosy study corner, stars, a parent from behind, illustrated characters.
- No exam organisers' logos or names (SOF, Unified Council, NTA...). Nothing that looks "official".
- No promises of marks, ranks or results; no urgency ("limited time", countdowns).
- Brand palette: warm orange ${brand.colors.orange} → coral ${brand.colors.coral}, cream ${brand.colors.cream}, dark brown ${brand.colors.ink}; friendly, bright, Indian home setting.`;

async function skillstarPack({ topic, lang = "en", screens = [], kinds = ["background", "scene", "image_to_video", "presenter", "parent_avatar", "own_voice", "capcut"], script, durationSeconds = 20, name } = {}) {
  const assets = await Promise.all(screens.map((s) => resolveAsset(s)));
  const shotList = assets.map((a, i) => `${i + 1}. ${a.title || a.id}${a.caption ? ` — "${a.caption}"` : ""} (${a.id})`).join("\n");
  const langNote = lang === "ml" ? "Malayalam" : lang === "both" ? "Malayalam first, then English" : "English";
  const sections = [`# Prompt pack: ${topic}\n\nMade ${new Date().toISOString().slice(0, 10)} by Dhil Tech Studio. Screens to attach:\n\n${shotList || "(none chosen)"}\n\n${skillstarRules()}`];

  if (kinds.includes("background")) {
    sections.push(`## 1. Poster background (ChatGPT image / OpenArt image)
Paste into ChatGPT ("Create an image") or OpenArt (Flux/SDXL), portrait 4:5 or 9:16:

> Soft, bright illustrated background for an educational app poster about "${topic}". Warm orange-to-coral gradient (${brand.colors.orange} to ${brand.colors.coral}), floating golden stars, gentle confetti, a few rounded abstract shapes, lots of empty space in the top 40% and the middle for text and a phone mockup. Playful but clean, flat vector style, no text, no letters, no logos, no people.

Save as PNG into the Library (library/<app>/inbox/backgrounds/) and ask Claude to use it as the poster background.`);
  }
  if (kinds.includes("scene")) {
    sections.push(`## 2. Lifestyle scene (ChatGPT image / OpenArt)
> Photorealistic, warm evening light in an Indian home: a parent's hands and a child's hands (no faces visible) holding a smartphone together at a wooden study table with notebooks and a glass of tea; the phone screen is plain white (it will be replaced with a real app screenshot). Shallow depth of field, cosy, optimistic. No text, no logos, no faces.

Use it as the opening shot of a reel or as a poster background; Studio puts the real screenshot onto the phone in the video.`);
  }
  if (kinds.includes("image_to_video")) {
    sections.push(`## 3. Image-to-video (OpenArt / similar), from a real screenshot
Attach ONE Studio poster or phone-frame render (not a raw screenshot) and use:

> Slow cinematic push-in towards the phone, subtle parallax on the background stars, soft light sweep across the screen, 4 seconds, no new text, keep the phone screen content unchanged and sharp.

Check the result: the app screen must stay readable and unchanged (no invented buttons or words). Drop the clip into library/inbox/clips/.`);
  }
  if (kinds.includes("presenter")) {
    sections.push(`## 4. AI presenter (HeyGen / Synthesia / OpenArt avatar) — must be LABELLED
Use a stock adult presenter avatar (never a child, never a real person's likeness). ${durationSeconds}s, ${langNote}.
Script (speaks AS a presenter explaining the app, never as a parent with results):

${script ? `> ${script.replace(/\n/g, "\n> ")}` : `> Looking for a gentle way to help your child prepare for ${topic}? SkillStar turns practice into play: bite-size topics for their class, mock tests marked the moment they finish, and Baba, a patient AI tutor who explains one topic at a time. You can follow every score and read every chat. Join free at skillstar.in, or get the SkillStar app on Google Play or the App Store.`}

Rules: green-screen or plain background, presenter in the top half (Studio places captions and app screens around them). Export MP4, drop into library/inbox/presenter/. Studio burns in "AI-generated presenter" and adds the disclosure to every caption; also tick the platform's own AI label (Meta "AI info", YouTube "altered or synthetic content").`);
  }
  if (kinds.includes("parent_avatar")) {
    sections.push(`## 4b. Talking avatar of YOU (the parent), HeyGen photo avatar / similar
Use only your own photo (or your cartoon from Family photos). Upload it as a photo avatar, then:
- Voice: your own recording is best; a cloned or stock AI voice must be disclosed (Studio adds "The voice-over is AI-generated" when you mark it).
- Script: speak as yourself, a parent, about what SkillStar does; anything about your children must be true.
- Export vertical MP4 with a plain background, drop it into library/inbox/presenter/ and ask Claude to build the reel (clip scene, or a person scene with your cartoon + subtitle lines if you only have audio).`);
  }
  if (kinds.includes("own_voice")) {
    sections.push(`## 5. Your own face / voice (phone recording)
Shot list (vertical, 1080×1920, phone at eye level, window light in front of you):
1. (3s) Hook, looking at camera: ${lang === "en" ? `"If your child is preparing for ${topic}, here's how we make practice fun."` : `"കുട്ടികൾ ${topic}-ന് തയ്യാറെടുക്കുകയാണോ? പഠനം കളിയാക്കുന്ന ഒരു വഴി കാണിക്കാം."`}
2. (8-12s) Talk over the app: say what you show (topics for their class, a mock test, Baba explaining). Studio cuts real screen captures in while your voice continues.
3. (3s) Close: "Join free at skillstar.in, or get the SkillStar app on Google Play or the App Store."
Say only what's true of the app; about your own children, only what really happened. Drop the MP4 into library/inbox/own/ and ask Claude to "make a reel from my recording".`);
  }
  if (kinds.includes("capcut")) {
    sections.push(`## 6. Assembling by hand (CapCut / Canva), if you prefer
1. New project 9:16. Import the Studio poster PNGs / reel MP4 / clips from library/renders and library/inbox.
2. Keep words from Studio renders (they're checked); if you add text, keep it to what SkillStar's site says.
3. Music: only from CapCut/Canva's licensed library. Export 1080×1920 MP4.
4. Put the final file in library/inbox/final/ and ask Claude to queue it (captions are composed and checked there).`);
  }

  return save({ topic, name, sections, assets });
}

/** Any other app: the same jobs, from its profile. */
async function genericPack({ topic, screens = [], kinds = ["background", "image_to_video", "presenter", "own_voice"], script, durationSeconds = 20, name } = {}) {
  const assets = await Promise.all(screens.map((s) => resolveAsset(s)));
  const look = `${brand.colors.primary || brand.colors.indigo} and ${brand.colors.accent || brand.colors.orange}`;
  const sections = [`# Prompt pack: ${topic}\n\nMade ${new Date().toISOString().slice(0, 10)} by Dhil Tech Studio for ${brand.name}. Screens to attach:\n\n${assets.map((a, i) => `${i + 1}. ${a.title || a.id} (${a.id})`).join("\n") || "(none chosen)"}\n\nRules: no text, letters or logos inside generated pictures (the Studio adds every word). No realistic children. No other apps, no invented reviews, no promises or urgency. Only these facts:\n${brand.facts.map((f) => `- ${f}`).join("\n")}`];
  const add = (kind, text) => kinds.includes(kind) && sections.push(text);
  add("background", `## Poster background\n> A calm background picture about "${topic}" in ${look}. Plenty of empty space at the top and in the middle. No people's faces, no text, no logos, no screens.\n\nOr use 🎨 Posters → Paint AI backgrounds in the Studio.`);
  add("scene", `## Everyday scene\n> Warm evening light at home, adult hands holding a phone, the phone's screen plain white, seen from behind. The mood: ${topic}. No faces, no text, no logos.`);
  add("image_to_video", "## Picture to video\nAttach one Studio poster:\n\n> Slow push-in, soft light moving across, 4 seconds, no new text, keep the phone's screen unchanged and sharp.\n\nCheck that the app screen is still exactly the app.");
  add("presenter", `## AI presenter (must be labelled)\nA stock adult presenter, never a real person's likeness. ${durationSeconds} s. It explains the app and never says it uses it:\n\n> ${script || `${brand.description} ${brand.facts.slice(0, 2).join(" ")}`}\n\nUpload the clip in 🎬 UGC videos with "An AI presenter": the Studio adds the label and the disclosure.`);
  add("own_voice", "## Yourself on camera\nUse 🎬 UGC videos → Film with teleprompter. Say only what's true.");
  return save({ topic, name, sections, assets });
}

export const promptPack = (input) => (has("exams") ? skillstarPack(input) : genericPack(input));

async function save({ topic, name, sections, assets }) {
  const dir = paths.prompts;
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().slice(0, 10)}-${slugify(name || topic)}.md`);
  const text = sections.join("\n\n---\n\n") + "\n";
  writeFileSync(file, text);
  await addAsset(relLibrary(file), { source: "prompt", title: `Prompt pack: ${topic}`, kind: "file" });
  return { id: relLibrary(file), markdown: text, attach: assets.map((a) => a.id) };
}
