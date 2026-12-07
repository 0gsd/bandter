// Unit tests for show-recording links (src/lib/recordings.js). Run with `npm test`.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseRecordingUrl, recordingEmbedUrl, recordingPageUrl, recordingKey, isRecording,
} from '../../src/lib/recordings.js';
import { cleanEntry, cleanRecordingReport } from '../../src/lib/validate.js';

const ID = 'jNQXAC9IVRw';
const FILE = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';

test('YouTube links in every shape come down to one video id', () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&list=PLxyz&index=2`,
    `youtu.be/${ID}?si=abc`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
  ]) {
    assert.deepEqual(parseRecordingUrl(link, 'audio').recording, { provider: 'youtube', id: ID, kind: 'video' }, link);
  }
  // A start time survives, in either spelling.
  assert.equal(parseRecordingUrl(`https://youtu.be/${ID}?t=1h2m3s`).recording.start, 3723);
  assert.equal(parseRecordingUrl(`https://www.youtube.com/watch?v=${ID}&t=95`).recording.start, 95);
  assert.equal(parseRecordingUrl(`https://www.youtube.com/watch?v=${ID}&t=soon`).recording.start, undefined);
});

test('Drive links come down to one file id, as video or audio', () => {
  for (const link of [
    `https://drive.google.com/file/d/${FILE}/view?usp=sharing`,
    `https://drive.google.com/file/d/${FILE}/preview`,
    `https://drive.google.com/file/u/0/d/${FILE}/view`,
    `https://drive.google.com/open?id=${FILE}`,
    `https://drive.google.com/uc?export=download&id=${FILE}`,
    `https://docs.google.com/file/d/${FILE}/edit`,
  ]) {
    assert.deepEqual(parseRecordingUrl(link, 'audio').recording, { provider: 'drive', id: FILE, kind: 'audio' }, link);
  }
  assert.equal(parseRecordingUrl(`https://drive.google.com/file/d/${FILE}/view`).recording.kind, 'video');
  assert.equal(parseRecordingUrl(`https://drive.google.com/file/d/${FILE}/view?resourcekey=0-AbC_d`).recording.resourceKey, '0-AbC_d');
});

test('anything that is not one YouTube video or one Drive file is turned down', () => {
  for (const bad of [
    '', 'not a link', 'https://vimeo.com/12345', 'https://www.youtube.com/playlist?list=PLxyz', 'https://www.youtube.com/@someband',
    'https://www.youtube.com/watch?v=short', 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345',
    'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit', 'https://drive.google.com/file/d/../preview',
    'https://youtube.com.evil.example/watch?v=jNQXAC9IVRw', 'javascript:alert(1)',
  ]) {
    assert.ok(parseRecordingUrl(bad).error, bad);
  }
  assert.match(parseRecordingUrl('https://www.youtube.com/playlist?list=PLxyz').error, /playlist/);
  assert.match(parseRecordingUrl(`https://drive.google.com/drive/folders/${FILE}`).error, /folder/);
});

test('player and page addresses are built from the id, never from what was pasted', () => {
  const video = { provider: 'youtube', id: ID, kind: 'video', start: 95 };
  assert.equal(recordingEmbedUrl(video), `https://www.youtube-nocookie.com/embed/${ID}?rel=0&start=95`);
  assert.equal(recordingPageUrl(video), `https://www.youtube.com/watch?v=${ID}&t=95s`);
  const file = { provider: 'drive', id: FILE, kind: 'audio' };
  assert.equal(recordingEmbedUrl(file), `https://drive.google.com/file/d/${FILE}/preview`);
  assert.equal(recordingPageUrl(file), `https://drive.google.com/file/d/${FILE}/view`);
  assert.equal(recordingKey(file), `drive:${FILE}`);
  // The page address round-trips through the editor.
  assert.deepEqual(parseRecordingUrl(recordingPageUrl(video)).recording, video);
  // A record that didn't come from the parser gives nothing to put in a frame.
  for (const forged of [null, {}, { provider: 'youtube', id: '"><script>', kind: 'video' }, { provider: 'vimeo', id: ID, kind: 'video' }, { provider: 'drive', id: FILE, kind: 'pdf' }]) {
    assert.equal(isRecording(forged), false);
    assert.equal(recordingEmbedUrl(forged), '');
    assert.equal(recordingKey(forged), '');
  }
});

test('the entry form: a link sets the recording, blank removes it, no field leaves it alone', () => {
  const base = { showDate: '2026-12-04', title: 'A show' };
  assert.equal('recording' in cleanEntry(base).values, false);
  assert.equal(cleanEntry({ ...base, recordingUrl: '  ' }).values.recording, null);
  assert.deepEqual(cleanEntry({ ...base, recordingUrl: `https://youtu.be/${ID}` }).values.recording, { provider: 'youtube', id: ID, kind: 'video' });
  assert.equal(cleanEntry({ ...base, recordingUrl: `https://drive.google.com/file/d/${FILE}/view`, recordingKind: 'audio' }).values.recording.kind, 'audio');
  assert.ok(cleanEntry({ ...base, recordingUrl: 'https://vimeo.com/1' }).errors.recordingUrl);
});

test('a problem report needs one of the two reasons; the note is optional and short', () => {
  assert.deepEqual(cleanRecordingReport({ reason: 'broken' }), { values: { reason: 'broken', note: '' }, errors: {} });
  assert.equal(cleanRecordingReport({ reason: 'wrong', note: ' wrong year ' }).values.note, 'wrong year');
  assert.ok(cleanRecordingReport({ reason: 'boring' }).errors.reason);
  assert.ok(cleanRecordingReport({ reason: 'broken', note: 'x'.repeat(301) }).errors.note);
});
