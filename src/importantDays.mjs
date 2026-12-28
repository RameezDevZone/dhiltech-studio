// Important days (owner's request 2026-11-14): national days, observances, Gulf national days and
// festivals, MongoDB `important_days` (seeded once with claimOnce, then the owner's to edit).
// Fixed-date days repeat every year (`md`). Moving festivals have NO guessed dates: a date comes
// only from Google's public "Holidays in India" calendar (importFromGoogle, the Search service
// account + calendar.readonly) or from the owner; only a confirmed date ever drives a post.
// Reminders: major days in the next 14 days without a plan get a badge; "🎉 Plan wishes / bonus"
// creates a SkillStar promotion DRAFT (credits 0 = wishes only); Activate is the owner's click.
import { has } from "./brand.mjs";
import { randomUUID } from "node:crypto";

import { settings } from "./config.mjs";
import { claimOnce, col } from "./db.mjs";
import { accessToken, googleJson, parseServiceAccount } from "./google.mjs";
import { addDays, istYmd } from "./dates.mjs";
import { CONNECT_HELP, connected, skillstar } from "./skillstar.mjs";
import { askVisionJson, makerProvider } from "./llm.mjs";
import { checkCopy } from "./rules.mjs";
import { perApp } from "./tenant.mjs";

export const KINDS = ["festival", "national", "observance", "gulf"];
export const TIERS = ["major", "minor"];
export const REMIND_DAYS = 14;
export const UPCOMING_DAYS = 21;

const fixed = (md, name, kind, tier, note) => ({ _id: `fixed-${md}`, md, name, kind, tier, note });
const moving = (id, name, kind, tier, note, match) => ({ _id: `moving-${id}`, name, kind, tier, note, match, dates: [] });

// Fixed-date days we're sure of. A note = one line on why it matters to families.
export const SEED_FIXED = [
  fixed("01-01", "New Year", "observance", "major", "A fresh start: small daily habits for the year ahead."),
  fixed("01-12", "National Youth Day", "national", "minor", "Swami Vivekananda's birthday: courage, curiosity and self-belief."),
  fixed("01-24", "National Girl Child Day", "national", "minor", "Every girl's right to learn and dream big."),
  fixed("01-26", "Republic Day", "national", "major", "The day India's Constitution came into force (1950)."),
  fixed("02-11", "International Day of Women and Girls in Science", "observance", "minor", "Girls belong in science, maths and engineering."),
  fixed("02-28", "National Science Day", "national", "minor", "C. V. Raman's discovery of the Raman effect (1928)."),
  fixed("03-14", "Pi Day", "observance", "minor", "3.14: a playful day for circles and numbers."),
  fixed("03-22", "World Water Day", "observance", "minor", "Why every drop counts: easy science at home."),
  fixed("04-07", "World Health Day", "observance", "minor", "Sleep, play, food and learning go together."),
  fixed("04-22", "World Earth Day", "observance", "minor", "Caring for our planet, one small habit at a time."),
  fixed("04-23", "World Book Day", "observance", "minor", "The joy of reading together."),
  fixed("05-11", "National Technology Day", "national", "minor", "India's technology milestones (Pokhran 1998) and young inventors."),
  fixed("06-05", "World Environment Day", "observance", "minor", "Nature, science and small everyday actions."),
  fixed("06-21", "International Yoga Day", "observance", "minor", "Calm body, calm mind: focus before study."),
  fixed("06-29", "National Statistics Day", "national", "minor", "P. C. Mahalanobis's birthday: numbers that tell stories."),
  fixed("08-15", "Independence Day", "national", "major", "India's independence (1947)."),
  fixed("08-23", "National Space Day", "national", "minor", "Chandrayaan-3's landing near the Moon's south pole (2023)."),
  fixed("08-29", "National Sports Day", "national", "minor", "Major Dhyan Chand's birthday: play, fitness and team spirit."),
  fixed("09-05", "Teachers' Day", "national", "major", "Dr Sarvepalli Radhakrishnan's birthday: thank a teacher."),
  fixed("09-08", "International Literacy Day", "observance", "minor", "Reading and writing open every door."),
  fixed("09-14", "Hindi Diwas", "national", "minor", "Hindi adopted as an official language (1949)."),
  fixed("09-15", "Engineers' Day", "national", "minor", "Sir M. Visvesvaraya's birthday: how things are built."),
  fixed("09-23", "Saudi National Day", "gulf", "minor", "Greetings to Indian families in Saudi Arabia."),
  fixed("10-02", "Gandhi Jayanti", "national", "major", "Mahatma Gandhi's birthday: truth, kindness and simple living."),
  fixed("11-01", "Kerala Piravi", "observance", "minor", "Kerala's formation day (1956)."),
  fixed("11-11", "National Education Day", "national", "minor", "Maulana Abul Kalam Azad's birthday, India's first education minister."),
  fixed("11-14", "Children's Day", "national", "major", "Jawaharlal Nehru's birthday: celebrating every child's curiosity."),
  fixed("12-02", "UAE National Day", "gulf", "minor", "Greetings to Indian families in the UAE."),
  fixed("12-22", "National Mathematics Day", "national", "minor", "Srinivasa Ramanujan's birthday: maths can be playful."),
  fixed("12-25", "Christmas", "festival", "major", "Joy, giving and family time."),
];

