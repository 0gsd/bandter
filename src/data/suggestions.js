// Suggestions: a signed-in fan leaves the band a note about an entry's setlist
// or banter ("song 4 was actually the slow one"). It is not a conversation and
// nothing is applied automatically: a band admin reads it, edits the entry
// themselves if they agree, and clears it with Thanks or No Thanks.
//
//   suggestions/{id}  { band, slug, entryId, entryTitle, section: 'setlist' | 'banter',
//                       body, uid, fanName, status: 'open' | 'thanked' | 'declined',
//                       createdAt, resolvedAt }
//
// Only the band's admins see suggestions (the fan sees their own, with what
// the band said). Each No Thanks counts toward TAFLOC: see `suggesters` in mates.js.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { entryId } from './entries.js';

const suggestions = db.collection('suggestions');

/** A fan can have this many unanswered suggestions waiting with one band. */
const MAX_OPEN_PER_BAND = 5;
export const SUGGESTION_MAX = 1000;
export const SECTIONS = { setlist: 'Setlist', banter: 'Banter' };

const withId = (snap) => ({ id: snap.id, ...snap.data() });
const oldestFirst = (a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);

/** Leave a suggestion. Returns { id } or { error }. */
export async function addSuggestion(entry, user, section, body) {
  const waiting = await suggestions
    .where('band', '==', entry.band).where('uid', '==', user.uid).where('status', '==', 'open').get();
  if (waiting.size >= MAX_OPEN_PER_BAND) {
    return { error: 'You already have a few suggestions waiting with this band. Give them a chance to read those.' };
  }
  const ref = await suggestions.add({
    band: entry.band,
    slug: entry.slug,
    entryId: entryId(entry.band, entry.slug),
    entryTitle: entry.title,
    section,
    body,
    uid: user.uid,
    fanName: user.fanName,
    status: 'open',
    createdAt: FieldValue.serverTimestamp(),
  });
  return { id: ref.id };
}

/** Everything waiting for a band, oldest first. */
export async function openForBand(band) {
  const snap = await suggestions.where('band', '==', band).where('status', '==', 'open').get();
  return snap.docs.map(withId).sort(oldestFirst);
}

/** A fan's own suggestions on one entry, newest first, whatever became of them. */
export async function mineForEntry(entry, uid) {
  const snap = await suggestions.where('entryId', '==', entryId(entry.band, entry.slug)).where('uid', '==', uid).get();
  return snap.docs.map(withId).sort(oldestFirst).reverse().slice(0, 5);
}

export async function getSuggestion(id) {
  const snap = await suggestions.doc(id).get();
  return snap.exists ? withId(snap) : null;
}

/** Clear an open suggestion with Thanks ('thanked') or No Thanks ('declined'). Returns false if it wasn't open. */
export async function resolveSuggestion(id, status) {
  return db.runTransaction(async (tx) => {
    const ref = suggestions.doc(id);
    const current = (await tx.get(ref)).data();
    if (current?.status !== 'open') return false;
    tx.update(ref, { status, resolvedAt: FieldValue.serverTimestamp() });
    return true;
  });
}

/** When a band TAFLOCs a fan, whatever that fan still had waiting is declined. */
export async function declineAllFrom(band, uid) {
  const snap = await suggestions.where('band', '==', band).where('uid', '==', uid).where('status', '==', 'open').get();
  if (snap.empty) return;
  const batch = db.batch();
  for (const doc of snap.docs) batch.update(doc.ref, { status: 'declined', resolvedAt: FieldValue.serverTimestamp() });
  await batch.commit();
}
