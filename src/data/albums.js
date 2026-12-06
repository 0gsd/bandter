// Looking up an album from its Bandcamp or Subvert link.
//
//   albums/{id}             what we learned: { url, source, title, artist, year,
//                           releaseDate, cover, fetchedAt }  (id = hash of the url)
//   covers/{id}.webp        a small copy of the cover art, in the uploads bucket
//
// The page is fetched once and remembered, so the tenth fan to shelve the same
// record costs nothing and doesn't bother the site again. Fetching a URL that a
// visitor typed is the risky part, so it is fenced in: only the two music sites
// (plus wherever they themselves redirect), only https on public host names,
// with a time limit and a size limit.

import sharp from 'sharp';
import { FieldValue } from 'firebase-admin/firestore';
import { db, uploadsBucket } from '../firebase.js';
import { SOURCES, albumId, extractAlbum, isPublicHttpsUrl, parseAlbumUrl } from '../lib/albums.js';

const albums = db.collection('albums');

const TIMEOUT_MS = 8000;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const COVER_SIZE = 320;
const USER_AGENT = 'bandter.org album lookup (+https://bandter.org)';

/** Each fan gets this many lookups an hour (per server instance; it's a speed bump, not a wall). */
const LOOKUPS_PER_HOUR = 40;
const recent = new Map();

function overLimit(uid) {
  const cutoff = Date.now() - 60 * 60 * 1000;
  const times = (recent.get(uid) || []).filter((t) => t > cutoff);
  times.push(Date.now());
  recent.set(uid, times);
  return times.length > LOOKUPS_PER_HOUR;
}

/** GET a public https URL, following at most three redirects (each re-checked), capped in time and size. */
async function fetchPublic(url, maxBytes) {
  let current = url;
  for (let hop = 0; hop <= 3; hop += 1) {
    if (!isPublicHttpsUrl(current)) return { status: 0 };
    const res = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current).href;
      continue;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body || []) {
      size += chunk.length;
      if (size > maxBytes) return { status: 0 };
      chunks.push(chunk);
    }
    return { status: res.status, body: Buffer.concat(chunks) };
  }
  return { status: 0 };
}

/** Copy the album's cover art into our bucket as a small square. Returns whether it worked. */
async function saveCover(id, imageUrl) {
  if (!uploadsBucket || !isPublicHttpsUrl(imageUrl)) return false;
  try {
    const res = await fetchPublic(imageUrl, MAX_IMAGE_BYTES);
    if (res.status !== 200) return false;
    const cover = await sharp(res.body, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: COVER_SIZE, height: COVER_SIZE, fit: 'cover' })
      .webp({ quality: 82 })
      .toBuffer();
    await uploadsBucket.file(`covers/${id}.webp`).save(cover, { resumable: false, contentType: 'image/webp' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Find out about an album from a pasted link.
 * @param {string} input  whatever the fan pasted
 * @param {string} uid    who is asking (for the hourly limit)
 * @returns {Promise<{ album: object } | { error: string }>}
 */
export async function lookupAlbum(input, uid) {
  const parsed = parseAlbumUrl(input);
  if (parsed.error) return parsed;
  const id = albumId(parsed.url);
  const known = (await albums.doc(id).get()).data();
  if (known) return { album: { id, ...known } };

  if (overLimit(uid)) return { error: 'That’s a lot of lookups. Take a break and try again in a while.' };
  const site = SOURCES[parsed.source];

  let page;
  try {
    page = await fetchPublic(parsed.url, MAX_PAGE_BYTES);
  } catch {
    return { error: `${site} didn’t answer in time. Try again in a minute.` };
  }
  const blocked = `${site} put a robot check in front of that page, so we couldn’t read it. Nothing was added.`;
  if ([401, 403, 429].includes(page.status)) return { error: blocked };
  if (page.status === 404) return { error: `${site} says there is no album at that address.` };
  if (page.status !== 200) return { error: `We couldn’t open that page on ${site}. Check the link and try again.` };

  const found = extractAlbum(page.body.toString('utf8'));
  if (found.error === 'blocked') return { error: blocked };
  if (found.error === 'nodate') return { error: 'That page doesn’t say when the album came out, so we can’t file it under a year.' };
  if (found.error) return { error: `We couldn’t find an album on that page. Use the album’s own page on ${site}.` };

  const album = {
    url: parsed.url,
    source: parsed.source,
    title: found.title,
    artist: found.artist,
    year: found.year,
    releaseDate: found.releaseDate,
    cover: await saveCover(id, found.imageUrl),
  };
  await albums.doc(id).set({ ...album, fetchedAt: FieldValue.serverTimestamp() });
  return { album: { id, ...album } };
}

/** The bytes of a stored cover, or null. */
export async function readCover(id) {
  if (!uploadsBucket || !/^[a-f0-9]{20}$/.test(id)) return null;
  try {
    const [data] = await uploadsBucket.file(`covers/${id}.webp`).download();
    return data;
  } catch {
    return null;
  }
}

/** The fields of an album worth copying onto a shelf entry or a list. */
export const albumSummary = (album) => ({
  albumId: album.id,
  url: album.url,
  source: album.source,
  title: album.title,
  artist: album.artist,
  year: album.year,
  cover: Boolean(album.cover),
});
