// End-to-end tests for subscribing to bands and reading them in a feed.
// Run with `npm run test:e2e`.

import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import * as bandsDb from '../../src/data/bands.js';
import * as entriesDb from '../../src/data/entries.js';
import { billmates } from '../../src/data/mates.js';
import { auth } from '../../src/firebase.js';
import { request, signIn } from './helpers.js';

const run = Date.now().toString(36);
const emails = { fay: `fay-${run}@example.test`, loudAdmin: `loud-${run}@example.test`, quietAdmin: `quiet-${run}@example.test` };
const loud = `loud${run}`;
const quiet = `quiet${run}`;
const cookies = {};
const uids = {};

async function makeBand(slug, name, email) {
  const { id } = await bandsDb.submitRegistration({ uid: uids[email], email }, {
    name, slug, bandcampUrl: '', websiteUrl: '', formed: '', locality: '', memberCount: null, memberNames: [], adminEmails: [],
  });
  await bandsDb.approveRegistration(id);
}

const post = (slug, title, publish = true) =>
  entriesDb.createEntry(slug, { uid: 'x' }, { showDate: '2027-01-02', title, venue: '', city: '', setlist: 'One', body: '' }, { publish });

const subscribe = (who, slug, action = 'subscribe', extra = {}) =>
  request('main', `/${slug}/subscribe`, { method: 'POST', cookie: cookies[who], form: { action, ...extra } });

const feed = async (who) => (await request('main', '/me/feed', { cookie: cookies[who] })).text();

before(async () => {
  for (const [who, email] of Object.entries(emails)) {
    cookies[who] = await signIn(email);
    uids[email] = (await auth.getUserByEmail(email)).uid;
  }
  await makeBand(loud, 'Loud Band', emails.loudAdmin);
  await makeBand(quiet, 'Quiet Band', emails.quietAdmin);
  await post(loud, `Loud Announcement ${run}`);
  await post(loud, `Loud Secret Draft ${run}`, false);
  await post(quiet, `Quiet Announcement ${run}`);
});

test('subscribing needs a signed-in fan; the feed is private', async () => {
  assert.equal((await request('main', `/${loud}/subscribe`, { method: 'POST', form: { action: 'subscribe' } })).status, 302);
  assert.equal((await request('main', '/me/feed')).status, 302);
  assert.match(await (await request('main', `/${loud}/`)).text(), /Sign in to subscribe/);
  assert.equal((await bandsDb.getBand(loud)).subscriberCount || 0, 0);
});

test('a fan’s feed is the published entries of the bands they subscribe to', async () => {
  assert.match(await feed('fay'), /not subscribed to any bands yet/);

  assert.equal((await subscribe('fay', loud)).headers.get('location'), `/${loud}/`);
  await subscribe('fay', loud); // pressing it twice changes nothing
  assert.equal((await bandsDb.getBand(loud)).subscriberCount, 1);

  const bandPage = await (await request('main', `/${loud}/`, { cookie: cookies.fay })).text();
  assert.match(bandPage, /Unsubscribe/);
  assert.match(bandPage, /1 subscriber/);

  const page = await feed('fay');
  assert.match(page, new RegExp(`Loud Announcement ${run}`));
  assert.doesNotMatch(page, /Loud Secret Draft/, 'drafts never appear');
  assert.doesNotMatch(page, /Quiet Announcement/, 'only subscribed bands');

  // A band posting later shows up without the fan doing anything.
  await post(loud, `Loud Encore ${run}`);
  assert.match(await feed('fay'), new RegExp(`Loud Encore ${run}`));

  // The front page gets a "From your bands" box for signed-in fans only.
  assert.match(await (await request('main', '/', { cookie: cookies.fay })).text(), /From your bands/);
  assert.doesNotMatch(await (await request('main', '/')).text(), /From your bands/);
});

test('unsubscribing empties the feed and the count', async () => {
  assert.equal((await subscribe('fay', loud, 'unsubscribe', { back: '/me/feed' })).headers.get('location'), '/me/feed');
  assert.equal((await bandsDb.getBand(loud)).subscriberCount, 0);
  assert.doesNotMatch(await feed('fay'), /Loud Announcement/);
});

test('a band that TAFLOCs yours drops out of your feed', async () => {
  await subscribe('quietAdmin', loud);
  assert.match(await feed('quietAdmin'), /Loud Announcement/);

  // Loud turns Quiet away for good (two declines, then TAFLOC on the third request).
  for (let i = 0; i < 2; i += 1) {
    await billmates.request(quiet, loud);
    await billmates.remove(loud, quiet);
  }
  await billmates.request(quiet, loud);
  assert.equal(await billmates.tafloc(loud, quiet), true);

  assert.doesNotMatch(await feed('quietAdmin'), /Loud Announcement/);
  assert.equal((await subscribe('quietAdmin', loud)).status, 404, 'and can’t be subscribed to');
});
