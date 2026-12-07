// End-to-end tests for show recordings (a YouTube or Google Drive player on an
// entry) and fans' problem reports. YouTube and Drive are faked: nothing here
// touches the real sites. Run with `npm run test:e2e`.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

import * as bandsDb from '../../src/data/bands.js';
import * as entriesDb from '../../src/data/entries.js';
import { openForBand } from '../../src/data/recordings.js';
import { auth } from '../../src/firebase.js';
import { request, signIn, fanNameOf } from './helpers.js';

const run = Date.now().toString(36);
const band = `tape${run}`;
const emails = { band: `tapeband-${run}@example.test`, fan: `tapefan-${run}@example.test`, other: `tapeother-${run}@example.test`, admin: 'admin@example.test' };
const cookies = {};
const names = {};
const uids = {};
const realFetch = globalThis.fetch;
let asked = [];
let entryPath;
let entrySlug;

const VIDEO = 'aaaaaaaaaaa';
const PRIVATE_VIDEO = 'ppppppppppp';
const FILE = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const PRIVATE_FILE = '1PrivatePrivatePrivatePrivate0000';

/** Pretend YouTube and Drive: ids starting with "p"/"1Private" are private, "gone…" doesn't exist. */
function fakeGoogle(url, options) {
  const { hostname, pathname, searchParams } = new URL(String(url));
  if (hostname === 'www.youtube.com' && pathname === '/oembed') {
    asked.push(String(url));
    const id = new URL(searchParams.get('url')).searchParams.get('v');
    return new Response('{}', { status: id.startsWith('p') ? 401 : id.startsWith('gone') ? 404 : 200 });
  }
  if (hostname === 'drive.google.com') {
    asked.push(String(url));
    if (pathname.includes('1Private')) return new Response(null, { status: 302, headers: { location: 'https://accounts.google.com/ServiceLogin?continue=x' } });
    return new Response('<html></html>', { status: 200 });
  }
  return realFetch(url, options);
}

const post = (who, path, form) => request('main', path, { method: 'POST', cookie: cookies[who], form });
const get = (who, path) => request('main', path, who ? { cookie: cookies[who] } : {});
const page = async (who, path) => (await get(who, path)).text();
const edit = (fields) => post('band', `${entryPath}/edit`, {
  showDate: '2027-06-06', title: `Taped ${run}`, setlist: 'One\nTwo', body: 'We said things.', action: 'publish', ...fields,
});
const entry = () => entriesDb.getEntry(band, entrySlug);
const report = (who, form) => post(who, `${entryPath}/recording/report`, form);

before(async () => {
  globalThis.fetch = fakeGoogle;
  for (const [who, email] of Object.entries(emails)) {
    cookies[who] = await signIn(email);
    names[who] = await fanNameOf(cookies[who]);
    uids[who] = (await auth.getUserByEmail(email)).uid;
  }
  const { id } = await bandsDb.submitRegistration({ uid: uids.band, email: emails.band }, {
    name: 'Tape Band', slug: band, bandcampUrl: '', websiteUrl: '', formed: '', locality: '', memberCount: null, memberNames: [], adminEmails: [],
  });
  await bandsDb.approveRegistration(id);
  const made = await entriesDb.createEntry(band, { uid: uids.band }, {
    showDate: '2027-06-06', title: `Taped ${run}`, venue: '', city: '', setlist: 'One\nTwo', body: 'We said things.',
  }, { publish: true });
  entrySlug = made.slug;
  entryPath = `/${band}/${made.slug}`;
});

after(() => {
  globalThis.fetch = realFetch;
});

test('an entry without a recording has no player, and nothing to report', async () => {
  const res = await get(null, entryPath);
  assert.ok(!(await res.text()).includes('id="recording"'));
  assert.match(res.headers.get('content-security-policy'), /frame-src https:\/\/www\.youtube-nocookie\.com https:\/\/drive\.google\.com/);
  assert.equal((await report('fan', { reason: 'broken' })).status, 302);
  assert.equal((await openForBand(band)).length, 0);
});

