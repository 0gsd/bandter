// Subscriptions: a fan follows a band, and the band's entries show up in the
// fan's feed (/me/feed). One-way and instant; nobody has to accept anything.
// This is not a friendship: for those see mates.js.
//
//   subscriptions/{uid}_{band}   { uid, band, createdAt }
//
// The band keeps a running subscriberCount. Who subscribes is private: only
// the count is ever shown.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';

const subscriptions = db.collection('subscriptions');
const bands = db.collection('bands');
const ref = (uid, band) => subscriptions.doc(`${uid}_${band}`);

/** A fan can follow plenty of bands, but not an unbounded number. */
const MAX_SUBSCRIPTIONS = 300;

export async function isSubscribed(uid, band) {
  return (await ref(uid, band).get()).exists;
}

/** Slugs of the bands a fan subscribes to, most recently added first. */
export async function subscribedBands(uid) {
  const snap = await subscriptions.where('uid', '==', uid).get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0))
    .map((s) => s.band);
}

/** Subscribe. Returns null, or 'limit' when the fan follows too many bands already. */
export async function subscribe(uid, band) {
  if ((await subscribedBands(uid)).length >= MAX_SUBSCRIPTIONS) return 'limit';
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref(uid, band))).exists) return;
    tx.create(ref(uid, band), { uid, band, createdAt: FieldValue.serverTimestamp() });
    tx.update(bands.doc(band), { subscriberCount: FieldValue.increment(1) });
  });
  return null;
}

export async function unsubscribe(uid, band) {
  await db.runTransaction(async (tx) => {
    if (!(await tx.get(ref(uid, band))).exists) return;
    tx.delete(ref(uid, band));
    tx.update(bands.doc(band), { subscriberCount: FieldValue.increment(-1) });
  });
}
