// Page skeleton and small pieces shared by every site's views.
//
// Views are plain functions that return HTML built with Hono's `html` tag,
// which escapes every interpolated value. Use `raw()` only for HTML we made
// ourselves (rendered, sanitized Markdown).
//
// The markup follows the contract in design/README.md; the look lives
// entirely in public/css/bandter.css.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { html, raw } from 'hono/html';
import { config, siteUrl } from '../config.js';
import { loginUrl } from '../auth.js';
import { bannerUrl } from '../data/banners.js';

export { html, raw };

/**
 * URL of a file in public/, with a fingerprint of its contents on the end so
 * browsers pick up a new stylesheet or script as soon as it is deployed
 * (static files are otherwise cached for an hour).
 */
const fingerprints = new Map();
export function asset(path) {
  // In local dev the file may change under a running server, so look every time.
  if (config.insecure || !fingerprints.has(path)) {
    let version = '0';
    try {
      version = createHash('sha1').update(readFileSync(`./public/${path}`)).digest('hex').slice(0, 10);
    } catch {
      // Missing file: link to it anyway and let the 404 speak for itself.
    }
    fingerprints.set(path, `/static/${path}?v=${version}`);
  }
  return fingerprints.get(path);
}

/** Address of the page being rendered, on its own site (for "come back here" links). */
export function hereUrl(c) {
  const url = new URL(c.req.url);
  return siteUrl(c.get('site'), url.pathname + url.search);
}

/** A stable 0–359 hue from any string, so each band and fan gets its own tint. */
export function hueOf(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 17 + ch.charCodeAt(0)) % 360;
  return h;
}

/** "3 claps", "1 comment" */
export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/* ---------- small components ---------- */

/** The letter-in-a-square stand-in for a profile picture. */
export function avatar(name, { small = false } = {}) {
  const letter = (String(name).match(/[a-z0-9]/i)?.[0] || '?').toUpperCase();
  return html`<span class="avatar${small ? ' avatar--sm' : ''}" style="--hue: ${hueOf(name)}" aria-hidden="true">${letter}</span>`;
}

/** A mechanical counter. Screen readers get the plain number. */
export function odometer(n, digits = 5) {
  const text = String(Math.max(0, n)).padStart(digits, '0');
  return html`<span class="odometer" aria-hidden="true">${[...text].map((d) => html`<i>${d}</i>`)}</span><span class="visually-hidden">${n.toLocaleString('en-US')}</span>`;
}

/** A sidebar/content box with a title bar. `kind` adds a modifier: cta, admin, details. */
export function box(title, body, kind = '') {
  return html`
    <section class="box${kind ? ` box--${kind}` : ''}">
      <h2 class="box__head">${title}</h2>
      <div class="box__body">${body}</div>
    </section>`;
}

/** Breadcrumb strip under the banner. `items` is [{ label, href? }]; the last is the current page. */
export function crumbs(items, { band = false } = {}) {
  return html`
    <nav class="strip${band ? ' strip--band' : ''} crumbs" aria-label="You are here">
      <ul>
        ${items.map((item, i) =>
          i === items.length - 1 || !item.href
            ? html`<li><span aria-current="page">${item.label}</span></li>`
            : html`<li><a href="${item.href}">${item.label}</a></li>`,
        )}
      </ul>
    </nav>`;
}

/**
 * Attributes that put an owner's own picture on a banner, if they have one:
 * the extra classes and the --banner-image custom property (see design/README.md).
 */
function customBanner(kind, owner, banner) {
  const url = bannerUrl(kind, owner, banner);
  if (!url) return { classes: '', style: '' };
  return {
    classes: ` banner--custom${banner.glitch ? ' banner--glitched' : ''}`,
    style: raw(` style="--banner-image: url('${url}')"`), // url is built from a slug/uid and a random id: nothing to escape
  };
}

/** The banner at the top of a band's pages: its bandner if it has one, the tinted default if not. */
export function bandBanner(band) {
  const custom = customBanner('band', band.slug, band.banner);
  return html`
    <header class="banner banner--band${custom.classes}"${custom.style}>
      <p class="banner__kicker"><a href="/${band.slug}/">bandter.org/${band.slug}/</a></p>
      <p class="banner__title"><a href="/${band.slug}/" data-text="${band.name}">${band.name}</a></p>
      <p class="banner__tagline">Setlists &amp; stage banter, written down before we forget.</p>
    </header>`;
}

