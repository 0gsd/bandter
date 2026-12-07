// admin.bandter.org — one page: pending requests, all bands, reported recordings, recent comments.

import { siteUrl } from '../config.js';
import { stamp, iso } from '../lib/dates.js';
import { REPORT_REASONS } from '../data/recordings.js';
import { html, layout } from './common.js';

const dash = html`<span class="muted">&mdash;</span>`;

function requestCard(r, fanNames) {
  const row = (label, value) => html`<tr><th scope="row">${label}</th><td>${value || dash}</td></tr>`;
  const link = (url) => (url ? html`<a href="${url}" rel="noopener nofollow noreferrer" target="_blank">${url}</a>` : '');
  const fan = fanNames.get(r.requesterUid);
  return html`
    <article class="reqcard" id="request-${r.id}">
      <h3 class="reqcard__head"><span>${r.name} &rarr; <code>bandter.org/${r.slug}/</code></span> <span class="status status--pending">pending</span></h3>
      <div class="reqcard__body">
        <table class="details">
          ${row('Band name', r.name)}
          ${row('Preferred slug', html`<code>${r.slug}</code>`)}
          ${row('Requested by', html`${r.requesterEmail}${fan ? html` <span class="small muted">(fan: <a href="${siteUrl('main', `/fan/${fan}`)}">${fan}</a>)</span>` : ''}`)}
          ${row('Submitted', html`<time datetime="${iso(r.createdAt)}">${stamp(r.createdAt)}</time>`)}
          ${row('Bandcamp / Subvert', link(r.bandcampUrl))}
          ${row('Website URL', link(r.websiteUrl))}
          ${row('Formation date', r.formed)}
          ${row('Current locality', r.locality)}
          ${row('Members', r.memberCount ? String(r.memberCount) : '')}
          ${row('Member names', r.memberNames?.length ? r.memberNames.map((name, i) => html`${i ? html`<br>` : ''}${name}`) : '')}
          ${row('Extra admin e-mails', r.adminEmails?.length ? r.adminEmails.map((email, i) => html`${i ? html`<br>` : ''}${email}`) : '')}
        </table>
        <form class="reqcard__decide" method="post" action="/registrations/${r.id}">
          <label for="slug-${r.id}">Slug to approve <span class="small muted">(change it only if theirs won&rsquo;t do)</span></label>
          <input type="text" id="slug-${r.id}" name="slug" value="${r.slug}" maxlength="32" pattern="[a-z][a-z0-9\\-]{1,31}">
          <label for="note-${r.id}">Note to the requester <span class="small muted">(optional, shown on their &ldquo;your stuff&rdquo; page)</span></label>
          <textarea id="note-${r.id}" name="note" rows="3" maxlength="500"></textarea>
          <button class="btn btn--ok" type="submit" name="decision" value="approve">Approve</button>
          <button class="btn btn--danger" type="submit" name="decision" value="reject">Reject</button>
        </form>
      </div>
    </article>`;
}

