// Sign-in state. Google sign-in happens in the browser on the login site
// (Firebase Auth); the browser then hands us an ID token, which we swap for a
// long-lived session cookie scoped to the whole domain. Every site reads that
// one cookie, so signing in once covers bandter.org and all its sub-sites.

import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { auth } from './firebase.js';
import { config, siteFromHost, siteUrl } from './config.js';
import { ensureUser } from './data/users.js';

const SESSION_COOKIE = 'bandter_session';
const SESSION_DAYS = 14;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const cookieOptions = () => ({
  path: '/',
  httpOnly: true,
  secure: !config.insecure,
  sameSite: 'Lax',
  ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
});

/**
 * @typedef {object} User
 * @property {string} uid
 * @property {string} email          lower-cased; never shown publicly
 * @property {boolean} emailVerified
 * @property {string} fanName
 * @property {boolean} isAdmin       may use the admin site
 */

/** Middleware: sets c.var.user to the signed-in User, or null. */
export async function loadUser(c, next) {
  c.set('user', null);
  const cookie = getCookie(c, SESSION_COOKIE);
  if (cookie) {
    try {
      const claims = await auth.verifySessionCookie(cookie);
      c.set('user', await userFromClaims(claims));
    } catch {
      // Expired or tampered cookie: treat as signed out.
    }
  }
  await next();
}

async function userFromClaims(claims) {
  const email = String(claims.email || '').toLowerCase();
  const emailVerified = claims.email_verified === true;
  const record = await ensureUser({ uid: claims.uid, email });
  return {
    uid: claims.uid,
    email,
    emailVerified,
    fanName: record.fanName,
    isAdmin: emailVerified && config.adminEmails.includes(email),
  };
}

/**
 * Middleware: reject state-changing requests that didn't come from one of our
 * own pages. Together with the SameSite=Lax cookie this is our CSRF defence.
 */
export async function ownOriginOnly(c, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    let ok = false;
    try {
      const site = siteFromHost(new URL(c.req.header('origin') || '').host);
      ok = Boolean(site) && site !== 'www';
    } catch {
      ok = false;
    }
    if (!ok) return c.text('Request did not come from bandter.', 403);
  }
  await next();
}

/** Where to send someone to sign in, returning to the page they were on. */
export function loginUrl(c) {
  const here = new URL(c.req.url);
  const back = siteUrl(c.get('site'), here.pathname + here.search);
  return siteUrl('login', `/?next=${encodeURIComponent(back)}`);
}

/** Route guard: the signed-in user, or a redirect Response to the login site. */
export function requireUser(c) {
  return c.get('user') || c.redirect(loginUrl(c));
}

/** Swap a fresh Firebase ID token for a session cookie. Throws if the token is bad. */
export async function startSession(c, idToken) {
  const claims = await auth.verifyIdToken(idToken);
  // Only accept tokens from a sign-in that just happened.
  if (Date.now() / 1000 - claims.auth_time > 5 * 60) throw new Error('Stale sign-in');
  const cookie = await auth.createSessionCookie(idToken, { expiresIn: SESSION_MS });
  setCookie(c, SESSION_COOKIE, cookie, { ...cookieOptions(), maxAge: SESSION_MS / 1000 });
  return userFromClaims(claims);
}

export function endSession(c) {
  deleteCookie(c, SESSION_COOKIE, cookieOptions());
}
