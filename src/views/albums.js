// Albums: the self-shelf on a fan's profile and the year-end top lists.
// Every album here is a Bandcamp or Subvert release (see data/albums.js).

import { SOURCES } from '../lib/albums.js';
import { LIST_MIN, LIST_MAX } from '../data/year-lists.js';
import { stamp, iso } from '../lib/dates.js';
import { html, layout, siteTabs, box, avatar, plural, hueOf, fanBanner } from './common.js';

/* ========== shared pieces ========== */

/** Cover art, or a lettered square when we couldn't fetch any. */
function cover(album) {
  return album.cover
    ? html`<img class="album__cover" src="/covers/${album.albumId}.webp" width="320" height="320" alt="" loading="lazy">`
    : html`<span class="album__cover album__cover--blank" aria-hidden="true">${(album.title.match(/[a-z0-9]/i)?.[0] || '?').toUpperCase()}</span>`;
}

/**
 * The flag on a year-end list for an album that didn't come out that year:
 * "2011 BUT NEW TO ME". Empty for albums from the list's own year.
 */
function newToMe(album, listYear) {
  return album.year && album.year !== listYear
    ? html`<span class="newtome" title="Released in ${album.year}, not ${listYear}">${album.year} but new to me</span>`
    : '';
}

/** One album as a tile: cover, title, artist, where it lives. */
function albumTile(album, extra = '') {
  return html`
    <li class="album">
      <a href="${album.url}" rel="noopener nofollow" title="${album.title} by ${album.artist} on ${SOURCES[album.source]}">
        ${cover(album)}
        <span class="album__title">${album.title}</span>
      </a>
      <span class="album__artist">${album.artist}</span>
      <span class="album__source">${SOURCES[album.source]}</span>
      ${extra}
    </li>`;
}

/**
 * The "paste an album link" form. Shown as a pop-up (a :target, like the flier
 * lightbox) unless there's an error to report, when it is simply shown in place.
 * @param {object} f
 * @param {string} f.id        id of the pop-up, e.g. "add-album"
 * @param {string} f.action    where to post
 * @param {string} f.close     where the close link goes (the section behind it)
 * @param {string} f.heading
 * @param {unknown} f.note     a line under the heading
 * @param {string} [f.error]
 * @param {string} [f.value]   what they typed last time
 */
function albumForm({ id, action, close, heading, note, error, value }) {
  const form = html`
    <form class="modal__box" method="post" action="${action}">
      <input type="hidden" name="action" value="add">
      <h3 class="box__head">${heading}</h3>
      <div class="box__body">
        ${error ? html`<p class="notice notice--err">${error}</p>` : ''}
        <p><label for="${id}-url"><strong>Bandcamp or Subvert link</strong></label></p>
        <p><input type="url" id="${id}-url" name="url" value="${value || ''}" required maxlength="300" inputmode="url" placeholder="https://artist.bandcamp.com/album/its-name"></p>
        <p class="small muted">${note}</p>
        <p class="form__actions">
          <button class="btn btn--primary" type="submit">Look it up &amp; add</button>
          ${error ? '' : html`<a class="btn" href="${close}">Cancel</a>`}
        </p>
      </div>
    </form>`;
  return error
    ? html`<div class="modal modal--inline" id="${id}">${form}</div>`
    : html`<div class="lightbox modal" id="${id}" role="dialog" aria-label="${heading}">
        <a class="lightbox__backdrop" href="${close}" aria-label="Close"></a>
        ${form}
      </div>`;
}

/* ========== the self-shelf (on a fan's profile) ========== */

/**
 * @param {object} s
 * @param {object} s.fan
 * @param {object[]} s.shelf      newest release year first
 * @param {boolean} s.isSelf      the fan is looking at their own profile
 * @param {string} [s.error]      why the last "add" didn't work
 * @param {string} [s.tried]      the link they tried
 */
