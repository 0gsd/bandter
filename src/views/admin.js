// admin.bandter.org — one page: pending requests, all bands, recent comments.

import { siteUrl } from '../config.js';
import { stamp } from '../lib/dates.js';
import { html, layout, plural } from './common.js';

function registrationCard(r) {
  const row = (label, value) => html`<tr><th scope="row">${label}</th><td>${value || html`<span class="hint">—</span>`}</td></tr>`;
  const link = (url) => (url ? html`<a href="${url}" rel="nofollow noopener noreferrer" target="_blank">${url}</a>` : '');
  return html`
    <article class="request" id="request-${r.id}">
      <h3>${r.name} <span class="tree-slug">→ bandter.org/${r.slug}/</span></h3>
      <table class="details">
        <tbody>
          ${row('Requested by', r.requesterEmail)}
          ${row('Sent', stamp(r.createdAt))}
          ${row('Bandcamp', link(r.bandcampUrl))}
          ${row('Website', link(r.websiteUrl))}
          ${row('Formed', r.formed)}
          ${row('Locality', r.locality)}
          ${row('Members', r.memberCount ? String(r.memberCount) : '')}
          ${row('Member names', (r.memberNames || []).join(', '))}
          ${row('Extra admins', (r.adminEmails || []).join(', '))}
        </tbody>
      </table>
      <div class="request-actions">
        <form method="post" action="/registrations/${r.id}/approve" class="form form-inline">
          <label>Slug <input type="text" name="slug" value="${r.slug}" maxlength="32" pattern="[a-z][a-z0-9\\-]{1,31}"></label>
          <label>Note (optional) <input type="text" name="note" maxlength="500"></label>
          <button type="submit" class="button button-good">Approve</button>
        </form>
        <form method="post" action="/registrations/${r.id}/reject" class="form form-inline">
          <label>Reason (shown to requester) <input type="text" name="note" maxlength="500"></label>
          <button type="submit" class="button button-bad">Reject</button>
        </form>
      </div>
    </article>`;
}

export function adminPage(c, { pending, bands, comments, notice, error }) {
  const main = (path) => siteUrl('main', path);
  return layout(c, {
    title: 'Admin',
    pageClass: 'page-admin',
    content: html`
      ${notice ? html`<p class="notice" role="status">${notice}</p>` : ''}
      ${error ? html`<p class="error" role="alert">${error}</p>` : ''}

      <section class="box">
        <h1>Pending registration requests (${pending.length})</h1>
        ${pending.length ? pending.map(registrationCard) : html`<p class="empty">Nothing waiting. Go play a show.</p>`}
      </section>

      <section class="box">
        <h2>Bands (${bands.length})</h2>
        ${bands.length
          ? html`<table class="data">
              <thead><tr><th>Band</th><th>Address</th><th>Admins</th><th>Entries</th><th>Status</th><th></th></tr></thead>
              <tbody>
                ${bands.map(
                  (b) => html`<tr>
                    <td>${b.name}</td>
                    <td><a href="${main(`/${b.slug}/`)}">/${b.slug}/</a></td>
                    <td>${(b.adminEmails || []).join(', ')}</td>
                    <td>${b.entryCount || 0}</td>
                    <td><span class="tag tag-${b.status}">${b.status}</span></td>
                    <td>
                      <form method="post" action="/bands/${b.slug}/status" class="inline-form">
                        <input type="hidden" name="status" value="${b.status === 'approved' ? 'suspended' : 'approved'}">
                        <button type="submit" class="button ${b.status === 'approved' ? 'button-bad' : 'button-good'}">${b.status === 'approved' ? 'Suspend' : 'Reinstate'}</button>
                      </form>
                    </td>
                  </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="empty">No bands yet.</p>`}
      </section>

      <section class="box">
        <h2>Recent comments (${plural(comments.length, 'shown', 'shown')})</h2>
        ${comments.length
          ? html`<table class="data">
              <thead><tr><th>When</th><th>Fan</th><th>On</th><th>Comment</th><th></th></tr></thead>
              <tbody>
                ${comments.map(
                  (comment) => html`<tr>
                    <td>${stamp(comment.createdAt)}</td>
                    <td><a href="${main(`/fan-id/${comment.uid}`)}">${comment.fanName}</a></td>
                    <td><a href="${main(`/${comment.band}/${comment.slug}#comment-${comment.id}`)}">${comment.entryTitle}</a></td>
                    <td class="comment-body">${comment.body}</td>
                    <td>
                      <form method="post" action="/comments/${comment.id}/delete" class="inline-form">
                        <button type="submit" class="button button-bad">Delete</button>
                      </form>
                    </td>
                  </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="empty">No comments yet.</p>`}
      </section>`,
  });
}
