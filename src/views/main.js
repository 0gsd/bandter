// Pages of the main site (bandter.org). Markup follows design/README.md.

import { siteUrl } from '../config.js';
import { loginUrl } from '../auth.js';
import { longDate, shortDate, stamp, iso } from '../lib/dates.js';
import { renderBanter, excerpt, parseSetlist } from '../lib/markdown.js';
import { LIMITS } from '../lib/validate.js';
import { musicSourceName } from '../lib/albums.js';
import { fliersEnabled, flierUrls, FLIER_ACCEPT, FLIER_FORMATS } from '../data/fliers.js';
import {
  html, raw, layout, siteTabs, box, avatar, odometer, plural, hueOf, bandBanner, bandCrumbs, fanBanner,
} from './common.js';
import { BANNER, BANNER_ACCEPT, BANNER_FORMATS } from '../lib/banner-image.js';
import { bannersEnabled, bannerUrl, BANNER_NAMES } from '../data/banners.js';
import { mateGrid, crowdmateControl, billmatesBox, billmateOfferBox, suggestionCard } from './mates.js';
import { SECTIONS } from '../data/suggestions.js';
import { shelfSection, topListsTeaser } from './albums.js';
import { recordingPlayer, recordingField, recordingWarning, recordingTag } from './recordings.js';

/* ========== shared pieces ========== */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TWO_DAYS = 48 * 60 * 60 * 1000;
const dash = html`<span class="muted">&mdash;</span>`;
const host = (url) => { try { return new URL(url).host; } catch { return url; } };

/** The little tear-off calendar next to an entry. */
function datechip(showDate) {
  const [year, month, day] = showDate.split('-');
  return html`<time class="datechip" datetime="${showDate}" aria-hidden="true"><span class="datechip__mon">${MONTHS[Number(month) - 1]}</span><span class="datechip__day">${Number(day)}</span><span class="datechip__year">${year}</span></time>`;
}

const whereLine = (e) =>
  e.venue || e.city
    ? html`<p class="entry__where">${e.venue ? html`<span class="venue">${e.venue}</span> ` : ''}${e.city ? html`<span class="city">${e.city}</span>` : ''}</p>`
    : '';

const stats = (entry, url) => html`<span class="entry__stats"><a class="stat stat--claps" href="${url}#claps"><b>${entry.clapTotal || 0}</b> ${entry.clapTotal === 1 ? 'clap' : 'claps'}</a> <a class="stat stat--comments" href="${url}#comments"><b>${entry.commentCount || 0}</b> ${entry.commentCount === 1 ? 'comment' : 'comments'}</a></span>`;

/**
 * A list of entry summaries under date headings (blog index, front page).
 * @param {object[]} entries
 * @param {object} [opts]
 * @param {Map<string,string>} [opts.bandNames]  show each entry's band (front page)
 * @param {2|3} [opts.level]                     heading level of the date heads
 * @param {boolean} [opts.canEdit]               show an "edit" link on each entry (band admins)
 */
function entryList(entries, { bandNames, level = 2, canEdit = false } = {}) {
  const dateTag = `h${level}`;
  const titleTag = `h${level + 1}`;
  let lastDate = '';
  return entries.map((entry) => {
    const url = `/${entry.band}/${entry.slug}`;
    const head = entry.showDate === lastDate
      ? ''
      : raw(`<${dateTag} class="datehead"><time datetime="${entry.showDate}">${longDate(entry.showDate)}</time></${dateTag}>`);
    lastDate = entry.showDate;
    const fresh = entry.publishedAt?.toMillis && Date.now() - entry.publishedAt.toMillis() < TWO_DAYS;
    const text = excerpt(entry.body) || (entry.setlist ? `${plural(parseSetlist(entry.setlist).filter((s) => s.type === 'song').length, 'song')} on the setlist.` : '');
    return html`
      ${head}
      <article class="entry"${bandNames ? raw(` style="--band-hue: ${hueOf(entry.band)}"`) : ''}>
        ${datechip(entry.showDate)}
        ${bandNames ? html`<p class="entry__band"><a href="/${entry.band}/">${bandNames.get(entry.band) || entry.band}</a>${fresh ? html` <span class="blinkie">new!</span>` : ''}</p>` : ''}
        ${raw(`<${titleTag} class="entry__title">`)}<a href="${url}">${entry.title}</a>${raw(`</${titleTag}>`)}
        ${whereLine(entry)}
        ${text ? html`<div class="entry__excerpt"><p>${text}</p></div>` : ''}
        <p class="entry__foot">posted ${stamp(entry.publishedAt)}${canEdit ? html` &middot; <a href="${url}/edit">edit this entry</a>` : ''} ${recordingTag(entry)} ${stats(entry, url)}</p>
      </article>`;
  });
}

/** The setlist as a numbered list; break lines ("---", "Encore:") aren't numbered. */
function setlistSheet(text, square = null) {
  const items = parseSetlist(text);
  if (!items.length) return '';
  let n = 0;
  return html`
    <section class="setlist-sheet" aria-labelledby="setlist-h">
      <h2 id="setlist-h">Setlist</h2>
      <ol class="setlist">
        ${items.map((item) =>
          item.type === 'label'
            ? html`<li class="setlist__break">${item.text}</li>`
            : html`<li value="${(n += 1)}">${item.text}</li>`,
        )}
      </ol>
      ${square
        ? html`<p class="setlist-share">
            <a class="btn btn--small" href="${square.url}?download=1" download>Download as a square</a>
            <button class="btn btn--small" type="button" data-share-image="${square.url}" data-share-name="${square.filename}" data-share-title="${square.title}" hidden>Share</button>
            <a class="small" href="${square.url}" target="_blank" rel="noopener">see it</a>
          </p>`
        : ''}
    </section>`;
}

/** Profile-page style details table for a band (sidebar). */
function detailsBox(band) {
  const row = (label, value) => (value ? html`<tr><th scope="row">${label}</th><td>${value}</td></tr>` : '');
  const members = band.memberCount || band.memberNames?.length
    ? html`${band.memberCount || band.memberNames.length}${band.memberNames?.length ? html`<br><span class="small">${band.memberNames.join(', ')}</span>` : ''}`
    : '';
  return box(
    `${band.name}’s Details`,
    html`
      <p style="text-align:center">${avatar(band.name)}</p>
      <table class="details">
        ${row('Band', band.name)}
        ${row('Formed', band.formed)}
        ${row('Locality', band.locality)}
        ${row('Members', members)}
        ${row(musicSourceName(band.bandcampUrl), band.bandcampUrl ? html`<a href="${band.bandcampUrl}" rel="noopener nofollow">${host(band.bandcampUrl)}</a>` : '')}
        ${row('Website', band.websiteUrl ? html`<a href="${band.websiteUrl}" rel="noopener nofollow">${host(band.websiteUrl)}</a>` : '')}
      </table>`,
    'details',
  );
}

function archiveBox(band, years, currentYear) {
  if (!years.length) return '';
  const total = years.reduce((sum, y) => sum + y.count, 0);
  return box(
    'Archive',
    html`
      <ul class="archive">
        <li><a href="/${band.slug}/"${currentYear ? '' : raw(' aria-current="true"')}>All shows</a> <span>${total}</span></li>
        ${years.map((y) => html`<li><a href="/${band.slug}/?year=${y.year}"${y.year === currentYear ? raw(' aria-current="true"') : ''}>${y.year}</a> <span>${y.count}</span></li>`)}
      </ul>`,
  );
}

const extended = (text) => html`<p class="extended">${text}</p>`;

/* ========== forms ========== */

/**
 * A labelled form field.
 * @param {object} f
 * @param {string} f.name
 * @param {string} f.label
 * @param {'text'|'date'|'url'|'number'|'textarea'} [f.type]
 * @param {unknown} [f.value]         arrays are shown one item per line
 * @param {string} [f.error]
 * @param {unknown} [f.hint]
 * @param {boolean} [f.required]
 * @param {boolean} [f.stack]         label above the control (editor layout)
 * @param {string} [f.controlClass]
 * @param {Record<string, string|number|boolean>} [f.attrs]  extra attributes for the control
 * @param {(control: unknown) => unknown} [f.wrap]           wrap the control (slug prefix, etc.)
 */
