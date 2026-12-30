// Turns a post's caption text into what each platform gets: language order,
// link with UTM tags (no pixels on our site, so the platform's own click counts
// are the measure), hashtags within limits, and the lines the rules require
// (exam disclaimer, AI disclosure).
import { brand, has } from "./brand.mjs";
import { settings } from "./config.mjs";
import { countHashtags, HASHTAG_RE, PLATFORM_LIMITS, xLength } from "./rules.mjs";
import { staleDates } from "./sendDate.mjs";
import { HASHTAG_COUNT, hashtagsFor, YOUTUBE_TAGS } from "./hashtags.mjs";

// WhatsApp shows every URL in full (no link text) and counts no clicks, so links there are
// short: the page without utm tags, and the app through skillstar.in/go/<platform>/<post>,
// which the site's CloudFront function (cdn.tf) redirects to Play with the same referrer.
const SHORT_LINKS = new Set(["whatsapp"]);
// Other websites don't have /go/ redirects (profile.goLinks): there WhatsApp gets the plain store link.
const goLink = (platform) => SHORT_LINKS.has(platform) && brand.goLinks;

// `path`: the post's own page (e.g. /exam-prep/imo/class-5), else the landing page.
export function landingUrl(platform, postId, path) {
  if (!settings.siteUrl) return "";
  const u = new URL(path || settings.landingPath, settings.siteUrl);
  if (SHORT_LINKS.has(platform)) return u.toString();
  u.searchParams.set("utm_source", platform);
  u.searchParams.set("utm_medium", "social");
  if (postId) u.searchParams.set("utm_campaign", postId);
  return u.toString();
}

// The Android app's Play listing. Play Console reads utm tags from `referrer` (install
// referrer), so installs show up per platform and post like the website's clicks do.
export function playStoreUrl(platform, postId) {
  if (!brand.app.playUrl) return "";
  if (goLink(platform)) {
    return new URL(`/go/${platform}${postId ? `/${encodeURIComponent(postId)}` : ""}`, settings.siteUrl).toString();
  }
  if (SHORT_LINKS.has(platform)) return brand.app.playUrl;
  const u = new URL(brand.app.playUrl);
  const ref = new URLSearchParams({ utm_source: platform, utm_medium: "social" });
  if (postId) ref.set("utm_campaign", postId);
  u.searchParams.set("referrer", ref.toString());
  return u.toString();
}

