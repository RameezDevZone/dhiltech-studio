# SkillStar's rules in the Studio

The owner's decisions for SkillStar, carried over from its first Studio. They apply to the SkillStar app
(`has("exams")`, `has("content")`, `has("family")`); the shared machinery they describe serves every app.
SkillStar's repo has the backend side (`/api/v1/studio/*`) and `docs/marketing/ad-copy.md`.

- **What it writes to SkillStar**: with the Studio token (Settings → General, `src/skillstar.mjs`) it writes DRAFTS
  through `/api/v1/studio/*`: blog, guides, digest, challenges, banners, challenge entries. **AI drafts, the owner clicks**
  (owner's decision 2026-11-14): publishing, sending, awarding, activating and "Make public" happen only from the owner's
  click (`src/serverContent.mjs`), each behind a one-shot claim. ✅ Approved content items go out at `plannedFor`
  from the scheduler. Never add an MCP tool or a maker step that calls them. It never holds parents' email addresses.
- **Screens from QA, facts from live.** Never point captures at live or at a real family's account.
- **Baba is ബബ in Malayalam** (ബബയോടൊപ്പം, ബബയോട്), never ബാബ: owner's rule, enforced by `rules.mjs` (`baba-ml`).
- **English by default** (owner's rule 2026-10-23): posts speak to parents across India, then the
  Gulf. Every language default is `en`; Malayalam (or both) only when the owner asks for that post.
  Keep Malayalam support (templates, fonts, rules) working for those posts.
- **Family photos**: only people added with consent (owner + their children). Uploads only through
  `people.addPhoto` (type sniffed, metadata stripped). No child's school/home/location in a post; no
  AI-invented realistic children; generated voices/presenters are disclosed (`aiVoice`/`aiPresenter`).
- **✨ Make this week's posts** (`src/maker.mjs`, owner's request 2026-10-31): plans the week, then the
  AI agent (AI: editing, else AI: writing) fills each idea: template input + captions → `checkCopy` →
  render → look and fix → **draft**. It never approves or publishes; it runs as the `make-week` job (busy).
  A slot the run didn't get through stays an **idea**: ✨ on its Calendar card (and ✨ Make this post in its
  drawer) retries just that one (`makeOne`, `POST /api/posts/:id/make`, job `make-post` tagged with its
  `postId`) from the same brief, with the week's other posts for context and nothing more to answer.
  Only an idea without files: a draft keeps its files (✨ Correct changes those instead).
- **Community (phase 4)**: `studio_brief.challenges` / `newsletters` / `blog` carry a `linkPath` each. A
  challenge post takes its prize, dates and rules only from the API (credits, never rupees; no countdowns)
  and links its rules page; ✨ Make a post (`challengeIdea`) only adds an idea/draft, never approved.
- **Content plan** (`src/content.mjs`, 📰 Content tab, MongoDB `content`): blog A Wed 07:00, guide Thu
  07:00 (exam guide / app how-to in turn; app guides only about real features), blog B Sat 07:00, the
  digest Sun 17:00, the challenge on the first Monday (open 7 days, answer on the third Monday).
  Ids are fixed per slot (idempotent). Topics rotate (`BLOG_TOPICS`), never repeat a SkillStar title;
  an important day in the week takes a blog slot; **science news only from a real web search with its
  sources kept** (`findNews`), else that topic is skipped. Writing rules in `ARTICLE_RULES`; drafts pass
  `checkCopy` and SkillStar's guide checks (fed back to the AI). A post linking a `/blog/`, `/guides/`
  or `/challenges/` page goes out only once it's published (`postGate`, used by `publishPost`: the post
  stays approved and `held`, re-checked every 15 minutes; `checkPost` warns).
  **A digest is judged on the day it's sent** (`src/sendDate.mjs`): `whatsOnFacts({ at })` leaves out what has ended
  by then and this week's counts, the AI gets the send time, and `staleDates` runs at draft, approval and sending.
  The same for Saturday's "What's on" post: `whatsOnBrief(week, { at })`, checked by the maker, `checkPost` and `publishPost`.
