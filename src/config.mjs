// Paths, bootstrap settings and the settings schema for Dhil Tech Studio.
// `settings` and `paths` always mean the current app's (tenant.mjs).
//
// Two kinds of settings:
//  - BOOTSTRAP (.env only): what the Studio needs before it can reach its database or
//    let anyone in: MONGO_URL, STUDIO_SECRET_KEY, STUDIO_PASSWORD, host/port/bind.
//  - Everything else (AI providers, social accounts, capture, storage...) is edited on
//    the Settings page and stored in MongoDB, secrets encrypted (settingsStore.mjs).
//    .env values for those keys are only imported once, on first boot.
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { APPS_DIR, profileOf } from "./registry.mjs";
import { appProxy, currentAppId } from "./tenant.mjs";

export const STUDIO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = STUDIO_ROOT;

try {
  process.loadEnvFile(path.join(STUDIO_ROOT, ".env"));
} catch {
  // No .env: compose passes the environment directly, or `npm run setup` creates it.
}

export const env = (name, fallback = "") => (process.env[name] ?? "").trim() || fallback;

// Local working copy of every file, one folder per app. With S3 storage it's a cache; locally it's the store.
export const LIBRARY_ROOT = path.resolve(env("STUDIO_LIBRARY", path.join(STUDIO_ROOT, "library")));

const pathsByApp = new Map();
function pathsFor(id) {
  if (!pathsByApp.has(id)) {
    const lib = path.join(LIBRARY_ROOT, id);
    const home = path.join(APPS_DIR, id);
    pathsByApp.set(id, {
      library: lib,
      captures: path.join(lib, "captures"),
      renders: path.join(lib, "renders"),
      inbox: path.join(lib, "inbox"),
      prompts: path.join(lib, "prompts"),
      exports: path.join(lib, "exports"),
      people: path.join(lib, "people"),
      cache: path.join(lib, "cache"),
      tmp: path.join(lib, "tmp"),
      // The app's own artwork: uploaded on the All apps page, or kept in the repo.
      appBrand: path.join(lib, "brand"),
      appHome: home,
      mediaKit: path.join(home, "media-kit"),
      maestro: path.join(home, "maestro"),
      copyJs: path.join(home, "copy.js"),
      emailTemplates: path.join(home, "email"),
      legacyQueue: path.join(lib, "queue.json"),
      legacyTokens: path.join(STUDIO_ROOT, ".secrets", "tokens.json"),
    });
  }
  return pathsByApp.get(id);
}

/** Shared by every app: no app needed to read these. */
export const shared = {
  brand: path.join(STUDIO_ROOT, "brand"),
  fonts: path.join(STUDIO_ROOT, "brand", "fonts"),
  music: path.join(STUDIO_ROOT, "brand", "music"),
  web: path.join(STUDIO_ROOT, "web"),
};
export const paths = appProxy(() => pathsFor(currentAppId()));

export function ensureDirs() {
  for (const key of ["library", "captures", "renders", "inbox", "prompts", "exports", "people", "cache", "tmp"]) {
    mkdirSync(paths[key], { recursive: true });
  }
}

const port = Number(env("STUDIO_PORT", "4747"));

export const bootstrap = {
  mongoUrl: env("MONGO_URL", "mongodb://127.0.0.1:27028/dhiltech_studio"),
  secretKey: env("STUDIO_SECRET_KEY"),
  port,
  // 127.0.0.1 on a laptop; 0.0.0.0 inside Docker / on a cloud host.
  bind: env("STUDIO_BIND", "127.0.0.1"),
  // Extra host names the page may be reached by (e.g. studio.dhiltech.com).
  allowedHosts: env("STUDIO_ALLOWED_HOSTS").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
  password: env("STUDIO_PASSWORD"),
  sessionSecret: env("STUDIO_SESSION_SECRET"),
  // Where browsers reach this Studio; OAuth redirect URIs are built from it.
  publicUrl: env("STUDIO_PUBLIC_URL", `http://localhost:${port}`).replace(/\/$/, ""),
};

