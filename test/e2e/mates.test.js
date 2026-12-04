// End-to-end tests for the two social lists: crowdmates (fan ↔ fan) and
// billmates (band ↔ band). Run with `npm run test:e2e`.

import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import * as bandsDb from '../../src/data/bands.js';
import * as entriesDb from '../../src/data/entries.js';
import { crowdmates, billmates } from '../../src/data/mates.js';
import { auth } from '../../src/firebase.js';
import { request, signIn, fanNameOf, seenCookieOf } from './helpers.js';

const run = Date.now().toString(36);
const emails = {
  ann: `ann-${run}@example.test`,
  bob: `bob-${run}@example.test`,
  cy: `cy-${run}@example.test`,
  redAdmin: `red-${run}@example.test`,
  blueAdmin: `blue-${run}@example.test`,
  dee: `dee-${run}@example.test`, // asks too many times
  ed: `ed-${run}@example.test`, // has had enough
  greenAdmin: `green-${run}@example.test`,
};
const red = `red${run}`;
const blue = `blue${run}`;
const green = `green${run}`;
const cookies = {};
const names = {};
const uids = {};

/** Create an approved band run by `email`, skipping the admin queue. */
async function makeBand(slug, name, email) {
  const uid = (await auth.getUserByEmail(email)).uid;
  const { id } = await bandsDb.submitRegistration({ uid, email }, {
    name, slug, bandcampUrl: '', websiteUrl: '', formed: '', locality: '', memberCount: null, memberNames: [], adminEmails: [],
  });
  await bandsDb.approveRegistration(id);
}

before(async () => {
  for (const [who, email] of Object.entries(emails)) {
    cookies[who] = await signIn(email);
    names[who] = await fanNameOf(cookies[who]);
    uids[who] = (await auth.getUserByEmail(email)).uid;
  }
  await makeBand(red, 'Red Band', emails.redAdmin);
  await makeBand(blue, 'Blue Band', emails.blueAdmin);
  await makeBand(green, 'Green Band', emails.greenAdmin);
});

const mateAction = (who, target, action, extra = {}) =>
  request('main', `/fan/${names[target]}/crowdmates`, { method: 'POST', cookie: cookies[who], form: { action, ...extra } });
const billAction = (who, band, other, action, extra = {}) =>
  request('main', `/${band}/billmates`, { method: 'POST', cookie: cookies[who], form: { action, other, ...extra } });

/* ---------- crowdmates ---------- */

test('crowdmates need both fans: one asks, the other accepts', async () => {
  const signedOut = await request('main', `/fan/${names.bob}/crowdmates`, { method: 'POST', form: { action: 'request' } });
  assert.equal(signedOut.status, 302, 'signed out → login');
  assert.equal(await crowdmates.relationship(uids.ann, uids.bob), 'none');

  assert.equal((await mateAction('ann', 'bob', 'request')).status, 302);
  assert.equal(await crowdmates.relationship(uids.ann, uids.bob), 'outgoing');
  assert.equal(await crowdmates.relationship(uids.bob, uids.ann), 'incoming');

  // Not mates yet, so not listed on either public profile.
  const bobProfile = await (await request('main', `/fan/${names.bob}`)).text();
  assert.doesNotMatch(bobProfile, new RegExp(`href="/fan/${names.ann}"`));

  // Ann can't accept her own request.
  await mateAction('ann', 'bob', 'accept');
  assert.equal(await crowdmates.relationship(uids.ann, uids.bob), 'outgoing');

  // Bob sees it waiting, and accepts.
  const bobPage = await (await request('main', '/me/crowdmates', { cookie: cookies.bob })).text();
  assert.match(bobPage, /Requests waiting for you/);
  assert.match(bobPage, new RegExp(names.ann));
  await mateAction('bob', 'ann', 'accept', { back: '/me/crowdmates' });
  assert.equal(await crowdmates.relationship(uids.ann, uids.bob), 'mates');

  // Now it's public on both profiles.
  assert.match(await (await request('main', `/fan/${names.bob}`)).text(), new RegExp(`href="/fan/${names.ann}"`));
  assert.match(await (await request('main', `/fan/${names.ann}`)).text(), new RegExp(`href="/fan/${names.bob}"`));
});

