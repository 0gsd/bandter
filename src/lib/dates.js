// Show dates are plain calendar dates ("2005-06-11") chosen by the author.
// They are never derived from the clock and never carry a time or time zone.

const LONG = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
});
const SHORT = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
});
const STAMP = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  timeZone: 'America/New_York', timeZoneName: 'short',
});

/** Is this a real calendar date in YYYY-MM-DD form? */
export function isShowDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= '1900-01-01';
}

/** "Saturday, June 11, 2005" */
export function longDate(showDate) {
  return isShowDate(showDate) ? LONG.format(new Date(`${showDate}T00:00:00Z`)) : showDate;
}

/** "Jun 11, 2005" */
export function shortDate(showDate) {
  return isShowDate(showDate) ? SHORT.format(new Date(`${showDate}T00:00:00Z`)) : showDate;
}

/** Bookkeeping timestamps (saved-at, commented-at): "Dec 4, 2026, 2:14 PM EST". */
export function stamp(date) {
  if (!date) return '';
  const d = typeof date.toDate === 'function' ? date.toDate() : new Date(date);
  return Number.isNaN(d.getTime()) ? '' : STAMP.format(d);
}

/** ISO string for <time datetime> and feeds. */
export function iso(date) {
  if (!date) return '';
  const d = typeof date.toDate === 'function' ? date.toDate() : new Date(date);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}
