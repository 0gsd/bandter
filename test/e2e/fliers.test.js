// End-to-end tests for show fliers: upload, show, download, replace, remove.
// Uses the Storage emulator. Run with `npm run test:e2e`.

import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';

import * as bandsDb from '../../src/data/bands.js';
import * as entriesDb from '../../src/data/entries.js';
import { auth } from '../../src/firebase.js';
import { request, signIn } from './helpers.js';

const run = Date.now().toString(36);
const slug = `flier${run}`;
const emails = { band: `flierband-${run}@example.test`, fan: `flierfan-${run}@example.test` };
const cookies = {};

/** A real little image in the given format, with EXIF-style metadata where the format has it. */
const picture = (format, { width = 300, height = 500 } = {}) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 30, b: 120 } } })
    .withExif({ IFD0: { Copyright: 'secret-location-data' } })
    .toFormat(format)
    .toBuffer();

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="200"><script>alert(1)</script><rect width="120" height="200" fill="#c0f"/></svg>';
const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';

const entryFields = { showDate: '2027-03-03', title: 'Flier Night', venue: 'The Hall', city: 'Town', setlist: 'One', body: 'hi' };

/** Post the editor form with (optionally) a file in the flier field. */
function save(path, { file, name, type, extra = {} } = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...entryFields, action: 'publish', ...extra })) data.set(key, value);
  if (file) data.set('flier', new File([file], name, { type }));
  return request('main', path, { method: 'POST', cookie: cookies.band, multipart: data });
}

const flierOf = async (entrySlug) => (await entriesDb.getEntry(slug, entrySlug)).flier;
const fileUrl = (entrySlug, flier, file) => `/fliers/${slug}/${entrySlug}/${flier.id}/${file}`;
const entrySlug = '2027-03-03-flier-night';
const entryPath = `/${slug}/${entrySlug}`;

before(async () => {
  for (const [who, email] of Object.entries(emails)) cookies[who] = await signIn(email);
  const uid = (await auth.getUserByEmail(emails.band)).uid;
  const { id } = await bandsDb.submitRegistration({ uid, email: emails.band }, {
    name: 'Flier Band', slug, bandcampUrl: '', websiteUrl: '', formed: '', locality: '', memberCount: null, memberNames: [], adminEmails: [],
  });
  await bandsDb.approveRegistration(id);
});

test('a band can attach a flier of any shape; the entry shows it with full-size and download links', async () => {
  const res = await save(`/${slug}/new`, { file: await picture('jpeg'), name: 'poster.JPG', type: 'image/jpeg' });
  assert.equal(res.headers.get('location'), entryPath);

  const flier = await flierOf(entrySlug);
  assert.equal(flier.kind, 'image');
  assert.equal(flier.ext, 'jpg');
  assert.deepEqual([flier.width, flier.height], [300, 500], 'kept its own proportions');

  const html = await (await request('main', entryPath)).text();
  assert.match(html, new RegExp(`<img src="${fileUrl(entrySlug, flier, 'preview.webp')}"`));
  assert.match(html, /href="#flier-full"/, 'opens full size without scripts');
  assert.match(html, new RegExp(`href="${fileUrl(entrySlug, flier, 'original.jpg')}\\?download=1" download`));
  assert.match(html, /property="og:image"/, 'and it is the picture when the link is shared');
  assert.ok(html.indexOf('class="flier"') < html.indexOf('entry__title'), 'at the top of the entry');

  const preview = await request('main', fileUrl(entrySlug, flier, 'preview.webp'));
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('content-type'), 'image/webp');
  assert.match(preview.headers.get('cache-control'), /immutable/);
  assert.equal((await sharp(Buffer.from(await preview.arrayBuffer())).metadata()).format, 'webp');

  const download = await request('main', `${fileUrl(entrySlug, flier, 'original.jpg')}?download=1`);
  assert.equal(download.headers.get('content-type'), 'image/jpeg');
  assert.match(download.headers.get('content-disposition'), /^attachment; filename=".+-2027-03-03-flier\.jpg"$/);
  assert.match(download.headers.get('content-security-policy'), /sandbox/);
  const original = Buffer.from(await download.arrayBuffer());
  assert.equal((await sharp(original).metadata()).exif, undefined, 'photo metadata (location) is stripped from JPEGs');
  assert.ok(!original.includes('secret-location-data'));
});

test('wrong ids, wrong names and other bands’ paths get nothing', async () => {
  const flier = await flierOf(entrySlug);
  assert.equal((await request('main', `/fliers/${slug}/${entrySlug}/nope/preview.webp`)).status, 404);
  assert.equal((await request('main', fileUrl(entrySlug, flier, 'original.png'))).status, 404);
  assert.equal((await request('main', fileUrl(entrySlug, flier, '../../secret'))).status, 404);
  assert.equal((await request('main', `/fliers/nosuchband/${entrySlug}/${flier.id}/preview.webp`)).status, 404);
});