export function shelfSection({ fan, shelf, isSelf, error, tried }) {
  const years = new Map();
  for (const album of shelf) years.set(album.year, [...(years.get(album.year) || []), album]);

  const removeButton = (album) => html`
    <form class="inline-form" method="post" action="/me/shelf">
      <input type="hidden" name="action" value="remove"><input type="hidden" name="albumId" value="${album.albumId}">
      <button class="linkbtn linkbtn--danger" type="submit">take off</button>
    </form>`;

  return html`
    <h2 class="subhead" id="shelf">Self-shelf (${shelf.length})</h2>
    ${isSelf
      ? html`<p><a class="btn btn--small btn--primary" href="#add-album">Add an album</a> <span class="small muted">Records you own, or just love. Anything on Bandcamp or Subvert.</span></p>
          ${albumForm({
            id: 'add-album',
            action: '/me/shelf',
            close: '#shelf',
            heading: 'Add to your self-shelf',
            note: 'We look the album up, check its release year, and file it under that year.',
            error,
            value: tried,
          })}`
      : ''}
    ${shelf.length
      ? [...years].map(([year, albums]) => html`
          <h3 class="datehead" id="shelf-${year}">${year} <small>${plural(albums.length, 'album')}</small></h3>
          <ul class="albums">${albums.map((album) => albumTile(album, isSelf ? removeButton(album) : ''))}</ul>`)
      : html`<p class="empty">${isSelf ? 'Nothing on your shelf yet. Add the first record.' : `${fan.fanName} hasn’t shelved anything yet.`}</p>`}`;
}

/** Profile teaser: this fan's posted year-end lists (and, to themselves, their draft). */
export function topListsTeaser({ fan, lists, isSelf, openYear }) {
  const shown = lists.filter((list) => list.posted || isSelf);
  const mine = isSelf && openYear && !lists.some((list) => list.year === openYear);
  if (!shown.length && !mine) return '';
  return html`
    <h2 class="subhead" id="top">Albums of the year</h2>
    <ul class="plainlist">
      ${mine ? html`<li><a class="btn btn--small btn--primary" href="/me/top">Make your ${openYear} list</a> <span class="small muted">Open until the end of December 31.</span></li>` : ''}
      ${shown.map((list) => html`<li>
        <a href="/fan/${fan.fanName}/top/${list.year}"><strong>Top ${list.albums.length} of ${list.year}</strong></a>
        <span class="small muted">${list.ranked ? 'ranked' : 'unranked'}${list.posted ? '' : ' · not posted yet (only you can see it)'}</span>
        ${list.albums.length ? html`<br><span class="small">${list.albums.slice(0, 3).map((a, i) => html`${i ? ', ' : ''}${a.title}`)}${list.albums.length > 3 ? ', …' : ''}</span>` : ''}
      </li>`)}
    </ul>`;
}

/* ========== year-end lists ========== */

/** The albums of a list: numbered when ranked, a grid when not. `controls(album, i)` adds editing buttons. */
function listAlbums(list, controls = () => '') {
  if (!list.albums.length) return html`<p class="empty">No albums yet.</p>`;
  return list.ranked
    ? html`<ol class="toplist">
        ${list.albums.map((album, i) => html`
          <li class="toplist__row">
            <span class="toplist__rank">${i + 1}</span>
            <a class="toplist__cover" href="${album.url}" rel="noopener nofollow">${cover(album)}</a>
            <span class="toplist__what"><a href="${album.url}" rel="noopener nofollow"><strong>${album.title}</strong></a><br>${album.artist} <span class="album__source">${SOURCES[album.source]}</span> ${newToMe(album, list.year)}</span>
            <span class="toplist__controls">${controls(album, i)}</span>
          </li>`)}
      </ol>`
    : html`<ul class="albums">${list.albums.map((album, i) => albumTile(album, html`${newToMe(album, list.year)}${controls(album, i)}`))}</ul>`;
}

