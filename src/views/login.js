// login.bandter.org — the sign-in page. The actual Google sign-in runs in the
// browser (public/js/login.js); this page hands it the Firebase config.

import { config } from '../config.js';
import { html, raw, layout } from './common.js';

/** JSON for a <script type="application/json"> block, safe against "</script>". */
const jsonBlock = (data) => raw(JSON.stringify(data).replace(/</g, '\\u003c'));

export function loginPage(c, { next }) {
  const user = c.get('user');
  const clientConfig = {
    firebase: config.firebaseWeb,
    emulator: config.authEmulatorHost ? `http://${config.authEmulatorHost}` : null,
    next,
  };
  const nextHost = new URL(next).host;

  const content = user
    ? html`
        <section class="box login-box">
          <h1>You’re signed in</h1>
          <p>Signed in as the superfan <strong>${user.fanName}</strong>.</p>
          <p><a class="button" href="${next}">Continue to ${nextHost} →</a></p>
          <form method="post" action="/logout">
            <input type="hidden" name="next" value="${next}">
            <button type="submit" class="linkish">Sign out</button>
          </form>
        </section>`
    : html`
        <section class="box login-box">
          <h1>Sign in to bandter</h1>
          <p>
            One sign-in for everything: clapping, commenting, and running your band’s blog.
            We use your Google account only to know it’s you. Your e-mail is never shown.
          </p>
          <p><button type="button" class="button button-google" data-google-signin disabled>Sign in with Google</button></p>
          <p class="login-status" data-login-status role="status" aria-live="polite"></p>
          <noscript><p class="error">Signing in needs JavaScript (it’s the only page here that does).</p></noscript>
          ${clientConfig.emulator
            ? html`<div class="dev-signin">
                <p class="hint">Local emulator shortcuts (after <code>npm run seed</code>):</p>
                ${['admin@example.test', 'band@example.test', 'fan@example.test'].map(
                  (email) => html`<button type="button" class="button button-alt" data-dev-signin="${email}">${email}</button> `,
                )}
              </div>`
            : ''}
          <p class="redirect-note">After signing in you will be redirected back to <strong>${nextHost}</strong>.</p>
        </section>`;

  return layout(c, {
    title: 'Sign in',
    pageClass: 'page-login',
    content,
    scripts: user
      ? ''
      : html`<script type="application/json" id="login-config">${jsonBlock(clientConfig)}</script>
          <script type="module" src="/static/js/login.js"></script>`,
  });
}
