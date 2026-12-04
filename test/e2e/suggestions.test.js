// End-to-end tests for suggestions (a fan's private note to the band about an
// entry) and for listing other bands on a show's bill. Run with `npm run test:e2e`.

import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import * as bandsDb from '../../src/data/bands.js';
import * as entriesDb from '../../src/data/entries.js';
import { billmates, suggesters } from '../../src/data/mates.js';
import { openForBand } from '../../src/data/suggestions.js';
import { auth } from '../../src/firebase.js';
import { request, signIn, fanNameOf, seenCookieOf } from './helpers.js';

const run = Date.now().toString(36);
const emails = {
  host: `host-${run}@example.test`,
  guest: `guest-${run}@example.test`,
  pal: `pal-${run}@example.test`,
  fan: `sgfan-${run}@example.test`,
  pest: `pest-${run}@example.test`,
};
const host = `host${run}`;
const guest = `guest${run}`;
const pal = `pal${run}`;
const cookies = {};
const names = {};
const uids = {};
let entryPath;
let entrySlug;

async function makeBand(slug, name, who) {
  const { id } = await bandsDb.submitRegistration({ uid: uids[who], email: emails[who] }, {
    name, slug, bandcampUrl: '', websiteUrl: '', formed: '', locality: '', memberCount: null, memberNames: [], adminEmails: [],
  });
  await bandsDb.approveRegistration(id);
}

const post = (who, path, form) => request('main', path, { method: 'POST', cookie: cookies[who], form });
const suggest = (who, section, body) => post(who, `${entryPath}/suggestions`, { section, body });
const page = async (who, path) => (await request('main', path, { cookie: cookies[who] })).text();
const waiting = async () => openForBand(host);

before(async () => {
  for (const [who, email] of Object.entries(emails)) {
    cookies[who] = await signIn(email);
    names[who] = await fanNameOf(cookies[who]);
    uids[who] = (await auth.getUserByEmail(email)).uid;
  }
  await makeBand(host, 'Host Band', 'host');
  await makeBand(guest, 'Guest Band', 'guest');
  await makeBand(pal, 'Pal Band', 'pal');
  const entry = await entriesDb.createEntry(host, { uid: uids.host }, {
    showDate: '2027-05-05', title: `Triple Bill ${run}`, venue: '', city: '', setlist: 'One\nTwo', body: 'We said things.',
  }, { publish: true });
  entrySlug = entry.slug;
  entryPath = `/${host}/${entry.slug}`;
});

/* ---------- suggestions ---------- */

test('any signed-in fan can leave the band a suggestion; only the band sees it', async () => {
  assert.equal((await request('main', `${entryPath}/suggestions`, { method: 'POST', form: { section: 'setlist', body: 'x' } })).status, 302, 'signed out → login');
  assert.match(await (await request('main', entryPath)).text(), /Sign in to suggest a fix/);

  assert.equal((await suggest('fan', 'lyrics', 'nope')).status, 400, 'has to be about the setlist or the banter');
  assert.equal((await suggest('fan', 'setlist', '   ')).status, 400);
  const sent = await suggest('fan', 'setlist', 'Song two was <b>first</b>, actually.');
  assert.equal(sent.headers.get('location'), `${entryPath}?suggested=1#suggest`);

  // Another band's admin can suggest too (as a fan). The entry's own band can't: it can just edit.
  await suggest('guest', 'banter', 'You also thanked the sound guy.');
  await suggest('host', 'banter', 'note to self');
  assert.equal((await waiting()).length, 2);

  // The fan sees their own, with its status; nobody else's. Other fans see none.
  const mine = await page('fan', entryPath);
  assert.match(mine, /Song two was &lt;b&gt;first&lt;\/b&gt;, actually\./, 'plain text, escaped');
  assert.match(mine, /sent to the band/);
  assert.doesNotMatch(mine, /thanked the sound guy/);
  assert.doesNotMatch(await page('pest', entryPath), /Song two was/);
  assert.doesNotMatch(await (await request('main', entryPath)).text(), /Song two was/);

  // The band sees both, on the entry and in its inbox. Nobody else gets the inbox.
  const band = await page('host', entryPath);
  assert.match(band, /2 suggestions waiting/);
  assert.match(band, /thanked the sound guy/);
  assert.match(await page('host', `/${host}/suggestions`), /Song two was/);
  assert.equal((await request('main', `/${host}/suggestions`, { cookie: cookies.fan })).status, 403);
});

test('the band clears each one with Thanks or No Thanks; nothing is applied for them', async () => {
  const [first, second] = await waiting();
  assert.equal((await post('fan', `/${host}/suggestions/${first.id}`, { action: 'thanks' })).status, 403, 'only the band');

  await post('host', `/${host}/suggestions/${first.id}`, { action: 'thanks', back: entryPath });
  await post('host', `/${host}/suggestions/${second.id}`, { action: 'nothanks' });
  assert.equal((await waiting()).length, 0);

  assert.match(await page('fan', entryPath), /the band said thanks/);
  assert.match(await page('guest', entryPath), /the band said no thanks/);
  assert.equal((await entriesDb.getEntry(host, entrySlug)).setlist, 'One\nTwo', 'the entry itself is untouched');
  assert.equal((await entriesDb.getEntry(host, entrySlug)).version, 1);
});

