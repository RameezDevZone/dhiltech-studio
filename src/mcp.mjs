// The Studio MCP server: one connection = one app (`studio mcp --app <id>`, or /mcp/<id> on a
// hosted Studio), so a tool can never act on another app's posts. Tools capture real QA
// screens, render posters and reels, check copy, and manage the review queue.
// Publishing is refused for anything you haven't approved on the review page.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { captureApp, captureWeb } from "./capture.mjs";
import { brand, has, moodNames } from "./brand.mjs";
import { bootstrap, paths, settings } from "./config.mjs";
import { boot } from "./boot.mjs";
import { refreshSettings } from "./settingsStore.mjs";
import { listAssets } from "./library.mjs";
import { planWeek } from "./planner.mjs";
import { planStatus } from "./planStore.mjs";
import { makeProfileKit } from "./profileKit.mjs";
import { renderPoster } from "./poster.mjs";
import { postersFor } from "./templates/posters.mjs";
import { studioTools } from "./mcpStudio.mjs";
import { promptPack } from "./prompts.mjs";
import { connections, previewCaptions, publishPost } from "./publish/index.mjs";
import { cleanCaptionOverrides, createPost, getPost, listPosts, PLATFORMS, updatePost } from "./queue.mjs";
import { closeBrowser } from "./render.mjs";
import { checkCopy } from "./rules.mjs";
import { brief, checkPost, textsOf } from "./studio.mjs";
import { addPhoto, cartoonify, getPerson, listPeople } from "./people.mjs";
import { renderVideo } from "./video.mjs";
import { addQueries, aiOverview, listQueries, removeQuery, runAiVisibility } from "./aiVisibility.mjs";
import { draftReply, reviewsOverview, saveDraft } from "./reviews.mjs";
import { notifyNow, runSearchCheck, searchOverview, searchRunning } from "./search.mjs";
import { searchIdea } from "./searchGaps.mjs";
import { makeVoiceover } from "./voice.mjs";
import { listContent, planContentWeek, saveDraft as saveContentDraft } from "./content.mjs";
import { createChallengeDraft, entriesSummary, fetchComments, listChallenges } from "./challenges.mjs";
import { addImportantDay, planWishes, setDayDate, upcomingDays } from "./importantDays.mjs";
import { planDay } from "./planDay.mjs";
import { resultsOverview } from "./insights.mjs";
import { commentsOverview, draftCommentReply, saveCommentDraft } from "./comments.mjs";
import { listPartners, savePartner, PARTNER_KINDS, PARTNER_STATUSES } from "./partners.mjs";
import { cleanCollaborators } from "./publish/meta.mjs";

const SKILLSTAR_INSTRUCTIONS = `SkillStar Studio makes daily promotion posts for SkillStar (a learning app for Indian children, LKG-Class 12; promotions talk to PARENTS across India, plus Indian families in the Gulf). English by default; Malayalam (or both) only when the owner asks for it.
The owner's social media plan (social_plan: accounts, mix, weekly slots and times, formats) decides what to make when; plan_week creates the week's slots from it.
Workflow: studio_brief (claims, live exams, screens, rules) → pick screens from the library (capture_web for fresh ones) → write the copy in English (Malayalam only when the owner asks: natural Malayalam, not word-for-word, Baba = ബബ) → check_copy → render_poster / render_video (look at the preview image you get back and fix anything off) → queue_post (it re-checks every platform's caption) → tell the owner to review and approve on the Studio page (the queue_post result has the link).
Growth (owner's request 2026-11-23): every post asks for ONE thing (its slot's action), gives the answer in the post itself (except a running challenge), and recurring series are numbered; read post_results before planning to make more of what worked and test what it suggests. Comment replies: you may DRAFT them (comment_reply_draft); only the owner's Send click posts a reply. Collab partners (partners) are only accounts that agreed.
Never publish without approval (publish_now refuses unapproved posts). SkillStar content (blog, guides, the weekly digest, challenges, wishes banners): you may write DRAFTS (save_content_draft, challenge_draft, wishes_banner_draft); publishing a blog/guide, sending the digest, publishing a challenge, awarding prizes and activating a banner are ONLY the owner's clicks in the Studio page: there is no tool for them, don't look for one. Never invent features, numbers or exam facts: use only studio_brief. Text on images is drawn by Studio templates; outside image/video AIs only get prompts from prompt_pack (no words in their images, no AI-invented realistic children). The owner's own children (list_people) may appear, as photos or cartoons, with their first names: never with a school name, address or location, and never with invented results.`;

// Every other app: from its profile.
const genericInstructions = () => `Dhil Tech Studio makes the marketing for all Dhil Tech apps. This connection works ONLY on ${brand.name}: ${brand.description}
Who it's for: ${brand.audience}. Voice: ${brand.voice}
Workflow: studio_brief (facts, screens, templates, rules) → pick real screens (list_library; phone_record / phone_screenshot for fresh ones) → write in simple English → check_copy → render_poster / render_video (look at the preview and fix it) → queue_post → tell the owner to review and approve on the Studio page (the result has the link).
Every post is useful or fun on its own and asks for ONE thing. Read post_results before planning a week. Store listings: aso_report → aso_check_listing → aso_save_listing (the owner puts texts in the stores). Website: search_report, seo_audit_page, seo_targets.
Never publish without approval (publish_now refuses unapproved posts). Replies to comments and reviews: drafts only, the owner clicks Send. Claims come only from studio_brief's facts: never invent features, numbers, reviews or testimonials, and never name another app. Text on images is drawn by the Studio's templates, never by an image AI.`;
const instructions = () => (has("exams") ? SKILLSTAR_INSTRUCTIONS : genericInstructions());
// Tools that write to SkillStar's own website, or need its family photos: other apps don't get them.
const NEEDS = { content_plan: "content", save_content_draft: "content", list_challenges: "content", challenge_draft: "content", fetch_comments: "content", wishes_banner_draft: "content", list_people: "family", add_person_photo: "family", cartoonify_person: "family" };

