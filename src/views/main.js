// Pages of the main site (bandter.org).

import { siteUrl } from '../config.js';
import { loginUrl } from '../auth.js';
import { longDate, shortDate, stamp, iso } from '../lib/dates.js';
import { renderBanter, excerpt, parseSetlist } from '../lib/markdown.js';
import { LIMITS } from '../lib/validate.js';
import { html, raw, layout, field, plural, bandHue } from './common.js';

/* ---------- shared pieces ---------- */

const where = (e) => [e.venue, e.city].filter(Boolean).join(' · ');

/** One entry in a listing (front page, band blog). */
function entrySummary(entry, { bandName } = {}) {
  const url = `/${entry.band}/${entry.slug}`;
  return html`
    <article class="entry-summary">
      <p class="entry-date"><time datetime="${entry.showDate}">${longDate(entry.showDate)}</time></p>
      <h3 class="entry-title"><a href="${url}">${entry.title}</a></h3>
      ${bandName ? html`<p class="entry-band">by <a href="/${entry.band}/">${bandName}</a></p>` : ''}
      ${where(entry) ? html`<p class="entry-where">${where(entry)}</p>` : ''}
      <p class="entry-excerpt">${excerpt(entry.body) || (entry.setlist ? `Setlist: ${parseSetlist(entry.setlist).filter((s) => s.type === 'song').length} songs.` : '')}</p>
      <p class="entry-meta">
        <a href="${url}#claps" class="clap-count">${plural(entry.clapTotal || 0, 'clap')}</a>
        <a href="${url}#comments" class="comment-count">${plural(entry.commentCount || 0, 'comment')}</a>
      </p>
    </article>`;
}

/** The setlist as a numbered list; "Encore:" style lines become labels. */
function setlistHtml(text) {
  const items = parseSetlist(text);
  if (!items.length) return '';
  let n = 0;
  return html`
    <section class="setlist">
      <h3>Setlist</h3>
      <ol>
        ${items.map((item) =>
          item.type === 'label'
            ? html`<li class="setlist-label">${item.text}</li>`
            : html`<li value="${(n += 1)}">${item.text}</li>`,
        )}
      </ol>
    </section>`;
}

/** MySpace-style details table for a band. */
function bandDetails(band) {
  const row = (label, value) => (value ? html`<tr><th scope="row">${label}</th><td>${value}</td></tr>` : '');
  return html`
    <table class="details">
      <caption>${band.name}’s details</caption>
      <tbody>
        ${row('Band', band.name)}
        ${row('Formed', band.formed)}
        ${row('Location', band.locality)}
        ${row('Members', band.memberCount ? String(band.memberCount) : '')}
        ${row('Line-up', band.memberNames?.length ? band.memberNames.join(', ') : '')}
        ${row('Bandcamp', band.bandcampUrl ? html`<a href="${band.bandcampUrl}" rel="nofollow noopener">${new URL(band.bandcampUrl).host}</a>` : '')}
        ${row('Website', band.websiteUrl ? html`<a href="${band.websiteUrl}" rel="nofollow noopener">${new URL(band.websiteUrl).host}</a>` : '')}
        ${row('Entries', String(band.entryCount || 0))}
      </tbody>
    </table>`;
}

const bandAdminLinks = (band) => html`
  <nav class="band-admin" aria-label="Band admin">
    <strong>You run this blog:</strong>
    <a href="/${band.slug}/new">New entry</a>
    <a href="/${band.slug}/drafts">Drafts</a>
    <a href="/${band.slug}/settings">Band settings</a>
  </nav>`;

/* ---------- front page and directory ---------- */

