// bestof.bandter.org — the chart.

import { siteUrl } from '../config.js';
import { shortDate } from '../lib/dates.js';
import { html, layout, plural } from './common.js';

export function bestofPage(c, { entries, totalPublished, bandNames }) {
  const main = (path) => siteUrl('main', path);
  return layout(c, {
    title: 'Best of bandter',
    pageClass: 'page-bestof',
    content: html`
      <section class="box">
        <h1>The best of bandter</h1>
        <p>
          The top 1% of all ${plural(totalPublished, 'entry', 'entries')}, ranked by total claps from superfans.
          (While bandter is small, that’s the top 11. Naturally.)
        </p>
        ${entries.length
          ? html`<table class="data chart">
              <thead><tr><th>#</th><th>Claps</th><th>Entry</th><th>Band</th><th>Show date</th></tr></thead>
              <tbody>
                ${entries.map(
                  (e, i) => html`<tr class="rank-${i + 1}">
                    <td class="chart-rank">${i + 1}</td>
                    <td class="chart-claps"><strong>${e.clapTotal}</strong> <span class="hint">from ${e.clapCount}</span></td>
                    <td><a href="${main(`/${e.band}/${e.slug}`)}">${e.title}</a></td>
                    <td><a href="${main(`/${e.band}/`)}">${bandNames.get(e.band) || e.band}</a></td>
                    <td>${shortDate(e.showDate)}</td>
                  </tr>`,
                )}
              </tbody>
            </table>`
          : html`<p class="empty">Nobody has clapped for anything yet. <a href="${main('/')}">Go find a show worth clapping for.</a></p>`}
      </section>`,
  });
}
