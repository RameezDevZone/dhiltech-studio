// The weekly plan of an app without SkillStar's content modules: from its profile (plan.goal,
// plan.pillars, plan.week, plan.themes), so a new app needs no code. A slot is
// {id, day 0-6, time, pillar, kind, template, platforms, action, rotate, title, brief}; `{topic}`
// takes the week's turn from plan.themes[rotate]. An app without a week gets DEFAULT_WEEK.
// SkillStar's own plan is src/socialPlan.mjs; planner.mjs and planStore.mjs pick between the two.
import { brand } from "./brand.mjs";
import { settings } from "./config.mjs";
import { istAt, weekdayOf } from "./dates.mjs";
import { PROFILE_KIT } from "./socialPlan.mjs";

export const DEFAULT_PILLARS = [
  { id: "tips", icon: "💡", label: "Useful tips", share: 40, goal: "Saves and shares", what: "One thing people can use today, whether or not they have the app.", templates: ["tip", "steps"] },
  { id: "demo", icon: "📱", label: "See it in action", share: 40, goal: "Installs", what: "One real screen or one short phone recording: one feature, one benefit.", templates: ["spotlight", "reel"] },
  { id: "talk", icon: "💬", label: "Talk with people", share: 20, goal: "Comments", what: "A real question about the problem the app solves, or something new in it.", templates: ["tip", "poll"] },
];

export const DEFAULT_WEEK = [
  { id: "mon-tip", day: 1, time: "18:30", pillar: "tips", kind: "image", template: "tip", platforms: ["instagram", "facebook"], action: "Save it", rotate: "facts", title: "Tip of the week", brief: "One honest, useful tip for the audience. Connect it to this fact only if it fits: {topic}" },
  { id: "wed-demo", day: 3, time: "19:00", pillar: "demo", kind: "video", template: "reel", platforms: ["instagram", "facebook", "youtube"], action: "Try it", rotate: "facts", title: "Reel: see it in action", brief: "A 12-20 second reel. Use a phone recording when there is one, hook in the first second, end card last. Show: {topic}" },
  { id: "sat-talk", day: 6, time: "11:00", pillar: "talk", kind: "image", template: "spotlight", platforms: ["instagram", "facebook"], action: "Answer in the comments", rotate: "facts", title: "Feature of the week", brief: "One feature on one real screen, with a question people like answering. The feature: {topic}" },
];

const ICONS = ["💡", "📱", "🏛️", "👨‍👩‍👧", "🆕", "⭐", "🎯"];
export const pillars = () => (brand.plan.pillars.length ? brand.plan.pillars : DEFAULT_PILLARS).map((p, i) => ({ icon: ICONS[i % ICONS.length], share: 0, goal: "", what: "", templates: [], ...p }));
export const weekSlots = () => (brand.plan.week.length ? brand.plan.week : DEFAULT_WEEK);

/** The week's turn from a list of topics ("facts" = the app's facts). */
export function topicFor(slot, week) {
  const list = slot.rotate === "facts" ? brand.facts : brand.plan.themes?.[slot.rotate] || [];
  return list.length ? list[((week % list.length) + list.length) % list.length] : "";
}

const fill = (text, topic) => String(text || "").replaceAll("{topic}", topic || "what the app does best").trim();

/** The idea posts one date gets, in time order. `days` = confirmed important days that week. */
export function genericPosts(ymd, { week, days = [], series = {} }, { langs = "en", time, platforms } = {}) {
  const wd = weekdayOf(ymd);
  const slots = weekSlots().filter((s) => s.day === wd).map((s) => ({ ...s }));
  for (const d of days.filter((x) => x.date === ymd && x.tier === "major")) {
    slots.push({ id: "day-wishes", time: "09:00", pillar: "day", kind: "image", template: brand.features.includes("heritage") ? "heritage" : "tip", platforms: ["instagram", "facebook", "whatsapp"], title: `${d.name} wishes`, brief: `A short, warm greeting for ${d.name}${d.note ? ` (${d.note})` : ""}. No offer, no selling, nothing religious beyond the greeting itself.` });
  }
  return slots.sort((a, b) => a.time.localeCompare(b.time)).map((slot) => {
    const topic = topicFor(slot, week);
    return {
      title: fill(slot.title, topic).slice(0, 90),
      theme: slot.pillar,
      slot: slot.id,
      contentId: null,
      brief: `${fill(slot.brief, topic)}${slot.action ? ` The one action to ask for: ${slot.action}.` : ""} Template: ${slot.template}.`,
      date: istAt(ymd, time || slot.time),
      platforms: platforms || slot.platforms,
      kind: slot.kind,
      lang: langs,
      captionLang: langs,
      examNamed: null,
      linkPath: slot.linkPath,
      action: slot.action || null,
      series: slot.series ? { name: slot.series, number: (series[slot.id] || 0) + 1 } : null,
      wantsPoll: !!slot.poll,
      status: "idea",
      by: "planner",
    };
  });
}