// Festivals whose dates move: no date until Google's calendar or the owner gives one.
export const SEED_MOVING = [
  moving("diwali", "Diwali", "festival", "major", "The festival of lights.", /diwali|deepavali/i),
  moving("holi", "Holi", "festival", "major", "The festival of colours.", /^holi\b/i),
  moving("eid-al-fitr", "Eid al-Fitr", "festival", "major", "The end of Ramadan.", /ramzan|eid.?ul.?fitr|eid al.?fitr|id.?ul.?fitr/i),
  moving("eid-al-adha", "Eid al-Adha", "festival", "major", "The festival of sacrifice.", /bakrid|eid.?al.?adha|id.?ul.?zuha|eid.?ul.?adha/i),
  moving("onam", "Onam", "festival", "major", "Kerala's harvest festival.", /onam/i),
  moving("vishu", "Vishu", "festival", "minor", "The Malayalam new year.", /vishu/i),
  moving("pongal", "Pongal / Makar Sankranti", "festival", "major", "The harvest festival of the sun.", /pongal|sankranti/i),
  moving("raksha-bandhan", "Raksha Bandhan", "festival", "major", "Brothers and sisters.", /raksha.?bandhan|rakhi/i),
  moving("ganesh-chaturthi", "Ganesh Chaturthi", "festival", "major", "New beginnings and wisdom.", /ganesh|vinayaka/i),
  moving("dussehra", "Dussehra", "festival", "major", "Good over evil (Vijaya Dashami, a day many children start learning).", /dussehra|dasara|vijaya.?dashami/i),
  moving("janmashtami", "Janmashtami", "festival", "minor", "Lord Krishna's birthday.", /janmashtami/i),
  moving("easter", "Easter", "festival", "minor", "Hope and new life.", /^easter/i),
];

const days = () => col("important_days");
const now = () => new Date();
const out = (d) => (d ? (({ _id, match, ...rest }) => ({ id: _id, ...rest }))(d) : d);

/** Seeds the list once (claimOnce): later edits and deletions by the owner are never undone. */
export async function seedImportantDays() {
  if (!(await claimOnce("important-days-seed-v1"))) return 0;
  const c = await days();
  let n = 0;
  for (const d of [...SEED_FIXED, ...SEED_MOVING]) {
    const { match, ...doc } = d;
    const r = await c.updateOne({ _id: d._id }, { $setOnInsert: { ...doc, ...(match ? { matchSource: match.source } : {}), source: "seed", createdAt: now() } }, { upsert: true });
    if (r.upsertedCount) n += 1;
  }
  return n;
}

export async function listImportantDays() {
  return (await (await days()).find({}).toArray()).map(out).sort((a, b) => (a.md || "99").localeCompare(b.md || "99") || a.name.localeCompare(b.name));
}

const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

function clean(input, { partial = false } = {}) {
  const d = {};
  if (!partial || input.name !== undefined) {
    d.name = String(input.name || "").trim().slice(0, 80);
    if (!d.name) throw new Error("Give the day a name.");
  }
  if (input.kind !== undefined || !partial) d.kind = KINDS.includes(input.kind) ? input.kind : "observance";
  if (input.tier !== undefined || !partial) d.tier = TIERS.includes(input.tier) ? input.tier : "minor";
  if (input.note !== undefined) d.note = String(input.note || "").trim().slice(0, 200);
  if (input.md !== undefined && input.md !== null && input.md !== "") {
    if (!MD.test(input.md)) throw new Error("A fixed date is MM-DD, e.g. 11-14.");
    d.md = input.md;
  }
  return d;
}

