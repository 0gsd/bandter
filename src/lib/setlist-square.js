// A square picture of one show's setlist, for sharing where links don't go.
//
// It is a small bandter page: the crunchy backdrop, the cream "wrap" with its
// cyan and magenta plates out of register, the band's banner in the band's
// hue, and the setlist as a typewritten sheet taped to the page.
//
// How the text is made
// --------------------
// Production runs on node:22-slim, which has no fonts at all, so nothing here
// asks the system for one. The four typefaces come from npm packages (all SIL
// Open Font License) and stand in for the site's era fonts:
//
//   Anton          for Impact       the band name
//   Courier Prime  for Courier New  the setlist, the date, the address
//   Gelasio        for Georgia      the entry title, venue, "with ..."
//   Cousine        (spare)          Greek, Cyrillic, Hebrew, ♯ ♥ ♪ and friends
//
// opentype.js reads the .ttf files and turns every string into plain outline
// paths, which go into one SVG that sharp rasterises. Two things follow:
// the picture is the same on a Mac and in the container, and no user text is
// ever written into the SVG (only path coordinates), so there is nothing to
// escape and nothing a title can break.
//
// A character none of the fonts can draw becomes a small box; emoji are
// dropped.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import sharp from 'sharp';
import { isShowDate, longDate } from './dates.js';

export const SQUARE = 1080;

// The site's palette (public/css/bandter.css, section 1).
const INK = '#1b1424';
const INK_SOFT = '#5b5068';
const HOT = '#ff00be';
const CYAN = '#00dcff';
const ACID = '#c6ff00';
const NIGHT = '#241d4a';
const VOID = '#0b0618';

// The page ("wrap") inside the square, and the text column inside the page.
const PAGE = { x0: 24, x1: 1056, y0: 20, y1: 1060 };
const TEXT = { x0: 54, x1: 1026 };
const SHEET = { x0: 44, x1: 1036, pad: 36 };

// Two ways to set the page. Roomy is the default. Tight is for long sets: a
// shorter banner and smaller headings buy the list about 150 more pixels.
const ROOMY = {
  bannerTop: 22, bannerBottom: 18, kicker: 23, name: [100, 62], where: 28,
  titleGap: 42, drip: 48, title: [44, 32], titleLines: 2, bill: 25, billLines: 2, head: 20,
  sheetTop: 30, sheetBottom: 22, foot: 78, address: 25, whereBeside: false,
  one: [54, 28], two: [30, 19],
};
const TIGHT = {
  bannerTop: 16, bannerBottom: 12, kicker: 19, name: [70, 48], where: 23,
  titleGap: 16, drip: 25, title: [34, 26], titleLines: 1, bill: 21, billLines: 1, head: 0,
  sheetTop: 24, sheetBottom: 16, foot: 64, address: 22, whereBeside: true,
  one: [54, 28], two: [30, 19],
};
/** Roomy is kept as long as a two-column list can be at least this big in it. */
const ROOMY_MIN = 27;
/** How far a line may be narrowed to fit before it is wrapped instead. */
const SQUEEZE = 0.86;

// Nobody needs more than this on a picture; it also bounds the work.
const MAX_ITEMS = 400;
const MAX_CHARS = 240;


// --------------------------------------------------------------------------
// Fonts
// --------------------------------------------------------------------------

const require = createRequire(import.meta.url);
const FONT_FILES = {
  loud: 'anton/400Regular/Anton_400Regular.ttf',
  mono: 'courier-prime/700Bold/CourierPrime_700Bold.ttf',
  serif: 'gelasio/700Bold/Gelasio_700Bold.ttf',
  italic: 'gelasio/500Medium_Italic/Gelasio_500Medium_Italic.ttf',
  spare: 'cousine/700Bold/Cousine_700Bold.ttf',
};

/** @type {Record<string, { font: any, chain: any[], cap: number }> | null} */
let faces = null;

function loadFaces() {
  if (faces) return faces;
  const fonts = {};
  for (const [name, file] of Object.entries(FONT_FILES)) {
    const bytes = readFileSync(require.resolve(`@expo-google-fonts/${file}`));
    fonts[name] = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  }
  const all = Object.values(fonts);
  faces = {};
  for (const [name, font] of Object.entries(fonts)) {
    faces[name] = {
      font,
      // who draws a character this face lacks: the spare first, then anyone
      chain: [...new Set([font, fonts.spare, ...all])],
      cap: (font.tables.os2?.sCapHeight || font.ascender * 0.7) / font.unitsPerEm,
    };
  }
  return faces;
}

const has = (font, ch) => font.charToGlyphIndex(ch) > 0;