// ── Settings schema: one entry per field on the Settings page ────────────────
// path = where the value lives on `settings` (what the code reads); env = imported
// once from .env if the database has no value yet.
const f = (section, id, path, label, opts = {}) => ({ section, id, path, label, type: "text", default: "", ...opts });

export const SETTINGS_SCHEMA = [
  f("General", "site.url", "siteUrl", "Website", { fromProfile: (p) => p.siteUrl, env: "STUDIO_SITE_URL" }),
  f("General", "site.landing", "landingPath", "Landing page path (links in captions)", { fromProfile: (p) => p.landingPath, env: "STUDIO_LANDING_PATH" }),
  f("General", "site.catalog", "catalogUrl", "Live exam catalog (facts for posters)", { feature: "exams", default: "", env: "STUDIO_CATALOG_URL" }),
  f("General", "site.timezone", "timezone", "Time zone", { default: "Asia/Kolkata", env: "STUDIO_TIMEZONE" }),
  f("General", "schedule.auto", "autoPublish", "Post approved items at their time", { type: "bool", default: true, env: "STUDIO_AUTO_PUBLISH" }),
  f("General", "skillstar.api", "skillstar.api", "SkillStar API", { feature: "content", default: "", help: "Where the Studio drafts blog posts, guides, the weekly digest and challenges." }),
  f("General", "skillstar.token", "skillstar.token", "SkillStar Studio token", { feature: "content", type: "secret", help: "As a superadmin: skillstar.in/admin/studio-connection → make a Studio token (shown once) and paste it here. With it the Studio writes DRAFTS into SkillStar; a blog/guide goes live, the digest is sent and credits are awarded only when you click in the Content and Challenges tabs. Blank = read-only, as before." }),
  f("General", "challenge.prizeCredits", "challenge.prizeCredits", "Challenge prize (credits per winner)", { feature: "content", default: "50", help: "The default for a new monthly challenge; change it per challenge before publishing. Credits, never rupees." }),
  f("General", "challenge.maxWinners", "challenge.maxWinners", "Challenge winners (most)", { feature: "content", default: "3" }),

  f("Sales", "sales.url", "sales.url", "Sales feed", { default: "", help: "Where Finance reads this app's purchases (docs/finance.md). It sends no names, emails or player ids." }),
  f("Sales", "sales.token", "sales.token", "Sales feed token", { type: "secret", help: "The app's server checks it. Blank = the SkillStar Studio token, for SkillStar's own feed." }),

  f("Sales", "feedback.url", "feedback.url", "Feedback feed (optional)", { default: "", help: "Where ⭐ Reviews reads what people write in the app. Blank = beside the sales feed, with the same token. It sends no names, emails or ids." }),

  f("Capture", "capture.base", "captureBaseUrl", "Capture screens from", { default: "", env: "STUDIO_CAPTURE_BASE_URL", help: "QA only, so live data is never touched." }),
  f("Capture", "capture.email", "captureEmail", "QA account email", { env: "STUDIO_CAPTURE_EMAIL" }),
  f("Capture", "capture.password", "capturePassword", "QA account password", { type: "secret", env: "STUDIO_CAPTURE_PASSWORD" }),
  f("Capture", "capture.appId", "appId", "App id on the USB phone", { fromProfile: (p) => p.app.playId, env: "STUDIO_APP_ID" }),
  f("Capture", "capture.browserWs", "browserWsEndpoint", "Remote browser (optional)", { shared: true, help: "ws:// endpoint of a Playwright browser server, for renders on a host without Chromium. Blank = the built-in browser." }),

  f("AI: writing", "ai.text.provider", "ai.textProvider", "Caption writer", { shared: true, type: "select", options: ["none", "anthropic", "openai", "gemini"], default: "none", help: "Drafts captions on the review page (English, or Malayalam when a post asks for it). Claude Code doesn't need this." }),
  f("AI: writing", "ai.anthropic.key", "ai.anthropic.apiKey", "Anthropic API key", { shared: true, type: "secret", env: "ANTHROPIC_API_KEY" }),
  f("AI: writing", "ai.anthropic.model", "ai.anthropic.model", "Claude model", { shared: true, default: "claude-opus-5-5" }),
  f("AI: writing", "ai.openai.textModel", "ai.openai.textModel", "OpenAI text model", { shared: true, default: "gpt-5" }),
  f("AI: writing", "ai.gemini.textModel", "ai.gemini.textModel", "Gemini text model", { shared: true, default: "gemini-2.5-pro" }),

  f("AI: pictures", "ai.image.provider", "ai.imageProvider", "Picture maker (poster backgrounds, cartoons)", { shared: true, type: "select", options: ["none", "openai", "gemini"], default: "none", help: "none = copy a prompt and use ChatGPT by hand. The photo is sent to the chosen provider." }),
  f("AI: pictures", "ai.openai.key", "ai.openai.apiKey", "OpenAI API key", { shared: true, type: "secret", env: "OPENAI_API_KEY" }),
  f("AI: pictures", "ai.openai.imageModel", "ai.openai.imageModel", "OpenAI image model", { shared: true, default: "gpt-image-1", env: "OPENAI_IMAGE_MODEL" }),
  f("AI: pictures", "ai.gemini.key", "ai.gemini.apiKey", "Google Gemini API key", { shared: true, type: "secret", env: "GEMINI_API_KEY" }),
  f("AI: pictures", "ai.gemini.imageModel", "ai.gemini.imageModel", "Gemini image model", { shared: true, default: "gemini-2.5-flash-image" }),

  f("AI: editing", "ai.edit.provider", "ai.edit.provider", "Correction agent", { shared: true, type: "select", options: ["none", "anthropic", "openai", "gemini"], default: "none", help: "✨ Correct on a draft's poster or reel: the agent looks at it, changes the words, layout, screens or colours as you ask and renders it again, so words are still drawn by the templates and checked by the rules. Uses the API key from AI: writing (Anthropic) or AI: pictures (OpenAI, Gemini)." }),
  f("AI: editing", "ai.edit.model", "ai.edit.model", "Agent model", { shared: true, help: "Must accept images. Blank = the model set for that provider under AI: writing (claude-opus-5-5, gpt-5, gemini-2.5-pro)." }),
  f("AI: editing", "ai.edit.rounds", "ai.edit.rounds", "Look-and-fix rounds", { shared: true, type: "select", options: ["1", "2", "3", "4"], default: "3", help: "After each render the agent looks at the result and fixes it again if needed. Each round is one model call (and one render)." }),
  f("AI: editing", "ai.edit.pictureProvider", "ai.edit.pictureProvider", "Picture editor (pixels)", { shared: true, type: "select", options: ["none", "openai", "gemini"], default: "none", help: "Edits the picture itself, for your own uploaded images (or when you pick “Edit the picture”). Image AIs garble words, Malayalam especially: never use it to change text. The image is sent to the chosen provider." }),
  f("AI: editing", "ai.edit.pictureModel", "ai.edit.pictureModel", "Picture editor model", { shared: true, help: "Blank = the image model under AI: pictures (gpt-image-1 / gemini-2.5-flash-image)." }),

  f("AI: voice", "ai.voice.provider", "ai.voiceProvider", "Voice-over", { shared: true, type: "select", options: ["none", "google", "openai", "elevenlabs"], default: "none", help: "Listen to a Malayalam sample before using a voice publicly." }),
  f("AI: voice", "ai.google.ttsKey", "ai.google.ttsApiKey", "Google Cloud TTS API key", { shared: true, type: "secret", env: "GOOGLE_TTS_API_KEY" }),
  f("AI: voice", "ai.google.voiceEn", "ai.google.voiceEn", "Google voice (English)", { shared: true, default: "en-IN-Neural2-A", env: "TTS_VOICE_EN" }),
  f("AI: voice", "ai.google.voiceMl", "ai.google.voiceMl", "Google voice (Malayalam)", { shared: true, default: "ml-IN-Wavenet-A", env: "TTS_VOICE_ML" }),
  f("AI: voice", "ai.openai.ttsModel", "ai.openai.ttsModel", "OpenAI voice model", { shared: true, default: "gpt-4o-mini-tts" }),
  f("AI: voice", "ai.openai.ttsVoice", "ai.openai.ttsVoice", "OpenAI voice", { shared: true, default: "alloy" }),
  f("AI: voice", "ai.eleven.key", "ai.elevenlabs.apiKey", "ElevenLabs API key", { shared: true, type: "secret" }),
  f("AI: voice", "ai.eleven.voice", "ai.elevenlabs.voiceId", "ElevenLabs voice id", { shared: true,}),
  f("AI: voice", "ai.eleven.model", "ai.elevenlabs.model", "ElevenLabs model", { shared: true, default: "eleven_multilingual_v2" }),

  f("Instagram + Facebook", "meta.appId", "meta.appId", "Meta app id", { env: "META_APP_ID" }),
  f("Instagram + Facebook", "meta.appSecret", "meta.appSecret", "Meta app secret", { type: "secret", env: "META_APP_SECRET" }),
  f("Instagram + Facebook", "meta.pageId", "meta.pageId", "Facebook Page id", { env: "META_PAGE_ID", help: "Only needed if you manage more than one Page." }),
  f("Instagram + Facebook", "meta.graph", "meta.graphVersion", "Graph API version", { default: "v23.0", env: "META_GRAPH_VERSION" }),
  f("Instagram + Facebook", "links.instagram", "links.instagram", "Instagram profile link", {}),
  f("Instagram + Facebook", "links.facebook", "links.facebook", "Facebook Page link", {}),

  f("YouTube", "yt.clientId", "youtube.clientId", "OAuth client id (Web application)", { env: "YOUTUBE_CLIENT_ID" }),
  f("YouTube", "yt.clientSecret", "youtube.clientSecret", "OAuth client secret", { type: "secret", env: "YOUTUBE_CLIENT_SECRET" }),
  f("YouTube", "yt.privacy", "youtube.privacy", "Upload as", { type: "select", options: ["private", "unlisted", "public"], default: "public", env: "YOUTUBE_PRIVACY", help: "Public is the owner's choice (2026-10-31). Until Google audits the API project, YouTube keeps every upload private whatever this says; the post's result then says so." }),
  f("YouTube", "links.youtube", "links.youtube", "Channel link", {}),

  f("LinkedIn", "li.clientId", "linkedin.clientId", "Client id", { env: "LINKEDIN_CLIENT_ID" }),
  f("LinkedIn", "li.clientSecret", "linkedin.clientSecret", "Client secret", { type: "secret", env: "LINKEDIN_CLIENT_SECRET" }),
  f("LinkedIn", "li.orgId", "linkedin.orgId", "Company page id", { env: "LINKEDIN_ORG_ID", help: "Blank = post as your own profile." }),
  f("LinkedIn", "li.apiVersion", "linkedin.apiVersion", "API version (YYYYMM)", { env: "LINKEDIN_API_VERSION", help: "Blank = two months ago." }),
  f("LinkedIn", "links.linkedin", "links.linkedin", "Page / profile link", {}),

  f("WhatsApp", "links.whatsapp", "links.whatsapp", "WhatsApp channel link", { help: "WhatsApp has no posting API for Status or Channels: the 💬 button shares the file + caption from your phone, or 📲 sends approved posts to your own phones (below) to forward to your Status." }),
  f("WhatsApp", "wa.phoneNumberId", "whatsapp.phoneNumberId", "📲 Sender: phone number id", { help: "Official WhatsApp Cloud API. Meta app (the Instagram + Facebook one) → WhatsApp → API Setup → “Phone number ID” of the test number (free, up to 5 recipients) or a dedicated number. Blank = 📲 off." }),
  f("WhatsApp", "wa.token", "whatsapp.token", "📲 Access token", { type: "secret", help: "A permanent System User token (Business settings → System users → Generate token, permission whatsapp_business_messaging, the WhatsApp account assigned). The API Setup page's temporary token stops after 24 hours." }),
  f("WhatsApp", "wa.recipients", "whatsapp.recipients", "📲 Send to", { type: "secret", help: "Only people who asked for it (yourselves). Name: number with country code, comma between: Me: +91 98765 43210, Wife: +91 91234 56789. With Meta's test number, add each number under API Setup → “To” first." }),
  f("WhatsApp", "wa.templateImage", "whatsapp.templateImage", "📲 Fallback template (picture)", { help: "Optional. WhatsApp only delivers a free message to someone who wrote to the number in the last 24 hours; outside that, this approved template (IMAGE header, body with one {{1}} = the post title) brings the picture, and your reply brings the caption. Blank = just write to the number now and then." }),
  f("WhatsApp", "wa.templateVideo", "whatsapp.templateVideo", "📲 Fallback template (reel)", { help: "The same with a VIDEO header." }),
  f("WhatsApp", "wa.templateLang", "whatsapp.templateLang", "📲 Template language code", { default: "en" }),
  f("WhatsApp", "wa.verifyToken", "whatsapp.verifyToken", "📲 Webhook verify token", { type: "secret", help: "Any long random text. Meta app → WhatsApp → Configuration → Webhook: callback <public url>/webhooks/whatsapp, the same verify token; subscribe to “messages”. It shows delivered/read and sends the fallback." }),
  f("WhatsApp", "wa.appSecret", "whatsapp.appSecret", "📲 App secret (webhook signature)", { type: "secret", help: "Blank = the Meta app secret under Instagram + Facebook (same app)." }),

  f("Storage", "storage.driver", "storage.driver", "Where files live", { shared: true, type: "select", options: ["local", "s3"], default: "local", env: "STUDIO_STORAGE_DRIVER", help: "local = this machine's disk (library folder). s3 = an S3 bucket; the library folder becomes a cache." }),
  f("Storage", "storage.bucket", "storage.bucket", "S3 bucket", { shared: true, env: "STUDIO_S3_BUCKET" }),
  f("Storage", "storage.region", "storage.region", "S3 region", { shared: true, default: "ap-southeast-2", env: "STUDIO_S3_REGION" }),
  f("Storage", "storage.prefix", "storage.prefix", "Key prefix", { shared: true, default: "studio/", env: "STUDIO_S3_PREFIX" }),
  f("Storage", "storage.endpoint", "storage.endpoint", "Custom endpoint (MinIO etc.)", { shared: true, help: "Blank for AWS S3." }),
  f("Storage", "storage.accessKeyId", "storage.accessKeyId", "Access key id", { shared: true, help: "Blank = the machine's AWS role / profile (recommended on AWS)." }),
  f("Storage", "storage.secretKey", "storage.secretAccessKey", "Secret access key", { shared: true, type: "secret" }),

  f("Search", "search.enabled", "search.enabled", "Daily search check", { type: "bool", default: false, help: "Once a day: check every page in the sitemap, tell IndexNow (Bing and others) about changes, and with a Google key resubmit the sitemap, check how Google indexes each page and read 28 days of search data. The AWS host wakes itself for it." }),
  f("Search", "search.time", "search.time", "Run at (HH:MM, Studio time zone)", { default: "06:30", help: "After the website's nightly rebuild (02:00 IST), so new exam and class pages are in the sitemap." }),
  f("Search", "search.sitemap", "search.sitemap", "Sitemap", { fromProfile: (p) => (p.siteUrl ? `${p.siteUrl}/sitemap.xml` : "") }),
  f("Search", "search.indexNow", "search.indexNow", "Tell IndexNow about changed pages", { type: "bool", default: true, help: "Bing, DuckDuckGo, Yahoo, Ecosia, Yandex, Seznam and Yep use it (Google doesn't)." }),
  f("Search", "search.indexNowKey", "search.indexNowKey", "IndexNow key", { default: "", help: "The website serves it at /<key>.txt (skillstar-frontend/public). Change both together." }),
  f("Search", "search.indexNowEngines", "search.indexNowEngines", "IndexNow engines", { default: "bing,yandex,seznam,yep", help: "Each one is told separately, so one engine refusing (Bing does when it can't verify the key) doesn't stop the others. Also: naver (needs the site registered in Naver Search Advisor), indexnow (the shared endpoint, run by Bing)." }),
  f("Search", "search.bingApiKey", "search.bingApiKey", "Bing Webmaster API key", { type: "secret", help: "Bing Webmaster Tools → Settings → API access. Submits pages to Bing without the IndexNow key, and brings Bing's searches, clicks and crawl issues. The site must be verified there (Import from Google Search Console is quickest)." }),
  f("Search", "search.bingSite", "search.bingSite", "Bing site", { help: "As Bing Webmaster Tools lists it. Blank = the website with a trailing slash (https://skillstar.in/)." }),
  f("Search", "search.property", "search.property", "Search Console property", { default: "", help: "sc-domain:… for a domain property, or the exact https://…/ URL for a URL-prefix one." }),
  f("Search", "search.googleKey", "search.googleKey", "Google service account key (JSON)", { type: "secret", help: "Paste the whole key file. Its client_email must be a Full user on the Search Console property. Not set = Google checks off." }),
  f("Search", "search.inspectPerRun", "search.inspectPerRun", "Google page checks per run", { type: "select", options: ["0", "50", "100", "250", "500"], default: "250", help: "Google allows 2,000 a day. New and changed pages go first, then the longest unchecked." }),
  f("Search", "search.aiProvider", "search.aiProvider", "AI visibility: ask", { type: "select", options: ["none", "anthropic", "openai", "gemini", "all"], default: "none", help: "Asks the AI each target query (Search → AI visibility) with live web search, like a parent would, and records whether SkillStar is named or cited. Uses the keys under AI: writing / AI: pictures; all = every AI with a key. A few cents per query per AI." }),
  f("Search", "search.aiEvery", "search.aiEvery", "AI visibility: every (days)", { type: "select", options: ["7", "14", "30"], default: "7", help: "Runs inside the daily check when due. AI answers change slowly: weekly is plenty." }),
  f("Search", "search.aiMaxQueries", "search.aiMaxQueries", "AI visibility: queries per check", { type: "select", options: ["5", "10", "20", "30"], default: "10", help: "The first ones in the list. Caps the cost." }),

  f("Google Play", "play.enabled", "play.enabled", "Collect Google Play reviews daily", { type: "bool", default: false, help: "Play only returns reviews from the last 7 days, so the Studio collects them every day (at the search check's time; the AWS host wakes for it) and keeps the history. Reviews with text only: star-only ratings never come through the API." }),
  f("Google Play", "play.key", "play.key", "Google service account key (JSON)", { type: "secret", help: "Blank = the Search one (one service account can do both). In Play Console → Users and permissions, invite its email with “Reply to reviews” for the app, and enable the Google Play Android Developer API in its Google Cloud project." }),
  f("Google Play", "play.package", "play.package", "App package", { fromProfile: (p) => p.app.playId }),

  f("Store (ASO)", "aso.enabled", "aso.enabled", "Check App Store positions every week", { type: "bool", default: false, help: "Sends your target keywords (nothing else) to Apple's public search once a week, and looks at the competitors you added. Google has no such search: type Play positions in by hand." }),

  // Growth (owner's request 2026-11-23): an optional audience focus, 📈 Results and 💬 Comments.
  f("Growth", "plan.focusClasses", "plan.focusClasses", "Focus: classes", { feature: "exams", help: "Puzzles for one group only, comma-separated, e.g. Class 3, Class 4, Class 5, Class 6. Blank = Class 2 to Class 8 in turn (the default). Try one group for a month to see what works for them." }),
  f("Growth", "plan.focusSubjects", "plan.focusSubjects", "Focus: subjects", { feature: "exams", help: "e.g. Maths. Blank = Maths, Reasoning, Science and English in turn." }),
  f("Growth", "results.enabled", "results.enabled", "Read each post's results daily", { type: "bool", default: true, help: "📈 Results: reach, views, watch time, saves, shares, follows and profile visits from Instagram, Facebook and YouTube for posts of the last 35 days, plus app installs per post and new families per day from SkillStar (aggregates only). Runs at the search check's time, so the AWS host wakes once. Needs the insight permissions (Connections says what's missing)." }),
  f("Growth", "comments.enabled", "comments.enabled", "Check new comments after each post", { type: "bool", default: true, help: "💬 Comments: about 45 minutes and 3 hours after a post goes out (the AWS host wakes for it), and once a day, the Studio reads new comments and drafts a helpful reply with an AI. A reply is posted only when you click Send. Challenge posts are left out (their answers stay secret)." }),
  f("Growth", "comments.days", "comments.days", "Comments: read posts from the last (days)", { type: "select", options: ["3", "7", "14"], default: "7" }),

  f("Access", "access.mcpToken", "mcpToken", "MCP token (Claude over HTTP)", { shared: true, type: "secret", env: "STUDIO_MCP_TOKEN", help: "Lets Claude use this Studio at <public url>/mcp. Generate one below." }),
];