export async function addImportantDay(input) {
  const doc = clean(input);
  const id = doc.md ? `owner-${doc.md}-${randomUUID().slice(0, 4)}` : `owner-${randomUUID().slice(0, 8)}`;
  const dates = input.date ? [{ date: checkYmd(input.date), confirmed: true, source: "owner" }] : [];
  await (await days()).insertOne({ _id: id, ...doc, ...(doc.md ? {} : { dates }), source: "owner", createdAt: now() });
  return out(await (await days()).findOne({ _id: id }));
}

export async function updateImportantDay(id, input) {
  const set = clean(input, { partial: true });
  const r = await (await days()).findOneAndUpdate({ _id: id }, { $set: { ...set, updatedAt: now() } }, { returnDocument: "after" });
  if (!r) throw new Error(`No important day ${id}.`);
  return out(r);
}

export async function removeImportantDay(id) {
  const r = await (await days()).deleteOne({ _id: id });
  if (!r.deletedCount) throw new Error(`No important day ${id}.`);
  return { removed: id };
}

function checkYmd(date) {
  if (!YMD.test(String(date || "")) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new Error("A date is YYYY-MM-DD.");
  return date;
}

/** The owner enters or confirms a moving festival's date (confirmed=false keeps it as a note only). */
export async function setDayDate(id, date, { confirmed = true, remove = false } = {}) {
  checkYmd(date);
  const c = await days();
  const d = await c.findOne({ _id: id });
  if (!d) throw new Error(`No important day ${id}.`);
  if (d.md) throw new Error(`${d.name} is on ${d.md} every year: no date to set.`);
  const dates = (d.dates || []).filter((x) => x.date !== date);
  if (!remove) dates.push({ date, confirmed: !!confirmed, source: "owner" });
  dates.sort((a, b) => a.date.localeCompare(b.date));
  // A date the owner removes is remembered, so Google's import never brings it back
  // (e.g. Eid moved a day: remove Google's date, add the right one). Adding it again un-rejects it.
  const rejected = new Set(d.rejected || []);
  if (remove) rejected.add(date);
  else rejected.delete(date);
  await c.updateOne({ _id: id }, { $set: { dates, rejected: [...rejected].sort(), updatedAt: now() } });
  return out(await c.findOne({ _id: id }));
}

/**
 * Days between two IST dates (inclusive), one entry per occurrence: fixed days every year,
 * moving festivals only on CONFIRMED dates. Unconfirmed dates never drive a post.
 */
export async function occurrences(from, to, list) {
  const all = list || (await listImportantDays());
  const outList = [];
  const years = [...new Set([from.slice(0, 4), to.slice(0, 4)])];
  for (const d of all) {
    if (d.md) {
      for (const y of years) {
        const date = `${y}-${d.md}`;
        if (date >= from && date <= to) outList.push({ dayId: d.id, date, name: d.name, kind: d.kind, tier: d.tier, note: d.note || "", plan: d.plans?.[date] || null });
      }
    } else {
      for (const x of d.dates || []) {
        if (x.confirmed && x.date >= from && x.date <= to) outList.push({ dayId: d.id, date: x.date, name: d.name, kind: d.kind, tier: d.tier, note: d.note || "", plan: d.plans?.[x.date] || null });
      }
    }
  }
  return outList.sort((a, b) => a.date.localeCompare(b.date) || (a.tier === "major" ? -1 : 1));
}

/** The next 21 days, plus which major days still need a plan (from 14 days before). */
export async function upcomingDays({ today = istYmd(), horizon = UPCOMING_DAYS } = {}) {
  const list = await listImportantDays();
  const next = await occurrences(today, addDays(today, horizon), list);
  // Only an app with its own banners (SkillStar) needs a plan for them.
  const remind = !has("content") ? [] : next.filter((o) => o.tier === "major" && o.date <= addDays(today, REMIND_DAYS) && !o.plan);
  const unconfirmed = list.filter((d) => !d.md && !(d.dates || []).some((x) => x.confirmed && x.date >= today));
  return { today, days: next, reminders: remind, needDates: unconfirmed.map((d) => ({ id: d.id, name: d.name, tier: d.tier })) };
}

// ── Google's public "Holidays in India" calendar ────────────────────────────
export const HOLIDAY_CALENDAR = "en.indian#holiday@group.v.calendar.google.com";
const CAL_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";

/** Dates for the moving festivals from Google's calendar (next 13 months). Only festivals on our list. */
export async function importFromGoogle({ fetchEvents } = {}) {
  const c = await days();
  const list = await c.find({ md: { $exists: false } }).toArray();
  // Recorded before the call, so a failing import (API off, no key) waits a week instead of
  // retrying every minute.
  await (await col("markers")).updateOne({ _id: "important-days-google" }, { $set: { attemptAt: now() } }, { upsert: true });
  let events;
  if (fetchEvents) events = await fetchEvents();
  else {
    const raw = settings.search?.googleKey || settings.play?.key;
    if (!raw) throw new Error("Add a Google service account key (Settings → Search) first: the Studio reads Google's public Holidays in India calendar with it (calendar.readonly; turn on the Google Calendar API in its Google Cloud project).");
    const token = await accessToken(parseServiceAccount(raw), CAL_SCOPE);
    const q = new URLSearchParams({ timeMin: new Date().toISOString(), timeMax: new Date(Date.now() + 400 * 86_400_000).toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250" });
    const res = await googleJson(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(HOLIDAY_CALENDAR)}/events?${q}`, { token }).catch((err) => {
      throw new Error(`${err.message}. Turn on the Google Calendar API in the service account's Google Cloud project.`);
    });
    events = res.items || [];
  }
  let added = 0;
  for (const d of list) {
    const re = d.matchSource ? new RegExp(d.matchSource, "i") : null;
    if (!re) continue;
    const dates = [...(d.dates || [])];
    for (const e of events) {
      const date = e.start?.date || (e.start?.dateTime || "").slice(0, 10);
      if (!YMD.test(date) || !re.test(String(e.summary || ""))) continue;
      if ((d.rejected || []).includes(date)) continue; // the owner removed it
      // Eid etc. can be listed twice (expected/observed): keep each date once.
      const has = dates.find((x) => x.date === date);
      if (has) {
        if (!has.confirmed && has.source === "google") has.confirmed = true;
        continue;
      }
      dates.push({ date, confirmed: true, source: "google" });
      added += 1;
    }
    dates.sort((a, b) => a.date.localeCompare(b.date));
    await c.updateOne({ _id: d._id }, { $set: { dates, updatedAt: now() } });
  }
  await (await col("markers")).updateOne({ _id: "important-days-google" }, { $set: { at: now(), added } }, { upsert: true });
  return { added, festivals: list.length };
}

// ── Automatic import (owner's request 2026-11-14) ───────────────────────────
// Once a festival's date has passed it has no next date until someone imports again. So the
// daily search-check slot also runs the import, at most once a week, and only while a festival
// Google can date (matchSource) has no upcoming confirmed date. In nextWakeAt and busy.
const IMPORT_EVERY_MS = 7 * 86_400_000;
const importing = perApp(() => false);
export const festivalImportRunning = () => importing.value;

/** Festivals the import could date that have no confirmed date from today on. */
export async function festivalsMissingDates(today = istYmd()) {
  return (await listImportantDays()).filter((d) => !d.md && d.matchSource && !(d.dates || []).some((x) => x.confirmed && x.date >= today));
}

/** When the automatic import runs next: null without a Google key or when every festival has its next date. */
export async function nextFestivalImport(now = new Date()) {
  if (!(settings.search?.googleKey || settings.play?.key)) return null;
  if (!(await festivalsMissingDates(istYmd(now.getTime()))).length) return null;
  const m = await (await col("markers")).findOne({ _id: "important-days-google" });
  const last = m?.attemptAt || m?.at || null;
  const { nextRunAt } = await import("./search.mjs");
  const slot = { time: settings.search?.time || "06:30", timeZone: settings.timezone };
  if (last && now.getTime() - new Date(last).getTime() < IMPORT_EVERY_MS) {
    return nextRunAt({ ...slot, now: new Date(new Date(last).getTime() + IMPORT_EVERY_MS) });
  }
  return nextRunAt({ ...slot, now, lastRunAt: last });
}

export async function autoImportFestivals({ log = () => {}, fetchEvents } = {}) {
  if (importing.value) return { skipped: true };
  importing.value = true;
  try {
    const missing = (await festivalsMissingDates()).map((d) => d.name);
    const r = await importFromGoogle({ fetchEvents });
    log(`📥 Festival dates from Google: ${r.added} added (${missing.length} festival${missing.length === 1 ? "" : "s"} had no next date: ${missing.join(", ")}).`);
    return r;
  } catch (err) {
    log(`✗ Festival dates from Google: ${err.message}`);
    return { error: err.message };
  } finally {
    importing.value = false;
  }
}

// ── Wishes / bonus banners in SkillStar (promotion drafts) ──────────────────
const istMidnightUtc = (ymd) => new Date(Date.parse(`${ymd}T00:00:00+05:30`)).toISOString();

/**
 * "🎉 Plan wishes / bonus": a SkillStar promotion DRAFT (active=false). credits 0 = wishes only.
 * Never activates: that's the owner's click (activatePlan).
 */
// ✨ Write with AI (the wishes dialog): title, message, emoji and badge name from the configured
// AI (makerProvider: AI: editing, else AI: writing). Only fills the form: the owner edits, then
// saves the draft; nothing goes to SkillStar from here.
const WISHES_SYSTEM = `You write a short greeting banner for SkillStar, a learning app for Indian children (LKG to Class 12) and their parents. The banner shows in the parent's Family view of the app and on the website, and its message is also the push notification text.
Rules: warm, kind and simple English; speak to the family ("Happy Children's Day to your little star!"), never "Hey kids!". One true, well-known line about the day is welcome (e.g. Children's Day is Jawaharlal Nehru's birthday); never invent facts, dates, numbers or quotes. No selling, no urgency or countdowns, no fear, no promised marks or ranks, no "best". Credits are only ever "credits", never rupees or money. Respectful of every faith and region.
If bonus credits are given, the message may say the family can claim them in the app (use the exact number given). If a day badge is given, it may invite the child to practise today to earn it.
Reply with ONLY one JSON object: {"title": "≤ 60 characters, e.g. Happy Children's Day!", "message": "1-2 sentences, ≤ 200 characters", "emoji": "one emoji", "badgeName": "≤ 30 characters, e.g. Children's Day Star", "badgeIcon": "one emoji"}`;

export async function suggestWishes(dayId, date, { credits = 0, badge = false, hint = "", ask = askVisionJson, provider = makerProvider() } = {}) {
  if (ask === askVisionJson && !provider) throw new Error("Choose an AI in Settings → AI: editing (or a caption writer in AI: writing) so the Studio can write the wishes.");
  const d = await (await days()).findOne({ _id: dayId });
  if (!d) throw new Error(`No important day ${dayId}.`);
  const n = Math.max(0, Math.round(Number(credits) || 0));
  const text = [
    `Day: ${d.name} (${date}). Kind: ${d.kind}.${d.note ? ` Why it matters: ${d.note}` : ""}`,
    n ? `Bonus: ${n} credits for every family who claims it in the app.` : "No credits: wishes only (don't mention credits).",
    badge ? "Day badge: children who practise on SkillStar while the banner runs earn it." : "No badge (don't mention one).",
    hint ? `The owner's note: ${String(hint).slice(0, 300)}` : "",
  ].filter(Boolean).join("\n");
  let problems = [];
  for (let round = 0; round < 3; round += 1) {
    const reply = await ask({ provider, system: WISHES_SYSTEM, text: problems.length ? `${text}\n\nFix these problems in your last answer: ${problems.join(" ")}` : text });
    const out = {
      title: String(reply?.title || "").trim().slice(0, 80),
      message: String(reply?.message || "").trim(),
      emoji: String(reply?.emoji || "🎉").trim().slice(0, 8),
      badgeName: String(reply?.badgeName || `${d.name} star`).trim().slice(0, 60),
      badgeIcon: String(reply?.badgeIcon || reply?.emoji || "🌟").trim().slice(0, 8),
    };
    problems = [];
    if (out.title.length < 3) problems.push("The title needs at least 3 characters.");
    if (!out.message || out.message.length > 300) problems.push("The message needs 1 to 300 characters.");
    if (/₹|\brs\.?\s?\d|\brupees?\b|\binr\b/i.test(`${out.title} ${out.message}`)) problems.push("Never money: credits only.");
    if (!n && /\bcredits?\b/i.test(out.message)) problems.push("This banner has no credits: don't mention credits.");
    const r = await checkCopy({ texts: [out.title, out.message, badge ? out.badgeName : ""] });
    for (const e of r.errors) problems.push(`${e.message}${e.match ? ` ("${e.match}")` : ""}`);
    if (!problems.length) return out;
  }
  throw new Error(`The AI's wishes didn't pass the checks: ${problems.join(" ")} Try again or write it yourself.`);
}

export async function planWishes(dayId, date, input = {}) {
  if (!connected()) throw new Error(CONNECT_HELP);
  const c = await days();
  const d = await c.findOne({ _id: dayId });
  if (!d) throw new Error(`No important day ${dayId}.`);
  const occ = (await occurrences(date, date, [out(d)]))[0];
  if (!occ) throw new Error(`${d.name} isn't on ${date}${d.md ? "" : " (confirm its date first)"}.`);
  const credits = Math.max(0, Math.min(500, Math.round(Number(input.credits) || 0)));
  const start = input.startsAt || istMidnightUtc(date);
  const end = input.endsAt || istMidnightUtc(addDays(date, 1));
  if (!(Date.parse(end) > Date.parse(start))) throw new Error("The banner must end after it starts.");
  const badge = input.badge ? { name: String(input.badgeName || `${d.name} star`).slice(0, 60), icon: String(input.badgeIcon || input.emoji || "🎉").slice(0, 8), criteria: "Practise on SkillStar (an activity, a mock test or the Daily 5) while the banner runs." } : null;
  const payload = {
    title: String(input.title || `Happy ${d.name}!`).trim().slice(0, 80),
    message: String(input.message || "").trim().slice(0, 300),
    emoji: String(input.emoji || "🎉").slice(0, 8),
    credits,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    push: input.push === undefined ? credits > 0 : !!input.push,
    kind: d.kind === "festival" ? "festival" : "special_day",
    dayBadge: badge,
  };
  if (payload.title.length < 3) throw new Error("The title needs at least 3 characters.");
  const existing = d.plans?.[date];
  const saved = existing?.promotionId && existing.status !== "active" ? await skillstar.updatePromotion(existing.promotionId, payload) : await skillstar.createPromotion(payload);
  const plan = { promotionId: saved.id, title: payload.title, credits, push: payload.push, badge: !!badge, startsAt: payload.startsAt, endsAt: payload.endsAt, status: saved.active ? "active" : "draft", at: now() };
  await c.updateOne({ _id: dayId }, { $set: { [`plans.${date}`]: plan } });
  return plan;
}

/** "No banner this time": the reminder stops for that date. */
export async function skipWishes(dayId, date) {
  checkYmd(date);
  const r = await (await days()).updateOne({ _id: dayId }, { $set: { [`plans.${date}`]: { skipped: true, at: now() } } });
  if (!r.matchedCount) throw new Error(`No important day ${dayId}.`);
  return { skipped: true };
}

/** Activate / deactivate the banner: ONLY the owner's click (server.mjs), never the maker or MCP. One action per click. */
export async function setPlanActive(dayId, date, active, { by = "you" } = {}) {
  if (!connected()) throw new Error(CONNECT_HELP);
  const c = await days();
  const key = `plans.${date}`;
  const claimed = await c.findOneAndUpdate({ _id: dayId, [`${key}.promotionId`]: { $exists: true }, [`${key}.busy`]: { $ne: true } }, { $set: { [`${key}.busy`]: true } }, { returnDocument: "after" });
  if (!claimed) throw new Error("There's no banner draft for that day, or it's already being changed.");
  const plan = claimed.plans[date];
  try {
    const saved = active ? await skillstar.activatePromotion(plan.promotionId) : await skillstar.deactivatePromotion(plan.promotionId);
    await c.updateOne({ _id: dayId }, { $set: { [`${key}.status`]: saved?.active === false || !active ? "inactive" : "active", [`${key}.changedAt`]: now(), [`${key}.changedBy`]: by }, $unset: { [`${key}.busy`]: "" } });
  } catch (err) {
    await c.updateOne({ _id: dayId }, { $unset: { [`${key}.busy`]: "" } });
    throw err;
  }
  return (await c.findOne({ _id: dayId })).plans[date];
}
