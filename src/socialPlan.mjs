// The social media plan (owner's request 2026-10-23): which accounts, how they're set
// up, what to post when, and the launch checklist. The Plan tab shows it, plan_week
// fills the calendar from WEEK, studio_brief gives Claude the pillars and formats, and
// apps/skillstar/docs/social-media-plan.md explains the reasoning. Change them together.

export const PLAN_UPDATED = "2026-11-23";

export const GOAL =
  "More families signing up on skillstar.in: parents across India first, then Indian families in the Gulf. Give parents a reason to follow before they install anything: quick learning challenges and useful exam-prep tips, each complete in the post itself (the answer is always there; the app offers MORE practice). Every post earns attention (a puzzle, a tip, a real screen) and asks for ONE thing (comment an answer, save, follow the series, try SkillStar, read the article).";

export const AUDIENCES = [
  {
    id: "india",
    label: "Parents across India",
    detail: "Mothers and fathers (roughly 28-45) of children from LKG to Class 12, in every state, who care about Olympiads, scholarship and entrance exams. English by default; Malayalam (or another Indian language) only for a post the owner asks for.",
  },
  {
    id: "gulf",
    label: "Indian families in the Gulf",
    detail: "UAE, Saudi Arabia, Qatar, Oman, Kuwait, Bahrain: large Indian communities and CBSE schools that enter children for Olympiads. English. UAE is 1 h 30 min behind IST, Saudi Arabia 2 h 30 min; the UAE weekend is Saturday-Sunday.",
  },
  {
    id: "children",
    label: "Children (who use the app)",
    detail: "The app is for them, but posts speak to their parents: every platform here is 13+, India's data law (DPDP) bars targeting children, and YouTube treats videos aimed at kids as 'made for kids' (no comments, no links). Write 'Can your child solve this?', never 'Hey kids!'.",
  },
];

// One brand name and handle everywhere. Email: social@skillstar.in (an ImprovMX alias).
// YouTube was created 2026-10-23 as "SkillStar: The Exam Mentor", @SkillStarIN.
// The website (skillstar-frontend/src/config/social.js) and the app
// (skillstar-mobile/src/features/about/appInfo.ts SOCIAL_LINKS) link these accounts: change all three together.
export const IDENTITY = {
  name: "SkillStar",
  handle: "skillstar.in",
  youtube: { name: "SkillStar: The Exam Mentor", handle: "SkillStarIN" },
  whatsapp: { number: "+91 70347 76775", chat: "https://wa.me/917034776775", channel: "https://whatsapp.com/channel/0029VbDrbmeBPzjRPlvHPZ0x" },
  handleFallbacks: ["skillstar.app", "skillstarlearn", "getskillstar"],
  email: "social@skillstar.in",
  website: "https://skillstar.in",
  // The bio says why to follow (owner's request 2026-11-23), then what SkillStar is. ≤ 150 characters (Instagram).
  bio: "Puzzles & exam-prep tips for parents, every week 🧩 Olympiads · scholarship exams · Baba, the AI tutor · LKG–Class 12 · Join free 👇",
};

export const ACCOUNTS = [
  {
    platform: "instagram",
    name: "Instagram",
    icon: "📸",
    priority: 1,
    type: "Professional account → Business (category: Education)",
    why: "Where Indian parents discover things now: Reels and carousels get shown to people who don't follow you yet. Business gives contact buttons, insights and the publishing API the Studio uses.",
    setup: [
      "Sign up in the Instagram app with social@skillstar.in (not your personal account), name SkillStar, username @skillstar.in.",
      "Settings → Account type and tools → Switch to professional account → Business → category Education.",
      "Profile picture and bio from the profile kit; link: skillstar.in/about. Add Email (social@skillstar.in) and WhatsApp contact buttons.",
      "Turn on two-factor authentication (an authenticator app) and save the backup codes.",
      "Link it to the Facebook Page (Meta Business Suite), then Studio → Connections → Instagram + Facebook.",
    ],
    studio: "Posts automatically (feed, carousels, reels, stories).",
  },
  {
    platform: "facebook",
    name: "Facebook",
    icon: "📘",
    priority: 1,
    type: "Facebook Page (not a profile) inside a Meta business portfolio",
    why: "Parents in their 30s-40s across India and in the Gulf are still very active on Facebook, and a Page is what links Instagram and the Studio's publishing. Meta only allows Pages to be created by a real person's profile: use your own profile as the Page admin, never a fake 'SkillStar' person (Meta disables those).",
    setup: [
      "From your personal Facebook profile: Pages → Create new Page → name SkillStar, category Education, username @skillstar.in.",
      "Contact details: email social@skillstar.in, website skillstar.in, your WhatsApp business number.",
      "business.facebook.com → create a business portfolio named SkillStar with business email social@skillstar.in; add the Page and the Instagram account.",
      "Turn on two-factor authentication for your Facebook profile (required for business admins).",
      "Studio → Connections → Instagram + Facebook.",
    ],
    studio: "Posts automatically (the same posts as Instagram).",
  },
  {
    platform: "youtube",
    name: "YouTube",
    icon: "▶️",
    priority: 1,
    type: "YouTube channel as a Brand Account",
    why: "Shorts reach parents searching for exam help, and longer how-to videos keep working for years in search. A Brand Account can have more managers later without sharing a password.",
    setup: [
      "Create a Google account with social@skillstar.in ('Use my current email address instead'); the code arrives in your Gmail through ImprovMX. Turn on 2-Step Verification.",
      "youtube.com → Create a channel → use a custom name (a Brand Account). Done: 'SkillStar: The Exam Mentor', @SkillStarIN.",
      "YouTube Studio → Settings → Channel → Advanced: audience 'No, set this channel as not made for kids' (posts talk to parents). Verify the phone number (for links and custom thumbnails).",
      "Banner and picture from the profile kit; links: website, the Android app on Google Play and WhatsApp.",
      "Studio → Connections → YouTube.",
      "Google's audit, so uploads can be public: fill in the YouTube API Services audit form (support.google.com/youtube/contact/yt_api_form) for the Studio's Google Cloud project. Until it passes, YouTube keeps API uploads private.",
    ],
    studio: "Uploads Shorts automatically as public (Settings → YouTube → Upload as). Until Google's API audit passes, YouTube keeps them private and the post's result says so.",
  },
  {
    platform: "whatsapp",
    name: "WhatsApp",
    icon: "💬",
    priority: 1,
    type: "WhatsApp Business app on a separate business number + a WhatsApp Channel",
    why: "Across India and among Gulf families, WhatsApp is where parents actually read and share (school groups, family groups). A Channel is a one-way broadcast anyone can follow; the business number is where enquiries become signups.",
    setup: [
      "Get a separate SIM (or a second number) for business; install WhatsApp Business on it (WhatsApp needs a phone number, not an email).",
      "Business profile: name SkillStar, category Education, email social@skillstar.in, website skillstar.in, the profile kit picture.",
      "Greeting message, away message and quick replies (sign-up link, how credits work, which exams).",
      "Updates tab → Create channel 'SkillStar'. Put the channel link in Studio → Settings → WhatsApp.",
      "Share the click-to-chat link (wa.me/<number>) in every bio.",
    ],
    studio: "No posting API: the Studio prepares the file + caption to share by hand (Channel and Status).",
  },
  {
    platform: "linkedin",
    name: "LinkedIn",
    icon: "💼",
    priority: 2,
    type: "LinkedIn Company Page",
    why: "Not where parents find you, but where schools, teachers and partners check you're real. One post a week is enough.",
    setup: [
      "From your personal LinkedIn profile: For Business → Create a Company Page → Company, name SkillStar, URL linkedin.com/company/skillstar-in, industry E-Learning.",
      "Logo and cover from the profile kit; website skillstar.in.",
      "Studio → Connections → LinkedIn.",
    ],
    studio: "Posts automatically.",
  },
];

