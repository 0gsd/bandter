// End-to-end test of the whole product flow against the Firebase emulators:
// register a band → admin approves → band writes → fan claps and comments →
// best-of. Run with `npm run test:e2e` (starts the emulators for you).
//
// Requests go straight into the app's fetch handler; no HTTP port is opened.

import test, { before } from 'node:test';
import assert from 'node:assert/strict';

import { safeNext, siteUrl } from '../../src/config.js';
import { HOSTS, request, signIn } from './helpers.js';

const run = Date.now().toString(36);
const slug = `e2e${run}`;
const entryPath = `/${slug}/2005-06-11-the-rust-room`;
let admin, band, fan, outsider;

before(async () => {
  [admin, band, fan, outsider] = await Promise.all([
    signIn('admin@example.test'), // listed in ADMIN_EMAILS in .env.dev
    signIn(`band-${run}@example.test`),
    signIn(`fan-${run}@example.test`),
    signIn(`outsider-${run}@example.test`),
  ]);
});

test('public pages render for signed-out visitors', async () => {
  for (const [site, path] of [['main', '/'], ['main', '/bands'], ['bestof', '/'], ['login', '/']]) {
    const res = await request(site, path);
    assert.equal(res.status, 200, `${site}${path}`);
    assert.match(await res.text(), /<!doctype html>/i);
  }
  assert.equal((await request('main', '/no-such-band/')).status, 404);
});

test('signed-out visitors are sent to the login site', async () => {
  const res = await request('main', '/register');
  assert.equal(res.status, 302);
  assert.ok(res.headers.get('location').startsWith(siteUrl('login', '/?next=')));
});

