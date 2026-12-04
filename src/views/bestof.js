// bestof.bandter.org — the chart.

import { siteUrl } from '../config.js';
import { html, layout, hueOf, plural } from './common.js';

export function bestofPage(c, { entries, totalPublished, bandNames }) {
  const main = (path) => siteUrl('main', path);
  const bandName = (slug) => bandNames.get(slug) || slug;
  const top = entries[0];

  return layout(c, {
    title: 'Best of bandter — the top 1%',
    pageClass: 'page-bestof',
    banner: html`
      <header class="banner banner--bestof">
        <p class="banner__logo"><a href="${main('/')}"><img src="/static/img/bandter-logo.svg" alt="bandter" width="300" height="75"></a></p>
        <p class="banner__title"><a href="/" data-text="Best Of">Best Of</a></p>
        <p class="banner__tagline">The top 1% most-clapped entries of all time. Certified loud.</p>
      </header>
      ${top
        ? html`<div class="ticker marquee" aria-hidden="true"><span>&#9733; NOW AT No. 1: ${bandName(top.band)} &ldquo;${top.title}&rdquo; &#9733; ${plural(top.clapTotal, 'CLAP', 'CLAPS')} &#9733; THE AMP GOES TO 11 &#9733; CERTIFIED LOUD &#9733;</span></div>`
        : ''}`,
    strip: html`
      <nav class="strip tabs" aria-label="Best of">
        <ul>
          <li><a href="/" aria-current="page">The Top 1%</a></li>
          <li><a href="${main('/')}">&laquo; back to bandter.org</a></li>
        </ul>
      </nav>`,
    main: html`
      <h1 class="pagehead">The Top 1% <small>&mdash; the most-clapped entries on bandter, all bands, all time</small></h1>
      ${entries.length
        ? html`
            <p><span class="seal">certified loud!</span> &nbsp; Out of <strong>${totalPublished}</strong> ${totalPublished === 1 ? 'entry' : 'entries'} on the tree, ${entries.length === 1 ? 'this one has' : html`these <strong>${entries.length}</strong> have`} been clapped the hardest. Ranked by total claps.</p>
            <div class="tablewrap">
              <table class="chart">
                <thead>
                  <tr><th scope="col">Rank</th><th scope="col">Claps</th><th scope="col">Entry</th><th scope="col" class="chart__date">Show date</th></tr>
                </thead>
                <tbody>
                  ${entries.map(
                    (e, i) => html`<tr style="--band-hue: ${hueOf(e.band)}">
                      <td class="chart__rank">${i + 1}</td>
                      <td class="chart__claps">${e.clapTotal}<small>${e.clapTotal === 1 ? 'clap' : 'claps'}</small></td>
                      <td class="chart__title"><a href="${main(`/${e.band}/${e.slug}`)}">${e.title}</a><small><a href="${main(`/${e.band}/`)}">${bandName(e.band)}</a>${[e.venue, e.city].filter(Boolean).length ? html` &middot; ${[e.venue, e.city].filter(Boolean).join(', ')}` : ''} &middot; ${plural(e.clapCount || 0, 'clapper')}</small></td>
                      <td class="chart__date"><time datetime="${e.showDate}">${e.showDate}</time></td>
                    </tr>`,
                  )}
                </tbody>
              </table>
            </div>`
        : html`<p class="empty">Nobody has clapped for anything yet. <a href="${main('/')}">Go find a show worth clapping for</a>.</p>`}
      <p class="muted small">The list is always the top 1% of published entries by total claps. While the tree is small it is the top 11, because of course it is.</p>`,
  });
}