export const LATER = [
  { platform: "Threads", note: "Comes free with Instagram; reshare the best posts once Instagram is running." },
  { platform: "Telegram", note: "Exam-prep channels are popular in India; consider after 3 months if parents ask for one." },
  { platform: "Hindi apps (ShareChat, Moj)", note: "Only once there's Hindi content." },
  { platform: "X (Twitter), Pinterest", note: "Few of our parents there: skip." },
];

// Rendered by src/profileKit.mjs. Avatar = the app icon (its star and dot sit inside
// the circle every platform crops to). Covers keep words inside `safe` (centred).
export const PROFILE_KIT = [
  { id: "avatar", label: "Profile picture (every account)", width: 1080, height: 1080, use: "Instagram, Facebook, YouTube, WhatsApp, LinkedIn logo" },
  { id: "youtube-banner", label: "YouTube banner", width: 2560, height: 1440, safe: { width: 1546, height: 423 }, use: "YouTube Studio → Customisation → Branding" },
  { id: "facebook-cover", label: "Facebook cover", width: 1640, height: 624, safe: { width: 1100, height: 560 }, use: "Facebook Page cover photo (phones crop the sides)" },
  { id: "linkedin-cover", label: "LinkedIn cover", width: 1128, height: 191, safe: { width: 760, height: 150 }, use: "LinkedIn Company Page cover (the logo covers the bottom-left)" },
];

export const PILLARS = [
  {
    id: "puzzle",
    icon: "🧩",
    label: "Can your child solve this?",
    share: 30,
    goal: "Comments, shares, saves and new followers",
    what: "Each question becomes a small learning moment (owner's request 2026-11-23): Monday a 4-slide carousel (question → the common trap → the solution → \"your turn\", whose answer ends the caption), Friday a 15-20 s reel (question → 5-second think pause → the explained answer), Sunday a save-worthy practice sheet (3 questions, answers on the last slide), plus a story poll on the puzzles. The answer is always in the post: the app offers more practice, never the missing answer. Parents comment how their child solved it. Original questions only (never copied from organisers' papers), every answer worked out twice. Once a month the Monday puzzle is the SkillStar challenge instead (its answer stays hidden until it closes: parents comment the answer with their SkillStar ID).",
    templates: ["puzzle", "challenge"],
  },
  {
    id: "demo",
    icon: "📱",
    label: "See it in action",
    share: 10,
    goal: "Parents understand the app → sign-ups",
    what: "15-30 s screen reels from QA captures, showing one thing a parent can do: find a practice test for their child's class, a Baba lesson, a mock test question, results with stars and badges, the parent's progress view. The one ask: try it.",
    templates: ["reel", "spotlight", "baba", "duo"],
  },
  {
    id: "exam",
    icon: "🎯",
    label: "Exam guides",
    share: 10,
    goal: "Link clicks to the exam's own page or this week's guide (leads)",
    what: "What an exam is, which classes, what's on SkillStar for it (real catalog numbers), linking to its /exam-prep page, or to this week's exam guide on skillstar.in/guides when the Content plan has one. National exams most weeks; state exams (e.g. Kerala's LSS/USS, NMMS) when they're in season.",
    templates: ["exam"],
  },
  {
    id: "blog",
    icon: "📰",
    label: "From the blog",
    share: 20,
    goal: "Saves, shares and clicks to skillstar.in/blog: trust",
    what: "Twice a week a SkillStar blog article (exam strategies, quick learning tips, parenting, how children learn, building skills) turned into one helpful poster: the article's best tip, linking /blog/<slug>. No selling, a soft sign-off. Exam 'cheat codes' only ever means honest exam-day strategies and smart methods, never cheating.",
    templates: ["tip", "spotlight"],
  },
  {
    id: "whatson",
    icon: "🎉",
    label: "What's on at SkillStar",
    share: 10,
    goal: "Families use what's live → active, returning families",
    what: "Saturday morning: what's live first (Talent Exam registration or exam days, a running festival bonus, an upcoming or live grand test, the open challenge), facts and dates only from SkillStar's API; else one feature in turn: class groups, Baba, invite and ambassador rewards, new on SkillStar, the weekly report, Daily 5, the Family view. Fixed-date days (Children's Day, Republic Day, New Year...) get a short greeting too.",
    templates: ["whatson", "spotlight", "steps", "tip"],
  },
  {
    id: "talent",
    icon: "🏆",
    label: "Talent Search Exam",
    share: 0,
    goal: "Registrations for the SkillStar Talent Search Exam",
    what: "While an edition is announced, open or running: a poster every Thursday and a YouTube Short every Sunday (TALENT_SLOTS), each with that week's angle in turn (who can take part, prizes and certificates, how to prepare, how the day works), linking skillstar.in/talent-exam. Facts only from SkillStar's API.",
    templates: ["whatson", "reel"],
  },
  {
    id: "gk",
    icon: "🔭",
    label: "Did you know?",
    share: 10,
    goal: "Shares, saves and YouTube Shorts views",
    what: "A weekly 15-25 s reel (also a YouTube Short) with one science fact or a piece of general knowledge, and reels about important days (their history and story), with a voice-over. Always spoken to PARENTS (\"Quiz your child tonight: …\", \"Share this with your child\"): the channel is not made for kids and challenges need comments, so never content aimed at children.",
    templates: ["reel"],
  },
  {
    // Owner's request 2026-11-23: tips-and-tricks reels for every subject and every class, with a
    // voice-over (e.g. the 9 times table on ten fingers). Never called "cheat codes" (copy rule).
    id: "tricks",
    icon: "🪄",
    label: "Smart tricks",
    share: 10,
    goal: "Saves, shares and follows: a trick parents keep and pass on",
    what: "Every Monday a 20-40 s narrated reel (also a YouTube Short): one honest, correct smart method that makes learning easier, for one class band and one subject in turn (LKG-UKG to Class 11-12; Maths, English, Science, general knowledge, social science, study skills). Maths shortcuts (the 9 times table on ten fingers, × 11, squares ending in 5), memory hooks (planet order, rainbow colours, compass directions), spelling and grammar rules, science memory aids. Shown step by step (a hands scene for finger tricks, a board scene for written methods), each step voiced, then checked on a new example. Spoken to parents (\"Show your child this\"). Never called a cheat code or a hack: a smart trick or a shortcut.",
    templates: ["reel"],
  },
  {
    id: "family",
    icon: "👨‍👧",
    label: "Our family (when you ask)",
    share: 0,
    goal: "Trust: real people behind the app",
    what: "Not in the weekly rhythm any more (owner's request 2026-11-14). On request: your children using SkillStar (photo or cartoon), why you built it, how it works in 3 steps.",
    templates: ["family", "steps"],
    onDemand: true,
  },
];

