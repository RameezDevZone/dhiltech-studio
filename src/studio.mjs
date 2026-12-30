// High-level operations shared by the MCP tools (Claude) and the review page (you).
import { brand, FORMATS, VIDEO_FORMATS, has, moodNames } from "./brand.mjs";
import { captionOverride, composeCaption, composeYouTube, staleWhatsOn } from "./captions.mjs";
import { settings } from "./config.mjs";
import { advertisable, findExam, liveError, loadBlog, loadCatalog, loadChallenges, loadClaims, loadGuides, loadLive, loadNewsletters, loadTalentExams, loadTalentResults } from "./facts.mjs";
import { contentBrief, postGate } from "./content.mjs";
import { utcMs } from "./dates.mjs";
import { upcomingDays } from "./importantDays.mjs";
import { connected as skillstarConnected } from "./skillstar.mjs";
import { librarySummary, listAssets } from "./library.mjs";
import { peopleSummary } from "./people.mjs";
import { connections } from "./publish/index.mjs";
import { createPost, getPost, listPosts, updatePost } from "./queue.mjs";
import { checkCopy } from "./rules.mjs";
import { nextFreeDay } from "./searchGaps.mjs";
import { ACTIONS, CAPTIONS, FORMATS_GUIDE, GROWTH, PILLARS, planView, RULES as PLAN_RULES } from "./socialPlan.mjs";
import { postersFor } from "./templates/posters.mjs";
import { genericPlanView } from "./genericPlan.mjs";