function field({ name, label, type = 'text', value = '', error, hint, required = false, stack = false, controlClass = '', attrs = {}, wrap }) {
  const id = `f-${name}`;
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  const all = {
    ...attrs,
    ...(controlClass ? { class: controlClass } : {}),
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(error ? { 'aria-invalid': 'true' } : {}),
    ...(required ? { required: true } : {}),
  };
  const extra = Object.entries(all)
    .filter(([, v]) => v !== false && v !== undefined && v !== null)
    .map(([k, v]) => (v === true ? html` ${k}` : html` ${k}="${v}"`));
  const shown = Array.isArray(value) ? value.join('\n') : value ?? '';
  const control =
    type === 'textarea'
      ? html`<textarea id="${id}" name="${name}"${extra}>${shown}</textarea>`
      : html`<input type="${type}" id="${id}" name="${name}" value="${shown}"${extra}>`;
  return html`
    <div class="field${stack ? ' field--stack' : ''}${required ? ' field--required' : ''}">
      <label class="field__label" for="${id}">${label}</label>
      ${wrap ? wrap(control) : control}
      ${error ? html`<p class="field__error" id="${id}-error">${error}</p>` : ''}
      ${hint ? html`<p class="field__hint" id="${id}-hint">${hint}</p>` : ''}
    </div>`;
}

/**
 * The form for a custom banner: a band's "bandner" or a fan's "fandner".
 * Its own form (not part of the settings form) because it uploads a file.
 * @param {object} f
 * @param {'band'|'fan'} f.kind
 * @param {string} f.owner     band slug or user uid
 * @param {object} [f.banner]  the current { id, glitch }, if any
 * @param {string} f.action    where to post
 * @param {string} [f.error]
 */
function bannerForm({ kind, owner, banner, action, error }) {
  if (!bannersEnabled()) return '';
  const name = BANNER_NAMES[kind];
  const current = bannerUrl(kind, owner, banner);
  return html`
    <h2 class="subhead" id="${name}">Your ${name}</h2>
    <p>The banner across the top of ${kind === 'band' ? 'your band’s pages' : 'your profile'}. The best shape is <strong>${BANNER.ratio}</strong> (${BANNER.width}&times;${BANNER.height} pixels is ideal), but any picture works: we crop to the interesting part and blow up small ones.</p>
    ${error ? html`<p class="notice notice--err">${error}</p>` : ''}
    <form class="form" method="post" action="${action}" enctype="multipart/form-data">
      ${current
        ? html`<p class="banner-current${banner.glitch ? ' banner-current--glitched' : ''}"><img src="${current}" width="${BANNER.width}" height="${BANNER.height}" alt="Your current ${name}"></p>`
        : ''}
      <div class="field">
        <label class="field__label" for="f-banner">${current ? 'Replace it' : 'Picture'}</label>
        <input type="file" id="f-banner" name="banner" accept="${BANNER_ACCEPT}">
        <p class="field__hint">${BANNER_FORMATS}, up to 15 MB.</p>
      </div>
      <div class="field">
        <span class="field__label">Glitch</span>
        <p><label><input type="checkbox" name="glitch" value="1"${banner?.glitch ? raw(' checked') : ''}> Glitch it out, like the default banner</label></p>
      </div>
      <p class="form__actions">
        <button class="btn btn--primary" type="submit" name="action" value="save">${current ? `Save ${name}` : `Upload ${name}`}</button>
        ${current ? html`<button class="btn btn--danger" type="submit" name="action" value="remove">Remove it</button>` : ''}
      </p>
    </form>`;
}

/** The band-detail fields shared by registration and band settings. */
function bandFields(values, errors) {
  return html`
    ${field({ name: 'bandcampUrl', label: 'Bandcamp or Subvert URL', value: values.bandcampUrl, error: errors.bandcampUrl, hint: 'Where people can buy your music: yourband.bandcamp.com or your subvert.fm page. It goes on your blog.', attrs: { placeholder: 'https://yourband.bandcamp.com/', maxlength: LIMITS.url, inputmode: 'url' } })}
    ${field({ name: 'websiteUrl', label: 'Website URL', value: values.websiteUrl, error: errors.websiteUrl, attrs: { placeholder: 'https://', maxlength: LIMITS.url, inputmode: 'url' } })}
    ${field({ name: 'formed', label: 'Formation date', value: values.formed, error: errors.formed, hint: 'Roughly is fine. A year, or “summer 1994”.', attrs: { maxlength: LIMITS.formed } })}
    ${field({ name: 'locality', label: 'Current locality', value: values.locality, error: errors.locality, attrs: { placeholder: 'City, State / Country', maxlength: LIMITS.locality } })}
    ${field({ name: 'memberCount', label: 'Number of members', type: 'number', value: values.memberCount, error: errors.memberCount, attrs: { min: 1, max: 999, inputmode: 'numeric' } })}
    ${field({ name: 'memberNames', label: 'Member names', type: 'textarea', value: values.memberNames, error: errors.memberNames, hint: 'One per line.', attrs: { rows: 4 } })}
    ${field({ name: 'adminEmails', label: 'Additional band-admin e-mail addresses', type: 'textarea', value: values.adminEmails, error: errors.adminEmails, hint: 'One per line. These people can also write and edit entries once they sign in with that Google account. Never shown publicly.', attrs: { rows: 3 } })}`;
}

/* ========== front page and directory ========== */

export function homePage(c, { bands, recent, leaves, best, topBands, stats: totals, yours }) {
  const user = c.get('user');
  const names = new Map(bands.map((b) => [b.slug, b.name]));
  const TREE_LIMIT = 24;
  const shown = bands.slice(0, TREE_LIMIT);

  const tree = html`
    <ul class="tree">
      <li class="tree__root"><a href="/">bandter.org/</a>
        <ul>
          ${shown.map((b) => {
            const own = leaves.get(b.slug) || [];
            const more = (b.entryCount || 0) - own.length;
            return html`
              <li style="--band-hue: ${hueOf(b.slug)}"><a class="tree__band" href="/${b.slug}/">${b.slug}/</a> <span class="tree__name">${b.name}</span> <span class="tree__meta">${[b.locality, plural(b.entryCount || 0, 'entry', 'entries')].filter(Boolean).join(' · ')}</span>
                ${own.length
                  ? html`<ul>
                      ${own.map((e) => html`<li class="tree__leaf"><time datetime="${e.showDate}">${e.showDate}</time> <a href="/${e.band}/${e.slug}">${e.title}</a> <span class="tree__claps">${plural(e.clapTotal || 0, 'clap')}</span></li>`)}
                      ${more > 0 ? html`<li class="tree__leaf tree__more"><a href="/${b.slug}/">${more} more&hellip;</a></li>` : ''}
                    </ul>`
                  : ''}
              </li>`;
          })}
          ${bands.length > shown.length
            ? html`<li class="tree__more"><a href="/bands">${plural(bands.length - shown.length, 'more branch', 'more branches')} &mdash; see all bands&hellip;</a></li>`
            : ''}
          ${bands.length ? '' : html`<li class="tree__more"><a href="/register">No branches yet. Yours could be the first&hellip;</a></li>`}
        </ul>
      </li>
    </ul>`;

  return layout(c, {
    title: 'bandter.org — a tree of blogs',
    pageClass: 'page-home',
    strip: siteTabs('home'),
    main: html`
      <h1 class="pagehead">Welcome to the tree <small>&mdash; ${plural(totals.bands, 'band')}, ${plural(totals.entries, 'entry', 'entries')}, ${plural(totals.claps, 'clap')}</small></h1>

      <figure class="figure">
        <img src="/static/img/tree.png" width="240" height="240" alt="A blocky, badly compressed picture of a tree with colourful square leaves.">
        <figcaption>fig. 1 &mdash; the tree (artist&rsquo;s impression)</figcaption>
      </figure>

      <p class="lede"><strong>bandter</strong> is where bands keep a diary of the shows they played: the <em>setlist</em>, and the <em>banter</em> &mdash; everything that got said into a microphone that wasn&rsquo;t a song.</p>
      <p>Every band gets its own blog, hanging off the tree at <code>bandter.org/yourband/</code>. Every entry is one show, filed under the date it happened. Superfans sign in, leave comments, and clap from 1 to 11.</p>
      <p>That is the whole website. <a href="/register">Register your band</a>, or climb around below.</p>

      <h2 class="subhead" id="tree">The tree of blogs</h2>
      ${tree}

      <h2 class="subhead" id="recent">Fresh from the stage</h2>
      ${recent.length
        ? entryList(recent, { bandNames: names, level: 3 })
        : html`<p class="empty">Nobody has posted yet. The stage is yours.</p>`}

      <p class="right"><a href="/bands">Browse every band &raquo;</a></p>`,
    side: html`
      ${user
        ? extended(html`<a href="/fan/${user.fanName}">${user.fanName}</a> is in your extended network.<br>(That is you.)`)
        : extended(html`You are not signed in.<br><a href="${loginUrl(c)}">Sign in</a> to find out who is in your extended network.`)}

      ${yours
        ? box(
            'From your bands',
            yours.entries.length
              ? html`<ul class="plainlist">
                  ${yours.entries.map((e) => html`<li><span class="muted small">${names.get(e.band) || e.band} &middot; ${shortDate(e.showDate)}</span><br><a href="/${e.band}/${e.slug}">${e.title}</a></li>`)}
                </ul>
                <p><a href="/me/feed">Your whole feed &raquo;</a></p>`
              : html`<p class="small muted">${yours.bands.length ? 'Your bands have not posted yet.' : 'Subscribe to a band and its new entries show up here.'}</p>
                  <p><a href="${yours.bands.length ? '/me/feed' : '/bands'}">${yours.bands.length ? 'Your feed' : 'Find bands'} &raquo;</a></p>`,
          )
        : ''}

      ${topBands.length
        ? box(
            'bandter’s Top 8',
            html`
              <ol class="top8">
                ${topBands.map((b) => html`<li><a href="/${b.slug}/">${avatar(b.name)}${b.name}</a></li>`)}
              </ol>
              <p class="small muted">The eight most-clapped bands. <a href="/bands">View all of bandter&rsquo;s bands</a></p>`,
          )
        : ''}

      ${box(
        'In a band?',
        html`
          <p>Get <code>bandter.org/yourband/</code> and start writing down what you said before the second song.</p>
          <p><a class="btn btn--primary btn--big" href="/register">Register your band</a></p>
          <p class="small muted">Free. A human approves every band.</p>`,
        'cta',
      )}

      ${best.length
        ? box(
            'Best of bandter',
            html`
              <ol>
                ${best.map((e) => html`<li><a href="/${e.band}/${e.slug}">${e.title}</a> <span class="tree__claps">${e.clapTotal}</span></li>`)}
              </ol>
              <p><a href="${siteUrl('bestof', '/')}">The whole top 1% &raquo;</a></p>`,
          )
        : ''}

      ${box('Claps so far', html`<p>${odometer(totals.claps, 6)}</p><p class="small muted">claps given across the whole tree.</p>`)}`,
  });
}