const RTL = '\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFC';
const RTL_RUN = new RegExp(`[${RTL}](?:[${RTL} ]*[${RTL}])?`, 'gu');

/** One line of plain text: no control characters, no emoji we cannot draw, single spaces. */
function tidy(value, max = MAX_CHARS) {
  const everyone = loadFaces().mono.chain;
  let out = '';
  let n = 0;
  for (const ch of String(value ?? '').normalize('NFC')) {
    if (++n > max * 4) break;
    if (/\s/u.test(ch)) { out += ' '; continue; }
    if (/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\uFE00-\uFE0F]/u.test(ch)) continue;
    if (!everyone.some((font) => has(font, ch)) && /[\p{Extended_Pictographic}\p{M}\p{Sk}\u{1F1E6}-\u{1F1FF}]/u.test(ch)) continue;
    out += ch;
  }
  out = out.replace(/ +/g, ' ').trim();
  // Hebrew and its neighbours read right to left. We set glyphs left to right,
  // so turn each such stretch round; that is enough for a title in passing.
  out = out.replace(RTL_RUN, (run) => [...run].reverse().join(''));
  const chars = [...out];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : out;
}

const BOX = 0.6; // advance of the "no such glyph" box, in ems

/** Pair kerning in font units. Some fonts keep theirs in tables opentype.js cannot read; then none. */
function kern(font, left, right) {
  try {
    return font.getKerningValue(left, right) || 0;
  } catch {
    return 0;
  }
}

/**
 * Set a string: for each character, the glyph that draws it and how far to
 * move on, in ems. Each character goes to the first font in the face's chain
 * that has it (`glyph: null` when none does). This is deliberately simple:
 * one glyph per character plus pair kerning, no ligatures or reordering,
 * which is all Latin, Greek and Cyrillic need.
 */
function set(str, face, spacing = 0) {
  const { chain } = faces[face];
  const out = [];
  let prev = null;
  for (const ch of str) {
    const font = chain.find((f) => has(f, ch)) || null;
    if (!font) {
      out.push({ font: null, glyph: null, advance: BOX + spacing });
      prev = null;
      continue;
    }
    const glyph = font.charToGlyph(ch);
    if (prev && prev.font === font) prev.advance += kern(font, prev.glyph, glyph) / font.unitsPerEm;
    prev = { font, glyph, advance: (glyph.advanceWidth || 0) / font.unitsPerEm + spacing };
    out.push(prev);
  }
  return out;
}

const widths = new Map();

/** Width of a string in ems (multiply by the font size). `spacing` is letter-spacing in ems. */
function em(str, face, spacing = 0) {
  if (!str) return 0;
  const key = `${face}\n${spacing}\n${str}`;
  let w = widths.get(key);
  if (w === undefined) {
    w = -spacing; // none after the last letter
    for (const g of set(str, face, spacing)) w += g.advance;
    if (widths.size > 20000) widths.clear();
    widths.set(key, w);
  }
  return w;
}

const r1 = (v) => Math.round(v * 10) / 10;

/** Outline of a string with its baseline starting at 0,0, as SVG path data. */
function outline(str, face, size, spacing = 0) {
  let d = '';
  let x = 0;
  for (const g of set(str, face, spacing)) {
    if (g.glyph) {
      for (const c of g.glyph.getPath(x, 0, size).commands) {
        if (c.type === 'M' || c.type === 'L') d += `${c.type}${r1(c.x)} ${r1(c.y)}`;
        else if (c.type === 'Q') d += `Q${r1(c.x1)} ${r1(c.y1)} ${r1(c.x)} ${r1(c.y)}`;
        else if (c.type === 'C') d += `C${r1(c.x1)} ${r1(c.y1)} ${r1(c.x2)} ${r1(c.y2)} ${r1(c.x)} ${r1(c.y)}`;
        else if (c.type === 'Z') d += 'Z';
      }
    } else {
      const a = r1(x + size * 0.08), b = r1(x + size * 0.52), t = r1(-size * 0.62), s = r1(size * 0.06);
      d += `M${a} ${t}H${b}V0H${a}ZM${r1(a + s)} ${r1(t + s)}V${-s}H${r1(b - s)}V${r1(t + s)}Z`;
    }
    x += g.advance * size;
  }
  return d;
}

/** Cut a string to fit `maxEm`, ending in an ellipsis. */
function ellipsize(str, face, maxEm, spacing = 0) {
  if (em(str, face, spacing) <= maxEm) return str;
  const chars = [...str];
  const cut = (n) => `${chars.slice(0, n).join('').replace(/[\s,;:.\-–—(]+$/u, '')}…`;
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (em(cut(mid), face, spacing) <= maxEm) lo = mid; else hi = mid - 1;
  }
  return cut(lo);
}

