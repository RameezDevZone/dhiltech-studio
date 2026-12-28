// The web page's routes for what the Studio writes into SkillStar (owner's request 2026-11-14):
// 📰 Content, 🏆 Challenges, important days + wishes banners, ✨ Plan this day, YouTube privacy.
// Publish / send / award / activate / make public are here and ONLY here: each is one owner
// click on the Studio page (X-Studio header + session), behind a one-shot claim in its module.
// The MCP server never calls these functions.
import { approveItem, draftItem, getItem, listContent, planContentWeek, previewItem, publishItem, unapproveItem, updateItem } from "./content.mjs";
import { autoLink, awardEntry, launchPosts, commentsRunning, createChallengeDraft, entriesView, fetchComments, linkPostUrl, listChallenges, setEntry, suggestCorrect, updateChallengeDraft } from "./challenges.mjs";
import { addImportantDay, importFromGoogle, listImportantDays, planWishes, removeImportantDay, setDayDate, setPlanActive, skipWishes, suggestWishes, updateImportantDay, upcomingDays } from "./importantDays.mjs";
import { askVisionJson, makerProvider } from "./llm.mjs";
import { makeDay, NO_MAKER } from "./maker.mjs";
import { planDay } from "./planDay.mjs";
import { makeAllPublic, makePostPublic, privateYouTubePosts } from "./publish/index.mjs";
import { CONNECT_HELP, connected } from "./skillstar.mjs";
import { settings } from "./config.mjs";
import { liveIdea } from "./studio.mjs";
import { makePost } from "./maker.mjs";

const CHALLENGE_IDEA_SYSTEM = `You help the owner of SkillStar (a learning app for Indian children) set a monthly social media challenge: ONE original puzzle a parent and child solve together, answered in a comment with the family's SkillStar ID. Exactly one short answer (a number, a word or a short phrase), worked out twice. Kind, playful, for parents. Never ask for likes, follows or shares.
Reply with ONLY JSON: {"title": "3-60 characters", "question": "≤ 300 characters", "answer": "short", "alsoAccept": ["other ways to write it"], "explanation": "one or two sentences"}`;

