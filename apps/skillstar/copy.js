/**
 * Public marketing copy: the landing page, the About page (the ad landing
 * page), search-engine descriptions and structured data all read from here,
 * so what an ad promises, what Google shows and what the page says can't drift.
 *
 * Every claim must be true of the product as built. Ad copy that reuses these
 * lines lives in docs/marketing/ad-copy.md.
 */

export const TAGLINE = "Every child is a star. Let's help them shine.";

export const DESCRIPTION =
  "SkillStar turns Olympiad, scholarship and entrance exam prep into a game children love, so they build real skills, grow in confidence and walk into every exam ready to shine.";

export const BABA_LINE =
  "And whenever they need a hand, Baba, our patient AI tutor, explains one topic at a time, cheers every small win and suggests what to try next.";

export const HOME_HERO = {
  eyebrow: "✨ Every child is a star",
  title: "Olympiad and scholarship prep that feels like play",
  lead: DESCRIPTION,
};

export const ABOUT_HERO = {
  eyebrow: "About SkillStar",
  title: "Built to help every child shine",
  lead: "SkillStar is where exam prep stops feeling like homework. Children explore bite-size topics, play their way through mock tests and collect stars as they grow.",
  sublead: BABA_LINE,
};

export const STORY = [
  "Every child has a spark. Endless worksheets and exam pressure can dim it, so we set out to build a place where practice feels like play.",
  "On SkillStar, children explore their syllabus one bite-size topic at a time, learn with Baba, and try mock tests that are marked the instant they finish. Stars, badges and streaks celebrate every step, and every result is encouraging, so they come back because they want to.",
  "Parents stay in charge from day one. You set up the family, decide what to unlock, follow every score and can read every conversation with Baba.",
];

export const SECTION_TITLES = {
  pillars: "Everything they need to shine",
  exams: "Olympiads, scholarships and entrance exams, all in one place",
  baba: "A tutor who never runs out of patience",
  steps: "From sign-up to first star in three steps",
  parents: "Peace of mind for parents",
};

export const CTA = {
  title: "Ready to watch your child shine?",
  home: "Join free, add your little stars and start their first adventure today.",
  about: "Join free today and let Baba help with the very first topic.",
};

// The apps: Google Play since 31 Oct 2026, App Store since 6 Nov 2026. Name and links: src/config/apps.js.
export const APP = {
  eyebrow: "📱 Now on Android and iPhone",
  title: "Take SkillStar everywhere",
  text: "Get SkillStar: The Exam Mentor from Google Play or the App Store, on your phone or tablet. It's the same SkillStar: sign in with the same account and your children, their progress and your credits are all there.",
  hero: "Also on Android and iPhone: get the app",
};

export const EXAM_EXAMPLES = "Olympiads like IMO, NSO and IEO, scholarship exams like NMMS and LSS/USS, and more";