test('the band adds a YouTube link in the editor and the entry gets a player', async () => {
  assert.match(await page('band', `${entryPath}/edit`), /name="recordingUrl"/);
  const res = await edit({ recordingUrl: `https://youtu.be/${VIDEO}?t=90` });
  assert.equal(res.headers.get('location'), entryPath, 'a playable link goes straight back to the entry');
  assert.deepEqual((await entry()).recording, { provider: 'youtube', id: VIDEO, kind: 'video', start: 90 });
  assert.equal((await entry()).version, 1, 'a recording is not a new version of the entry');

  const html = await page(null, entryPath);
  assert.match(html, new RegExp(`<iframe src="https://www.youtube-nocookie.com/embed/${VIDEO}\\?rel=0&amp;start=90"`));
  assert.match(html, /Video of the show/);
  assert.match(html, new RegExp(`href="https://www.youtube.com/watch\\?v=${VIDEO}&amp;t=90s"`));
  assert.match(html, /Sign in to report a problem/);
  // Listings mark it, and the editor shows the link again.
  assert.match(await page(null, `/${band}/`), /class="tapetag"/);
  assert.match(await page('band', `${entryPath}/edit`), new RegExp(`value="https://www.youtube.com/watch\\?v=${VIDEO}&amp;t=90s"`));
});

test('saving the entry from a form without the field leaves the recording alone', async () => {
  await post('band', `${entryPath}/edit`, { showDate: '2027-06-06', title: `Taped ${run}`, setlist: 'One\nTwo\nThree', body: 'We said things.', action: 'publish' });
  assert.equal((await entry()).recording.id, VIDEO);
  assert.equal((await entry()).version, 2, 'the setlist change is the new version');
});

test('links that are not one YouTube video or Drive file are refused, and nothing changes', async () => {
  for (const bad of ['https://vimeo.com/123', 'https://www.youtube.com/playlist?list=PLx', `https://drive.google.com/drive/folders/${FILE}`]) {
    const res = await edit({ recordingUrl: bad });
    assert.equal(res.status, 400, bad);
    assert.match(await res.text(), /field__error/);
  }
  assert.equal((await entry()).recording.id, VIDEO);
});

test('a fan reports a problem; only the band (and the site admin) see it', async () => {
  assert.match(await page('fan', entryPath), /Problem with this video\? Report it/);
  assert.equal((await report('fan', { reason: 'nonsense' })).status, 400);
  assert.equal((await report('fan', { reason: 'wrong', note: 'x'.repeat(400) })).status, 400);

  const res = await report('fan', { reason: 'wrong', note: 'This is <b>last</b> year’s show' });
  assert.equal(res.headers.get('location'), `${entryPath}?reported=1#recording`);
  const [filed] = await openForBand(band);
  assert.deepEqual([filed.reason, filed.fanName, filed.recording], ['wrong', names.fan, `youtube:${VIDEO}`]);

  // The fan sees their own; one report per recording.
  assert.match(await page('fan', entryPath), /You told the band/);
  const again = await report('fan', { reason: 'broken' });
  assert.equal(again.status, 400);
  assert.ok((await again.text()).includes('They have it.'), 'the page points at the report they already made');
  assert.equal((await openForBand(band)).length, 1);

  // Nobody else sees it.
  assert.ok(!(await page('other', entryPath)).includes('last</b>'));
  assert.ok(!(await page(null, entryPath)).includes('year’s show'));

  // The band sees it on the entry and in its inbox, escaped.
  const asBand = await page('band', entryPath);
  assert.match(asBand, /1 fan reported a problem/);
  assert.match(asBand, /This is &lt;b&gt;last&lt;\/b&gt; year’s show/);
  assert.ok(!asBand.includes('Report it'), 'the band fixes it; it does not report it');
  assert.match(await page('band', `/${band}/suggestions`), /Problems with recordings/);
  assert.equal((await get('fan', `/${band}/suggestions`)).status, 403);

  // So does the site admin.
  const admin = await (await request('admin', '/', { cookie: cookies.admin })).text();
  assert.match(admin, new RegExp(`${band} / 2027-06-06`));
});