- **Challenges** (`src/challenges.mjs`): SkillStar ID = the family's invite code (7 chars today per the backend, 8 also read;
  `ID_ALPHABET`); `parseSkillstarId`, `judgeAnswer` (normalised; AI only suggests from the comment's
  words, never a handle); comments from FB/IG Graph (`instagram_manage_comments`,
  `pages_read_user_content`) and YouTube `commentThreads` (scope `youtube.force-ssl`); entries upserted
  to SkillStar; Studio copies (`challenge_entries`) purged 90 days after the end. A challenge always launches
  with a **poster** (`challenge` template; IG, FB, WhatsApp) **plus a YouTube Short** of the same puzzle (owner's rule
  2026-11-14): `CHALLENGE_SLOTS.launch` + `.short` on the first Monday, or 📣 Make launch posts (`launchPosts`, posts carry
  `challengeId`) for a hand-made challenge; comments on both are linked after publishing. Entry is answering
  only: never likes, follows or shares (`follow-to-enter` rule). Daily fetch shares the search check's
  slot (`nextCommentsFetch`, in `nextWakeAt` and `busy`).
- **Important days** (`src/importantDays.mjs`, `important_days`, seeded once with `claimOnce`, then the
  owner's): fixed dates + festivals whose dates come ONLY from Google's Holidays in India calendar
  (Calendar API, the Search service account) or the owner; an unconfirmed date never drives a post.
  The import also runs by itself in the daily search slot, at most weekly and only while a festival has no next
  date (`nextFestivalImport`, in `nextWakeAt` / `busy`); a date the owner removes is kept in `rejected` and never re-imported.
  The planner adds a wishes poster + a reel about the day; major days without a plan remind (14 days,
  Plan tab badge). Banners are SkillStar promotion drafts (credits 0 = wishes only by default); ✨ Write with AI (`suggestWishes`, makerProvider) only fills the dialog: family-facing words, `checkCopy`, no money, no credits on a wishes-only day, 3 tries.
- **Weekly rhythm keys by date + time (+ slot id)**, never by date alone (`planner.taken`): a day can
  hold several slots. ✨ Plan this day (`src/planDay.mjs`, job `make-day`) replaces only idea/draft
  posts and planned/drafted content, never approved/published/sent ones.
- **YouTube Shorts talk to parents** ("Quiz your child tonight", "Share this with your child"): the
  channel is not made for kids and challenges need comments. Everything is published public; when
  YouTube keeps a video private (no API audit yet) the Calendar flags it and "Make public" is the
  owner's click (`videos.update`); the privacy default is never changed silently.
- **Social media plan** (`src/socialPlan.mjs`, owner's request 2026-10-23): accounts, profile kit,
  pillars, the weekly rhythm (`WEEK`, several slots a day allowed, used by `planner.planWeek`;
  `CHALLENGE_SLOTS`, `DAY_SLOTS`), formats, checklist. Shown in the
  📋 Plan tab (`/api/plan`), given to Claude via `social_plan` and `studio_brief.socialPlan`,
  explained in `apps/skillstar/docs/social-media-plan.md`: change the three together. Checklist ticks live in the
  `plan` collection (`planStore.mjs`); items with `auto` tick themselves. Posts speak to parents,
  never to children (13+ platforms, DPDP, YouTube made-for-kids).
- **Growth** (owner's request 2026-11-23, root §27 "Growth"): each weekly slot asks for ONE thing (`action`) and
  puzzles give their answer in the post (only a running challenge keeps it); series are numbered; the
  `engagement-bait` rule blocks "like and share / tag friends / comment YES". 📈 Results (`insights.mjs`) and
  💬 Comments (`comments.mjs`) run in `nextWakeAt` / `busy` like the other daily jobs. **A comment reply reaches a
  platform only from the owner's Send click** (never MCP, never the scheduler), never on a challenge launch
  post, and no commenter name goes to an AI. The story poll picture (role `poll`) is never auto-published.
  Collaborators only from partners who agreed; `partners` holds public details only. Results read aggregates:
  nothing about a person, from the platforms or from SkillStar (`/studio/growth`).
- **Voiced reels** (owner's request 2026-11-23): a scene's / hands step's / board line's `say` is voiced line by line
  (`video.narrate`, `voice.speakLine`, cached) and its scene or step stretched to fit, so voice and picture stay
  together; `say` words are copy-checked (`textsOf`) and the post is marked `aiVoice`. Smart tricks (`mon-trick`)
  rotate every class band and subject and are honest methods, never "cheat codes".