// The weekly rhythm (owner's request 2026-11-14): a post every day, two on Saturday. Times are
// IST (+05:30). A day may hold more than one slot: plan_week keys slots by date + time (and the
// slot id), never by date alone. plan_week turns each slot into an idea post; Claude (/promo) or
// the maker (src/maker.mjs) fills it. `content` = the Content plan item (src/content.mjs) the post
// links. Once a month CHALLENGE_SLOTS replace the Monday puzzle carousel (launch, then results).
// `action` = the post's ONE ask (ACTIONS), `series` = a recurring, numbered name that gives people a
// reason to follow (the planner numbers it), `poll` = also make a story poll kit (the sticker is
// added by hand: the API can't). Owner's request 2026-11-23: answers live in the post itself.
export const WEEK = [
  {
    // Owner's request 2026-11-23: tips and tricks for every subject and class, voiced. Class band and
    // subject rotate (TRICK_CLASSES × TRICK_SUBJECTS, every pair in turn); the puzzle focus setting
    // doesn't apply, so every class gets its tricks.
    id: "mon-trick",
    day: 1,
    time: "17:30",
    pillar: "tricks",
    kind: "video",
    template: "reel",
    action: "save",
    series: "Smart trick",
    platforms: ["instagram", "facebook", "youtube"],
    brief: ({ trickCls, trickSubject, trickIdeas, tricksDone }) =>
      `Smart trick reel, 20-40 s, 9:16 (also a YouTube Short), WITH A VOICE-OVER, for ${trickCls} ${trickSubject}: ONE honest, correct method that makes something easier (a maths shortcut, a memory hook, a spelling or grammar rule, a science or GK memory aid, a study habit), at that class band's level (LKG-UKG: counting, shapes, colours, letter sounds). ${trickIdeas?.length ? `Ideas that fit (or pick another well-known, correct one): ${trickIdeas.join("; ")}.` : "Pick a well-known, correct one."}${tricksDone?.length ? ` Already done, never repeat: ${tricksDone.join(" | ")}.` : ""} Scenes: 1) the hook, the problem on screen in the first second (e.g. "The 9 times table on 10 fingers 🖐️", series line small); 2) the method step by step: a hands scene for a finger trick (steps with down fingers, text and say), else a board scene (one line per step, each with its say); 3) check it once on a new example; 4) where it works (e.g. "9 × 1 to 9 × 10") and, if simple, why it works, in one line; 5) "Try it with your child tonight 📌" and the end card. ${NARRATION_RULE} Work every number out twice. Never call it a cheat code or a hack (the copy check blocks it): a smart trick or a shortcut. ${PARENT_REEL_RULE}`,
  },
  {
    id: "mon-puzzle",
    day: 1,
    time: "19:30",
    pillar: "puzzle",
    kind: "carousel",
    template: "puzzle",
    action: "answer",
    series: "Puzzle of the week",
    poll: true,
    platforms: ["instagram", "facebook", "whatsapp"],
    brief: ({ cls, subject }) =>
      `Learning carousel for ${cls} ${subject}, 4 slides, all puzzle template: 1) the question (reveal false); 2) the common trap: the same question with trap = the wrong option most children pick and trapWhy = why it's tempting, in one line; 3) the solution (reveal true, a short worked explanation); 4) "Your turn": a similar question at the same level (reveal false, hook "Your turn ✏️", chip "Answer at the end of the caption"). The caption's last line gives the "your turn" answer with its reason. Original questions, every answer worked out twice. Portrait (+ a story of slide 1).`,
  },
  {
    id: "tue-demo",
    day: 2,
    time: "19:30",
    pillar: "demo",
    kind: "video",
    template: "reel",
    action: "try",
    series: "See it in action",
    platforms: ["instagram", "facebook", "youtube"],
    brief: ({ feature }) => `Demo reel, 15-25 s, 9:16: ${feature}. Real QA screens, captions on screen, the benefit to parents in the first 2 seconds (no logo intro), branding small, end card "Join free at skillstar.in".`,
  },
  {
    id: "wed-blog",
    day: 3,
    time: "13:00",
    pillar: "blog",
    content: "blogA",
    kind: "image",
    template: "tip",
    action: "read",
    platforms: ["instagram", "facebook", "linkedin", "whatsapp"],
    brief: ({ blog }) =>
      `${blogBrief(blog)} Midday slot: we're testing whether lunchtime works.`,
  },
  {
    id: "wed-gk",
    day: 3,
    time: "19:30",
    pillar: "gk",
    kind: "video",
    template: "reel",
    action: "share",
    series: "Did you know?",
    platforms: ["instagram", "facebook", "youtube"],
    brief: ({ gk }) =>
      `"Did you know?" reel, 15-25 s, 9:16 (also a YouTube Short): one surprising, true science fact or piece of general knowledge${gk ? ` (${gk})` : ""}, well known and certain (no invented numbers or dates). Speak to PARENTS, never to children: title scene "Quiz your child tonight 🔭", the question, a pause, the answer in one line, then "Share this with your child" and the end card. ${NARRATION_RULE} ${PARENT_REEL_RULE}`,
  },
  {
    id: "thu-exam",
    day: 4,
    time: "19:30",
    pillar: "exam",
    kind: "image",
    template: "exam",
    action: "read",
    platforms: ["instagram", "facebook", "whatsapp"],
    brief: ({ exam, guide }) =>
      `Exam guide for ${exam}: what it is, which classes, what SkillStar has for it (live catalog numbers). Exam poster (portrait + story) with a real screen of its tests or syllabus. ${guide ? `This week's exam guide “${guide}” is on skillstar.in/guides: the post links it (link_path is set) and invites parents to read the full guide.` : "Link the post to its exam page (link_path /exam-prep/<slug>, or the class page if one fits)."}`,
  },
  {
    id: "fri-puzzle",
    day: 5,
    time: "19:30",
    pillar: "puzzle",
    kind: "video",
    template: "reel",
    action: "answer",
    series: "15-second puzzle",
    poll: true,
    platforms: ["instagram", "facebook", "youtube"],
    brief: ({ cls, subject }) =>
      `Puzzle reel, 15-20 s, 9:16, for ${cls} ${subject}: the question on screen within the first second (title line "Can your child solve this?" on the same scene, no logo intro), a 5-second think pause, then the answer with a one-line explanation, then "How did your child solve it? Tell us 👇" and the end card. The answer is IN the reel: never "answer on Sunday" or "download the app to see it". Original question, answer checked twice. Keep it short so it loops well. ${PARENT_REEL_RULE}`,
  },
  {
    id: "sat-whatson",
    day: 6,
    time: "11:00",
    pillar: "whatson",
    kind: "image",
    template: "whatson",
    action: "try",
    platforms: ["instagram", "facebook", "linkedin", "whatsapp"],
    brief: ({ whatsOn }) =>
      `What's on at SkillStar (whatson template, portrait + story): ${whatsOn || "one SkillStar feature for parents (from studio_brief claims)"}. Facts, credits and dates only from what's given here (credits never in rupees; dates said plainly, no countdowns or urgency). Weekend morning slot (also the Gulf weekend).`,
  },
  {
    id: "sat-blog",
    day: 6,
    time: "18:00",
    pillar: "blog",
    content: "blogB",
    kind: "image",
    template: "tip",
    action: "read",
    platforms: ["instagram", "facebook", "whatsapp"],
    brief: ({ blog }) => `${blogBrief(blog)} Saturday evening: a weekend read for parents.`,
  },
  {
    // Replaced "Sunday: the answer to Friday's puzzle" (owner's choice 2026-11-23: Friday's reel now
    // shows its own answer). A sheet parents save is the week's most useful post to keep.
    id: "sun-practice",
    day: 0,
    time: "10:30",
    pillar: "puzzle",
    kind: "carousel",
    template: "puzzle",
    action: "save",
    series: "Weekend practice sheet",
    platforms: ["instagram", "facebook", "whatsapp"],
    brief: ({ cls, subject }) =>
      `Weekend practice sheet for ${cls} ${subject}, a 5-slide carousel parents save: 1) cover, tip template: headline "3 puzzles for this weekend", body "Answers on the last slide · save it for practice time", emoji 📌; 2-4) three original questions, puzzle template, reveal false, hooks "Question 1", "Question 2", "Question 3", chip "Answers on the last slide", gently harder each time; 5) the answers, steps template: headline "Answers ✅", three steps titled like "1 → B: 24", each with a one-line reason. Caption: what the sheet practises, then "Save this for practice time 📌". Every answer worked out twice. Relaxed Sunday-morning slot.`,
  },
];

