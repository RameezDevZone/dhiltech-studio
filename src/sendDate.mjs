// What a newsletter or a "What's on" post may say on the day it goes OUT. They are made days or weeks early, so a text
// that was true while writing ("claim it until 4 January", "Republic Day is coming up") can be wrong when parents read it
// (found 2026-12-30: five January digests). Everything here is judged at that time, in India time.
import { istYmd } from "./dates.mjs";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const M = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${M})\\b(?:,?\\s+(\\d{4})\\b)?|\\b(${M})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, "gi");
// Words that place a day in the future; "until" and friends only count right before the date itself.
const AHEAD = /\b((?:(?:is|are) )?coming up|upcoming|(?:is|are) coming|get ready|look(?:ing)? forward|we'll|we will|later this week)\b/i;
const DEADLINE = /\b(?:until|till|by|before|up to)\s+(?:the\s+)?(?:\w+day,?\s+)?$/i;
const THAT_DAY = /\b(on the day|that day)\b/i;

const DAY_MS = 86_400_000;

/** "Sunday 31 January 2027" */
export const sayDay = (ymd) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  const f = (o) => d.toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
  return `${f({ weekday: "long" })} ${f({ day: "numeric", month: "long", year: "numeric" })}`;
};

/** The dates a text names, as YYYY-MM-DD. Without a year: the one nearest to the send day. */
function datesIn(text, sendYmd) {
  const near = Date.parse(`${sendYmd}T00:00:00Z`);
  const year = Number(sendYmd.slice(0, 4));
  return [...text.matchAll(DATE)].flatMap((m) => {
    const month = MONTHS.findIndex((x) => x.startsWith((m[2] || m[4]).toLowerCase().slice(0, 3)));
    const day = Number(m[1] || m[5]);
    const on = (y) => new Date(Date.UTC(y, month, day));
    const said = m[3] || m[6];
    const d = said ? on(Number(said)) : [year - 1, year, year + 1].map(on).sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0];
    const capital = /^[A-Z]/.test(m[2] || m[4]); // "5 may join" is no date
    return capital && d.getUTCMonth() === month ? [{ ymd: d.toISOString().slice(0, 10), said: m[0], before: text.slice(0, m.index) }] : []; // not "31 February"
  });
}

/**
 * What would be out of date when the text is sent: a deadline that has passed, or a passed day spoken of as still
 * to come. `days` are the week's important days ({ name, date }), so "Republic Day is coming up" is found too.
 */
export function staleDates(text, { at = Date.now(), days = [] } = {}) {
  const sendYmd = istYmd(at);
  const gone = days
    .filter((d) => d.date < sendYmd)
    .flatMap((d) => d.name.split(/[/(),]/).map((n) => ({ ymd: d.date, said: n.trim() })))
    .filter((n) => n.said.length >= 3)
    .map((n) => ({ ...n, said: n.said.replace(/’/g, "'") }));
  const found = new Map();
  const add = (d, why) => found.has(d.said.toLowerCase()) || found.set(d.said.toLowerCase(), `“${d.said}” ${why}: this goes out on ${sayDay(sendYmd)}.`);
  // A date in history ("26 January 1950") isn't out of date.
  const yearBefore = istYmd(new Date(at).getTime() - 366 * DAY_MS);
  const passed = (part) => [...datesIn(part, sendYmd).filter((d) => d.ymd < sendYmd && d.ymd > yearBefore), ...gone.filter((n) => part.includes(n.said))];
  // Links carry day names too ("/blog/republic-day-…"), and curly apostrophes are the same word.
  const plain = String(text || "").replace(/https?:\/\/\S+/g, "").replace(/’/g, "'");
  for (const paragraph of plain.split(/\n+/)) {
    const all = passed(paragraph);
    if (all.length && THAT_DAY.test(paragraph)) add(all[0], `has passed, so nothing can still be done “${paragraph.match(THAT_DAY)[0]}”`);
    // One thought at a time: "Pongal was on 15 January, and Republic Day is coming up" is fine.
    for (const part of paragraph.split(/(?<=[.!?])\s+|[;:]\s+|,?\s+(?:and|but|while|then)\s+/)) {
      for (const d of passed(part)) {
        if (d.before !== undefined && DEADLINE.test(d.before)) add(d, "has passed, so it can't be a last day");
        else if (AHEAD.test(part)) add(d, `has passed, so it can't be spoken of as still to come (“${part.match(AHEAD)[0]}”)`);
      }
    }
  }
  return [...found.values()];
}

/** The send time in words for the AI, and which of the week's days are over by then. */
export function sendMoment(at, days = []) {
  const ymd = istYmd(at);
  const time = new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  const when = (date) => (date < ymd ? "already past" : date === ymd ? "today" : "still to come");
  return { ymd, says: `${sayDay(ymd)}, ${time} India time`, days: days.map((d) => ({ ...d, when: when(d.date), said: sayDay(d.date) })) };
}

/** Is something that ends then still on at the send time? No end = yes. */
export const stillOn = (endMs, at) => !(endMs <= new Date(at).getTime());
/** Something new stays "new" for two weeks. */
export const stillNew = (publishedMs, at) => publishedMs + 14 * DAY_MS >= new Date(at).getTime();
