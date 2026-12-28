// Every post gets suitable hashtags (owner's request 2026-11-23): the app's own tag first, then the tags
// the post was written with (the AI writer's, Claude's or the owner's), then tags worked out from
// the post itself (the exam it names, the class, the subject, its slot's pillar, the important day,
// the language) and a parent-audience tag, up to each platform's count. Only fixed words or the
// post's own fields become tags, so nothing here can name an exam the post doesn't already name
// (and that post carries the not-affiliated line).
import { brand, has } from "./brand.mjs";
import { CHALLENGE_SLOTS, DAY_SLOTS, TALENT_SLOTS, WEEK } from "./socialPlan.mjs";

// How many each platform gets: Instagram allows 5 per post or reel since December 2025; on
// Facebook and LinkedIn a few work best; YouTube shows the first 3 above the title and ignores
// them all past 15; WhatsApp messages go 1:1 to the owner's phones, where tags do nothing.
export const HASHTAG_COUNT = { instagram: 5, facebook: 3, linkedin: 4, youtube: 5, whatsapp: 0, x: 2 };
export const YOUTUBE_TAGS = 15; // the video's search tags (not shown), not the description

const SLOT_PILLAR = Object.fromEntries(
  [...WEEK, ...Object.values(CHALLENGE_SLOTS), ...Object.values(DAY_SLOTS), ...Object.values(TALENT_SLOTS)].map((s) => [s.id, s.pillar]),
);

const PILLAR_TAGS = {
  puzzle: ["BrainTeaser", "PuzzleTime"],
  tricks: ["StudyTips", "SmartLearning"],
  demo: ["LearningApp", "LearnThroughPlay"],
  blog: ["ParentingTips", "StudyTips"],
  gk: ["GeneralKnowledge", "FunFacts"],
  exam: ["ExamPrep", "CompetitiveExams"],
  whatson: ["LearnThroughPlay", "KidsLearning"],
  talent: ["TalentExam", "ExamPrep"],
};
const CHALLENGE_TAGS = ["PuzzleChallenge", "BrainTeaser"];

const SUBJECTS = [
  [/\bmath(s|ematics)?\b/i, "MathsForKids", "MathsTricks"],
  [/\bscience\b/i, "ScienceForKids", "ScienceFacts"],
  [/\benglish\b/i, "EnglishForKids", "EnglishGrammar"],
  [/\breasoning\b/i, "LogicalReasoning", "LogicalReasoning"],
  [/\b(gk|general knowledge)\b/i, "GeneralKnowledge", "GeneralKnowledge"],
];

const OLYMPIADS = /olympiad|^(IMO|NSO|IEO|NCO|IGKO|ICSO|IAIO|ISSO|IOM|IOS|IOEL|NSTSE|SOF)$/i;

/** A tag without the "#": letters (with Malayalam vowel signs), digits and _ only. */
export const cleanTag = (t) => String(t || "").replace(/^#+/, "").replace(/[^\p{L}\p{M}\p{N}_]/gu, "");

/** Tags worked out from the post itself, most specific first. */
export function autoHashtags(post = {}) {
  if (!has("exams")) return [...String(post.theme || "").split(/\s+/), ...brand.hashtags.audience].map(cleanTag).filter((t) => t.length > 2);
  const tags = [];
  const pillar = SLOT_PILLAR[post.slot] || null;
  const words = [post.title, post.theme, post.series].filter(Boolean).join(" ");

  if (post.examNamed) {
    for (const exam of String(post.examNamed).split(/\s*\/\s*/)) {
      tags.push(exam);
      if (OLYMPIADS.test(exam.trim())) tags.push("OlympiadPrep");
    }
  }

  // One class only: a band like "Class 3-5" gets no class tag.
  const cls = /\b(?:class|std\.?|grade) ?(\d{1,2})\b(?! ?[-–] ?\d)/i.exec(words);
  const kg = /\b(LKG|UKG)\b/i.exec(words);
  if (cls) tags.push(`Class${cls[1]}`);
  else if (kg) tags.push(kg[1].toUpperCase());

  // An important day's wishes or reel: the day's own name (e.g. #ChildrensDay).
  if (post.slot === "day-wishes" || post.slot === "day-reel") {
    const day = String(post.title || "").replace(/\s*(wishes|:.*)$/i, "").trim();
    if (day) tags.push(day.replace(/['’]s\b/g, "s").replace(/\b\w/g, (c) => c.toUpperCase()));
  }

  for (const [re, tag, trickTag] of SUBJECTS) {
    if (re.test(words)) {
      tags.push(pillar === "tricks" ? trickTag : tag);
      break;
    }
  }

  if (post.challengeId || String(post.slot || "").startsWith("challenge-")) tags.push(...CHALLENGE_TAGS);
  if (pillar && PILLAR_TAGS[pillar]) tags.push(...PILLAR_TAGS[pillar]);
  if (post.captionLang === "ml" || post.captionLang === "both") tags.push("Kerala");
  tags.push(...brand.hashtags.audience);
  return tags.map(cleanTag).filter(Boolean);
}

/** #SkillStar, the post's own tags, then the worked-out ones: unique (ignoring case), at most `count`. */
export function hashtagsFor(post = {}, count = 5) {
  const seen = new Set();
  const out = [];
  if (!count || count <= 0) return out;
  for (const t of [brand.hashtags.brand, ...(post.hashtags || []).map(cleanTag), ...autoHashtags(post)]) {
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= count) break;
  }
  return out;
}
