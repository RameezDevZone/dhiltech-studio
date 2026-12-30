// The screens and walkthrough videos the media kit captures. Edit this file, not
// capture.mjs, to add, drop or reorder shots.
//
// A scene:
//   name     file name (and id for --only). Keep it short and kebab-case.
//   title    what the screen is, for SHOTS.md (the brief an AI app writes scripts from)
//   caption  a promo line for the shot. Must be TRUE of the app (CLAUDE.md §21).
//   as       "public" (signed out) | "family" (parent's Family view) |
//            "child" (first demo child) | "child:2" (second child)
//   path     a string, or async ({ data, learner }) => string | null
//            (null skips the scene, with the reason printed)
//   view     usePersistentState values, e.g. { "examFamily:MSAT:tab": "mocktests" }
//   baba     "home" | "parent" opens Baba's chat window (closed by default)
//   steps    async ({ page, tap, pause }) => {} run after the page settles
//   fullPage true captures the whole scrolling page, not just the first screen
//   devices  limit to some devices, e.g. ["desktop"]
//
// `data` helpers (all read-only API calls, resolved once before capturing):
//   data.firstFamily(learner)       a family with tests for that learner
//   data.playableExam(learner)      { exam, path } of an exam with a test they can open
//   data.publicFamilySlug()         an indexable /exam-prep/<slug> page
//
// Children's names in shots are the demo family's fictional children. Never point
// this tool at a real family's account.

const enc = encodeURIComponent;

// The topics themselves, not the card above them: the first Learn-with-Baba button, a third down the screen.
const showTopics = async ({ page, pause }) => {
  await page.getByRole("button", { name: /Baba/ }).first().evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight / 3)).catch(() => {});
  await pause(600);
};

