// Shared helpers for the end-to-end tests. Requests go straight into the
// app's fetch handler; no HTTP port is opened.

import assert from 'node:assert/strict';

import { handle } from '../../src/app.js';
import { auth } from '../../src/firebase.js';
import { siteHost } from '../../src/config.js';

export const HOSTS = Object.fromEntries(['main', 'login', 'admin', 'bestof'].map((site) => [site, siteHost(site)]));

/** Create (or reuse) a user in the Auth emulator and return its bandter session cookie. */
export async function signIn(email) {
  const user = await auth.getUserByEmail(email).catch(() => auth.createUser({ email, emailVerified: true }));
  const res = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: await auth.createCustomToken(user.uid), returnSecureToken: true }) },
  );
  const { idToken } = await res.json();
  const session = await request('login', '/session', { method: 'POST', json: { idToken } });
  assert.equal(session.status, 200);
  return session.headers.get('set-cookie').split(';')[0];
}

/**
 * Make a request to one of the four sites. `form` posts a form, `json` posts
 * JSON, `multipart` posts a FormData (for file uploads).
 */
export function request(site, path, { method = 'GET', cookie, form, json, multipart, origin = `http://${HOSTS[site]}` } = {}) {
  const headers = { host: HOSTS[site] };
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET' && origin) headers.origin = origin;
  let body;
  if (form) {
    body = new URLSearchParams(form).toString();
    headers['content-type'] = 'application/x-www-form-urlencoded';
  } else if (json) {
    body = JSON.stringify(json);
    headers['content-type'] = 'application/json';
  } else if (multipart) {
    body = multipart; // fetch sets the multipart content-type and boundary itself
  }
  return handle(new Request(`http://${HOSTS[site]}${path}`, { method, headers, body, redirect: 'manual' }));
}

/** The fan name a signed-in session goes by. */
export async function fanNameOf(cookie) {
  return (await (await request('main', '/me', { cookie })).text()).match(/\/fan\/([a-z0-9_-]+)/)[1];
}

/**
 * The "who last signed in on this browser" cookie for a session: what a
 * browser would still be holding after that fan signs out.
 */
export async function seenCookieOf(sessionCookie) {
  const res = await request('main', '/bands', { cookie: sessionCookie });
  return res.headers.getSetCookie().find((cookie) => cookie.startsWith('bandter_seen=')).split(';')[0];
}
