// The one place the server asks what time it is, for rules that depend on the
// calendar (the December window for year-end lists). Tests replace `clock.now`
// to visit other dates.

export const clock = { now: () => new Date() };

/** bandter's calendar runs on New York time. */
const ZONE = 'America/New_York';
const PARTS = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today's date in New York: { year: 2026, month: 12, day: 6 }. */
export function today(now = clock.now()) {
  const parts = Object.fromEntries(PARTS.formatToParts(now).map((p) => [p.type, Number(p.value)]));
  return { year: parts.year, month: parts.month, day: parts.day };
}
