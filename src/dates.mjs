// IST calendar-day helpers shared by the planner, the Content plan and important days.
// Dates are YYYY-MM-DD strings; arithmetic is done in UTC so a day never shifts.
const DAY_MS = 86_400_000;

export const istYmd = (ms = Date.now()) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = (ymd) => new Date(`${ymd}T00:00:00Z`).getUTCDay();
export const mondayOf = (ymd) => addDays(ymd, -((weekdayOf(ymd) + 6) % 7));
export const weekIndex = (monday) => Math.floor(Date.parse(`${monday}T00:00:00Z`) / (7 * DAY_MS));
export const istAt = (ymd, hhmm) => `${ymd}T${hhmm}:00+05:30`;
/** "YYYY-MM-DD HH:MM" in IST, for keying posts by date + time. */
export const istKey = (iso) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" }).slice(0, 16);
};
/** SkillStar's API gives UTC times without a zone. */
export const utcMs = (s) => (s ? Date.parse(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`) : NaN);
export const isFirstMonday = (ymd) => weekdayOf(ymd) === 1 && Number(ymd.slice(8, 10)) <= 7;
export const isThirdMonday = (ymd) => weekdayOf(ymd) === 1 && Number(ymd.slice(8, 10)) >= 15 && Number(ymd.slice(8, 10)) <= 21;