export async function brief() {
  if (!has("content")) return genericBrief();
  const claims = await loadClaims();
  const catalog = await loadCatalog();
  const exams = catalog.families.map((f) => ({
    name: f.name,
    slug: f.slug,
    classes: f.classes?.length ? `${f.classes[0]}${f.classes.length > 1 ? ` – ${f.classes.at(-1)}` : ""}` : "",
    mockTests: f.mockTestCount,
    topics: f.topicCount,
    downloads: f.downloadCount,
    advertisable: advertisable(f),
  }));
  const recent = (await listPosts())
    .filter((p) => p.date && Date.parse(p.date) > Date.now() - 21 * 86400000)
    .map((p) => ({ id: p.id, date: p.date, title: p.title, theme: p.theme, status: p.status }));
  const shots = (await listAssets({ latestOnly: true, limit: 400 })).filter((a) => a.source === "web" || a.source === "app");
  return {
    brand: {
      name: brand.name,
      tagline: brand.tagline,
      promise: brand.promise,
      site: brand.site,
      landing: `${settings.siteUrl}${settings.landingPath}`,
      app: { ...brand.app, note: "The app is live on Google Play (Android) and the App Store (iPhone). Every poster footer and reel end card draws both store badges, and every caption gets both links (Instagram: 'search on Google Play / the App Store'), all automatically: don't add them yourself. You may say 'on Android and iPhone' / 'get the app on Google Play or the App Store'." },
    },
    audience: "Parents of children from LKG to Class 12: families across India first, then Indian families in the Gulf (UAE, Saudi Arabia, Qatar, Oman, Kuwait, Bahrain). Children use the app, but posts always speak to their parents ('Can your child solve this?', never 'Hey kids!'): platforms are 13+, India's DPDP Act bars targeting children, and YouTube treats kid-directed videos as made for kids. Warm, encouraging, honest. English by default; Malayalam (or another Indian language) only when the owner asks.",
    claims: {
      description: claims.description,
      baba: claims.babaPoints,
      pillars: claims.pillars.map((p) => `${p.title}: ${p.text}`),
      parents: claims.parentPoints.map((p) => `${p.title}: ${p.text}`),
      steps: claims.steps.map((s) => `${s.title}: ${s.text}`),
      free: "Joining is free and new families get welcome credits. Priced content costs credits (never say everything is free, never give credits a rupee value).",
      curriculum: `${claims.curriculum.boards.map((b) => b.name).join(", ")} (${claims.curriculum.range}) is live: the syllabus topic by topic, with papers to download. Never say "coming soon", LKG/UKG or another state board, and check the exams list before promising mock tests for it.`,
    },
    exams,
    guides: (await loadGuides()).map((g) => ({ title: g.title, linkPath: `/guides/${g.slug}`, exams: (g.examFamilies || []).map((f) => f.name), description: g.description })),
    guidesNote: "Published parent guides on the website. When a post's topic is what a guide answers, link it (queue_post link_path = its linkPath): a guide is a better landing page than the home page.",
    ...(await communityBrief()),
    examsNote: "Only advertise exams with advertisable: true (they have tests, syllabus or downloads on live). Numbers are from the live catalog. TALLENTEX and ANTHE are competitors' exams: never in promotions.",
    rules: [
      "Talk to parents, never to children. No urgency, no countdowns, no 'limited time'.",
      "No promises of marks, ranks or results; no 'best'/'No. 1' without proof.",
      "Never imply an official link with exam organisers; posts that name an exam carry the not-affiliated line (added automatically).",
      "AI presenter videos are labelled on screen and in the caption (automatic when aiPresenter is true); an AI person never speaks as a real parent or child.",
      "No AI-invented realistic children. The owner's own children (people below, consent recorded) may appear as photos or cartoons with their first names, never with a school, address or location, and never with made-up results.",
      "Screens come only from the QA captures.",
      "Malayalam words are always drawn by Studio templates, never inside AI-generated images.",
      "Every caption is checked by check_copy; a post with errors can't be approved.",
      "The app is on Google Play and the App Store as 'SkillStar: The Exam Mentor': Studio adds both badges to every poster and reel and both links to every caption.",
    ],
    templates: Object.fromEntries(Object.entries(postersFor()).map(([k, v]) => [k, { description: v.description, fields: v.fields }])),
    moods: moodNames(),
    posterFormats: FORMATS,
    videoFormats: Object.keys(VIDEO_FORMATS),
    people: await peopleSummary(),
    peopleNote: "The owner (role parent) and their children. Posters: family template (hero) or `people` stickers on any template. Reels: person scenes (add `lines` for a talking UGC host with subtitles), sticker on screen scenes. Cartoons for most posts, real photos for a personal touch. A generated voice-over (make_voiceover) is disclosed automatically.",
    voice: { provider: settings.ai.voiceProvider },
    socialLinks: settings.links,
    socialPlan: {
      note: "The owner's social media plan (Plan tab; social_plan has all of it). plan_week fills idea slots from `week`; each idea's brief says the pillar, format and template.",
      pillars: PILLARS.map(({ id, label, share, goal, what, templates }) => ({ id, label, share, goal, what, templates })),
      week: planView().week.map(({ day, time, pillar, kind, template, platforms, action, series, poll }) => ({ day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day], time, pillar, kind, template, platforms, ...(action ? { action: ACTIONS[action].label } : {}), ...(series ? { series } : {}), ...(poll ? { storyPoll: true } : {}) })),
      formats: FORMATS_GUIDE,
      captions: CAPTIONS,
      rules: PLAN_RULES,
      growth: GROWTH.map(({ title, text }) => `${title}: ${text}`),
      resultsNote: "post_results says what worked last week and what to test next; comment_inbox holds comments waiting for a reply (draft with comment_reply_draft; only the owner sends).",
    },
    screens: shots.map((a) => ({ id: a.id, source: a.source, device: a.device, scene: a.scene, title: a.title, caption: a.caption, viewer: a.viewer })),
    library: await librarySummary(),
    recentPosts: recent,
    connections: await connections(),
    catalogFetched: catalog.fetchedAt ? new Date(catalog.fetchedAt).toISOString() : null,
    catalogError: catalog.error || null,
  };
}