test('the band marks a report sorted; that fan cannot report the same recording again', async () => {
  const [filed] = await openForBand(band);
  assert.equal((await post('other', `/${band}/recording-reports/${filed.id}`, {})).status, 403, 'not just anyone');
  assert.equal((await post('band', `/${band}/recording-reports/nope`, {})).status, 404);
  const res = await post('band', `/${band}/recording-reports/${filed.id}`, { back: entryPath });
  assert.equal(res.headers.get('location'), `${entryPath}#recording`);
  assert.equal((await openForBand(band)).length, 0);
  assert.match(await page('fan', entryPath), /They have looked at it/);
  assert.equal((await report('fan', { reason: 'broken' })).status, 400);
  // Somebody else still can.
  assert.equal((await report('other', { reason: 'broken' })).status, 302);
  assert.equal((await openForBand(band)).length, 1);
});

test('changing the link clears the reports about the old one; a private file is saved with a warning', async () => {
  asked = [];
  const res = await edit({ recordingUrl: `https://drive.google.com/file/d/${PRIVATE_FILE}/view?usp=sharing`, recordingKind: 'audio' });
  assert.equal(res.headers.get('location'), `${entryPath}/edit?tape=drive-private`);
  assert.equal(asked.length, 1);
  assert.deepEqual((await entry()).recording, { provider: 'drive', id: PRIVATE_FILE, kind: 'audio' });
  assert.equal((await openForBand(band)).length, 0, 'reports were about the old video');
  assert.match(await page('band', `${entryPath}/edit?tape=drive-private`), /Anyone with the link/);

  const html = await page('fan', entryPath);
  assert.match(html, /class="tape tape--audio"/);
  assert.match(html, new RegExp(`<iframe src="https://drive.google.com/file/d/${PRIVATE_FILE}/preview"`));
  assert.match(html, /Audio of the show/);
  // A new recording, so the fan who was cleared before can speak up again.
  assert.equal((await report('fan', { reason: 'broken', note: 'asks me to sign in' })).status, 302);

  // Same file, now as video: nothing to re-check, reports stay.
  asked = [];
  await edit({ recordingUrl: `https://drive.google.com/file/d/${PRIVATE_FILE}/view`, recordingKind: 'video' });
  assert.equal((await entry()).recording.kind, 'video');
  assert.equal(asked.length, 0);
  assert.equal((await openForBand(band)).length, 1);

  // A private YouTube video gets its own warning.
  const yt = await edit({ recordingUrl: `https://www.youtube.com/watch?v=${PRIVATE_VIDEO}` });
  assert.equal(yt.headers.get('location'), `${entryPath}/edit?tape=youtube-private`);
  assert.match(await page('band', `${entryPath}/edit?tape=youtube-private`), /private, or its owner has turned off embedding/);
});

test('the site admin can take a reported recording off; clearing the box does the same for the band', async () => {
  await report('other', { reason: 'wrong' });
  assert.equal((await request('admin', '/recordings/remove', { method: 'POST', cookie: cookies.fan, form: { band, slug: entrySlug } })).status, 403);
  const res = await request('admin', '/recordings/remove', { method: 'POST', cookie: cookies.admin, form: { band, slug: entrySlug } });
  assert.equal(res.status, 302);
  assert.equal((await entry()).recording, null);
  assert.equal((await openForBand(band)).length, 0);
  assert.ok(!(await page(null, entryPath)).includes('id="recording"'));
  assert.ok((await entry()).title, 'the entry itself is untouched');

  await edit({ recordingUrl: `https://drive.google.com/file/d/${FILE}/view` });
  assert.equal((await entry()).recording.id, FILE);
  await edit({ recordingUrl: '' });
  assert.equal((await entry()).recording, null);
});

test('a new entry can be published with its recording in one go', async () => {
  const res = await post('band', `/${band}/new`, { showDate: '2027-07-07', title: `Fresh ${run}`, action: 'publish', recordingUrl: `https://www.youtube.com/watch?v=${VIDEO}` });
  assert.equal(res.status, 302);
  const made = await entriesDb.getEntry(band, res.headers.get('location').split('/').pop());
  assert.deepEqual(made.recording, { provider: 'youtube', id: VIDEO, kind: 'video' });
});