test('state-changing requests must come from our own pages', async () => {
  const res = await request('main', '/register', { method: 'POST', cookie: band, form: { name: 'x', slug: 'xx' }, origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  const none = await request('main', '/register', { method: 'POST', cookie: band, form: { name: 'x', slug: 'xx' }, origin: null });
  assert.equal(none.status, 403);
});

test('post-login redirects only go to our own sites', () => {
  const home = siteUrl('main', '/');
  assert.equal(safeNext(siteUrl('admin', '/x')), siteUrl('admin', '/x'));
  assert.equal(safeNext('https://evil.example/'), home);
  assert.equal(safeNext(`http://evil.${HOSTS.main}/`), home);
  assert.equal(safeNext('javascript:alert(1)'), home);
  assert.equal(safeNext(undefined), home);
});

test('a band registers and waits for approval', async () => {
  const bad = await request('main', '/register', { method: 'POST', cookie: band, form: { name: '', slug: 'admin' } });
  assert.equal(bad.status, 400);

  const res = await request('main', '/register', {
    method: 'POST', cookie: band,
    form: { name: 'The Monitor Wedges', slug, locality: 'Dayton, OH', memberCount: '4', memberNames: 'Dot\nHank', adminEmails: '' },
  });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/me?registered=1');

  const me = await (await request('main', '/me', { cookie: band })).text();
  assert.match(me, new RegExp(slug));

  const blog = await request('main', `/${slug}/`);
  assert.equal(blog.status, 404, 'not live until approved');

  const dupe = await request('main', '/register', { method: 'POST', cookie: outsider, form: { name: 'Copycats', slug } });
  assert.equal(dupe.status, 400, 'slug is held while pending');
});

test('only the admin gets into the admin site, and can approve', async () => {
  assert.equal((await request('admin', '/')).status, 302);
  assert.equal((await request('admin', '/', { cookie: band })).status, 403);

  const page = await request('admin', '/', { cookie: admin });
  assert.equal(page.status, 200);
  assert.match(await page.text(), new RegExp(slug), 'pending request is listed');
  const { listRegistrations } = await import('../../src/data/bands.js');
  const regId = (await listRegistrations('pending')).find((r) => r.slug === slug).id;

  const denied = await request('admin', `/registrations/${regId}`, { method: 'POST', cookie: band, form: { decision: 'approve' } });
  assert.equal(denied.status, 403);

  const ok = await request('admin', `/registrations/${regId}`, { method: 'POST', cookie: admin, form: { decision: 'approve', note: 'welcome' } });
  assert.equal(ok.status, 302);

  assert.equal((await request('main', `/${slug}`)).status, 301);
  const blog = await request('main', `/${slug}/`);
  assert.equal(blog.status, 200);
  assert.match(await blog.text(), /The Monitor Wedges/);
  assert.match(await (await request('main', '/bands')).text(), new RegExp(`/${slug}/`));
});

test('the band writes: draft, publish, edit with history', async () => {
  assert.equal((await request('main', `/${slug}/new`, { cookie: outsider })).status, 403);
  assert.equal((await request('main', `/${slug}/new`, { cookie: band })).status, 200);

  const noDate = await request('main', `/${slug}/new`, { method: 'POST', cookie: band, form: { title: 'x', action: 'publish' } });
  assert.equal(noDate.status, 400, 'the show date is always required and always manual');

  const draft = await request('main', `/${slug}/new`, {
    method: 'POST', cookie: band,
    form: { showDate: '2005-06-11', title: 'The Rust Room', venue: 'The Rust Room', city: 'Columbus, OH', setlist: 'Song One\nEncore:\nSong Two', body: 'We said **hello**.', action: 'save' },
  });
  assert.equal(draft.status, 302);
  assert.equal(draft.headers.get('location'), `${entryPath}/edit?saved=1`);

  assert.equal((await request('main', entryPath)).status, 404, 'drafts are private');
  assert.equal((await request('main', entryPath, { cookie: band })).status, 200, 'the band can preview its draft');
  assert.match(await (await request('main', `/${slug}/drafts`, { cookie: band })).text(), /The Rust Room/);

  const form = { showDate: '2005-06-11', title: 'The Rust Room', venue: 'The Rust Room', city: 'Columbus, OH', setlist: 'Song One\nEncore:\nSong Two', body: 'We said **hello**.' };
  const publish = await request('main', `${entryPath}/edit`, { method: 'POST', cookie: band, form: { ...form, action: 'publish' } });
  assert.equal(publish.headers.get('location'), entryPath);

  const html = await (await request('main', entryPath)).text();
  assert.match(html, /Saturday, June 11, 2005/);
  assert.match(html, /Song One/);
  assert.match(html, /<strong>hello<\/strong>/);

  await request('main', `${entryPath}/edit`, { method: 'POST', cookie: band, form: { ...form, body: 'We said **goodbye**.', action: 'publish' } });
  const history = await request('main', `${entryPath}/history`);
  assert.equal(history.status, 200);
  const historyHtml = await history.text();
  assert.match(historyHtml, /<del[^>]*>[^<]*hello/);
  assert.match(historyHtml, /<ins[^>]*>[^<]*goodbye/);
  assert.equal((await request('main', `${entryPath}/history?from=1&to=2`)).status, 200);

  // Band admins get an obvious way back into the editor; visitors don't.
  const editLink = new RegExp(`href="${entryPath}/edit"`);
  assert.match(await (await request('main', entryPath, { cookie: band })).text(), editLink);
  assert.match(await (await request('main', `/${slug}/`, { cookie: band })).text(), editLink);
  assert.doesNotMatch(await (await request('main', entryPath)).text(), editLink);
  assert.doesNotMatch(await (await request('main', `/${slug}/`, { cookie: fan })).text(), editLink);
  assert.equal((await request('main', `${entryPath}/edit`, { cookie: band })).status, 200);

  const feed = await request('main', `/${slug}/feed.xml`);
  assert.match(feed.headers.get('content-type'), /atom/);
  assert.match(await feed.text(), /The Rust Room/);
});

test('entries get a short link: the show date by default, and the band can change it', async () => {
  const form = { showDate: '2005-06-11', title: 'The Rust Room', venue: 'The Rust Room', city: 'Columbus, OH', setlist: 'Song One\nEncore:\nSong Two', body: 'We said **goodbye**.' };
  const edit = (shortlink) => request('main', `${entryPath}/edit`, { method: 'POST', cookie: band, form: { ...form, shortlink, action: 'publish' } });
  const hop = async (short) => {
    const res = await request('main', `/${slug}/${short}`);
    return res.status === 302 ? res.headers.get('location') : res.status;
  };

  assert.equal(await hop('6-11-05'), entryPath, 'default short link is the show date');
  assert.match(await (await request('main', entryPath)).text(), new RegExp(`href="/${slug}/6-11-05"`), 'shown on the entry');

  assert.equal((await edit('rust')).status, 302);
  assert.equal(await hop('rust'), entryPath);
  assert.equal(await hop('6-11-05'), 404, 'the old one is released');
  assert.equal((await request('main', entryPath)).status, 200, 'the long address never changes');

  for (const bad of ['new', 'drafts', '2005-06-11-sneaky', 'Not Okay!']) {
    assert.equal((await edit(bad)).status, 400, bad);
  }
  assert.equal((await request('main', `/${slug}/new`, { cookie: band })).status, 200, 'blog pages are never shadowed');

  // A second entry: same date, so the default is free again; it can't take "rust".
  const second = { ...form, title: 'Late Set', action: 'publish' };
  const clash = await request('main', `/${slug}/new`, { method: 'POST', cookie: band, form: { ...second, shortlink: 'rust' } });
  assert.equal(clash.status, 400, 'short links are unique within a band');
  const made = await request('main', `/${slug}/new`, { method: 'POST', cookie: band, form: second });
  assert.equal(await hop('6-11-05'), made.headers.get('location'));

  // Editing without touching the short link keeps it; history doesn't grow for a short-link change alone.
  const { getEntry } = await import('../../src/data/entries.js');
  assert.equal((await getEntry(slug, '2005-06-11-the-rust-room')).version, 2);

  assert.equal((await edit('')).status, 302);
  assert.equal(await hop('rust'), 404, 'clearing it removes the short link');
  assert.equal((await edit('rust')).status, 302);
});

test('superfans clap 1–11 and comment; band members cannot clap for themselves', async () => {
  assert.equal((await request('main', `${entryPath}/clap`, { method: 'POST', form: { claps: '11' } })).status, 302, 'signed out → login');

  await request('main', `${entryPath}/clap`, { method: 'POST', cookie: fan, form: { claps: '11' } });
  await request('main', `${entryPath}/clap`, { method: 'POST', cookie: fan, form: { claps: '7' } }); // changed their mind
  await request('main', `${entryPath}/clap`, { method: 'POST', cookie: outsider, form: { claps: '12' } }); // out of range
  await request('main', `${entryPath}/clap`, { method: 'POST', cookie: band, form: { claps: '11' } }); // own band

  const { getEntry } = await import('../../src/data/entries.js');
  const entry = await getEntry(slug, '2005-06-11-the-rust-room');
  assert.equal(entry.clapTotal, 7);
  assert.equal(entry.clapCount, 1);
  assert.equal(entry.version, 2);

  const comment = await request('main', `${entryPath}/comments`, { method: 'POST', cookie: fan, form: { body: 'I was there <b>honest</b>' } });
  assert.equal(comment.status, 302);
  const tooSoon = await request('main', `${entryPath}/comments`, { method: 'POST', cookie: fan, form: { body: 'again' } });
  assert.equal(tooSoon.status, 400, 'cool-down between comments');

  const html = await (await request('main', entryPath)).text();
  assert.match(html, /I was there &lt;b&gt;honest&lt;\/b&gt;/, 'comments are plain text, escaped');

  const fanName = (await (await request('main', '/me', { cookie: fan })).text()).match(/\/fan\/([a-z0-9_-]+)/)[1];
  const profile = await (await request('main', `/fan/${fanName}`)).text();
  assert.match(profile, /The Rust Room/);
  assert.match(profile, /I was there/);

  const best = await (await request('bestof', '/')).text();
  assert.match(best, /The Rust Room/);
});

test('fans can rename themselves; comments can be deleted by author, band or admin', async () => {
  const taken = await request('main', '/me/fan-name', { method: 'POST', cookie: fan, form: { fanName: 'x' } });
  assert.equal(taken.status, 400);
  const renamed = await request('main', '/me/fan-name', { method: 'POST', cookie: fan, form: { fanName: `taper-${run}` } });
  assert.equal(renamed.status, 302);
  assert.equal((await request('main', `/fan/taper-${run}`)).status, 200);

  const html = await (await request('main', entryPath, { cookie: band })).text();
  const commentId = html.match(/\/comments\/([A-Za-z0-9]+)\/delete/)[1];
  assert.equal((await request('main', `/comments/${commentId}/delete`, { method: 'POST', cookie: outsider })).status, 403);
  assert.equal((await request('main', `/comments/${commentId}/delete`, { method: 'POST', cookie: band })).status, 302);
  assert.doesNotMatch(await (await request('main', entryPath)).text(), /I was there/);
});

test('the admin can suspend a band', async () => {
  await request('admin', `/bands/${slug}/status`, { method: 'POST', cookie: admin, form: { status: 'suspended' } });
  assert.equal((await request('main', `/${slug}/`)).status, 410);
  assert.doesNotMatch(await (await request('bestof', '/')).text(), new RegExp(`/${slug}/`));
  await request('admin', `/bands/${slug}/status`, { method: 'POST', cookie: admin, form: { status: 'approved' } });
  assert.equal((await request('main', `/${slug}/`)).status, 200);
});