/** The banner at the top of a fan's pages: their fandner if they have one. */
export function fanBanner(fan) {
  const custom = customBanner('fan', fan.uid, fan.banner);
  return html`
    <header class="banner banner--fan${custom.classes}"${custom.style}>
      <p class="banner__kicker"><a href="/fan/${fan.fanName}">bandter.org/fan/${fan.fanName}</a></p>
      <p class="banner__title"><a href="/fan/${fan.fanName}" data-text="${fan.fanName}">${fan.fanName}</a></p>
      <p class="banner__tagline">superfan</p>
    </header>`;
}

/** Breadcrumbs for a band page: bandter.org/ › slug/ › …rest */
export const bandCrumbs = (band, ...rest) =>
  crumbs(
    [{ label: 'bandter.org/', href: '/' }, { label: `${band.slug}/`, href: `/${band.slug}/` }, ...rest],
    { band: true },
  );

/* ---------- page chrome ---------- */

function navstrip(c) {
  const user = c.get('user');
  const site = c.get('site');
  const main = (path) => siteUrl('main', path);
  return html`
    <div class="navstrip">
      <a class="navstrip__logo" href="${main('/')}"><img src="/static/img/bandter-logo.svg" alt="bandter" width="128" height="32"></a>
      ${site === 'main' ? '' : html`<span class="navstrip__site">${site === 'bestof' ? 'best of' : site}</span>`}
      <ul class="navstrip__links">
        <li><a href="${main('/bands')}">all bands</a></li>
        <li><a href="${siteUrl('bestof', '/')}">best of</a></li>
        <li><a href="${main('/next')}" title="A random band">next blog &raquo;</a></li>
      </ul>
      <ul class="navstrip__user">
        ${user
          ? html`
              <li>hi, <a href="${main(`/fan/${user.fanName}`)}">${user.fanName}</a></li>
              <li><a href="${main('/me/feed')}">your feed</a></li>
              <li><a href="${main('/me')}">your stuff</a></li>
              ${user.isAdmin ? html`<li><a href="${siteUrl('admin', '/')}">admin</a></li>` : ''}
              <li>
                <form class="inline-form" method="post" action="${siteUrl('login', '/logout')}">
                  <input type="hidden" name="next" value="${hereUrl(c)}">
                  <button class="linkbtn" type="submit">sign out</button>
                </form>
              </li>`
          : html`<li><a href="${loginUrl(c)}">sign in</a></li>`}
      </ul>
    </div>`;
}

/** The big banner on bandter's own pages (front page, directory, forms). */
export function siteBanner() {
  return html`
    <header class="banner banner--site">
      <p class="banner__logo"><a href="${siteUrl('main', '/')}"><img src="/static/img/bandter-logo.svg" alt="bandter" width="440" height="110"></a></p>
      <p class="banner__tagline">A tree of blogs. Bands write down <b>what they played</b> and <b>what they said</b>, one show at a time. You clap. The amp goes to 11.</p>
    </header>`;
}

/** The tab strip under the site banner. `current` is 'home' | 'bands' | 'bestof' | 'register' | ''. */
export function siteTabs(current = '') {
  const tab = (key, href, label, cls = '') =>
    html`<li${cls ? raw(` class="${cls}"`) : ''}><a href="${href}"${key === current ? raw(' aria-current="page"') : ''}>${label}</a></li>`;
  return html`
    <nav class="strip tabs" aria-label="Site">
      <ul>
        ${tab('home', siteUrl('main', '/'), 'Home')}
        ${tab('bands', siteUrl('main', '/bands'), 'All bands')}
        ${tab('bestof', siteUrl('bestof', '/'), 'Best of')}
        ${tab('register', siteUrl('main', '/register'), 'Register your band', 'tabs__cta')}
      </ul>
    </nav>`;
}

function footer() {
  const main = (path) => siteUrl('main', path);
  const badge = (file, alt) => html`<img src="/static/img/88x31/${file}.png" width="88" height="31" alt="${alt}">`;
  return html`
    <footer class="footer">
      <p class="linkfarm"><b>Related searches:</b>
        <a href="${main('/bands')}">Free Setlists</a>
        <a href="${siteUrl('bestof', '/')}">Top Rated Banter</a>
        <a href="${main('/register')}">Register Band Online</a>
        <a href="${main('/next')}">Random Blog</a>
        <a href="${siteUrl('login', '/')}">Sign In Free</a>
        <a href="https://github.com/0gsd/bandter">View Source</a>
      </p>
      <p class="badges">
        ${badge('bandter-now', 'bandter now!')}
        ${badge('clap-enabled', 'Clap enabled')}
        ${badge('best-viewed-at-11', 'Best viewed at eleven')}
        ${badge('valid-banter', 'Valid banter 1.0')}
        ${badge('made-with-setlists', 'Made with setlists')}
        ${badge('tree-of-blogs', 'Tree of blogs')}
      </p>
      <p class="footer__legal">bandter.org &mdash; a tree of blogs. Not affiliated with any social network you are thinking of. Entries belong to the bands who wrote them.</p>
    </footer>`;
}

