// Users ("superfans"). Everyone who signs in gets one of these.
//
//   users/{uid}       { fanName, email, createdAt, lastCommentAt }
//   fanNames/{name}   { uid }      — reserves the name so it stays unique
//
// The e-mail is kept for matching band admins; it is never shown publicly.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { fanNameProblem, randomFanName } from '../lib/slug.js';

const users = db.collection('users');
const fanNames = db.collection('fanNames');

/** Fetch a user, creating the record (with a random fan name) on first sign-in. */
export async function ensureUser({ uid, email }) {
  const ref = users.doc(uid);
  const snap = await ref.get();
  if (snap.exists) {
    const data = snap.data();
    if (email && data.email !== email) await ref.update({ email });
    return { uid, ...data, email: email || data.email };
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const fanName = randomFanName();
    try {
      await db.runTransaction(async (tx) => {
        if ((await tx.get(fanNames.doc(fanName))).exists) throw new Error('taken');
        tx.create(fanNames.doc(fanName), { uid });
        tx.set(ref, { fanName, email: email || '', createdAt: FieldValue.serverTimestamp() });
      });
      return { uid, fanName, email: email || '' };
    } catch (err) {
      if (err.message !== 'taken') throw err;
    }
  }
  throw new Error('Could not allocate a fan name');
}

export async function getUser(uid) {
  const snap = await users.doc(uid).get();
  return snap.exists ? { uid, ...snap.data() } : null;
}

/** Several users at once, in the order asked for; unknown uids are skipped. */
export async function getUsers(uids) {
  if (!uids.length) return [];
  const snaps = await db.getAll(...uids.map((uid) => users.doc(uid)));
  return snaps.filter((snap) => snap.exists).map((snap) => ({ uid: snap.id, ...snap.data() }));
}

export async function getUserByFanName(fanName) {
  const snap = await fanNames.doc(fanName).get();
  return snap.exists ? getUser(snap.data().uid) : null;
}

/**
 * Change a fan name. Returns an error message, or null on success.
 * Old comments keep showing the name they were written under; the profile
 * link still works because comments point at the uid.
 */
export async function renameFan(uid, newName) {
  const problem = fanNameProblem(newName);
  if (problem) return problem;
  try {
    await db.runTransaction(async (tx) => {
      const userSnap = await tx.get(users.doc(uid));
      const taken = await tx.get(fanNames.doc(newName));
      if (taken.exists && taken.data().uid !== uid) throw new Error('taken');
      const old = userSnap.data()?.fanName;
      if (old === newName) return;
      if (old) tx.delete(fanNames.doc(old));
      tx.set(fanNames.doc(newName), { uid });
      tx.update(users.doc(uid), { fanName: newName });
    });
    return null;
  } catch (err) {
    if (err.message === 'taken') return 'Somebody already has that fan name.';
    throw err;
  }
}

/** How many people have ever signed in (admin dashboard). */
export async function countUsers() {
  return (await users.count().get()).data().count;
}