// The ONE thing each post asks for (owner's request 2026-11-23, from "one main action per post"):
// a challenge invites an answer, a useful guide a save, a series a follow, a demo a try.
export const ACTIONS = {
  answer: { label: "Comment an answer", caption: "End with ONE question that invites thinking, e.g. \"Which answer did your child pick, and how did they work it out? 👇\"." },
  save: { label: "Save it", caption: "End with ONE ask: \"Save this for practice time 📌\"." },
  follow: { label: "Follow the series", caption: "End with ONE ask: say when the next one comes (\"A new puzzle every Monday and Friday: follow so you don't miss one\")." },
  try: { label: "Try SkillStar", caption: "End with ONE ask: try it free on SkillStar (the Studio adds the app and website links after your words)." },
  read: { label: "Read the article", caption: "End with ONE ask: read the full article or guide (the Studio adds the link after your words)." },
  share: { label: "Share with your child", caption: "End with ONE ask: \"Share this with your child tonight\"." },
};
export const ACTION_RULE =
  "Only that one ask: no \"like, share and follow\", no \"tag your friends\", no \"comment YES\" (engagement bait: Meta and YouTube show it to fewer people, and the copy check blocks it). The useful part first, the invitation last; keep the logo small.";

/** The extra lines a slot's brief gets: its one action, and its series name + number. */
export function slotExtras(slot, number) {
  const parts = [];
  const a = ACTIONS[slot.action];
  if (a) parts.push(`One action: ${a.label}. ${a.caption} ${ACTION_RULE}`);
  if (slot.series) parts.push(`Series: "${slot.series} #${number || 1}". Show it small on the first slide or scene (the eyebrow or the title line), and say when the next one comes in the caption (e.g. "every Monday"), so parents have a reason to follow.`);
  if (slot.poll) parts.push(`Also a story poll (the owner adds Instagram's poll sticker by hand): give "poll": {"question": "<≤ 60 characters>", "options": ["<≤ 24 characters>", "<≤ 24 characters>"]}: the puzzle's question in short and two answers, exactly one of them right.`);
  return parts.join(" ");
}

function blogBrief(blog) {
  if (blog?.title) {
    return `A social post for this week's SkillStar blog article “${blog.title}”${blog.description ? ` (${blog.description})` : ""}: one poster (tip template, portrait + story) with the article's most useful idea as the headline and one short line under it; caption = 2-3 lines of the best advice from it, then "Read the full article on our blog". The post links the article (link_path is set; it goes out only once the article is published).`;
  }
  return `A blog-style parent post on ${blog?.topic || "a genuinely useful study or exam-day idea"}: one helpful idea (tip template, portrait + story), no selling, a soft SkillStar sign-off. (No SkillStar article is drafted for this slot yet: if one is drafted later, the post links it.)`;
}

// The monthly SkillStar challenge (owner's request 2026-11-14): launched on the first Monday of
// the month in place of the puzzle carousel, open 7 days, and its answer + "winners have been
// messaged" post on the Monday after it closes (the third Monday). Entry = answering only:
// never ask for likes, follows or shares.
// The caption rules every challenge launch post shares (poster and Short).
const challengeCaption = (challenge) =>
  `Caption: speak to parents; how to enter = comment the answer and the family's SkillStar ID (Parent settings in the app or website); ${challenge?.prizeCredits ? `prize ${challenge.prizeCredits} credits for up to ${challenge.maxWinners || 1} winners` : "the prize in credits"}, open until ${challenge?.endsAtText || "the date on the rules page"}, rules on the challenge page (link_path is set). Never ask for likes, follows or shares. Never reveal the answer. Dates said plainly: no countdowns or urgency.`;

export const CHALLENGE_SLOTS = {
  // Owner's rule 2026-11-14: a challenge always launches with a POSTER (Instagram, Facebook,
  // WhatsApp), plus a YouTube Short of the same puzzle. Comments on both count as entries.
  launch: {
    id: "challenge-launch",
    pillar: "puzzle",
    kind: "image",
    template: "challenge",
    time: "19:30",
    platforms: ["instagram", "facebook", "whatsapp"],
    brief: ({ challenge }) =>
      `Launch poster for the SkillStar challenge${challenge?.title ? ` “${challenge.title}”` : ""}: challenge template with reveal false${challenge?.question ? `, the question exactly ${JSON.stringify(challenge.question)}` : ""}${challenge?.prizeCredits ? `, prize line "${challenge.prizeCredits} credits for up to ${challenge.maxWinners || 1} winners"` : ""} (portrait + story). ${challengeCaption(challenge)}`,
  },
  short: {
    id: "challenge-short",
    pillar: "puzzle",
    kind: "video",
    template: "reel",
    time: "20:00",
    platforms: ["youtube"],
    brief: ({ challenge }) =>
      `YouTube Short for the same SkillStar challenge${challenge?.title ? ` “${challenge.title}”` : ""} (the poster goes to Instagram, Facebook and WhatsApp), 12-20 s, 9:16: a title scene "This month's SkillStar challenge 🏆", a text scene with the question${challenge?.question ? ` (exactly: ${JSON.stringify(challenge.question)})` : ""}, a 5-second think pause, then "Watch, solve it together and comment your answer + your SkillStar ID 👇" and the end card. Talks to parents (the channel is not made for kids). ${challengeCaption(challenge)}`,
  },
  results: {
    id: "challenge-results",
    pillar: "puzzle",
    kind: "image",
    template: "challenge",
    time: "19:30",
    platforms: ["instagram", "facebook", "whatsapp"],
    brief: ({ challenge }) =>
      `The answer to this month's SkillStar challenge${challenge?.title ? ` “${challenge.title}”` : ""}: challenge template with reveal true${challenge?.question ? `, the question ${JSON.stringify(challenge.question)}` : ""}${challenge?.answer ? `, the answer ${JSON.stringify(challenge.answer)}` : ""}${challenge?.explanation ? ` and the explanation ${JSON.stringify(challenge.explanation)}` : ""} (portrait + story). Caption: thank every family who took part, explain the answer in a line, and say the winners have been messaged. Never name or picture a winner, never show a handle or a SkillStar ID. Next month's challenge: first Monday.`,
  },
};

// Important days (src/importantDays.mjs: fixed dates + confirmed festival dates only). Each one in
// the week gets a wishes poster and a reel / YouTube Short about the day's story.
export const PARENT_REEL_RULE = "YouTube rule: the channel is 'not made for kids' and challenges need comments, so the reel talks to parents (\"Quiz your child tonight\", \"Share this with your child\"), never a video aimed at children.";
// Voiced reels (owner's request 2026-11-23): each scene (and each hands step / board line) carries a
// short `say`; render_video voices every line and stretches that scene or step to fit it.
export const NARRATION_RULE =
  "Voice-over: give every scene a \"say\" line (and every hands step and board line its own \"say\"): what a friendly parent would say over that moment, plain Indian English, at most 15 words, matching the words on screen (the screen shows the key words, the voice explains). The Studio voices each line and times the scene to it; the end card needs none.";