/** studio_brief for every app but SkillStar: from its profile. */
async function genericBrief() {
  const plan = genericPlanView();
  const shots = (await listAssets({ latestOnly: true, limit: 400 })).filter((a) => ["web", "app", "phone"].includes(a.source));
  const recent = (await listPosts())
    .filter((p) => p.date && Date.parse(p.date) > Date.now() - 21 * 86400000)
    .map((p) => ({ id: p.id, date: p.date, title: p.title, theme: p.theme, status: p.status }));
  return {
    brand: { id: brand.id, name: brand.name, kind: brand.kind, description: brand.description, tagline: brand.tagline, promise: brand.promise, voice: brand.voice, site: brand.site, landing: settings.siteUrl ? `${settings.siteUrl}${settings.landingPath}` : "", app: brand.app },
    audience: brand.audience,
    facts: brand.facts,
    factsNote: "The only claims a post may make. If it isn't here, don't say it.",
    rules: [...plan.rules, "Every caption is checked by check_copy; a post with errors can't be approved.", "Store badges, links and the standing line are added by the Studio: don't add them.", "Words on pictures are drawn by the templates, never by an image AI."],
    blockedWords: [...brand.copyRules.blocked, ...brand.copyRules.competitors],
    templates: Object.fromEntries(Object.entries(postersFor()).map(([k, v]) => [k, { description: v.description, fields: v.fields }])),
    art: brand.art.map((a) => ({ id: a.id, label: a.label })),
    presets: brand.presets.map((p) => ({ id: p.id, name: p.name, template: p.template })),
    moods: moodNames(),
    posterFormats: FORMATS,
    videoFormats: Object.keys(VIDEO_FORMATS),
    people: await peopleSummary(),
    voice: { provider: settings.ai.voiceProvider },
    socialLinks: settings.links,
    socialPlan: { note: "From the app's profile. plan_week fills idea slots from `week`.", goal: plan.goal, pillars: plan.pillars, week: plan.week, captions: plan.captions },
    importantDays: await upcomingDays().catch(() => null),
    screens: shots.map((a) => ({ id: a.id, source: a.source, device: a.device, scene: a.scene, title: a.title, caption: a.caption })),
    library: await librarySummary(),
    recentPosts: recent,
    connections: await connections(),
  };
}

// ── SkillStar community (phase 4): challenges, newsletters, blog ─────────────
// Read from SkillStar's public API (and /studio/live with the token). Writing into SkillStar is
// drafts only (content.mjs, challenges.mjs); publishing is the owner's click. Newsletters are sent by
// SkillStar's backend to families who opted in (the Studio holds no parent emails).
const challengeOut = (c) => ({
  slug: c.slug,
  title: c.title,
  kind: c.kind,
  phase: c.phase,
  summary: c.summary,
  howToEnter: c.howToEnter,
  rules: c.rules,
  platforms: c.platforms || [],
  aiAllowed: !!c.aiAllowed,
  prizeCredits: c.prizeCredits,
  maxWinners: c.maxWinners,
  startsAt: c.startsAt,
  endsAt: c.endsAt,
  winners: c.winners,
  linkPath: `/challenges/${c.slug}`,
});

