// End-to-end tests for the self-shelf and the year-end lists. Bandcamp and
// Subvert are faked: nothing here touches the real sites. Run with `npm run test:e2e`.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';

import { clock } from '../../src/lib/clock.js';
import { albumId } from '../../src/lib/albums.js';
import * as listsDb from '../../src/data/year-lists.js';
import { auth } from '../../src/firebase.js';
import { request, signIn, fanNameOf } from './helpers.js';

const run = Date.now().toString(36);
const cookies = {};
const names = {};
const uids = {};
const realFetch = globalThis.fetch;
const realNow = clock.now;
let coverBytes;
let fetched = [];

/** A pretend Bandcamp: /album/<year>-<n> came out in <year>; a few special pages misbehave. */
const album = (name) => `https://fake${run}.bandcamp.com/album/${name}`;
function fakeSites(url, options) {
  const { hostname, pathname } = new URL(String(url));
  if (!/bandcamp\.com$|bcbits\.com$|subvert\.fm$/.test(hostname)) return realFetch(url, options);
  fetched.push(String(url));
  const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
  if (hostname.endsWith('subvert.fm')) return html('<html><title>Vercel Security Checkpoint</title></html>', 429);
  if (hostname.endsWith('bcbits.com')) return new Response(coverBytes, { headers: { 'content-type': 'image/jpeg' } });
  const name = pathname.split('/').pop();
  if (name === 'gone') return html('nope', 404);
  if (name === 'undated') return html('<script type="application/ld+json">{"@type":"MusicAlbum","name":"Undated"}</script>');
  if (name === 'moved') return new Response(null, { status: 301, headers: { location: 'https://169.254.169.254/latest/meta-data' } });
  const year = name.slice(0, 4);
  const ld = { '@type': 'MusicAlbum', name: `Record ${name} <b>&`, datePublished: `${year}-05-0${1 + (name.length % 8)}`, byArtist: { name: 'Fake Artist' }, image: 'https://f4.bcbits.com/img/cover.jpg' };
  return html(`<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head></html>`);
}

const post = (who, path, form) => request('main', path, { method: 'POST', cookie: cookies[who], form });
const page = async (who, path) => (await request('main', path, who ? { cookie: cookies[who] } : {})).text();
const top = (who, year, form) => post(who, `/me/top/${year}`, form);
const at = (isoTime) => { clock.now = () => new Date(isoTime); };

before(async () => {
  globalThis.fetch = fakeSites;
  coverBytes = await sharp({ create: { width: 700, height: 700, channels: 3, background: '#3a7' } }).jpeg().toBuffer();
  for (const who of ['collector', 'visitor']) {
    cookies[who] = await signIn(`${who}-${run}@example.test`);
    names[who] = await fanNameOf(cookies[who]);
    uids[who] = (await auth.getUserByEmail(`${who}-${run}@example.test`)).uid;
  }
  at('2026-12-10T17:00:00Z'); // a December afternoon
});

after(() => {
  globalThis.fetch = realFetch;
  clock.now = realNow;
});

/* ---------- the self-shelf ---------- */

test('a fan shelves albums by link; they are filed under the release year we verified', async () => {
  assert.equal((await request('main', '/me/shelf', { method: 'POST', form: { action: 'add', url: album('2026-a') } })).status, 302, 'signed out → login');

  const added = await post('collector', '/me/shelf', { action: 'add', url: `${album('2026-a')}/?utm=1#buy` });
  assert.equal(added.headers.get('location'), `/fan/${names.collector}#shelf-2026`);
  await post('collector', '/me/shelf', { action: 'add', url: album('2011-old') });
  await post('collector', '/me/shelf', { action: 'add', url: album('2026-a') }); // again: no duplicate

  const profile = await page(null, `/fan/${names.collector}`);
  assert.match(profile, /Self-shelf \(2\)/);
  assert.ok(profile.indexOf('id="shelf-2026"') < profile.indexOf('id="shelf-2011"'), 'newest year first');
  assert.match(profile, /Record 2026-a &lt;b&gt;&amp;/, 'titles from other sites are escaped');
  assert.match(profile, new RegExp(`href="${album('2026-a')}"`), 'links to the album, tidied');
  assert.doesNotMatch(profile, /Add an album/, 'only the fan can add to their own shelf');
  assert.match(await page('collector', `/fan/${names.collector}`), /href="#add-album"/);

  // The cover was copied in once, shrunk, and is served from us.
  const cover = await request('main', `/covers/${albumId(album('2026-a'))}.webp`);
  assert.equal(cover.status, 200);
  const meta = await sharp(Buffer.from(await cover.arrayBuffer())).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['webp', 320, 320]);
  assert.equal((await request('main', '/covers/00000000000000000000.webp')).status, 404);

  // A second fan shelving the same record doesn't make us fetch the page again.
  const before = fetched.length;
  await post('visitor', '/me/shelf', { action: 'add', url: album('2026-a') });
  assert.equal(fetched.length, before, 'remembered');
});