/**
 * The full page.
 * @param {object} page
 * @param {string} page.title        goes in <title>
 * @param {unknown} page.main        main column
 * @param {unknown} [page.side]      sidebar; leave out for a full-width page
 * @param {unknown} [page.banner]    banner markup (defaults to the site banner)
 * @param {unknown} [page.strip]     tabs or breadcrumbs under the banner
 * @param {string} [page.pageClass]  extra class on <body>, e.g. "page-entry"
 * @param {number} [page.hue]        per-band accent hue (see hueOf)
 * @param {unknown} [page.head]      extra <head> markup (feeds, etc.)
 * @param {unknown} [page.scripts]   extra <script> tags for the end of <body>
 */
export function layout(c, { title, main, side, banner, strip, pageClass = '', hue, head = '', scripts = '' }) {
  const site = c.get('site');
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="${asset('css/bandter.css')}">
<link rel="icon" type="image/svg+xml" href="/static/img/bandter-favicon.svg">
<link rel="alternate icon" type="image/png" href="/static/img/bandter-favicon.png">
${head}
</head>
<body class="site-${site} ${pageClass}">
<a class="skip-link" href="#content">Skip to content</a>
${navstrip(c)}

<div class="wrap"${hue === undefined ? '' : raw(` style="--band-hue: ${Number(hue)}"`)}>
  ${banner ?? siteBanner()}
  ${strip ?? ''}

  <div class="cols${side ? '' : ' cols--full'}">
    <main id="content" class="col-main">
      ${main}
    </main>
    ${side ? html`<aside class="col-side">${side}</aside>` : ''}
  </div>

  ${footer()}
</div>

<script src="${asset('js/glitch.js')}" defer></script>
${scripts}
</body>
</html>`;
}

/* ---------- errors ---------- */

// [big code, title, text]
const ERRORS = {
  403: ['403', 'This page is not for you.', 'You are signed in, but this bit belongs to somebody else. Band pages can only be edited by the band.'],
  404: ['404', 'This page was lost in compression.', 'The band you are looking for may have moved, broken up, changed its name twice, or never existed. It happens to the best of them.'],
  410: ['off', 'This blog is offline.', 'This band’s blog has been suspended. Nothing has been deleted; it just is not on stage right now.'],
  500: ['500', 'We blew a fuse.', 'Something broke on our side. It is not you, and your claps are safe. Try again in a minute.'],
};
const STATUS_TEXT = { 403: 'Forbidden', 404: 'Not Found', 410: 'Gone', 500: 'Internal Server Error' };

/** Error and "nothing here" pages. `kind: 'pending'` is a band waiting for approval. */
export function errorPage(c, { status = 404, kind, slug } = {}) {
  const pending = kind === 'pending';
  const [code, title, text] = pending
    ? ['soon', 'This band is pending approval.', '']
    : ERRORS[status] || ERRORS[500];
  const path = new URL(c.req.url).pathname;
  return layout(c, {
    title: `${title.replace(/\.$/, '')} — bandter.org`,
    pageClass: 'page-error',
    strip: siteTabs(),
    main: html`
      <div class="errorpage">
        <p class="errorpage__code" data-text="${code}" data-glitch>${code}</p>
        <h1 class="errorpage__title">${title}</h1>
        <p class="errorpage__text">${pending
          ? html`<code>bandter.org/${slug}/</code> has been requested and a human is having a look. Nothing to see yet. Check back after soundcheck.`
          : text}</p>
        <p class="errorpage__tech">${pending
          ? html`status: <span class="status status--pending">pending</span>`
          : html`${c.req.method} ${path} &rarr; ${status} ${STATUS_TEXT[status] || ''}`}</p>
        <p><a class="btn btn--primary" href="${siteUrl('main', '/')}">Back to the tree</a> <a class="btn" href="${siteUrl('main', '/bands')}">All bands</a></p>
      </div>`,
  });
}
