// Unit tests for the pure helpers in src/lib. Run with `npm test`.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  slugify, bandSlugProblem, entrySlug, isEntrySlug, fanNameProblem, randomFanName, shortlinkProblem, defaultShortlink,
} from '../../src/lib/slug.js';
import { isShowDate, longDate, shortDate } from '../../src/lib/dates.js';
import { renderBanter, excerpt, parseSetlist } from '../../src/lib/markdown.js';
import { cleanRegistration, cleanEntry, cleanComment, cleanClaps, hasErrors } from '../../src/lib/validate.js';
import { bestOfSize } from '../../src/lib/rank.js';
import { diffVersions } from '../../src/lib/history.js';

test('slugify flattens accents, punctuation and case', () => {
  assert.equal(slugify('Knitting Factory — NYC!'), 'knitting-factory-nyc');
  assert.equal(slugify('Café Müller’s'), 'cafe-mullers');
  assert.equal(slugify('   '), '');
});

test('band slugs: shape and reserved words', () => {
  assert.equal(bandSlugProblem('kgw'), null);
  assert.equal(bandSlugProblem('the-band-2'), null);
  assert.ok(bandSlugProblem(''));
  assert.ok(bandSlugProblem('k'));
  assert.ok(bandSlugProblem('2pac'), 'must start with a letter');
  assert.ok(bandSlugProblem('Bad Slug'));
  assert.ok(bandSlugProblem('double--dash'));
  assert.ok(bandSlugProblem('admin'));
  assert.ok(bandSlugProblem('fan'));
});

test('entry slugs start with the show date so they never look like band routes', () => {
  const slug = entrySlug('2005-06-11', 'Knitting Factory');
  assert.equal(slug, '2005-06-11-knitting-factory');
  assert.ok(isEntrySlug(slug));
  assert.ok(isEntrySlug('2005-06-11'));
  assert.ok(!isEntrySlug('new'));
  assert.ok(!isEntrySlug('settings'));
});

test('short links: free-form, but never shaped like a long address or a blog page', () => {
  assert.equal(defaultShortlink('2026-12-04'), '12-4-26');
  assert.equal(defaultShortlink('2005-06-11'), '6-11-05');
  for (const ok of ['12-4-26', 'rust-room', 'x', '2026', 'nye-2026']) assert.equal(shortlinkProblem(ok), null, ok);
  for (const bad of ['', 'Has Caps', 'trailing-', '-leading', 'new', 'drafts', 'billmates', '2026-12-04', '2026-12-04-anything', 'a'.repeat(41)]) {
    assert.ok(shortlinkProblem(bad), bad);
  }
  // Whatever passes can never be mistaken for a long entry address.
  assert.ok(!isEntrySlug(defaultShortlink('2026-12-04')));
});

test('fan names', () => {
  assert.equal(fanNameProblem('crunchy-roadie-482'), null);
  assert.ok(fanNameProblem('ab'));
  assert.ok(fanNameProblem('Has Spaces'));
  for (let i = 0; i < 50; i += 1) assert.equal(fanNameProblem(randomFanName()), null);
});

test('show dates are real calendar dates', () => {
  assert.ok(isShowDate('2005-06-11'));
  assert.ok(!isShowDate('2005-02-30'));
  assert.ok(!isShowDate('06/11/2005'));
  assert.ok(!isShowDate(''));
  assert.equal(longDate('2005-06-11'), 'Saturday, June 11, 2005');
  assert.equal(shortDate('2005-06-11'), 'Jun 11, 2005');
});

test('banter markdown is rendered and sanitized', () => {
  const html = renderBanter('**hi** <script>alert(1)</script>\n\n[x](javascript:alert(1)) [ok](https://example.com)');
  assert.match(html, /<strong>hi<\/strong>/);
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /javascript:/);
  assert.match(html, /href="https:\/\/example\.com"/);
  assert.match(html, /rel="nofollow ugc noopener"/);
  assert.doesNotMatch(renderBanter('![pic](https://example.com/a.png)'), /<img/);
  assert.doesNotMatch(renderBanter('<p onclick="x()">a</p>'), /onclick/);
  assert.match(renderBanter('# Big'), /<h3>Big<\/h3>/);
});