test('after two No Thanks to the same fan, their next suggestion can be TAFLOC’d', async () => {
  const taflocUrl = `/${host}/suggestions/tafloc?fan=${names.pest}`;
  for (let i = 1; i <= 2; i += 1) {
    await suggest('pest', 'banter', `bad idea ${i}`);
    assert.doesNotMatch(await page('host', `/${host}/suggestions`), /TAFLOC\?/, `suggestion ${i}`);
    assert.equal((await request('main', taflocUrl, { cookie: cookies.host })).status, 302, 'not yet');
    const [sg] = await waiting();
    await post('host', `/${host}/suggestions/${sg.id}`, { action: 'nothanks' });
  }
  assert.equal((await post('host', `/${host}/suggestions/tafloc`, { fan: names.fan, action: 'tafloc' })).headers.get('location'), `/${host}/suggestions?oops=early`, 'a fan who was thanked can’t be');

  await suggest('pest', 'setlist', 'bad idea 3');
  assert.match(await page('host', `/${host}/suggestions`), /TAFLOC\?/);
  assert.match(await page('host', entryPath), /TAFLOC\?/, 'on the entry too');
  const confirm = await request('main', taflocUrl, { cookie: cookies.host });
  assert.equal(confirm.status, 200);
  assert.match(await confirm.text(), /Turn Away For Lack Of Chill/);
  assert.equal((await request('main', taflocUrl, { cookie: cookies.guest })).status, 403);

  await post('host', `/${host}/suggestions/tafloc`, { fan: names.pest, action: 'tafloc' });
  assert.equal(await suggesters.hasTaflocd(host, uids.pest), true);
  assert.equal((await waiting()).length, 0, 'what they had waiting is cleared');

  // The fan can't see the band any more, signed in or signed out on the same browser, and can't suggest.
  assert.equal((await request('main', `/${host}/`, { cookie: cookies.pest })).status, 404);
  assert.equal((await request('main', entryPath, { cookie: cookies.pest })).status, 404);
  assert.equal((await request('main', entryPath, { cookie: await seenCookieOf(cookies.pest) })).status, 404);
  assert.equal((await suggest('pest', 'setlist', 'still here')).status, 404);
  assert.equal((await request('main', entryPath, { cookie: cookies.fan })).status, 200, 'everyone else is fine');

  // The band can let them back in.
  assert.match(await page('host', `/${host}/suggestions`), /Let back in/);
  await post('host', `/${host}/suggestions/tafloc`, { fan: names.pest, action: 'untafloc' });
  assert.equal((await request('main', entryPath, { cookie: cookies.pest })).status, 200);
});

/* ---------- the bill ---------- */

const bill = (who, other, action = 'add') => post(who, `${entryPath}/bill`, { other, action });
const answer = (who, band, action) => post(who, `/${band}/billmates/bill`, { host, entry: entrySlug, action });
const billLine = async (who) => ((await page(who, entryPath)).match(/<p class="entry__bill"[^>]*>.*?<\/p>/s) || [''])[0];

test('a band can list other bands on a show; each one has to approve', async () => {
  assert.equal((await bill('guest', guest)).status, 403, 'only the entry’s band adds to its bill');
  await bill('host', host);
  await bill('host', 'no-such-band');
  await bill('host', guest);

  let entry = await entriesDb.getEntry(host, entrySlug);
  assert.deepEqual([entry.bill || [], entry.billPending], [[], [guest]]);
  assert.equal(await billLine('fan'), '', 'not shown until they approve');
  assert.match(await page('host', entryPath), /asked/, 'the host sees it pending');

  // The invited band finds it on its billmates page; nobody else can answer for it.
  assert.match(await page('guest', `/${guest}/billmates`), new RegExp(`Triple Bill ${run}`));
  assert.equal((await answer('host', guest, 'accept')).status, 403);
  await answer('guest', guest, 'accept');

  entry = await entriesDb.getEntry(host, entrySlug);
  assert.deepEqual([entry.bill, entry.billPending], [[guest], []]);
  assert.match(await billLine('fan'), new RegExp(`with <a href="/${guest}/">Guest Band</a>`), 'name links to their blog');

  // It's about this one show: the billmates list is untouched, and history doesn't grow.
  assert.equal(await billmates.relationship(host, guest), 'none');
  assert.equal(entry.version, 1);
});

test('billmates are approved automatically; a band can say no or take itself off', async () => {
  await billmates.request(host, pal);
  await billmates.accept(pal, host);
  await bill('host', pal);
  assert.deepEqual((await entriesDb.getEntry(host, entrySlug)).bill, [guest, pal], 'no approval needed between billmates');
  assert.match(await billLine('fan'), /Guest Band<\/a>, <a href="\/pal[^"]+\/">Pal Band<\/a>/);

  // Guest takes itself off; the host removes Pal; then Guest is asked again and says no.
  await answer('guest', guest, 'leave');
  await bill('host', pal, 'remove');
  assert.deepEqual((await entriesDb.getEntry(host, entrySlug)).bill, []);
  await bill('host', guest);
  await answer('guest', guest, 'reject');
  const entry = await entriesDb.getEntry(host, entrySlug);
  assert.deepEqual([entry.bill, entry.billPending], [[], []]);
  assert.equal(await billLine('fan'), '');
});

test('a band that has TAFLOC’d yours can’t be put on your bill', async () => {
  for (let i = 0; i < 2; i += 1) {
    await billmates.request(host, guest);
    await billmates.remove(guest, host);
  }
  await billmates.request(host, guest);
  await billmates.tafloc(guest, host);
  await bill('host', guest);
  assert.deepEqual((await entriesDb.getEntry(host, entrySlug)).billPending, []);
});