const hasStores = () => !!(brand.app.playId || brand.app.appStoreId);

export function genericChecklist() {
  const A = "1 · Accounts";
  const B = "2 · Studio";
  const C = "3 · Before telling anyone";
  const W = "Every week";
  return [
    { id: "accounts", phase: A, text: `Open Instagram (Business), a Facebook Page and a YouTube Brand Account for ${brand.name}: one name, one picture, one link. Turn on two-factor sign-in.` },
    { id: "bios", phase: A, text: "The bio says who it's for and why to follow, with the website or store link." },
    { id: "connect-meta", phase: B, text: "Connections: Instagram + Facebook connected.", auto: "connected:instagram_facebook" },
    { id: "connect-youtube", phase: B, text: "Connections: YouTube connected.", auto: "connected:youtube" },
    { id: "links", phase: B, text: "Settings: profile links filled in (Instagram, Facebook, YouTube).", auto: "links" },
    { id: "profile-kit", phase: B, text: "Profile picture and covers made (below) and uploaded.", auto: "profileKit" },
    { id: "facts", phase: B, text: "All apps → this app: facts, audience and voice are right. The AI may only claim what the facts say.", auto: "facts" },
    ...(hasStores() ? [{ id: "aso", phase: B, text: "Store (ASO) tab: the listing is saved, scores 80 or more and has target keywords.", auto: "aso" }] : []),
    { id: "first-grid", phase: C, text: "Publish 6-9 posts first, so a visitor sees a full profile." },
    { id: "phone-reel", phase: C, text: "Phone studio: record three short clips of the app; they carry the reels." },
    { id: "weekly-plan", phase: W, text: "Calendar: make this week's posts, read each one, approve." },
    { id: "replies", phase: W, text: "Comments: reply to people, ideally within a day." },
    { id: "review", phase: W, text: "Results: what worked, and one thing to test next." },
    ...(hasStores() ? [{ id: "aso-ranks", phase: W, text: "Store (ASO): check keyword positions. Change one thing at a time and log it as an experiment." }] : []),
  ];
}

const site = () => settings.siteUrl || brand.siteUrl || "";

export function genericPlanView() {
  const all = pillars();
  return {
    updated: "",
    generic: true,
    goal: brand.plan.goal || `More of the right people finding ${brand.name}. Every post is useful or fun on its own and asks for one thing.`,
    audiences: [{ id: "main", label: "Who it's for", detail: brand.audience }],
    identity: { name: brand.name, handle: "", website: site(), bio: brand.description, email: brand.supportEmail },
    accounts: [],
    later: [],
    profileKit: PROFILE_KIT,
    pillars: all,
    week: weekSlots().map((s) => ({ ...s, title: fill(s.title, topicFor(s, 0)), brief: fill(s.brief, topicFor(s, 0)), actionLabel: s.action || "" })),
    actions: {},
    growth: [],
    reviewGuide: [],
    partnerPitch: `Hi {name}! I'm with ${brand.name}${brand.site ? ` (${brand.site})` : ""}. ${brand.description} Would you like to make a post together? We make it, you check it, and it shows on both pages. No cost either way.`,
    challenge: [],
    days: [],
    whatsOnEvergreen: [],
    sunday: "",
    frequency: [],
    formats: [],
    times: [],
    captions: ["A hook line first, then two or three short lines, then one action.", "3 to 5 hashtags; the Studio adds the links and the tags.", "Never ask for likes, shares, tags or \"comment YES\"."],
    leads: [],
    seasons: [],
    paid: [],
    rules: ["Only claims from the app's facts.", "No urgency, no guarantees, no \"best\" or \"No. 1\".", "Reviews and testimonials only from real people who agreed; never invented.", ...(brand.disclaimer.en ? [brand.disclaimer.en] : [])],
    checklist: genericChecklist(),
  };
}

export const GENERIC_DAY_SYSTEM = () => `You plan ONE day of social media posts for ${brand.name}: ${brand.description}
Audience: ${brand.audience}
The owner wrote a note for this day: follow it. You get the day's planned slots (time, format, platforms, a brief). Keep the slots unless the note asks otherwise; rewrite their briefs around the note. You may add at most 2 extra posts.
Rules: only claims from these facts: ${brand.facts.join(" ")} No countdowns or urgency, no guarantees, no "best". Never invent a feature, a number or a testimonial.
Reply with ONLY one JSON object: {"posts": [{"slot": "<slot id, or extra>", "time": "HH:MM", "title": "≤ 80 characters", "brief": "what to make, for the maker", "kind": "image|carousel|video", "template": "<template>", "platforms": ["instagram", ...]}], "content": [], "notes": "one line for the owner"}`;