test('links we can’t verify are refused with a reason, and nothing is added', async () => {
  const tries = [
    ['https://example.com/album/x', /Bandcamp or Subvert/],
    [`https://fake${run}.bandcamp.com/track/a-song`, /album’s own page/],
    [album('gone'), /no album at that address/],
    [album('undated'), /doesn’t say when the album came out/],
    [album('moved'), /couldn’t open that page/], // a redirect to an internal address is not followed
    ['https://subvert.fm/someone/some-record', /Subvert put a robot check/],
  ];
  for (const [url, why] of tries) {
    const res = await post('collector', '/me/shelf', { action: 'add', url });
    assert.equal(res.status, 400, url);
    assert.match(await res.text(), why, url);
  }
  assert.ok(!fetched.some((u) => u.includes('169.254')), 'never went near the internal address');
  assert.match(await page(null, `/fan/${names.collector}`), /Self-shelf \(2\)/);

  await post('collector', '/me/shelf', { action: 'remove', albumId: albumId(album('2011-old')) });
  assert.match(await page(null, `/fan/${names.collector}`), /Self-shelf \(1\)/);
});

/* ---------- year-end lists ---------- */

test('a year-end list: December only, 10 to 20 albums, other years flagged, then post', async () => {
  // Nothing before you start; then choose ranked or not.
  assert.equal((await top('collector', 2026, { action: 'add', url: album('2026-a') })).status, 400);
  assert.equal((await top('collector', 2026, { action: 'start', ranked: '1' })).status, 302);
  assert.equal((await top('collector', 2025, { action: 'start', ranked: '1' })).status, 400, 'not last year’s');

  // An album from another year is allowed, but the fan is told, and it's flagged for everyone.
  const offYear = await top('collector', 2026, { action: 'add', url: album('2011-old') });
  assert.equal(offYear.headers.get('location'), `/me/top?newtome=${albumId(album('2011-old'))}#list`);
  const warned = await page('collector', `/me/top?newtome=${albumId(album('2011-old'))}`);
  assert.match(warned, /that one isn&rsquo;t from 2026/);
  assert.match(warned, /class="newtome"[^>]*>2011 but new to me</);
  assert.match(await page('collector', `/fan/${names.collector}/top/2026`), />2011 but new to me</);
  await top('collector', 2026, { action: 'remove', albumId: albumId(album('2011-old')) });
  // One from the right year gets no flag and no warning.
  assert.equal((await top('collector', 2026, { action: 'add', url: album('2026-0') })).headers.get('location'), '/me/top#list');
  assert.doesNotMatch(await page('collector', '/me/top'), /class="newtome"/);
  await top('collector', 2026, { action: 'remove', albumId: albumId(album('2026-0')) });

  for (let n = 1; n <= 9; n += 1) await top('collector', 2026, { action: 'add', url: album(`2026-${n}`) });
  const early = await top('collector', 2026, { action: 'post' });
  assert.equal(early.status, 400);
  assert.match(await early.text(), /at least 10 albums/);
  assert.equal((await request('main', `/fan/${names.collector}/top/2026`)).status, 404, 'private until posted');
  assert.equal((await request('main', `/fan/${names.collector}/top/2026`, { cookie: cookies.collector })).status, 200, 'its owner can preview it');

  // It doesn't have to be on the shelf. The tenth makes it postable.
  await top('collector', 2026, { action: 'add', url: album('2026-10') });
  assert.equal((await top('collector', 2026, { action: 'add', url: album('2026-10') })).status, 400, 'no duplicates');
  assert.equal((await top('collector', 2026, { action: 'post' })).status, 302);

  const shown = await page(null, `/fan/${names.collector}/top/2026`);
  assert.match(shown, /Top 10 of 2026/);
  assert.match(shown, /Every album here came out in 2026/);
  assert.match(shown, /ranked/);
  assert.ok(shown.indexOf('Record 2026-1 ') < shown.indexOf('Record 2026-2 '), 'in the order they were added');
  assert.match(await page(null, `/fan/${names.collector}`), new RegExp(`/fan/${names.collector}/top/2026`), 'linked from the profile');

  // Ranked lists can be reordered; still editable after posting; never below 10 while posted; never above 20.
  await top('collector', 2026, { action: 'down', albumId: albumId(album('2026-1')) });
  const reordered = (await listsDb.getList(uids.collector, 2026)).albums.map((a) => a.title.split(' ')[1]);
  assert.deepEqual(reordered.slice(0, 2), ['2026-2', '2026-1']);
  assert.equal((await top('collector', 2026, { action: 'remove', albumId: albumId(album('2026-3')) })).status, 400);
  for (let n = 11; n <= 20; n += 1) await top('collector', 2026, { action: 'add', url: album(`2026-${n}`) });
  assert.equal((await top('collector', 2026, { action: 'add', url: album('2026-21') })).status, 400, '20 is the most');
  assert.equal((await top('collector', 2026, { action: 'remove', albumId: albumId(album('2026-3')) })).status, 302);
  await top('collector', 2026, { action: 'ranked', ranked: '0' });
  assert.match(await page(null, `/fan/${names.collector}/top/2026`), /in no particular order/);
  assert.equal((await listsDb.getList(uids.collector, 2026)).albums.length, 19);

  // Somebody else can't touch it: every action is on your own list.
  await top('visitor', 2026, { action: 'delete' });
  assert.equal((await listsDb.getList(uids.collector, 2026)).albums.length, 19);
});

