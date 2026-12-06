// Custom banners: any uploaded picture becomes the strip across the top of a
// band's (or a fan's) pages, in two versions the owner can choose between.
//
//   clean      the picture, cropped to the banner's shape around its most
//              interesting part and enlarged if it is too small
//   glitched   the same picture after the treatment the default banner art
//              gets in tools/make_crunch.py: shrunk to 240x80, block-shuffled,
//              pushed through real JPEG compression at quality 9 five times with
//              the grid nudged between saves, and scaled back up six times with
//              nearest-neighbour so every 8x8 block has a hard edge
//
// Both come out exactly BANNER.width x BANNER.height with no metadata (phone
// photos carry the GPS position of wherever they were taken). The glitch is
// seeded from the uploaded bytes, so the same file always glitches the same way.
//
// A third buffer, `glitchedSmall`, is the glitched picture before it is scaled
// back up (240x80, 10 to 16 KB). It exists because of a browser rule:
// `image-rendering: pixelated` only applies when a picture is ENLARGED. On an
// ordinary 1x desktop screen the 1440px file is shrunk to the 998px page, so
// the browser smooths it and the blocks go soft; on 2x and 3x screens it is
// enlarged and they are sharp. The small file is always enlarged, like the
// site's own textures, so it is sharp everywhere. Either works with the same
// CSS (.banner--custom.banner--glitched).

import { createHash } from 'node:crypto';
import sharp from 'sharp';

/**
 * The size banners are stored at, and the shape to ask people for.
 *
 * Why 3:1. A band banner is as wide as the page (998px on a desktop, about
 * 360px on a phone) and its height follows the text on it: 190 to 240px on a
 * desktop, 150 to 215px on a phone once a long name wraps. That is anything
 * from 5:1 down to under 2:1. 3:1 sits in the middle, so a desktop trims a
 * little off the top and bottom and a phone a little off the sides, and
 * neither ever has to stretch it. It is also the shape of the header photo
 * people already have from other sites.
 *
 * Why 1440x480. Sharp enough for a 2x desktop and a 3x phone, and exactly six
 * times 240x80, which is a whole number of JPEG blocks in both directions.
 */
export const BANNER = { width: 1440, height: 480, ratio: '3:1' };

export const BANNER_MAX_BYTES = 15 * 1024 * 1024;
export const BANNER_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.avif,.tif,.tiff,.svg';
export const BANNER_FORMATS = 'JPEG, PNG, GIF, WebP, AVIF, TIFF or SVG';

const FORMATS = new Set(['jpeg', 'png', 'gif', 'webp', 'heif', 'tiff', 'svg']);
// Same ceiling as fliers: refuse canvases that would not fit in a small server's memory.
const MAX_PIXELS = 80_000_000;
const MIN_SIDE = 16;
/** Behind see-through pictures: the site's darkest colour, which is also behind every banner. */
const BEHIND = '#0b0618';

/** The glitched banner is made this many times smaller than it is stored. */
const SCALE = 6;
/** The size the glitch is made at, and the size of `glitchedSmall`: 240 x 80. */
export const BANNER_SMALL = { width: BANNER.width / SCALE, height: BANNER.height / SCALE };
const SMALL = BANNER_SMALL;

const NOT_A_PICTURE = `That doesn’t look like a picture we can use. Try a ${BANNER_FORMATS}.`;

/**
 * Turn any uploaded picture into a banner: smart-cropped to BANNER's shape
 * (keep the interesting part), enlarged if it's too small, metadata stripped.
 * @param {Buffer} input   any image sharp can read (jpeg, png, gif, webp, avif, tiff, svg)
 * @returns {Promise<{ error: string } | { clean: Buffer, glitched: Buffer, glitchedSmall: Buffer }>}
 *   `clean` and `glitched` are WebP, both exactly BANNER.width × BANNER.height.
 *   `clean` is a photograph (lossy); `glitched` is lossless so its blocks keep
 *   their edges. `glitchedSmall` is `glitched` before enlarging (WebP, lossless,
 *   BANNER_SMALL): serve that one instead if the blocks must be sharp on 1x
 *   screens too (see the note at the top of this file).
 */