export function homePage(c, { bands, recent }) {
  const names = new Map(bands.map((b) => [b.slug, b.name]));
  return layout(c, {
    title: 'setlists & stage banter',
    pageClass: 'page-home',
    content: html`
      <section class="box intro">
        <h1>Welcome to bandter</h1>
        <p>
          <strong>bandter</strong> is a tree of blogs. Every band gets a branch, and on it they keep the
          <em>setlists</em> they played and the <em>banter</em> they said between songs, one entry per show.
          Superfans clap (on a scale of 1 to 11) and comment.
        </p>
        <p class="cta">
          <a class="button" href="/register">Register your band</a>
          <a class="button button-alt" href="${siteUrl('bestof', '/')}">See the best of bandter</a>
        </p>
      </section>

      <div class="columns">
        <section class="box recent">
          <h2>Fresh bandter</h2>
          ${recent.length
            ? recent.map((e) => entrySummary(e, { bandName: names.get(e.band) || e.band }))
            : html`<p class="empty">Nobody has posted yet. Be the first band on the tree.</p>`}
        </section>

        <aside class="box tree">
          <h2>The tree of blogs</h2>
          ${bands.length
            ? html`<ul class="tree-list">
                ${bands.map(
                  (b) => html`<li style="--band-hue: ${bandHue(b.slug)}">
                    <a href="/${b.slug}/">${b.name}</a>
                    <span class="tree-slug">/${b.slug}/</span>
                  </li>`,
                )}
              </ul>
              <p><a href="/bands">Full band list →</a></p>`
            : html`<p class="empty">No branches yet.</p>`}
        </aside>
      </div>`,
  });
}

