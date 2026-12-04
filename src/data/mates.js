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
//
// TAFLOC ("turn away for lack of chill / class / composure / common-decency")
// is the block. Every time `by` declines a request from `other`, a counter
// goes up in a one-directional record:
//
//   crowdmatesTurnaways/{by}_{other}   { by, other, declines, tafloc, taflocAt }
//   billmatesTurnaways/{by}_{other}
//   suggestersTurnaways/{band}_{uid}   a band turning away a fan (see suggestions.js)
//
// After two declines, a third request can be TAFLOC'd. From then on `other`
// can't ask again, and the routes stop showing them `by`'s profile or blog.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';

/** How many unanswered requests one fan or band may have out at once. */
const MAX_OUTGOING = 30;

/** Declines it takes before the next request can be TAFLOC'd. */
export const DECLINES_BEFORE_TAFLOC = 2;

export const TAFLOC_MEANS = 'Turn Away For Lack Of Chill / Class / Composure / Common-decency';

/**
 * @typedef {'none' | 'mates' | 'incoming' | 'outgoing'} Relationship
 *   incoming = they asked me; outgoing = I asked them
 */

/**
 * The turn-away bookkeeping on its own: how often `by` has said no to `other`,
 * and whether `by` has TAFLOC'd them. Used by both mate lists, and by bands
 * turning away fans whose suggestions they keep declining.
 */
function turnawayStore(collectionName) {
  const turnaways = db.collection(`${collectionName}Turnaways`);
  const turnRef = (by, other) => turnaways.doc(`${by}_${other}`);

  /** How many times `me` has declined each of `others`. Returns Map(other → count). */
  async function declineCounts(me, others) {
    if (!others.length) return new Map();
    const snaps = await db.getAll(...others.map((other) => turnRef(me, other)));
    return new Map(snaps.map((snap, i) => [others[i], snap.data()?.declines || 0]));
  }

  /** Record one more "no" from `by` to `other`. */
  async function noteDecline(by, other) {
    await turnRef(by, other).set({ by, other, declines: FieldValue.increment(1) }, { merge: true });
  }

  /** `by` TAFLOCs `other`. The caller decides whether that is allowed yet. */
  async function block(by, other) {
    await turnRef(by, other).set({ by, other, tafloc: true, taflocAt: FieldValue.serverTimestamp() }, { merge: true });
  }

  /** `me` lets `other` back in, with a clean slate. */
  async function untafloc(me, other) {
    const snap = await turnRef(me, other).get();
    if (snap.data()?.tafloc) await turnRef(me, other).set({ by: me, other, tafloc: false, declines: 0 });
  }

  /** Has `by` TAFLOC'd `target`? */
  async function hasTaflocd(by, target) {
    if (!by || !target || by === target) return false;
    return (await turnRef(by, target).get()).data()?.tafloc === true;
  }

  /** Has `by` TAFLOC'd any of `targets`? (A fan may run several bands.) */
  async function hasTaflocdAny(by, targets) {
    const others = targets.filter((t) => t && t !== by);
    if (!others.length) return false;
    const snaps = await db.getAll(...others.map((target) => turnRef(by, target)));
    return snaps.some((snap) => snap.data()?.tafloc === true);
  }

  /** Everyone `me` has TAFLOC'd. */
  async function taflocdBy(me) {
    const snap = await turnaways.where('by', '==', me).where('tafloc', '==', true).get();
    return snap.docs.map((d) => d.data().other);
  }

  /** Everyone who has TAFLOC'd `target` (so their things can be hidden from `target`). */
  async function blockersOf(target) {
    const snap = await turnaways.where('other', '==', target).where('tafloc', '==', true).get();
    return snap.docs.map((d) => d.data().by);
  }

  return { turnRef, declineCounts, noteDecline, block, untafloc, hasTaflocd, hasTaflocdAny, taflocdBy, blockersOf };
}

function mateStore(collectionName) {
  const col = db.collection(collectionName);
  const ref = (x, y) => col.doc([x, y].sort().join('_'));
  const { turnRef, declineCounts, untafloc, hasTaflocd, hasTaflocdAny, taflocdBy, blockersOf } = turnawayStore(collectionName);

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
   * Returns null, or why not: 'self' | 'limit' | 'gone' (they TAFLOC'd you;
   * to you they no longer exist) | 'taflocd' (you TAFLOC'd them).
   */
  async function request(me, other) {
    if (me === other) return 'self';
    if (await hasTaflocd(other, me)) return 'gone';
    if (await hasTaflocd(me, other)) return 'taflocd';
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

  /**
   * Decline, cancel or un-mate: whatever was between the two is gone.
   * Declining someone else's request is remembered (see TAFLOC above);
   * cancelling your own request or ending an accepted pairing is not.
   */
  async function remove(me, other) {
    if (me === other) return;
    await db.runTransaction(async (tx) => {
      const pair = (await tx.get(ref(me, other))).data();
      if (!pair) return;
      if (pair.status === 'pending' && pair.requestedBy === other) {
        tx.set(turnRef(me, other), { by: me, other, declines: FieldValue.increment(1) }, { merge: true });
      }
      tx.delete(ref(me, other));
    });
  }

  /* ----- TAFLOC ----- */

  /** May `me` TAFLOC `other` right now? Only on a request that follows two declines. */
  async function canTafloc(me, other) {
    if (me === other) return false;
    const [rel, counts] = await Promise.all([relationship(me, other), declineCounts(me, [other])]);
    return rel === 'incoming' && counts.get(other) >= DECLINES_BEFORE_TAFLOC;
  }

  /** `me` TAFLOCs `other`: the request is thrown out and `other` is shut out. Returns false if not allowed. */
  async function tafloc(me, other) {
    if (!(await canTafloc(me, other))) return false;
    const batch = db.batch();
    batch.delete(ref(me, other));
    batch.set(turnRef(me, other), { by: me, other, tafloc: true, taflocAt: FieldValue.serverTimestamp() }, { merge: true });
    await batch.commit();
    return true;
  }

  return {
    relationship, list, request, accept, remove,
    declineCounts, canTafloc, tafloc, untafloc, hasTaflocd, hasTaflocdAny, taflocdBy, blockersOf,
  };
}

/** Fan ↔ fan. Ids are user uids. */
export const crowdmates = mateStore('crowdmates');

/** Band ↔ band. Ids are band slugs. */
export const billmates = mateStore('billmates');

/**
 * Band → fan. Not a mate list: a band counts the suggestions it has declined
 * from a fan, and can TAFLOC that fan. `by` is a band slug, `other` a user uid.
 */
export const suggesters = turnawayStore('suggesters');

/**
 * Apply a form's action to a mate store.
 * `action` is 'request' | 'accept' | 'remove' | 'tafloc' | 'untafloc'.
 * Returns null, or why not: 'self' | 'limit' | 'gone' | 'taflocd' | 'early' | 'action'.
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
    case 'tafloc':
      return (await store.tafloc(me, other)) ? null : 'early';
    case 'untafloc':
      await store.untafloc(me, other);
      return null;
    default:
      return 'action';
  }
}
