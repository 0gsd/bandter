// A show's recording on its entry page (a YouTube or Google Drive player), the
// editor's field for it, and fans' problem reports. See src/lib/recordings.js.

import { loginUrl } from '../auth.js';
import { stamp, iso } from '../lib/dates.js';
import { LIMITS } from '../lib/validate.js';
import {
  RECORDING_PROVIDERS, isRecording, recordingEmbedUrl, recordingPageUrl, recordingWord,
} from '../lib/recordings.js';
import { REPORT_REASONS } from '../data/recordings.js';
import { html, raw, avatar, plural } from './common.js';

/** The small "▶ video" marker on an entry in a listing. */
export function recordingTag(entry) {
  return isRecording(entry.recording) ? html`<span class="tapetag">&#9654; ${recordingWord(entry.recording)}</span>` : '';
}

/**
 * One problem report as the band (or a site admin) sees it.
 * @param {object} band
 * @param {object} report
 * @param {string} back   where to return after clearing it
 */
export function recordingReportCard(band, report, back) {
  return html`
    <li class="comment" id="report-${report.id}">
      <div class="comment__who">${avatar(report.fanName, { small: true })}<a href="/fan-id/${report.uid}">${report.fanName}</a></div>
      <div class="comment__body">
        <div class="comment__meta"><span class="status status--rejected">${report.reason === 'wrong' ? 'not this show' : 'won’t play'}</span> <time datetime="${iso(report.createdAt)}">${stamp(report.createdAt)}</time></div>
        <p class="comment__text">${REPORT_REASONS[report.reason]}${report.note ? html`: ${report.note}` : '.'}</p>
        <form class="inline-form" method="post" action="/${band.slug}/recording-reports/${report.id}">
          <input type="hidden" name="back" value="${back}">
          <button class="btn btn--small btn--ok" type="submit">Sorted</button>
        </form>
      </div>
    </li>`;
}

/** What a fan sees under the player: their report, the form to make one, or a way to sign in. */
function reportControl(c, { url, word, mine, reportError, reportDraft }) {
  const user = c.get('user');
  const sent = new URL(c.req.url).searchParams.get('reported') === '1';
  if (mine) {
    return html`<p class="tape__mine small">${sent ? html`<strong>Report sent.</strong> ` : ''}You told the band on ${stamp(mine.createdAt)}: &ldquo;${REPORT_REASONS[mine.reason]}&rdquo;. ${mine.status === 'open' ? 'They have it.' : 'They have looked at it.'}</p>`;
  }
  if (!user) {
    return html`<p class="tape__mine small">Won&rsquo;t play, or not this show? <a href="${loginUrl(c)}">Sign in to report a problem</a>.</p>`;
  }
  const checked = (reason) => (reportDraft?.reason === reason ? raw(' checked') : '');
  return html`
    <details class="tape__report" id="report"${reportError ? raw(' open') : ''}>
      <summary>Problem with this ${word}? Report it</summary>
      <form method="post" action="${url}/recording/report">
        ${reportError ? html`<p class="notice notice--err">${reportError}</p>` : ''}
        <p>
          <label><input type="radio" name="reason" value="broken" required${checked('broken')}> ${REPORT_REASONS.broken}</label><br>
          <label><input type="radio" name="reason" value="wrong"${checked('wrong')}> ${REPORT_REASONS.wrong}</label>
        </p>
        <p><label class="visually-hidden" for="report-note">Anything that would help (optional)</label>
          <input type="text" id="report-note" name="note" maxlength="${LIMITS.reportNote}" value="${reportDraft?.note || ''}" placeholder="Anything that would help (optional)"></p>
        <p><button class="btn btn--small" type="submit">Send report</button> <span class="small muted">Goes to the band, with your fan name.</span></p>
      </form>
    </details>`;
}

/**
 * The recording on an entry page: the player, a link to it on its own site,
 * and the problem-report part (reports for the band, the form for fans).
 */