test('asking someone who already asked you makes you crowdmates', async () => {
  await mateAction('cy', 'ann', 'request');
  await mateAction('ann', 'cy', 'request');
  assert.equal(await crowdmates.relationship(uids.ann, uids.cy), 'mates');
});

test('you cannot crowdmate yourself, and bogus actions are refused', async () => {
  const self = await mateAction('ann', 'ann', 'request');
  assert.equal(self.headers.get('location'), '/me/crowdmates?oops=self');
  const bogus = await mateAction('bob', 'cy', 'befriend');
  assert.equal(bogus.headers.get('location'), '/me/crowdmates?oops=action');
  assert.equal(await crowdmates.relationship(uids.bob, uids.cy), 'none');
});

test('the crowdmates feed shows where mates clapped and commented, and only to you', async () => {
  const entry = await entriesDb.createEntry(red, { uid: uids.redAdmin }, {
    showDate: '2005-06-11', title: `Feed Night ${run}`, venue: '', city: '', setlist: '', body: 'hi',
  }, { publish: true });
  const path = `/${red}/${entry.slug}`;
  await request('main', `${path}/clap`, { method: 'POST', cookie: cookies.bob, form: { claps: '9' } });
  await request('main', `${path}/comments`, { method: 'POST', cookie: cookies.bob, form: { body: 'front row report' } });

  const annFeed = await (await request('main', '/me/crowdmates', { cookie: cookies.ann })).text();
  assert.match(annFeed, new RegExp(`Feed Night ${run}`));
  assert.match(annFeed, /9 claps/);
  assert.match(annFeed, /front row report/);

  // Bob shares a mate with Cy (Ann) but isn't Cy's mate: Cy's feed has none of Bob's doings.
  const cyFeed = await (await request('main', '/me/crowdmates', { cookie: cookies.cy })).text();
  assert.doesNotMatch(cyFeed, /front row report/);
  // …though Bob's profile tells Cy they are connected through someone.
  assert.match(await (await request('main', `/fan/${names.bob}`, { cookie: cookies.cy })).text(), /is in your extended network/);

  assert.equal((await request('main', '/me/crowdmates')).status, 302, 'the feed is private');
});

test('either fan can end it', async () => {
  await mateAction('bob', 'ann', 'remove');
  assert.equal(await crowdmates.relationship(uids.ann, uids.bob), 'none');
  assert.doesNotMatch(await (await request('main', `/fan/${names.bob}`)).text(), new RegExp(`href="/fan/${names.ann}"`));
  assert.doesNotMatch(await (await request('main', '/me/crowdmates', { cookie: cookies.ann })).text(), /front row report/);
});

/* ---------- billmates ---------- */

test('only a band’s own admins can manage its billmates', async () => {
  assert.equal((await request('main', `/${red}/billmates`)).status, 302, 'signed out → login');
  assert.equal((await request('main', `/${red}/billmates`, { cookie: cookies.ann })).status, 403, 'a fan with no band');
  assert.equal((await request('main', `/${red}/billmates`, { cookie: cookies.blueAdmin })).status, 403, 'another band’s admin');
  assert.equal((await request('main', `/${red}/billmates`, { cookie: cookies.redAdmin })).status, 200);

  assert.equal((await billAction('ann', red, blue, 'request')).status, 403);
  assert.equal((await billAction('blueAdmin', red, blue, 'request')).status, 403, 'can’t request on another band’s behalf');
  assert.equal(await billmates.relationship(red, blue), 'none');
});