export const DAY_SLOTS = {
  wishes: {
    id: "day-wishes",
    pillar: "whatson",
    kind: "image",
    template: "tip",
    time: "09:00",
    platforms: ["instagram", "facebook", "whatsapp"],
    brief: ({ day, bonus }) =>
      `${day.name} wishes from SkillStar to parents (tip template, portrait + story): ${day.note} A warm line, one big emoji, no selling.${bonus ? ` SkillStar's banner for the day (facts from SkillStar, use only these: ${JSON.stringify(bonus)}): parents see it in the app or website${bonus.credits ? " and can claim the credits from it" : ""}. Credits, never rupees; dates plainly, no countdowns.` : ""}`,
  },
  reel: {
    id: "day-reel",
    pillar: "gk",
    kind: "video",
    template: "reel",
    time: "17:00",
    platforms: ["instagram", "facebook", "youtube"],
    brief: ({ day }) =>
      `A 20-30 s reel (also a YouTube Short) about ${day.name}: its history and story (${day.note}), told for parents to share with their child: title scene "Why do we celebrate ${day.name}?", 2-3 text scenes with well-known, certain facts only (no invented dates, numbers or quotes), "Share this story with your child tonight", end card. ${NARRATION_RULE} ${PARENT_REEL_RULE}`,
  },
};

// The SkillStar Talent Search Exam (owner's request 2026-11-14): from the day an edition is
// announced until its last exam day, EVERY week gets a poster (Thursday lunchtime: Instagram,
// Facebook, LinkedIn, WhatsApp) and a YouTube Short (Sunday evening, also an IG/FB reel), both
// linking /talent-exam. Facts (dates, categories, fee, prizes) only from SkillStar's public API.
const TALENT_RULE =
  "Facts ONLY from these (never invent or round a date, category, fee or prize): the fee and credit prizes are SkillStar credits (never give credits a rupee value); cash or voucher prizes are said exactly as given (e.g. ₹1,000). Dates plainly in IST: no countdowns, no 'hurry', no 'last seats'. Never promise a rank, a result or a certificate, never name or picture any child or winner, never call it an official or government exam. Speak to parents.";
const talentFacts = (t) => (t ? JSON.stringify(t) : "(no edition: skip this post)");
export const TALENT_SLOTS = {
  poster: {
    id: "talent-poster",
    day: 4,
    time: "12:30",
    pillar: "talent",
    kind: "image",
    template: "whatson",
    platforms: ["instagram", "facebook", "linkedin", "whatsapp"],
    brief: ({ talent }) =>
      `SkillStar Talent Search Exam poster for parents (whatson template, portrait + story), this week's angle: ${talent?.angle || "what it is and how to take part"}. Lead with the edition's name and exam days, then who can take part (the categories), and one highlight (prizes, certificate for everyone who passes, the syllabus and Baba on the app). Caption ends "Details and registration: skillstar.in/talent-exam". Edition facts: ${talentFacts(talent)}. ${TALENT_RULE}`,
  },
  short: {
    id: "talent-short",
    day: 0,
    time: "18:30",
    pillar: "talent",
    kind: "video",
    template: "reel",
    platforms: ["youtube", "instagram", "facebook"],
    brief: ({ talent }) =>
      `A 15-25 s YouTube Short (also an IG/FB reel), 9:16, about the SkillStar Talent Search Exam for parents, this week's angle: ${talent?.angle || "what it is and how to take part"}: title scene with the edition's name and exam days, 2-3 text scenes (categories, how it works: an online exam in a slot you pick, the syllabus and mock tests on SkillStar, prizes), "Details at skillstar.in/talent-exam", end card. Edition facts: ${talentFacts(talent)}. ${TALENT_RULE} ${PARENT_REEL_RULE}`,
  },
};

// The weekly angle in turn, so the Talent Exam posts don't repeat each other.
export const TALENT_ANGLES = [
  "what it is and who can take part (the categories)",
  "the prizes and the certificate for everyone who passes",
  "how to prepare: the syllabus, Baba and the mock tests on SkillStar",
  "how it works on the day: pick a slot, an online exam, the rules",
];

// "What's on" when nothing is live: one evergreen feature each week, in turn. Only real features
// (skillstar-frontend/src/features, copy.js): never invent one.
export const WHATS_ON_EVERGREEN = [
  "Class groups: a teacher or parent makes a class with a code, children join and practise together (the class board shows practice, never scores)",
  "Baba, the patient AI tutor: one syllabus topic at a time, a clear answer to every question, a quick check at the end",
  "Invite rewards: share your invite link; both families get credits once the new family has confirmed its email and taken a first test (amounts from SkillStar). Parents who share SkillStar with a school or class can become SkillStar ambassadors",
  "New on SkillStar: the latest tests and exams added to the catalog",
  "The weekly report email for parents: what each child practised this week",
  "Daily 5: five quick questions a day, a gentle daily habit",
  "The Family view: parents practise too, alongside their children, in one family account",
];

// "Did you know?" topics in turn (the AI picks one well-known, certain fact inside it).
export const GK_TOPICS = ["space and the planets", "the human body", "animals and plants", "India: geography and firsts", "numbers and patterns in nature", "inventions and inventors", "weather and the water cycle", "the oceans", "light and colour", "famous Indian scientists"];

// Smart tricks (owner's request 2026-11-23): every class band and subject in turn. 7 bands × 6 subjects
// (lengths share no factor, so all 42 pairs come round before one repeats).
export const TRICK_CLASSES = ["LKG-UKG", "Class 1-2", "Class 3-4", "Class 5-6", "Class 7-8", "Class 9-10", "Class 11-12"];
export const TRICK_SUBJECTS = ["Maths", "English", "Science", "General knowledge", "Social science", "Study skills"];
// Seed ideas (each checked: correct and well known). The brief offers the ones for that band and
// subject; the AI may pick another correct trick, never one already done.
export const TRICK_IDEAS = [
  { cls: "LKG-UKG", subject: "Maths", idea: "count on from the bigger number: 5 + 2 = hold 5 in your head, then count 6, 7 on your fingers" },
  { cls: "LKG-UKG", subject: "English", idea: "b or d? make a bed with your two fists, thumbs up: the left hand is b, the right hand is d" },
  { cls: "Class 1-2", subject: "Maths", idea: "adding 9: add 10, then take away 1 (26 + 9 = 36 - 1 = 35)" },
  { cls: "Class 1-2", subject: "English", idea: "a or an? listen to the first sound: an apple, an hour, a ball, a unicorn" },
  { cls: "Class 3-4", subject: "Maths", idea: "the 9 times table on ten fingers: fold finger n; fingers left of it = tens, right of it = ones (9 × 1 to 9 × 10)" },
  { cls: "Class 3-4", subject: "Maths", idea: "is a number divisible by 3? add its digits: 471 → 4 + 7 + 1 = 12, and 12 is, so 471 is" },
  { cls: "Class 3-4", subject: "Social science", idea: "compass directions clockwise from the top: Never Eat Soggy Waffles (North, East, South, West)" },
  { cls: "Class 3-4", subject: "English", idea: "dessert or desert? dessert has two s's, like two helpings of sweets" },
  { cls: "Class 5-6", subject: "Maths", idea: "a two-digit number × 11: write the digits apart and put their sum between (23 × 11 = 253; carry when the sum is 10 or more: 57 × 11 = 627)" },
  { cls: "Class 5-6", subject: "Science", idea: "the planets in order: My Very Educated Mother Just Served Us Noodles (Mercury to Neptune)" },
  { cls: "Class 5-6", subject: "English", idea: "its or it's? say \"it is\": if it fits, write it's" },
  { cls: "Class 5-6", subject: "General knowledge", idea: "the rainbow's colours in order: VIBGYOR (violet, indigo, blue, green, yellow, orange, red)" },
  { cls: "Class 7-8", subject: "Maths", idea: "square a number ending in 5: the tens digit × the next number, then write 25 (35² → 3 × 4 = 12 → 1225)" },
  { cls: "Class 9-10", subject: "Maths", idea: "SOH CAH TOA: sin = opposite / hypotenuse, cos = adjacent / hypotenuse, tan = opposite / adjacent" },
  { cls: "Class 9-10", subject: "Science", idea: "OIL RIG: Oxidation Is Loss of electrons, Reduction Is Gain" },
  { cls: "Class 11-12", subject: "Maths", idea: "which trig ratios are positive in each quadrant: All Students Take Calculus (all, sin, tan, cos; anticlockwise from the first)" },
  { cls: "Class 7-8", subject: "Study skills", idea: "teach it back: after a lesson your child explains it to you in one minute, in their own words; the gaps show what to revise" },
];