// Exams SkillStar prepares for, in display groups. Organisers are named only
// where certain; `classes` is the exam's own eligibility. Deliberately absent,
// because there's nothing to prepare for: KVPY (scrapped 2022, merged into
// INSPIRE), NTSE (on hold since 2021) and PM YASASVI (entrance test dropped,
// selection is on school marks). JEE-level coaching tests (FIITJEE, VMC,
// ResoFAST, Vedantu) are out of scope for LKG–12 play-based learning.
// Geo Genius is left out too: its official site now hosts unrelated gambling
// content and there's no sign of an edition since 2022-23 (checked 29 Sep 2026).
// `path` is the exam's public page (a catalog slug, or a directory search for a
// group of exams). SpellBee has none: there is no SpellBee content on SkillStar yet.
export const EXAM_GROUPS = [
  {
    title: "Olympiads & talent exams",
    exams: [
      { short: "IMO", path: "/exam-prep/imo", name: "International Mathematics Olympiad", by: "SOF", classes: "Classes 1–12", icon: "➗" },
      { short: "NSO", path: "/exam-prep/nso", name: "International Science Olympiad (formerly NSO)", by: "SOF", classes: "Classes 1–12", icon: "🔬" },
      { short: "IEO", path: "/exam-prep/ieo", name: "International English Olympiad", by: "SOF", classes: "Classes 1–12", icon: "📖" },
      { short: "NSTSE", path: "/exam-prep/nstse", name: "National Level Science Talent Search Exam", by: "Unified Council", classes: "Classes 1–10", icon: "🧪" },
      { short: "UCO", path: "/exam-prep/uco", name: "Unified Cyber Olympiad", by: "Unified Council", classes: "Classes 2–10", icon: "💻" },
      { short: "SilverZone", path: "/exam-prep/silverzone-olympiads", name: "SilverZone Olympiads", by: "SilverZone Foundation", classes: "LKG–Class 12", icon: "🥈" },
      { short: "Spell Bee", name: "SpellBee International", by: "SpellBee International", classes: "Classes 1–9", icon: "🐝" },
      { short: "INO", path: "/exam-prep?q=HBCSE", name: "Indian National Olympiads", by: "HBCSE", classes: "Classes 8–12", icon: "🏅" },
      { short: "MSAT", path: "/exam-prep/msat", name: "Malappuram Sahodaya Aptitude Test", by: "Malappuram Sahodaya", classes: "LKG–Class 12 · Malappuram district, Kerala", icon: "📝" },
    ],
  },
  {
    title: "Scholarship & entrance exams",
    exams: [
      { short: "LSS / USS", path: "/exam-prep/kerala-lss-uss", name: "Kerala CM Kids Scholarship", by: "Government of Kerala", classes: "Classes 4 and 7", icon: "🌴" },
      { short: "NMMS", path: "/exam-prep/nmms", name: "National Means-cum-Merit Scholarship", by: "State SCERTs", classes: "Class 8", icon: "🎓" },
      { short: "MSCE Scholarship", path: "/exam-prep/msce-scholarship", name: "Maharashtra Scholarship Exam", by: "MSCE Pune", classes: "Classes 4 and 7", icon: "📜" },
      { short: "JNVST", path: "/exam-prep/jnvst", name: "Jawahar Navodaya Vidyalaya Selection Test", by: "Navodaya Vidyalaya Samiti", classes: "Entry to Classes 6, 9 and 11", icon: "🏫" },
      { short: "AISSEE", path: "/exam-prep/aissee", name: "All India Sainik Schools Entrance Exam", by: "NTA", classes: "Entry to Classes 6 and 9", icon: "🎖️" },
      { short: "TALLENTEX", path: "/exam-prep/tallentex", name: "ALLEN's Talent Encouragement Exam", by: "ALLEN", classes: "Classes 5–10", icon: "💡" },
      { short: "ANTHE", path: "/exam-prep/anthe", name: "Aakash National Talent Hunt Exam", by: "Aakash", classes: "Classes 5–12", icon: "🚀" },
    ],
  },
];

// School curriculum: live since December 2026 (syllabus topic by topic, plus
// papers and some tests). Classes 1-12 only: there is no LKG/UKG curriculum yet,
// and the only state board is Kerala's. `slug` is the public exam page.
export const CURRICULUM = {
  boards: [
    { name: "CBSE", slug: "cbse" },
    { name: "ICSE / ISC", slug: "icse-isc-cisce" },
    { name: "Kerala State Syllabus", slug: "kerala-state-syllabus-scert" },
  ],
  range: "Class 1 to Class 12",
};

export const GRADE_RANGE = "LKG to Class 12";

// Exam names belong to their organisers; SkillStar is independent. Shown
// next to every exam list so nothing reads as an official partnership.
export const EXAM_DISCLAIMER =
  "SkillStar is an independent practice platform and is not affiliated with, or endorsed by, the organisers of these exams. Exam names belong to their respective owners.";

