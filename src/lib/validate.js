// Cleaning and checking of form input. Each function returns
// { values, errors } where errors maps a field name to a message.

import { bandSlugProblem, shortlinkProblem } from './slug.js';
import { isShowDate } from './dates.js';
import { musicSource } from './albums.js';
import { parseRecordingUrl } from './recordings.js';

export const LIMITS = {
  bandName: 80,
  url: 200,
  formed: 40,
  locality: 80,
  memberNames: 40, // people
  memberName: 60,
  adminEmails: 10,
  title: 140,
  venue: 100,
  city: 100,
  setlist: 5000,
  body: 50000,
  comment: 2000,
  suggestion: 1000,
  note: 500,
  reportNote: 300,
};

const str = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const lines = (v) => String(v ?? '').split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

function cleanUrl(value, errors, field) {
  let v = str(value, LIMITS.url);
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try {
    const url = new URL(v);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) throw new Error();
    return url.href;
  } catch {
    errors[field] = 'That doesn’t look like a web address.';
    return v;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Band details shared by the registration form and band settings. */
export function cleanBandDetails(form) {
  const errors = {};
  const values = {
    name: str(form.name, LIMITS.bandName),
    bandcampUrl: cleanUrl(form.bandcampUrl, errors, 'bandcampUrl'),
    websiteUrl: cleanUrl(form.websiteUrl, errors, 'websiteUrl'),
    formed: str(form.formed, LIMITS.formed),
    locality: str(form.locality, LIMITS.locality),
    memberCount: null,
    memberNames: lines(form.memberNames).slice(0, LIMITS.memberNames).map((n) => n.slice(0, LIMITS.memberName)),
    adminEmails: [...new Set(lines(form.adminEmails).map((e) => e.toLowerCase()))],
  };

  if (!values.name) errors.name = 'Your band needs a name.';
  // The music link is specifically for Bandcamp or Subvert; anything else belongs under Website.
  if (values.bandcampUrl && !errors.bandcampUrl && !musicSource(values.bandcampUrl)) {
    errors.bandcampUrl = 'That isn’t a Bandcamp or Subvert address. Use yourband.bandcamp.com or your subvert.fm page; other sites go under Website.';
  }

  const count = str(form.memberCount, 6);
  if (count) {
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 999) errors.memberCount = 'How many members, as a number?';
    else values.memberCount = n;
  }

  if (values.adminEmails.length > LIMITS.adminEmails) {
    errors.adminEmails = `At most ${LIMITS.adminEmails} extra admins.`;
  } else if (values.adminEmails.some((e) => !EMAIL.test(e))) {
    errors.adminEmails = 'One of those isn’t an e-mail address.';
  }

  return { values, errors };
}

/** The registration form: band details plus the slug they want. */
export function cleanRegistration(form) {
  const { values, errors } = cleanBandDetails(form);
  values.slug = str(form.slug, 40).toLowerCase();
  const problem = bandSlugProblem(values.slug);
  if (problem) errors.slug = problem;
  return { values, errors };
}

/** A blog entry. The show date is always typed in by the author. */
export function cleanEntry(form) {
  const errors = {};
  const values = {
    showDate: str(form.showDate, 10),
    title: str(form.title, LIMITS.title),
    venue: str(form.venue, LIMITS.venue),
    city: str(form.city, LIMITS.city),
    setlist: str(form.setlist, LIMITS.setlist),
    body: str(form.body, LIMITS.body),
    // Optional short address for the entry. Blank means none; a form that
    // doesn't send the field at all leaves whatever is there alone.
    shortlink: form.shortlink === undefined ? undefined : str(form.shortlink, 60).toLowerCase(),
  };
  if (!isShowDate(values.showDate)) errors.showDate = 'Pick the date of the show.';
  if (!values.title) errors.title = 'Give the entry a title.';
  if (values.shortlink && shortlinkProblem(values.shortlink)) errors.shortlink = shortlinkProblem(values.shortlink);
  // Optional link to a video or audio recording of the show. Same rule as the
  // short link: blank removes it (null), a form without the field leaves it alone.
  if (form.recordingUrl !== undefined) {
    const link = str(form.recordingUrl, LIMITS.url);
    const parsed = link ? parseRecordingUrl(link, form.recordingKind) : { recording: null };
    if (parsed.error) errors.recordingUrl = parsed.error;
    else values.recording = parsed.recording;
  }
  return { values, errors };
}

/** A comment: plain text. */
export function cleanComment(form) {
  const errors = {};
  const body = str(form.body, LIMITS.comment + 1);
  if (!body) errors.body = 'Say something first.';
  else if (body.length > LIMITS.comment) errors.body = `Comments top out at ${LIMITS.comment} characters.`;
  return { values: { body }, errors };
}

/** A suggestion about an entry's setlist or banter: plain text. */
export function cleanSuggestion(form) {
  const errors = {};
  const section = form.section === 'setlist' ? 'setlist' : form.section === 'banter' ? 'banter' : '';
  const body = str(form.body, LIMITS.suggestion + 1);
  if (!section) errors.section = 'Is this about the setlist or the banter?';
  if (!body) errors.body = 'Write the suggestion first.';
  else if (body.length > LIMITS.suggestion) errors.body = `Suggestions top out at ${LIMITS.suggestion} characters.`;
  return { values: { section, body }, errors };
}

/** A fan's report of a problem with an entry's recording. */
export function cleanRecordingReport(form) {
  const errors = {};
  const reason = ['broken', 'wrong'].includes(form.reason) ? form.reason : '';
  const note = str(form.note, LIMITS.reportNote + 1);
  if (!reason) errors.reason = 'Say what the problem is.';
  else if (note.length > LIMITS.reportNote) errors.note = `Keep the note under ${LIMITS.reportNote} characters.`;
  return { values: { reason, note }, errors };
}

/** Claps go from 1 to 11. */
export function cleanClaps(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 11 ? n : null;
}

export const hasErrors = (errors) => Object.keys(errors).length > 0;
export { str as cleanString };
