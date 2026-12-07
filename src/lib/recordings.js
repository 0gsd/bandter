// A show's recording: one video or audio file the band hosts elsewhere and
// links from the entry. We never store or proxy the media; we keep which
// service it is on and its id, and build the player address ourselves.
//
//   { provider: 'youtube', id, kind: 'video', start? }          listed or unlisted video
//   { provider: 'drive',   id, kind: 'video' | 'audio', resourceKey? }   a Google Drive file
//
// Only those two services, and only one file: no playlists, no folders.

export const RECORDING_KINDS = { video: 'Video', audio: 'Audio only' };
export const RECORDING_PROVIDERS = { youtube: 'YouTube', drive: 'Google Drive' };

/** What the player frames are allowed to load (for the Content-Security-Policy). */
export const RECORDING_FRAME_HOSTS = ['https://www.youtube-nocookie.com', 'https://drive.google.com'];

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const DRIVE_ID = /^[A-Za-z0-9_-]{15,100}$/;
const RESOURCE_KEY = /^[A-Za-z0-9_-]{1,60}$/;

const NOT_SUPPORTED = 'That has to be a YouTube link or a Google Drive link to one video or audio file.';

/** "1h2m3s", "2m10s" or "130" → seconds (0 when it isn't a time). */
function seconds(value) {
  const v = String(value || '');
  if (/^\d+$/.test(v)) return Math.min(Number(v), 86400);
  const parts = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!parts || !parts[0]) return 0;
  return Math.min(Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0), 86400);
}

function youtube(url) {
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const path = url.pathname.split('/').filter(Boolean);
  let id = '';
  if (host === 'youtu.be') [id] = path;
  else if (path[0] === 'watch') id = url.searchParams.get('v') || '';
  else if (['embed', 'shorts', 'live', 'v'].includes(path[0])) id = path[1] || '';
  else if (path[0] === 'playlist') return { error: 'That is a playlist. Link to the one video of the show.' };
  if (!YOUTUBE_ID.test(id || '')) return { error: 'That YouTube link doesn’t point at a video. Copy it from the video’s Share button.' };
  const start = seconds(url.searchParams.get('t') || url.searchParams.get('start'));
  return { recording: { provider: 'youtube', id, kind: 'video', ...(start ? { start } : {}) } };
}

function drive(url, kind) {
  const path = url.pathname.split('/').filter(Boolean);
  if (path.includes('folders')) return { error: 'That is a Drive folder. Link to the one file.' };
  const at = path.indexOf('d');
  const id = path[0] === 'file' && at > 0 ? path[at + 1] : url.searchParams.get('id');
  if (!DRIVE_ID.test(id || '')) return { error: 'That Drive link doesn’t point at a file. Use Share → Copy link on the file itself.' };
  const resourceKey = url.searchParams.get('resourcekey') || '';
  return {
    recording: {
      provider: 'drive',
      id,
      kind: kind === 'audio' ? 'audio' : 'video',
      ...(RESOURCE_KEY.test(resourceKey) ? { resourceKey } : {}),
    },
  };
}

/**
 * Read a pasted link. `kind` ('video' | 'audio') is the band's say-so for
 * Drive files, where the link alone doesn't tell; YouTube is always video.
 * @returns {{ recording: object } | { error: string }}
 */
export function parseRecordingUrl(input, kind = 'video') {
  let text = String(input ?? '').trim();
  if (!text) return { error: NOT_SUPPORTED };
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    return { error: NOT_SUPPORTED };
  }
  const host = url.hostname.toLowerCase();
  if (/^((www|m|music)\.)?youtube\.com$/.test(host) || host === 'youtu.be' || host === 'www.youtube-nocookie.com') return youtube(url);
  if (host === 'drive.google.com' || host === 'docs.google.com') return drive(url, kind);
  return { error: NOT_SUPPORTED };
}

/** Is this a recording we made (and so safe to build addresses from)? */
export function isRecording(r) {
  if (!r || !['video', 'audio'].includes(r.kind)) return false;
  if (r.provider === 'youtube') return YOUTUBE_ID.test(r.id || '');
  if (r.provider === 'drive') return DRIVE_ID.test(r.id || '');
  return false;
}

/** The address the player frame loads. */
export function recordingEmbedUrl(r) {
  if (!isRecording(r)) return '';
  if (r.provider === 'youtube') {
    const start = Number.isInteger(r.start) && r.start > 0 ? `&start=${r.start}` : '';
    return `https://www.youtube-nocookie.com/embed/${r.id}?rel=0${start}`;
  }
  const key = RESOURCE_KEY.test(r.resourceKey || '') ? `?resourcekey=${r.resourceKey}` : '';
  return `https://drive.google.com/file/d/${r.id}/preview${key}`;
}

/** The address of the recording on its own site (the "open on YouTube" link, and the editor's field). */
export function recordingPageUrl(r) {
  if (!isRecording(r)) return '';
  if (r.provider === 'youtube') {
    const start = Number.isInteger(r.start) && r.start > 0 ? `&t=${r.start}s` : '';
    return `https://www.youtube.com/watch?v=${r.id}${start}`;
  }
  const key = RESOURCE_KEY.test(r.resourceKey || '') ? `?resourcekey=${r.resourceKey}` : '';
  return `https://drive.google.com/file/d/${r.id}/view${key}`;
}

/** Names one recording: problem reports are about this, and lapse when it changes. */
export const recordingKey = (r) => (isRecording(r) ? `${r.provider}:${r.id}` : '');

/** "video" / "audio": the word for it in running text. */
export const recordingWord = (r) => (r?.kind === 'audio' ? 'audio' : 'video');
