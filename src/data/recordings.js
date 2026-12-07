// Show recordings (see src/lib/recordings.js) and fans' problem reports about them.
//
// The recording itself is a field on the entry. A report is a signed-in fan
// telling the band the player shows an error, or that it isn't this show:
//
//   recordingReports/{entryId}_{uid}  { band, slug, entryId, entryTitle, recording: 'youtube:<id>',
//                                       reason: 'broken' | 'wrong', note, uid, fanName,
//                                       status: 'open' | 'cleared', createdAt, clearedAt }
//
// One per fan per entry. It is about one particular recording: when the band
// changes or removes the link, the reports about the old one are deleted.
// Band admins see them (entry page and the band's inbox); so do site admins.

import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../firebase.js';
import { recordingKey, recordingPageUrl } from '../lib/recordings.js';
import { entryId } from './entries.js';

const reports = db.collection('recordingReports');

export const REPORT_REASONS = {
  broken: 'It won’t play, or shows an error',
  wrong: 'It isn’t this show',
};

const withId = (snap) => ({ id: snap.id, ...snap.data() });
const oldestFirst = (a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);

/* ---------- checking a link when the band saves it ---------- */

const CHECK_TIMEOUT = 5000;

/**
 * Ask the service whether everyone can play this. The band is signed in to
 * Google, so a private file plays fine for them and for nobody else; this
 * catches that before a fan has to report it. Best effort: 'unknown' when the
 * service can't be reached or answers something unexpected.
 * @returns {Promise<'ok' | 'private' | 'gone' | 'unknown'>}
 */
export async function checkRecording(recording) {
  const page = recordingPageUrl(recording);
  if (!page) return 'unknown';
  try {
    const options = { redirect: 'manual', signal: AbortSignal.timeout(CHECK_TIMEOUT), headers: { 'User-Agent': 'bandter.org link check (+https://bandter.org)' } };
    if (recording.provider === 'youtube') {
      // oEmbed is YouTube's own "can this be embedded?" endpoint.
      const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(page)}`, options);
      if (res.status === 200) return 'ok';
      if (res.status === 401 || res.status === 403) return 'private';
      if (res.status === 400 || res.status === 404) return 'gone';
      return 'unknown';
    }
    // Drive: a file shared with "anyone with the link" answers 200; a private one sends you to sign in.
    const res = await fetch(page, options);
    if (res.status === 200) return 'ok';
    if (res.status === 404) return 'gone';
    if (res.status >= 300 && res.status < 400 && /accounts\.google\.com/.test(res.headers.get('location') || '')) return 'private';
    if (res.status === 401 || res.status === 403) return 'private';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/* ---------- problem reports ---------- */

/** File a report. Returns { id } or { error }. */
export async function addReport(entry, user, reason, note) {
  const key = recordingKey(entry.recording);
  if (!key) return { error: 'There is no recording on this entry.' };
  const ref = reports.doc(`${entryId(entry.band, entry.slug)}_${user.uid}`);
  return db.runTransaction(async (tx) => {
    const existing = (await tx.get(ref)).data();
    if (existing?.recording === key) {
      return {
        error: existing.status === 'open'
          ? 'You already reported this one. The band has it.'
          : 'The band already looked at your report about this recording.',
      };
    }
    tx.set(ref, {
      band: entry.band,
      slug: entry.slug,
      entryId: entryId(entry.band, entry.slug),
      entryTitle: entry.title,
      recording: key,
      reason,
      note,
      uid: user.uid,
      fanName: user.fanName,
      status: 'open',
      createdAt: FieldValue.serverTimestamp(),
    });
    return { id: ref.id };
  });
}

/** Every open report for a band, oldest first. */
export async function openForBand(band) {
  const snap = await reports.where('band', '==', band).where('status', '==', 'open').get();
  return snap.docs.map(withId).sort(oldestFirst);
}

/** Every open report on the site, oldest first (site admins). */
export async function allOpen(limit = 100) {
  const snap = await reports.where('status', '==', 'open').limit(limit).get();
  return snap.docs.map(withId).sort(oldestFirst);
}

/** A fan's own report about the entry's current recording, if they made one. */
export async function mineForEntry(entry, uid) {
  const snap = await reports.doc(`${entryId(entry.band, entry.slug)}_${uid}`).get();
  return snap.exists && snap.data().recording === recordingKey(entry.recording) ? withId(snap) : null;
}

/** A band admin has dealt with a report. Returns the report, or null if it isn't that band's. */
export async function clearReport(id, band) {
  const ref = reports.doc(id);
  const report = (await ref.get()).data();
  if (!report || report.band !== band) return null;
  if (report.status === 'open') await ref.update({ status: 'cleared', clearedAt: FieldValue.serverTimestamp() });
  return report;
}

/** The entry's recording changed or went away: reports about the old one are moot. */
export async function forgetReports(band, slug) {
  const snap = await reports.where('entryId', '==', entryId(band, slug)).get();
  if (snap.empty) return;
  const batch = db.batch();
  for (const doc of snap.docs) batch.delete(doc.ref);
  await batch.commit();
}
