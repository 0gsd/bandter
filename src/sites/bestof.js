// bestof.bandter.org — the top 1% of entries by total claps.

import { bestOf } from '../data/entries.js';
import { listApprovedBands } from '../data/bands.js';
import { bestofPage } from '../views/bestof.js';

export default function bestofRoutes(app) {
  app.get('/', async (c) => {
    const [{ entries, totalPublished }, bands] = await Promise.all([bestOf(), listApprovedBands()]);
    const bandNames = new Map(bands.map((b) => [b.slug, b.name]));
    return c.html(bestofPage(c, { entries, totalPublished, bandNames }));
  });
}
