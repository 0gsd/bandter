// Mates: bandter's two social lists. They work identically but are kept in
// separate collections and never mix:
//
//   crowdmates/{a}_{b}   fan ↔ fan     (ids are user uids)
//   billmates/{a}_{b}    band ↔ band   (ids are band slugs)
//
// A pair has exactly one document, whichever side asked first:
//
//   { members: [a, b], status: 'pending' | 'accepted', requestedBy, createdAt, acceptedAt }
//
// Either side can ask; it only counts once the other side accepts. Either
// side can end it at any time (decline, cancel and remove are the same thing:
// the document is deleted).
//
// Billmates are requested and accepted *as the band*. Only band slugs are
// stored, so a band admin's fan identity never appears in a band's dealings.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';

/** How many unanswered requests one fan or band may have out at once. */
const MAX_OUTGOING = 30;

/**
 * @typedef {'none' | 'mates' | 'incoming' | 'outgoing'} Relationship
 *   incoming = they asked me; outgoing = I asked them
 */

function mateStore(collectionName) {
  const col = db.collection(collectionName);
  const ref = (x, y) => col.doc([x, y].sort().join('_'));

  /** How do `me` and `other` stand? */
  async function relationship(me, other) {
    if (!me || !other || me === other) return 'none';
    const pair = (await ref(me, other).get()).data();
    if (!pair) return 'none';
    if (pair.status === 'accepted') return 'mates';
    return pair.requestedBy === me ? 'outgoing' : 'incoming';
  }

  /**
   * Everything involving `id`, newest first.
   * @returns {Promise<{ mates: string[], incoming: string[], outgoing: string[] }>}
   */
  async function list(id) {
    const snap = await col.where('members', 'array-contains', id).get();
    const pairs = snap.docs
      .map((d) => d.data())
      .sort((x, y) => (y.acceptedAt || y.createdAt)?.toMillis() - (x.acceptedAt || x.createdAt)?.toMillis());
    const out = { mates: [], incoming: [], outgoing: [] };
    for (const pair of pairs) {
      const other = pair.members.find((m) => m !== id);
      if (pair.status === 'accepted') out.mates.push(other);
      else if (pair.requestedBy === id) out.outgoing.push(other);
      else out.incoming.push(other);
    }
    return out;
  }

  /**
   * `me` asks `other`. If `other` had already asked, this accepts instead.
   * Returns null, or why not: 'self' | 'limit'.
   */
  async function request(me, other) {
    if (me === other) return 'self';
    if ((await list(me)).outgoing.length >= MAX_OUTGOING) return 'limit';
    await db.runTransaction(async (tx) => {
      const pair = (await tx.get(ref(me, other))).data();
      if (!pair) {
        tx.create(ref(me, other), {
          members: [me, other].sort(),
          status: 'pending',
          requestedBy: me,
          createdAt: FieldValue.serverTimestamp(),
        });
      } else if (pair.status === 'pending' && pair.requestedBy === other) {
        tx.update(ref(me, other), { status: 'accepted', acceptedAt: FieldValue.serverTimestamp() });
      }
    });
    return null;
  }

  /** `me` accepts a request that `other` made. Does nothing if there isn't one. */
  async function accept(me, other) {
    await db.runTransaction(async (tx) => {
      const pair = (await tx.get(ref(me, other))).data();
      if (pair?.status === 'pending' && pair.requestedBy === other) {
        tx.update(ref(me, other), { status: 'accepted', acceptedAt: FieldValue.serverTimestamp() });
      }
    });
  }

  /** Decline, cancel or un-mate: whatever was between the two is gone. */
  async function remove(me, other) {
    if (me !== other) await ref(me, other).delete();
  }

  return { relationship, list, request, accept, remove };
}

/** Fan ↔ fan. Ids are user uids. */
export const crowdmates = mateStore('crowdmates');

/** Band ↔ band. Ids are band slugs. */
export const billmates = mateStore('billmates');

/**
 * Apply a form's action to a mate store. `action` is 'request' | 'accept' | 'remove'.
 * Returns null, or why not: 'self' | 'limit' | 'action'.
 */
export async function applyMateAction(store, action, me, other) {
  if (me === other) return 'self';
  switch (action) {
    case 'request':
      return store.request(me, other);
    case 'accept':
      await store.accept(me, other);
      return null;
    case 'remove':
      await store.remove(me, other);
      return null;
    default:
      return 'action';
  }
}
