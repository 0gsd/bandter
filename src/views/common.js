// Page skeleton and small pieces shared by every site's views.
//
// Views are plain functions that return HTML built with Hono's `html` tag,
// which escapes every interpolated value. Use `raw()` only for HTML we made
// ourselves (rendered, sanitized Markdown).

import { html, raw } from 'hono/html';
import { siteUrl } from '../config.js';
import { loginUrl } from '../auth.js';

export { html, raw };

/** Address of the page being rendered, on its own site (for "come back here" links). */
export function hereUrl(c) {
  const url = new URL(c.req.url);
  return siteUrl(c.get('site'), url.pathname + url.search);
}

/** A stable 0–359 hue from a band slug, so every blog gets its own tint. */
export function bandHue(slug) {
  let h = 0;
  for (const ch of String(slug)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

const SITE_TAGLINES = {
  main: 'a tree of blogs for setlists & stage banter',
  login: 'you are being redirected',
  admin: 'control panel',
  bestof: 'the top 1% of bandter, by claps',
};

function nav(c) {
  const user = c.get('user');
  const site = c.get('site');
  const link = (toSite, path, label) =>
    html`<a href="${siteUrl(toSite, path)}"${toSite === site && path === '/' ? raw(' aria-current="true"') : ''}>${label}</a>`;
  return html`
    <nav class="navbar" aria-label="bandter">
      <div class="navbar-links">
        ${link('main', '/', 'home')}
        ${link('main', '/bands', 'bands')}
        ${link('bestof', '/', 'best of')}
        ${link('main', '/register', 'register your band')}
        ${user?.isAdmin ? link('admin', '/', 'admin') : ''}
      </div>
      <div class="navbar-user">
        ${user
          ? html`<span class="navbar-hello">hi, <a href="${siteUrl('main', '/me')}">${user.fanName}</a></span>
              <form method="post" action="${siteUrl('login', '/logout')}" class="inline-form">
                <input type="hidden" name="next" value="${hereUrl(c)}">
                <button type="submit" class="linkish">sign out</button>
              </form>`
          : html`<a href="${loginUrl(c)}">sign in</a>`}
      </div>
    </nav>`;
}

/**
 * The full page.
 * @param {object} page
 * @param {string} page.title        goes in <title> (the site name is appended)
 * @param {unknown} page.content     the page body
 * @param {string} [page.pageClass]  extra class on <body>, e.g. "page-entry"
 * @param {number} [page.hue]        per-band accent hue (see bandHue)
 * @param {unknown} [page.head]      extra <head> markup (feeds, etc.)
 * @param {unknown} [page.scripts]   extra <script> tags for the end of <body>
 */
export function layout(c, { title, content, pageClass = '', hue, head = '', scripts = '' }) {
  const site = c.get('site');
  return html`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · bandter</title>
  <link rel="stylesheet" href="/static/css/bandter.css">
  <link rel="icon" type="image/svg+xml" href="/static/img/bandter-favicon.svg">
  <link rel="alternate icon" type="image/png" href="/static/img/bandter-favicon.png">
  ${head}
</head>
<body class="site-${site} ${pageClass}"${hue === undefined ? '' : raw(` style="--band-hue: ${Number(hue)}"`)}>
  ${nav(c)}
  <header class="masthead">
    <a class="masthead-logo" href="${siteUrl(site, '/')}">
      <img src="/static/img/bandter-logo.svg" alt="bandter.org" width="288" height="72">
      ${site === 'main' ? '' : html`<span class="masthead-site">${site}</span>`}
    </a>
    <p class="masthead-tagline">${SITE_TAGLINES[site]}</p>
  </header>
  <main class="page">
    ${content}
  </main>
  <footer class="footer">
    <p>
      <a href="${siteUrl('main', '/')}">bandter.org</a> ·
      <a href="${siteUrl('main', '/bands')}">all bands</a> ·
      <a href="${siteUrl('bestof', '/')}">best of</a> ·
      <a href="${siteUrl('main', '/register')}">register your band</a> ·
      <a href="https://github.com/0gsd/bandter">source</a>
    </p>
  </footer>
  <script src="/static/js/glitch.js" defer></script>
  ${scripts}
</body>
</html>`;
}

const ERRORS = {
  403: ['403 — not for you', 'You’re signed in, but this page belongs to somebody else.'],
  404: ['404 — no such page', 'Nothing lives at this address. It may have moved, or never existed.'],
  410: ['This blog is offline', 'This band’s blog has been suspended.'],
  500: ['500 — feedback loop', 'Something broke on our end. Try again in a moment.'],
};

/** Error and "nothing here" pages. `kind` picks a special message. */
export function errorPage(c, { status = 404, kind, slug } = {}) {
  let [title, message] = ERRORS[status] || ERRORS[500];
  if (kind === 'pending') {
    title = 'Pending approval';
    message = `bandter.org/${slug}/ has been requested and is waiting for approval. Check back soon.`;
  }
  return layout(c, {
    title,
    pageClass: 'page-error',
    content: html`
      <section class="box error-box">
        <h1>${title}</h1>
        <p>${message}</p>
        <p><a href="${siteUrl('main', '/')}">← back to bandter.org</a></p>
      </section>`,
  });
}

/* ---------- form helpers ---------- */

/**
 * A labelled form field.
 * @param {object} f
 * @param {string} f.name
 * @param {string} f.label
 * @param {'text'|'date'|'url'|'number'|'textarea'} [f.type]
 * @param {unknown} [f.value]
 * @param {string} [f.error]
 * @param {string} [f.hint]
 * @param {boolean} [f.required]
 * @param {Record<string, string|number|boolean>} [f.attrs]  extra attributes for the control
 */
export function field({ name, label, type = 'text', value = '', error, hint, required = false, attrs = {} }) {
  const id = `f-${name}`;
  const extra = Object.entries(attrs)
    .filter(([, v]) => v !== false && v !== undefined && v !== null)
    .map(([k, v]) => (v === true ? html` ${k}` : html` ${k}="${v}"`));
  const shown = Array.isArray(value) ? value.join('\n') : value ?? '';
  const control =
    type === 'textarea'
      ? html`<textarea id="${id}" name="${name}"${required ? raw(' required') : ''}${extra}>${shown}</textarea>`
      : html`<input id="${id}" name="${name}" type="${type}" value="${shown}"${required ? raw(' required') : ''}${extra}>`;
  return html`
    <div class="field${error ? ' field-error' : ''}">
      <label for="${id}">${label}${required ? html` <span class="req" title="required">*</span>` : ''}</label>
      ${control}
      ${hint ? html`<p class="hint">${hint}</p>` : ''}
      ${error ? html`<p class="error" role="alert">${error}</p>` : ''}
    </div>`;
}

/** "3 claps", "1 comment" */
export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}