export function bandsPage(c, { bands }) {
  return layout(c, {
    title: 'All bands',
    pageClass: 'page-bands',
    content: html`
      <section class="box">
        <h1>All bands on bandter</h1>
        <p>${plural(bands.length, 'registered and approved band')}. <a href="/register">Add yours.</a></p>
        ${bands.length
          ? html`<table class="data">
              <thead>
                <tr><th>Band</th><th>Address</th><th>Location</th><th>Formed</th><th>Entries</th></tr>
              </thead>
              <tbody>
                ${bands.map(
                  (b) => html`<tr>
                    <td><a href="/${b.slug}/">${b.name}</a></td>
                    <td><a href="/${b.slug}/">bandter.org/${b.slug}/</a></td>
                    <td>${b.locality}</td>
                    <td>${b.formed}</td>
                    <td>${b.entryCount || 0}</td>
                  </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="empty">No bands yet.</p>`}
      </section>`,
  });
}

/* ---------- registering ---------- */

/** The band-detail fields shared by registration and band settings. */
function bandFields(values, errors) {
  return html`
    ${field({ name: 'bandcampUrl', label: 'Bandcamp URL', value: values.bandcampUrl, error: errors.bandcampUrl, attrs: { placeholder: 'yourband.bandcamp.com', maxlength: LIMITS.url } })}
    ${field({ name: 'websiteUrl', label: 'Website URL', value: values.websiteUrl, error: errors.websiteUrl, attrs: { maxlength: LIMITS.url } })}
    ${field({ name: 'formed', label: 'Formation date', value: values.formed, error: errors.formed, hint: 'A year is fine. So is “summer 1994”.', attrs: { maxlength: LIMITS.formed } })}
    ${field({ name: 'locality', label: 'Current locality', value: values.locality, error: errors.locality, attrs: { placeholder: 'City, State / Country', maxlength: LIMITS.locality } })}
    ${field({ name: 'memberCount', label: 'Number of band members', type: 'number', value: values.memberCount, error: errors.memberCount, attrs: { min: 1, max: 999 } })}
    ${field({ name: 'memberNames', label: 'Band member names', type: 'textarea', value: values.memberNames, error: errors.memberNames, hint: 'One per line.', attrs: { rows: 4 } })}
    ${field({ name: 'adminEmails', label: 'Additional band admin e-mail addresses', type: 'textarea', value: values.adminEmails, error: errors.adminEmails, hint: 'One per line. These Google accounts will also be able to post for the band. Never shown publicly.', attrs: { rows: 3 } })}`;
}

export function registerPage(c, { values, errors }) {
  return layout(c, {
    title: 'Register your band',
    pageClass: 'page-register',
    content: html`
      <section class="box">
        <h1>Register your band</h1>
        <p>
          Only the band name and slug are required, but the more you fill in, the easier it is to confirm
          you’re really the band, and the faster you’ll be approved. A human reviews every request.
        </p>
        ${errors.form ? html`<p class="error" role="alert">${errors.form}</p>` : ''}
        <form method="post" action="/register" class="form">
          ${field({ name: 'name', label: 'Band name', value: values.name, error: errors.name, required: true, attrs: { maxlength: LIMITS.bandName } })}
          ${field({ name: 'slug', label: 'Preferred slug', value: values.slug, error: errors.slug, required: true, hint: 'Your blog’s address: bandter.org/your-slug/. Lowercase letters, numbers and dashes. It can’t be changed later.', attrs: { pattern: '[a-z][a-z0-9\\-]{1,31}', maxlength: 32, autocapitalize: 'none', spellcheck: 'false', 'data-slug-preview': true } })}
          ${bandFields(values, errors)}
          <p class="form-actions"><button type="submit" class="button">Send registration request</button></p>
        </form>
      </section>`,
  });
}

export function bandSettingsPage(c, { band, values, errors, saved }) {
  const v = values || band;
  return layout(c, {
    title: `Band settings · ${band.name}`,
    pageClass: 'page-band-settings',
    hue: bandHue(band.slug),
    content: html`
      <section class="box">
        <p class="crumbs"><a href="/${band.slug}/">← ${band.name}</a></p>
        <h1>Band settings</h1>
        ${saved ? html`<p class="notice" role="status">Saved.</p>` : ''}
        <form method="post" action="/${band.slug}/settings" class="form">
          ${field({ name: 'name', label: 'Band name', value: v.name, error: errors.name, required: true, attrs: { maxlength: LIMITS.bandName } })}
          ${field({ name: 'slug', label: 'Slug', value: band.slug, hint: `bandter.org/${band.slug}/ — the address can’t be changed.`, attrs: { readonly: true, disabled: true } })}
          ${bandFields(v, errors)}
          <p class="form-actions"><button type="submit" class="button">Save settings</button></p>
        </form>
      </section>`,
  });
}

/* ---------- the signed-in fan's page, and public fan profiles ---------- */

const STATUS_LABEL = { pending: 'Pending approval', approved: 'Approved', rejected: 'Not approved' };

export function mePage(c, { bands, registrations, justRegistered, fanNameError, fanNameTried }) {
  const user = c.get('user');
  return layout(c, {
    title: 'Your stuff',
    pageClass: 'page-me',
    content: html`
      ${justRegistered
        ? html`<p class="notice" role="status">Thanks! Your registration request is in. It’s <strong>pending approval</strong>; this page will show when it’s live.</p>`
        : ''}
      <section class="box">
        <h1>Your stuff</h1>
        <p>You’re signed in as the superfan <a href="/fan/${user.fanName}"><strong>${user.fanName}</strong></a>. <a href="/fan/${user.fanName}">View your public profile</a>.</p>
        <form method="post" action="/me/fan-name" class="form form-inline">
          ${field({ name: 'fanName', label: 'Fan name', value: fanNameTried ?? user.fanName, error: fanNameError, hint: 'Shown next to your comments and claps. 3–32 lowercase letters, numbers, dashes, underscores.', attrs: { maxlength: 32, autocapitalize: 'none', spellcheck: 'false' } })}
          <p class="form-actions"><button type="submit" class="button">Change fan name</button></p>
        </form>
      </section>

      <section class="box">
        <h2>Your bands</h2>
        ${bands.length
          ? html`<ul class="my-bands">
              ${bands.map(
                (b) => html`<li>
                  <a href="/${b.slug}/"><strong>${b.name}</strong></a> ${b.status === 'suspended' ? html`<span class="tag tag-bad">suspended</span>` : ''}
                  — <a href="/${b.slug}/new">new entry</a> · <a href="/${b.slug}/drafts">drafts</a> · <a href="/${b.slug}/settings">settings</a>
                </li>`,
              )}
            </ul>`
          : html`<p class="empty">You don’t run any band blogs yet. <a href="/register">Register your band.</a></p>`}
      </section>

      ${registrations.length
        ? html`<section class="box">
            <h2>Your registration requests</h2>
            <table class="data">
              <thead><tr><th>Band</th><th>Address</th><th>Sent</th><th>Status</th></tr></thead>
              <tbody>
                ${registrations.map(
                  (r) => html`<tr>
                    <td>${r.name}</td>
                    <td>bandter.org/${r.slug}/</td>
                    <td>${stamp(r.createdAt)}</td>
                    <td><span class="tag tag-${r.status}">${STATUS_LABEL[r.status] || r.status}</span>${r.note ? html` <span class="hint">“${r.note}”</span>` : ''}</td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </section>`
        : ''}`,
  });
}

export function fanPage(c, { fan, claps, comments }) {
  const totalClaps = claps.reduce((sum, clap) => sum + clap.value, 0);
  return layout(c, {
    title: fan.fanName,
    pageClass: 'page-fan',
    content: html`
      <section class="box fan-profile">
        <table class="fan-facts">
          <tbody>
            <tr><th scope="row">superfan:</th><td><h1>${fan.fanName}</h1></td></tr>
            <tr><th scope="row">since:</th><td>${stamp(fan.createdAt)}</td></tr>
            <tr><th scope="row">claps given:</th><td>${totalClaps} across ${plural(claps.length, 'entry', 'entries')}</td></tr>
            <tr><th scope="row">comments:</th><td>${comments.length}</td></tr>
          </tbody>
        </table>
      </section>

      <section class="box" id="claps">
        <h2>Claps</h2>
        ${claps.length
          ? html`<ol class="fan-list">
              ${claps.map(
                (clap) => html`<li>
                  <span class="claps-given">${plural(clap.value, 'clap')}</span>
                  for <a href="/${clap.band}/${clap.slug}">${clap.entryTitle}</a>
                  <span class="fan-list-meta">(<a href="/${clap.band}/">/${clap.band}/</a>, show of ${shortDate(clap.showDate)}) · ${stamp(clap.updatedAt)}</span>
                </li>`,
              )}
            </ol>`
          : html`<p class="empty">No claps yet.</p>`}
      </section>

      <section class="box" id="comments">
        <h2>Comments</h2>
        ${comments.length
          ? html`<ol class="fan-list">
              ${comments.map(
                (comment) => html`<li>
                  <span class="fan-list-meta">${stamp(comment.createdAt)} on <a href="/${comment.band}/${comment.slug}#comment-${comment.id}">${comment.entryTitle}</a></span>
                  <p class="comment-body">${comment.body}</p>
                </li>`,
              )}
            </ol>`
          : html`<p class="empty">No comments yet.</p>`}
      </section>`,
  });
}

/* ---------- a band's blog ---------- */

export function bandPage(c, { band, entries, years, page, year, hasMore, canEdit }) {
  const pageUrl = (p) => `/${band.slug}/?${new URLSearchParams({ ...(year ? { year } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`.replace(/\?$/, '');
  return layout(c, {
    title: band.name,
    pageClass: 'page-band',
    hue: bandHue(band.slug),
    head: html`<link rel="alternate" type="application/atom+xml" title="${band.name} on bandter" href="/${band.slug}/feed.xml">`,
    content: html`
      <header class="band-banner">
        <h1><a href="/${band.slug}/">${band.name}</a></h1>
        <p class="band-address">bandter.org/${band.slug}/${band.status === 'suspended' ? html` <span class="tag tag-bad">suspended</span>` : ''}</p>
      </header>
      ${canEdit ? bandAdminLinks(band) : ''}

      <div class="columns">
        <section class="blog">
          ${year ? html`<p class="notice">Shows from ${year}. <a href="/${band.slug}/">Show all</a></p>` : ''}
          ${entries.length
            ? entries.map((e) => entrySummary(e))
            : html`<p class="empty box">${canEdit ? html`Nothing here yet. <a href="/${band.slug}/new">Write your first entry.</a>` : 'No entries yet.'}</p>`}
          ${page > 1 || hasMore
            ? html`<nav class="pager" aria-label="Pages">
                ${page > 1 ? html`<a href="${pageUrl(page - 1)}" rel="prev">← Newer shows</a>` : html`<span></span>`}
                <span>page ${page}</span>
                ${hasMore ? html`<a href="${pageUrl(page + 1)}" rel="next">Older shows →</a>` : html`<span></span>`}
              </nav>`
            : ''}
        </section>

        <aside class="sidebar">
          <section class="box">${bandDetails(band)}</section>
          ${years.length
            ? html`<section class="box">
                <h2>Archive</h2>
                <ul class="archive">
                  ${years.map((y) => html`<li><a href="/${band.slug}/?year=${y.year}"${y.year === year ? raw(' aria-current="true"') : ''}>${y.year}</a> (${y.count})</li>`)}
                </ul>
              </section>`
            : ''}
          <section class="box">
            <h2>Links</h2>
            <ul class="links">
              <li><a href="/${band.slug}/feed.xml">Atom feed</a></li>
              <li><a href="/bands">Other bands</a></li>
            </ul>
          </section>
        </aside>
      </div>`,
  });
}

function clapOMeter(c, { band, entry, myClaps, canClap }) {
  const user = c.get('user');
  const url = `/${band.slug}/${entry.slug}`;
  let control;
  if (entry.status !== 'published') {
    control = html`<p class="hint">Claps open once this entry is published.</p>`;
  } else if (!user) {
    control = html`<p><a href="${loginUrl(c)}">Sign in</a> to clap for this.</p>`;
  } else if (!canClap) {
    control = html`<p class="hint">You’re in the band. No clapping for yourself.</p>`;
  } else {
    control = html`
      <form method="post" action="${url}/clap" class="clap-form">
        <fieldset>
          <legend>${myClaps ? `You gave this ${plural(myClaps, 'clap')}. Change it?` : 'How many claps? (it goes to 11)'}</legend>
          <div class="clap-scale">
            ${Array.from({ length: 11 }, (_, i) => i + 1).map(
              (n) => html`<label class="clap-step"><input type="radio" name="claps" value="${n}"${n === myClaps ? raw(' checked') : ''} required><span>${n}</span></label>`,
            )}
          </div>
          <button type="submit" class="button">Clap</button>
        </fieldset>
      </form>`;
  }
  return html`
    <section class="box claps" id="claps">
      <h3>Clap-o-meter</h3>
      <p class="clap-total"><strong>${entry.clapTotal || 0}</strong> ${entry.clapTotal === 1 ? 'clap' : 'claps'} from ${plural(entry.clapCount || 0, 'superfan')}</p>
      ${control}
    </section>`;
}

export function entryPage(c, { band, entry, comments, myClaps, canEdit, canClap, commentError, commentDraft }) {
  const user = c.get('user');
  const url = `/${band.slug}/${entry.slug}`;
  const isDraft = entry.status !== 'published';
  return layout(c, {
    title: `${entry.title} · ${band.name}`,
    pageClass: 'page-entry',
    hue: bandHue(band.slug),
    content: html`
      <header class="band-banner band-banner-small">
        <p class="band-name"><a href="/${band.slug}/">${band.name}</a></p>
      </header>
      ${canEdit
        ? html`<nav class="band-admin" aria-label="Band admin">
            ${isDraft ? html`<strong class="tag tag-pending">Draft — only the band can see this</strong>` : ''}
            <a href="${url}/edit">Edit this entry</a>
            <a href="/${band.slug}/drafts">Drafts</a>
          </nav>`
        : ''}

      <article class="box entry">
        <p class="entry-date"><time datetime="${entry.showDate}">${longDate(entry.showDate)}</time></p>
        <h2 class="entry-title">${entry.title}</h2>
        ${where(entry) ? html`<p class="entry-where">${where(entry)}</p>` : ''}
        ${setlistHtml(entry.setlist)}
        ${entry.body ? html`<section class="banter"><h3>Banter</h3>${raw(renderBanter(entry.body))}</section>` : ''}
        <p class="entry-footer">
          posted by <a href="/${band.slug}/">${band.name}</a>${entry.publishedAt ? html` on <time datetime="${iso(entry.publishedAt)}">${stamp(entry.publishedAt)}</time>` : ''}
          ${entry.version > 1
            ? html` · edited — <a href="${url}/history">view history (${plural(entry.version, 'version')})</a>`
            : entry.version === 1 ? html` · <a href="${url}/history">history</a>` : ''}
        </p>
      </article>

      ${clapOMeter(c, { band, entry, myClaps, canClap })}

      <section class="box comments" id="comments">
        <h3>${plural(comments.length, 'comment')}</h3>
        ${comments.map(
          (comment) => html`
            <div class="comment" id="comment-${comment.id}">
              <p class="comment-head">
                <a href="/fan-id/${comment.uid}" class="comment-author">${comment.fanName}</a>
                <time datetime="${iso(comment.createdAt)}">${stamp(comment.createdAt)}</time>
                ${user && (canEdit || user.uid === comment.uid)
                  ? html`<form method="post" action="/comments/${comment.id}/delete" class="inline-form"><button type="submit" class="linkish">delete</button></form>`
                  : ''}
              </p>
              <p class="comment-body">${comment.body}</p>
            </div>`,
        )}
        ${isDraft
          ? ''
          : user
            ? html`<form method="post" action="${url}/comments" class="form comment-form">
                ${field({ name: 'body', label: `Comment as ${user.fanName}`, type: 'textarea', value: commentDraft, error: commentError, required: true, attrs: { rows: 4, maxlength: LIMITS.comment } })}
                <p class="form-actions"><button type="submit" class="button">Post comment</button></p>
              </form>`
            : html`<p><a href="${loginUrl(c)}">Sign in</a> to comment.</p>`}
      </section>`,
  });
}

/* ---------- writing ---------- */

export function editorPage(c, { band, entry, values, errors, saved }) {
  const isNew = !entry;
  const isPublished = entry?.status === 'published';
  const action = isNew ? `/${band.slug}/new` : `/${band.slug}/${entry.slug}/edit`;
  return layout(c, {
    title: isNew ? `New entry · ${band.name}` : `Edit: ${entry.title}`,
    pageClass: 'page-editor',
    hue: bandHue(band.slug),
    scripts: html`<script src="/static/js/editor.js" defer></script>`,
    content: html`
      <section class="box">
        <p class="crumbs"><a href="/${band.slug}/">← ${band.name}</a> · <a href="/${band.slug}/drafts">drafts</a></p>
        <h1>${isNew ? 'New entry' : isPublished ? 'Edit published entry' : 'Edit draft'}</h1>
        ${saved ? html`<p class="notice" role="status">Draft saved. <a href="/${band.slug}/${entry.slug}">Preview it</a></p>` : ''}
        ${isPublished ? html`<p class="hint">This entry is live. Updating it keeps the old version in its public <a href="/${band.slug}/${entry.slug}/history">history</a>.</p>` : ''}
        <form method="post" action="${action}" class="form editor">
          ${field({ name: 'showDate', label: 'Show date', type: 'date', value: values.showDate, error: errors.showDate, required: true, hint: 'The date of the show. You always set this yourself; nothing is time-stamped.' })}
          ${field({ name: 'title', label: 'Title', value: values.title, error: errors.title, required: true, attrs: { maxlength: LIMITS.title } })}
          <div class="field-row">
            ${field({ name: 'venue', label: 'Venue', value: values.venue, error: errors.venue, attrs: { maxlength: LIMITS.venue } })}
            ${field({ name: 'city', label: 'City', value: values.city, error: errors.city, attrs: { maxlength: LIMITS.city } })}
          </div>
          ${field({ name: 'setlist', label: 'Setlist', type: 'textarea', value: values.setlist, error: errors.setlist, hint: 'One song per line. End a line with a colon (“Encore:”) to make it a label.', attrs: { rows: 10, maxlength: LIMITS.setlist } })}
          <div class="editor-banter">
            <div class="toolbar" role="toolbar" aria-label="Formatting" data-toolbar-for="f-body">
              <button type="button" data-md="bold" title="Bold"><b>B</b></button>
              <button type="button" data-md="italic" title="Italic"><i>I</i></button>
              <button type="button" data-md="quote" title="Quote">“ ”</button>
              <button type="button" data-md="list" title="List">• list</button>
              <button type="button" data-md="link" title="Link">link</button>
            </div>
            ${field({ name: 'body', label: 'Banter', type: 'textarea', value: values.body, error: errors.body, hint: 'Markdown: **bold**, *italic*, > quote, - list, [text](https://link).', attrs: { rows: 14, maxlength: LIMITS.body, 'data-preview-source': true } })}
            <div class="preview">
              <h3>Preview</h3>
              <div class="banter" data-preview aria-live="polite"><p class="hint">Start typing and the preview shows up here.</p></div>
            </div>
          </div>
          <p class="form-actions">
            ${isPublished
              ? html`<button type="submit" name="action" value="publish" class="button">Update</button>
                  <button type="submit" name="action" value="unpublish" class="button button-alt">Unpublish (back to draft)</button>`
              : html`<button type="submit" name="action" value="save" class="button button-alt">Save draft</button>
                  <button type="submit" name="action" value="publish" class="button">Publish</button>`}
          </p>
        </form>
        ${!isNew && !isPublished && entry.version === 0
          ? html`<form method="post" action="/${band.slug}/${entry.slug}/delete" class="form-danger">
              <button type="submit" class="linkish">Delete this draft</button>
            </form>`
          : ''}
      </section>`,
  });
}

export function draftsPage(c, { band, drafts }) {
  return layout(c, {
    title: `Drafts · ${band.name}`,
    pageClass: 'page-drafts',
    hue: bandHue(band.slug),
    content: html`
      <section class="box">
        <p class="crumbs"><a href="/${band.slug}/">← ${band.name}</a></p>
        <h1>Drafts</h1>
        <p><a class="button" href="/${band.slug}/new">New entry</a></p>
        ${drafts.length
          ? html`<table class="data">
              <thead><tr><th>Show date</th><th>Title</th><th>Last saved</th><th></th></tr></thead>
              <tbody>
                ${drafts.map(
                  (d) => html`<tr>
                    <td>${shortDate(d.showDate)}</td>
                    <td><a href="/${band.slug}/${d.slug}/edit">${d.title}</a>${d.version > 0 ? html` <span class="tag">unpublished</span>` : ''}</td>
                    <td>${stamp(d.updatedAt)}</td>
                    <td><a href="/${band.slug}/${d.slug}">preview</a></td>
                  </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="empty">No drafts.</p>`}
      </section>`,
  });
}

/* ---------- version history ---------- */

export function historyPage(c, { band, entry, versions, shown, previous, changes }) {
  const url = `/${band.slug}/${entry.slug}`;
  return layout(c, {
    title: `History: ${entry.title}`,
    pageClass: 'page-history',
    hue: bandHue(band.slug),
    content: html`
      <section class="box">
        <p class="crumbs"><a href="${url}">← ${entry.title}</a> · <a href="/${band.slug}/">${band.name}</a></p>
        <h1>Version history</h1>
        <p>Every published version of this entry is kept. Nothing is quietly rewritten.</p>
        <table class="data versions">
          <thead><tr><th>Version</th><th>Saved</th><th>By</th><th></th></tr></thead>
          <tbody>
            ${versions.map(
              (v) => html`<tr${v.n === shown.n ? raw(' class="is-current" aria-current="true"') : ''}>
                <td><a href="${url}/history?v=${v.n}">v${v.n}</a>${v.n === entry.version ? ' (current)' : ''}</td>
                <td>${stamp(v.savedAt)}</td>
                <td>${v.savedByName || band.name}</td>
                <td><a href="${url}/history?v=${v.n}">${v.n > 1 ? `what changed in v${v.n}` : 'original'}</a></td>
              </tr>`,
            )}
          </tbody>
        </table>
      </section>

      ${changes
        ? html`<section class="box diff">
            <h2>What changed from v${previous.n} to v${shown.n}</h2>
            ${changes.length
              ? changes.map(
                  (change) => html`
                    <h3>${change.label}</h3>
                    <div class="diff-lines">
                      ${change.lines.map((line) =>
                        line.kind === 'add'
                          ? html`<ins class="diff-line">${line.text || ' '}</ins>`
                          : line.kind === 'del'
                            ? html`<del class="diff-line">${line.text || ' '}</del>`
                            : html`<span class="diff-line">${line.text || ' '}</span>`,
                      )}
                    </div>`,
                )
              : html`<p class="empty">No differences.</p>`}
          </section>`
        : ''}

      <article class="box entry entry-old">
        <h2>Version ${shown.n} as published</h2>
        <p class="entry-date"><time datetime="${shown.showDate}">${longDate(shown.showDate)}</time></p>
        <h3 class="entry-title">${shown.title}</h3>
        ${where(shown) ? html`<p class="entry-where">${where(shown)}</p>` : ''}
        ${setlistHtml(shown.setlist)}
        ${shown.body ? html`<section class="banter">${raw(renderBanter(shown.body))}</section>` : ''}
      </article>`,
  });
}