export function adminPage(c, { pending, bands, comments, reports = [], fanNames, fanCount, notice, error }) {
  const user = c.get('user');
  const main = (path) => siteUrl('main', path);
  return layout(c, {
    title: 'bandter :: administration',
    pageClass: 'page-admin',
    banner: html`
      <div class="titlebar">
        <h1>bandter :: administration</h1>
        <p>signed in as ${user.email} &middot; ${bands.length} bands &middot; ${pending.length} pending &middot; ${fanCount} fans</p>
      </div>`,
    strip: html`
      <nav class="strip tabs" aria-label="Admin sections">
        <ul>
          <li><a href="#pending" aria-current="page">Pending registrations <span class="count">${pending.length}</span></a></li>
          <li><a href="#bands">Bands</a></li>
          <li><a href="#recordings">Reported recordings <span class="count">${reports.length}</span></a></li>
          <li><a href="#comments">Recent comments</a></li>
          <li><a href="${main('/')}">&laquo; bandter.org</a></li>
        </ul>
      </nav>`,
    main: html`
      ${notice ? html`<p class="notice notice--ok">${notice}</p>` : ''}
      ${error ? html`<p class="notice notice--err">${error}</p>` : ''}

      <h2 class="subhead" id="pending">Pending registration requests <span class="count">${pending.length}</span></h2>
      ${pending.length ? pending.map((r) => requestCard(r, fanNames)) : html`<p class="empty">No pending requests. Go outside.</p>`}

      <h2 class="subhead" id="bands">All bands</h2>
      ${bands.length
        ? html`<div class="tablewrap">
            <table class="datatable">
              <thead><tr><th scope="col">Band</th><th scope="col">Slug</th><th scope="col">Admins</th><th scope="col" class="num">Entries</th><th scope="col">Approved</th><th scope="col">Status</th><th scope="col"><span class="visually-hidden">Suspend</span></th></tr></thead>
              <tbody>
                ${bands.map(
                  (b) => html`<tr>
                    <td><a href="${main(`/${b.slug}/`)}">${b.name}</a></td><td><code>${b.slug}</code></td>
                    <td>${(b.adminEmails || []).map((email, i) => html`${i ? html`<br>` : ''}${email}`)}</td>
                    <td class="num">${b.entryCount || 0}</td><td class="nowrap">${iso(b.createdAt).slice(0, 10)}</td>
                    <td><span class="status status--${b.status}">${b.status}</span></td>
                    <td><form class="inline-form" method="post" action="/bands/${b.slug}/status">${b.status === 'approved'
                      ? html`<button class="btn btn--small btn--danger" type="submit" name="status" value="suspended">Suspend</button>`
                      : html`<button class="btn btn--small btn--ok" type="submit" name="status" value="approved">Unsuspend</button>`}</form></td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>
          <p class="small">Suspending hides a band&rsquo;s blog and entries from everyone but site admins. Nothing is deleted.</p>`
        : html`<p class="empty">No bands yet.</p>`}

      <h2 class="subhead" id="recordings">Reported recordings <span class="count">${reports.length}</span></h2>
      ${reports.length
        ? html`<div class="tablewrap">
            <table class="datatable">
              <thead><tr><th scope="col">When</th><th scope="col">Fan</th><th scope="col">On</th><th scope="col">Problem</th><th scope="col"><span class="visually-hidden">Remove</span></th></tr></thead>
              <tbody>
                ${reports.map(
                  (report) => html`<tr>
                    <td class="nowrap"><time datetime="${iso(report.createdAt)}">${stamp(report.createdAt)}</time></td>
                    <td><a href="${main(`/fan-id/${report.uid}`)}">${report.fanName}</a></td>
                    <td><a href="${main(`/${report.band}/${report.slug}#recording`)}">${report.band} / ${report.slug.slice(0, 10)}</a></td>
                    <td>${REPORT_REASONS[report.reason]}${report.note ? html`: ${report.note}` : ''}</td>
                    <td><form class="inline-form" method="post" action="/recordings/remove"><input type="hidden" name="band" value="${report.band}"><input type="hidden" name="slug" value="${report.slug}"><button class="btn btn--small btn--danger" type="submit">Remove recording</button></form></td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>
          <p class="small">Fans reporting that a show&rsquo;s video or audio won&rsquo;t play or isn&rsquo;t that show. The band sees these too and can fix the link; removing it here takes the player off the entry.</p>`
        : html`<p class="empty">No reports waiting.</p>`}

      <h2 class="subhead" id="comments">Recent comments</h2>
      ${comments.length
        ? html`<div class="tablewrap">
            <table class="datatable">
              <thead><tr><th scope="col">When</th><th scope="col">Fan</th><th scope="col">On</th><th scope="col">Comment</th><th scope="col"><span class="visually-hidden">Delete</span></th></tr></thead>
              <tbody>
                ${comments.map(
                  (comment) => html`<tr>
                    <td class="nowrap"><time datetime="${iso(comment.createdAt)}">${stamp(comment.createdAt)}</time></td>
                    <td><a href="${main(`/fan-id/${comment.uid}`)}">${comment.fanName}</a></td>
                    <td><a href="${main(`/${comment.band}/${comment.slug}#comment-${comment.id}`)}">${comment.band} / ${comment.slug.slice(0, 10)}</a></td>
                    <td>${comment.body}</td>
                    <td><form class="inline-form" method="post" action="/comments/${comment.id}/delete"><button class="btn btn--small btn--danger" type="submit">Delete</button></form></td>
                  </tr>`,
                )}
              </tbody>
            </table>
          </div>`
        : html`<p class="empty">No comments yet.</p>`}`,
  });
}
