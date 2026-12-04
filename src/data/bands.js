// Bands and the registration requests that create them.
//
//   registrations/{id}  what a user submitted; status pending | approved | rejected
//   bands/{slug}        an approved band's blog; status approved | suspended
//
// A band's admins are identified by e-mail (adminEmails). Anyone who signs in
// with a verified Google account matching one of those can write for the band.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';

const bands = db.collection('bands');
const registrations = db.collection('registrations');

const MAX_PENDING_PER_USER = 3;

const withId = (snap) => ({ id: snap.id, ...snap.data() });

/* ---------- reading ---------- */

export async function getBand(slug) {
  const snap = await bands.doc(slug).get();
  return snap.exists ? snap.data() : null;
}

/** Every approved band, A–Z. Cached briefly: it's on the front page. */
let directoryCache = { at: 0, list: [] };
export async function listApprovedBands({ fresh = false } = {}) {
  if (!fresh && Date.now() - directoryCache.at < 60_000) return directoryCache.list;
  const snap = await bands.where('status', '==', 'approved').get();
  const list = snap.docs
    .map((d) => d.data())
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  directoryCache = { at: Date.now(), list };
  return list;
}

export function forgetDirectoryCache() {
  directoryCache = { at: 0, list: [] };
}

/** Every band regardless of status (admin site). */
export async function listAllBands() {
  const snap = await bands.get();
  return snap.docs.map((d) => d.data()).sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Bands this user can write for. */
export async function bandsForUser(user) {
  if (!user?.email || !user.emailVerified) return [];
  const snap = await bands.where('adminEmails', 'array-contains', user.email).get();
  return snap.docs.map((d) => d.data()).sort((a, b) => a.name.localeCompare(b.name));
}

/** Is this user one of the band's own admins (matched by verified e-mail)? */
export function isBandAdmin(user, band) {
  return Boolean(user?.emailVerified && user.email && band?.adminEmails?.includes(user.email));
}

/** May this user write, edit and moderate for this band? Site admins always can. */
export function canEditBand(user, band) {
  return Boolean(user && band && (user.isAdmin || isBandAdmin(user, band)));
}

/** Is someone waiting on approval for this slug? (For a nicer 404.) */
export async function slugIsPending(slug) {
  const snap = await registrations.where('slug', '==', slug).get();
  return snap.docs.some((d) => d.data().status === 'pending');
}

export async function getRegistration(id) {
  const snap = await registrations.doc(id).get();
  return snap.exists ? withId(snap) : null;
}

export async function listRegistrations(status) {
  const snap = await registrations.where('status', '==', status).get();
  return snap.docs.map(withId).sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
}

export async function registrationsForUser(uid) {
  const snap = await registrations.where('requesterUid', '==', uid).get();
  return snap.docs.map(withId).sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

/** Free = no band has it and nobody is waiting on approval for it. */
export async function slugIsFree(slug) {
  if ((await bands.doc(slug).get()).exists) return false;
  const pending = await registrations.where('slug', '==', slug).get();
  return !pending.docs.some((d) => d.data().status === 'pending');
}

/* ---------- writing ---------- */

/**
 * File a registration request. `details` comes from cleanRegistration().
 * Returns { id } or { error }.
 */
export async function submitRegistration(user, details) {
  const mine = await registrationsForUser(user.uid);
  if (mine.filter((r) => r.status === 'pending').length >= MAX_PENDING_PER_USER) {
    return { error: 'You already have a few requests waiting. Hang tight until those are reviewed.' };
  }
  if (!(await slugIsFree(details.slug))) {
    return { error: `bandter.org/${details.slug}/ is taken. Try another slug.`, field: 'slug' };
  }
  const ref = await registrations.add({
    ...details,
    requesterUid: user.uid,
    requesterEmail: user.email,
    status: 'pending',
    note: '',
    createdAt: FieldValue.serverTimestamp(),
  });
  return { id: ref.id };
}

/**
 * Approve a request: creates bands/{slug}. The admin may override the slug.
 * Returns { slug } or { error }.
 */
export async function approveRegistration(id, { slug: slugOverride, note = '' } = {}) {
  try {
    const slug = await db.runTransaction(async (tx) => {
      const regRef = registrations.doc(id);
      const reg = (await tx.get(regRef)).data();
      if (!reg || reg.status !== 'pending') throw new Error('That request is no longer pending.');
      const finalSlug = slugOverride || reg.slug;
      if ((await tx.get(bands.doc(finalSlug))).exists) {
        throw new Error(`bandter.org/${finalSlug}/ already exists.`);
      }
      const adminEmails = [...new Set([reg.requesterEmail, ...(reg.adminEmails || [])].filter(Boolean))];
      tx.create(bands.doc(finalSlug), {
        slug: finalSlug,
        name: reg.name,
        bandcampUrl: reg.bandcampUrl || '',
        websiteUrl: reg.websiteUrl || '',
        formed: reg.formed || '',
        locality: reg.locality || '',
        memberCount: reg.memberCount ?? null,
        memberNames: reg.memberNames || [],
        adminEmails,
        ownerUid: reg.requesterUid,
        status: 'approved',
        entryCount: 0,
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.update(regRef, { status: 'approved', slug: finalSlug, note, reviewedAt: FieldValue.serverTimestamp() });
      return finalSlug;
    });
    forgetDirectoryCache();
    return { slug };
  } catch (err) {
    return { error: err.message };
  }
}

export async function rejectRegistration(id, note = '') {
  const ref = registrations.doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().status !== 'pending') return { error: 'That request is no longer pending.' };
  await ref.update({ status: 'rejected', note, reviewedAt: FieldValue.serverTimestamp() });
  return {};
}

/** Band settings. `details` comes from cleanBandDetails(). The slug never changes. */
export async function updateBand(slug, details, { keepEmail } = {}) {
  // Whoever is saving must not lock themselves out.
  const adminEmails = [...new Set([keepEmail, ...details.adminEmails].filter(Boolean))];
  await bands.doc(slug).update({ ...details, adminEmails });
  forgetDirectoryCache();
}

export async function setBandStatus(slug, status) {
  if (!['approved', 'suspended'].includes(status)) throw new Error('bad status');
  await bands.doc(slug).update({ status });
  forgetDirectoryCache();
}