// The iPhone app's App Store listing. Apple's campaign token (`ct`, max 40 characters) shows
// per platform and post in App Analytics, like the Play referrer. No provider token (`pt`).
export function appStoreUrl(platform, postId) {
  if (!brand.app.appStoreUrl) return "";
  if (goLink(platform)) {
    return new URL(`/go/ios/${platform}${postId ? `/${encodeURIComponent(postId)}` : ""}`, settings.siteUrl).toString();
  }
  if (SHORT_LINKS.has(platform)) return brand.app.appStoreUrl;
  const u = new URL(brand.app.appStoreUrl);
  u.searchParams.set("ct", `${platform}${postId ? `_${postId}` : ""}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40));
  return u.toString();
}

// Instagram captions can't hold links, so there it's "search for us on Google Play / the App Store".
// Only the stores the app is in.
function appLine(platform, postId, lang) {
  const { name, playUrl, appStoreUrl: iosUrl } = brand.app;
  const ml = lang === "ml";
  if (platform === "instagram") {
    return [
      playUrl && (ml ? `📱 Android ആപ്പ്: Google Play-ൽ "${name}" എന്ന് തിരയൂ` : `📱 Android app: search "${name}" on Google Play`),
      iosUrl && (ml ? `🍎 iPhone ആപ്പ്: App Store-ൽ "${name}" എന്ന് തിരയൂ` : `🍎 iPhone app: search "${name}" on the App Store`),
    ].filter(Boolean).join("\n");
  }
  return [
    playUrl && `${ml ? "📱 Android ആപ്പ്" : "📱 Get the Android app"}: ${playStoreUrl(platform, postId)}`,
    iosUrl && `${ml ? "🍎 iPhone ആപ്പ്" : "🍎 Get the iPhone app"}: ${appStoreUrl(platform, postId)}`,
  ].filter(Boolean).join("\n");
}

/** The app's own standing line (Ludo: "Gold has no cash value"), when the post's words call for it. */
function standingLine(post, base, lang) {
  if (!brand.disclaimer.en || !brand.disclaimerWhen) return "";
  const words = [base, post.title, ...(post.onImageText || [])].join(" ");
  if (!new RegExp(brand.disclaimerWhen, "i").test(words) || /no\s+cash\s+value/i.test(base)) return "";
  return lang === "ml" ? brand.disclaimer.ml || brand.disclaimer.en : brand.disclaimer.en;
}

/** Who made the video, when it's a creator's: ads must say so (ASCI, FTC, the platforms). */
export const DISCLOSURES = {
  paid: "#ad Paid partnership.",
  gifted: "#ad The creator got free access to the app.",
  team: "Made by our own team.",
};
const disclosureLine = (post) => DISCLOSURES[post.disclosure] || "";

// X: 280 characters, so its own short text, one link and up to 3 tags. The words give way first.
function composeX(post, lang) {
  const own = langText(post.captions?.x || post.captions?.default, lang).trim();
  const base = keepHashtags(own, 0);
  const url = landingUrl("x", post.id, post.linkPath) || playStoreUrl("x", post.id);
  const required = [disclosureLine(post), standingLine(post, base, lang), post.aiPresenter ? "AI-generated presenter." : post.aiVoice ? "AI-generated voice." : "", url].filter(Boolean);
  const tags = hashtagsFor(post, 2).map((t) => `#${t}`).join(" ");
  const build = (words, withTags) => [words, ...required, withTags ? tags : ""].filter(Boolean).join("\n\n");
  if (xLength(build(base, true)) <= 280) return build(base, true);
  if (xLength(build(base, false)) <= 280) return build(base, false);
  let words = base;
  while (words && xLength(build(`${words}…`, false)) > 280) words = words.slice(0, -1).trimEnd();
  return build(`${words}…`, false);
}

function langText(field, lang) {
  if (!field) return "";
  if (typeof field === "string") return field;
  if (lang === "ml") return field.ml || field.en || "";
  if (lang === "both") return [field.ml, field.en].filter(Boolean).join("\n\n");
  return field.en || field.ml || "";
}

// The owner's hand edit of one platform's whole text (drawer → "What each platform gets"),
// posted exactly as written; it still goes through the copy check like any caption.
// YouTube's is { title, description }, the others a string. Blank = automatic.
export function captionOverride(post, platform) {
  const o = post?.captionOverrides?.[platform];
  if (platform === "youtube") {
    const title = typeof o?.title === "string" ? o.title.trim() : "";
    const description = typeof o?.description === "string" ? o.description.trim() : "";
    return title || description ? { title, description } : null;
  }
  return typeof o === "string" && o.trim() ? o.trim() : null;
}

// Keeps the first `keep` hashtags of a text and turns the rest into plain words, so tags the
// writer put in the caption itself never take a platform past its limit (WhatsApp: none).
function keepHashtags(text, keep) {
  let n = 0;
  return text.replace(HASHTAG_RE, (tag) => (n++ < keep ? tag : tag.slice(1)));
}

export function composeCaption(post, platform) {
  const own = captionOverride(post, platform);
  if (own && platform !== "youtube") return own;
  const lang = post.captionLang || post.lang || "en";
  if (platform === "x") return composeX(post, lang);
  const c = post.captions || {};
  const limitTags = PLATFORM_LIMITS[platform]?.hashtags;
  let base = langText(c[platform] || c.default, lang).trim();
  if (limitTags != null && countHashtags(base) > limitTags) base = keepHashtags(base, limitTags);
  const said = disclosureLine(post);
  const parts = [base];
  if (said) parts.push(said);

  const standing = standingLine(post, base, lang);
  if (standing) parts.push(standing);

  if (has("exams") && (post.examNamed || post.needsDisclaimer)) {
    parts.push(lang === "ml" ? brand.examDisclaimer.ml : lang === "both" ? `${brand.examDisclaimer.ml}\n${brand.examDisclaimer.en}` : brand.examDisclaimer.en);
  }
  if (post.aiPresenter) {
    const line = {
      en: "This video uses an AI-generated presenter.",
      ml: "ഈ വീഡിയോയിലെ അവതരണം AI നിർമ്മിതമാണ്.",
    };
    parts.push(lang === "ml" ? line.ml : lang === "both" ? `${line.ml}\n${line.en}` : line.en);
  }

  if (post.aiVoice && !post.aiPresenter) {
    const line = { en: "The voice-over in this video is AI-generated.", ml: "ഈ വീഡിയോയിലെ ശബ്ദം AI നിർമ്മിതമാണ്." };
    parts.push(lang === "ml" ? line.ml : lang === "both" ? `${line.ml}\n${line.en}` : line.en);
  }

  const url = landingUrl(platform, post.id, post.linkPath);
  if (platform === "instagram") parts.push(!brand.site ? "" : lang === "ml" ? `🔗 ലിങ്ക് ബയോയിൽ: ${brand.site}` : `🔗 Link in bio: ${brand.site}`);
  else if (url) parts.push(`👉 ${url}`);
  parts.push(appLine(platform, post.id, lang));

  // Every post gets suitable tags (src/hashtags.mjs), even one written without any.
  // Tags already in the post's own words count too: only the room left is filled.
  const count = HASHTAG_COUNT[platform] ?? 5;
  const tagRoom = Math.max(0, (limitTags ?? count) - countHashtags(base) - countHashtags(said));
  const tags = hashtagsFor(post, Math.min(count, tagRoom));
  if (tags.length) parts.push(tags.map((t) => `#${t}`).join(" "));

  // Over the limit: shorten the post's own words, never the required lines or the links.
  const limit = PLATFORM_LIMITS[platform]?.caption;
  const text = parts.filter(Boolean).join("\n\n");
  if (!limit || text.length <= limit) return text;
  const room = Math.max(0, parts[0].length - (text.length - limit) - 1);
  return [parts[0].slice(0, room).trimEnd() + "…", ...parts.slice(1)].filter(Boolean).join("\n\n");
}

export function composeYouTube(post) {
  const own = captionOverride(post, "youtube");
  if (own) {
    const auto = composeYouTube({ ...post, captionOverrides: undefined });
    return { ...auto, title: own.title || auto.title, description: own.description || auto.description };
  }
  const lang = post.captionLang || post.lang || "en";
  const yt = post.captions?.youtube || {};
  let title = langText(yt.title || post.title, lang === "both" ? "en" : lang).split("\n")[0].trim();
  if (!/#shorts/i.test(title) && post.kind === "video" && title.length < 90) title = `${title} #Shorts`;
  title = title.slice(0, 100);
  const description = composeCaption({ ...post, captions: { ...post.captions, youtube: yt.description || post.captions?.default } }, "youtube");
  return { title, description, tags: hashtagsFor(post, YOUTUBE_TAGS) };
}

/** A "What's on" post names offers and dates: what would be out of date when it goes out (its time, or now if that has passed). */
export function staleWhatsOn(post) {
  if (post.theme !== "whatson") return [];
  const captions = (post.platforms || []).map((p) => (p === "youtube" ? composeYouTube(post).description : composeCaption(post, p)));
  return staleDates([...captions, ...(post.onImageText || [])].join("\n"), { at: Math.max(Date.parse(post.date) || 0, Date.now()) });
}