const json = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] });
const fail = (err) => ({ isError: true, content: [{ type: "text", text: err.message || String(err) }] });

function imageContent(ids) {
  const out = [];
  for (const id of ids.filter(Boolean).slice(0, 2)) {
    const abs = path.resolve(paths.library, id);
    if (!existsSync(abs)) continue;
    out.push({ type: "image", data: readFileSync(abs).toString("base64"), mimeType: /\.png$/i.test(abs) ? "image/png" : "image/jpeg" });
  }
  return out;
}

const bilingual = z.union([z.string(), z.object({ en: z.string().optional(), ml: z.string().optional() })]);
const assetRef = z.object({
  id: z.string().describe("Asset id (path under library/), from a render or the library"),
  format: z.string().optional().describe("portrait | square | story | landscape | thumb | 9:16 | 1:1 | 16:9"),
  lang: z.string().optional(),
  role: z.enum(["main", "slide", "story", "thumb", "poll"]).optional().describe("slide = carousel image in order; story = 9:16 used for Stories/Status; poll = the story poll picture (posted by hand with the sticker, never automatically)"),
  cover: z.string().optional().describe("For a video: its cover image id"),
});

// One server definition, used over stdio (local Claude Code) and over HTTP (/mcp,
// for a hosted Studio). A fresh instance per HTTP request keeps that stateless.
export function buildServer() {
  const server = new McpServer({ name: `dhiltech-studio-${brand.id}`, version: "2.0.0" }, { instructions: instructions() });
  const tool = (name, description, shape, handler, annotations = {}) =>
    (!NEEDS[name] || has(NEEDS[name])) && server.registerTool(name, { description, inputSchema: shape, annotations }, async (args) => {
      try {
        await boot();
        await refreshSettings({ maxAgeMs: 3000 });
        return await handler(args);
      } catch (err) {
        return fail(err);
      }
    });

  tool("studio_brief", "Everything you need before writing a post: brand, the website's approved claims, what may be advertised, captured screens with ids, templates and their fields, rules, recent posts (avoid repeats), connected platforms" + (has("content") ? ", live exams with real numbers, and SkillStar's open challenges, recent newsletters and blog posts (each with the linkPath to use as link_path)." : "."), {}, async () => json(await brief()), { readOnlyHint: true });

  tool(
    "capture_web",
    "Capture fresh real screenshots of the QA website (desktop, tablet, phone) as the Studio's QA account. Takes 3-5 minutes for everything; pass `only` (scene names from studio_brief) to be quick. video=true records walkthrough videos instead.",
    { only: z.array(z.string()).optional(), devices: z.array(z.enum(["desktop", "tablet", "phone"])).optional(), video: z.boolean().optional() },
    async (a) => json(await captureWeb(a)),
  );

  tool("capture_app", "Capture real screenshots of the QA Android app on the phone plugged in over USB (Maestro). Fails with a clear message if no phone or Maestro.", { device: z.string().optional() }, async (a) => json(await captureApp(a)));

  tool(
    "list_library",
    "List assets: captured screens (source web/app), renders, and files the owner dropped in library/inbox (presenter clips, own recordings, music, voice-overs).",
    { source: z.enum(["web", "app", "phone", "camera", "render", "inbox", "ai"]).optional(), device: z.enum(["phone", "tablet", "desktop", "none"]).optional(), scene: z.string().optional(), kind: z.enum(["image", "video", "audio"]).optional(), all_runs: z.boolean().optional() },
    async (a) => json((await listAssets({ source: a.source, device: a.device, scene: a.scene, kind: a.kind, latestOnly: !a.all_runs, limit: 300 })).map(({ url, ...rest }) => rest)),
    { readOnlyHint: true },
  );

  tool(
    "check_copy",
    "Check captions, headlines or scripts (English and/or Malayalam) against the app's promotion rules: no urgency, no result promises, no other apps' names, only true claims, AI disclosure, links only to our own website or store pages, platform length limits.",
    { texts: z.array(z.string()), platform: z.enum(PLATFORMS).optional(), ai_presenter: z.boolean().optional(), title: z.string().optional() },
    async (a) => json(await checkCopy({ texts: a.texts, platform: a.platform, aiPresenter: a.ai_presenter, title: a.title })),
    { readOnlyHint: true },
  );

  tool(
    "render_poster",
    "Render a poster from a template with real screens. Text fields take {en, ml}; langs picks which versions to render (en, ml, or both = Malayalam headline with English under it). Formats: portrait (IG/FB feed), square, story (Stories/Status/Reels cover), landscape (LinkedIn/FB), thumb (YouTube). Returns file ids + a preview image: LOOK at it and re-render if anything is cut off or wrong.",
    {
      // From the templates themselves, so a new template (e.g. puzzle) is usable at once.
      template: z.enum(Object.keys(postersFor())),
      data: z
        .object({
          headline: bilingual.optional(),
          sub: bilingual.optional(),
          eyebrow: bilingual.optional(),
          bullets: z.array(bilingual).optional(),
          quote: bilingual.optional(),
          body: bilingual.optional(),
          emoji: z.string().optional(),
          exam: z.string().optional().describe("exam template: exam name or slug from studio_brief"),
          steps: z.array(z.object({ title: bilingual, text: bilingual })).optional(),
          labels: z.array(bilingual).optional(),
          screen: z.string().optional().describe("asset id of one screenshot"),
          screens: z.array(z.string()).optional().describe("duo: two asset ids"),
          mood: z.enum(moodNames()).optional(),
          cta: bilingual.optional(),
          people: z
            .array(z.object({ person: z.string(), style: z.enum(["cartoon", "photo"]).optional(), photo: z.string().optional() }))
            .max(2)
            .optional()
            .describe("People from list_people: the family template's heroes, or stickers on any other template"),
          peopleLabels: z.boolean().optional().describe("Show first-name labels (default true)"),
          question: bilingual.optional().describe("puzzle: the question"),
          options: z.array(z.object({ key: z.string(), text: bilingual })).min(2).max(4).optional().describe("puzzle: 2-4 options, keys A-D"),
          answer: z.string().optional().describe("puzzle: the right option's key (needed when reveal is true)"),
          explanation: bilingual.optional().describe("puzzle answer slide: one line on why"),
          reveal: z.boolean().optional().describe("puzzle: false = question slide, true = answer slide"),
          cls: z.string().optional().describe("puzzle: class, e.g. Class 4"),
          subject: z.string().optional().describe("puzzle: subject, e.g. Maths"),
        })
        .passthrough(),
      formats: z.array(z.enum(["portrait", "square", "story", "landscape", "thumb"])).default(["portrait", "story"]),
      langs: z.array(z.enum(["en", "ml", "both"])).default(["en"]),
      name: z.string().optional().describe("Short name for the output folder"),
    },
    async (a) => {
      const r = await renderPoster(a);
      await closeBrowser();
      const missing = r.files.flatMap((f) => f.missingImages);
      return { content: [{ type: "text", text: JSON.stringify({ ...r, onImageText: textsOf(a.data), warning: missing.length ? `Some images didn't load: ${missing.join(", ")}` : undefined }, null, 2) }, ...imageContent([r.files[0]?.jpeg || r.files[0]?.id])] };
    },
  );

  tool(
    "render_video",
    "Render a reel / Short / video (MP4) from a storyboard. Scenes: title {headline, sub, emoji, baba}, text {headline, sub, emoji}, screen {asset (screenshot id), caption, motion zoom|pan|none, frame phone|tablet|browser, sticker {person, style} (a family member pops in)}, person {people [{person, style cartoon|photo}], caption, lines [{en, ml, at?}] (UGC: what the person says, shown as subtitles while they 'talk'; pair with the owner's recording or make_voiceover)} (someone from list_people as the hero), clip {asset (video id from inbox or a capture), caption, clipStart, duration, fullBleed, presenter 'ai' (adds the AI label), useAudio}, hands {headline, sub, steps [{down [finger numbers 1-10, left pinky = 1 … left thumb = 5, right thumb = 6 … right pinky = 10], text (big line under the hands, e.g. '3 × 9 = 27'), say}], numbers (true: 1-10 over the fingers), split (true: with one finger down, bubbles count the fingers on each side), splitLabels [left, right] e.g. ['tens', 'ones']} (finger tricks: the 9 times table, counting), board {headline, sub, lines [{text, say}]} (a written method or memory hook, one line per step; earlier lines stay), endcard {headline, cta, disclaimer}. Durations in seconds (3s per screen is a good pace; keep reels 12-30s, tricks up to 40s). Narration: give any scene (and each hands step / board line) a short say line and the Studio voices each line with Settings → AI: voice and stretches that scene or step to fit it (result: narration.lines, aiVoice true: pass ai_voice to queue_post; narration.skipped says why when there's no provider). Or one voiceover (audio asset id: from make_voiceover or the owner's recording) for the whole reel. Music: our own background tracks play by default, chosen by mood (sunrise/jungle bright, cream warm, galaxy curious (puzzles), ocean playful); set music to a track name (bright, warm, curious, playful), an audio asset id from inbox (licensed tracks only) or \"none\".",
    {
      storyboard: z
        .object({
          format: z.enum(["9:16", "1:1", "16:9"]).default("9:16"),
          lang: z.enum(["en", "ml", "both"]).default("en"),
          mood: z.enum(moodNames()).optional(),
          scenes: z.array(z.object({ type: z.enum(["title", "text", "screen", "clip", "person", "hands", "board", "endcard"]) }).passthrough()).min(1),
          voiceover: z.string().optional(),
          music: z.string().optional().describe("bright | warm | curious | playful | an inbox audio id | none; default: the mood's track"),
          musicVolume: z.number().optional().describe("0-1; default 0.85 alone, 0.16 under a voice"),
          aiPresenter: z.boolean().optional(),
          fps: z.number().optional(),
        })
        .passthrough(),
      name: z.string().optional(),
    },
    async (a) => {
      const r = await renderVideo(a);
      await closeBrowser();
      return { content: [{ type: "text", text: JSON.stringify({ ...r, onImageText: textsOf(a.storyboard) }, null, 2) }, ...imageContent([r.cover])] };
    },
  );

  tool(
    "make_voiceover",
    "Text-to-speech voice-over (Malayalam or Indian English) with the provider set in Settings → AI: voice (Google, OpenAI or ElevenLabs). The result is an AI voice: pass ai_voice to queue_post. If no provider is set, ask the owner to record it and drop the file in library/inbox/.",
    { text: z.string(), lang: z.enum(["en", "ml"]).default("ml"), voice: z.string().optional(), speaking_rate: z.number().min(0.6).max(1.4).optional(), name: z.string().optional() },
    async (a) => json(await makeVoiceover({ text: a.text, lang: a.lang, voice: a.voice, speakingRate: a.speaking_rate, name: a.name })),
  );

  tool(
    "prompt_pack",
    "Write ready-to-paste prompts for outside tools (ChatGPT images, OpenArt image-to-video, AI presenter tools like HeyGen, the owner's own phone recording, CapCut), with the app's rules built in. Saved to library/prompts/.",
    {
      topic: z.string(),
      lang: z.enum(["en", "ml", "both"]).default("en"),
      screens: z.array(z.string()).optional(),
      kinds: z.array(z.enum(["background", "scene", "image_to_video", "presenter", "parent_avatar", "own_voice", "capcut"])).optional(),
      script: z.string().optional().describe("Presenter / voice script, if already written"),
      duration_seconds: z.number().optional(),
    },
    async (a) => json(await promptPack({ topic: a.topic, lang: a.lang, screens: a.screens, kinds: a.kinds, script: a.script, durationSeconds: a.duration_seconds })),
  );

  tool(
    "plan_week",
    has("content")
      ? "Fill a week with idea slots from the social media plan's weekly rhythm (IST: Mon 7:30 PM learning carousel (question, common trap, solution, your turn) + story poll, or the monthly challenge launch on the first Monday and its answer on the third; Tue 7:30 PM demo reel; Wed 1 PM blog post + 7:30 PM 'Did you know?' reel/Short; Thu 7:30 PM exam guide (linked to its page or this week's guide); Fri 7:30 PM puzzle reel with its explained answer + story poll; Sat 11 AM What's on at SkillStar + 6 PM blog post; Sun 10:30 AM weekend practice sheet (3 puzzles, answers on the last slide); important days add a wishes poster and a reel). It also plans the week's Content items (blog A/B, the guide, the digest, the challenge) as 'planned'. Slots that already have a post at that date and time are skipped."
      : "Fill a week with idea slots from the app's weekly plan (social_plan shows it). Slots that already have a post at that date and time are skipped.",
    { start: z.string().optional().describe("Any day of the week to plan, YYYY-MM-DD (default next Monday)"), langs: z.enum(["en", "ml", "both"]).default("en").describe("en unless the owner asked for Malayalam"), time: z.string().regex(/^\d{2}:\d{2}$/).optional().describe("HH:MM IST to use for every slot instead of the plan's times (normally leave out)") },
    async (a) => json(await planWeek(a)),
  );

  tool(
    "plan_day",
    "Replan ONE day around the owner's note (the Calendar's ✨ Plan this day): that day's idea/draft posts are replaced (approved or posted ones are kept), its Content items go back to 'planned' with the note, and the Studio's AI (if set) reshapes the slots. Ideas only: then fill them (/promo with each post id) or the owner clicks ✨ in the Calendar.",
    { date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), prompt: z.string().max(2000).describe("The owner's note for the day") },
    async ({ date, prompt }) => json(await planDay({ date, prompt, by: "claude" })),
  );

  tool(
    "content_plan",
    "SkillStar content the Studio plans and drafts (📰 Content tab): blog articles (Wed, Sat), a guide (Thu: exam guide / app how-to in turn), the Sunday digest, the monthly challenge. Each with status planned | drafted | published | sent, its brief, topic and linkPath. plan=true plans the week of `start` first.",
    { from: z.string().optional(), to: z.string().optional(), plan: z.boolean().optional(), start: z.string().optional().describe("YYYY-MM-DD, with plan") },
    async ({ from, to, plan, start }) => {
      if (plan) await planContentWeek({ start });
      return json((await listContent({ from, to })).map(({ history, ...i }) => i));
    },
  );

  tool(
    "save_content_draft",
    "Write one Content item yourself and save it as a SkillStar DRAFT (never published or sent: the owner reads it and clicks Publish / Send in the Content tab). Same checks as the Studio's AI: blog/guide = {title (20-70 chars), description (70-158), body (Markdown subset: ## headings, paragraphs, - lists, **bold**, [text](/path) SkillStar links only; 650-1000 words), faq [{q,a}] (3-5), examFamilies, socialHook}; newsletter = {subject, preheader, heading, body (plain text, https://skillstar.in links only), ctaLabel, ctaUrl}; challenge = {title, question, answer, alsoAccept, explanation}. Rules: kind and honest; no promised marks/ranks; how children learn = only well-established findings in plain words, never invented studies, numbers or citations; exam strategies are honest methods (never 'cheat'); facts only from studio_brief; science news only from sources you actually read.",
    { id: z.string().describe("Content item id from content_plan"), fields: z.object({}).passthrough() },
    async ({ id, fields }) => {
      const item = await saveContentDraft(id, fields, { by: "claude" });
      return json({ id: item.id, status: item.status, title: item.title, linkPath: item.linkPath, checks: item.checks, next: "The owner reads and publishes it in the Studio's 📰 Content tab." });
    },
  );

  tool(
    "list_challenges",
    "SkillStar's challenges (drafts too) with their phase, prize, dates, linked social posts and entry counts.",
    {},
    async () => json(await listChallenges()),
    { readOnlyHint: true },
  );

  tool(
    "challenge_draft",
    "Create a challenge DRAFT in SkillStar (the owner publishes it in the 🏆 Challenges tab). One original puzzle with one short answer; entry = comment the answer + the family's SkillStar ID; never likes, follows or shares. Dates ISO (IST offset), prize in credits.",
    { title: z.string().min(3).max(100), question: z.string().min(10).max(600), answer: z.string().min(1).max(40), also_accept: z.array(z.string()).max(5).optional(), explanation: z.string().min(5).max(600), starts_at: z.string(), ends_at: z.string(), prize_credits: z.number().int().min(0).max(1000), max_winners: z.number().int().min(1).max(100) },
    async (a) => json(await createChallengeDraft({ title: a.title, question: a.question, answer: a.answer, alsoAccept: a.also_accept, explanation: a.explanation, startsAt: a.starts_at, endsAt: a.ends_at, prizeCredits: a.prize_credits, maxWinners: a.max_winners })),
  );

  tool(
    "fetch_comments",
    "Read a challenge's comments from its linked Instagram / Facebook / YouTube posts and summarise them: how many, with a SkillStar ID, valid IDs, correct / unsure answers (the answers only: never handles). It does NOT send entries to SkillStar or award anything: the owner does that in the 🏆 Challenges tab.",
    { challenge_id: z.string() },
    async ({ challenge_id }) => {
      const r = await fetchComments(challenge_id, { send: false });
      return json({ ...r, summary: await entriesSummary(challenge_id) });
    },
    { readOnlyHint: true },
  );

  tool(
    "important_days",
    "Important days in the next 21 days (fixed dates + confirmed festival dates), which major days still need a wishes / bonus banner plan (`reminders`), and festivals with no confirmed date yet. add = a new day {name, md (MM-DD) or date, kind festival|national|observance|gulf, tier major|minor, note}; set_date = confirm a moving festival's date (only one the owner told you or a calendar you read: never guess).",
    { action: z.enum(["list", "add", "set_date"]).default("list"), id: z.string().optional(), date: z.string().optional(), name: z.string().optional(), md: z.string().optional(), kind: z.string().optional(), tier: z.string().optional(), note: z.string().optional() },
    async (a) => {
      if (a.action === "add") return json(await addImportantDay(a));
      if (a.action === "set_date") return json(await setDayDate(a.id, a.date, { confirmed: true }));
      return json(await upcomingDays());
    },
  );

  tool(
    "wishes_banner_draft",
    "Draft the wishes / bonus banner for an important day in SkillStar (a promotion, INACTIVE: the owner clicks Activate in the Plan tab). credits 0 = wishes only (the default; credits only when the owner asked). Optional push and a day badge for children who practise that day.",
    { day_id: z.string(), date: z.string(), title: z.string().max(80).optional(), message: z.string().max(300), emoji: z.string().max(8).optional(), credits: z.number().int().min(0).max(500).default(0), push: z.boolean().optional(), badge: z.boolean().optional(), badge_name: z.string().max(60).optional(), badge_icon: z.string().max(8).optional() },
    async (a) => json(await planWishes(a.day_id, a.date, { title: a.title, message: a.message, emoji: a.emoji, credits: a.credits, push: a.push, badge: a.badge, badgeName: a.badge_name, badgeIcon: a.badge_icon })),
  );

  tool(
    "social_plan",
    "The owner's social media plan in full: goal, audiences, which accounts and how each is set up, profile kit sizes, content pillars with their share, the weekly posting rhythm (times IST), formats and lengths, caption rules, lead funnel, seasons, paid-ads advice, rules, and the setup checklist with what's done. Use it to answer 'what should I post / when / where' and to guide account setup.",
    {},
    async () => json(await planStatus()),
    { readOnlyHint: true },
  );

  tool(
    "make_profile_kit",
    "Render the profile picture (the app icon, safe for round crops) and the covers for every social account at each platform's size: YouTube banner 2560×1440, Facebook cover 1640×624, LinkedIn cover 1128×191. Saved in the library under renders/profile-kit-<date>/.",
    {},
    async () => json(await makeProfileKit()),
  );

  tool(
    "list_queue",
    "List posts in the calendar/queue (ideas, drafts, approved, posted...).",
    { status: z.array(z.string()).optional(), from: z.string().optional(), to: z.string().optional() },
    async (a) => json((await listPosts(a)).map((p) => ({ id: p.id, date: p.date, title: p.title, theme: p.theme, status: p.status, kind: p.kind, platforms: p.platforms, brief: p.brief, assets: p.assets.length, checksOk: p.checks?.ok ?? null }))),
    { readOnlyHint: true },
  );

  tool("get_post", "One post in full, with the exact caption each platform will get.", { id: z.string() }, async ({ id }) => json({ post: await getPost(id), captions: await previewCaptions(id) }), { readOnlyHint: true });

  tool(
    "queue_post",
    "Create a post (or fill an existing idea slot with `id`) from renders + captions, then check every platform's caption. Captions: default {en, ml} (+ optional per-platform overrides, youtube {title, description}). caption_lang: both (Malayalam then English) | en | ml. Pass on_image_text from the render result so words on the images are checked too. Links, exam disclaimer and AI disclosure are added automatically. The owner approves it on the review page.",
    {
      id: z.string().optional(),
      title: z.string(),
      date: z.string().optional().describe("ISO with offset, e.g. 2026-10-20T18:30:00+05:30"),
      platforms: z.array(z.enum(PLATFORMS)).default(["instagram", "facebook"]),
      kind: z.enum(["image", "carousel", "video"]),
      lang: z.enum(["en", "ml", "both"]).default("en"),
      caption_lang: z.enum(["en", "ml", "both"]).default("en"),
      assets: z.array(assetRef).min(1),
      captions: z.object({ default: z.object({ en: z.string().optional(), ml: z.string().optional() }) }).passthrough(),
      hashtags: z.array(z.string()).optional(),
      ai_presenter: z.boolean().optional(),
      ai_voice: z.boolean().optional().describe("True when a generated voice-over is used (render_video returns aiVoice); adds the disclosure"),
      exam_named: z.string().optional(),
      on_image_text: z.array(z.string()).optional(),
      theme: z.string().optional(),
      brief: z.string().optional(),
      also_story: z.boolean().optional().describe("Instagram: also post the story-size image as a Story (default true)"),
      collaborators: z.array(z.string()).max(3).optional().describe("Instagram collab: up to 3 usernames of partners who AGREED to co-post (see partners). They get an invite; the post shows on their profile once accepted."),
      trial_reel: z.enum(["MANUAL", "SS_PERFORMANCE"]).optional().describe("Reels only: an Instagram trial reel, shown to non-followers first. MANUAL = the owner shares it with followers from the app; SS_PERFORMANCE = Instagram does if it does well."),
      poll: z.object({ question: z.string().max(80), options: z.array(z.string().max(30)).length(2) }).optional().describe("The story poll's words (the owner adds Instagram's poll sticker by hand); render the picture with the poll template, role poll"),
      link_path: z.string().optional().describe("The website page the caption links to, e.g. /exam-prep/imo/class-5 for a post about IMO Class 5 (search_report's opportunities name good ones). Default: the landing page. Instagram still says 'link in bio'."),
    },
    async (a) => {
      const fields = {
        title: a.title,
        date: a.date,
        platforms: a.platforms,
        kind: a.kind,
        lang: a.lang,
        captionLang: a.caption_lang,
        assets: a.assets,
        captions: a.captions,
        hashtags: a.hashtags || [],
        aiPresenter: !!a.ai_presenter,
        aiVoice: !!a.ai_voice,
        examNamed: a.exam_named || null,
        onImageText: a.on_image_text || [],
        alsoStory: a.also_story !== false,
        ...(a.collaborators ? { collaborators: cleanCollaborators(a.collaborators) } : {}),
        ...(a.trial_reel ? { trialReel: a.trial_reel } : {}),
        ...(a.poll ? { poll: a.poll } : {}),
        ...(a.link_path ? { linkPath: a.link_path } : {}),
        ...(a.theme ? { theme: a.theme } : {}),
        ...(a.brief ? { brief: a.brief } : {}),
      };
      for (const k of Object.keys(fields)) if (fields[k] === undefined) delete fields[k];
      const post = a.id ? await updatePost(a.id, { ...fields, status: "draft" }, { by: "claude", event: "filled" }) : await createPost({ ...fields, by: "claude" });
      const checks = await checkPost(post.id);
      return json({ id: post.id, status: (await getPost(post.id)).status, checks, captions: await previewCaptions(post.id), review: bootstrap.publicUrl });
    },
  );

  tool(
    "update_post",
    "Change a post's date, platforms, captions, hashtags or assets (re-checks; an approved post goes back to draft if its content changes). caption_overrides = a small hand edit of ONE platform's whole final text (as get_post's captions show it, links and tags included), posted exactly as written; prefer changing captions.default unless only one platform needs it.",
    { id: z.string(), date: z.string().optional(), platforms: z.array(z.enum(PLATFORMS)).optional(), captions: z.object({}).passthrough().optional(), hashtags: z.array(z.string()).optional(), assets: z.array(assetRef).optional(), caption_lang: z.enum(["en", "ml", "both"]).optional(), title: z.string().optional(), notes: z.string().optional(), link_path: z.string().optional().describe("Website page the caption links to; \"\" = back to the landing page"), collaborators: z.array(z.string()).max(3).optional().describe("Instagram collab usernames (partners who agreed); [] = none"), trial_reel: z.enum(["MANUAL", "SS_PERFORMANCE", "off"]).optional().describe("Reels only: Instagram trial reel; off = a normal reel"), caption_overrides: z.record(z.enum(PLATFORMS), z.union([z.string(), z.object({ title: z.string().optional(), description: z.string().optional() }), z.null()])).optional().describe("Per platform: the whole text it gets (YouTube: {title, description}); \"\" or null = automatic again. Only the platforms named change.") },
    async ({ id, caption_lang, link_path, collaborators, trial_reel, caption_overrides, ...rest }) => {
      const merged = caption_overrides ? cleanCaptionOverrides({ ...((await getPost(id)).captionOverrides || {}), ...caption_overrides }) : undefined;
      const patch = { ...rest, ...(caption_overrides ? { captionOverrides: merged } : {}), ...(caption_lang ? { captionLang: caption_lang } : {}), ...(link_path !== undefined ? { linkPath: link_path || null } : {}), ...(collaborators ? { collaborators: cleanCollaborators(collaborators) } : {}), ...(trial_reel ? { trialReel: trial_reel === "off" ? null : trial_reel } : {}) };
      for (const k of Object.keys(patch)) if (patch[k] === undefined) delete patch[k];
      await updatePost(id, patch, { by: "claude" });
      return json({ post: await getPost(id), checks: await checkPost(id) });
    },
  );

  tool(
    "publish_now",
    "Publish an APPROVED post immediately (instead of waiting for its time). Refused for posts the owner hasn't approved on the review page.",
    { id: z.string(), platforms: z.array(z.enum(PLATFORMS)).optional() },
    async ({ id, platforms }) => {
      const post = await publishPost(id, { platforms });
      return json({ id, status: post.status, results: post.results });
    },
    { destructiveHint: false, openWorldHint: true },
  );

  tool("connections", "Which social accounts are connected (and how to connect the rest).", {}, async () => json(await connections()), { readOnlyHint: true });

  tool(
    "list_people",
    "People the owner has added for promotions: the owner (role parent) and their children, consent recorded, with photos and cartoon versions. Use them via `people` on posters (stickers, or the family template) and `person` scenes / `sticker` in reels.",
    {},
    async () => json((await listPeople()).map((p) => ({ id: p.id, name: p.name, role: p.role, consentAt: p.consent?.at, photos: p.photos.map((x) => ({ id: x.id, kind: x.kind, transparent: x.transparent, file: x.file })) }))),
    { readOnlyHint: true },
  );

  tool(
    "add_person_photo",
    "Add a photo or cartoon of a family member from a file already in the Studio library (e.g. library/inbox/raba.jpg). Metadata (incl. GPS) is stripped. Prefer the Photos tab for uploads from a phone.",
    { person: z.string(), file: z.string().describe("Path under library/, e.g. inbox/raba-cartoon.png"), kind: z.enum(["photo", "cartoon"]).default("photo") },
    async ({ person, file, kind }) => {
      const abs = path.resolve(paths.library, file);
      if (!abs.startsWith(paths.library + path.sep) || !existsSync(abs)) throw new Error(`No file ${file} in the library.`);
      return json(await addPhoto((await getPerson(person)).id, { buffer: readFileSync(abs), kind, source: "inbox" }));
    },
  );

  tool(
    "cartoonify_person",
    "Make a cartoon version of a family member's photo. With OPENAI_API_KEY set it calls the OpenAI image API and saves the result; otherwise it returns the ChatGPT prompt for the owner to use (then they upload the PNG as a Cartoon in the Photos tab).",
    { person: z.string(), photo: z.string().optional() },
    async ({ person, photo }) => {
      const r = await cartoonify((await getPerson(person)).id, photo);
      return r.manual ? json(r) : { content: [{ type: "text", text: JSON.stringify(r, null, 2) }, ...imageContent([r.photo.file])] };
    },
  );

  tool(
    "search_report",
    "How the app's website is doing in search engines and AI answers, from the Studio's daily search check: 'gaps' (what to do next, biggest first, each with a fix), pages in the sitemap and how many Google has indexed, problems on pages we want indexed, SEO/GEO health (score, issues by page count, AI crawlers allowed, llms.txt, structured data), each search engine's last answer and pages waiting to be sent, 28 days of Google and Bing search data ('opportunities' = searches at positions 5-20, worth a post that links the page) and AI visibility (whether ChatGPT/Claude/Gemini name or cite the app for the target queries, and who they cite instead). Use it to pick what to post about. pages=true adds every URL's state.",
    { pages: z.boolean().optional().describe("Include every URL's state (long)") },
    async ({ pages }) => {
      const o = await searchOverview();
      const d = o.searchData;
      const b = o.bingData;
      return json({
        enabled: o.enabled,
        running: o.running,
        nextRunAt: o.nextRunAt,
        configured: o.configured,
        counts: o.counts,
        gaps: o.gaps,
        engines: o.engines,
        latest: o.latest && { startedAt: o.latest.startedAt, status: o.latest.status, steps: o.latest.steps, problems: o.latest.problems.slice(0, 40), notes: o.latest.notes },
        health: o.health && { score: o.health.score, issues: Object.fromEntries(Object.entries(o.health.issues).map(([c, n]) => [o.health.messages?.[c] || c, n])), llmsTxt: o.health.llmsTxt, withSchema: o.health.withSchema, pagesChecked: o.health.pagesChecked, schemaTypes: o.health.schemaTypes, blockedCrawlers: o.health.bots.filter((x) => !x.allowed).map((x) => x.agent) },
        searchData: d && { period: `${d.start} to ${d.end}`, totals: d.totals, opportunities: d.opportunities, topQueries: d.queries.slice(0, 30), topPages: d.pages.slice(0, 30) },
        bingData: b && { period: `${b.start} to ${b.end}`, totals: b.totals, opportunities: b.opportunities, topQueries: b.queries.slice(0, 30), crawlIssues: b.crawlIssues.slice(0, 20) },
        aiVisibility: { providers: o.ai.providers, queries: o.ai.queries.map((q) => q.query), latest: o.ai.latest, results: o.ai.results.map((r) => ({ query: r.query, provider: r.provider, mentioned: r.mentioned, cited: r.cited, citedInstead: r.competitors?.slice(0, 5), error: r.error })), citedMost: o.ai.competitors },
        trend: o.trend,
        ...(pages ? { pages: o.pages } : {}),
      });
    },
    { readOnlyHint: true },
  );

  tool(
    "run_search_check",
    "Start the search check now instead of waiting for its daily time: reads the sitemap, checks every page (indexability and SEO health), tells each search engine about changes, reads Google's and Bing's data and, when due, runs the AI visibility check. Takes a few minutes and runs in the background: call search_report afterwards.",
    {},
    async () => {
      if (searchRunning()) return json({ started: false, message: "A search check is already running: call search_report in a few minutes." });
      runSearchCheck({ trigger: "mcp" }).catch(() => {});
      return json({ started: true, message: "Started. Call search_report in a few minutes." });
    },
  );

  tool(
    "search_notify",
    "Tell the search engines (each IndexNow engine and, with a key, Bing's Webmaster API) about pages now. urls = those pages, sent again even if engines heard before (e.g. after improving a page); no urls = only what's waiting. Google has no such API: it reads the sitemap.",
    { urls: z.array(z.string().url()).max(500).optional().describe("Full page URLs from the sitemap") },
    async ({ urls }) => json(await notifyNow(urls?.length ? { urls } : { pendingOnly: true })),
  );

  tool(
    "ai_visibility",
    "The AI visibility check's target queries (what people type that the app should be the answer for): list them, add or remove some, or run the check now in the background (asks the AI set in Settings → Search with live web search; a few cents per query). Then search_report shows the answers.",
    {
      action: z.enum(["list", "add", "remove", "run"]),
      queries: z.array(z.string().min(3).max(200)).max(30).optional().describe("For add / remove"),
    },
    async ({ action, queries = [] }) => {
      if (action === "add") return json(await addQueries(queries, { by: "claude" }));
      if (action === "remove") {
        for (const q of queries) await removeQuery(q);
        return json({ queries: await listQueries() });
      }
      if (action === "run") {
        if (searchRunning()) return json({ started: false, message: "A search or AI check is already running: call search_report in a few minutes." });
        runAiVisibility().catch(() => {});
        return json({ started: true, message: "Started. Call search_report in a few minutes." });
      }
      return json(await aiOverview());
    },
  );

  tool(
    "search_idea",
    "Add an idea post about a search people make (from search_report's opportunities or AI visibility gaps), on the next free day, linking the page it's about. Then make it like any idea (studio_brief → render → queue_post with that post's id) or let ✨ Make this week's posts fill it.",
    { query: z.string().min(3).max(200), url: z.string().url().optional().describe("The website page the post should link") },
    async ({ query, url }) => json(await searchIdea({ query, url, by: "claude" })),
  );

  tool(
    "play_reviews",
    "Google Play reviews of the Android app that the Studio has collected (daily; Play's API only gives reviews with text from the last 7 days): average rating, stars, ratings by app version, what reviews talk about (tags), and the reviews themselves with our reply or drafted reply. Reviewer names are left out. Use it to spot bugs after a release and to know what people like. Never quote a review in a post (no consent).",
    { filter: z.enum(["needs", "urgent", "low", "replied", "all"]).optional().describe("needs = waiting for a reply (default), urgent, low = 1-2 stars"), limit: z.number().int().min(1).max(100).optional() },
    async ({ filter = "needs", limit = 30 }) => {
      const o = await reviewsOverview({ filter, withAuthor: false, limit });
      return json({ enabled: o.enabled, configured: o.configured, lastSync: o.lastSync, lastError: o.lastError, counts: o.counts, versions: o.versions, tags: o.tags, reviews: o.reviews });
    },
    { readOnlyHint: true },
  );

  tool(
    "review_reply_draft",
    "Save a draft reply to one Google Play review (≤ 350 characters, kind, no promises, no refunds or personal details in public, problems go to the support email), or with no text let the Studio's AI draft it. It's checked by the copy rules. It is NOT sent: the owner reads it on the Reviews tab and clicks Send.",
    { review_id: z.string(), text: z.string().max(350).optional() },
    async ({ review_id, text }) => json(text ? await saveDraft(review_id, text, { by: "claude" }) : await draftReply(review_id)),
  );

  tool(
    "post_results",
    "📈 How posts did: this week vs last (views, reach, saves, shares, follows, profile visits, app installs per post, new sign-ups per day when the app reports them: aggregates only), each recent post's numbers, which weekly slots do best, and notes on what to test next (a clearer opening when people leave reels early, a series when views don't bring follows, the bio when profile visits don't bring installs…). Read it before planning a week and make more of what works.",
    { days: z.number().int().min(7).max(28).optional().describe("The period compared with the one before it (default 7)") },
    async ({ days = 7 }) => json(await resultsOverview({ days })),
    { readOnlyHint: true },
  );

  tool(
    "comment_inbox",
    "💬 Comments on our recent Instagram, Facebook and YouTube posts that the Studio has read (+45 min and +3 h after each post, and daily), with drafted replies. Commenters' names are left out. Challenge launch posts aren't here (their comments are entries).",
    { filter: z.enum(["new", "replied", "skipped", "all"]).optional().describe("new = waiting for a reply (default)"), limit: z.number().int().min(1).max(100).optional() },
    async ({ filter = "new", limit = 40 }) => {
      const o = await commentsOverview({ filter, withAuthor: false, limit });
      return json({ enabled: o.enabled, lastRun: o.lastRun, lastError: o.lastError, counts: o.counts, comments: o.comments });
    },
    { readOnlyHint: true },
  );

  tool(
    "comment_reply_draft",
    "Save a draft reply to one comment (≤ 300 characters: kind, helpful, the puzzle's explanation if they answered; no personal details, links, promises or like/share/follow asks), or with no text let the Studio's AI draft it. It's checked by the copy rules. It is NOT posted: the owner reads it in 💬 Comments and clicks Send.",
    { comment_id: z.string(), text: z.string().max(300).optional() },
    async ({ comment_id, text }) => json(text ? await saveCommentDraft(comment_id, text, { by: "claude" }) : await draftCommentReply(comment_id)),
  );

  tool(
    "partners",
    "🤝 The owner's collab partners (teachers, tuition centres, schools, parenting pages): name, platform, public handle, kind, status (idea → contacted → agreed → posted / declined) and notes. Only partners with status agreed or posted may be a post's Instagram collaborators.",
    {},
    async () => json({ partners: await listPartners() }),
    { readOnlyHint: true },
  );

  tool(
    "save_partner",
    "Add or update a collab partner (only public details: a name, the platform, the public handle; never a phone number or email). Pass id to update. The owner contacts partners themselves.",
    { id: z.string().optional(), name: z.string().max(80).optional(), platform: z.enum(["instagram", "facebook", "youtube", "whatsapp", "other"]).optional(), handle: z.string().max(60).optional(), kind: z.enum(PARTNER_KINDS).optional(), status: z.enum(PARTNER_STATUSES).optional(), notes: z.string().max(500).optional() },
    async (a) => {
      const input = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined));
      return json(await savePartner(input));
    },
  );

  studioTools(tool, { json, imageContent });
  return server;
}

export async function startMcp() {
  await buildServer().connect(new StdioServerTransport());
}
