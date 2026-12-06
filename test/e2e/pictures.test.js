// End-to-end tests for the two generated pictures: custom banners (a band's
// "bandner", a fan's "fandner") and the square setlist image.
// Run with `npm run test:e2e`.

import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';

import * as bandsDb from '../../src/data/bands.js';
import * as entriesDb from '../../src/data/entries.js';
import { getUser } from '../../src/data/users.js';
import { BANNER, BANNER_SMALL } from '../../src/lib/banner-image.js';
import { auth } from '../../src/firebase.js';
import { request, signIn, fanNameOf } from './helpers.js';

const run = Date.now().toString(36);
const slug = `pix${run}`;
const cookies = {};
const names = {};
const uids = {};

const photo = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } } }).jpeg().toBuffer();

/** Post a banner form: optionally a file, the glitch box, or action=remove. */
function bannerForm(who, path, { file, glitch = false, action = 'save' } = {}) {
  const data = new FormData();
  data.set('action', action);
  if (glitch) data.set('glitch', '1');
  if (file) data.set('banner', new File([file], 'pic.jpg', { type: 'image/jpeg' }));
  return request('main', path, { method: 'POST', cookie: cookies[who], multipart: data });
}

const headerOf = (html) => (html.match(/<header class="banner[^>]*>/) || [''])[0];
const page = async (path, who) => (await request('main', path, who ? { cookie: cookies[who] } : {})).text();

before(async () => {
  for (const who of ['band', 'fan']) {
    cookies[who] = await signIn(`pix${who}-${run}@example.test`);
    names[who] = await fanNameOf(cookies[who]);
    uids[who] = (await auth.getUserByEmail(`pix${who}-${run}@example.test`)).uid;
  }
  const { id } = await bandsDb.submitRegistration({ uid: uids.band, email: `pixband-${run}@example.test` }, {
    name: 'Picture Band', slug, bandcampUrl: '', websiteUrl: '', formed: '', locality: '', memberCount: null, memberNames: [], adminEmails: [],
  });
  await bandsDb.approveRegistration(id);
});

/* ---------- banners ---------- */

test('a band uploads a bandner of any shape; it is cropped to the banner shape and shown on its pages', async () => {
  assert.doesNotMatch(headerOf(await page(`/${slug}/`)), /banner--custom/, 'the default until then');
  assert.equal((await bannerForm('fan', `/${slug}/bandner`, { file: await photo(900, 900) })).status, 403, 'only the band');

  const res = await bannerForm('band', `/${slug}/bandner`, { file: await photo(300, 900) }); // small and tall
  assert.equal(res.headers.get('location'), `/${slug}/settings?saved=1#bandner`);
  const { banner } = await bandsDb.getBand(slug);
  assert.equal(banner.glitch, false);

  const header = headerOf(await page(`/${slug}/`));
  const url = `/uploads/banner/band/${slug}/${banner.id}/clean`;
  assert.match(header, /class="banner banner--band banner--custom"/);
  assert.ok(header.includes(`--banner-image: url('${url}')`));

  const image = await request('main', url);
  assert.equal(image.status, 200);
  assert.match(image.headers.get('cache-control'), /immutable/);
  const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height], [BANNER.width, BANNER.height], 'cropped and blown up to the banner shape');
});

test('glitch can be switched on and off without uploading again; removing goes back to the default', async () => {
  const first = (await bandsDb.getBand(slug)).banner;
  await bannerForm('band', `/${slug}/bandner`, { glitch: true });
  const glitched = (await bandsDb.getBand(slug)).banner;
  assert.deepEqual(glitched, { id: first.id, glitch: true });
  const header = headerOf(await page(`/${slug}/`));
  assert.match(header, /banner--custom banner--glitched/);
  assert.ok(header.includes(`/${first.id}/glitched`));
  const image = await request('main', `/uploads/banner/band/${slug}/${first.id}/glitched`);
  const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height], [BANNER_SMALL.width, BANNER_SMALL.height], 'stored tiny, shown enlarged with crisp pixels');

  // A new picture replaces the old files.
  await bannerForm('band', `/${slug}/bandner`, { file: await photo(4000, 500), glitch: true });
  const second = (await bandsDb.getBand(slug)).banner;
  assert.notEqual(second.id, first.id);
  assert.equal((await request('main', `/uploads/banner/band/${slug}/${first.id}/clean`)).status, 404);

  await bannerForm('band', `/${slug}/bandner`, { action: 'remove' });
  assert.equal((await bandsDb.getBand(slug)).banner, null);
  assert.doesNotMatch(headerOf(await page(`/${slug}/`)), /banner--custom/);
  assert.equal((await request('main', `/uploads/banner/band/${slug}/${second.id}/clean`)).status, 404);
});

