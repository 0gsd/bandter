// Slugs: the band's address (bandter.org/<slug>/) and each entry's address.

/**
 * Words a band can't claim because the main site uses them as routes (or might
 * want to later), or because they'd be confusing.
 */
export const RESERVED_SLUGS = new Set([
  'about', 'admin', 'api', 'archive', 'assets', 'auth', 'band', 'bands', 'bandter',
  'bestof', 'best-of', 'billmates', 'blog', 'claps', 'comments', 'contact', 'covers', 'crowdmates', 'css', 'dashboard',
  'drafts', 'edit', 'fan', 'fans', 'faq', 'favicon', 'feed', 'flier', 'fliers', 'help', 'home', 'img',
  'index', 'js', 'legal', 'login', 'logout', 'me', 'new', 'next', 'null', 'post', 'posts',
  'privacy', 'random', 'register', 'robots', 'rss', 'search', 'session', 'settings', 'shelf', 'signin',
  'signout', 'signup', 'sitemap', 'static', 'superfan', 'superfans', 'support',
  'terms', 'top', 'undefined', 'uploads', 'user', 'users', 'www',
]);

/** Lower-case, strip accents, turn anything that isn't a-z/0-9 into single dashes. */
export function slugify(text, maxLength = 60) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

/**
 * Check a band slug the user typed. Returns an error message, or null if fine.
 * Band slugs must start with a letter, so they can never collide with entry
 * slugs (which always start with a date).
 */
export function bandSlugProblem(slug) {
  if (!slug) return 'Pick a slug for your blog address.';
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(slug) || slug.endsWith('-') || slug.includes('--')) {
    return 'Slugs are 2–32 characters: lowercase letters, numbers and single dashes, starting with a letter.';
  }
  if (RESERVED_SLUGS.has(slug)) return `“${slug}” is reserved. Try another.`;
  return null;
}

/** Entry slug: the show date plus the title, e.g. "2005-06-11-knitting-factory". */
export function entrySlug(showDate, title) {
  const tail = slugify(title, 50);
  return tail ? `${showDate}-${tail}` : showDate;
}

/** Entry slugs always look like a date, optionally followed by words. */
export function isEntrySlug(s) {
  return /^\d{4}-\d{2}-\d{2}(-[a-z0-9-]+)?$/.test(s);
}

/** Words a short link can't be, because the band's own pages live there. */
const RESERVED_SHORTLINKS = new Set([
  'new', 'drafts', 'settings', 'billmates', 'suggestions', 'bill', 'subscribe', 'feed', 'edit', 'history', 'clap', 'comments', 'delete',
]);

/**
 * Check a per-entry short link ("12-4-26" → bandter.org/<band>/12-4-26).
 * Returns an error message, or null if fine.
 */
export function shortlinkProblem(short) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(short || '') || short.endsWith('-')) {
    return 'Short links are 1–40 characters: lowercase letters, numbers and dashes.';
  }
  if (RESERVED_SHORTLINKS.has(short)) return `“${short}” is one of the blog’s own pages. Try another.`;
  // Long entry addresses own everything that starts with a full date.
  if (/^\d{4}-\d{2}-\d{2}/.test(short)) return 'Short links can’t start with a full date like 2026-12-04. Try 12-4-26.';
  return null;
}

/** The short link an entry gets when the author doesn't pick one: "2026-12-04" → "12-4-26". */
export function defaultShortlink(showDate) {
  const [year, month, day] = showDate.split('-');
  return `${Number(month)}-${Number(day)}-${year.slice(2)}`;
}

/** Fan names: 3–32 chars, lowercase letters, numbers, dash, underscore. */
export function fanNameProblem(name) {
  if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(name || '')) {
    return 'Fan names are 3–32 characters: lowercase letters, numbers, dashes and underscores.';
  }
  return null;
}

const ADJECTIVES = [
  'crunchy', 'feedback', 'encore', 'reverb', 'fuzzy', 'lofi', 'unplugged', 'sold-out',
  'backstage', 'four-track', 'detuned', 'bootleg', 'opening', 'heckling', 'front-row',
  'matinee', 'all-ages', 'b-side', 'drop-d', 'overdriven',
];
const NOUNS = [
  'roadie', 'heckler', 'taper', 'merch-kid', 'soundguy', 'superfan', 'groupie', 'drummer',
  'tambourine', 'setlist', 'earplug', 'stagediver', 'bassist', 'doorperson', 'zinester',
  'capo', 'monitor', 'kazoo', 'cowbell', 'pedalboard',
];

/** A starter fan name like "crunchy-roadie-482". The fan can change it later. */
export function randomFanName(random = Math.random) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  return `${pick(ADJECTIVES)}-${pick(NOUNS)}-${100 + Math.floor(random() * 900)}`;
}