export const PILLARS = [
  {
    icon: "🏆",
    title: "Exams, made exciting",
    text: "Olympiads, scholarship tests and entrance exams, with mock tests marked the moment they finish and results that always cheer them on.",
  },
  {
    icon: "📚",
    title: "A syllabus that's easy to follow",
    text: "Every exam broken into bite-size topics for your child's class, plus CBSE, ICSE and Kerala State Syllabus subjects from Class 1 to Class 12.",
  },
  {
    icon: "✨",
    title: "Practice that feels like play",
    text: "Stars, badges, levels and streaks turn a few minutes a day into a habit they actually look forward to.",
  },
];

export const BABA_POINTS = [
  "Explains one topic at a time, in words made for your child's age.",
  "Checks it has really sunk in with a quick quiz before moving on.",
  "Suggests the next topic, or the mock test they're ready for.",
  "Stays focused on learning, and every chat is open for you to read.",
];

export const STEPS = [
  {
    title: "Create your family account",
    text: "Sign up free in a minute with email or Google, and receive welcome credits to explore.",
  },
  {
    title: "Add your little stars",
    text: "A first name, date of birth and class is all we need, plus the world they love: space, jungle, ocean and more.",
  },
  {
    title: "Watch them play, learn and grow",
    text: "They explore topics, learn with Baba and take mock tests, collecting stars and badges along the way.",
  },
];

export const PARENT_POINTS = [
  {
    icon: "👪",
    title: "One account, the whole family",
    text: "Every child gets their own profile and theme. Credits are shared, so one purchase covers everyone.",
  },
  {
    icon: "📈",
    title: "Progress you can see",
    text: "Scores, streaks and topics mastered for every child, and Baba can tell you how each one is getting on.",
  },
  {
    icon: "🧑‍🏫",
    title: "Step into their shoes",
    text: "Browse every class and try any mock test yourself in the Family view.",
  },
  {
    icon: "🔒",
    title: "Safe and private by design",
    text: "We never ask for a child's gender, photo or school, and never show ads aimed at children.",
  },
];

export const FAQ = [
  {
    q: "What is SkillStar?",
    a: "A playful learning app for Indian children that makes Olympiad, scholarship and entrance exam prep feel like a game. Children work through bite-size topics, take mock tests marked instantly and learn with Baba, our AI tutor, while parents follow every step.",
  },
  {
    q: "Who is SkillStar for?",
    a: "Children from LKG to Class 12, and the parents cheering them on. Our youngest stars learn best with a grown-up beside them.",
  },
  {
    q: "Which exams can my child prepare for?",
    a: `${EXAM_GROUPS.map((group) => `${group.title}: ${group.exams.map((exam) => exam.short).join(", ")}`).join(". ")}. Everything is arranged by exam and by class, so your child only sees what's right for them.`,
  },
  {
    q: "Does SkillStar cover the school syllabus?",
    a: "Yes. CBSE, ICSE / ISC and Kerala State Syllabus subjects are here topic by topic for Class 1 to Class 12, so school learning and exam practice live in one happy place.",
  },
  {
    q: "Is SkillStar connected to the exam organisers?",
    a: EXAM_DISCLAIMER,
  },
  {
    q: "Who is Baba?",
    a: "Baba is SkillStar's friendly AI tutor. Baba explains one topic at a time, checks it has sunk in with a quick quiz, then suggests the next topic or a mock test. Parents can read every chat, and Baba never sees mock test answers.",
  },
  {
    q: "Is SkillStar free?",
    a: "Joining is free and every new family gets welcome credits. Lots of content costs nothing at all. Anything paid shows its price in credits before you decide, and one purchase covers every child on your account.",
  },
  {
    q: "Is my child's data safe?",
    a: "You own and control the account. We ask only for a child's first name, date of birth and class, never their gender, photo or school, and we never show children targeted ads or track them for advertising.",
  },
  {
    q: "What do I need to use it?",
    a: "A web browser on any phone, tablet or computer, or the SkillStar app for phones and tablets: search \"SkillStar: The Exam Mentor\" on Google Play or the App Store. One account works everywhere.",
  },
];
