// Blog entries (a show's setlist and/or banter) and their version history.
//
//   entries/{band}.{slug}                 the current state of an entry
//   entries/{band}.{slug}/versions/{n}    every published version, 1, 2, 3 …
//   shortlinks/{band}.{short}             optional short address → { band, slug }
//
// An entry's slug is fixed when it is first saved ("2005-06-11-knitting-factory")
// so links never break, even if the date or title is edited later. An entry
// can also have one short link (bandter.org/kgw/12-4-26) that the band can
// change or remove whenever it likes; it just redirects to the long address.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { entrySlug } from '../lib/slug.js';
import { bestOfSize } from '../lib/rank.js';
import { forget } from '../lib/cache.js';
import { listApprovedBands } from './bands.js';

const entries = db.collection('entries');
const bands = db.collection('bands');
const shortlinks = db.collection('shortlinks');
const shortlinkRef = (band, short) => shortlinks.doc(`${band}.${short}`);

export const PER_PAGE = 10;

/** The fields an author edits, and that each version snapshots. */
export const CONTENT_FIELDS = ['showDate', 'title', 'venue', 'city', 'setlist', 'body'];

export const entryId = (band, slug) => `${band}.${slug}`;

/** Thrown by saveEntry when another entry grabbed the short link first. */
export class ShortlinkTaken extends Error {}

const pickContent = (obj) => Object.fromEntries(CONTENT_FIELDS.map((f) => [f, obj[f] ?? '']));
const sameContent = (a, b) => CONTENT_FIELDS.every((f) => (a[f] ?? '') === (b[f] ?? ''));
const ALREADY_EXISTS = 6;

/* ---------- reading ---------- */

export async function getEntry(band, slug) {
  const snap = await entries.doc(entryId(band, slug)).get();
  return snap.exists ? snap.data() : null;
}

/** Which entry does bandter.org/<band>/<short> point at? Returns its slug, or null. */
export async function resolveShortlink(band, short) {
  const snap = await shortlinkRef(band, short).get();
  return snap.exists ? snap.data().slug : null;
}

/** Can this entry (or a new one) use this short link? */
export async function shortlinkIsFree(band, short, forSlug = null) {
  const owner = await resolveShortlink(band, short);
  return owner === null || owner === forSlug;
}

/** A band's published entries, newest show first. Optional year filter. */
export async function listPublished(band, { page = 1, year = null } = {}) {
  let q = entries.where('band', '==', band).where('status', '==', 'published');
  if (year) q = q.where('showDate', '>=', `${year}-01-01`).where('showDate', '<=', `${year}-12-31`);
  const snap = await q.orderBy('showDate', 'desc').offset((page - 1) * PER_PAGE).limit(PER_PAGE + 1).get();
  const list = snap.docs.map((d) => d.data());
  return { entries: list.slice(0, PER_PAGE), hasMore: list.length > PER_PAGE };
}

export async function listDrafts(band) {
  const snap = await entries.where('band', '==', band).where('status', '==', 'draft').orderBy('showDate', 'desc').get();
  return snap.docs.map((d) => d.data());
}

/** [{ year: '2005', count: 3 }, …] newest first, for the archive sidebar. */
const yearsCache = new Map();
export async function archiveYears(band) {
  const hit = yearsCache.get(band);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.years;
  const snap = await entries.where('band', '==', band).where('status', '==', 'published').select('showDate').get();
  const counts = new Map();
  for (const d of snap.docs) {
    const y = String(d.get('showDate')).slice(0, 4);
    counts.set(y, (counts.get(y) || 0) + 1);
  }
  const years = [...counts].map(([year, count]) => ({ year, count })).sort((a, b) => b.year.localeCompare(a.year));
  yearsCache.set(band, { at: Date.now(), years });
  return years;
}

/** Drop cached lists that a new or changed entry would make stale. */
function entryChanged(band) {
  yearsCache.delete(band);
  forget('home:');
}

/** Drop entries whose band is suspended. */
async function onlyLiveBands(list) {
  const live = new Set((await listApprovedBands()).map((b) => b.slug));
  return list.filter((e) => live.has(e.band));
}

/** Latest published entries across every band (front page). */
export async function recentEntries(limit = 12) {
  const snap = await entries.where('status', '==', 'published').orderBy('publishedAt', 'desc').limit(limit + 10).get();
  return (await onlyLiveBands(snap.docs.map((d) => d.data()))).slice(0, limit);
}