export const devices = {
  // 2x/3x pixel density keeps text sharp when an editor zooms into a shot.
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 1024, height: 1366 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

export const scenes = [
  // ── Public pages (no login) ─────────────────────────────────────────────
  {
    name: "home",
    as: "public",
    path: "/",
    title: "Public home page",
    caption: "Exam prep that feels like play",
  },
  {
    name: "about",
    as: "public",
    path: "/about",
    title: "About page (the ad landing page)",
    caption: "Olympiads, scholarship and talent exams in one place",
  },
  {
    name: "exam-prep-index",
    as: "public",
    path: "/exam-prep",
    title: "Public list of every exam SkillStar prepares for",
    caption: "Find your child's exam",
  },
  {
    name: "exam-prep-family",
    as: "public",
    path: async ({ data }) => {
      const slug = await data.publicFamilySlug();
      return slug && `/exam-prep/${slug}`;
    },
    title: "Public page for one exam: syllabus topics and what's included",
    caption: "Every topic of the syllabus, laid out",
  },

  // ── Parent's Family view ───────────────────────────────────────────────
  {
    name: "family-dashboard",
    as: "family",
    path: "/dashboard",
    title: "Parent's Family view: profile switcher, family XP and level",
    caption: "One account for the whole family",
  },
  {
    name: "family-exams",
    as: "family",
    path: "/exams",
    title: "Exam families (Family view sees every class)",
    caption: "Every class, every exam",
  },
  {
    name: "family-mock-tests",
    as: "family",
    path: async ({ data, learner }) => {
      const family = await data.firstFamily(learner);
      return family && `/exams/${enc(family)}`;
    },
    view: async ({ data, learner }) => {
      const family = await data.firstFamily(learner);
      return family ? { [`examFamily:${family}:tab`]: "mocktests" } : {};
    },
    title: "One exam family, Mock Tests tab",
    caption: "Practice tests and real previous-year papers",
  },
  {
    name: "family-downloads",
    as: "family",
    path: async ({ data, learner }) => {
      const family = await data.firstFamily(learner);
      return family && `/exams/${enc(family)}`;
    },
    view: async ({ data, learner }) => {
      const family = await data.firstFamily(learner);
      return family ? { [`examFamily:${family}:tab`]: "downloads" } : {};
    },
    title: "One exam family, Downloads tab",
    caption: "Papers and worksheets to download",
  },
  {
    name: "family-progress",
    as: "family",
    path: "/analytics",
    title: "Progress page: scores over time and skills per child",
    caption: "See how each child is doing",
  },
  {
    name: "family-trophies",
    as: "family",
    path: "/trophies",
    title: "Family trophies: milestones and every child's badges",
    caption: "Celebrate every step",
  },
  {
    name: "family-wallet",
    as: "family",
    path: "/wallet",
    title: "Family credit wallet (parent only)",
    caption: "Simple credits, no subscriptions",
    devices: ["desktop", "tablet"],
  },
  {
    // Opening the parent chat starts a free Baba session for the demo account
    // the first time (no model call: the greeting is server-written).
    name: "family-baba-parent",
    as: "family",
    path: "/tutor/parent",
    title: "Baba, the AI tutor, answering a parent about their children's progress",
    caption: "Ask Baba how your child is doing",
  },

  // ── A child's view ─────────────────────────────────────────────────────
  {
    name: "child-dashboard",
    as: "child",
    path: "/dashboard",
    title: "A child's home screen in their own theme world, XP bar and streak",
    caption: "Their own world, their own pace",
  },
  {
    name: "child-exams",
    as: "child",
    path: "/exams",
    title: "Exams for the child's class only",
    caption: "Only what's right for their class",
  },
  {
    name: "child-syllabus",
    as: "child",
    path: async ({ data, learner }) => {
      const family = await data.firstFamily(learner);
      return family && `/exams/${enc(family)}`;
    },
    view: async ({ data, learner }) => {
      const family = await data.firstFamily(learner);
      return family ? { [`examFamily:${family}:tab`]: "syllabus" } : {};
    },
    steps: showTopics,
    title: "Syllabus checklist with Learn-with-Baba buttons",
    caption: "Tick off the syllabus, topic by topic",
  },
  {
    name: "child-exam-hub",
    as: "child",
    path: async ({ data, learner }) => (await data.playableExam(learner))?.path ?? null,
    title: "One exam's tests: previous-year papers and practice tests with last scores",
    caption: "Real papers, auto-marked",
  },
  {
    name: "child-mock-test",
    as: "child",
    path: async ({ data, learner }) => (await data.playableExam(learner))?.path ?? null,
    steps: async ({ page, pause }) => {
      // Opens the first test the child can play (read-only until they submit).
      await page.getByRole("button", { name: /Start!|Try Again/ }).first().click();
      await pause(1500);
    },
    title: "Mock test player: a question with options and the gentle timer",
    caption: "Feels like a game, works like an exam",
  },
  {
    name: "child-trophies",
    as: "child",
    path: "/trophies",
    title: "A child's trophy room: badges, milestones, streak",
    caption: "Badges and streaks keep them coming back",
  },
  {
    name: "child-baba",
    as: "child",
    path: "/dashboard",
    baba: "home",
    title: "Baba's chat window open on a child's lessons",
    caption: "An AI tutor that teaches one topic at a time",
  },
];

// Walkthrough videos (`npm run video`). Each runs in its own browser window and is
// saved as out/<run>/video/<name>.webm. Desktop gives the cleanest footage;
// native phone footage comes from the mobile Maestro flows (see README).
export const flows = [
  {
    name: "parent-tour",
    device: "video1080",
    as: "family",
    title: "A parent's quick tour: dashboard, exams, a family's tests, progress",
    run: async ({ go, tap, pause, scroll, data, learner }) => {
      await go("/dashboard");
      await pause(2500);
      await go("/exams");
      await pause(2000);
      const family = await data.firstFamily(learner);
      if (family) {
        await go(`/exams/${enc(family)}`);
        await pause(1500);
        await tap({ role: "tab", name: /Mock Tests/ });
        await pause(2500);
      }
      await go("/analytics");
      await pause(1500);
      await scroll(600);
      await pause(2000);
    },
  },
  {
    name: "child-tour",
    device: "video1080",
    as: "child",
    title: "A child's tour: their themed home, a test, trophies",
    run: async ({ go, tap, pause, data, learner }) => {
      await go("/dashboard");
      await pause(2500);
      const playable = await data.playableExam(learner);
      if (playable) {
        await go(playable.path);
        await pause(2000);
        await tap({ role: "button", name: /Start!|Try Again/ });
        await pause(3000);
      }
      await go("/trophies");
      await pause(3000);
    },
  },
];

// Video uses 1x pixels at full HD so the recording is 1920x1080.
export const videoDevices = {
  video1080: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
};
