# SkillStar media kit

Real screenshots and walkthrough videos of SkillStar for promo videos, ads and store
art, captured automatically as the **demo family**, so no real child ever appears.

**New here? Start with the step-by-step team guide:
[`docs/marketing/promo-media-guide.md`](../../docs/marketing/promo-media-guide.md)**
(setup on Windows/Ubuntu, demo login, mobile, making the ad).

| What | Tool | Command |
|---|---|---|
| Web app stills (desktop, tablet, phone) | Playwright, this folder | `npm run shots` |
| Web app walkthrough videos (1920×1080) | Playwright, this folder | `npm run video` |
| Native app stills + screen recordings (Android, iPhone, iPad) | Maestro in EAS / on a USB phone | `skillstar-mobile`: `npm run shots:cloud` or `npm run shots:device`, see [docs/mobile/08](../../docs/mobile/08-screenshots.md) |

## One-time setup

1. **Demo family on production.** Run `skillstar-backend/scripts/seed_demo_family.py`
   (docs/mobile/07 §6). Then sign in as it once and use it like a family: take a few
   tests, do a short Baba lesson, ask Baba a parent question. Whatever is there shows up
   in every later capture, so a lived-in account makes better pictures.
2. ```bash
   cd tools/media-kit
   npm run setup              # Playwright + its Chromium (about 120 MB, once)
   cp .env.example .env       # then fill in SHOTS_EMAIL / SHOTS_PASSWORD
   ```
   `.env` is gitignored. Use the demo family's login only, never a real family's
   or an admin's (the script warns if the account isn't a parent).

## Capturing

```bash
npm run shots                                    # every scene × desktop, tablet, phone
npm run shots -- --only child-dashboard,child-mock-test --devices phone
npm run shots -- --base-url http://localhost:5173   # a local stack instead
npm run shots -- --base-url https://qa.skillstar.in # the QA server (marketing captures)
npm run video                                    # walkthrough videos
npm run shots -- --headed                        # watch it work
```

Output goes to `out/<date-time>/`:

- `desktop/`, `tablet/`, `phone/`: PNGs at 2× / 3× pixel density, so they stay sharp
  when a video editor zooms in. Sizes are 1440×900, 1024×1366 and 390×844 CSS pixels.
- `video/*.webm`: walkthroughs at 1920×1080 with a visible pointer. Convert for editors
  that don't take WebM: `ffmpeg -i parent-tour.webm -c:v libx264 -crf 18 parent-tour.mp4`.
- `manifest.json`: every file with its device, size, viewer, page and caption.
- `SHOTS.md`: a brief for AI apps (below).

A scene with nothing suitable to show (e.g. no test the child can open) is skipped and
reported, not failed.

## Making scripts and ads with ChatGPT / Claude

Upload the PNGs you want **plus `SHOTS.md`** and ask, for example:

> Using these SkillStar screenshots (described in SHOTS.md), write a 30-second Instagram
> Reel script for parents: scene by scene, which screenshot to show, on-screen text and
> voice-over. Follow the rules at the top of SHOTS.md.

`SHOTS.md` tells the model what each image shows and repeats the ad rules from
`docs/marketing/ad-copy.md` (talk to parents, no urgency, no claims of results, exam
names belong to their organisers). Check every claim in what comes back against the app
before it goes out.

## Changing what's captured

Everything is in [`scenes.config.mjs`](scenes.config.mjs): device sizes, the list of
scenes (page, viewer, Baba window open or not, a tab to select, clicks to make first) and
the video flows. The file's header explains each field. Scenes find real pages through
read-only API lookups (`data.playableExam`, `data.firstFamily`), so they keep working as
the catalog changes. Captions must stay true of the app.

## Capturing from QA

Marketing captures come from QA (`https://qa.skillstar.in`) so live data is never touched.
QA's website shares CloudFront with live, which means `qa.skillstar.in/api/v1` is the
**live** API. For a `qa.` site the script therefore uses `/qa/api/v1` automatically
(override with `--api-url` / `SHOTS_API_URL`). The demo family must be seeded on QA
separately (`seed_demo_family.py` inside `backend-qa`), since QA starts with no families.

## How it works, and what it touches

- It signs in through `POST /auth/login`, puts the session into the app's own
  `localStorage` (the same `skillstar-auth` / `skillstar-active-child` state the app
  persists), and signs out (`/auth/logout`) at the end. Each device gets its own sign-in,
  so the refresh-token rotation never sees one token used twice.
- **Read-only**, with one exception: opening Baba's parent chat creates the parent's
  free Baba session the first time (a server-written greeting, no model call).
- Its user agent says "headless", so the backend doesn't count its page views
  (`usage_service._BOT_PATTERN`). Each sign-in still marks the demo account active for
  that day in Audience Insights, as any login does.

## Why not an MCP tool?

Considered and decided against (2026-10-14). The MCP server runs inside the production
backend, and putting a browser there makes the image much bigger and gives a public
server a browser that can be told where to go. ChatGPT also only connects to remote MCP
servers. Uploading this folder's PNGs and `SHOTS.md` gets the same result in any AI app.
If Claude Desktop or Claude Code should run captures on request later, a small *local*
(stdio) MCP wrapper around `capture.mjs` is the way to do it, with nothing on the server.