/** Break a string into lines no wider than `maxEm`; past `maxLines` the last one is cut short. */
function wrap(str, face, maxEm, maxLines = 99, spacing = 0) {
  const lines = [];
  let line = '';
  for (let word of str.split(' ')) {
    const trial = line ? `${line} ${word}` : word;
    if (em(trial, face, spacing) <= maxEm) { line = trial; continue; }
    if (line) lines.push(line);
    // one word wider than the whole line: chop it where it runs out
    while (em(word, face, spacing) > maxEm) {
      const chars = [...word];
      let n = Math.min(chars.length - 1, Math.ceil(maxEm / (em(word, face, spacing) / chars.length)) + 1);
      while (n > 1 && em(chars.slice(0, n).join(''), face, spacing) > maxEm) n--;
      lines.push(chars.slice(0, n).join(''));
      word = chars.slice(n).join('');
    }
    line = word;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const rest = lines.slice(maxLines - 1).join(' ');
    lines.length = maxLines - 1;
    lines.push(ellipsize(rest, face, maxEm, spacing));
  }
  return lines;
}

/**
 * Size a heading: one line as big as allowed; if that would be too small,
 * several lines; if it still does not fit, the smallest size, cut short.
 * @returns {{ size: number, lines: string[] }}
 */
function heading(str, face, [max, min], width, maxLines) {
  const one = Math.min(max, Math.floor(width / em(str, face)));
  if (one >= min || maxLines < 2) {
    const size = Math.max(min, one);
    return { size, lines: [ellipsize(str, face, width / size)] };
  }
  for (let size = Math.min(max, Math.round(min * 1.3)); size > min; size -= 2) {
    const lines = wrap(str, face, width / size);
    if (lines.length <= maxLines) return { size, lines };
  }
  return { size: min, lines: wrap(str, face, width / min, maxLines) };
}


// --------------------------------------------------------------------------
// Textures: the site's own crunchy PNGs, scaled up once with nearest-neighbour
// so their blocks stay sharp, and kept as data: addresses for the SVG.
// --------------------------------------------------------------------------

const IMG = new URL('../../public/img/', import.meta.url);
let texturesPromise = null;

function textures() {
  texturesPromise ??= (async () => {
    const up = async (name, kx, ky = kx) => {
      const file = fileURLToPath(new URL(name, IMG));
      const meta = await sharp(file).metadata();
      const w = meta.width * kx;
      const h = meta.height * ky;
      const png = await sharp(file).resize(w, h, { kernel: 'nearest', fit: 'fill' }).png({ palette: true, dither: 0 }).toBuffer();
      return { w, h, href: `data:image/png;base64,${png.toString('base64')}` };
    };
    // the official logo, untouched, drawn at twice the size it is shown
    const logo = await sharp(fileURLToPath(new URL('bandter-logo.svg', IMG)), { density: 288 }).resize({ height: 104 }).png().toBuffer();
    return {
      bg: await up('crunch-bg.png', 3),
      paper: await up('crunch-paper.png', 3),
      gray: await up('crunch-gray.png', 2),
      banner: await up('banner-band.png', 5),
      melt: await up('melt-band.png', 5, 2),
      logo: `data:image/png;base64,${logo.toString('base64')}`,
    };
  })().catch((err) => { texturesPromise = null; throw err; });
  return texturesPromise;
}


// --------------------------------------------------------------------------
// The setlist itself: one column or two, and how big
// --------------------------------------------------------------------------

const lead = (size) => (size >= 30 ? 1.4 : 1.27);     // row pitch, in font sizes
const RUN_ON = 1.1;                                   // pitch of a wrapped title's second line

/**
 * Lay the list out at one size. Returns the columns, or null if it is too tall.
 * @param {{ type: string, text: string, n?: number }[]} items
 */