test('billmates need both bands, and are recorded as the bands, not the people', async () => {
  await billAction('redAdmin', red, blue, 'request');
  assert.equal(await billmates.relationship(red, blue), 'outgoing');

  // Red's own admin can't accept on Blue's behalf, even by posting to Blue's URL.
  assert.equal((await billAction('redAdmin', blue, red, 'accept')).status, 403);
  assert.equal(await billmates.relationship(blue, red), 'incoming');
  assert.doesNotMatch(await (await request('main', `/${red}/`)).text(), new RegExp(`href="/${blue}/"`), 'not public until accepted');

  const bluePage = await (await request('main', `/${blue}/billmates`, { cookie: cookies.blueAdmin })).text();
  assert.match(bluePage, /Requests waiting for you/);
  assert.match(bluePage, /Red Band/);
  assert.doesNotMatch(bluePage, new RegExp(names.redAdmin), 'the requesting admin’s fan name is nowhere on it');

  await billAction('blueAdmin', blue, red, 'accept');
  assert.equal(await billmates.relationship(red, blue), 'mates');

  // Public on both blogs.
  assert.match(await (await request('main', `/${red}/`)).text(), new RegExp(`href="/${blue}/"`));
  assert.match(await (await request('main', `/${blue}/`)).text(), new RegExp(`href="/${red}/"`));

  // The two stores are separate: being billmates says nothing about the fans.
  assert.equal(await crowdmates.relationship(uids.redAdmin, uids.blueAdmin), 'none');
  assert.doesNotMatch(await (await request('main', `/fan/${names.redAdmin}`)).text(), new RegExp(`${names.blueAdmin}|Red Band|${red}`));
});

test('a band admin visiting another band’s blog can act as their own band', async () => {
  await billAction('blueAdmin', blue, red, 'remove', { back: `/${red}/` });
  assert.equal(await billmates.relationship(red, blue), 'none');

  const offer = await (await request('main', `/${red}/`, { cookie: cookies.blueAdmin })).text();
  assert.match(offer, new RegExp(`action="/${blue}/billmates"`), 'offer box posts as Blue');
  assert.doesNotMatch(await (await request('main', `/${red}/`, { cookie: cookies.ann })).text(), /Add as a billmate/, 'fans without a band get no offer');

  const res = await billAction('blueAdmin', blue, red, 'request', { back: `/${red}/` });
  assert.equal(res.headers.get('location'), `/${red}/`);
  assert.equal(await billmates.relationship(blue, red), 'outgoing');
  await billAction('blueAdmin', blue, red, 'remove');
});

test('billmate requests to yourself or to bands that do not exist go nowhere', async () => {
  assert.equal((await billAction('redAdmin', red, red, 'request')).headers.get('location'), `/${red}/billmates?oops=self`);
  assert.equal((await billAction('redAdmin', red, 'no-such-band', 'request')).headers.get('location'), `/${red}/billmates?oops=unknown`);
  const evil = await billAction('redAdmin', red, blue, 'request', { back: 'https://evil.example/' });
  assert.equal(evil.headers.get('location'), `/${red}/billmates`, 'no open redirect through "back"');
});

test('the public history says the band wrote it, not which admin', async () => {
  const entry = await entriesDb.createEntry(blue, { uid: uids.blueAdmin }, {
    showDate: '2006-01-01', title: `History Night ${run}`, venue: '', city: '', setlist: '', body: 'v1',
  }, { publish: true });
  const html = await (await request('main', `/${blue}/${entry.slug}/history`)).text();
  assert.match(html, /Blue Band/);
  assert.doesNotMatch(html, new RegExp(names.blueAdmin));
});

/* ---------- TAFLOC ---------- */