/** Newest published entries from any of these bands (a fan's feed). Firestore's "in" takes 30 at a time. */
export async function entriesFromBands(slugs, limit = 30) {
  const chunks = [];
  for (let i = 0; i < slugs.length; i += 30) chunks.push(slugs.slice(i, i + 30));
  const snaps = await Promise.all(
    chunks.map((chunk) =>
      entries.where('band', 'in', chunk).where('status', '==', 'published').orderBy('publishedAt', 'desc').limit(limit).get(),
    ),
  );
  return snaps
    .flatMap((snap) => snap.docs.map((d) => d.data()))
    .sort((a, b) => (b.publishedAt?.toMillis() ?? 0) - (a.publishedAt?.toMillis() ?? 0))
    .slice(0, limit);
}

/** The best-of list: the top 1% of published entries by total claps. */
export async function bestOf() {
  const published = entries.where('status', '==', 'published');
  const total = (await published.count().get()).data().count;
  const size = bestOfSize(total);
  const snap = await published.where('clapTotal', '>', 0).orderBy('clapTotal', 'desc').limit(size + 10).get();
  const ranked = (await onlyLiveBands(snap.docs.map((d) => d.data()))).slice(0, size);
  return { entries: ranked, totalPublished: total };
}

/** The published shows just before and after this one (by show date), for "neighbouring shows". */
export async function neighbours(entry) {
  const published = entries.where('band', '==', entry.band).where('status', '==', 'published');
  const [older, newer] = await Promise.all([
    published.where('showDate', '<', entry.showDate).orderBy('showDate', 'desc').limit(1).get(),
    published.where('showDate', '>', entry.showDate).orderBy('showDate', 'asc').limit(1).get(),
  ]);
  return { older: older.docs[0]?.data() || null, newer: newer.docs[0]?.data() || null };
}

export async function listVersions(entry) {
  const snap = await entries.doc(entryId(entry.band, entry.slug)).collection('versions').orderBy('n', 'desc').get();
  return snap.docs.map((d) => d.data());
}

export async function getVersion(entry, n) {
  const snap = await entries.doc(entryId(entry.band, entry.slug)).collection('versions').doc(String(n)).get();
  return snap.exists ? snap.data() : null;
}

/* ---------- writing ---------- */

/**
 * Create an entry as a draft or publish it straight away.
 * `values` comes from cleanEntry(). Returns the new entry.
 * The caller checks that `values.shortlink`, if any, is free.
 */
export async function createEntry(band, user, values, { publish }) {
  const base = entrySlug(values.showDate, values.title);
  const now = FieldValue.serverTimestamp();

  for (let n = 1; n < 50; n += 1) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const ref = entries.doc(entryId(band, slug));
    const data = {
      band,
      slug,
      ...pickContent(values),
      shortlink: values.shortlink || '',
      status: publish ? 'published' : 'draft',
      version: publish ? 1 : 0,
      authorUid: user.uid,
      createdAt: now,
      updatedAt: now,
      publishedAt: publish ? now : null,
      clapTotal: 0,
      clapCount: 0,
      commentCount: 0,
    };
    const batch = db.batch();
    batch.create(ref, data);
    if (data.shortlink) batch.set(shortlinkRef(band, data.shortlink), { band, slug });
    if (publish) {
      batch.set(ref.collection('versions').doc('1'), versionDoc(1, values, user));
      batch.update(bands.doc(band), { entryCount: FieldValue.increment(1) });
    }
    try {
      await batch.commit();
      entryChanged(band);
      return { ...data, slug };
    } catch (err) {
      if (err.code !== ALREADY_EXISTS) throw err;
    }
  }
  throw new Error('Could not find a free address for that entry');
}

/**
 * Save changes to an existing entry.
 *   action 'save'      keep it a draft (drafts only)
 *   action 'publish'   publish a draft, or update a published entry
 *   action 'unpublish' pull a published entry back to draft
 * Each time published content changes, a new numbered version is stored.
 */