function setAt(items, size, columns, width, height, { wraps = true, cut = false } = {}) {
  const songs = items.filter((it) => it.type === 'song').length;
  const digits = Math.max(2, String(songs).length);
  const gutter = (digits + 2) * em('0', 'mono') * size;           // "01. "
  const gap = columns === 2 ? Math.max(30, size * 1.3) : 0;
  const colW = (width - gap) / columns;
  const maxEm = (colW - gutter) / size;
  const pitch = lead(size) * size;

  const rows = [];
  for (const item of items) {
    if (item.type === 'label') {
      rows.push({ kind: 'label', text: item.text, h: pitch });
      continue;
    }
    const w = em(item.text, 'mono');
    let lines;
    if (w <= maxEm) lines = [{ text: item.text, sx: 1 }];
    else if (w * SQUEEZE <= maxEm) lines = [{ text: item.text, sx: maxEm / w }];
    else if (!wraps) return null;
    else lines = wrap(item.text, 'mono', maxEm, 2).map((text) => ({ text, sx: Math.min(1, maxEm / em(text, 'mono')) }));
    rows.push({ kind: 'song', n: item.n, lines, h: pitch + (lines.length - 1) * RUN_ON * size });
  }

  const tall = (list) => list.reduce((sum, row) => sum + row.h, 0);
  const base = { size, columns, gutter, gap, colW, digits, hidden: 0 };

  if (!cut) {
    if (columns === 1) return tall(rows) <= height ? { ...base, cols: [rows] } : null;
    // two columns: the most even split, never leaving a label stranded at the foot of the first
    let best = null;
    for (let i = 1; i < rows.length; i++) {
      if (rows[i - 1].kind === 'label') continue;
      const a = tall(rows.slice(0, i));
      const b = tall(rows.slice(i));
      const worst = Math.max(a, b);
      if (!best || worst < best.worst - 0.5 || (Math.abs(worst - best.worst) <= 0.5 && a >= b)) best = { i, worst };
    }
    if (!best) return tall(rows) <= height ? { ...base, cols: [rows, []] } : null;
    return best.worst <= height ? { ...base, cols: [rows.slice(0, best.i), rows.slice(best.i)] } : null;
  }

  // Too many songs even at the smallest size: fill both columns and say how many are left out.
  const cols = [[], []];
  let c = 0;
  let used = 0;
  let shown = 0;
  let i = 0;
  for (; i < rows.length; i++) {
    const row = rows[i];
    const reserve = c === columns - 1 ? pitch : 0;           // room for the "+ N more" line
    if (used + row.h + reserve > height) {
      while (cols[c].length && cols[c][cols[c].length - 1].kind === 'label') { cols[c].pop(); i--; }
      if (c === columns - 1) break;
      c++;
      used = 0;
      i--;
      continue;
    }
    cols[c].push(row);
    used += row.h;
    if (row.kind === 'song') shown = row.n;
  }
  const hidden = songs - shown;
  if (hidden > 0) cols[c].push({ kind: 'more', text: `+ ${hidden} more`, h: pitch });
  return { ...base, cols, hidden };
}