export async function makeBanner(input) {
  if (!Buffer.isBuffer(input) || input.length === 0) return { error: NOT_A_PICTURE };
  if (input.length > BANNER_MAX_BYTES) return { error: 'That picture is over 15 MB. Try a smaller export.' };

  let meta;
  try {
    meta = await sharp(input).metadata();
  } catch {
    return { error: NOT_A_PICTURE };
  }
  if (!FORMATS.has(meta.format) || !meta.width || !meta.height) return { error: NOT_A_PICTURE };

  // as it will be once the camera's orientation is applied
  const turned = (meta.orientation || 1) >= 5;
  const width = turned ? meta.height : meta.width;
  const height = turned ? meta.width : meta.height;
  if (width * height > MAX_PIXELS) {
    return { error: `That picture is too big to work with (${width} × ${height} pixels). Try a smaller export.` };
  }
  if (Math.min(width, height) < MIN_SIDE) return { error: 'That picture is too small to make a banner from.' };

  // how much it has to grow to cover the banner
  const grow = Math.max(BANNER.width / width, BANNER.height / height);
  // Drawings are redrawn at the size we need instead of being blown up afterwards.
  const density = meta.format === 'svg'
    ? Math.max(72, Math.min(2400, Math.floor((meta.density || 72) * Math.min(grow, Math.sqrt(MAX_PIXELS / (width * height))))))
    : undefined;

  try {
    const { data, info } = await sharp(input, { limitInputPixels: MAX_PIXELS, density, failOn: 'error' })
      .rotate()                                      // honour the camera's orientation
      .flatten({ background: BEHIND })
      .resize({
        width: BANNER.width,
        height: BANNER.height,
        fit: 'cover',
        position: sharp.strategy.attention,          // crop around what the eye goes to
        // a thumbnail blown up many times is better as honest fat pixels than as fog
        kernel: grow > 4 && meta.format !== 'svg' ? 'nearest' : 'lanczos3',
      })
      .toColourspace('srgb')
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.width !== BANNER.width || info.height !== BANNER.height || info.channels !== 3) return { error: NOT_A_PICTURE };

    const raw = { raw: { width: info.width, height: info.height, channels: 3 } };
    const clean = await sharp(data, raw).webp({ quality: 82, effort: 4, smartSubsample: true }).toBuffer();
    const small = await glitch(data, raw, createHash('sha256').update(input).digest().readUInt32LE(0));
    const tiny = { raw: { width: SMALL.width, height: SMALL.height, channels: 3 } };
    const glitched = await sharp(small, tiny)
      .resize(BANNER.width, BANNER.height, { kernel: 'nearest', fit: 'fill' })
      .webp({ lossless: true, effort: 4 })
      .toBuffer();
    const glitchedSmall = await sharp(small, tiny).webp({ lossless: true, effort: 4 }).toBuffer();
    return { clean, glitched, glitchedSmall };
  } catch {
    return { error: NOT_A_PICTURE };
  }
}


// --------------------------------------------------------------------------
// The glitch. A JavaScript port of datamosh() and crush() from
// tools/make_crunch.py, working on raw RGB at 240x80.
// --------------------------------------------------------------------------

/** Small seeded generator (mulberry32): the same seed gives the same damage. */
function seeded(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** whole number from lo up to and including hi */
  next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return next;
}

const mod = (n, m) => ((n % m) + m) % m;

/** Shift every pixel by dx,dy, wrapping round the edges. Returns a new buffer. */
function roll(px, w, h, dx, dy) {
  const out = Buffer.allocUnsafe(px.length);
  for (let y = 0; y < h; y++) {
    const sy = mod(y - dy, h);
    for (let x = 0; x < w; x++) {
      const s = (sy * w + mod(x - dx, w)) * 3;
      const d = (y * w + x) * 3;
      out[d] = px[s]; out[d + 1] = px[s + 1]; out[d + 2] = px[s + 2];
    }
  }
  return out;
}

/** Slide rows y0..y1 sideways by dx, wrapping. `channel` limits it to one of R, G, B. */
function slide(px, w, y0, y1, dx, channel = -1) {
  const row = Buffer.allocUnsafe(w * 3);
  for (let y = y0; y < y1; y++) {
    px.copy(row, 0, y * w * 3, (y + 1) * w * 3);
    for (let x = 0; x < w; x++) {
      const s = mod(x - dx, w) * 3;
      const d = (y * w + x) * 3;
      if (channel < 0) { px[d] = row[s]; px[d + 1] = row[s + 1]; px[d + 2] = row[s + 2]; } else px[d + channel] = row[s + channel];
    }
  }
}

