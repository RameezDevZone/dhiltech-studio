# CLAUDE.md: Dhil Tech Studio

One marketing app for every Dhil Tech app (owner's request 2026-12). README.md says what it does; this is what to
keep true when changing it. Working on SkillStar? Read `apps/skillstar/CLAUDE.md` too.

## Many apps, one Studio
- **Everything runs inside an app**: `runInApp(id, fn)` (`src/tenant.mjs`). `settings`, `brand`, `paths` and `col()` always mean
  the current app's. There is **no default app** in the server: code without one must throw, never guess. `setDefaultApp` is
  for the command line and stdio MCP only.
- **No module-level state about an app.** Use `perApp(init)`. Never read `brand` or `settings` while a module loads (a template
  string at the top of a file counts).
- **Never `if (id === "skillstar")`.** Differences live in the profile (`apps/<id>/app.json`, `src/registry.mjs`) or behind a feature:
  `has("exams" | "content" | "family" | "heritage")`, in `src/brand.mjs` and `web/core.js`.
- Texts, prompts, descriptions and hints name `brand.name`. A test checks that DHIL Ludo's tools and prompts never say SkillStar.
- **Studio is for promotion, ASO and SEO; an app's admin work is in its own admin portal** (owner's rule, 2026-12-31): no player
  lists here, and DHIL Ludo's feedback is read there. SkillStar's feedback (`src/feedback.mjs`) and the company's Finance stay.
- Data: one database per app (`<company db>_<app_id>`) + the company one (apps, shared settings). Files: `library/<app>/…`.
  Settings marked `shared: true` (AI keys, storage) are the company's; social accounts never are.
- Requests carry `X-Studio-App` or `?app=`; MCP is `/mcp/<app>`, one app per connection.

## Gates that stay
- **Nothing publishes without the owner's approval.** AI, MCP and jobs only draft. Replies to comments and reviews go out only
  from the Send click. A post with check errors can't be approved. Status changes in `src/queue.mjs` are atomic: keep them so.
- **The Studio never changes a store listing.** ASO texts, pictures and exports are for the owner to upload.
- **Words on images are drawn by `src/templates/`**, never by an image AI: `aiPoster.mjs` asks for backgrounds without words.
- **Claims come from the app's `facts`.** No invented reviews, testimonials, players or numbers. No competitor names, not even in
  hidden store keywords (`copyRules.competitors`).
- **UGC is honest** (`src/ugc.mjs`): who made it is recorded and disclosed (`disclosure`), other people's clips need consent, no
  pretend customers. AI voices and presenters are disclosed (`aiVoice`, `aiPresenter`).
- **DHIL Ludo**: Gold and Cowries have no cash value (`virtual-currency` in `src/ruleSets.mjs`): no win money, cash or earn.
- **Children**: only the owner's own, with consent, metadata stripped; never a school, home or place; no AI-made realistic
  children. Their names live in the database, never in this repo.
- No commenter's or reviewer's name goes to an AI. Results are aggregates.
- Official store badges are never redrawn. Music in `brand/music` is ours (`scripts/make-music.py`): never add a downloaded track.

## Finance (`src/finance/`, docs/finance.md)
- The company's, so its routes run in no app and its data is in the company database. Never in MCP, never to an AI.
- `gst.mjs` is pure calculation in whole paise: change a rule there with a test. What can't be worked out is left out **and said**.
- Sales carry no buyer: `cleanSale` picks fields one by one. An app's token only goes to its own feed's address, no redirects.
- `filing.mjs`: which returns exist and the clicks on gst.gov.in. Change a step only after checking the portal's own guide.
- It prepares, it never files. It never wakes the host. No real figures, GSTIN or account ids in this repo.

## Ads (`src/ads/`, docs/ads.md)
- One app's, unlike Finance, but with Finance's Google sign-in (`googleAds.mjs`): read-only, read on a click, cached in the app's
  database. Never in MCP, never to an AI. Finance's own figures stay separate.
- An app is found by its store ids (AdMob) and its domain (AdSense), never by name. Amounts are estimates, and the page says so.
- Rates come from sums. "Worth a look" is fixed rules with a reason and a minimum: no benchmark we can't source.
- Limits and policy lines (`places.mjs`, `checklist.mjs`) are the platforms': change one only after reading its page.
- Campaign numbers are typed in: null is not zero, currencies are never added. The Studio buys and changes no advert.

## Phone (`src/phone.mjs`)
- adb arguments are arrays, serials, packages and typed text are checked: never build a shell string from input.
- Only `studio-rec-*` files are deleted from a phone, and only the Studio's own `screenrecord` is stopped.
- Tests use a fake adb (`useAdbForTests`).

## Machinery
- **Settings**: `SETTINGS_SCHEMA` (`src/config.mjs`), secrets `type: "secret"` (sealed, never returned or logged). `.env` is
  bootstrap only. A blank setting falls back to its default, so on/off needs a bool.
- **Files**: `persist` after writing under the library, `ensureLocal` before reading, `library.addAsset`. Must work with S3.
- **Long work shows in `busy`** and scheduled work in `nextWakeAt` (`idleReport` in `src/server.mjs`): a host that sleeps when idle
  must not power off in the middle. Automatic polling sends `X-Studio-Background: 1`.
- **Hosting**: beyond localhost it needs `STUDIO_PASSWORD`; `/mcp` needs its token. Keep the host allowlist, the X-Studio header
  check and the login gate. The page audit fetches only the app's own public site (`ownPage` in `src/seoTools.mjs`).
- **Live host** (docs/hosting.md): sleeps when idle, one wake-up for all apps (`nextWakeAt` skips work overdue > 30 min).
  `deploy/host/*` is copied on every deploy. This repo is public: no account ids, instance ids or bucket names here.
- **Renders remember their input** (`extra.spec`, JSON only): ✨ Correct re-renders from it.
- **Search**: no "request indexing" call to Google (there is no API for normal pages). IndexNow engines are told separately.
- **WhatsApp**: the official Cloud API only, approved posts only, to the owner's own numbers.
- **X** is by hand: the scheduler marks it `by_hand`, the owner pastes the link.
- Malayalam vowel signs are Unicode marks (`\p{M}`): text regexes must include them.
- The web page is plain JS without a build: `core.js` (helpers), `app.js`, `studio.js` (apps, posters, UGC), `phone.js`, `store.js`.

## Tests
`npm test` needs the compose MongoDB; parts run side by side in their own databases. Changed a template or a reel? Look at the
picture, not only the exit code.