/** The biggest size in `[max, min]` at which the list fits, or null. */
function biggest(items, columns, [max, min], width, height, options) {
  let lo = min;
  let hi = max;
  let found = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const set = setAt(items, mid, columns, width, height, options);
    if (set) { found = set; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

/**
 * Choose columns and size for a list in a box. One big column while that stays
 * readable, otherwise two; a size where no title has to wrap is preferred to a
 * slightly bigger one where some do.
 */
function setList(items, width, height, mode) {
  const [oneMax, oneMin] = mode.one;
  const [twoMax, twoMin] = mode.two;
  const one = biggest(items, 1, [oneMax, 36], width, height, { wraps: false })
    || biggest(items, 1, [oneMax, oneMin], width, height);
  if (one) return one;
  const two = biggest(items, 2, [twoMax, 24], width, height, { wraps: false })
    || biggest(items, 2, [twoMax, twoMin], width, height);
  if (two) return two;
  return setAt(items, twoMin, 2, width, height, { cut: true });
}


// --------------------------------------------------------------------------
// The whole page
// --------------------------------------------------------------------------

function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function readShow(show) {
  loadFaces();
  const hue = ((Math.round(Number(show?.hue)) % 360) + 360) % 360 || 0;
  let n = 0;
  const items = [];
  for (const item of Array.isArray(show?.setlist) ? show.setlist.slice(0, MAX_ITEMS) : []) {
    const text = tidy(item?.text);
    if (!text) continue;
    if (item.type === 'label') items.push({ type: 'label', text: text.toUpperCase() });
    else items.push({ type: 'song', text, n: ++n });
  }
  const venue = tidy(show?.venue, 80);
  const city = tidy(show?.city, 80);
  const others = (Array.isArray(show?.withBands) ? show.withBands : []).map((name) => tidy(name, 60)).filter(Boolean);
  return {
    hue,
    bandName: tidy(show?.bandName, 80) || 'bandter',
    title: tidy(show?.title, 160),
    date: isShowDate(show?.showDate) ? longDate(show.showDate) : '',
    where: [venue && `@ ${venue}`, city].filter(Boolean).join(venue ? ' — ' : ''),
    bill: others.length ? `with ${others.join(', ')}` : '',
    address: tidy(show?.address, 80),
    items,
    songs: n,
  };
}

/** Work out where everything goes for one mode. All numbers are pixels on the 1080 square. */
function arrange(s, mode) {
  const textW = TEXT.x1 - TEXT.x0;
  let y = PAGE.y0 + mode.bannerTop;

  // banner: date chip, band name, venue line
  let kicker = null;
  if (s.date) {
    const size = mode.kicker;
    const text = ellipsize(s.date, 'mono', (textW - 30) / size);
    kicker = { size, text, top: y, h: Math.round(size * 1.56), w: Math.round(em(text, 'mono') * size + size * 1.1) };
    kicker.base = kicker.top + kicker.h / 2 + faces.mono.cap * size / 2;
    y += kicker.h + Math.round(size * 0.6);
  }
  const name = heading(s.bandName, 'loud', mode.name, textW, 2);
  const nameCap = faces.loud.cap * name.size;
  name.pitch = Math.round(name.size * 1.02);
  name.base = Math.round(y + nameCap);
  y = name.base + (name.lines.length - 1) * name.pitch + Math.round(name.size * 0.2);
  let where = null;
  if (s.where && mode.whereBeside && kicker && textW - kicker.w - 22 > 260) {
    // long sets: the venue goes on the date's line instead of its own
    const x = TEXT.x0 + kicker.w + 22;
    where = { size: mode.where, x, text: ellipsize(s.where, 'italic', (TEXT.x1 - x) / mode.where), base: Math.round(kicker.base + 1) };
  } else if (s.where) {
    where = { size: mode.where, x: TEXT.x0, text: ellipsize(s.where, 'italic', textW / mode.where), base: Math.round(y + mode.where * 0.86) };
    y = where.base + Math.round(mode.where * 0.3);
  }
  const bannerEnd = Math.round(y + mode.bannerBottom);
  const stripEnd = bannerEnd + 13;
  y = stripEnd;

  // on the paper: entry title, "with ..."
  let title = null;
  if (s.title) {
    title = heading(s.title, 'serif', mode.title, textW, mode.titleLines);
    title.pitch = Math.round(title.size * 1.14);
    title.base = Math.round(y + mode.titleGap + faces.serif.cap * title.size);
    y = title.base + (title.lines.length - 1) * title.pitch + Math.round(title.size * 0.28);
  } else {
    y += mode.titleGap - 12;
  }
  let bill = null;
  if (s.bill) {
    bill = { size: mode.bill, lines: wrap(s.bill, 'italic', textW / mode.bill, mode.billLines) };
    bill.pitch = Math.round(mode.bill * 1.22);
    bill.base = Math.round(y + mode.bill * 0.82);
    y = bill.base + (bill.lines.length - 1) * bill.pitch + Math.round(mode.bill * 0.3);
  }

  // the sheet gets everything down to the footer
  const zoneTop = y + 24;                               // room for the tape
  const zoneEnd = PAGE.y1 - mode.foot - 11;
  const head = mode.head ? { size: mode.head, h: Math.round(mode.head * 2.1) } : null;
  const listW = SHEET.x1 - SHEET.x0 - 2 * SHEET.pad;
  const listH = zoneEnd - zoneTop - mode.sheetTop - mode.sheetBottom - (head ? head.h : 0);
  const items = s.items.length ? s.items : [{ type: 'label', text: 'NO SETLIST YET' }];
  const list = setList(items, listW, listH, mode);

  // let short lists breathe, then shrink the sheet to what it holds and centre it
  const tallest = Math.max(...list.cols.map((col) => col.reduce((sum, row) => sum + row.h, 0)));
  const mostRows = Math.max(1, ...list.cols.map((col) => col.length));
  const air = Math.max(0, Math.min((listH - tallest) / mostRows, list.size * 0.4));
  for (const col of list.cols) for (const row of col) row.h += air;
  const used = tallest + air * mostRows;
  const sheetH = Math.round(mode.sheetTop + (head ? head.h : 0) + used + mode.sheetBottom);
  const sheetTop = Math.round(zoneTop + (zoneEnd - zoneTop - sheetH) / 2);

  return { mode, kicker, name, where, bannerEnd, stripEnd, title, bill, head, list, listW, sheetTop, sheetH };
}

/** One piece of text, as a filled path. */
const put = (d, x, y, fill, sx = 1) =>
  `<path transform="translate(${r1(x)} ${r1(y)})${sx === 1 ? '' : ` scale(${Math.round(sx * 1000) / 1000} 1)`}" d="${d}" fill="${fill}"/>`;

function draw(s, a, tex) {
  const { mode } = a;
  const W = SQUARE;
  const pageW = PAGE.x1 - PAGE.x0;
  const pageH = PAGE.y1 - PAGE.y0;
  const bandDark = hsl(s.hue, 0.8, 0.24);
  const bannerH = a.bannerEnd - PAGE.y0;
  const o = [];

  o.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${W}" viewBox="0 0 ${W} ${W}">`);
  o.push('<defs>');
  for (const [id, t] of [['bg', tex.bg], ['paper', tex.paper], ['gray', tex.gray]]) {
    o.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${t.w}" height="${t.h}"><image xlink:href="${t.href}" width="${t.w}" height="${t.h}"/></pattern>`);
  }
  // the same recolouring the stylesheet gives the band banner: hue-rotate(N deg) saturate(1.3)
  o.push(`<filter id="hue" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="hueRotate" values="${s.hue}"/><feColorMatrix type="saturate" values="1.3"/></filter>`);
  for (const [id, colour] of [['plate-hot', HOT], ['plate-cyan', CYAN]]) {
    o.push(`<filter id="${id}" color-interpolation-filters="sRGB"><feFlood flood-color="${colour}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`);
  }
  o.push('<linearGradient id="foot" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#080314" stop-opacity=".78"/><stop offset=".6" stop-color="#080314" stop-opacity=".16"/><stop offset="1" stop-color="#080314" stop-opacity="0"/></linearGradient>');
  o.push('<pattern id="scan" patternUnits="userSpaceOnUse" width="6" height="6"><rect width="6" height="2" fill="#000" fill-opacity=".2"/></pattern>');
  o.push('<filter id="glow" x="-5%" y="-60%" width="110%" height="220%"><feGaussianBlur stdDeviation="5"/></filter>');
  o.push(`<clipPath id="page"><rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${pageH}"/></clipPath>`);
  o.push(`<clipPath id="banner"><rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${bannerH}"/></clipPath>`);
  o.push('</defs>');

  // backdrop, then the page with its plates out of register and a hard shadow
  o.push(`<rect width="${W}" height="${W}" fill="${VOID}"/><rect width="${W}" height="${W}" fill="url(#bg)"/>`);
  o.push(`<rect x="${PAGE.x0 + 12}" y="${PAGE.y0 + 14}" width="${pageW}" height="${pageH}" fill="#000" fill-opacity=".75"/>`);
  o.push(`<rect x="${PAGE.x0 - 7}" y="${PAGE.y0}" width="${pageW}" height="${pageH}" fill="${CYAN}"/>`);
  o.push(`<rect x="${PAGE.x0 + 7}" y="${PAGE.y0}" width="${pageW}" height="${pageH}" fill="${HOT}"/>`);
  o.push(`<rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${pageH}" fill="#fbf6ef"/>`);
  o.push(`<rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${pageH}" fill="url(#paper)"/>`);

  // banner: the default band art in the band's hue, scanlines, a dark foot
  const art = tex.banner;
  const artH = Math.max(art.h, bannerH);
  o.push('<g clip-path="url(#banner)">');
  o.push(`<rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${bannerH}" fill="${VOID}"/>`);
  o.push(`<image xlink:href="${art.href}" x="${PAGE.x0 - (art.w - pageW) / 2}" y="${a.bannerEnd - artH}" width="${art.w}" height="${artH}" preserveAspectRatio="none" filter="url(#hue)"/>`);
  o.push(`<rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${bannerH}" fill="url(#foot)"/>`);
  o.push(`<rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${bannerH}" fill="url(#scan)"/>`);
  o.push('</g>');

  if (a.kicker) {
    const k = a.kicker;
    o.push(`<g transform="rotate(-1.2 ${TEXT.x0} ${k.top + k.h})">`);
    o.push(`<rect x="${TEXT.x0}" y="${k.top}" width="${k.w}" height="${k.h}" fill="${ACID}" stroke="#000" stroke-width="2"/>`);
    o.push(put(outline(k.text, 'mono', k.size), TEXT.x0 + k.size * 0.55, k.base, '#000'));
    o.push('</g>');
  }

  // band name: white, a magenta and a cyan plate either side, a hard black drop,
  // and the two displaced slices the site's banner title wears
  a.name.lines.forEach((line, i) => {
    const d = outline(line, 'loud', a.name.size);
    const y = a.name.base + i * a.name.pitch;
    const k = a.name.size / 68;                                // the site's offsets are for a 68px title
    const top = y - faces.loud.cap * a.name.size * 1.08;
    const boxH = a.name.size * 0.98;
    o.push(put(d, TEXT.x0, y + 4 * k, '#000'));
    o.push(put(d, TEXT.x0 + 3 * k, y, HOT));
    o.push(put(d, TEXT.x0 - 3 * k, y, CYAN));
    o.push(put(d, TEXT.x0, y, '#fff'));
    o.push(`<clipPath id="slice-a${i}"><rect x="0" y="${r1(top + boxH * 0.24)}" width="${W}" height="${r1(boxH * 0.1)}"/></clipPath>`);
    o.push(`<clipPath id="slice-b${i}"><rect x="0" y="${r1(top + boxH * 0.64)}" width="${W}" height="${r1(boxH * 0.09)}"/></clipPath>`);
    o.push(`<g clip-path="url(#slice-a${i})">${put(d, TEXT.x0 - 10 * k, y, CYAN)}</g>`);
    o.push(`<g clip-path="url(#slice-b${i})">${put(d, TEXT.x0 + 12 * k, y, HOT)}</g>`);
  });

  if (a.where) {
    const d = outline(a.where.text, 'italic', a.where.size);
    const { x, base } = a.where;
    o.push(`<g filter="url(#glow)">${put(d, x, base, '#000')}${put(d, x, base + 2, '#000')}</g>`);
    for (const [dx, dy] of [[0, 2], [1, 1], [-1, 1], [0, -1]]) o.push(put(d, x + dx, base + dy, '#000'));
    o.push(put(d, x, base, '#fff'));
    if (a.where.text.startsWith('@ ')) o.push(put(outline('@', 'italic', a.where.size), x, base, ACID));
  }

  // the strip under the banner, and the drips hanging off the banner over it
  o.push(`<rect x="${PAGE.x0}" y="${a.bannerEnd}" width="${pageW}" height="${a.stripEnd - a.bannerEnd}" fill="${NIGHT}"/>`);
  o.push(`<rect x="${PAGE.x0}" y="${a.stripEnd - 3}" width="${pageW}" height="3" fill="#000"/>`);
  o.push(`<g clip-path="url(#page)"><image xlink:href="${tex.melt.href}" x="${PAGE.x0 - (tex.melt.w - pageW) / 2}" y="${a.bannerEnd}" width="${tex.melt.w}" height="${mode.drip}" preserveAspectRatio="none" filter="url(#hue)"/></g>`);
  o.push(`<rect x="${PAGE.x0}" y="${a.bannerEnd - 1}" width="${pageW}" height="2" fill="#000"/>`);

  if (a.title) {
    a.title.lines.forEach((line, i) => o.push(put(outline(line, 'serif', a.title.size), TEXT.x0, a.title.base + i * a.title.pitch, bandDark)));
  }
  if (a.bill) {
    a.bill.lines.forEach((line, i) => o.push(put(outline(line, 'italic', a.bill.size), TEXT.x0, a.bill.base + i * a.bill.pitch, INK_SOFT)));
  }

  // the sheet: white paper, a soft hard-edged shadow, two bits of gaffer tape, a hair off level
  const sx = SHEET.x0;
  const sw = SHEET.x1 - SHEET.x0;
  const st = a.sheetTop;
  o.push(`<g transform="rotate(-0.5 ${W / 2} ${st + a.sheetH / 2})">`);
  o.push(`<rect x="${sx + 8}" y="${st + 10}" width="${sw}" height="${a.sheetH}" fill="#000" fill-opacity=".25"/>`);
  o.push(`<rect x="${sx}" y="${st}" width="${sw}" height="${a.sheetH}" fill="#fff" stroke="#999" stroke-width="2"/>`);
  for (const [x, turn] of [[sx + 34, -4], [SHEET.x1 - 34 - 150, 3]]) {
    o.push(`<g transform="rotate(${turn} ${x + 75} ${st})"><rect x="${x}" y="${st - 17}" width="150" height="34" fill="#1d1d1d" fill-opacity=".92"/><rect x="${x}" y="${st - 17}" width="150" height="34" fill="url(#gray)" fill-opacity=".28"/></g>`);
  }

  const lx = sx + SHEET.pad;
  let ly = st + mode.sheetTop;
  if (a.head) {
    const size = a.head.size;
    const base = ly + faces.mono.cap * size + 2;
    o.push(put(outline('SETLIST', 'mono', size, 0.3), lx, base, '#000'));
    if (s.songs) {
      const count = `${s.songs} ${s.songs === 1 ? 'SONG' : 'SONGS'}`;
      o.push(put(outline(count, 'mono', size * 0.8, 0.14), lx + a.listW - em(count, 'mono', 0.14) * size * 0.8, base, INK_SOFT));
    }
    o.push(`<rect x="${lx}" y="${r1(base + size * 0.5)}" width="${a.listW}" height="3" fill="#000"/>`);
    ly += a.head.h;
  }

  const { list } = a;
  const size = list.size;
  const cap = faces.mono.cap * size;
  list.cols.forEach((col, c) => {
    const cx = lx + c * (list.colW + list.gap);
    let y = ly;
    for (const row of col) {
      if (row.kind === 'label') {
        const small = Math.max(13, size * 0.6);
        const text = ellipsize(row.text, 'mono', list.colW / small, 0.3);
        for (let x = 0; x < list.colW - 4; x += 12) o.push(`<rect x="${r1(cx + x)}" y="${r1(y + row.h * 0.2)}" width="7" height="2" fill="#000"/>`);
        o.push(put(outline(text, 'mono', small, 0.3), cx, y + row.h * 0.2 + 2 + small * 0.42 + faces.mono.cap * small, INK_SOFT));
      } else if (row.kind === 'more') {
        o.push(put(outline(row.text, 'mono', size), cx + list.gutter, y + row.h / 2 + cap / 2, HOT));
      } else {
        const first = y + (row.h - (row.lines.length - 1) * RUN_ON * size) / 2 + cap / 2;
        o.push(put(outline(`${String(row.n).padStart(list.digits, '0')}.`, 'mono', size), cx, first, HOT));
        row.lines.forEach((line, i) => o.push(put(outline(line.text, 'mono', size), cx + list.gutter, first + i * RUN_ON * size, INK, line.sx)));
      }
      y += row.h;
    }
  });
  o.push('</g>');

  // footer: the logo (untouched, with its two plates) and where to find the entry
  const footMid = PAGE.y1 - mode.foot / 2 - 2;
  const logoH = Math.round(mode.foot * 0.7);
  const logoW = logoH * 4;
  const logoY = Math.round(footMid - logoH / 2);
  for (const [dx, filter] of [[3, ' filter="url(#plate-hot)"'], [-3, ' filter="url(#plate-cyan)"'], [0, '']]) {
    o.push(`<image xlink:href="${tex.logo}" x="${TEXT.x0 - 4 + dx}" y="${logoY}" width="${logoW}" height="${logoH}"${filter}/>`);
  }
  if (s.address) {
    const room = TEXT.x1 - TEXT.x0 - logoW - 40;
    let size = mode.address;
    const pad = (z) => z * 1.1;
    if (em(s.address, 'mono') * size + pad(size) > room) size = Math.max(15, Math.floor(room / (em(s.address, 'mono') + 1.1)));
    const text = ellipsize(s.address, 'mono', (room - pad(size)) / size);
    const w = Math.round(em(text, 'mono') * size + pad(size));
    const h = Math.round(size * 1.6);
    const x = TEXT.x1 - w;
    const y = Math.round(footMid - h / 2);
    o.push(`<g transform="rotate(-1.2 ${x + w} ${y + h})">`);
    o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ACID}" stroke="#000" stroke-width="2"/>`);
    o.push(put(outline(text, 'mono', size), x + size * 0.55, y + h / 2 + faces.mono.cap * size / 2, '#000'));
    o.push('</g>');
  }

  o.push(`<rect x="${PAGE.x0}" y="${PAGE.y0}" width="${pageW}" height="${pageH}" fill="none" stroke="#000" stroke-width="2"/>`);
  o.push('</svg>');
  return o.join('');
}

function plan(show) {
  const s = readShow(show);
  let a = arrange(s, ROOMY);
  if (a.list.columns === 2 && (a.list.size < ROOMY_MIN || a.list.hidden)) a = arrange(s, TIGHT);
  return { s, a };
}

/**
 * How the setlist will be set, without drawing it.
 * @returns {{ columns: 1 | 2, fontSize: number, shown: number, hidden: number }}
 *   font size in pixels on the 1080 square; `hidden` songs are replaced by "+ N more"
 */
export function planSetlistSquare(show) {
  const { s, a } = plan(show);
  return { columns: a.list.columns, fontSize: a.list.size, shown: s.songs - a.list.hidden, hidden: a.list.hidden };
}

/**
 * A square, shareable picture of one show's setlist.
 * @param {object} show
 * @param {string} show.bandName
 * @param {string} show.title          entry title, e.g. "Jay-Z's birthday in Bed-Stuy"
 * @param {string} show.showDate       "2026-12-04"
 * @param {string} [show.venue]
 * @param {string} [show.city]
 * @param {string[]} [show.withBands]  names of the other bands on the bill
 * @param {{ type: 'song' | 'label', text: string }[]} show.setlist   labels are breaks like "encore"; songs are numbered 1..n across breaks
 * @param {number} show.hue            0–359, the band's accent hue (see design/README.md §6)
 * @param {string} show.address        short address to print, e.g. "bandter.org/kgw/12-4-26"
 * @returns {Promise<Buffer>} PNG, exactly 1080×1080
 */
export async function renderSetlistSquare(show) {
  const { s, a } = plan(show);
  const svg = draw(s, a, await textures());
  return sharp(Buffer.from(svg), { density: 72 })
    .resize(SQUARE, SQUARE, { fit: 'fill' })
    .flatten({ background: VOID })
    .png({ compressionLevel: 8 })
    .toBuffer();
}