test('TAFLOC? is offered on a fan’s third request, after two declines, and shuts them out', async () => {
  const edPage = async () => (await request('main', '/me/crowdmates', { cookie: cookies.ed })).text();

  // A cancelled request doesn't count against anyone.
  await mateAction('dee', 'ed', 'request');
  await mateAction('dee', 'ed', 'remove');

  // Two real declines. No TAFLOC? yet, and it can't be forced.
  for (let i = 0; i < 2; i += 1) {
    await mateAction('dee', 'ed', 'request');
    assert.doesNotMatch(await edPage(), /TAFLOC\?/, `request ${i + 1}`);
    assert.equal((await request('main', `/fan/${names.dee}/tafloc`, { cookie: cookies.ed })).status, 302, 'no confirm page yet');
    assert.equal((await mateAction('ed', 'dee', 'tafloc')).headers.get('location'), '/me/crowdmates?oops=early');
    await mateAction('ed', 'dee', 'remove');
  }
  assert.equal(await crowdmates.hasTaflocd(uids.ed, uids.dee), false);

  // Third request: the button appears, spelled out on hover, and leads to a confirmation.
  await mateAction('dee', 'ed', 'request');
  const page = await edPage();
  assert.match(page, new RegExp(`href="/fan/${names.dee}/tafloc"`));
  assert.match(page, /data-tip="Turn Away For Lack Of Chill \/ Class \/ Composure \/ Common-decency"/);
  assert.match(await (await request('main', `/fan/${names.dee}`, { cookie: cookies.ed })).text(), /TAFLOC\?/, 'also on their profile');
  const confirm = await request('main', `/fan/${names.dee}/tafloc`, { cookie: cookies.ed });
  assert.equal(confirm.status, 200);
  assert.match(await confirm.text(), /Turn Away For Lack Of Chill \/ Class \/ Composure \/ Common-decency/);

  // Ed leaves a comment somewhere public first, then TAFLOCs Dee.
  const entry = await entriesDb.createEntry(red, { uid: uids.redAdmin }, {
    showDate: '2007-07-07', title: `Chill Night ${run}`, venue: '', city: '', setlist: '', body: 'x',
  }, { publish: true });
  const entryPath = `/${red}/${entry.slug}`;
  await request('main', `${entryPath}/comments`, { method: 'POST', cookie: cookies.ed, form: { body: 'ed was here' } });

  assert.equal((await mateAction('ed', 'dee', 'tafloc')).headers.get('location'), '/me/crowdmates');
  assert.equal(await crowdmates.hasTaflocd(uids.ed, uids.dee), true);
  assert.equal(await crowdmates.relationship(uids.ed, uids.dee), 'none', 'the request is thrown out');

  // Dee, signed in, can't see Ed at all, and can't ask again.
  assert.equal((await request('main', `/fan/${names.ed}`, { cookie: cookies.dee })).status, 404);
  assert.equal((await request('main', `/fan-id/${uids.ed}`, { cookie: cookies.dee })).status, 404);
  assert.equal((await mateAction('dee', 'ed', 'request')).status, 404);
  assert.equal(await crowdmates.relationship(uids.dee, uids.ed), 'none');
  assert.doesNotMatch(await (await request('main', entryPath, { cookie: cookies.dee })).text(), /ed was here/, 'nor Ed’s comments');

  // Signing out doesn't bring Ed back: the browser still remembers it was Dee.
  const deeSignedOut = await seenCookieOf(cookies.dee);
  assert.equal((await request('main', `/fan/${names.ed}`, { cookie: deeSignedOut })).status, 404);
  assert.doesNotMatch(await (await request('main', entryPath, { cookie: deeSignedOut })).text(), /ed was here/);
  assert.equal((await request('main', '/me', { cookie: deeSignedOut })).status, 302, 'that cookie signs nobody in');
  // It can't be forged or edited…
  const forged = deeSignedOut.replace(/=[^.]+/, `=${uids.ann}`);
  assert.equal((await request('main', `/fan/${names.ed}`, { cookie: forged })).status, 200);
  // …and everyone else, and any browser Dee has never signed in on, still sees Ed.
  assert.equal((await request('main', `/fan/${names.ed}`, { cookie: cookies.ann })).status, 200);
  assert.equal((await request('main', `/fan/${names.ed}`)).status, 200);
  assert.match(await (await request('main', entryPath, { cookie: cookies.ann })).text(), /ed was here/);
  // The band whose entry it is still sees every comment, so it can moderate.
  assert.match(await (await request('main', entryPath, { cookie: cookies.redAdmin })).text(), /ed was here/);

  // Ed sees Dee under TAFLOC'd and can let them back in, with a clean slate.
  assert.match(await edPage(), /Let back in/);
  await mateAction('ed', 'dee', 'untafloc');
  assert.equal((await request('main', `/fan/${names.ed}`, { cookie: cookies.dee })).status, 200);
  await mateAction('dee', 'ed', 'request');
  assert.doesNotMatch(await edPage(), /TAFLOC\?/, 'declines were reset');
});