test('things that are not pictures are refused', async () => {
  const data = new FormData();
  data.set('action', 'save');
  data.set('banner', new File(['definitely not a picture, just words'.repeat(20)], 'x.jpg', { type: 'image/jpeg' }));
  const res = await request('main', `/${slug}/bandner`, { method: 'POST', cookie: cookies.band, multipart: data });
  assert.equal(res.status, 400);
  assert.equal((await bandsDb.getBand(slug)).banner ?? null, null);
  assert.equal((await request('main', '/uploads/banner/band/../../x/y/clean')).status, 404);
});

test('a fan uploads a fandner for their own profile', async () => {
  assert.equal((await request('main', '/me/fandner', { method: 'POST', multipart: new FormData() })).status, 302, 'signed out → login');
  assert.match(headerOf(await page(`/fan/${names.fan}`)), /class="banner banner--fan"/, 'fans get a banner of their own, default art');

  const res = await bannerForm('fan', '/me/fandner', { file: await photo(1200, 800), glitch: true });
  assert.equal(res.headers.get('location'), '/me#fandner');
  const { banner } = await getUser(uids.fan);
  assert.equal(banner.glitch, true);
  const header = headerOf(await page(`/fan/${names.fan}`));
  assert.match(header, /banner--fan banner--custom banner--glitched/);
  assert.ok(header.includes(`/uploads/banner/fan/${uids.fan}/${banner.id}/glitched`));
  assert.match(await page('/me', 'fan'), /Your fandner/);
  assert.match(await page(`/${slug}/settings`, 'band'), /Your bandner/);
});

/* ---------- the setlist square ---------- */

test('an entry’s setlist can be downloaded or shared as a square picture', async () => {
  const songs = Array.from({ length: 18 }, (_, i) => `Song Number ${i + 1} & “Friends”`).join('\n');
  const entry = await entriesDb.createEntry(slug, { uid: uids.band }, {
    showDate: '2026-12-04', title: 'Square Night <3', venue: 'The Venue', city: 'Brooklyn, NY', setlist: `${songs}\n---\nOne More`, body: 'hi', shortlink: '12-4-26',
  }, { publish: true });
  const path = `/${slug}/${entry.slug}`;

  const html = await page(path);
  assert.match(html, new RegExp(`href="${path}/setlist.png\\?download=1" download`));
  assert.match(html, new RegExp(`data-share-image="${path}/setlist.png"`));
  assert.match(html, new RegExp(`property="og:image" content="[^"]+${path}/setlist.png"`), 'and it is the link preview when there is no flier');

  const res = await request('main', `${path}/setlist.png`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1080, 1080]);

  const download = await request('main', `${path}/setlist.png?download=1`);
  assert.match(download.headers.get('content-disposition'), /^attachment; filename=".+-2026-12-04-setlist\.png"$/);

  // No setlist, no square. And a draft's square is as private as the draft.
  const bare = await entriesDb.createEntry(slug, { uid: uids.band }, { showDate: '2026-12-05', title: 'Just Banter', venue: '', city: '', setlist: '', body: 'talk' }, { publish: true });
  assert.equal((await request('main', `/${slug}/${bare.slug}/setlist.png`)).status, 404);
  assert.doesNotMatch(await page(`/${slug}/${bare.slug}`), /setlist\.png/);
  const draft = await entriesDb.createEntry(slug, { uid: uids.band }, { showDate: '2026-12-06', title: 'Soon', venue: '', city: '', setlist: 'One', body: '' }, { publish: false });
  assert.equal((await request('main', `/${slug}/${draft.slug}/setlist.png`)).status, 404);
  assert.equal((await request('main', `/${slug}/${draft.slug}/setlist.png`, { cookie: cookies.band })).status, 200);
});