/** The band, subject and seed ideas for a week's smart trick. */
export function trickFor(week) {
  const at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const cls = at(TRICK_CLASSES, week);
  const subject = at(TRICK_SUBJECTS, week);
  return { trickCls: cls, trickSubject: subject, trickIdeas: TRICK_IDEAS.filter((t) => t.cls === cls && t.subject === subject).map((t) => t.idea) };
}

export const SUNDAY ="Stories as well: a poll sticker on Monday's and Friday's puzzles (the Studio makes the picture and the poll text; you add the sticker by hand), and what's coming next week.";

export const DEMO_FEATURES = [
  "finding a practice test for your child's class: pick the exam, the class, start a test",
  "a Baba lesson: ask a question, get a clear answer, take the quick check",
  "a mock test question, then instant results with stars and badges",
  "the parent's view: every child's progress in one family account",
  "the trophy room: badges, streaks and milestones",
  "the syllabus tab: tick off topics, learn each one with Baba",
];

export const PUZZLE_SUBJECTS = ["Maths", "Reasoning", "Science", "English"];
export const PUZZLE_CLASSES = ["Class 2", "Class 3", "Class 4", "Class 5", "Class 6", "Class 7", "Class 8"];

export const FREQUENCY = [
  { platform: "Instagram", posts: "10 feed posts a week, every day and twice on Monday, Wednesday and Saturday (4 reels, 2 carousels, 4 posters) + important days (a wishes poster and a reel) + 1-3 Stories every day (a poll on Monday's and Friday's puzzles)" },
  { platform: "Facebook", posts: "The same posts (the Studio posts both) + Stories" },
  { platform: "YouTube", posts: "4 Shorts a week (Mon smart trick, Tue demo, Wed Did you know?, Fri puzzle) + a Short for each important day and on challenge-launch Mondays + one 4-8 minute how-to video every two weeks, recorded by hand. Every Short talks to parents (the channel is not made for kids)" },
  { platform: "WhatsApp", posts: "Channel 6 times a week (Mon puzzle, Wed and Sat blog, Thu exam, Sat what's on, Sun practice sheet) + Status daily; answer every chat the same day" },
  { platform: "LinkedIn", posts: "2 a week (Wednesday blog post, Saturday what's on)" },
  { platform: "SkillStar (Content tab)", posts: "2 blog articles a week (Wed, Sat), 1 guide (exam guide and app how-to in turn, Thu), the weekly digest email on Sunday (+ an opt-in push), a challenge on the first Monday of the month" },
];

export const FORMATS_GUIDE = [
  { format: "Feed poster / carousel", size: "1080 × 1350 (4:5)", length: "Carousel 2-7 slides: slide 1 the hook, the last one the call to action", note: "The profile grid crops to 3:4, so keep words 40 px clear of the left and right edges. Learning carousel: question → common trap → solution → your turn." },
  { format: "Puzzle reel", size: "1080 × 1920 (9:16)", length: "15-20 s, loops well", note: "Question on screen within 1 second (no logo intro); a 5-second think pause; then the explained answer." },
  { format: "Demo reel / Short", size: "1080 × 1920 (9:16)", length: "15-30 s (Shorts up to 60 s for a walkthrough)", note: "Hook in the first 2 seconds; captions on screen (most people watch muted); nothing important in the bottom 20 % or right 15 % (buttons)." },
  { format: "YouTube video", size: "1920 × 1080 (16:9)", length: "4-8 minutes", note: "One question per video ('How to prepare for IMO Class 3'); thumbnail 1280 × 720 (thumb format)." },
  { format: "Story / Status", size: "1080 × 1920", length: "1-3 a day", note: "Poll stickers on puzzles: the Studio makes the picture (with room for the sticker) and the poll text; you add the sticker by hand in the Instagram app (the API can't). Link sticker to the exam page." },
];

export const TIMES = [
  { slot: "7:30 PM IST, Mon-Fri", local: "6:00 PM UAE · 5:00 PM Saudi", why: "After school and tuition, before dinner: the evening window where Indian engagement peaks. Main slot." },
  { slot: "5:30 PM IST, Monday", local: "4:00 PM UAE", why: "The smart trick reel: after school, while homework is on the table, so parents can try it with their child that evening." },
  { slot: "1:00 PM IST, Wednesday", local: "11:30 AM UAE", why: "The week's first blog post, at lunchtime: a test slot. Keep it if its reach matches the evening posts after four weeks." },
  { slot: "11:00 AM IST, Saturday", local: "9:30 AM UAE", why: "What's on at SkillStar: weekend morning, also the Gulf weekend." },
  { slot: "6:00 PM IST, Saturday", local: "4:30 PM UAE", why: "The second blog post: a relaxed weekend read." },
  { slot: "10:30 AM IST, Sunday", local: "9:00 AM UAE", why: "Relaxed family morning in India and a weekend in the UAE: the weekend practice sheet." },
  { slot: "After 4 weeks", local: "", why: "Instagram Insights → Total followers → Most active times: move the slots to when your own followers are online." },
];

export const CAPTIONS = [
  "First line = the hook or the question (it's all most people see).",
  "3-6 short lines in simple English. Malayalam (or another Indian language) only for a post you ask for.",
  "ONE main action per post, set by its slot: comment an answer (a puzzle), save it (a sheet or guide), follow the series, try SkillStar (a demo) or read the article. Never several asks at once.",
  "The answer is in the post (a slide, the reel or the caption's last line): SkillStar offers MORE practice, never the missing answer.",
  "The useful part first, the app invitation last (the Studio adds the store links after your words); the logo stays small.",
  "No engagement bait: \"like and share\", \"tag 3 friends\", \"comment YES\", \"follow for follow\". Meta and YouTube show it to fewer people, and the copy check blocks it.",
  "Hashtags are added to every post by the Studio: #SkillStar, the post's own tags, then the exam, the class, the subject, the pillar and a parent tag (e.g. #OlympiadPrep #IndianParents). Instagram takes 5 at most (since December 2025), Facebook 3, LinkedIn 4, YouTube 5. Hashtags and posting times are details: a strong first line and a useful post matter far more.",
  "Reply to every comment, ideally within the first hour (💬 Comments drafts the replies): helpful replies with the explanation are how a puzzle becomes a conversation.",
];

