// The social bits: crowdmates (fan ↔ fan) and billmates (band ↔ band).
// Same furniture for both; see src/data/mates.js for how they work.

import { loginUrl } from '../auth.js';
import { stamp, iso } from '../lib/dates.js';
import { TAFLOC_MEANS } from '../data/mates.js';
import {
  html, layout, siteTabs, box, avatar, plural, hueOf, bandBanner, bandCrumbs,
} from './common.js';

/* ========== shared pieces ========== */

/** A grid of avatars with names underneath. `items` is [{ href, name }]. */
export function mateGrid(items, { wide = false } = {}) {
  return html`
    <ol class="top8${wide ? ' top8--wide' : ''}">
      ${items.map((item) => html`<li><a href="${item.href}">${avatar(item.name)}${item.name}</a></li>`)}
    </ol>`;
}

/**
 * A one-button form that changes a mate relationship.
 * @param {string} url      where to post
 * @param {'request'|'accept'|'remove'} action
 * @param {string} label    button text
 * @param {object} [opts]
 * @param {string} [opts.kind]    button modifier: primary | ok | danger
 * @param {Record<string,string>} [opts.fields]  extra hidden fields
 */
function mateButton(url, action, label, { kind = '', fields = {} } = {}) {
  return html`<form class="inline-form" method="post" action="${url}">
    <input type="hidden" name="action" value="${action}">
    ${Object.entries(fields).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`)}
    <button class="btn btn--small${kind ? ` btn--${kind}` : ''}" type="submit">${label}</button>
  </form>`;
}

const ERRORS = {
  limit: 'You have a lot of requests out already. Wait for some answers first.',
  self: 'You can’t add yourself.',
  unknown: 'That band isn’t on bandter (or isn’t approved yet).',
  taflocd: 'You TAFLOC’d them. Let them back in first if you have changed your mind.',
  early: 'TAFLOC is only for a third request, after you have already said no twice.',
};

/** The "TAFLOC?" button: spells itself out on hover, then goes to a confirmation page. */
function taflocLink(href) {
  return html`<a class="btn btn--small btn--danger tip" href="${href}" data-tip="${TAFLOC_MEANS}" aria-label="TAFLOC? ${TAFLOC_MEANS}">TAFLOC?</a>`;
}
const errorNotice = (code) => (code ? html`<p class="notice notice--err">${ERRORS[code] || 'That didn’t work.'}</p>` : '');

/**
 * The lists on a "manage your mates" page.
 * @param {object} lists
 * @param {{ id: string, name: string, href: string }[]} lists.incoming
 * @param {{ id: string, name: string, href: string }[]} lists.outgoing
 * @param {{ id: string, name: string, href: string }[]} lists.mates
 * @param {{ id: string, name: string, href: string }[]} lists.taflocd   who you have turned away for good
 * @param {Set<string>} lists.taflocable   ids in `incoming` asking for a third time
 * @param {(id: string, action: string, label: string, kind?: string) => unknown} button
 * @param {{ noun: string, empty: unknown, taflocUrl: (id: string) => string }} words
 */
function manageLists({ incoming, outgoing, mates, taflocd, taflocable }, button, { noun, empty, taflocUrl }) {
  const table = (rows, actions, note = () => '') => html`
    <div class="tablewrap">
      <table class="datatable">
        <tbody>
          ${rows.map(
            (row) => html`<tr>
              <td>${avatar(row.name, { small: true })} <a href="${row.href}"><strong>${row.name}</strong></a>${note(row)}</td>
              <td class="nowrap right">${actions(row)}</td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>`;

  return html`
    ${incoming.length
      ? html`<h2 class="subhead" id="requests">Requests waiting for you <span class="count">${incoming.length}</span></h2>
          ${table(
            incoming,
            (row) => html`${button(row.id, 'accept', 'Accept', 'ok')} ${button(row.id, 'remove', 'Decline', 'danger')}${taflocable.has(row.id) ? html` ${taflocLink(taflocUrl(row.id))}` : ''}`,
            (row) => (taflocable.has(row.id) ? html` <span class="small muted">&mdash; asking again after two no&rsquo;s</span>` : ''),
          )}`
      : ''}

    <h2 class="subhead" id="list">Your ${noun} (${mates.length})</h2>
    ${mates.length ? table(mates, (row) => button(row.id, 'remove', 'Remove', 'danger')) : html`<p class="empty">${empty}</p>`}

    ${outgoing.length
      ? html`<h2 class="subhead" id="sent">Requests you sent <span class="count">${outgoing.length}</span></h2>
          ${table(outgoing, (row) => html`<span class="status status--pending">waiting</span> ${button(row.id, 'remove', 'Cancel')}`)}`
      : ''}

    ${taflocd.length
      ? html`<h2 class="subhead" id="taflocd">TAFLOC&rsquo;d <span class="count">${taflocd.length}</span></h2>
          <p class="small muted">${TAFLOC_MEANS}. They can&rsquo;t ask again and can&rsquo;t see you, signed in or not. They aren&rsquo;t told.</p>
          ${table(taflocd, (row) => html`<span class="status status--rejected">TAFLOC&rsquo;d</span> ${button(row.id, 'untafloc', 'Let back in')}`)}`
      : ''}`;
}

/**
 * The "are you sure?" screen before a TAFLOC.
 * @param {object} page
 * @param {'crowdmate'|'billmate'} page.kind
 * @param {string} page.name      who is about to be turned away
 * @param {string} page.action    where the confirming form posts
 * @param {Record<string,string>} [page.fields]  extra hidden fields
 * @param {string} page.cancel    where "never mind" goes
 * @param {object} [page.band]    the band doing it (billmates)
 */
export function taflocPage(c, { kind, name, action, fields = {}, cancel, band }) {
  const forBand = kind === 'billmate';
  return layout(c, {
    title: `TAFLOC ${name}?`,
    pageClass: 'page-tafloc',
    ...(band ? { hue: hueOf(band.slug), banner: bandBanner(band), strip: bandCrumbs(band, { label: 'billmates', href: cancel }, { label: 'TAFLOC?' }) } : { strip: siteTabs() }),
    main: html`
      <div class="errorpage">
        <p class="errorpage__code" data-text="TAFLOC?" data-glitch>TAFLOC?</p>
        <h1 class="errorpage__title">${TAFLOC_MEANS}</h1>
        <p class="errorpage__text"><strong>${name}</strong> has asked to be your ${forBand ? `band’s billmate` : 'crowdmate'} again, after you said no twice. You can simply decline a third time. Or you can TAFLOC them.</p>
      </div>

      <h2 class="subhead">If you TAFLOC ${name}</h2>
      <ul>
        <li>This request is thrown out, and they can&rsquo;t send another.</li>
        ${forBand
          ? html`<li>The people who run ${name} can no longer see <strong>${band.name}</strong>&rsquo;s blog or anything on it: entries, setlists, history, feed.</li>`
          : html`<li>They can no longer see your profile, your comments, or you in anyone&rsquo;s crowdmates.</li>`}
        <li>Signing out doesn&rsquo;t get around it: their browser remembers who they are.</li>
        <li>They aren&rsquo;t told. To them, ${forBand ? 'the band' : 'you'} just isn&rsquo;t there.</li>
        <li>You can let them back in later from this ${forBand ? 'band’s billmates' : 'crowdmates'} page.</li>
      </ul>
      ${forBand ? html`<p class="notice">You are doing this <strong>as ${band.name}</strong>. It applies to the band, not to you as a fan.</p>` : ''}

      <form method="post" action="${action}">
        <input type="hidden" name="action" value="tafloc">
        ${Object.entries(fields).map(([key, value]) => html`<input type="hidden" name="${key}" value="${value}">`)}
        <p class="form__actions">
          <button class="btn btn--danger btn--big" type="submit">TAFLOC ${name}</button>
          <a class="btn" href="${cancel}">Never mind</a>
        </p>
      </form>`,
  });
}

/* ========== crowdmates (fans) ========== */

/** The add / accept / remove control on somebody's fan profile. */
export function crowdmateControl(c, fan, relationship, { canTafloc = false } = {}) {
  const user = c.get('user');
  const url = `/fan/${fan.fanName}/crowdmates`;
  if (!user) {
    return html`<p><a class="btn btn--small" href="${loginUrl(c)}">Sign in to add ${fan.fanName} as a crowdmate</a></p>`;
  }
  if (user.uid === fan.uid) {
    return html`<p class="small muted">This is you. <a href="/me/crowdmates">Manage your crowdmates</a></p>`;
  }
  switch (relationship) {
    case 'mates':
      return html`<p><span class="status status--approved">crowdmates</span> You and ${fan.fanName} are crowdmates. ${mateButton(url, 'remove', 'Remove')}</p>`;
    case 'outgoing':
      return html`<p><span class="status status--pending">request sent</span> Waiting for ${fan.fanName} to accept. ${mateButton(url, 'remove', 'Cancel request')}</p>`;
    case 'incoming':
      return html`<p><span class="status status--pending">wants in</span> ${fan.fanName} asked to be your crowdmate. ${mateButton(url, 'accept', 'Accept', { kind: 'ok' })} ${mateButton(url, 'remove', 'Decline', { kind: 'danger' })}${canTafloc ? html` ${taflocLink(`/fan/${fan.fanName}/tafloc`)}` : ''}</p>`;
    default:
      return html`<p>${mateButton(url, 'request', 'Add as a crowdmate', { kind: 'primary' })} <span class="small muted">They have to accept before it counts.</span></p>`;
  }
}

/**
 * The signed-in fan's crowdmates: requests, the list, and what they have been up to.
 * `feed` items are { kind: 'clap' | 'comment', at, fanName, band, slug, entryTitle, value?, body?, id? }.
 */
export function crowdmatesPage(c, { mates, incoming, outgoing, taflocd, taflocable, feed, bandNames, error }) {
  const user = c.get('user');
  const asRow = (fan) => ({ id: fan.fanName, name: fan.fanName, href: `/fan/${fan.fanName}` });
  const button = (fanName, action, label, kind) =>
    mateButton(`/fan/${fanName}/crowdmates`, action, label, { kind, fields: { back: '/me/crowdmates' } });
  const bandName = (slug) => bandNames.get(slug) || slug;

  return layout(c, {
    title: 'Your crowdmates — bandter.org',
    pageClass: 'page-crowdmates',
    strip: siteTabs(),
    main: html`
      <h1 class="pagehead">Your crowdmates <small>&mdash; the people you stand next to</small></h1>
      ${errorNotice(error)}

      ${manageLists(
        { incoming: incoming.map(asRow), outgoing: outgoing.map(asRow), mates: mates.map(asRow), taflocd: taflocd.map(asRow), taflocable },
        button,
        {
          noun: 'crowdmates',
          empty: html`Nobody yet. Find a fan in the comments under a show, open their profile, and press <em>Add as a crowdmate</em>.`,
          taflocUrl: (fanName) => `/fan/${fanName}/tafloc`,
        },
      )}

      <h2 class="subhead" id="feed">Where your crowdmates have been</h2>
      ${feed.length
        ? html`<ul class="plainlist">
            ${feed.map((item) => {
              const entry = html`<a href="/${item.band}/${item.slug}${item.kind === 'comment' ? `#comment-${item.id}` : '#claps'}">${item.entryTitle}</a>`;
              const who = html`<a href="/fan/${item.fanName}"><strong>${item.fanName}</strong></a>`;
              return item.kind === 'comment'
                ? html`<li>
                    <p class="comment__text">${item.body}</p>
                    <p class="small muted">${who} commented on ${entry} &middot; <a href="/${item.band}/">${bandName(item.band)}</a> &middot; <time datetime="${iso(item.at)}">${stamp(item.at)}</time></p>
                  </li>`
                : html`<li>
                    <p>${who} gave <strong>${plural(item.value, 'clap')}</strong> to ${entry}</p>
                    <p class="small muted"><a href="/${item.band}/">${bandName(item.band)}</a> &middot; <time datetime="${iso(item.at)}">${stamp(item.at)}</time></p>
                  </li>`;
            })}
          </ul>`
        : html`<p class="empty">${mates.length ? 'Your crowdmates have been quiet. Suspiciously quiet.' : 'Once you have crowdmates, their claps and comments show up here. Only you can see this list.'}</p>`}`,
    side: html`
      ${box(
        'How crowdmates work',
        html`<ol>
          <li>Either of you asks.</li>
          <li>The other one accepts.</li>
          <li>You show up on each other&rsquo;s profile, and here you can see where they have clapped and commented.</li>
        </ol>
        <p class="small muted">That is all it does. Nobody&rsquo;s stuff gets promoted anywhere.</p>`,
      )}
      ${box(
        'You',
        html`<p>${avatar(user.fanName, { small: true })} <a href="/fan/${user.fanName}">${user.fanName}</a></p>
          <p class="small muted">Crowdmates are between fans. Bands have their own list, <em>billmates</em>, run from each band&rsquo;s blog.</p>`,
      )}`,
  });
}

/* ========== billmates (bands) ========== */

/** Public sidebar box on a band's blog: who they share bills with. */
export function billmatesBox(band, mates, { canEdit }) {
  if (!mates.length && !canEdit) return '';
  return box(
    `${band.name}’s Billmates`,
    html`
      ${mates.length
        ? mateGrid(mates.map((b) => ({ href: `/${b.slug}/`, name: b.name })))
        : html`<p class="small muted">No billmates yet.</p>`}
      ${canEdit ? html`<p class="small"><a href="/${band.slug}/billmates">Manage billmates</a></p>` : ''}`,
  );
}

/**
 * Shown on a band's blog to someone who runs a *different* band: offer to
 * share a bill, as that band. `offers` is [{ myBand, relationship }].
 */
export function billmateOfferBox(band, offers) {
  if (!offers.length) return '';
  const here = `/${band.slug}/`;
  const line = ({ myBand, relationship }) => {
    const url = `/${myBand.slug}/billmates`;
    const fields = { other: band.slug, back: here };
    const as = html`<span class="small muted">as ${myBand.name}</span>`;
    switch (relationship) {
      case 'mates':
        return html`<li><span class="status status--approved">billmates</span> ${as} ${mateButton(url, 'remove', 'Remove', { fields })}</li>`;
      case 'outgoing':
        return html`<li><span class="status status--pending">request sent</span> ${as} ${mateButton(url, 'remove', 'Cancel', { fields })}</li>`;
      case 'incoming':
        return html`<li>${band.name} asked ${myBand.name} to be billmates. ${mateButton(url, 'accept', 'Accept', { kind: 'ok', fields })} ${mateButton(url, 'remove', 'Decline', { kind: 'danger', fields })}</li>`;
      default:
        return html`<li>${mateButton(url, 'request', 'Add as a billmate', { kind: 'primary', fields })} ${as}</li>`;
    }
  };
  return box('Shared a bill?', html`<ul class="plainlist">${offers.map(line)}</ul>`, 'admin');
}

/** Band admins: manage the band's billmates. */
export function billmatesPage(c, { band, mates, incoming, outgoing, taflocd, taflocable, candidates, error }) {
  const asRow = (b) => ({ id: b.slug, name: b.name, href: `/${b.slug}/` });
  const url = `/${band.slug}/billmates`;
  const button = (slug, action, label, kind) => mateButton(url, action, label, { kind, fields: { other: slug } });

  return layout(c, {
    title: `Billmates — ${band.name}`,
    pageClass: 'page-billmates',
    hue: hueOf(band.slug),
    banner: bandBanner(band),
    strip: bandCrumbs(band, { label: 'billmates' }),
    main: html`
      <h1 class="pagehead">Billmates <small>&mdash; bands ${band.name} has shared a bill with</small></h1>
      <p class="notice">You are doing this <strong>as ${band.name}</strong>. Requests come from the band; your fan name is not attached to any of it.</p>
      ${errorNotice(error)}

      ${manageLists(
        { incoming: incoming.map(asRow), outgoing: outgoing.map(asRow), mates: mates.map(asRow), taflocd: taflocd.map(asRow), taflocable },
        button,
        {
          noun: 'billmates',
          empty: 'No billmates yet. Ask a band you have played with.',
          taflocUrl: (slug) => `${url}/tafloc?other=${slug}`,
        },
      )}

      <h2 class="subhead" id="add">Ask a band</h2>
      ${candidates.length
        ? html`<form class="form" method="post" action="${url}">
            <input type="hidden" name="action" value="request">
            <div class="field">
              <label class="field__label" for="f-other">Band</label>
              <select id="f-other" name="other" required>
                <option value="">Pick a band&hellip;</option>
                ${candidates.map((b) => html`<option value="${b.slug}">${b.name} (bandter.org/${b.slug}/)</option>`)}
              </select>
              <p class="field__hint">They get a request on their own billmates page. It only counts once one of their admins accepts.</p>
            </div>
            <p class="form__actions"><button class="btn btn--primary" type="submit">Request billmates</button></p>
          </form>`
        : html`<p class="empty">There are no other bands to ask right now.</p>`}`,
    side: html`
      ${box(
        'How billmates work',
        html`<ol>
          <li>Either band asks.</li>
          <li>The other band accepts.</li>
          <li>You appear in each other&rsquo;s Billmates box.</li>
        </ol>
        <p class="small muted">Either band can undo it at any time.</p>`,
      )}`,
  });
}