export function recordingPlayer(c, { band, entry, canEdit, tape, reportError, reportDraft }) {
  const recording = entry.recording;
  if (!isRecording(recording)) return '';
  const url = `/${band.slug}/${entry.slug}`;
  const word = recordingWord(recording);
  const provider = RECORDING_PROVIDERS[recording.provider];
  const waiting = tape?.waiting || [];
  return html`
    <section class="tape tape--${word}" id="recording" aria-labelledby="recording-h">
      <h2 class="sectionhead" id="recording-h">${word === 'audio' ? 'Audio of the show' : 'Video of the show'}</h2>
      <div class="tape__frame">
        <iframe src="${recordingEmbedUrl(recording)}" title="${word === 'audio' ? 'Audio' : 'Video'} of ${entry.title}" loading="lazy"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
      </div>
      <p class="tape__foot small muted">Hosted on ${provider} by ${band.name}. <a href="${recordingPageUrl(recording)}" target="_blank" rel="noopener noreferrer">Open it on ${provider}</a></p>
      ${canEdit
        ? waiting.length
          ? html`<div class="tape__reports" id="recording-reports">
              <p class="notice notice--err"><strong>${plural(waiting.length, 'fan')} reported a problem with this ${word}.</strong> <a href="${url}/edit">Edit the entry</a> to change or remove the link (that clears the reports), or mark them sorted.</p>
              <ol class="comments__list">${waiting.map((report) => recordingReportCard(band, report, url))}</ol>
            </div>`
          : ''
        : entry.status === 'published'
          ? reportControl(c, { url, word, mine: tape?.mine, reportError, reportDraft })
          : ''}
    </section>`;
}

const WARNINGS = {
  'youtube-private': 'YouTube says that video is private, or its owner has turned off embedding. Set it to Unlisted or Public (and allow embedding), or fans will see an error instead of the show.',
  'youtube-gone': 'YouTube says there is no video at that link. Check that you copied the whole thing.',
  'drive-private': 'that Drive file isn’t shared. In Drive: Share → General access → “Anyone with the link”. It plays for you because you are signed in to Google; it won’t play for anyone else.',
  'drive-gone': 'Google Drive says there is no file at that link. Check that you copied the whole thing.',
};

/** After saving: the link was kept, but the service says other people can't play it. */
export function recordingWarning(code) {
  return WARNINGS[code]
    ? html`<p class="notice notice--err" id="tape-warning"><strong>Saved, but check the recording:</strong> ${WARNINGS[code]}</p>`
    : '';
}

/** The editor's field: one link, and for Drive files whether it is video or audio. */
export function recordingField(entry, values, error) {
  const link = values.recordingUrl ?? recordingPageUrl(entry?.recording);
  const kind = (values.recordingKind ?? entry?.recording?.kind) === 'audio' ? 'audio' : 'video';
  const radio = (value, label) =>
    html`<label><input type="radio" name="recordingKind" value="${value}"${kind === value ? raw(' checked') : ''}> ${label}</label>`;
  return html`
    <div class="field field--stack">
      <label class="field__label" for="f-recordingUrl">Video or audio of the show <span class="muted small">(optional)</span></label>
      <input type="text" id="f-recordingUrl" name="recordingUrl" value="${link || ''}" maxlength="${LIMITS.url}" inputmode="url" autocapitalize="none" spellcheck="false"
        placeholder="https://youtu.be/…  or  https://drive.google.com/file/d/…" aria-describedby="f-recordingUrl-hint"${error ? raw(' aria-invalid="true"') : ''}>
      <p class="tapekind">A Drive file is: ${radio('video', 'video')} ${radio('audio', 'audio only')} <span class="muted small">(YouTube is always video)</span></p>
      ${error ? html`<p class="field__error">${error}</p>` : ''}
      <p class="field__hint" id="f-recordingUrl-hint">One link to a recording of this show: a YouTube video (unlisted is fine) or a video or audio file on Google Drive. For Drive, set sharing to &ldquo;Anyone with the link&rdquo; first, or it only plays for you. No playlists or folders. Clear the box to take it off.</p>
    </div>`;
}