test('only the band can change it; replacing retires the old file; removing works', async () => {
  const first = await flierOf(entrySlug);

  // A fan posting to the editor gets nowhere.
  const data = new FormData();
  data.set('flier', new File([await picture('png')], 'x.png', { type: 'image/png' }));
  assert.equal((await request('main', `${entryPath}/edit`, { method: 'POST', cookie: cookies.fan, multipart: data })).status, 403);

  // Saving the entry without choosing a file keeps the flier.
  await save(`${entryPath}/edit`);
  assert.equal((await flierOf(entrySlug)).id, first.id);

  // A wide PNG replaces the tall JPEG.
  await save(`${entryPath}/edit`, { file: await picture('png', { width: 640, height: 200 }), name: 'wide.png', type: 'image/png' });
  const second = await flierOf(entrySlug);
  assert.notEqual(second.id, first.id);
  assert.deepEqual([second.ext, second.width, second.height], ['png', 640, 200]);
  assert.equal((await request('main', fileUrl(entrySlug, first, 'preview.webp'))).status, 404, 'old address is gone');
  assert.equal((await request('main', fileUrl(entrySlug, second, 'preview.webp'))).status, 200);
  assert.equal((await entriesDb.getEntry(slug, entrySlug)).version, 1, 'a flier change is not a new version of the writing');

  await save(`${entryPath}/edit`, { extra: { removeFlier: '1' } });
  assert.equal(await flierOf(entrySlug), null);
  assert.doesNotMatch(await (await request('main', entryPath)).text(), /class="flier"/);
  assert.equal((await request('main', fileUrl(entrySlug, second, 'preview.webp'))).status, 404);
});

test('other formats: GIF, WebP and TIFF are shown as pictures; SVG is shown safely; PDF is a download', async () => {
  for (const format of ['gif', 'webp', 'tiff']) {
    await save(`${entryPath}/edit`, { file: await picture(format), name: `flier.${format}`, type: 'application/octet-stream' });
    const flier = await flierOf(entrySlug);
    assert.equal(flier.kind, 'image', format);
    assert.equal(flier.ext, format, `${format}: type comes from the contents, not the name`);
    assert.equal((await request('main', fileUrl(entrySlug, flier, 'preview.webp'))).status, 200, format);
  }

  // SVG: pages show a rasterised copy; the file itself only ever downloads, sandboxed.
  await save(`${entryPath}/edit`, { file: SVG, name: 'flier.svg', type: 'image/svg+xml' });
  const svg = await flierOf(entrySlug);
  assert.equal(svg.ext, 'svg');
  const shown = Buffer.from(await (await request('main', fileUrl(entrySlug, svg, 'preview.webp'))).arrayBuffer());
  assert.equal((await sharp(shown).metadata()).format, 'webp');
  const raw = await request('main', fileUrl(entrySlug, svg, 'original.svg'));
  assert.match(raw.headers.get('content-disposition'), /^attachment/);
  assert.match(raw.headers.get('content-security-policy'), /sandbox/);
  assert.equal(raw.headers.get('x-content-type-options'), 'nosniff');

  // PDF: no picture, just open/download.
  await save(`${entryPath}/edit`, { file: PDF, name: 'flier.pdf', type: 'application/pdf' });
  const pdf = await flierOf(entrySlug);
  assert.deepEqual([pdf.kind, pdf.ext], ['pdf', 'pdf']);
  assert.equal((await request('main', fileUrl(entrySlug, pdf, 'preview.webp'))).status, 404);
  const html = await (await request('main', entryPath)).text();
  assert.match(html, /flier--doc/);
  assert.match(html, /Open flier/);
  assert.equal((await request('main', fileUrl(entrySlug, pdf, 'original.pdf'))).headers.get('content-type'), 'application/pdf');
});

test('things that are not fliers are refused, and the entry is left alone', async () => {
  const before = await flierOf(entrySlug);
  const notAnImage = await save(`${entryPath}/edit`, { file: '<html><script>alert(1)</script></html>', name: 'flier.png', type: 'image/png' });
  assert.equal(notAnImage.status, 400);
  assert.match(await notAnImage.text(), /doesn’t look like a flier/);

  const tooBig = await save(`${entryPath}/edit`, { file: Buffer.alloc(15 * 1024 * 1024 + 1), name: 'huge.jpg', type: 'image/jpeg' });
  assert.equal(tooBig.status, 400);
  assert.match(await tooBig.text(), /over 15 MB/);

  assert.equal((await flierOf(entrySlug)).id, before.id);
});

test('a draft’s flier is as private as the draft', async () => {
  const res = await save(`/${slug}/new`, { file: await picture('png'), name: 'soon.png', type: 'image/png', extra: { title: 'Secret Show', action: 'save' } });
  const draftSlug = res.headers.get('location').split('/')[2];
  const flier = await flierOf(draftSlug);
  const url = fileUrl(draftSlug, flier, 'preview.webp');

  assert.equal((await request('main', url)).status, 404);
  assert.equal((await request('main', url, { cookie: cookies.fan })).status, 404);
  const mine = await request('main', url, { cookie: cookies.band });
  assert.equal(mine.status, 200);
  assert.match(mine.headers.get('cache-control'), /no-store/);

  // Deleting the draft takes its flier with it.
  await request('main', `/${slug}/${draftSlug}/delete`, { method: 'POST', cookie: cookies.band });
  assert.equal(await entriesDb.getEntry(slug, draftSlug), null);
});
