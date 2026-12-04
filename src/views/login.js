// login.bandter.org — the sign-in "gateway". The actual Google sign-in runs in
// the browser (public/js/login.js); this page hands it the Firebase config.
// It has its own bare skeleton rather than the usual site chrome.

import { config, siteUrl } from '../config.js';
import { html, raw, asset } from './common.js';

/** JSON for a <script type="application/json"> block, safe against "</script>". */
const jsonBlock = (data) => raw(JSON.stringify(data).replace(/</g, '\\u003c'));

const DEV_ACCOUNTS = ['admin@example.test', 'band@example.test', 'fan@example.test'];

/**
 * @param {object} page
 * @param {string} page.next      where to go after signing in (already validated)
 * @param {boolean} page.bounce   the visitor was sent here by another page, so send them straight back
 */
export function loginPage(c, { next, bounce }) {
  const user = c.get('user');
  const main = (path) => siteUrl('main', path);
  const destination = next.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const clientConfig = {
    firebase: config.firebaseWeb,
    emulator: config.authEmulatorHost ? `http://${config.authEmulatorHost}` : null,
    next,
  };

  const panel = user
    ? html`
        <div class="gateway__box">
          <h1>Welcome back, ${user.fanName}!</h1>
          <p>${bounce ? 'You are now being redirected to:' : 'You are signed in. Carry on to:'}</p>
          <p><span class="gateway__dest">${destination}</span></p>
          <div class="progress" aria-hidden="true"><span></span></div>
          <p class="gateway__small">${bounce ? 'If your browser does not redirect you within 5 seconds, ' : ''}<a href="${next}">click here</a>.</p>
          <form method="post" action="/logout">
            <input type="hidden" name="next" value="${main('/')}">
            <p class="gateway__small">Not ${user.fanName}? <button class="linkbtn" type="submit">Sign out</button></p>
          </form>
        </div>`
    : html`
        <div class="gateway__box">
          <h1 data-login-title>You are being redirected&hellip;</h1>
          <p>To clap, comment or write for your band, bandter needs to know which superfan you are.<br>You will go back to:</p>
          <p><span class="gateway__dest">${destination}</span></p>
          <p class="notice notice--err" style="text-align:left" data-login-error hidden>Google did not sign you in (you may have pressed Cancel). Nothing was saved.</p>
          <p><button class="btn btn--google" type="button" data-google-signin disabled>Sign in with Google</button></p>
          <div class="progress" aria-hidden="true"><span></span></div>
          <p class="gateway__small" data-login-status role="status" aria-live="polite">We only keep your e-mail address, to know it is you. It is never shown. You get a fan name after.</p>
          <noscript><p class="notice notice--err">Signing in needs JavaScript. It is the only page here that does.</p></noscript>
          ${clientConfig.emulator
            ? html`<p class="gateway__small">Local emulator accounts (after <code>npm run seed</code>):<br>
                ${DEV_ACCOUNTS.map((email) => html`<button class="btn btn--small" type="button" data-dev-signin="${email}">${email}</button> `)}</p>`
            : ''}
        </div>`;

  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in — bandter.org</title>
<meta name="robots" content="noindex">
${user && bounce ? html`<meta http-equiv="refresh" content="2;url=${next}">` : ''}
<link rel="stylesheet" href="${asset('css/bandter.css')}">
<link rel="icon" type="image/svg+xml" href="/static/img/bandter-favicon.svg">
<link rel="alternate icon" type="image/png" href="/static/img/bandter-favicon.png">
</head>
<body class="site-login page-login">
<main id="content" class="gateway">
  <p class="gateway__brand"><a href="${main('/')}"><img src="/static/img/bandter-logo.svg" alt="bandter" width="320" height="80"></a><span class="gateway__site">login</span></p>
  <p class="gateway__slogan">The #1 Source for Signing In to bandter on the Web!</p>

  ${panel}

  <p class="linkfarm"><b>Related searches:</b>
    <a href="${main('/bands')}">Free Setlists</a>
    <a href="${siteUrl('bestof', '/')}">Top Rated Banter</a>
    <a href="${main('/register')}">Register Band Online</a>
    <a href="${main('/next')}">Random Blog</a>
    <a href="${main('/')}">Back to bandter.org</a>
  </p>
  <p class="gateway__legal">login.bandter.org is the real sign-in page for bandter.org, even though it looks like this.<br>Not affiliated with any social network you are thinking of.</p>
</main>

<script src="${asset('js/glitch.js')}" defer></script>
${user
  ? ''
  : html`<script type="application/json" id="login-config">${jsonBlock(clientConfig)}</script>
<script type="module" src="${asset('js/login.js')}"></script>`}
</body>
</html>`;
}