test('on January 1 the list locks for good; it can still be deleted, but not redone', async () => {
  at('2027-01-01T05:00:00Z'); // midnight in New York
  for (const form of [{ action: 'add', url: album('2026-21') }, { action: 'remove', albumId: albumId(album('2026-1')) }, { action: 'ranked', ranked: '1' }, { action: 'up', albumId: albumId(album('2026-2')) }]) {
    const res = await top('collector', 2026, form);
    assert.equal(res.status, 400, form.action);
    assert.match(await res.text(), /locked/);
  }
  assert.equal((await listsDb.getList(uids.collector, 2026)).albums.length, 19);
  assert.match(await page(null, `/fan/${names.collector}/top/2026`), /Top 19 of 2026/, 'still on show');
  assert.match(await page('collector', '/me/top'), /closed until December/);
  assert.equal((await top('visitor', 2026, { action: 'start', ranked: '1' })).status, 400, 'too late to start one');
  assert.equal((await top('visitor', 2027, { action: 'start', ranked: '1' })).status, 400, 'and next year’s isn’t open yet');

  assert.equal((await top('collector', 2026, { action: 'delete' })).status, 302);
  assert.equal(await listsDb.getList(uids.collector, 2026), null);
  assert.equal((await request('main', `/fan/${names.collector}/top/2026`)).status, 404);
  assert.equal((await top('collector', 2026, { action: 'start', ranked: '1' })).status, 400, 'one chance a year');

  // Next December a new one opens.
  at('2027-12-01T05:00:00Z');
  assert.equal((await top('collector', 2027, { action: 'start', ranked: '0' })).status, 302);
  assert.equal((await listsDb.getList(uids.collector, 2027)).ranked, false);
});