export function bandsPage(c, { bands }) {
  return layout(c, {
    title: 'All bands — bandter.org',
    pageClass: 'page-bands',
    strip: siteTabs('bands'),
    main: html`
      <h1 class="pagehead">All bands <small>&mdash; every approved branch of the tree, A to Z</small></h1>
      ${bands.length
        ? html`<div class="tablewrap">
            <table class="datatable">
              <thead>
                <tr><th scope="col">Band</th><th scope="col">Address</th><th scope="col">Locality</th><th scope="col">Formed</th><th scope="col" class="num">Entries</th></tr>
              </thead>
              <tbody>
                ${bands.map(
                  (b) => html`<tr><td><a href="/${b.slug}/"><strong>${b.name}</strong></a></td><td><code>bandter.org/${b.slug}/</code></td><td>${b.locality || dash}</td><td>${b.formed || dash}</td><td class="num">${b.entryCount || 0}</td></tr>`,
                )}
              </tbody>
            </table>
          </div>`
        : html`<p class="empty">No bands yet. The tree is a stump.</p>`}
      <p class="muted">${plural(bands.length, 'band')}. Not here yet? <a href="/register">Register your band</a> &mdash; a human looks at every request.</p>`,
  });
}

/* ========== registering ========== */

export function registerPage(c, { values, errors }) {
  const user = c.get('user');
  return layout(c, {
    title: 'Register your band — bandter.org',
    pageClass: 'page-register',
    strip: siteTabs('register'),
    main: html`
      <h1 class="pagehead">Register your band</h1>
      <p class="lede">Claim a branch of the tree. Only the two starred fields are required &mdash; but a human approves every band, and <strong>the more you tell us, the faster that goes</strong>.</p>

      ${errors.form ? html`<p class="notice notice--err">${errors.form}</p>` : ''}

      <form class="form" method="post" action="/register">
        <p class="form__legend"><span style="color:var(--err)">*</span> required</p>
        ${field({ name: 'name', label: 'Band name', value: values.name, error: errors.name, required: true, attrs: { maxlength: LIMITS.bandName, 'data-slug-source': true } })}
        ${field({
          name: 'slug', label: 'Preferred slug', value: values.slug, error: errors.slug, required: true,
          hint: 'Lowercase letters, numbers and dashes, starting with a letter. This is your address forever, so choose like it is a tattoo.',
          attrs: { maxlength: 32, pattern: '[a-z][a-z0-9\\-]{1,31}', autocapitalize: 'none', spellcheck: 'false', 'data-slug-input': true },
          wrap: (control) => html`<div class="slugfield"><span class="slugfield__pre">bandter.org/</span>${control}<span class="slugfield__post">/</span></div>`,
        })}
        ${bandFields(values, errors)}
        <p class="form__actions">
          <button class="btn btn--primary btn--big" type="submit">Request my branch</button>
        </p>
      </form>`,
    side: html`
      ${box(
        'How this works',
        html`<ol>
          <li>You ask for a branch.</li>
          <li>A human checks you are a band and not a mattress store.</li>
          <li>You write down your setlists and what you said between songs.</li>
          <li>Superfans clap. Up to 11.</li>
        </ol>`,
      )}
      ${box(
        'Faster approval',
        html`<p>A Bandcamp or website link is the single quickest way to prove you exist.</p>
          <p class="small muted">Signed in as <a href="/fan/${user.fanName}">${user.fanName}</a>. You will be this band&rsquo;s first admin.</p>`,
      )}`,
  });
}

export function bandSettingsPage(c, { band, values, errors, saved }) {
  const v = values || band;
  return layout(c, {
    title: `Band settings — ${band.name}`,
    pageClass: 'page-band-settings',
    hue: hueOf(band.slug),
    banner: bandBanner(band),
    strip: bandCrumbs(band, { label: 'settings' }),
    main: html`
      <h1 class="pagehead">Band settings</h1>
      ${saved ? html`<p class="notice notice--ok">Saved.</p>` : ''}
      <form class="form" method="post" action="/${band.slug}/settings">
        ${field({ name: 'name', label: 'Band name', value: v.name, error: errors.name, required: true, attrs: { maxlength: LIMITS.bandName } })}
        ${field({
          name: 'slug', label: 'Slug', value: band.slug, hint: 'Your address cannot be changed. It is a tattoo.',
          attrs: { readonly: true },
          wrap: (control) => html`<div class="slugfield"><span class="slugfield__pre">bandter.org/</span>${control}<span class="slugfield__post">/</span></div>`,
        })}
        ${bandFields(v, errors)}
        <p class="form__actions">
          <button class="btn btn--primary" type="submit">Save settings</button>
          <a href="/${band.slug}/">Cancel</a>
        </p>
      </form>

      ${bannerForm({ kind: 'band', owner: band.slug, banner: band.banner, action: `/${band.slug}/bandner`, error: errors.banner })}`,
  });
}

/* ========== the signed-in fan's page, and public fan profiles ========== */

const STATUS_NOTE = { pending: 'a human is looking', approved: 'it’s live', rejected: '' };

/** "s…@example.com" — enough to recognise your own address, no more. */
const maskEmail = (email) => String(email).replace(/^(.)[^@]*/, '$1…');

