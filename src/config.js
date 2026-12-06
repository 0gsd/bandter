// All runtime configuration comes from environment variables (see .env.example).

const env = process.env;

export const config = {
  port: Number(env.PORT || 8080),

  /** Apex host, e.g. "bandter.org" (or "localhost:8080" in dev). */
  baseDomain: (env.BASE_DOMAIN || 'localhost:8080').toLowerCase(),

  /** Domain attribute for the session cookie, so one sign-in covers every sub-site. */
  cookieDomain: env.COOKIE_DOMAIN || '',

  /** Dev only: serve over http and drop the Secure cookie flag. */
  insecure: env.INSECURE_COOKIES === '1',

  projectId: env.GOOGLE_CLOUD_PROJECT || '',

  /** Google account e-mails allowed into the admin site. */
  adminEmails: (env.ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),

  /** Public Firebase web config, handed to the sign-in page. */
  firebaseWeb: {
    apiKey: env.FIREBASE_API_KEY || '',
    authDomain: env.FIREBASE_AUTH_DOMAIN || '',
    projectId: env.GOOGLE_CLOUD_PROJECT || '',
  },

  /**
   * Signs the "who last signed in on this browser" cookie (see src/auth.js).
   * Without it that cookie isn't used, and TAFLOC only applies while signed in.
   */
  cookieSecret: env.COOKIE_SECRET || '',

  /** Private Cloud Storage bucket for uploads (fliers, banners, album covers). Empty turns them off. */
  flierBucket: env.FLIER_BUCKET || '',

  /** Set when running against the Firebase Auth emulator. */
  authEmulatorHost: env.FIREBASE_AUTH_EMULATOR_HOST || '',
};

/** The four sites this one server answers for, keyed by sub-domain label. */
export const SITES = /** @type {const} */ (['main', 'admin', 'login', 'bestof']);

/** @typedef {typeof SITES[number]} Site */

/** Host name for a site: the apex for "main", "<site>.<apex>" otherwise. */
export function siteHost(site) {
  return site === 'main' ? config.baseDomain : `${site}.${config.baseDomain}`;
}

/** Absolute URL on one of our sites. */
export function siteUrl(site, path = '/') {
  const scheme = config.insecure ? 'http' : 'https';
  return `${scheme}://${siteHost(site)}${path}`;
}

/**
 * Which site does a Host header belong to? Returns null for hosts we don't
 * serve; "www" for the www alias (the caller redirects it to the apex).
 * @returns {Site | 'www' | null}
 */
export function siteFromHost(host) {
  const h = (host || '').toLowerCase();
  if (h === config.baseDomain) return 'main';
  if (h === `www.${config.baseDomain}`) return 'www';
  for (const site of SITES) {
    if (site !== 'main' && h === siteHost(site)) return site;
  }
  return null;
}

/**
 * Only ever redirect back to our own sites after sign-in / sign-out.
 * Anything else falls back to the front page.
 */
export function safeNext(next) {
  const fallback = siteUrl('main', '/');
  if (!next || typeof next !== 'string') return fallback;
  try {
    const url = new URL(next);
    const okScheme = url.protocol === (config.insecure ? 'http:' : 'https:');
    return okScheme && siteFromHost(url.host) && siteFromHost(url.host) !== 'www' ? url.href : fallback;
  } catch {
    return fallback;
  }
}
