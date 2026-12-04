// Comments: plain text from signed-in fans, shown flat under an entry.
//
//   comments/{id}  { entryId, band, slug, entryTitle, uid, fanName, body, createdAt }

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { entryId } from './entries.js';

const comments = db.collection('comments');
const entries = db.collection('entries');
const users = db.collection('users');

/** A fan has to wait this long between comments. */
const COOLDOWN_MS = 20_000;

const withId = (snap) => ({ id: snap.id, ...snap.data() });

export async function listComments(entry) {
  const snap = await comments
    .where('entryId', '==', entryId(entry.band, entry.slug))
    .orderBy('createdAt', 'asc')
    .get();
  return snap.docs.map(withId);
}

/** A fan's comments, most recent first (profile page). */
export async function commentsByUser(uid, limit = 100) {
  const snap = await comments.where('uid', '==', uid).orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map(withId);
}

/** Recent comments by any of these fans (the crowdmates feed). Firestore's "in" takes 30 ids at a time. */
export async function commentsByUsers(uids, limit = 30) {
  const chunks = [];
  for (let i = 0; i < uids.length; i += 30) chunks.push(uids.slice(i, i + 30));
  const snaps = await Promise.all(
    chunks.map((chunk) => comments.where('uid', 'in', chunk).orderBy('createdAt', 'desc').limit(limit).get()),
  );
  return snaps.flatMap((snap) => snap.docs.map(withId));
}

/** How many comments a fan has left. */
export async function commentCountByUser(uid) {
  return (await comments.where('uid', '==', uid).count().get()).data().count;
}

/** Latest comments site-wide (admin moderation). */
export async function recentComments(limit = 50) {
  const snap = await comments.orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map(withId);
}

export async function getComment(id) {
  const snap = await comments.doc(id).get();
  return snap.exists ? withId(snap) : null;
}

/** Add a comment. Returns { id } or { error }. */
export async function addComment(entry, user, body) {
  const id = entryId(entry.band, entry.slug);
  const ref = comments.doc();
  try {
    await db.runTransaction(async (tx) => {
      const userRef = users.doc(user.uid);
      const [userSnap, entrySnap] = await Promise.all([tx.get(userRef), tx.get(entries.doc(id))]);
      const current = entrySnap.data();
      if (!current || current.status !== 'published') throw new Error('Entry not found.');
      const last = userSnap.data()?.lastCommentAt?.toMillis() ?? 0;
      if (Date.now() - last < COOLDOWN_MS) throw new Error('Easy there — wait a few seconds between comments.');

      tx.create(ref, {
        entryId: id,
        band: entry.band,
        slug: entry.slug,
        entryTitle: current.title,
        uid: user.uid,
        fanName: user.fanName,
        body,
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.update(entries.doc(id), { commentCount: FieldValue.increment(1) });
      tx.update(userRef, { lastCommentAt: Timestamp.now() });
    });
    return { id: ref.id };
  } catch (err) {
    return { error: err.message };
  }
}

/** Remove a comment for good. The caller checks who is allowed to. */
export async function deleteComment(id) {
  await db.runTransaction(async (tx) => {
    const ref = comments.doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const entryRef = entries.doc(snap.data().entryId);
    const entrySnap = await tx.get(entryRef);
    tx.delete(ref);
    if (entrySnap.exists) tx.update(entryRef, { commentCount: FieldValue.increment(-1) });
  });
}