export async function saveEntry(band, slug, user, values, action) {
  const ref = entries.doc(entryId(band, slug));
  const result = await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (!current) throw new Error('Entry not found');

    // Short link: only touched when it changes. (Reads must come before writes.)
    const oldShort = current.shortlink || '';
    const newShort = values.shortlink ?? oldShort;
    if (newShort && newShort !== oldShort) {
      const taken = (await tx.get(shortlinkRef(band, newShort))).data();
      if (taken && taken.slug !== slug) throw new ShortlinkTaken();
    }

    const wasPublished = current.status === 'published';
    const willBePublished = action === 'publish' || (action === 'save' && wasPublished);
    const update = { ...pickContent(values), updatedAt: FieldValue.serverTimestamp() };

    const changed = !sameContent(current, values);

    if (willBePublished) {
      update.status = 'published';
      // New version when the public would see something different from the
      // last published version (`unversioned` = edited while pulled back to draft).
      if (current.version === 0 || changed || current.unversioned) {
        update.version = current.version + 1;
        update.unversioned = false;
        tx.set(ref.collection('versions').doc(String(update.version)), versionDoc(update.version, values, user));
      }
      if (!current.publishedAt) update.publishedAt = FieldValue.serverTimestamp();
      if (!wasPublished) tx.update(bands.doc(band), { entryCount: FieldValue.increment(1) });
    } else {
      update.status = 'draft';
      if (changed && current.version > 0) update.unversioned = true;
      if (wasPublished) tx.update(bands.doc(band), { entryCount: FieldValue.increment(-1) });
    }

    if (newShort !== oldShort) {
      if (oldShort) tx.delete(shortlinkRef(band, oldShort));
      if (newShort) tx.set(shortlinkRef(band, newShort), { band, slug });
    }
    update.shortlink = newShort;

    tx.update(ref, update);
    return { ...current, ...update };
  });
  entryChanged(band);
  return result;
}

/**
 * Attach, replace or remove (null) an entry's flier record. The files themselves
 * are handled by src/data/fliers.js. Fliers aren't part of the version history.
 */
export async function setFlier(band, slug, flier) {
  await entries.doc(entryId(band, slug)).update({ flier: flier || null });
  entryChanged(band);
}

/**
 * Set or remove (null) the entry's recording: a video or audio file hosted
 * elsewhere (see src/lib/recordings.js). Like the flier, not part of the version history.
 */
export async function setRecording(band, slug, recording) {
  await entries.doc(entryId(band, slug)).update({ recording: recording || null });
  entryChanged(band);
}

/* ---------- the bill: other bands that played the same show ---------- */
//
// An entry can name the other bands on the bill. Each one has to approve
// before its name appears (`billPending` → `bill`), unless the two bands are
// already billmates, in which case the caller adds it as accepted straight
// away. This is about one show; it never touches the billmates list.

/** Most bands a single entry can list. */
export const BILL_MAX = 10;

/** Add `other` to an entry's bill: accepted at once, or waiting for their approval. */
export async function addToBill(band, slug, other, { accepted }) {
  const ref = entries.doc(entryId(band, slug));
  return db.runTransaction(async (tx) => {
    const entry = (await tx.get(ref)).data();
    if (!entry) return false;
    const bill = entry.bill || [];
    const pending = entry.billPending || [];
    if (bill.includes(other) || pending.includes(other)) return true;
    if (bill.length + pending.length >= BILL_MAX) return false;
    tx.update(ref, accepted ? { bill: [...bill, other] } : { billPending: [...pending, other] });
    return true;
  });
}

/** `other` answers an invitation: yes moves it onto the bill, no drops it. */
export async function answerBill(band, slug, other, accept) {
  const ref = entries.doc(entryId(band, slug));
  await db.runTransaction(async (tx) => {
    const entry = (await tx.get(ref)).data();
    if (!entry?.billPending?.includes(other)) return;
    tx.update(ref, {
      billPending: FieldValue.arrayRemove(other),
      ...(accept ? { bill: FieldValue.arrayUnion(other) } : {}),
    });
  });
}

/** Take `other` off an entry's bill, accepted or not. Either band may do this. */
export async function removeFromBill(band, slug, other) {
  await entries.doc(entryId(band, slug)).update({
    bill: FieldValue.arrayRemove(other),
    billPending: FieldValue.arrayRemove(other),
  });
}

/** Entries that have asked `band` onto their bill and are waiting for an answer. */
export async function billInvitesFor(band) {
  const snap = await entries.where('billPending', 'array-contains', band).get();
  return snap.docs.map((d) => d.data());
}

/** Entries (by other bands) whose bill `band` is on. */
export async function billsWith(band) {
  const snap = await entries.where('bill', 'array-contains', band).limit(100).get();
  return snap.docs.map((d) => d.data()).sort((a, b) => b.showDate.localeCompare(a.showDate));
}

/** Delete a draft that was never published. Published entries keep their history. */
export async function deleteDraft(band, slug) {
  const ref = entries.doc(entryId(band, slug));
  const snap = await ref.get();
  const entry = snap.data();
  if (!entry || entry.status !== 'draft' || entry.version > 0) return false;
  const batch = db.batch();
  batch.delete(ref);
  if (entry.shortlink) batch.delete(shortlinkRef(band, entry.shortlink));
  await batch.commit();
  return true;
}

function versionDoc(n, values, user) {
  return {
    n,
    ...pickContent(values),
    savedAt: FieldValue.serverTimestamp(),
    // Kept for the band's own audit trail; never shown. Publicly, the band wrote it.
    savedByUid: user.uid,
  };
}
