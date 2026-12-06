// Year-end lists: a fan's top 10 to 20 Bandcamp/Subvert albums of the year.
//
//   yearLists/{uid}_{year}  { uid, year, ranked, posted, postedAt, albums: [ … ], createdAt }
//
// The rules:
// - A year's list can only be made and changed during that December
//   (New York time). From January 1 it is locked for good.
// - Every album on it must have come out that year (we check, see data/albums.js).
// - It becomes public when the fan posts it, which needs at least 10 albums.
//   They can keep adjusting it until the lock.
// - The whole list can be deleted at any time. After the window has closed
//   there is no making another: one chance a year.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { today } from '../lib/clock.js';
import { albumSummary } from './albums.js';

const lists = db.collection('yearLists');
const ref = (uid, year) => lists.doc(`${uid}_${year}`);

export const LIST_MIN = 10;
export const LIST_MAX = 20;

/** The year whose list can be worked on right now, or null outside December. */
export function openYear() {
  const { year, month } = today();
  return month === 12 ? year : null;
}

export const isOpen = (year) => openYear() === Number(year);

export async function getList(uid, year) {
  return (await ref(uid, year).get()).data() || null;
}

/** All of a fan's lists, newest year first. */
export async function listsOf(uid) {
  const snap = await lists.where('uid', '==', uid).get();
  return snap.docs.map((d) => d.data()).sort((a, b) => b.year - a.year);
}

/** Change a list inside a transaction. `change(list)` returns the fields to update, or a message string. */
async function edit(uid, year, change) {
  if (!isOpen(year)) return `The ${year} list is locked. Lists can only be changed during that December.`;
  return db.runTransaction(async (tx) => {
    const list = (await tx.get(ref(uid, year))).data();
    if (!list) return 'Start your list first.';
    const update = change(list);
    if (typeof update === 'string') return update;
    if (update) tx.update(ref(uid, year), update);
    return null;
  });
}

/** Start this December's list. Returns null, or a message. */
export async function startList(uid, year, ranked) {
  if (!isOpen(year)) return `The ${year} list can only be made in December ${year}.`;
  try {
    await ref(uid, year).create({
      uid, year: Number(year), ranked: Boolean(ranked), posted: false, albums: [], createdAt: FieldValue.serverTimestamp(),
    });
  } catch {
    // Already started: fine.
  }
  return null;
}

export const setRanked = (uid, year, ranked) => edit(uid, year, () => ({ ranked: Boolean(ranked) }));

/** Add an album (from lookupAlbum) to the end of the list. */
export const addAlbum = (uid, year, album) =>
  edit(uid, year, (list) => {
    if (album.year !== list.year) {
      return `“${album.title}” came out in ${album.year}. A ${list.year} list is for albums released in ${list.year}.`;
    }
    if (list.albums.some((a) => a.albumId === album.id)) return 'That album is already on your list.';
    if (list.albums.length >= LIST_MAX) return `A list tops out at ${LIST_MAX} albums. Take one off first.`;
    return { albums: [...list.albums, albumSummary(album)] };
  });

export const removeAlbum = (uid, year, id) =>
  edit(uid, year, (list) => {
    if (list.posted && list.albums.length <= LIST_MIN) {
      return `A posted list needs at least ${LIST_MIN} albums. Add another first, or delete the whole list.`;
    }
    return { albums: list.albums.filter((a) => a.albumId !== id) };
  });

/** Move an album one place up (-1) or down (+1). */
export const moveAlbum = (uid, year, id, step) =>
  edit(uid, year, (list) => {
    const from = list.albums.findIndex((a) => a.albumId === id);
    const to = from + (step < 0 ? -1 : 1);
    if (from < 0 || to < 0 || to >= list.albums.length) return null;
    const albums = [...list.albums];
    [albums[from], albums[to]] = [albums[to], albums[from]];
    return { albums };
  });

/** Make the list public. Needs at least LIST_MIN albums. */
export const postList = (uid, year) =>
  edit(uid, year, (list) => {
    if (list.albums.length < LIST_MIN) return `A list needs at least ${LIST_MIN} albums before it can be posted. You have ${list.albums.length}.`;
    return list.posted ? null : { posted: true, postedAt: FieldValue.serverTimestamp() };
  });

/** Delete a whole year's list. Always allowed, even after the lock. */
export async function deleteList(uid, year) {
  await ref(uid, year).delete();
}