/** A fan's posted list, for everyone. */
export function topListPage(c, { fan, list, isSelf, open }) {
  return layout(c, {
    title: `${fan.fanName}’s top albums of ${list.year} — bandter.org`,
    pageClass: 'page-toplist',
    hue: hueOf(fan.fanName),
    banner: fanBanner(fan),
    strip: siteTabs(),
    main: html`
      <h1 class="pagehead">Top ${list.albums.length} of ${list.year} <small>&mdash; ${list.ranked ? 'ranked' : 'in no particular order'}, by <a href="/fan/${fan.fanName}">${fan.fanName}</a></small></h1>
      ${list.posted ? '' : html`<p class="notice notice--pending"><strong>Not posted yet.</strong> Only you can see this. <a href="/me/top">Finish it</a>.</p>`}
      ${isSelf && open ? html`<p><a class="btn btn--small" href="/me/top">Edit this list</a> <span class="small muted">You can change it until the end of December 31.</span></p>` : ''}
      ${listAlbums(list)}
      <p class="small muted">${list.posted ? html`Posted <time datetime="${iso(list.postedAt)}">${stamp(list.postedAt)}</time>. ` : ''}${list.albums.some((a) => a.year !== list.year)
        ? html`Albums marked <span class="newtome">but new to me</span> came out in another year; the rest are from ${list.year}. `
        : html`Every album here came out in ${list.year}. `}Release years are checked against each album&rsquo;s own page. Lists are made in December and locked on January 1.</p>
      <p><a href="/fan/${fan.fanName}">&laquo; ${fan.fanName}&rsquo;s profile</a></p>`,
  });
}

