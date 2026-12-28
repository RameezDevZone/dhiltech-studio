// MCP tools for the merged Studio's own parts: store listings and searches (ASO), page audits (SEO),
// the USB phone, UGC scripts and store pictures. Same line as the others: they write drafts and
// notes in the Studio. None of them publishes, sends, or changes anything in a store.
import { z } from "zod";

import * as aso from "./aso.mjs";
import * as phone from "./phone.mjs";
import * as seo from "./seoTools.mjs";
import { renderShots, SHOT_LAYOUTS, SHOT_SIZES } from "./storeShots.mjs";
import { closeBrowser } from "./render.mjs";
import * as ugc from "./ugc.mjs";

const store = z.enum(["play", "ios"]);
const locale = z.string().describe("e.g. en-US, hi-IN");

export function studioTools(tool, { json, imageContent }) {
  tool(
    "aso_report",
    "🏪 The app's store listings (texts, score, what to fix, which target searches they cover), target searches with positions, watched apps' changes, words they use and we don't, and experiments. Search volumes aren't known: never state any.",
    {},
    async () => {
      const o = await aso.asoOverview();
      return json({ stores: o.stores, listings: o.listings, keywords: o.keywords, ranks: o.ranks.map(({ history, ...r }) => r), competitors: o.competitors.map(({ description, history, ...c }) => c), gaps: o.gaps, experiments: o.experiments });
    },
    { readOnlyHint: true },
  );
  const fields = z.record(z.string(), z.string()).describe("play: title ≤30, short ≤80, full ≤4000, whatsNew ≤500. ios: title ≤30, subtitle ≤30, keywords ≤100 (commas, no spaces), promo ≤170, full ≤4000, whatsNew ≤4000");
  tool("aso_check_listing", "Score a store listing you're writing, before saving it: limits, banned words, repeated words, other apps' names, target searches covered.", { store, fields }, async (a) => json(await aso.checkListing({ store: a.store, fields: a.fields, keywords: await aso.listKeywords() })), { readOnlyHint: true });
  tool("aso_save_listing", "Save listing texts in the Studio (kept with history). Only the owner puts them in a store. Run aso_check_listing first; a text in a language you aren't sure of needs a native reader: say so in note.", { store, locale, fields, note: z.string().max(1000).optional() }, async (a) => json(await aso.saveListing({ ...a, by: "claude" })));
  tool(
    "aso_keywords",
    "Target searches: list, add {term, priority 1-5 = how well the app fits, note} or remove by term. Never another app's or company's name.",
    { action: z.enum(["list", "add", "remove"]).default("list"), term: z.string().max(60).optional(), priority: z.number().int().min(1).max(5).optional(), note: z.string().max(300).optional() },
    async (a) => json(a.action === "add" ? await aso.saveKeyword(a) : a.action === "remove" ? await aso.removeKeyword(a.term) : await aso.listKeywords()),
  );
  tool(
    "store_pictures",
    "Draw store screenshots from real screens: one short benefit per picture, the strongest first. No 'best', 'free', '#1' or calls like 'install now'. LOOK at the preview.",
    { shots: z.array(z.object({ headline: z.string().max(60), sub: z.string().max(80).optional(), screen: z.string().optional().describe("asset id of a real screen"), layout: z.enum(Object.keys(SHOT_LAYOUTS)).optional(), mood: z.string().optional(), art: z.string().optional() })).min(1).max(10), sizes: z.array(z.enum(Object.keys(SHOT_SIZES))).default(["play-phone"]) },
    async (a) => {
      const r = await renderShots(a);
      await closeBrowser();
      return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }, ...imageContent([r.files[0]?.jpeg])] };
    },
  );
  tool("seo_audit_page", "Check one page of the app's own website: title, description, headings, structured data, store links, and whether it answers a search.", { url: z.string().url(), query: z.string().max(120).optional() }, async (a) => json(await seo.auditPage(a)), { readOnlyHint: true });
  tool(
    "seo_targets",
    "Searches the website should answer, with Google's position when known: list, add {query, page (a path on our site)} or remove by query.",
    { action: z.enum(["list", "add", "remove"]).default("list"), query: z.string().max(120).optional(), page: z.string().optional() },
    async (a) => json(a.action === "add" ? await seo.saveTarget(a) : a.action === "remove" ? await seo.removeTarget(a.query) : await seo.targets()),
  );
  tool("phone_status", "📱 Android phones on the USB cable, whether the app is on them, and saved flows (taps to replay while recording).", {}, async () => json({ ...(await phone.phoneStatus()), flows: (await phone.listFlows()).map((f) => ({ id: f.id, name: f.name, steps: f.steps.length })) }), { readOnlyHint: true });
  const pick = async (serial) => {
    const s = await phone.phoneStatus();
    const d = s.devices.find((x) => x.state === "device" && (!serial || x.serial === serial));
    if (!d) throw new Error(s.help || s.devices[0]?.help || "No phone is ready.");
    return d;
  };
  tool("phone_screenshot", "Take a screenshot of the USB phone into the Library. Whatever is on the screen is saved: only a test account, no private messages.", { serial: z.string().optional(), title: z.string().max(80).optional() }, async (a) => {
    const r = await phone.screenshot((await pick(a.serial)).serial, { title: a.title });
    return { content: [{ type: "text", text: JSON.stringify(r) }, ...imageContent([r.id])] };
  });
  tool(
    "phone_record",
    "Record the USB phone's screen into the Library (then render_video with a clip scene). flow = a saved flow to replay while recording. Ask the owner to have the app open with a test account.",
    { serial: z.string().optional(), seconds: z.number().int().min(2).max(120).default(20), title: z.string().max(80).optional(), flow: z.string().optional(), open_app: z.boolean().optional() },
    async (a) => {
      const d = await pick(a.serial);
      const f = a.flow ? (await phone.listFlows()).find((x) => x.id === a.flow) : null;
      if (a.flow && !f) throw new Error("That flow isn't saved.");
      return json(await phone.record(d.serial, { seconds: a.seconds, title: a.title, steps: f ? phone.scaleSteps(f, d) : [], open: !!a.open_app }));
    },
  );
  tool("ugc_scripts", "🎬 UGC scripts saved in the Studio: hooks, lines, who is on camera, whether they're filmed, reels made.", {}, async () => json((await ugc.listScripts()).map(({ consent, creator, ...s }) => ({ ...s, consent: !!consent }))), { readOnlyHint: true });
  tool(
    "ugc_save_script",
    `Save a UGC script the owner films with the teleprompter. relation: ${Object.entries(ugc.RELATIONS).map(([k, v]) => `${k} (${v.firstPerson})`).join("; ")}. Never invent a customer, a review or a number. The owner films it, confirms any creator's consent and makes the reels in 🎬 UGC videos.`,
    { id: z.string().optional(), title: z.string().max(90), relation: z.enum(Object.keys(ugc.RELATIONS)), hooks: z.array(z.string().max(90)).min(1).max(5), lines: z.array(z.string().max(160)).min(1).max(12), shots: z.array(z.string().max(160)).max(12).optional(), caption: z.string().max(1500).optional(), hashtags: z.array(z.string()).max(6).optional(), seconds: z.number().int().min(10).max(60).optional() },
    async (a) => {
      const bad = await ugc.scriptProblems(a);
      if (bad.length) throw new Error(bad.join(" "));
      return json(await ugc.saveScript(a));
    },
  );
}
