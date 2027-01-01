// Where a video or a text may run: the platforms' own limits, as pure rules. Checked against Google's
// App campaign specs on 2027-01-01 (docs/ads.md has the pages). Limits change: the platform's page wins.
import { brand } from "../brand.mjs";
import { checkCopy } from "../rules.mjs";

const SLACK = 0.1; // an MP4's sound often ends a few hundredths after its picture
export const SHAPES = { "16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1, "4:5": 4 / 5 };
export const shapeOf = (w, h) => Object.keys(SHAPES).find((k) => h && Math.abs(w / h / SHAPES[k] - 1) < 0.02) || "other";

const youtube = true;
export const PLACES = [
  { id: "google-app", group: "Google", label: "Google App campaign", shapes: ["16:9", "9:16", "1:1"], min: 10, max: 60, youtube },
  { id: "yt-bumper", group: "Google", label: "YouTube bumper", shapes: ["16:9", "9:16", "1:1"], max: 6, youtube },
  { id: "yt-nonskip", group: "Google", label: "YouTube, can't be skipped", shapes: ["16:9", "9:16", "1:1"], max: 15, youtube },
  { id: "yt-shorts", group: "Google", label: "YouTube Shorts", shapes: ["9:16"], max: 60, youtube },
  { id: "meta-reels", group: "Meta", label: "Facebook and Instagram Reels, Stories", shapes: ["9:16"] },
  { id: "meta-feed", group: "Meta", label: "Facebook and Instagram feed", shapes: ["1:1", "4:5"] },
];
/** For one file: each place, whether it fits, and if not why. `todo` = it fits once that is done. */
export function placesFor({ shape, seconds, youtube: link }) {
  return PLACES.map((p) => {
    const why = [];
    if (!p.shapes.includes(shape)) why.push(`needs ${p.shapes.join(" or ")}`);
    if (p.min && seconds < p.min - SLACK) why.push(`needs at least ${p.min} seconds`);
    if (p.max && seconds > p.max + SLACK) why.push(`${p.max} seconds at most`);
    return { id: p.id, group: p.group, label: p.label, ok: !why.length, why: why.join(", "), todo: !why.length && p.youtube && !link ? "Put it on YouTube first and paste its link." : "" };
  });
}

// ── Texts ───────────────────────────────────────────────────────────────────
export const TEXTS = {
  headlines: { label: "Headlines", platform: "Google", max: 30, count: 5 },
  descriptions: { label: "Descriptions", platform: "Google", max: 90, count: 5 },
  primary: { label: "Text above the video", platform: "Facebook and Instagram", max: 125, count: 5 },
  metaHeadlines: { label: "Headlines", platform: "Facebook and Instagram", max: 40, count: 5 },
};
/** Characters as the ad platforms count them: a vowel sign counts, an emoji is one. */
export const length = (s) => [...String(s || "")].length;

export function cleanTexts(input = {}) {
  return Object.fromEntries(Object.entries(TEXTS).map(([k, { count, label, platform }]) => {
    const list = (Array.isArray(input[k]) ? input[k] : []).map((t) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 500)).filter(Boolean);
    if (list.length > count) throw new Error(`${platform}: ${count} ${label.toLowerCase()} at most.`);
    return [k, list];
  }));
}

// A paid advert is judged harder than a post: an ad about game money lands among gambling adverts.
// "Coin" isn't here: that's what many players call a Ludo piece.
const GAME_MONEY = /\b(gold|cowr(?:y|ies)|entry\s+fees?|win(?:s|ning|nings|ners?)?|won|earn\w*|cash|prizes?)\b/i;
const gameMoney = () => brand.copyRules.sets.includes("virtual-currency");

/** Every problem in a creative's words, each with its place: [{ field, index, level: "e" | "w", message }]. */
export async function checkTexts({ hook = "", texts = {} } = {}) {
  const lines = [...(hook ? [{ field: "hook", index: 0, text: hook }] : []), ...Object.keys(TEXTS).flatMap((field) => (texts[field] || []).map((text, index) => ({ field, index, text })))];
  const out = [];
  for (const { field, index, text } of lines) {
    const say = (level, message) => out.push({ field, index, level, message });
    const max = TEXTS[field]?.max;
    if (max && length(text) > max) say("e", `${length(text)} characters, ${max} at most.`);
    const r = await checkCopy({ texts: [text] });
    for (const x of r.errors) say("e", `${x.message}${x.match ? ` (“${x.match}”)` : ""}`);
    const money = gameMoney() && text.match(GAME_MONEY);
    if (money && !r.errors.length) say("e", `“${money[0]}” in an advert makes the game look like gambling. Talk about the games and who plays them.`);
    for (const x of r.warnings.filter((w) => !(money && ["earn", "currency-disclaimer"].includes(w.rule)))) say("w", `${x.message}${x.match ? ` (“${x.match}”)` : ""}`);
    if (field === "headlines" && text.includes("!")) say("w", "Google refuses headlines with an exclamation mark.");
    if (TEXTS[field]?.platform === "Google" && /\p{Extended_Pictographic}/u.test(text)) say("w", "Google asks for no emoji in ad texts.");
  }
  return out;
}
