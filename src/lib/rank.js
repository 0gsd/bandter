// Best-of ranking rules, kept in one place so they're easy to change.
//
// An entry's rank is its total claps (the sum of every fan's 1–11 rating).
// bestof.bandter.org shows the top 1% of published entries by that total.
// While the site is small, 1% would be nothing, so there's a floor.

export const BEST_OF_FRACTION = 0.01;
export const BEST_OF_MINIMUM = 11; // naturally

/** How many entries make the best-of list when `totalPublished` exist. */
export function bestOfSize(totalPublished) {
  return Math.max(BEST_OF_MINIMUM, Math.ceil(totalPublished * BEST_OF_FRACTION));
}
