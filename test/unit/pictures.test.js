// Unit tests for the two picture makers in src/lib: the square setlist
// picture and custom banners. Run with `npm test`. Inputs are made here; no
// network, no storage.

import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';

import { renderSetlistSquare, planSetlistSquare, SQUARE } from '../../src/lib/setlist-square.js';
import { makeBanner, BANNER, BANNER_SMALL, BANNER_MAX_BYTES } from '../../src/lib/banner-image.js';

const song = (text) => ({ type: 'song', text });
const show = (songs, extra = {}) => ({
  bandName: 'Kleenex Girl Wonder',
  title: 'Jay-Z’s birthday in Bed-Stuy',
  showDate: '2026-12-04',
  venue: 'The Sump Room',
  city: 'Brooklyn, NY',
  setlist: Array.from({ length: songs }, (_, i) => song(`Song number ${i + 1}`)),
  hue: 33,
  address: 'bandter.org/kgw/12-4-26',
  ...extra,
});

async function assertSquare(png) {
  assert.ok(Buffer.isBuffer(png));
  const meta = await sharp(png).metadata();
  assert.equal(meta.format, 'png');
  assert.equal(meta.width, SQUARE);
  assert.equal(meta.height, SQUARE);
  assert.equal(meta.hasAlpha, false);
}

// ---------------------------------------------------------------- setlist square

test('setlist square: a 1080 x 1080 PNG for 1, 12, 13, 40 and 80 songs', async () => {
  assert.equal(SQUARE, 1080);
  for (const n of [1, 12, 13, 40, 80]) {
    await assertSquare(await renderSetlistSquare(show(n, n % 2 ? {} : { withBands: ['The Parking Lots', 'Wet Cement Summer'] })));
  }
});

test('setlist square: short sets get one big column, long sets two, very long ones are cut with "+ N more"', () => {
  const one = planSetlistSquare(show(1));
  assert.deepEqual([one.columns, one.shown, one.hidden], [1, 1, 0]);

  const twelve = planSetlistSquare(show(12));
  assert.equal(twelve.columns, 1);
  assert.ok(twelve.fontSize >= 28, `12 songs should be big, got ${twelve.fontSize}px`);
  assert.equal(twelve.hidden, 0);

  const forty = planSetlistSquare(show(40, { withBands: ['The Parking Lots'] }));
  assert.equal(forty.columns, 2);
  assert.equal(forty.hidden, 0);
  assert.ok(forty.fontSize >= 22, `40 songs must stay legible, got ${forty.fontSize}px`);

  const eighty = planSetlistSquare(show(80));
  assert.equal(eighty.columns, 2);
  assert.ok(eighty.hidden > 0);
  assert.equal(eighty.shown + eighty.hidden, 80);

  // every set up to 40 songs is shown whole, at a size a phone can read
  for (let n = 1; n <= 40; n++) {
    const plan = planSetlistSquare(show(n, { withBands: ['The Parking Lots', 'Wet Cement Summer'] }));
    assert.equal(plan.hidden, 0, `${n} songs`);
    assert.ok(plan.fontSize >= 24, `${n} songs: ${plan.fontSize}px`);
    if (n <= 12) assert.equal(plan.columns, 1, `${n} songs should be one column`);
  }
});

test('setlist square: labels are not numbered or counted', () => {
  const setlist = [song('One'), song('Two'), { type: 'label', text: 'encore' }, song('Three')];
  const plan = planSetlistSquare(show(0, { setlist }));
  assert.deepEqual([plan.shown, plan.hidden], [3, 0]);
});