/** The signed-in fan's own lists: this December's editor, and the locked ones. */
export function myTopPage(c, { openYear, list, past, error, tried, newToMe: flagged }) {
  const user = c.get('user');
  const action = `/me/top/${openYear}`;
  const button = (name, label, { kind = '', fields = {} } = {}) => html`
    <form class="inline-form" method="post" action="${action}">
      <input type="hidden" name="action" value="${name}">
      ${Object.entries(fields).map(([key, value]) => html`<input type="hidden" name="${key}" value="${value}">`)}
      <button class="btn btn--small${kind ? ` btn--${kind}` : ''}" type="submit">${label}</button>
    </form>`;
  const controls = (album, i) => html`
    ${list.ranked && i > 0 ? button('up', '↑', { fields: { albumId: album.albumId } }) : ''}
    ${list.ranked && i < list.albums.length - 1 ? button('down', '↓', { fields: { albumId: album.albumId } }) : ''}
    ${button('remove', 'Remove', { kind: 'danger', fields: { albumId: album.albumId } })}`;

  let editor;
  if (!openYear) {
    editor = html`<p class="empty">Year-end lists open on December 1 and lock at the end of December 31. Come back then.</p>`;
  } else if (!list) {
    editor = html`
      <p class="lede">Your top ${LIST_MIN} to ${LIST_MAX} albums of ${openYear}, from Bandcamp or Subvert. You get one a year.</p>
      <form class="form" method="post" action="${action}">
        <input type="hidden" name="action" value="start">
        <div class="field">
          <span class="field__label">Ranked?</span>
          <p><label><input type="radio" name="ranked" value="1" checked> Ranked, 1 is the best</label></p>
          <p><label><input type="radio" name="ranked" value="0"> Unranked, in no particular order</label></p>
          <p class="field__hint">You can change your mind until it locks.</p>
        </div>
        <p class="form__actions"><button class="btn btn--primary" type="submit">Start my ${openYear} list</button></p>
      </form>`;
  } else {
    const count = list.albums.length;
    const outsider = flagged ? list.albums.find((a) => a.albumId === flagged && a.year !== openYear) : null;
    editor = html`
      <p>
        <span class="status status--${list.posted ? 'approved' : 'pending'}">${list.posted ? 'posted' : 'not posted'}</span>
        <strong>${count}</strong> of ${LIST_MIN}&ndash;${LIST_MAX} albums &middot; ${list.ranked ? 'ranked' : 'unranked'}
        ${button('ranked', list.ranked ? 'Make it unranked' : 'Make it ranked', { fields: { ranked: list.ranked ? '0' : '1' } })}
      </p>
      ${error && !tried ? html`<p class="notice notice--err">${error}</p>` : ''}
      ${outsider
        ? html`<p class="notice notice--pending"><strong>Heads up: that one isn&rsquo;t from ${openYear}.</strong> &ldquo;${outsider.title}&rdquo; came out in ${outsider.year}. It&rsquo;s on your list, flagged <span class="newtome">${outsider.year} but new to me</span> for everyone to see. That&rsquo;s allowed; it&rsquo;s just not the usual. Remove it below if you didn&rsquo;t mean to.</p>`
        : ''}
      ${count < LIST_MAX
        ? html`<p><a class="btn btn--small btn--primary" href="#add-album">Add an album</a> <span class="small muted">Normally a ${openYear} release. Older ones are allowed but get flagged &ldquo;but new to me&rdquo;. It doesn&rsquo;t need to be on your shelf.</span></p>
            ${albumForm({
              id: 'add-album',
              action,
              close: '#list',
              heading: `Add to your ${openYear} list`,
              note: `We look the album up and check its release year. If it isn’t ${openYear}, it still goes on, flagged “[year] but new to me”.`,
              error: tried ? error : '',
              value: tried,
            })}`
        : html`<p class="small muted">That&rsquo;s ${LIST_MAX}, the most a list holds.</p>`}
      <div id="list">${listAlbums(list, controls)}</div>
      <p class="form__actions">
        ${list.posted
          ? html`<a class="btn" href="/fan/${user.fanName}/top/${openYear}">View it as others see it</a>`
          : count >= LIST_MIN
            ? button('post', `Post my ${openYear} list`, { kind: 'primary' })
            : html`<span class="small muted">Add ${plural(LIST_MIN - count, 'more album')} and you can post it.</span>`}
      </p>
      <p class="small muted">${list.posted ? 'It’s public on your profile.' : 'Nobody else can see it until you post it.'} You can keep changing it until the end of December 31 (New York time). Then it locks for good.</p>
      <form method="post" action="${action}" class="form-danger">
        <input type="hidden" name="action" value="delete">
        <p><button class="linkbtn linkbtn--danger" type="submit">Delete my whole ${openYear} list</button></p>
      </form>`;
  }

  return layout(c, {
    title: 'Your albums of the year — bandter.org',
    pageClass: 'page-mytop',
    strip: siteTabs(),
    main: html`
      <h1 class="pagehead">Albums of the year <small>&mdash; ${openYear ? `your ${openYear} list` : 'closed until December'}</small></h1>
      ${editor}

      ${past.length
        ? html`<h2 class="subhead">Earlier years</h2>
            <div class="tablewrap"><table class="datatable"><tbody>
              ${past.map((old) => html`<tr>
                <td><a href="/fan/${user.fanName}/top/${old.year}"><strong>Top ${old.albums.length} of ${old.year}</strong></a> <span class="status status--${old.posted ? 'approved' : 'draft'}">${old.posted ? 'locked' : 'never posted'}</span></td>
                <td class="nowrap right">
                  <form class="inline-form" method="post" action="/me/top/${old.year}">
                    <input type="hidden" name="action" value="delete">
                    <button class="btn btn--small btn--danger" type="submit">Delete</button>
                  </form>
                </td>
              </tr>`)}
            </tbody></table></div>
            <p class="small muted">Locked lists can&rsquo;t be changed. Deleting one is permanent: that year can&rsquo;t be redone.</p>`
        : ''}`,
    side: html`
      ${box(
        'How it works',
        html`<ol>
          <li>From December 1, start your list and say whether it is ranked.</li>
          <li>Add ${LIST_MIN} to ${LIST_MAX} albums by pasting their Bandcamp or Subvert links. We check each one&rsquo;s release year; anything not from this year is flagged &ldquo;but new to me&rdquo;.</li>
          <li>Post it. It shows on your profile.</li>
          <li>Adjust it until the end of December 31. Then it is locked for good.</li>
        </ol>`,
      )}
      ${box('You', html`<p>${avatar(user.fanName, { small: true })} <a href="/fan/${user.fanName}">${user.fanName}</a></p><p class="small"><a href="/fan/${user.fanName}#shelf">Your self-shelf</a></p>`)}`,
  });
}
