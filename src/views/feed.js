// Atom feed for a band's blog.

import { siteUrl } from '../config.js';
import { iso } from '../lib/dates.js';
import { renderBanter, parseSetlist } from '../lib/markdown.js';

const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function entryHtml(entry) {
  const songs = parseSetlist(entry.setlist);
  const setlist = songs.length
    ? `<p><strong>Setlist</strong></p><ol>${songs
        .filter((s) => s.type === 'song')
        .map((s) => `<li>${esc(s.text)}</li>`)
        .join('')}</ol>`
    : '';
  return setlist + renderBanter(entry.body);
}

export function bandFeed(band, entries) {
  const home = siteUrl('main', `/${band.slug}/`);
  const updated = iso(entries[0]?.updatedAt) || new Date(0).toISOString();
  const items = entries
    .map((e) => {
      const url = siteUrl('main', `/${band.slug}/${e.slug}`);
      const where = [e.venue, e.city].filter(Boolean).join(', ');
      return `  <entry>
    <id>${esc(url)}</id>
    <title>${esc(e.showDate)} — ${esc(e.title)}</title>
    <link href="${esc(url)}"/>
    <published>${esc(e.showDate)}T00:00:00Z</published>
    <updated>${esc(iso(e.updatedAt))}</updated>
    ${where ? `<summary>${esc(where)}</summary>` : ''}
    <content type="html">${esc(entryHtml(e))}</content>
  </entry>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${esc(home)}</id>
  <title>${esc(band.name)} on bandter</title>
  <link href="${esc(home)}"/>
  <link rel="self" href="${esc(home)}feed.xml"/>
  <updated>${esc(updated)}</updated>
  <author><name>${esc(band.name)}</name></author>
${items}
</feed>
`;
}