export function setPath(obj, dotted, value) {
  const parts = dotted.split(".");
  let o = obj;
  for (const p of parts.slice(0, -1)) o = o[p] ??= {};
  o[parts.at(-1)] = value;
}

export function coerce(field, raw) {
  if (field.type === "bool") return raw === true || raw === "true" || raw === "1";
  if (field.type === "select" && raw && !field.options.includes(raw)) return field.default;
  return raw ?? field.default;
}

/** A field's value when nobody has set it: the app's own default, else the schema's. */
export const defaultOf = (field, id = currentAppId()) => profileOf(id).settings[field.id] ?? (field.fromProfile ? field.fromProfile(profileOf(id)) : undefined) ?? field.default;

// What the code reads: one settings object per app, filled with defaults on first use, then
// from the database by settingsStore.refreshSettings().
const settingsByApp = new Map();
function settingsFor(id) {
  if (!settingsByApp.has(id)) {
    const s = {
      port: bootstrap.port,
      bind: bootstrap.bind,
      allowedHosts: bootstrap.allowedHosts,
      password: bootstrap.password,
      sessionSecret: bootstrap.sessionSecret,
      publicUrl: bootstrap.publicUrl,
      redirectPort: 8765,
      meta: {},
      youtube: {},
      linkedin: {},
      links: {},
      storage: {},
      ai: { anthropic: {}, openai: {}, gemini: {}, google: {}, elevenlabs: {}, edit: {} },
    };
    // Legacy alias some modules still read.
    Object.defineProperty(s, "openai", { get: () => s.ai.openai, enumerable: false, configurable: true });
    for (const field of SETTINGS_SCHEMA) setPath(s, field.path, coerce(field, defaultOf(field, id)));
    settingsByApp.set(id, s);
  }
  return settingsByApp.get(id);
}
export const forgetSettings = (id) => settingsByApp.delete(id);
export const settings = appProxy(() => settingsFor(currentAppId()));

export function relLibrary(abs) {
  return path.relative(paths.library, abs).split(path.sep).join("/");
}

export function absLibrary(rel) {
  const abs = path.resolve(paths.library, rel);
  if (abs !== paths.library && !abs.startsWith(paths.library + path.sep)) {
    throw new Error(`Path is outside the Studio library: ${rel}`);
  }
  return abs;
}

export function exists(p) {
  return existsSync(p);
}