test('setlist square: nasty characters neither throw nor break the picture', async () => {
  const nasty = show(0, {
    bandName: 'Les Garçons “Désolés” & <Søn>',
    title: '</svg><script>alert(1)</script> & "quotes" \'single\' ]]> <!-- -->',
    venue: 'L’Olympia <Bruno Coquatrix>',
    city: 'Île-de-France & Co.',
    withBands: ['Mötley “Crüe” & Friends', '<b>Bold</b>', 'Привет', '日本語', '🔥🔥🔥'],
    setlist: [
      song('Café Müller’s Last Stand'),
      song('“Quoted” & <Angled> Brackets'),
      song('e\u0301 decomposed, tab\tand\nnewline'),
      song('\u202Eoverride\u0000 null \uFFFF \uD800 lone surrogate'),
      song('Supercalifragilisticexpialidocious-and-then-some-more-letters-with-no-spaces-at-all-anywhere'),
      song('The Extraordinarily Long Song Title That Simply Refuses to Fit on One Line of Any Reasonable Setlist'),
      { type: 'label', text: 'encore & <more>' },
      song('שלום עולם'),
      song('👨‍👩‍👧‍👦'),
      song(''),
      song('   '),
    ],
    address: 'bandter.org/garçons-<désolés>/7-14-26?x=1&y="2"',
  });
  await assertSquare(await renderSetlistSquare(nasty));
  // empty and blank lines are dropped; the family emoji cannot be drawn, so that line goes too
  assert.equal(planSetlistSquare(nasty).shown, 7);
});

test('setlist square: missing and odd fields still make a picture', async () => {
  await assertSquare(await renderSetlistSquare({}));
  await assertSquare(await renderSetlistSquare({ bandName: 'A', showDate: 'not a date', setlist: [], hue: -725.5, address: null }));
  await assertSquare(await renderSetlistSquare(show(3, { venue: '', city: '', title: '', withBands: [] })));
  await assertSquare(await renderSetlistSquare(show(2, { bandName: 'The Extraordinarily Long Band Name Society of Greater Schenectady and Surrounding Counties' })));
});

test('setlist square: the same show always makes the same picture', async () => {
  const a = await renderSetlistSquare(show(14));
  const b = await renderSetlistSquare(show(14));
  assert.ok(a.equals(b));
  const other = await renderSetlistSquare(show(14, { hue: 200 }));
  assert.ok(!a.equals(other), 'the band hue should change the picture');
});

// ---------------------------------------------------------------- banners

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);
const scene = (w, h) => svg(w, h, `
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2a6b"/><stop offset=".5" stop-color="#c6417a"/><stop offset="1" stop-color="#ffb347"/></linearGradient></defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <circle cx="${w * 0.7}" cy="${h * 0.4}" r="${Math.min(w, h) * 0.2}" fill="#fffbe0"/>
  <rect x="${w * 0.1}" y="${h * 0.6}" width="${w * 0.3}" height="${h * 0.2}" fill="#0a0612"/>`);

async function assertBanner(made) {
  assert.equal(made.error, undefined, made.error);
  for (const key of ['clean', 'glitched']) {
    const meta = await sharp(made[key]).metadata();
    assert.equal(meta.format, 'webp', key);
    assert.equal(meta.width, BANNER.width, key);
    assert.equal(meta.height, BANNER.height, key);
    assert.equal(meta.hasAlpha, false, key);
    assert.equal(meta.exif, undefined, `${key} must not carry EXIF`);
  }
  const small = await sharp(made.glitchedSmall).metadata();
  assert.deepEqual([small.format, small.width, small.height], ['webp', BANNER_SMALL.width, BANNER_SMALL.height]);
}

test('BANNER is 3:1 and a whole number of glitch blocks', () => {
  assert.equal(BANNER.ratio, '3:1');
  assert.equal(BANNER.width / BANNER.height, 3);
  assert.equal(BANNER.width % BANNER_SMALL.width, 0);
  assert.equal(BANNER.width / BANNER_SMALL.width, BANNER.height / BANNER_SMALL.height);
  assert.equal(BANNER_SMALL.width % 8, 0);
  assert.equal(BANNER_SMALL.height % 8, 0);
});