test('a band can TAFLOC a band; the turned-away band’s admins can no longer see its blog', async () => {
  const redPage = async () => (await request('main', `/${red}/billmates`, { cookie: cookies.redAdmin })).text();
  const entry = await entriesDb.createEntry(red, { uid: uids.redAdmin }, {
    showDate: '2008-08-08', title: `Private Party ${run}`, venue: '', city: '', setlist: '', body: 'x',
  }, { publish: true });
  const taflocUrl = `/${red}/billmates/tafloc?other=${green}`;

  for (let i = 0; i < 2; i += 1) {
    await billAction('greenAdmin', green, red, 'request');
    assert.doesNotMatch(await redPage(), /TAFLOC\?/);
    await billAction('redAdmin', red, green, 'remove');
  }
  await billAction('greenAdmin', green, red, 'request');
  assert.match(await redPage(), /TAFLOC\?/);

  // Only Red's admins get the confirm page, and it says what it means.
  assert.equal((await request('main', taflocUrl, { cookie: cookies.greenAdmin })).status, 403);
  const confirm = await request('main', taflocUrl, { cookie: cookies.redAdmin });
  assert.equal(confirm.status, 200);
  assert.match(await confirm.text(), /Turn Away For Lack Of Chill/);

  await billAction('redAdmin', red, green, 'tafloc');
  assert.equal(await billmates.hasTaflocd(red, green), true);

  // Green's admin: Red has vanished — blog, entry, history, feed — and can't be asked.
  for (const path of [`/${red}/`, `/${red}/${entry.slug}`, `/${red}/${entry.slug}/history`, `/${red}/feed.xml`]) {
    assert.equal((await request('main', path, { cookie: cookies.greenAdmin })).status, 404, path);
  }
  assert.equal((await billAction('greenAdmin', green, red, 'request')).headers.get('location'), `/${green}/billmates?oops=unknown`);
  assert.doesNotMatch(await (await request('main', `/${green}/billmates`, { cookie: cookies.greenAdmin })).text(), new RegExp(`value="${red}"`), 'not in the list of bands to ask');
  assert.equal((await request('main', `/${green}/`, { cookie: cookies.greenAdmin })).status, 200, 'their own blog is fine');
  // Signed out on the same browser: still nothing.
  const greenSignedOut = await seenCookieOf(cookies.greenAdmin);
  assert.equal((await request('main', `/${red}/`, { cookie: greenSignedOut })).status, 404);
  assert.equal((await request('main', `/${red}/${entry.slug}`, { cookie: greenSignedOut })).status, 404);

  // Fans, other bands and signed-out visitors are unaffected; it's band-to-band only.
  assert.equal((await request('main', `/${red}/`, { cookie: cookies.ann })).status, 200);
  assert.equal((await request('main', `/${red}/`, { cookie: cookies.blueAdmin })).status, 200);
  assert.equal((await request('main', `/${red}/`)).status, 200);
  assert.equal(await crowdmates.hasTaflocd(uids.redAdmin, uids.greenAdmin), false, 'the admins’ fan identities are untouched');
  assert.equal((await request('main', `/fan/${names.redAdmin}`, { cookie: cookies.greenAdmin })).status, 200);

  // Red can undo it.
  assert.match(await redPage(), /Let back in/);
  await billAction('redAdmin', red, green, 'untafloc');
  assert.equal(await billmates.hasTaflocd(red, green), false);
});