// The closest things to a shortcut (owner's question 2026-11-23: "is there a cheat code?"). There is
// no guaranteed one; these are the levers that work for a page that isn't a full-time creator.
export const GROWTH = [
  { id: "useful", icon: "🎁", title: "A reason to follow before installing", text: "Every post is complete and useful on its own (the answer, the tip, the sheet). People follow pages that help them, then try the app." },
  { id: "series", icon: "🔁", title: "Named, numbered series", text: "\"Puzzle of the week #12\", \"Smart trick #5\", \"15-second puzzle\", \"Weekend practice sheet\": a recurring series tells people what they'll get by following. The planner numbers them." },
  { id: "replies", icon: "💬", title: "Reply in the first hour", text: "The 💬 Comments tab checks new comments about 45 minutes and 3 hours after each post and drafts a helpful reply; you read it and click Send. Replies keep the conversation (and the reach) going." },
  { id: "partners", icon: "🤝", title: "Borrow a relevant audience", text: "Teachers, tuition centres and small parenting pages: co-post a puzzle or a worksheet as an Instagram collab (it shows to both accounts' followers). A small, relevant audience beats a large one. Keep the list in Partners (Plan tab); add a partner's handle to a post's Collab field." },
  { id: "trial", icon: "🧪", title: "Trial Reels", text: "A reel marked 🧪 Trial goes to non-followers first, so you can test a new opening without your followers seeing it. Graduate it in the Instagram app if it does well (or let Instagram do it automatically). No guarantee of reach: it's a cheap test." },
  { id: "measure", icon: "📈", title: "Measure what brings the right people", text: "📈 Results reads every post's reach, watch time, saves, shares, follows and profile visits, plus app installs per post and new families per day from SkillStar, and says what to test next." },
  { id: "focus", icon: "🎯", title: "One audience for a month (optional)", text: "Settings → Plan: focus classes and subjects narrow the puzzles to one group (e.g. Class 3-6 Maths) so you can see what works for them. Blank = rotate through every class and subject (today's setting)." },
];

// What a week's numbers mean and what to try next (📈 Results applies it automatically: src/insights.mjs).
export const REVIEW_GUIDE = [
  { seen: "People leave the reel early", next: "A clearer opening: the question or the benefit on screen in the first second, no logo intro, a faster explanation." },
  { seen: "Views go up but follows don't", next: "A clearer audience and a recurring series: say what comes next and when." },
  { seen: "Profile visits go up but clicks don't", next: "A clearer bio, a pinned \"Start here\" post and the link." },
  { seen: "Clicks go up but sign-ups don't", next: "Look at the landing page and the sign-up steps (skillstar.in)." },
  { seen: "Lots of saves", next: "Make more of that kind (practice sheets, checklists, guides)." },
  { seen: "Lots of shares", next: "Parents pass it on: post more of that topic and that format." },
];

// For the Partners card: a first message to a teacher, tuition centre or parenting page. The owner
// sends it themselves (by DM or email), never the Studio.
export const PARTNER_PITCH =
  "Hi {name}! I'm the parent behind SkillStar (skillstar.in), a learning app that helps children practise for Olympiads and scholarship exams through puzzles. Would you like to co-post a puzzle or a worksheet with us as an Instagram collab? We make it (original questions, answers explained), you check it, and it shows on both pages. Happy to tailor it to your students' classes. No cost either way.";

export const LEADS = [
  "Bio link → skillstar.in/about; exam posts link to the exam's own page (link_path). The Studio adds utm tags to every link.",
  "The app (Google Play and App Store, 'SkillStar: The Exam Mentor') as extra links in every bio. The Studio puts both store badges on every poster and reel and both links in every caption (Instagram: 'search on Google Play / the App Store').",
  "WhatsApp click-to-chat in every bio; quick replies with the sign-up link.",
  "Stories: link sticker on exam guides and puzzle answers.",
  "Pin three posts on Instagram: a \"Start here\" carousel (what you'll get by following: Monday smart trick and puzzle, Friday reel, Sunday practice sheet; how SkillStar helps; how to try it free), meet Baba, the best puzzle. Story highlights: How it works · Baba · Exams · Puzzles · FAQ.",
  "Measure weekly in 📈 Results: reach, watch time, saves, shares, follows and profile visits per post (the platforms' insights), app installs per post and new families per day (SkillStar, aggregates only). The site has no ad pixels or trackers on purpose (children's privacy).",
];

export const SEASONS = [
  { when: "Nov-Feb", what: "Olympiad season in schools: puzzles and exam guides carry the week." },
  { when: "Feb-Mar", what: "Board exams and state scholarship exams: calm-exam tips and exam guides. Check each exam's dates in its About the exam section before naming a date." },
  { when: "Apr-Jun", what: "New school year (CBSE and Gulf schools in April, Kerala in June): 'start the year right', how it works, class syllabus pages." },
  { when: "Holidays", what: "India Apr-May, Gulf Jul-Aug: a '15 minutes a day' challenge with a puzzle every day." },
  { when: "Important days", what: "Children's Day, Teachers' Day, Republic Day, National Science / Mathematics Day, festivals...: a wishes poster, a reel about the day's story and a blog article; for major days, a wishes banner in SkillStar (credits only when you choose). Festival dates come from Google's Holidays in India calendar or you, never guessed (Plan tab → Important days)." },
];

export const PAID = [
  "Not before month 2: organic posts first show which ideas work. Paid ads buy exposure, never followers or customers.",
  "Then boost only a post that already brought the right people (📈 Results: follows, saves, installs): about ₹300-500 a day for 5-7 days each, the two best of the month.",
  "Judge a boost by app installs, new families and practice tests taken (📈 Results), never by likes.",
  "Audience: adults 25-50 interested in parenting/education across India, then the UAE, Qatar and Saudi Arabia. Never target anyone under 18.",
  "Before spending in the Gulf, check that families there can pay (Google Play prices are local; web payments need Razorpay international cards).",
  "Same rules as every post: docs/marketing/ad-copy.md (no pixels, no urgency, no promised marks).",
];

export const RULES = [
  "Talk to parents. Children appear only as the owner's own, with consent; never anyone else's child.",
  "No promised marks, ranks or results; no 'best' or 'No. 1'; no urgency or countdown pressure.",
  "Exam names belong to their organisers: posts that name an exam carry the not-affiliated line (added automatically).",
  "Puzzles are original and checked twice; never copy an organiser's paper.",
  "YouTube: 'not made for kids' only works while posts really talk to parents. Did-you-know and important-day Shorts say \"Quiz your child tonight\" / \"Share this with your child\": never a video aimed at children (that would have to be made for kids: no comments, so no challenges).",
  "Everything we post is public: Instagram, Facebook, LinkedIn (PUBLIC) and YouTube (public, not made for kids). Until Google's API audit passes YouTube keeps uploads private: the Calendar flags them and 'Make public' fixes them once it passes.",
  "AI voices and AI presenters are labelled (automatic).",
  "Challenges: entry is answering only (the answer + the family's SkillStar ID in a comment). Never ask for likes, follows or shares; never name or picture a winner, a handle or a SkillStar ID in a post.",
  "Blog and guides: kind, honest, no invented studies, numbers or citations; exam 'cheat codes' only ever means honest exam-day strategies and smart methods.",
  "Smart tricks are honest methods (shortcuts, memory hooks, rules), correct and checked twice, and say where they stop working; never called cheat codes or hacks (the copy check blocks those words).",
  "A post that links a blog article, guide or challenge goes out only once that page is published (the Studio holds it until then).",
  "One main action per post, and the answer in the post itself (except the monthly challenge, whose answer waits until it closes).",
  "Never buy followers, likes or views; no engagement groups (pods), automated comments, \"follow for follow\" or giveaways unrelated to learning: they bring the wrong audience and the platforms push the page down.",
  "Collab partners are real teachers, tuition centres or parenting pages who agreed to it; never tag an account as a collaborator without asking.",
];