/** Fake P-frame damage: macroblock-aligned rectangles copied from the wrong place, and a few smears. */
function datamosh(px, w, h, rng, n = 6, mb = 8) {
  for (let i = 0; i < n; i++) {
    const bw = rng.int(1, 5) * mb;
    const bh = rng.int(1, 2) * mb;
    const x0 = rng.int(0, w / mb - 1) * mb;
    const y0 = rng.int(0, h / mb - 1) * mb;
    const sx = rng.int(-3, 3) * mb / 2;
    const sy = rng.int(-2, 2) * mb;
    const src = Buffer.from(px);
    for (let y = y0; y < y0 + bh; y++) {
      for (let x = x0; x < x0 + bw; x++) {
        const d = (mod(y, h) * w + mod(x, w)) * 3;
        const s = (mod(y - sy, h) * w + mod(x - sx, w)) * 3;
        px[d] = src[s]; px[d + 1] = src[s + 1]; px[d + 2] = src[s + 2];
      }
    }
  }
  for (let i = 0; i < Math.max(1, Math.floor(n / 3)); i++) {      // sideways smears
    const y0 = rng.int(0, h / mb - 1) * mb;
    const x0 = rng.int(0, w - 1);
    const len = rng.int(2, 7) * mb;
    for (let y = y0; y < Math.min(h, y0 + mb / 2); y++) {
      const s = (y * w + x0) * 3;
      for (let x = x0; x < x0 + len; x++) {
        const d = (y * w + mod(x, w)) * 3;
        px[d] = px[s]; px[d + 1] = px[s + 1]; px[d + 2] = px[s + 2];
      }
    }
  }
}

/** One real JPEG round trip, 4:2:0 chroma, plain baseline coding. */
async function jpeg(px, raw, quality) {
  const file = await sharp(px, raw)
    .jpeg({ quality: Math.max(1, Math.round(quality)), chromaSubsampling: '4:2:0', progressive: false, optimiseCoding: false, trellisQuantisation: false, overshootDeringing: false })
    .toBuffer();
  return sharp(file).toColourspace('srgb').raw().toBuffer();
}

/**
 * Re-save `gens` times. Between saves the pixels are rolled a few px so each
 * generation's block grid cuts the picture somewhere new; the offsets are
 * undone at the end and one last grid-aligned save makes the final blocks clean.
 */
async function crush(px, raw, rng, { q, gens, rollX = 2, rollY = 1 }) {
  const { width: w, height: h } = raw.raw;
  let ox = 0;
  let oy = 0;
  for (let i = 0; i < gens - 1; i++) {
    const dx = rng.int(-rollX, rollX);
    const dy = rng.int(-rollY, rollY);
    ox += dx;
    oy += dy;
    px = await jpeg(roll(px, w, h, dx, dy), raw, q + rng.int(-1, 1));
  }
  return jpeg(roll(px, w, h, -ox, -oy), raw, q);
}

/** @returns {Promise<Buffer>} raw RGB, SMALL.width x SMALL.height */
async function glitch(data, full, seed) {
  const rng = seeded(seed);
  const { width: w, height: h } = SMALL;
  const raw = { raw: { width: w, height: h, channels: 3 } };

  // Small, and a little louder: low-quality JPEG throws most of the colour away.
  let px = await sharp(data, full)
    .resize(w, h, { kernel: 'cubic', fit: 'fill' })
    .modulate({ saturation: 1.4 })
    .linear(1.12, -10)
    .raw()
    .toBuffer();

  // chroma bleed: red a couple of pixels one way, blue the other
  slide(px, w, 0, h, 2, 0);
  slide(px, w, 0, h, -2, 2);

  datamosh(px, w, h, rng, 6, 8);

  // a few slices knocked sideways, like the banner title's
  for (let i = rng.int(3, 4); i > 0; i--) {
    const y0 = rng.int(0, h / 8 - 1) * 8;
    const dx = rng.int(1, 5) * 8 * (rng() < 0.5 ? -1 : 1);
    slide(px, w, y0, Math.min(h, y0 + rng.int(1, 2) * 8), dx);
  }

  px = await crush(px, raw, rng, { q: 9, gens: 5 });

  // one more, after the damage, so its edges are razor sharp
  const y0 = rng.int(1, h / 4 - 2) * 4;
  slide(px, w, y0, y0 + 4, rng.int(2, 6) * 4 * (rng() < 0.5 ? -1 : 1));

  return px;
}
