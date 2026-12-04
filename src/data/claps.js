// Claps: a fan's 1–11 rating of an entry. One per fan per entry; changeable.
//
//   claps/{entryId}_{uid}   { entryId, band, slug, uid, value, updatedAt, … }
//
// The entry keeps running totals (clapTotal, clapCount), and so does the band
// (clapTotal), so listings and the best-of page never have to add anything up.

import { AggregateField, FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { entryId } from './entries.js';

const claps = db.collection('claps');
const entries = db.collection('entries');
const bands = db.collection('bands');

const clapRef = (id, uid) => claps.doc(`${id}_${uid}`);

/** The fan's current rating of an entry, or 0. */
export async function getClap(entry, uid) {
  const snap = await clapRef(entryId(entry.band, entry.slug), uid).get();
  return snap.exists ? snap.data().value : 0;
}

/** Set (or change) a fan's claps for an entry. `value` is 1–11. */
export async function setClap(entry, user, value) {
  const id = entryId(entry.band, entry.slug);
  await db.runTransaction(async (tx) => {
    const ref = clapRef(id, user.uid);
    const [clapSnap, entrySnap] = await Promise.all([tx.get(ref), tx.get(entries.doc(id))]);
    const current = entrySnap.data();
    if (!current || current.status !== 'published') throw new Error('Entry not found');
    const previous = clapSnap.exists ? clapSnap.data().value : 0;

    tx.set(ref, {
      entryId: id,
      band: entry.band,
      slug: entry.slug,
      // Copied so a fan's profile can list claps without loading each entry.
      entryTitle: current.title,
      showDate: current.showDate,
      uid: user.uid,
      value,
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(entries.doc(id), {
      clapTotal: FieldValue.increment(value - previous),
      clapCount: FieldValue.increment(clapSnap.exists ? 0 : 1),
    });
    // Band-wide total, for the front page's most-clapped bands.
    tx.update(bands.doc(entry.band), { clapTotal: FieldValue.increment(value - previous) });
  });
}

/** A fan's claps, most recent first (profile page). */
export async function clapsByUser(uid, limit = 100) {
  const snap = await claps.where('uid', '==', uid).orderBy('updatedAt', 'desc').limit(limit).get();
  return snap.docs.map((d) => d.data());
}

/** Recent claps by any of these fans (the crowdmates feed). Firestore's "in" takes 30 ids at a time. */
export async function clapsByUsers(uids, limit = 30) {
  const chunks = [];
  for (let i = 0; i < uids.length; i += 30) chunks.push(uids.slice(i, i + 30));
  const snaps = await Promise.all(
    chunks.map((chunk) => claps.where('uid', 'in', chunk).orderBy('updatedAt', 'desc').limit(limit).get()),
  );
  return snaps.flatMap((snap) => snap.docs.map((d) => d.data()));
}

/** How many entries a fan has clapped for, and how many claps in all. */
export async function clapStats(uid) {
  const snap = await claps
    .where('uid', '==', uid)
    .aggregate({ count: AggregateField.count(), total: AggregateField.sum('value') })
    .get();
  return { clapCount: snap.data().count, clapTotal: snap.data().total || 0 };
}
