# SkillStar in the Studio

What only SkillStar has: its exam catalog, its website content through the SkillStar API, and family photos.

## Connect SkillStar (blog, guides, digest, challenges, banners)

As a superadmin open **skillstar.in/admin/studio-connection**, make a Studio token (shown once) and
paste it in Settings → General → **SkillStar Studio token**, then **Test skillstar**. With it:

- **📰 Content**: ✨ Make this week's posts also drafts the week's two blog articles (Wed, Sat), the
  Thursday guide (exam guide / app how-to in turn), the Sunday digest and, on the first Monday of a
  month, the challenge, as SkillStar **drafts**. Read each one (👁 Read) and click **Publish** (or
  **Send digest**: email to families who asked for it + one opt-in push). A social post that links an
  article waits ("⏸ waits for its page") until you've published it. Science-news articles need an AI
  with web search and keep their sources; without one the Studio picks another topic.
- **🏆 Challenges**: make a challenge (✨ Suggest helps), Publish it, link its social posts (automatic
  for the launch post, or paste a YouTube / Instagram / Facebook link), **💬 Fetch comments** (also
  daily at the search check's time while it's open or judging). The Studio reads each comment's
  SkillStar ID (the family's invite code) and answer, checks the ID with SkillStar and marks right /
  wrong / ❓ (✨ asks the AI about the comment's words only; you decide). The highlighted rows are the
  suggested winners (earliest right answers with a valid ID, one per family): **Award** pays the prize
  (credits, or a code + message to send when there's no ID), one click per winner. Commenters' names
  and words are deleted 90 days after the challenge ends.
- **🎉 Important days** (Plan tab): fixed-date days and festivals (dates from Google's Holidays in
  India calendar via **📥 Import** with the Search service account and the Calendar API turned on, or
  typed by you: never guessed). Major days remind you (Plan tab badge, 14 days ahead) to **🎉 Plan
  wishes / bonus**: a SkillStar banner draft (0 credits = wishes only; a push and a day badge if you
  want) that goes live only when you click **Activate**.
- **✨ Plan this day** (✨ on a Calendar day): type what you want; the day's ideas and drafts are
  replanned around it (approved posts and published articles stay), and drafts are made if you tick it.

Blank token = the Studio stays read-only towards SkillStar, as before (content items stay planned
with a note). The Studio never publishes, sends, awards or activates by itself, and Claude has no
tool for any of it: only your clicks. It still never holds parents' email addresses.

**Comments need new permissions:** Instagram + Facebook must be connected with
`pages_read_user_content` and `instagram_manage_comments` (Settings lists them all) and YouTube
reconnected (it now asks to manage videos too: comments and "Make public"). Connections shows what's
missing.

**Everything is public.** Until Google's YouTube API audit passes, YouTube keeps API uploads private:
the Calendar flags them "⚠️ Private on YouTube"; **🌍 Make public** (the post) or **Make them all
public** (Connections) fixes them once the audit has passed (apply with the form Connections links).

## Family photos (you and your children)

**👧 Family photos** tab: add each person (child or parent; the consent text matches), tick the
consent, upload photos. Every upload is redrawn in the browser and re-encoded on the server, so
**GPS location and all other hidden data are removed**. Click the face so round frames centre on it.
Cartoons: **✨ Make cartoon** (uses the AI picture provider, or copies a ChatGPT prompt), or
**🎨 Add cartoon** to upload one you made.

Where they appear: the **family** poster template (hero), `people` stickers on any template, reel
**person** scenes (with `lines` they become a talking UGC host with timed subtitles, over your own
recording or a generated voice), and stickers popping in over app screens. A generated voice-over
adds "The voice-over is AI-generated" to the captions; an AI presenter is labelled on screen too.
The rules warn if a caption puts a child's name next to a school, address or place.

## Social media plan (📋 Plan tab)

Which accounts to open and how (Instagram Business, a Facebook Page, a YouTube Brand Account,
WhatsApp Business + Channel, a LinkedIn Company Page, all as SkillStar @skillstar.in with
social@skillstar.in), the profile picture and covers, the content mix, the weekly rhythm with
times, sizes and video lengths, captions, the lead funnel, seasons and paid boosts, plus a setup
checklist that saves your ticks (connected accounts, profile links and the profile kit tick
themselves). **🎨 Make profile kit** renders the picture and covers at each platform's size.
**✨ Make this week's posts** (Calendar) creates that week's slots from the plan, then the AI
agent set in Settings → AI: editing writes, checks and renders each one as a draft for you to
approve (`src/maker.mjs`); **Ideas only** just creates the slots for Claude Code to fill. The plan's data is
`src/socialPlan.mjs`; the reasoning is [docs/social-media-plan.md](docs/social-media-plan.md).
Claude reads it through `social_plan`.

**📣 SkillStar community** (Plan tab): SkillStar's open and upcoming challenges, the Talent Exam,
and, with the SkillStar token, what's live (festival bonuses / wishes banners, grand tests, new tests
and exams, invite rewards, class groups). **✨ Make a post** adds an idea on the next free day,
linking the right page (made into a draft when an AI agent is set; you still approve it).

## Rules it enforces

From `docs/marketing/ad-copy.md` in the SkillStar repo: parents only, no urgency, no
promises of marks or ranks, no competitor brands, no "official", only live exams, "free" = joining,
credits never in rupees, links only to skillstar.in, AI disclosed, no AI-invented realistic children,
no child's school/home/location. Errors block approval; warnings are shown to you. Exam numbers come
from the **live** catalog; screens from **QA**.