export function mePage(c, { bands, registrations, fanStats, mateCounts, subscribedCount, banner, bannerError, justRegistered, fanNameError, fanNameTried }) {
  const user = c.get('user');
  const newest = registrations[0];
  return layout(c, {
    title: 'Your stuff — bandter.org',
    pageClass: 'page-me',
    strip: siteTabs(),
    main: html`
      <h1 class="pagehead">Your stuff</h1>

      ${justRegistered && newest
        ? html`<div class="notice notice--pending">
            <p><strong>Thanks &mdash; your request is in the queue.</strong></p>
            <p><code>bandter.org/${newest.slug}/</code> is reserved for <strong>${newest.name}</strong> while a human takes a look. You will see it here the moment it is approved. Nothing else to do.</p>
          </div>`
        : ''}

      <h2 class="subhead">Your fan name</h2>
      <form class="form" method="post" action="/me/fan-name">
        ${field({ name: 'fanName', label: 'Fan name', value: fanNameTried ?? user.fanName, error: fanNameError, required: true, hint: 'Shown next to your claps and comments. 3–32 lowercase letters, numbers, dashes or underscores. Your Google name and e-mail are never shown.', attrs: { maxlength: 32, autocapitalize: 'none', spellcheck: 'false' } })}
        <p class="form__actions">
          <button class="btn btn--primary" type="submit">Save</button>
          <a href="/fan/${user.fanName}">View your public profile</a>
        </p>
      </form>

      ${bannerForm({ kind: 'fan', owner: user.uid, banner, action: '/me/fandner', error: bannerError })}

      <h2 class="subhead">Your albums</h2>
      <p>
        <a class="btn btn--small" href="/fan/${user.fanName}#shelf">Your self-shelf</a>
        <a class="btn btn--small" href="/me/top">Albums of the year</a>
        <span class="small muted">Shelve records from Bandcamp or Subvert; in December, post your top 10 to 20.</span>
      </p>

      <h2 class="subhead">Your feed</h2>
      <p>
        You subscribe to <strong>${plural(subscribedCount, 'band')}</strong>.
        <a class="btn btn--small" href="/me/feed">${subscribedCount ? 'Read your feed' : 'How subscribing works'}</a>
      </p>

      <h2 class="subhead">Your crowdmates</h2>
      <p>
        You have <strong>${plural(mateCounts.mates, 'crowdmate')}</strong>${mateCounts.incoming ? html` and <strong>${plural(mateCounts.incoming, 'request')}</strong> waiting for an answer` : ''}.
        <a class="btn btn--small${mateCounts.incoming ? ' btn--primary' : ''}" href="/me/crowdmates">${mateCounts.incoming ? 'Answer requests' : 'Crowdmates & where they have been'}</a>
      </p>
      <p class="small muted">Crowdmates are fan to fan. Your bands keep a separate list, <em>billmates</em>, which you manage as the band.</p>

      <h2 class="subhead">Your bands</h2>
      ${bands.length
        ? html`<div class="tablewrap">
            <table class="datatable">
              <thead><tr><th scope="col">Band</th><th scope="col">Address</th><th scope="col" class="num">Entries</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                ${bands.map(
                  (b) => html`<tr>
                    <td><a href="/${b.slug}/"><strong>${b.name}</strong></a> <span class="status status--${b.status}">${b.status}</span></td>
                    <td><code>bandter.org/${b.slug}/</code></td>
                    <td class="num">${b.entryCount || 0}</td>
                    <td class="nowrap"><a class="btn btn--small btn--primary" href="/${b.slug}/new">New entry</a> <a class="btn btn--small" href="/${b.slug}/drafts">Drafts</a> <a class="btn btn--small" href="/${b.slug}/billmates">Billmates</a> <a class="btn btn--small" href="/${b.slug}/settings">Settings</a></td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`
        : html`<p class="empty">You are not in any bands (on here). <a href="/register">Register one</a>?</p>`}

      ${registrations.length
        ? html`
            <h2 class="subhead">Your registrations</h2>
            <div class="tablewrap">
              <table class="datatable">
                <thead><tr><th scope="col">Band</th><th scope="col">Requested address</th><th scope="col">Submitted</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  ${registrations.map(
                    (r) => html`<tr>
                      <td><strong>${r.name}</strong></td>
                      <td><code>bandter.org/${r.slug}/</code></td>
                      <td class="nowrap"><time datetime="${iso(r.createdAt)}">${stamp(r.createdAt)}</time></td>
                      <td><span class="status status--${r.status}">${r.status}</span> <span class="small muted">${r.note ? html`Note from admin: &ldquo;${r.note}&rdquo;` : STATUS_NOTE[r.status] || ''}</span></td>
                    </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
        : ''}
      ${bands.length || registrations.length ? html`<p><a class="btn" href="/register">Register another band</a></p>` : ''}`,
    side: html`
      ${box(
        'You, in numbers',
        html`<table class="details">
          <tr><th scope="row">Claps given</th><td>${fanStats.clapTotal}</td></tr>
          <tr><th scope="row">Entries clapped</th><td>${fanStats.clapCount}</td></tr>
          <tr><th scope="row">Comments</th><td>${fanStats.commentCount}</td></tr>
        </table>`,
      )}
      ${box(
        'Signed in with Google',
        html`<p class="small">${maskEmail(user.email)}</p>
          <form method="post" action="${siteUrl('login', '/logout')}">
            <input type="hidden" name="next" value="${siteUrl('main', '/')}">
            <button class="btn btn--small" type="submit">Sign out</button>
          </form>`,
      )}`,
  });
}

export function fanPage(c, {
  fan, claps, comments, fanStats, bandNames, mates, mateTotal, relationship, sharesAMate, canTafloc,
  shelf, topLists, openYear, shelfError, shelfTried,
}) {
  const isSelf = c.get('user')?.uid === fan.uid;
  const bandName = (slug) => bandNames.get(slug) || slug;
  return layout(c, {
    title: `${fan.fanName} — bandter.org`,
    pageClass: 'page-fan',
    hue: hueOf(fan.fanName),
    banner: fanBanner(fan),
    strip: siteTabs(),
    main: html`
      <h1 class="pagehead">${avatar(fan.fanName, { small: true })} ${fan.fanName} <small>&mdash; superfan</small></h1>
      <table class="details" style="max-width: 420px; margin-bottom: 1.4em">
        <tr><th scope="row">Fan</th><td>${fan.fanName}</td></tr>
        <tr><th scope="row">Member since</th><td><time datetime="${iso(fan.createdAt)}">${stamp(fan.createdAt)}</time></td></tr>
        <tr><th scope="row">Claps given</th><td><strong>${fanStats.clapTotal}</strong> across ${plural(fanStats.clapCount, 'entry', 'entries')}</td></tr>
        <tr><th scope="row">Comments</th><td><strong>${fanStats.commentCount}</strong></td></tr>
        <tr><th scope="row">Crowdmates</th><td><strong>${mateTotal}</strong></td></tr>
        <tr><th scope="row">Self-shelf</th><td><a href="#shelf"><strong>${shelf.length}</strong> ${shelf.length === 1 ? 'album' : 'albums'}</a></td></tr>
      </table>

      ${relationship === 'mates'
        ? extended(`${fan.fanName} is your crowdmate`)
        : sharesAMate
          ? extended(`${fan.fanName} is in your extended network`)
          : ''}
      ${crowdmateControl(c, fan, relationship, { canTafloc })}

      ${topListsTeaser({ fan, lists: topLists, isSelf, openYear })}
      ${shelfSection({ fan, shelf, isSelf, error: shelfError, tried: shelfTried })}

      <h2 class="subhead" id="crowdmates">Crowdmates (${mateTotal})</h2>
      ${mates.length
        ? mateGrid(mates.map((m) => ({ href: `/fan/${m.fanName}`, name: m.fanName })), { wide: true })
        : html`<p class="empty">No crowdmates yet. Standing alone at the back, arms folded.</p>`}

      <h2 class="subhead" id="claps">Claps (${fanStats.clapCount})</h2>
      ${claps.length
        ? html`<div class="tablewrap">
            <table class="datatable">
              <thead><tr><th scope="col" class="num">Claps</th><th scope="col">Entry</th><th scope="col">Band</th><th scope="col">Clapped</th></tr></thead>
              <tbody>
                ${claps.map(
                  (clap) => html`<tr><td class="num">${clap.value}</td><td><a href="/${clap.band}/${clap.slug}">${clap.entryTitle}</a></td><td><a href="/${clap.band}/">${bandName(clap.band)}</a></td><td class="nowrap"><time datetime="${iso(clap.updatedAt)}">${stamp(clap.updatedAt)}</time></td></tr>`,
                )}
              </tbody>
            </table>
          </div>
          ${fanStats.clapCount > claps.length ? html`<p class="small muted">Showing the latest ${claps.length}.</p>` : ''}`
        : html`<p class="empty">No claps yet. Hands still in pockets.</p>`}

      <h2 class="subhead" id="comments">Comments (${fanStats.commentCount})</h2>
      ${comments.length
        ? html`<ul class="plainlist">
            ${comments.map(
              (comment) => html`<li>
                <p class="comment__text">${comment.body}</p>
                <p class="small muted">on <a href="/${comment.band}/${comment.slug}#comment-${comment.id}">${comment.entryTitle}</a> &middot; <a href="/${comment.band}/">${bandName(comment.band)}</a> &middot; <time datetime="${iso(comment.createdAt)}">${stamp(comment.createdAt)}</time></p>
              </li>`,
            )}
          </ul>
          ${fanStats.commentCount > comments.length ? html`<p class="small muted">Showing the latest ${comments.length}.</p>` : ''}`
        : html`<p class="empty">No comments yet. Strong, silent type.</p>`}`,
  });
}

/* ========== a band's blog ========== */

function adminBox(band, extraLinks = '') {
  return box(
    'Band admin',
    html`<ul class="contact-grid">
      ${extraLinks}
      <li><a href="/${band.slug}/new">New entry</a></li>
      <li><a href="/${band.slug}/drafts">Drafts</a></li>
      <li><a href="/${band.slug}/suggestions">Suggestions &amp; reports</a></li>
      <li><a href="/${band.slug}/billmates">Billmates</a></li>
      <li><a href="/${band.slug}/settings">Band settings</a></li>
    </ul>`,
    'admin',
  );
}

function linksBox(band) {
  return box(
    'Links',
    html`<ul class="contact-grid">
      ${band.bandcampUrl ? html`<li><a href="${band.bandcampUrl}" rel="noopener nofollow">${musicSourceName(band.bandcampUrl)}</a></li>` : ''}
      ${band.websiteUrl ? html`<li><a href="${band.websiteUrl}" rel="noopener nofollow">Website</a></li>` : ''}
      <li><a href="/${band.slug}/feed.xml">Atom feed</a></li>
      <li><a href="${siteUrl('bestof', '/')}">Best of</a></li>
      <li><a href="/bands">All bands</a></li>
    </ul>`,
  );
}

/** Sidebar box: follow this band, so its entries show up in your feed. */
function subscribeBox(c, band, subscribed) {
  const user = c.get('user');
  const count = band.subscriberCount || 0;
  const button = (action, label, kind) => html`
    <form method="post" action="/${band.slug}/subscribe">
      <input type="hidden" name="action" value="${action}">
      <p><button class="btn${kind ? ` btn--${kind}` : ''}" type="submit">${label}</button></p>
    </form>`;
  return box(
    subscribed ? 'Subscribed' : 'Subscribe',
    html`
      ${!user
        ? html`<p><a class="btn btn--primary" href="${loginUrl(c)}">Sign in to subscribe</a></p>`
        : subscribed
          ? html`<p class="small">New entries from ${band.name} show up in <a href="/me/feed">your feed</a>.</p>${button('unsubscribe', 'Unsubscribe', '')}`
          : html`${button('subscribe', `Subscribe to ${band.name}`, 'primary')}<p class="small muted">New entries show up in <a href="/me/feed">your feed</a>.</p>`}
      <p class="small muted">${plural(count, 'subscriber')} &middot; <a href="/${band.slug}/feed.xml">Atom feed</a></p>`,
    'cta',
  );
}

/** The signed-in fan's feed: newest entries from the bands they subscribe to. */
export function feedPage(c, { bands, entries }) {
  const names = new Map(bands.map((b) => [b.slug, b.name]));
  return layout(c, {
    title: 'Your feed — bandter.org',
    pageClass: 'page-feed',
    strip: siteTabs(),
    main: html`
      <h1 class="pagehead">Your feed <small>&mdash; new entries from the bands you subscribe to</small></h1>
      ${entries.length
        ? entryList(entries, { bandNames: names })
        : bands.length
          ? html`<p class="empty">Your bands have not posted anything yet. They are probably still at soundcheck.</p>`
          : html`<p class="empty">You are not subscribed to any bands yet. Open a band&rsquo;s blog and press <em>Subscribe</em>. <a href="/bands">Browse the bands</a> or try <a href="/next">a random one</a>.</p>`}`,
    side: html`
      ${box(
        `Your bands (${bands.length})`,
        bands.length
          ? html`<ul class="plainlist">
              ${bands.map(
                (b) => html`<li>
                  <a href="/${b.slug}/"><strong>${b.name}</strong></a>
                  <form class="inline-form" method="post" action="/${b.slug}/subscribe">
                    <input type="hidden" name="action" value="unsubscribe">
                    <input type="hidden" name="back" value="/me/feed">
                    <button class="linkbtn linkbtn--danger" type="submit">unsubscribe</button>
                  </form>
                </li>`,
              )}
            </ul>`
          : html`<p class="small muted">None yet.</p>`,
      )}
      ${box(
        'How subscribing works',
        html`<p>Subscribe to a band from its blog. Whenever it posts an entry, even ahead of a show, it turns up here.</p>
          <p class="small muted">It is one-way and private: the band sees a subscriber count, not who.</p>
          <p><a href="/bands">All bands</a> &middot; <a href="/next">Random band</a></p>`,
      )}`,
  });
}

export function bandPage(c, { band, entries, years, page, year, hasMore, canEdit, billmateBands, offers, subscribed }) {
  const perPage = 10;
  const total = year ? years.find((y) => y.year === year)?.count || 0 : years.reduce((sum, y) => sum + y.count, 0);
  const pages = Math.max(page + (hasMore ? 1 : 0), Math.ceil(total / perPage), 1);
  const pageUrl = (p) => {
    const query = new URLSearchParams({ ...(year ? { year } : {}), ...(p > 1 ? { page: String(p) } : {}) }).toString();
    return `/${band.slug}/${query ? `?${query}` : ''}`;
  };

  return layout(c, {
    title: `${band.name} — bandter.org/${band.slug}/`,
    pageClass: 'page-band',
    hue: hueOf(band.slug),
    banner: bandBanner(band),
    strip: bandCrumbs(band),
    head: html`<link rel="alternate" type="application/atom+xml" title="${band.name} on bandter" href="/${band.slug}/feed.xml">`,
    main: html`
      <h1 class="visually-hidden">${band.name}: entries</h1>
      ${band.status === 'suspended' ? html`<p class="notice notice--err">This blog is suspended. Only site admins can see it.</p>` : ''}
      ${year ? html`<p class="notice">Shows from <strong>${year}</strong>. <a href="/${band.slug}/">Show all</a></p>` : ''}

      ${entries.length
        ? entryList(entries, { canEdit })
        : html`<p class="empty">${canEdit ? html`Nothing here yet. <a href="/${band.slug}/new">Write your first entry</a>.` : 'No entries yet. They are probably still loading out.'}</p>`}

      ${pages > 1
        ? html`<nav class="pager" aria-label="Pages">
            ${page > 1 ? html`<a href="${pageUrl(page - 1)}" rel="prev">&laquo; Newer shows</a>` : html`<span class="pager__off">&laquo; Newer shows</span>`}
            <ol class="pager__pages">
              ${Array.from({ length: Math.min(pages, 20) }, (_, i) => i + 1).map((p) =>
                p === page ? html`<li><span aria-current="page">${p}</span></li>` : html`<li><a href="${pageUrl(p)}">${p}</a></li>`,
              )}
            </ol>
            ${hasMore ? html`<a href="${pageUrl(page + 1)}" rel="next">Older shows &raquo;</a>` : html`<span class="pager__off">Older shows &raquo;</span>`}
          </nav>`
        : ''}`,
    side: html`
      ${extended(`${band.name} is in your extended network`)}
      ${subscribeBox(c, band, subscribed)}
      ${canEdit ? adminBox(band) : ''}
      ${billmateOfferBox(band, offers)}
      ${detailsBox(band)}
      ${billmatesBox(band, billmateBands, { canEdit })}
      ${box('Total claps', html`<p>${odometer(band.clapTotal || 0)}</p><p class="small muted">across ${plural(band.entryCount || 0, 'entry', 'entries')}.</p>`)}
      ${archiveBox(band, years, year)}
      ${linksBox(band)}`,
  });
}

/* ========== one entry ========== */

const megabytes = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * The show's flier at the top of an entry: the picture, with "view full size"
 * and "download" appearing on hover (always there on touch screens), and a
 * full-screen view that opens without any JavaScript (it is a :target).
 */
function flierFigure(band, entry) {
  const urls = flierUrls(band.slug, entry.slug, entry.flier);
  if (!urls) return '';
  const flier = entry.flier;
  const label = `${flier.ext.toUpperCase()}, ${megabytes(flier.bytes)}`;
  const download = html`<a class="btn btn--small" href="${urls.download}" download>Download <span class="small">(${label})</span></a>`;

  if (flier.kind !== 'image') {
    return html`
      <figure class="flier flier--doc" id="flier">
        <a class="flier__doc" href="${urls.original}" target="_blank" rel="noopener"><b>PDF</b><span>the flier</span></a>
        <figcaption class="flier__actions">
          <a class="btn btn--small" href="${urls.original}" target="_blank" rel="noopener">Open flier</a>
          ${download}
        </figcaption>
      </figure>`;
  }

  const alt = `Flier for ${entry.title}`;
  return html`
    <figure class="flier" id="flier">
      <a class="flier__open" href="#flier-full" title="View full size"><img src="${urls.preview}" width="${flier.width}" height="${flier.height}" alt="${alt}"></a>
      <figcaption class="flier__actions">
        <a class="btn btn--small" href="#flier-full">View full size</a>
        ${download}
      </figcaption>
    </figure>
    <div class="lightbox" id="flier-full" role="dialog" aria-label="${alt}">
      <a class="lightbox__backdrop" href="#flier" aria-label="Close"></a>
      <img src="${urls.preview}" width="${flier.width}" height="${flier.height}" alt="${alt}" loading="lazy">
      <p class="lightbox__bar">${download} <a class="btn btn--small" href="#flier">Close</a></p>
    </div>`;
}

function clapometer(c, { band, entry, myClaps, canClap }) {
  const user = c.get('user');
  const url = `/${band.slug}/${entry.slug}`;
  const total = entry.clapTotal || 0;
  const count = entry.clapCount || 0;
  const average = count ? (total / count).toFixed(1) : '0';
  const open = entry.status === 'published' && user && canClap;
  const scale = (name) => html`
    <div class="clapometer__scale" style="--avg: ${average}">
      ${Array.from({ length: 11 }, (_, i) => i + 1).map(
        (n) => html`<label class="clap"><input type="radio" name="${name}" value="${n}"${open && n === myClaps ? raw(' checked') : ''}${open && n === 1 ? raw(' required') : ''}><span>${n}</span></label>`,
      )}
    </div>`;
  const legend = html`<legend>How hard are you clapping? <span>1 is polite. 11 is 11.</span></legend>`;

  let body;
  if (open) {
    body = html`
      <form class="clapometer__form" method="post" action="${url}/clap" data-clapometer>
        <fieldset>
          ${legend}
          ${scale('claps')}
          <p class="clapometer__actions">
            <button class="btn btn--primary" type="submit">Clap</button>
            <span class="clapometer__you">${myClaps
              ? html`You gave this <output data-clap-output>${myClaps}</output> claps. Change your mind any time.`
              : html`You are about to give this <output data-clap-output>&hellip;</output> claps.`}</span>
          </p>
        </fieldset>
      </form>`;
  } else {
    const action = entry.status !== 'published'
      ? html`<span class="clapometer__you">Clapping opens when this entry is published.</span>`
      : !user
        ? html`<a class="btn btn--primary" href="${loginUrl(c)}">Sign in to clap</a> <span class="clapometer__you">Superfans only. It takes one click.</span>`
        : html`<span class="clapometer__you">You are in the band. No clapping for yourself.</span>`;
    body = html`
      <div class="clapometer__form">
        <fieldset disabled>
          ${legend}
          ${scale('claps-locked')}
        </fieldset>
        <p class="clapometer__actions">${action}</p>
      </div>`;
  }

  return html`
    <section class="clapometer" id="claps" aria-labelledby="claps-h">
      <h2 class="clapometer__head" id="claps-h">Clap-o-meter <small>goes to 11</small></h2>
      <div class="clapometer__readout">
        ${odometer(total, 4)}
        <p class="clapometer__total"><strong>${total}</strong> ${total === 1 ? 'clap' : 'claps'} from <strong>${count}</strong> ${count === 1 ? 'clapper' : 'clappers'}</p>
      </div>
      ${body}
    </section>`;
}

/** Band admins: who else was on this show's bill, with add and remove. */
function billBox(band, entry, bill) {
  const url = `/${band.slug}/${entry.slug}/bill`;
  const remove = (b) => html`<form class="inline-form" method="post" action="${url}">
    <input type="hidden" name="action" value="remove"><input type="hidden" name="other" value="${b.slug}">
    <button class="linkbtn linkbtn--danger" type="submit">remove</button>
  </form>`;
  return html`<div id="bill">${box(
    'On the bill',
    html`
      ${bill.accepted.length || bill.pending.length
        ? html`<ul class="plainlist">
            ${bill.accepted.map((b) => html`<li><a href="/${b.slug}/"><strong>${b.name}</strong></a> <span class="status status--approved">on</span> ${remove(b)}</li>`)}
            ${bill.pending.map((b) => html`<li><a href="/${b.slug}/"><strong>${b.name}</strong></a> <span class="status status--pending">asked</span> ${remove(b)}</li>`)}
          </ul>`
        : html`<p class="small muted">Played with other bands on bandter? Add them and their names go under the title.</p>`}
      ${bill.candidates.length
        ? html`<form method="post" action="${url}">
            <input type="hidden" name="action" value="add">
            <p><label class="visually-hidden" for="bill-other">Band</label>
              <select id="bill-other" name="other" required>
                <option value="">Add a band&hellip;</option>
                ${bill.candidates.map((b) => html`<option value="${b.slug}">${b.name}</option>`)}
              </select></p>
            <p><button class="btn btn--small btn--primary" type="submit">Add to this bill</button></p>
          </form>`
        : ''}
      <p class="small muted">They have to approve before their name shows. Your billmates are approved automatically. This is just this show; it doesn&rsquo;t change your billmates list.</p>`,
    'admin',
  )}</div>`;
}

const SUGGESTION_STATUS = {
  open: ['pending', 'sent to the band'],
  thanked: ['approved', 'the band said thanks'],
  declined: ['rejected', 'the band said no thanks'],
};

/**
 * Suggestions on an entry. The band sees what's waiting, with Thanks / No
 * Thanks. Everyone else signed in gets a small form, and sees what became of
 * their own suggestions. Nobody sees anyone else's.
 */
function suggestionsSection(c, { band, entry, canEdit, suggestions, suggestError, suggestDraft }) {
  const user = c.get('user');
  const url = `/${band.slug}/${entry.slug}`;

  if (canEdit) {
    if (!suggestions.waiting.length) return '';
    return html`
      <section class="comments" id="suggestions" aria-labelledby="suggestions-h">
        <h2 class="sectionhead" id="suggestions-h">${plural(suggestions.waiting.length, 'suggestion')} waiting</h2>
        <p class="small muted">Only band admins see these. If one is right, <a href="${url}/edit">edit the entry</a> yourself, then clear it.</p>
        <ol class="comments__list">
          ${suggestions.waiting.map((sg) => suggestionCard(band, sg, suggestions.taflocable, url))}
        </ol>
      </section>`;
  }

  const sent = new URL(c.req.url).searchParams.get('suggested') === '1';
  return html`
    <section class="comment-form" id="suggest" aria-labelledby="suggest-h">
      <h2 class="sectionhead" id="suggest-h">Spot a mistake?</h2>
      ${sent ? html`<p class="notice notice--ok">Sent to the band. Only they can see it.</p>` : ''}
      ${suggestions.mine.length
        ? html`<ul class="plainlist">
            ${suggestions.mine.map((sg) => {
              const [kind, label] = SUGGESTION_STATUS[sg.status] || SUGGESTION_STATUS.open;
              return html`<li><span class="status status--${kind}">${label}</span> <span class="small muted">${SECTIONS[sg.section]} &middot; ${stamp(sg.createdAt)}</span><br><span class="comment__text">${sg.body}</span></li>`;
            })}
          </ul>`
        : ''}
      ${user
        ? html`<form method="post" action="${url}/suggestions">
            ${suggestError ? html`<p class="notice notice--err">${suggestError}</p>` : ''}
            <p>Suggest a fix to the band. It goes to them privately; they decide what to do with it.</p>
            <p>
              <label><input type="radio" name="section" value="setlist" required${suggestDraft?.section === 'setlist' ? raw(' checked') : ''}> Setlist</label>
              &nbsp; <label><input type="radio" name="section" value="banter"${suggestDraft?.section === 'banter' ? raw(' checked') : ''}> Banter</label>
            </p>
            <p><label class="visually-hidden" for="suggest-text">Your suggestion</label>
              <textarea id="suggest-text" name="body" rows="3" maxlength="${LIMITS.suggestion}" required placeholder="Song 4 was actually the slow one…">${suggestDraft?.body || ''}</textarea></p>
            <p><button class="btn" type="submit">Send suggestion</button> <span class="small muted">Plain text. Not a conversation: they answer with Thanks or No Thanks.</span></p>
          </form>`
        : html`<p><a class="btn" href="${loginUrl(c)}">Sign in to suggest a fix</a> <span class="small muted">Goes to the band privately.</span></p>`}
    </section>`;
}

/** Link-preview tags, so a shared entry shows its title, show and flier. */
function shareTags(band, entry) {
  const urls = flierUrls(band.slug, entry.slug, entry.flier);
  const about = [longDate(entry.showDate), entry.venue, entry.city].filter(Boolean).join(' · ');
  return html`
<meta property="og:type" content="article">
<meta property="og:site_name" content="bandter.org">
<meta property="og:title" content="${entry.title} — ${band.name}">
<meta property="og:description" content="${about}">
<meta property="og:url" content="${siteUrl('main', `/${band.slug}/${entry.slug}`)}">
${urls?.preview || entry.setlist?.trim()
  ? html`<meta property="og:image" content="${siteUrl('main', urls?.preview || `/${band.slug}/${entry.slug}/setlist.png`)}">
<meta name="twitter:card" content="summary_large_image">`
  : ''}`;
}

export function entryPage(c, {
  band, entry, comments, myClaps, canEdit, canClap, years, neighbours, suggestions, bill, tape,
  commentError, commentDraft, suggestError, suggestDraft, reportError, reportDraft,
}) {
  const user = c.get('user');
  const url = `/${band.slug}/${entry.slug}`;
  const isDraft = entry.status !== 'published';
  const neighbour = (label, e, none) =>
    e
      ? html`<li><span class="muted small">${label} &middot; ${shortDate(e.showDate)}</span><br><a href="/${e.band}/${e.slug}">${e.title}</a></li>`
      : html`<li><span class="muted small">${label}</span><br><span class="muted">${none}</span></li>`;

  return layout(c, {
    title: `${entry.title} — ${band.name}`,
    pageClass: 'page-entry',
    hue: hueOf(band.slug),
    banner: bandBanner(band),
    strip: bandCrumbs(band, { label: entry.showDate }),
    head: isDraft ? '' : shareTags(band, entry),
    main: html`
      ${canEdit
        ? isDraft
          ? html`<p class="notice notice--pending"><strong>Draft.</strong> Only band admins can see this. <a class="btn btn--small btn--primary" href="${url}/edit">Edit or publish</a></p>`
          : html`<p class="notice"><strong>You run this blog.</strong> <a class="btn btn--small btn--primary" href="${url}/edit">Edit this entry</a> <span class="small muted">Change the setlist or banter as often as you like. Earlier versions stay in the public history.</span></p>`
        : ''}

      <article class="entry entry--full">
        ${flierFigure(band, entry)}
        <h2 class="datehead"><time datetime="${entry.showDate}">${longDate(entry.showDate)}</time></h2>
        <h1 class="entry__title">${entry.title}</h1>
        ${whereLine(entry)}
        ${bill.accepted.length
          ? html`<p class="entry__bill" id="bill-line">with ${bill.accepted.map((b, i) => html`${i ? ', ' : ''}<a href="/${b.slug}/">${b.name}</a>`)}</p>`
          : ''}
        ${entry.version > 1
          ? html`<p class="entry__edited">Edited ${stamp(entry.updatedAt)} &mdash; <a href="${url}/history">view history (${plural(entry.version, 'version')})</a></p>`
          : ''}

        ${recordingPlayer(c, { band, entry, canEdit, tape, reportError, reportDraft })}

        ${setlistSheet(entry.setlist, isDraft ? null : {
          url: `${url}/setlist.png`,
          filename: `${band.slug}-${entry.showDate}-setlist.png`,
          title: `${band.name}: ${entry.title}`,
        })}

        ${entry.body
          ? html`<h2 class="sectionhead" id="banter-h">Banter</h2>
              <div class="banter">${raw(renderBanter(entry.body))}</div>`
          : ''}

        ${entry.shortlink
          ? html`<p class="small muted">Short link: <a href="/${band.slug}/${entry.shortlink}">bandter.org/${band.slug}/${entry.shortlink}</a></p>`
          : ''}
        <p class="entry__foot">posted by <a href="/${band.slug}/">${band.name}</a>${entry.publishedAt ? html` at <a href="${url}" rel="bookmark"><time datetime="${iso(entry.publishedAt)}">${stamp(entry.publishedAt)}</time></a>` : ''}${canEdit ? html` &middot; <a href="${url}/edit">edit</a>` : ''} ${stats({ ...entry, commentCount: comments.length }, '')}</p>
      </article>

      ${clapometer(c, { band, entry, myClaps, canClap })}

      ${isDraft ? '' : suggestionsSection(c, { band, entry, canEdit, suggestions, suggestError, suggestDraft })}

      <section class="comments" id="comments" aria-labelledby="comments-h">
        <h2 class="sectionhead" id="comments-h">${plural(comments.length, 'comment')}</h2>
        ${comments.length
          ? html`<ol class="comments__list">
              ${comments.map(
                (comment) => html`
                  <li class="comment" id="comment-${comment.id}">
                    <div class="comment__who">${avatar(comment.fanName, { small: true })}<a href="/fan-id/${comment.uid}">${comment.fanName}</a></div>
                    <div class="comment__body">
                      <div class="comment__meta"><time datetime="${iso(comment.createdAt)}">${stamp(comment.createdAt)}</time>
                        ${user && (canEdit || user.uid === comment.uid)
                          ? html`<form method="post" action="/comments/${comment.id}/delete"><button class="linkbtn linkbtn--danger" type="submit">delete</button></form>`
                          : ''}
                      </div>
                      <p class="comment__text">${comment.body}</p>
                    </div>
                  </li>`,
              )}
            </ol>`
          : html`<p class="empty">No comments yet. Somebody has to go first.</p>`}

        ${isDraft
          ? ''
          : user
            ? html`<form class="comment-form" method="post" action="${url}/comments">
                ${commentError ? html`<p class="notice notice--err">${commentError}</p>` : ''}
                <p><label for="comment-text"><strong>Leave a comment</strong> as <a href="/fan/${user.fanName}">${user.fanName}</a></label></p>
                <p><textarea id="comment-text" name="body" rows="4" maxlength="${LIMITS.comment}" required>${commentDraft || ''}</textarea></p>
                <p><button class="btn btn--primary" type="submit">Post comment</button> <span class="small muted">Plain text. Be the fan you would want in row 3.</span></p>
              </form>`
            : html`<div class="comment-form">
                <p><a class="btn" href="${loginUrl(c)}">Sign in to comment</a> <span class="small muted">Superfans only.</span></p>
              </div>`}
      </section>`,
    side: html`
      ${extended(`${band.name} is in your extended network`)}
      ${canEdit ? adminBox(band, html`<li><a href="${url}/edit">Edit this entry</a></li>`) : ''}
      ${canEdit ? billBox(band, entry, bill) : ''}
      ${detailsBox(band)}
      ${isDraft
        ? ''
        : box(
            'Neighbouring shows',
            html`<ul class="plainlist">
              ${neighbour('newer', neighbours.newer, 'This is the newest show.')}
              ${neighbour('older', neighbours.older, 'This is the oldest show.')}
            </ul>`,
          )}
      ${archiveBox(band, years, entry.showDate.slice(0, 4))}`,
  });
}

/* ========== writing ========== */

/** The flier part of the editor: what's there now (if anything) and a file picker. */
function flierField(band, entry, error) {
  const urls = entry ? flierUrls(band.slug, entry.slug, entry.flier) : null;
  return html`
    <div class="field field--stack">
      <label class="field__label" for="f-flier">Flier <span class="muted small">(optional)</span></label>
      ${urls
        ? html`<div class="flier-current">
            ${urls.preview
              ? html`<a href="${urls.original}" target="_blank" rel="noopener"><img src="${urls.preview}" alt="The current flier" width="${entry.flier.width}" height="${entry.flier.height}"></a>`
              : html`<a class="btn btn--small" href="${urls.original}" target="_blank" rel="noopener">Current flier (PDF)</a>`}
            <label><input type="checkbox" name="removeFlier" value="1"> Remove this flier</label>
          </div>`
        : ''}
      <input type="file" id="f-flier" name="flier" accept="${FLIER_ACCEPT}" aria-describedby="f-flier-hint">
      ${error ? html`<p class="field__error">${error}</p>` : ''}
      <p class="field__hint" id="f-flier-hint">The show&rsquo;s flier or poster, any shape. ${FLIER_FORMATS}, up to 15 MB. It goes at the top of the entry, where people can view it full size or download it.${urls ? ' Choosing a new file replaces the current one.' : ''}</p>
    </div>`;
}

export function editorPage(c, { band, entry, values, errors, saved, tapeWarning }) {
  const isNew = !entry;
  const isPublished = entry?.status === 'published';
  const url = isNew ? '' : `/${band.slug}/${entry.slug}`;
  return layout(c, {
    title: isNew ? `New entry — ${band.name}` : `Edit: ${entry.title}`,
    pageClass: 'page-editor',
    hue: hueOf(band.slug),
    banner: bandBanner(band),
    strip: bandCrumbs(band, { label: isNew ? 'new entry' : 'edit' }),
    main: html`
      <h1 class="pagehead">${isNew ? 'New entry' : isPublished ? 'Edit entry' : 'Edit draft'} <small>&mdash; one show, one entry</small></h1>
      ${saved ? html`<p class="notice notice--ok">Draft saved. Nobody can see it until you publish. <a href="${url}">Preview it</a>.</p>` : ''}
      ${recordingWarning(tapeWarning)}

      <form class="form form--wide editor" method="post" action="${isNew ? `/${band.slug}/new` : `${url}/edit`}" enctype="multipart/form-data" data-md-editor data-md-preview-url="/api/preview">
        <div class="editor__row">
          ${field({ name: 'showDate', label: 'Show date', type: 'date', value: values.showDate, error: errors.showDate, required: true, stack: true, hint: 'The night you played, not today. Always pick it yourself.' })}
          ${field({ name: 'venue', label: 'Venue', value: values.venue, error: errors.venue, stack: true, attrs: { maxlength: LIMITS.venue } })}
          ${field({ name: 'city', label: 'City', value: values.city, error: errors.city, stack: true, attrs: { maxlength: LIMITS.city } })}
        </div>

        ${field({ name: 'title', label: 'Title', value: values.title, error: errors.title, required: true, stack: true, attrs: { maxlength: LIMITS.title } })}

        ${field({
          name: 'shortlink', label: 'Short link', value: values.shortlink, error: errors.shortlink, stack: true,
          hint: isNew
            ? html`Optional. A short address that jumps to this entry. Leave it blank and it gets the show date (like <code>12-4-26</code>) if that is free.`
            : html`Optional. Change or clear it whenever you like; the long address always keeps working.`,
          attrs: { maxlength: 40, pattern: '[a-z0-9][a-z0-9\\-]{0,39}', autocapitalize: 'none', spellcheck: 'false' },
          wrap: (control) => html`<div class="slugfield"><span class="slugfield__pre">bandter.org/${band.slug}/</span>${control}</div>`,
        })}

        ${fliersEnabled() ? flierField(band, entry, errors.flier) : ''}

        ${recordingField(entry, values, errors.recordingUrl)}

        ${field({
          name: 'setlist', label: 'Setlist', type: 'textarea', value: values.setlist, error: errors.setlist, stack: true, controlClass: 'mono',
          hint: html`One song per line, in the order you played them. A line of just <code>---</code> makes an encore break; a line ending in a colon (<code>Second set:</code>) makes a labelled one.`,
          attrs: { rows: 8, maxlength: LIMITS.setlist },
        })}

        <label class="editor__label" for="f-body">Banter <span class="muted small">(Markdown)</span></label>
        <div class="editor__panes">
          <div class="editor__pane">
            <div class="toolbar" role="toolbar" aria-label="Formatting" aria-controls="f-body">
              <button type="button" data-md="bold" title="Bold"><b>B</b></button>
              <button type="button" data-md="italic" title="Italic"><i>I</i></button>
              <button type="button" data-md="link" title="Link"><u>link</u></button>
              <span class="toolbar__sep" aria-hidden="true"></span>
              <button type="button" data-md="quote" title="Quote (something said into a mic)">&ldquo;&rdquo;</button>
              <button type="button" data-md="ul" title="Bulleted list">&bull; list</button>
              <button type="button" data-md="ol" title="Numbered list">1. list</button>
              <button type="button" data-md="heading" title="Heading">H</button>
              <span class="toolbar__help">Markdown: <code>**bold**</code> <code>*italic*</code> <code>&gt; quote</code></span>
            </div>
            <textarea class="mono" id="f-body" name="body" rows="16" maxlength="${LIMITS.body}" data-md-input>${values.body ?? ''}</textarea>
            ${errors.body ? html`<p class="field__error">${errors.body}</p>` : ''}
          </div>
          <div class="editor__pane">
            <p class="preview__label">Live preview</p>
            <div class="preview banter" data-md-preview aria-live="polite">
              <p class="preview__empty">The preview needs JavaScript. Without it, <em>Save draft</em> and open the draft to see how your banter renders.</p>
            </div>
          </div>
        </div>

        ${isPublished
          ? html`<p class="form__actions">
              <button class="btn btn--primary" type="submit" name="action" value="publish">Update</button>
              <button class="btn" type="submit" name="action" value="unpublish">Unpublish</button>
              <a href="${url}">Cancel</a>
              <span class="small muted">Updating keeps the old version in the <a href="${url}/history">history</a>.</span>
            </p>`
          : html`<p class="form__actions">
              <button class="btn" type="submit" name="action" value="save">Save draft</button>
              <button class="btn btn--primary" type="submit" name="action" value="publish">Publish</button>
              <a href="/${band.slug}/drafts">Cancel</a>
            </p>`}
      </form>`,
  });
}

export function draftsPage(c, { band, drafts }) {
  return layout(c, {
    title: `Drafts — ${band.name}`,
    pageClass: 'page-drafts',
    hue: hueOf(band.slug),
    banner: bandBanner(band),
    strip: bandCrumbs(band, { label: 'drafts' }),
    main: html`
      <h1 class="pagehead">Drafts <small>&mdash; only band admins can see these</small></h1>
      ${drafts.length
        ? html`<div class="tablewrap">
            <table class="datatable">
              <thead>
                <tr><th scope="col">Show date</th><th scope="col">Title</th><th scope="col">Venue</th><th scope="col">Last saved</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr>
              </thead>
              <tbody>
                ${drafts.map((d) => {
                  const url = `/${band.slug}/${d.slug}`;
                  return html`<tr>
                    <td class="nowrap"><time datetime="${d.showDate}">${shortDate(d.showDate)}</time></td>
                    <td><a href="${url}/edit"><strong>${d.title}</strong></a> <span class="status status--draft">${d.version > 0 ? 'unpublished' : 'draft'}</span></td>
                    <td>${[d.venue, d.city].filter(Boolean).join(', ') || dash}</td>
                    <td class="nowrap"><time datetime="${iso(d.updatedAt)}">${stamp(d.updatedAt)}</time></td>
                    <td class="nowrap">
                      <a class="btn btn--small" href="${url}/edit">Edit</a>
                      <a class="btn btn--small" href="${url}">Preview</a>
                      ${d.version > 0
                        ? ''
                        : html`<form class="inline-form" method="post" action="${url}/delete"><button class="btn btn--small btn--danger" type="submit">Delete</button></form>`}
                    </td>
                  </tr>`;
                })}
              </tbody>
            </table>
          </div>
          <p><a class="btn btn--primary" href="/${band.slug}/new">New entry</a></p>`
        : html`<p class="empty">No drafts. Everything you have written is out there. <a href="/${band.slug}/new">Start a new entry</a>.</p>`}`,
  });
}

/* ========== version history ========== */

export function historyPage(c, { band, entry, versions, from, to, changes }) {
  const url = `/${band.slug}/${entry.slug}`;
  const numbers = versions.map((v) => v.n).sort((a, b) => a - b);
  const options = (selected) => numbers.map((n) => html`<option${n === selected ? raw(' selected') : ''}>${n}</option>`);
  return layout(c, {
    title: `History: ${entry.title}`,
    pageClass: 'page-history',
    hue: hueOf(band.slug),
    banner: bandBanner(band),
    strip: bandCrumbs(band, { label: entry.showDate, href: url }, { label: 'history' }),
    main: html`
      <h1 class="pagehead">Version history <small>&mdash; <a href="${url}">${entry.title}</a></small></h1>
      <p>Every published version of an entry is kept, and anyone can compare them. Nothing is quietly rewritten.</p>
      <div class="tablewrap">
        <table class="datatable">
          <thead>
            <tr><th scope="col" class="num">Version</th><th scope="col">Saved</th><th scope="col">By</th><th scope="col"><span class="visually-hidden">Compare</span></th></tr>
          </thead>
          <tbody>
            ${versions.map(
              (v) => html`<tr>
                <td class="num">${v.n}${v.n === entry.version ? html` <span class="status status--approved">current</span>` : ''}</td>
                <td class="nowrap"><time datetime="${iso(v.savedAt)}">${stamp(v.savedAt)}</time></td>
                <td>${band.name}</td>
                <td>${v.n > 1 ? html`<a href="${url}/history?from=${v.n - 1}&amp;to=${v.n}">compare with ${v.n - 1}</a>` : html`<span class="muted">first published</span>`}</td>
              </tr>`,
            )}
          </tbody>
        </table>
      </div>

      ${changes
        ? html`
            <form class="compare" method="get" action="${url}/history">
              <label for="from">Compare version</label>
              <select id="from" name="from">${options(from.n)}</select>
              <label for="to">with</label>
              <select id="to" name="to">${options(to.n)}</select>
              <button class="btn btn--small" type="submit">Compare</button>
            </form>

            <h2 class="subhead">Changes from version ${from.n} to version ${to.n}</h2>
            ${changes.length
              ? changes.map(
                  (change) => html`
                    <div class="diff" role="group" aria-label="${change.label}">
                      <h3 class="diff__field">${change.label}</h3>
                      ${change.lines.map((line) =>
                        line.kind === 'add'
                          ? html`<ins class="diff__line">${line.text}</ins>`
                          : line.kind === 'del'
                            ? html`<del class="diff__line">${line.text}</del>`
                            : line.kind === 'skip'
                              ? html`<span class="diff__skip">&hellip; ${plural(line.count, 'unchanged line')} &hellip;</span>`
                              : html`<span class="diff__line">${line.text}</span>`,
                      )}
                    </div>`,
                )
              : html`<p class="empty">No differences between those two.</p>`}`
        : html`<p class="empty">This entry has only been published once. No edits to compare.</p>`}

      <p><a href="${url}">&laquo; Back to the entry</a></p>`,
  });
}