test('excerpt is plain text and trimmed', () => {
  assert.equal(excerpt('Hello **world**'), 'Hello world');
  const long = excerpt('word '.repeat(200), 50);
  assert.ok(long.length <= 51 && long.endsWith('…'));
});

test('setlists: one song per line, colon lines are labels', () => {
  assert.deepEqual(parseSetlist('Song A\n\n2. Song B\nEncore:\nSong C'), [
    { type: 'song', text: 'Song A' },
    { type: 'song', text: 'Song B' },
    { type: 'label', text: 'Encore' },
    { type: 'song', text: 'Song C' },
  ]);
  assert.deepEqual(parseSetlist('A\n---\nB'), [
    { type: 'song', text: 'A' },
    { type: 'label', text: 'encore' },
    { type: 'song', text: 'B' },
  ]);
  assert.deepEqual(parseSetlist(''), []);
});

test('registration: only name and slug are required', () => {
  const ok = cleanRegistration({ name: 'Kleenex Girl Wonder', slug: 'KGW' });
  assert.ok(!hasErrors(ok.errors));
  assert.equal(ok.values.slug, 'kgw');
  assert.deepEqual(ok.values.memberNames, []);

  const bad = cleanRegistration({ name: '', slug: 'admin', websiteUrl: 'not a url', memberCount: 'lots', adminEmails: 'nope' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['adminEmails', 'memberCount', 'name', 'slug', 'websiteUrl']);

  const full = cleanRegistration({
    name: 'B', slug: 'bb', bandcampUrl: 'b.bandcamp.com', memberCount: '3',
    memberNames: 'Ann\nBob\n\nCy', adminEmails: 'A@x.org, b@y.org',
  });
  assert.ok(!hasErrors(full.errors));
  assert.equal(full.values.bandcampUrl, 'https://b.bandcamp.com/');
  assert.equal(full.values.memberCount, 3);
  assert.deepEqual(full.values.memberNames, ['Ann', 'Bob', 'Cy']);
  assert.deepEqual(full.values.adminEmails, ['a@x.org', 'b@y.org']);
});

test('entries need a manual show date and a title', () => {
  assert.deepEqual(Object.keys(cleanEntry({}).errors).sort(), ['showDate', 'title']);
  assert.ok(!hasErrors(cleanEntry({ showDate: '2005-06-11', title: 'x' }).errors));
});

test('comments and claps', () => {
  assert.ok(cleanComment({ body: '  ' }).errors.body);
  assert.ok(cleanComment({ body: 'x'.repeat(2001) }).errors.body);
  assert.ok(!cleanComment({ body: 'nice set' }).errors.body);
  assert.equal(cleanClaps('11'), 11);
  assert.equal(cleanClaps('1'), 1);
  assert.equal(cleanClaps('0'), null);
  assert.equal(cleanClaps('12'), null);
  assert.equal(cleanClaps('7.5'), null);
});

test('best-of size: top 1% with a floor of 11', () => {
  assert.equal(bestOfSize(0), 11);
  assert.equal(bestOfSize(1100), 11);
  assert.equal(bestOfSize(1101), 12);
  assert.equal(bestOfSize(50000), 500);
});

test('diffVersions collapses long unchanged stretches', () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
  const [change] = diffVersions({ body: lines.join('\n') }, { body: [...lines, 'new last line'].join('\n') });
  assert.deepEqual(change.lines[0], { kind: 'skip', count: 27 });
  assert.equal(change.lines.at(-1).kind, 'add');
});

test('diffVersions lists only changed fields, line by line', () => {
  const a = { showDate: '2005-06-11', title: 'A', setlist: 'One\nTwo', body: 'same' };
  const b = { showDate: '2005-06-11', title: 'B', setlist: 'One\nTwo\nThree', body: 'same' };
  const changes = diffVersions(a, b);
  assert.deepEqual(changes.map((c) => c.field), ['title', 'setlist']);
  assert.deepEqual(changes[1].lines, [
    { kind: 'same', text: 'One' },
    { kind: 'same', text: 'Two' },
    { kind: 'add', text: 'Three' },
  ]);
});