test('makeBanner: a photo becomes a clean and a glitched WebP of exactly BANNER size, without its metadata', async () => {
  const photo = await sharp(scene(1600, 1200))
    .withExif({ IFD0: { Copyright: 'someone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '40/1 41/1 0/1' } })
    .jpeg({ quality: 85 })
    .toBuffer();
  assert.ok((await sharp(photo).metadata()).exif, 'the test photo should carry EXIF');
  const made = await makeBanner(photo);
  await assertBanner(made);
  assert.ok(!made.clean.equals(made.glitched));
});

test('makeBanner: the glitch is the same every time for the same file, and different for a different one', async () => {
  const one = await sharp(scene(900, 600)).png().toBuffer();
  const two = await sharp(scene(901, 600)).png().toBuffer();
  const [a, b, c] = [await makeBanner(one), await makeBanner(one), await makeBanner(two)];
  assert.ok(a.glitched.equals(b.glitched));
  assert.ok(a.glitchedSmall.equals(b.glitchedSmall));
  assert.ok(a.clean.equals(b.clean));
  assert.ok(!a.glitched.equals(c.glitched));
});

test('makeBanner: the glitched picture is made of 6 x 6 squares (240 x 80 scaled up, nothing smoothed)', async () => {
  const made = await makeBanner(await sharp(scene(1200, 400)).png().toBuffer());
  const k = BANNER.width / BANNER_SMALL.width;
  const { data } = await sharp(made.glitched).raw().toBuffer({ resolveWithObject: true });
  const small = await sharp(made.glitchedSmall).raw().toBuffer();
  for (const [x, y] of [[0, 0], [7, 5], [700, 250], [1439, 479], [333, 77]]) {
    const big = (y * BANNER.width + x) * 3;
    const cell = (Math.floor(y / k) * BANNER_SMALL.width + Math.floor(x / k)) * 3;
    assert.deepEqual([...data.subarray(big, big + 3)], [...small.subarray(cell, cell + 3)], `pixel ${x},${y}`);
  }
});

test('makeBanner: tiny, very wide, very tall, see-through, greyscale and drawn pictures all come out banner-shaped', async () => {
  const tinyLogo = await sharp(svg(24, 24, '<circle cx="12" cy="12" r="10" fill="#ffcc00"/>')).png().toBuffer();
  assert.ok((await sharp(tinyLogo).metadata()).hasAlpha);
  await assertBanner(await makeBanner(tinyLogo));
  await assertBanner(await makeBanner(await sharp(scene(4000, 40)).png().toBuffer()));
  await assertBanner(await makeBanner(await sharp(scene(40, 4000)).jpeg().toBuffer()));
  await assertBanner(await makeBanner(await sharp(scene(640, 480)).greyscale().png().toBuffer()));
  await assertBanner(await makeBanner(await sharp(scene(800, 600)).gif().toBuffer()));
  await assertBanner(await makeBanner(scene(300, 100)));                 // an SVG, as uploaded
});

test('makeBanner: a sideways phone photo is turned the right way up before cropping', async () => {
  // 600 x 1800 on disk, flagged "rotate 90": really an 1800 x 600 landscape, already 3:1
  const sideways = await sharp(scene(1800, 600)).rotate(270).withExif({}).jpeg().toBuffer();
  const flagged = await sharp(sideways).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const meta = await sharp(flagged).metadata();
  assert.deepEqual([meta.width, meta.height, meta.orientation], [600, 1800, 6]);
  await assertBanner(await makeBanner(flagged));
});

test('makeBanner: things that are not pictures, or are absurd, get a one-line error', async () => {
  const refused = [
    Buffer.from('hello, this is not an image'),
    Buffer.alloc(0),
    Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'),
    Buffer.from('<html><body>nope</body></html>'),
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0]),       // a JPEG that stops after its first header
    'a string, not a buffer',
    null,
    await sharp(scene(8, 8)).png().toBuffer(),                               // too small to be anything
    svg(20000, 20000, '<rect width="20000" height="20000" fill="red"/>'),    // 400 megapixels
    Buffer.alloc(BANNER_MAX_BYTES + 1, 0x41),                                // too many bytes
  ];
  for (const input of refused) {
    const made = await makeBanner(input);
    assert.equal(typeof made.error, 'string');
    assert.ok(made.error.length > 10 && !made.error.includes('\n'), made.error);
    assert.equal(made.clean, undefined);
    assert.equal(made.glitched, undefined);
  }
});
