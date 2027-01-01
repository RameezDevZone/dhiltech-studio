# Dhil Tech Studio

One marketing app for every Dhil Tech app. **SkillStar** and **DHIL Ludo** are in it now; the next
app is one form on the **🏠 All apps** page.

Each app keeps its own posts, files, social accounts, brand, copy rules and week plan. AI keys and
storage are shared. Nothing is posted until you approve it.

```
 You ──browser──► http://localhost:4747 ─► choose the app ─► make · review · Approve ─► posted at its time
 Phone ──USB────► 📱 screenshots and recordings ─► reels
 Claude Code ──MCP, one connection per app──► drafts only
                  MongoDB: one database per app + a shared one     files: library/<app>/ (or S3)
```

## Start it

You need Node 22 or newer, Docker (for MongoDB) and ffmpeg
(Windows: `winget install Gyan.FFmpeg`, Mac: `brew install ffmpeg`).

```bash
npm install
npm run setup            # once: .env with a secret key, Chromium, the /promo skill
docker compose up -d     # the database
npm run studio           # http://localhost:4747
```

Then **⚙️ Settings**: add an AI key (Anthropic, OpenAI or Gemini) and connect the social accounts, app by
app ([how](docs/connecting-platforms.md)). Everything saved there is in the database; keys and
passwords are encrypted and never shown again. **Back up `.env` with the database**: without
`STUDIO_SECRET_KEY` the saved keys can't be read.

Prefer everything in Docker? `docker compose --profile studio up -d --build`. A phone on USB can't be
reached from a container on Windows or Mac, so run it as above for Phone studio.

## What's in it

| Tab | What it does |
|---|---|
| 🏠 All apps | Every app at a glance: what's waiting for you, this week's posts, store score. Add an app here |
| 📅 Calendar · 🗂️ Queue | Plan a week, fix a draft (✨ Correct), read each platform's caption, approve |
| 📋 Plan | The app's goal, content mix and weekly rhythm; important days; setup checklist |
| 🎨 Posters | **✨ AI posters**: one idea → several designs. AI writes and paints the background; the words are drawn by the Studio's templates, so they're never garbled. Ready-made posters need no AI |
| 🎬 UGC videos | Scripts with several hooks, a teleprompter that films you in the browser, then a reel with subtitles and the app beside you. One reel per hook, to see which works |
| 📱 Phone studio | An Android phone on USB: live view, screenshots, recordings, saved taps you can replay, and a reel straight from a recording |
| 🖼️ Library | Every picture, clip and render |
| 🏪 Store (ASO) | Listing editor with a score, keywords and Play ranks, other apps in your category, store pictures at the right sizes, experiments, export for fastlane |
| 🛠️ SEO tools | Page audit, target searches, structured data, `llms.txt`, titles and descriptions, article briefs |
| 🔎 Search | Daily check of the website in search engines and AI answers, IndexNow, Bing ([more](docs/search.md)) |
| 📈 Results · 💬 Comments · ⭐ Reviews | What worked; replies drafted by AI, sent only when you click; what families write in SkillStar itself |
| 📣 Ads | What the app's own ads bring in (AdMob, AdSense), the videos and words for adverts you pay for and where each fits, what campaigns cost, and what to check first ([more](docs/ads.md)) |
| 💰 Finance | Sales from every app, AdSense and AdMob, bills, payouts, and the figures for GST returns, with the steps to file them ([more](docs/finance.md)) |
| 📰 Content · 🏆 Challenges · 👧 Family photos | SkillStar only ([more](apps/skillstar/docs/skillstar.md)) |

Posting: Instagram, Facebook, YouTube and LinkedIn by API; WhatsApp to your own phones; X by hand (the Studio
prepares the text and picture, you paste the link back).

### Phone on USB

1. Install adb: `winget install Google.PlatformTools`.
2. On the phone: Settings → About phone → tap Build number seven times → Developer options → USB debugging.
3. Plug it in, tap **Allow** on the phone, open **📱 Phone studio**.

Record with a test account: whatever is on the screen is saved. The Studio deletes only its own temporary
files from the phone. An iPhone has no USB capture here: record its screen on the phone and upload the clip.

### Honest UGC

A UGC reel says who made it: your team, a paid creator, or someone given something free. The Studio adds
the disclosure to the caption. It won't write a pretend customer, an invented review or a fake result, and a real
person's clip needs their consent recorded.

## Add an app

**🏠 All apps → ➕ Add an app**: name, what it does, who it's for, website, store ids, two colours, an icon. That's
enough for posters, reels, the week plan, ASO and SEO. For special artwork, copy rules or a hand-written
week, keep the app in this repo: [docs/adding-an-app.md](docs/adding-an-app.md).

## Rules it keeps

- **Only you publish.** AI and Claude make drafts. Approving, replying and sending are your clicks.
- **True claims only**, from the app's own facts. No urgency, no promises, no other app's name, no engagement bait.
- **DHIL Ludo**: Gold and Cowries never look like money. **SkillStar**: posts talk to parents, never to children.
- **Store texts** follow Apple's and Google's limits and wording rules. The Studio never changes a store: you do.
- AI voices and presenters are disclosed. Words on images are never drawn by an image AI. Store badges are the official files.

## Claude Code

`npm run setup` installs the **/promo** skill for this folder. Copy `mcp.example.json` to `.mcp.json`: one
connection per app, so Claude can't mix them up. A hosted Studio serves the same tools at `/mcp/<app>` with the
token from Settings → Access.

## Live
https://studio.dhiltech.com, on a server that sleeps when nobody uses it: [docs/hosting.md](docs/hosting.md).

## Moving in from the two old studios

[docs/moving-in.md](docs/moving-in.md): bring the SkillStar Studio database and the DHIL Ludo posts over, then switch the
old ones off, in the order that can't post anything twice.

## Commands

```
npm run studio                                   start
npm run doctor                                   what's set up, what's missing, per app
npm test                                         needs the compose MongoDB; uses its own databases
node bin/studio.mjs apps                         the apps
node bin/studio.mjs plan-week --app dhil-ludo    also: capture, publish, render, auth meta
./scripts/backup.sh · ./scripts/restore.sh <dir> · ./scripts/files-to-s3.sh <bucket> <profile>
```

On Windows run the `.sh` files in Git Bash.

## Putting it on a server

Set `STUDIO_PUBLIC_URL`, `STUDIO_PASSWORD` and `STUDIO_ALLOWED_HOSTS`, put HTTPS in front, and run the `studio` compose
profile. It refuses to start on a public address without a password. Recording a phone still happens on a computer the
phone is plugged into.

## When something's wrong

| Problem | Fix |
|---|---|
| "Can't reach MongoDB" | `docker compose up -d` |
| No phone in Phone studio | Unlock it and tap Allow; try another cable; `adb devices` should list it as `device` |
| A saved key "can't be read" | `STUDIO_SECRET_KEY` changed: put the old one back, or enter the key again |
| Approve is greyed out | Red lines are copy errors: fix the words, save, approve |
| A YouTube video stays private | Expected until Google's API audit passes |