// SkillStar Talent Search Exam editions (SkillStar §29): facts only from the public API. Never
// the toppers (children): a post never names a child or invents a result.
const TALENT_LINK = "/talent-exam";
const istDate = (iso) =>
  iso ? new Date(/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : null;
export const talentExamOut = (e) => {
  const starts = (e.slots || []).map((s) => s.startsAt).filter(Boolean).sort();
  return {
    slug: e.slug,
    title: e.title,
    kind: e.kind || "quarterly",
    year: e.year || "",
    phase: e.phase,
    description: e.description,
    registrationOpensAt: e.registrationOpensAt,
    registrationClosesAt: e.registrationClosesAt,
    examDays: starts.length ? { first: istDate(starts[0]), last: istDate(starts[starts.length - 1]), slots: starts.length } : null,
    categories: (e.categories || []).map((c) => ({ name: c.name, classes: c.classes })),
    classes: (e.classes || []).map((c) => c.class),
    subjects: e.subjects || [],
    registrationFeeCredits: e.registrationFeeCredits,
    questionCount: e.questionCount,
    durationMinutes: e.durationMinutes,
    marking: { right: e.marksCorrect, wrong: -e.negativeMarks, blank: 0 },
    passPercent: e.passPercent,
    // "1st place: ₹1,000 cash prize", "4th to 10th places: 50 SkillStar credits" (exactly as SkillStar says).
    prizes: (e.prizes || []).map((p) => `${p.placesText}: ${p.text}`),
    prizeCredits: e.prizeCredits || [],
    certificates: "A SkillStar certificate for everyone who reaches the pass mark; a Certificate of Merit for every prize winner (in each category).",
    linkPath: TALENT_LINK,
  };
};

export async function community() {
  const [challenges, newsletters, blog, talentExams, live, talentResults] = await Promise.all([loadChallenges(), loadNewsletters(), loadBlog(), loadTalentExams(), loadLive().catch(() => null), loadTalentResults().catch(() => [])]);
  return {
    live,
    liveError: live ? null : liveError(),
    skillstarConnected: skillstarConnected(),
    talentResults,
    challenges: challenges.map(challengeOut),
    talentExams: talentExams.map(talentExamOut),
    newsletters: [...newsletters]
      .sort((a, b) => (utcMs(b.sentAt) || 0) - (utcMs(a.sentAt) || 0))
      .slice(0, 5)
      .map((n) => ({ subject: n.subject, preheader: n.preheader, sentAt: n.sentAt, linkPath: `/newsletter/${n.slug}` })),
    blog: blog.slice(0, 10).map((g) => ({ title: g.title, description: g.description, linkPath: `/blog/${g.slug}` })),
    site: settings.siteUrl,
    admin: {
      newNewsletter: `${settings.siteUrl}/admin/newsletters/new`,
      challenges: `${settings.siteUrl}/admin/challenges`,
      talentExams: `${settings.siteUrl}/admin/talent-exams`,
    },
  };
}

async function communityBrief() {
  const c = await community();
  return {
    challenges: c.challenges,
    challengesNote:
      "SkillStar's social challenges (upcoming, open, or judging = winners soon). A post may announce one: link its rules page (queue_post link_path = its linkPath). Take the title, how to enter, prize and dates ONLY from here, never invent or round them; the prize is in credits (never rupees). Say the dates plainly: no countdowns, no 'hurry' or 'last chance'. Speak to parents ('share your child's puzzle answer'), never to children. aiAllowed false = entries must be the family's own work. Winners are picked and given their codes by the team in SkillStar's admin panel, never in a post.",
    talentExams: c.talentExams,
    talentExamsNote:
      "The SkillStar Talent Search Exam (STSE): SkillStar's own online exam, three quarterly editions and one annual championship a year, in categories of classes (e.g. Grades 1-4, 5-7, 8-10, 11-12), each ranked separately. A post may announce an edition and link /talent-exam (link_path). Take dates, slots, categories, subjects, fee, marking and prizes ONLY from here; the fee and credit prizes are credits (never give credits a rupee value), cash or voucher prizes exactly as given. Everyone who reaches the pass mark gets a SkillStar certificate; every prize winner also gets a Certificate of Merit. While an edition is announced, the weekly plan has a Talent Exam poster (Thursday) and YouTube Short (Sunday). Say dates plainly: no countdowns, no 'hurry', no 'last seats'. Never promise a rank, a result or a certificate, never name or picture a winner or any child's result, and never call it an official or government exam. Speak to parents. Editions, papers and results are run in SkillStar's admin panel (Claude can draft them through SkillStar's MCP), never by the Studio.",
    newsletters: c.newsletters,
    blog: c.blog,
    live: c.live,
    liveNote:
      "What's live in SkillStar (GET /studio/live, aggregates only; null = the Studio token isn't set): festival bonuses / wishes banners (credits may be 0 = wishes only; credits never rupees), grand tests, class groups (a count), new tests and exams, invite credits. A 'What's on at SkillStar' post takes facts and dates only from here; no countdowns or urgency. talentResults = editions whose results are out: say only that results are out (never a child, a name or a score).",
    talentResults: c.talentResults,
    skillstarConnected: skillstarConnected(),
    content: await contentBrief().catch(() => []),
    contentNote:
      "The Content plan (📰 Content tab): SkillStar blog articles (Wed, Sat), a guide (Thu), the Sunday digest and the monthly challenge, each a SkillStar DRAFT the owner publishes / sends by clicking in the Studio. A social post for one links its linkPath and goes out only once that page is published. Claude may draft them (save_content_draft) but never publishes, sends or awards anything.",
    importantDays: await upcomingDays().catch(() => null),
    importantDaysNote:
      "Important days in the next 21 days (fixed dates + festival dates confirmed from Google's Holidays in India calendar or the owner; never guess a festival date). Each gets a wishes poster and a reel / YouTube Short about its story (talking to parents). `reminders` = major days without a wishes / bonus banner plan: tell the owner; the banner is a SkillStar draft the owner activates in the Plan tab.",
    communityNote:
      "Recent newsletter issues and blog posts on the website: a post can point to one (link_path = its linkPath, or /newsletter for the archive). Newsletters are written and sent by SkillStar (admin panel, or an AI app via SkillStar's MCP create_newsletter_draft) only to families who opted in: never ask for emails in a post.",
  };
}

/** ✨ Make a post for a challenge: an idea on the next free day before it closes, linking its rules page (never approved). */
export async function challengeIdea({ slug, by = "studio" }) {
  const c = (await loadChallenges()).find((x) => x.slug === slug);
  if (!c) throw new Error("That challenge isn't upcoming or open on SkillStar any more.");
  if (c.phase === "judging") throw new Error("Entries are closed for that challenge (judging).");
  const ends = utcMs(c.endsAt);
  const date = await nextFreeDay({ before: Number.isFinite(ends) ? ends : undefined });
  if (!date) throw new Error("No free day before this challenge closes: move a post or add it by hand.");
  const facts = challengeOut(c);
  return createPost({
    title: `Challenge: ${c.title}`.slice(0, 80),
    theme: "challenge",
    brief: `Announce SkillStar's ${c.kind || ""} challenge “${c.title}” to parents and link its rules page ${facts.linkPath}. Facts (use only these, never invent or change a prize, date or rule): ${JSON.stringify({ summary: facts.summary, howToEnter: facts.howToEnter, platforms: facts.platforms, aiAllowed: facts.aiAllowed, prizeCredits: facts.prizeCredits, maxWinners: facts.maxWinners, startsAt: facts.startsAt, endsAt: facts.endsAt })}. Prize in credits, never rupees. Dates said plainly: no countdown, no urgency. Speak to parents, not children. Template: whatever fits best (puzzle for a puzzle challenge).`,
    date,
    platforms: ["instagram", "facebook"],
    kind: "image",
    linkPath: facts.linkPath,
    status: "idea",
    by,
  });
}

/** ✨ Make a post for a Talent Exam edition: an idea on the next free day before registration closes (never approved). */
export async function talentExamIdea({ slug, by = "studio" }) {
  const e = (await loadTalentExams()).find((x) => x.slug === slug);
  if (!e) throw new Error("That Talent Exam edition isn't announced or open on SkillStar any more.");
  if (!["coming_soon", "registration_open"].includes(e.phase)) throw new Error("Registration for that edition has closed.");
  const closes = utcMs(e.registrationClosesAt);
  const date = await nextFreeDay({ before: Number.isFinite(closes) ? closes : undefined });
  if (!date) throw new Error("No free day before registration closes: move a post or add it by hand.");
  const { description, linkPath, ...facts } = talentExamOut(e);
  return createPost({
    title: `Talent Exam: ${e.title}`.slice(0, 80),
    theme: "talent-exam",
    brief: `Announce the ${e.title} to parents and link ${linkPath}. Facts (use only these, never invent or change a date, class, fee, mark or prize): ${JSON.stringify(facts)}. Announcement text from SkillStar: ${JSON.stringify((description || "").slice(0, 600))}. The fee and credit prizes are credits (never a rupee value for credits); cash or voucher prizes exactly as given. Everyone at the pass mark earns a SkillStar certificate; every prize winner also gets a Certificate of Merit. Dates said plainly: no countdown, no urgency, no 'last seats'. Never promise a rank, result or certificate; never name a child or a winner. Speak to parents, not children.`,
    date,
    platforms: ["instagram", "facebook"],
    kind: "image",
    linkPath,
    status: "idea",
    by,
  });
}

/**
 * ✨ Make a post about something live in SkillStar (Plan tab's community card): a festival
 * bonus / wishes banner, a grand test, new content, invite rewards or class groups. An idea on the
 * next free day (before it ends), facts only from /studio/live, never approved.
 */
export async function liveIdea({ kind, id, by = "studio" }) {
  const live = await loadLive();
  if (!live) throw new Error("SkillStar isn't connected (Settings → General → SkillStar Studio token), so the Studio can't see what's live.");
  const pick = {
    promotion: () => (live.promotions || []).find((p) => p.id === id),
    grandTest: () => (live.grandTests || []).find((g) => g.id === id),
    newContent: () => (live.newContent || [])[Number(id) || 0],
    referral: () => live.referral,
    classGroups: () => live.classGroups,
  }[kind];
  const fact = pick?.();
  if (!fact) throw new Error("That isn't live in SkillStar any more.");
  const ends = utcMs(fact.endsAt);
  const date = await nextFreeDay({ before: Number.isFinite(ends) ? ends : undefined });
  if (!date) throw new Error("No free day before it ends: move a post or add it by hand.");
  const what = {
    promotion: `SkillStar's ${fact.credits ? "festival bonus" : "wishes banner"} “${fact.title}”${fact.credits ? `: ${fact.credits} credits each family can claim from the banner in the app or website` : " (wishes only, no credits)"}`,
    grandTest: `the grand test “${fact.title}”${fact.examFamily ? ` (${fact.examFamily})` : ""} for ${(fact.classes || []).join(", ")}: free while it's live`,
    newContent: `new on SkillStar: ${fact.name}${fact.examFamily ? ` (${fact.examFamily})` : ""}`,
    referral: `invite rewards: both families get ${fact.inviteCredits} credits once the invited family has confirmed its email and taken a first test`,
    classGroups: `class groups: a teacher or parent makes a class with a code and children practise together (${fact.activeClasses} classes active)`,
  }[kind];
  const exam = kind === "newContent" || kind === "grandTest" ? await findExam(fact.examFamily || fact.name || "").catch(() => null) : null;
  const linkPath = exam?.slug && exam.live ? `/exam-prep/${exam.slug}` : undefined;
  return createPost({
    title: `What's on: ${fact.title || fact.name || (kind === "referral" ? "invite rewards" : "class groups")}`.slice(0, 80),
    theme: "whatson",
    brief: `A "What's on at SkillStar" post (whatson template, portrait + story) about ${what}. Facts from SkillStar (use only these, never invent or round them): ${JSON.stringify(fact)}. Credits never in rupees; dates said plainly (IST), no countdowns or urgency. Speak to parents.`,
    date,
    platforms: ["instagram", "facebook", "whatsapp"],
    kind: "image",
    ...(linkPath ? { linkPath } : {}),
    status: "idea",
    by,
  });
}

// Runs check_copy over every platform's composed caption (what will really go out).
export async function checkPost(id) {
  const post = await getPost(id);
  const errors = [];
  const warnings = [];
  const examsNamed = new Set();
  for (const platform of post.platforms) {
    let r;
    if (platform === "youtube") {
      const yt = composeYouTube(post);
      r = await checkCopy({ texts: [yt.description], title: yt.title, platform, aiPresenter: post.aiPresenter, examNamed: post.examNamed });
    } else {
      r = await checkCopy({ texts: [composeCaption(post, platform)], platform, aiPresenter: post.aiPresenter, examNamed: post.examNamed });
    }
    r.errors.forEach((e) => errors.push({ ...e, platform }));
    r.warnings.forEach((w) => warnings.push({ ...w, platform }));
    r.examsNamed.forEach((e) => examsNamed.add(e));
  }
  // Hand-edited platform text is posted as written: say so, since the caption and hashtags fields no longer reach it.
  for (const platform of post.platforms) {
    if (captionOverride(post, platform)) warnings.push({ rule: "hand-edited", platform, message: "Its text was edited by hand: changes to the caption or hashtags don't reach it (↩︎ Automatic brings them back)." });
  }
  // A paid or gifted creator video must say so wherever it goes, also in hand-edited text.
  if (["paid", "gifted"].includes(post.disclosure)) {
    for (const platform of post.platforms) {
      const text = platform === "youtube" ? composeYouTube(post).description : composeCaption(post, platform);
      if (!/#ad\b/i.test(text)) errors.push({ rule: "ad-disclosure", platform, message: "A paid or gifted creator video needs #ad in its text." });
    }
  }
  // The words drawn on posters/videos were passed in as onImageText when the post was built.
  if (post.onImageText?.length) {
    const r = await checkCopy({ texts: post.onImageText, aiPresenter: post.aiPresenter });
    r.errors.forEach((e) => errors.push({ ...e, platform: "on-image" }));
    r.warnings.filter((w) => w.rule !== "exam-disclaimer").forEach((w) => warnings.push({ ...w, platform: "on-image" }));
  }
  // Made weeks early: an offer that has ended by the day it goes out.
  for (const message of staleWhatsOn(post)) errors.push({ rule: "out-of-date", platform: "dates", message });
  // 📊 The story poll's words (typed into Instagram's sticker by hand) follow the same rules.
  if (post.poll) {
    const r = await checkCopy({ texts: [post.poll.question, ...(post.poll.options || [])] });
    r.errors.forEach((e) => errors.push({ ...e, platform: "story poll" }));
  }
  if (post.trialReel && !post.platforms.includes("instagram")) warnings.push({ rule: "trial-reel", platform: "instagram", message: "🧪 Trial reel is set, but Instagram isn't one of this post's platforms." });
  if (post.collaborators?.length && !post.platforms.includes("instagram")) warnings.push({ rule: "collab", platform: "instagram", message: "Collab partners are set, but Instagram isn't one of this post's platforms." });
  if (post.kind === "video" && post.platforms.includes("youtube") && !(post.assets || []).some((a) => /\.mp4$/i.test(a.id))) {
    errors.push({ rule: "asset", platform: "youtube", message: "YouTube needs a video." });
  }
  const assets = post.assets || [];
  if (assets.some((a) => a.external)) warnings.push({ rule: "your-file", platform: "files", message: "You added your own picture or video: words on it aren't checked automatically. Read them against the rules before approving." });
  if (assets.some((a) => a.aiEdited)) warnings.push({ rule: "ai-edited", platform: "files", message: "A picture was edited by an image AI: check that every word, face and detail is still right." });
  if (assets.some((a) => a.aiBackground)) warnings.push({ rule: "ai-background", platform: "files", message: "An AI painted the background: look closely for stray letters, odd hands or anything that isn't true." });
  if (post.platforms.includes("instagram") && assets.filter((a) => a.role === "slide").length > 10) errors.push({ rule: "asset", platform: "instagram", message: "Instagram carousels take at most 10 slides." });
  const slides = assets.filter((a) => a.role === "slide").map((a) => a.id);
  if (new Set(slides).size < slides.length) errors.push({ rule: "same-slide", platform: "files", message: "The same picture is on more than one slide. Make this post again, or remove the repeated slide." });
  // Its page (blog, guide, challenge) must be published before it goes out: a warning here, the
  // publish step holds it (publish/index.mjs), so the owner can approve the week in advance.
  const gate = await postGate(post).catch(() => ({ ok: true }));
  if (!gate.ok) warnings.push({ rule: gate.rule || "link-unpublished", platform: "link", message: `${gate.message} Until then this post waits.` });
  const dedupe = (list) => [...new Map(list.map((x) => [`${x.rule}:${x.match || ""}:${x.message}`, x])).values()];
  const checks = { ok: errors.length === 0, errors: dedupe(errors), warnings: dedupe(warnings), at: new Date().toISOString() };
  const needsDisclaimer = examsNamed.size > 0 || !!post.examNamed;
  await updatePost(id, { checks, needsDisclaimer }, { event: "checked" });
  return checks;
}

// Text drawn onto images (headline, sub, bullets, quote...) for the copy check.
export function textsOf(data = {}) {
  const out = [];
  const add = (v) => {
    if (!v) return;
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(add);
    else if (typeof v === "object") ["en", "ml", "title", "text", "label"].forEach((k) => add(v[k]));
  };
  ["headline", "kicker", "number", "pill", "facts", "sub", "eyebrow", "bullets", "quote", "body", "steps", "labels", "cta", "caption", "items", "question", "options", "answer", "explanation", "trapWhy", "chip", "prize", "hook"].forEach((k) => add(data[k]));
  // Reels: every word shown or spoken (hands steps and board lines carry text + say; voiced lines too).
  if (Array.isArray(data.scenes)) {
    data.scenes.forEach((s) => {
      ["headline", "sub", "caption", "cta", "lines", "say", "splitLabels", "hook"].forEach((k) => add(s[k]));
      for (const x of [...(Array.isArray(s.steps) ? s.steps : []), ...(Array.isArray(s.lines) ? s.lines : [])]) if (x && typeof x === "object") add(x.say);
      if (Array.isArray(s.steps)) s.steps.forEach((x) => add(x?.text));
    });
  }
  return out;
}

export { createPost, updatePost, getPost, listPosts };
