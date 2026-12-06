// The self-shelf: albums a fan has (or just loves), filed by release year.
//
//   shelf/{uid}_{albumId}   { uid, albumId, url, source, title, artist, year, cover, addedAt }
//
// Only Bandcamp and Subvert albums can go on it, because those are the ones
// whose release year we can check (see data/albums.js).

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { albumSummary } from './albums.js';

const shelf = db.collection('shelf');
const ref = (uid, id) => shelf.doc(`${uid}_${id}`);

export const SHELF_MAX = 1000;

/** A fan's whole shelf: newest release year first, then most recently added. */
export async function shelfOf(uid) {
  const snap = await shelf.where('uid', '==', uid).get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => b.year - a.year || (b.addedAt?.toMillis() ?? 0) - (a.addedAt?.toMillis() ?? 0));
}

/** Put an album (from lookupAlbum) on a fan's shelf. Returns null, or a message. */
export async function addToShelf(uid, album) {
  if ((await ref(uid, album.id).get()).exists) return null; // already there: nothing to do
  if ((await shelf.where('uid', '==', uid).count().get()).data().count >= SHELF_MAX) {
    return 'Your shelf is full. Take something off first.';
  }
  await ref(uid, album.id).set({ uid, ...albumSummary(album), addedAt: FieldValue.serverTimestamp() });
  return null;
}

export async function removeFromShelf(uid, id) {
  await ref(uid, id).delete();
}