// Setup checklist. `auto` items tick themselves from the Studio's own state.
export const CHECKLIST = [
  { id: "mail-alias", phase: "Week 0 · Set up", text: "ImprovMX: add the alias social@skillstar.in → your Gmail." },
  { id: "google-account", phase: "Week 0 · Set up", text: "Google account with social@skillstar.in (2-Step Verification on, backup codes saved)." },
  { id: "instagram", phase: "Week 0 · Set up", text: "Instagram @skillstar.in, Professional → Business, category Education, 2FA on." },
  { id: "facebook-page", phase: "Week 0 · Set up", text: "Facebook Page 'SkillStar' from your personal profile, username @skillstar.in." },
  { id: "meta-business", phase: "Week 0 · Set up", text: "Meta business portfolio (email social@skillstar.in) with the Page and Instagram added." },
  { id: "youtube", phase: "Week 0 · Set up", text: "YouTube Brand Account channel (@SkillStarIN), 'not made for kids', phone verified, picture + banner + description." },
  { id: "whatsapp", phase: "Week 0 · Set up", text: "WhatsApp Business on a separate number, business profile, greeting + quick replies, Channel created." },
  { id: "linkedin", phase: "Week 0 · Set up", text: "LinkedIn Company Page SkillStar (later), and its link in Studio → Settings." },
  { id: "profile-kit", phase: "Week 0 · Set up", text: "Profile kit made and uploaded: picture everywhere, YouTube banner, Facebook and LinkedIn covers.", auto: "profileKit" },
  { id: "bios", phase: "Week 0 · Set up", text: "Same name, bio (it says why to follow: puzzles and exam-prep tips every week), links (skillstar.in/about + both store apps) and WhatsApp link on every account." },
  { id: "connect-meta", phase: "Week 0 · Set up", text: "Studio → Connections: Instagram + Facebook connected.", auto: "connected:instagram_facebook" },
  { id: "connect-youtube", phase: "Week 0 · Set up", text: "Studio → Connections: YouTube connected.", auto: "connected:youtube" },
  { id: "connect-linkedin", phase: "Week 0 · Set up", text: "Studio → Connections: LinkedIn connected.", auto: "connected:linkedin" },
  { id: "links", phase: "Week 0 · Set up", text: "Studio → Settings: profile links filled in (Instagram, Facebook, YouTube, WhatsApp channel).", auto: "links" },
  { id: "connect-skillstar", phase: "Week 0 · Set up", text: "SkillStar connected: make a Studio token at skillstar.in/admin/studio-connection (superadmin) and paste it in Studio → Settings → General.", auto: "skillstar" },
  { id: "comment-scopes", phase: "Week 0 · Set up", text: "Challenge comments: connect Instagram + Facebook again with instagram_manage_comments and pages_read_user_content, and YouTube again (comments scope). Connections shows what's missing.", auto: "comments" },
  { id: "insight-scopes", phase: "Week 0 · Set up", text: "Results and replies: connect Instagram + Facebook again with instagram_manage_insights, read_insights and pages_manage_engagement, and YouTube again (YouTube Analytics), so 📈 Results can read each post's numbers and 💬 Comments can send your replies. Connections shows what's missing.", auto: "insights" },
  { id: "first-grid", phase: "Week 1 · Before telling anyone", text: "Publish 6-9 posts first so a visitor sees a full profile: 3 puzzles, 2 demos, 2 exam guides, 1 how-it-works, 1 what's on." },
  { id: "highlights", phase: "Week 1 · Before telling anyone", text: "Instagram Story highlights: How it works · Baba · Exams · Puzzles · FAQ. Pin 3 posts." },
  { id: "start-here", phase: "Week 1 · Before telling anyone", text: "Pin a \"Start here\" carousel: what parents get by following (Monday smart trick and puzzle, Friday reel, Sunday practice sheet), how SkillStar helps, how to try it free. Ask Claude to make it (/promo)." },
  { id: "announce", phase: "Week 2 · Launch", text: "Share the accounts with your own contacts, family groups and WhatsApp Status (your own network only, no spam)." },
  { id: "weekly-plan", phase: "Every week", text: "Monday: ✨ Make this week's posts in the Calendar (also drafts the week's blog posts, guide, digest and challenge in SkillStar). Review and approve; ✨ Plan this day on a Calendar day to change one day." },
  { id: "weekly-content", phase: "Every week", text: "📰 Content tab: read and Publish each blog post and the guide before its social post (Wed 1 PM, Thu, Sat 6 PM); Sunday: Send the weekly digest (email + opt-in push)." },
  { id: "monthly-challenge", phase: "Every month", text: "🏆 Challenges: publish the month's challenge before its first-Monday launch post; after it closes, Fetch comments, check the answers and Award the winners before the results post." },
  { id: "replies", phase: "Every week", text: "Reply to every comment and message, ideally within the first hour: 💬 Comments drafts the replies, you click Send." },
  { id: "polls", phase: "Every week", text: "Monday and Friday: post the puzzle's 📊 story poll by hand (post drawer → Story poll: share the picture, add Instagram's poll sticker, paste the question and answers)." },
  { id: "trial-reels", phase: "Every week", text: "Mark one reel a week as 🧪 Trial (post drawer) to test a new opening with non-followers first." },
  { id: "weekly-review", phase: "Every week", text: "Friday: 📈 Results → this week's review (what worked, what to test next). Ask Claude for more of what worked." },
  { id: "partners", phase: "Every month", text: "🤝 Partners (Plan tab): contact 3-5 teachers, tuition centres or parenting pages; co-post one puzzle or worksheet as a collab with each who agrees." },
  { id: "adjust-times", phase: "Month 2", text: "Move the posting times to Instagram's 'Most active times' for your followers (src/socialPlan.mjs WEEK)." },
  { id: "boost", phase: "Month 2", text: "Optional: boost a post that already brought the right people (₹300-500/day, parents 25-50, India then the Gulf); judge it by installs and new families in 📈 Results, not likes." },
];

// Every slot on that weekday, in time order (a day can hold more than one).
export function slotsFor(dayOfWeek) {
  return WEEK.filter((s) => s.day === dayOfWeek).sort((a, b) => a.time.localeCompare(b.time));
}
export const slotFor = (dayOfWeek) => slotsFor(dayOfWeek)[0] || null;

// The whole plan as plain JSON (functions turned into sample briefs) for the Plan tab
// and studio_brief.
export function planView() {
  const sample = { cls: "Class 4", subject: "Maths", ...trickFor(30), exam: "IMO", feature: DEMO_FEATURES[0], blog: { topic: "calm exam mornings" }, whatsOn: WHATS_ON_EVERGREEN[0], gk: GK_TOPICS[0] };
  return {
    updated: PLAN_UPDATED,
    goal: GOAL,
    audiences: AUDIENCES,
    identity: IDENTITY,
    accounts: ACCOUNTS,
    later: LATER,
    profileKit: PROFILE_KIT,
    pillars: PILLARS,
    week: WEEK.map(({ brief, ...s }) => ({ ...s, brief: `${brief(sample)} ${slotExtras(s, 1)}`.trim(), ...(s.action ? { actionLabel: ACTIONS[s.action].label } : {}) })),
    actions: ACTIONS,
    growth: GROWTH,
    reviewGuide: REVIEW_GUIDE,
    partnerPitch: PARTNER_PITCH,
    challenge: Object.values(CHALLENGE_SLOTS).map(({ brief, ...s }) => ({ ...s, brief: brief({ challenge: null }) })),
    days: Object.values(DAY_SLOTS).map(({ brief, ...s }) => ({ ...s, brief: brief({ day: { name: "Children's Day", note: "Jawaharlal Nehru's birthday." } }) })),
    whatsOnEvergreen: WHATS_ON_EVERGREEN,
    sunday: SUNDAY,
    frequency: FREQUENCY,
    formats: FORMATS_GUIDE,
    times: TIMES,
    captions: CAPTIONS,
    leads: LEADS,
    seasons: SEASONS,
    paid: PAID,
    rules: RULES,
    checklist: CHECKLIST,
  };
}