/** Handles /api/content, /api/challenges, /api/days, /api/plan-day, /api/youtube. True when it answered. */
export async function contentRoutes({ method, parts, url, body, send, startJob, jobs }) {
  const [a, b, c, d, e] = parts;

  // ── 📰 Content ──
  if (a === "content") {
    if (method === "GET" && !b) {
      const from = url.searchParams.get("from") || undefined;
      const to = url.searchParams.get("to") || undefined;
      return send(200, { connected: connected(), help: connected() ? null : CONNECT_HELP, writer: !!makerProvider(), scheduler: !!settings.autoPublish, site: settings.siteUrl, items: await listContent({ from, to }), running: [...jobs.values()].filter((j) => j.kind === "make-content" && j.status === "running").map((j) => j.contentId) });
    }
    if (method === "POST" && b === "plan") return send(200, await planContentWeek({ start: (await body()).start }));
    if (b && method === "GET" && c === "preview") return send(200, await previewItem(b));
    if (b && method === "PATCH" && !c) return send(200, await updateItem(b, await body()));
    if (b && method === "POST" && c === "draft") {
      await getItem(b);
      if (!connected()) return send(400, { error: CONNECT_HELP, code: "not_connected" });
      if (!makerProvider()) return send(400, { error: NO_MAKER, code: "no_maker" });
      const { redraft } = await body();
      const job = startJob("make-content", (log) => draftItem(b, { log, redraft: !!redraft }));
      job.contentId = b;
      return send(202, job);
    }
    // The owner's click: publish the blog / guide, send the digest (+ push), publish the challenge.
    if (b && method === "POST" && c === "publish") return send(200, await publishItem(b, { by: "you" }));
    // The owner's click: approve it to go out at its planned time (the scheduler publishes / sends it).
    if (b && method === "POST" && c === "approve") return send(200, await approveItem(b, { by: "you" }));
    if (b && method === "POST" && c === "unapprove") return send(200, await unapproveItem(b, { by: "you" }));
  }

  // ── 🏆 Challenges ──
  if (a === "challenges") {
    if (method === "GET" && !b) {
      if (!connected()) return send(200, { connected: false, help: CONNECT_HELP, challenges: [] });
      return send(200, { connected: true, writer: !!makerProvider(), site: settings.siteUrl, defaults: { prizeCredits: Number(settings.challenge?.prizeCredits || 50), maxWinners: Number(settings.challenge?.maxWinners || 3) }, challenges: await listChallenges(), fetching: commentsRunning() });
    }
    if (method === "POST" && b === "suggest") {
      if (!makerProvider()) return send(400, { error: NO_MAKER });
      const { prompt } = await body();
      const j = await askVisionJson({ provider: makerProvider(), system: CHALLENGE_IDEA_SYSTEM, text: `The owner's idea: ${String(prompt || "a number puzzle for Classes 3-8").slice(0, 600)}` });
      return send(200, j);
    }
    if (method === "POST" && !b) return send(200, await createChallengeDraft(await body()));
    if (b && method === "PATCH" && !c) return send(200, await updateChallengeDraft(b, await body()));
    if (b && method === "POST" && c === "publish") {
      // Through its Content item when it has one (one-shot claim there); a hand-made one directly, also claimed once.
      const item = (await listContent({ kind: "challenge" })).find((i) => i.skillstarId === b);
      if (item) return send(200, await publishItem(item.id, { by: "you" }));
      const { publishChallengeOnce } = await import("./challengeClaims.mjs");
      return send(200, await publishChallengeOnce(b));
    }
    if (b && method === "POST" && c === "links") {
      const { url: link, auto } = await body();
      return send(200, auto ? await autoLink(b) : await linkPostUrl(b, link));
    }
    // 📣 Make launch posts: a poster + a YouTube Short (ideas, then drafts when an AI is set).
    if (b && method === "POST" && c === "launch-posts") {
      const { make } = await body();
      const posts = await launchPosts(b, { by: "you" });
      const job = make && makerProvider() ? startJob("make-post", async (log) => { for (const p of posts) await makePost(p.id, { log }); }) : null;
      return send(200, { posts, job, message: job ? "Poster and Short added; the Studio is making them into drafts." : `Added to the Calendar for ${posts[0].date.slice(0, 10)}.${make ? ` ${NO_MAKER}` : ""}` });
    }
    if (b && method === "POST" && c === "fetch") {
      if (commentsRunning()) return send(409, { error: "Comments are being fetched already." });
      return send(202, startJob("challenge-comments", (log) => fetchComments(b, { log })));
    }
    if (b && method === "GET" && c === "entries" && !d) return send(200, await entriesView(b));
    if (b && c === "entries" && d) {
      if (method === "PATCH" && !e) return send(200, await setEntry(b, d, await body()));
      if (method === "POST" && e === "suggest") return send(200, await suggestCorrect(b, d));
      // The owner's click: award this entry (credits or a code + DM text). One per entry.
      if (method === "POST" && e === "award") return send(200, await awardEntry(b, d, { by: "you" }));
    }
  }

  // ── 🎉 Important days + wishes / bonus banners ──
  if (a === "days") {
    if (method === "GET" && !b) return send(200, { connected: connected(), days: await listImportantDays(), upcoming: await upcomingDays() });
    if (method === "POST" && b === "import") return send(200, await importFromGoogle());
    if (method === "POST" && !b) return send(200, await addImportantDay(await body()));
    if (b && method === "PATCH" && !c) return send(200, await updateImportantDay(b, await body()));
    if (b && method === "DELETE" && !c) return send(200, await removeImportantDay(b));
    if (b && method === "POST" && c === "date") {
      const { date, confirmed, remove } = await body();
      return send(200, await setDayDate(b, date, { confirmed: confirmed !== false, remove: !!remove }));
    }
    if (b && method === "POST" && c === "wishes") {
      const { date, ...input } = await body();
      return send(200, await planWishes(b, date, input));
    }
    // ✨ Write with AI: fills the dialog only (nothing is saved or sent to SkillStar).
    if (b && method === "POST" && c === "wishes-ai") {
      const { date, credits, badge, hint } = await body();
      return send(200, await suggestWishes(b, date, { credits, badge, hint }));
    }
    if (b && method === "POST" && c === "skip") return send(200, await skipWishes(b, (await body()).date));
    // The owner's click: switch the banner on / off in SkillStar.
    if (b && method === "POST" && (c === "activate" || c === "deactivate")) return send(200, await setPlanActive(b, (await body()).date, c === "activate", { by: "you" }));
  }

  // ── ✨ Plan this day ──
  if (method === "POST" && a === "plan-day") {
    const { date, prompt, make, langs } = await body();
    if (!make) return send(200, await planDay({ date, prompt, langs }));
    if (!makerProvider()) return send(400, { error: NO_MAKER, code: "no_maker" });
    const running = [...jobs.values()].find((j) => (j.kind === "make-day" || j.kind === "make-week") && j.status === "running");
    if (running) return send(409, { error: "Posts are being made already: wait for that job.", job: running.id });
    return send(202, startJob("make-day", (log) => makeDay({ date, prompt, langs, log })));
  }

  // ── ✨ Make a post about something live in SkillStar ──
  if (method === "POST" && a === "community" && b === "live-idea") {
    const { kind, id, make } = await body();
    const post = await liveIdea({ kind, id });
    const job = make && makerProvider() ? startJob("make-post", (log) => makePost(post.id, { log }), { postId: post.id }) : null;
    return send(200, { post, job, message: job ? "Idea added; the Studio is making it into a draft." : `Idea added for ${post.date.slice(0, 10)}.${make ? ` ${NO_MAKER}` : ""}` });
  }

  // ── YouTube privacy: everything public (the owner's click) ──
  if (a === "youtube") {
    if (method === "GET" && b === "private") return send(200, (await privateYouTubePosts()).map((p) => ({ id: p.id, title: p.title, date: p.date, privacy: p.results.youtube.privacy, url: p.results.youtube.url })));
    if (method === "POST" && b === "make-public" && c) return send(200, await makePostPublic(c));
    if (method === "POST" && b === "make-public-all") return send(200, await makeAllPublic());
  }
  return false;
}
