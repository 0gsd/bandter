// Albums on Bandcamp and Subvert: recognising a link, and reading an album's
// details out of its page. Pure functions; the fetching is in data/albums.js.
//
// Both sites are where independent music is sold directly, and both describe
// each release in the page itself (schema.org JSON-LD, Open Graph tags), which
// is what lets us confirm an album's release year rather than take it on trust.

import { createHash } from 'node:crypto';

export const SOURCES = { bandcamp: 'Bandcamp', subvert: 'Subvert' };

const isHost = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** Which site a URL belongs to: 'bandcamp' | 'subvert' | null. */
export function musicSource(url) {
  try {
    const { protocol, hostname } = new URL(url);
    if (!['http:', 'https:'].includes(protocol)) return null;
    if (isHost(hostname, 'bandcamp.com')) return 'bandcamp';
    if (isHost(hostname, 'subvert.fm')) return 'subvert';
    return null;
  } catch {
    return null;
  }
}

/** "Bandcamp", "Subvert", or a fallback for any other link in that slot. */
export const musicSourceName = (url) => SOURCES[musicSource(url)] || 'Music';

/**
 * Check a pasted album link and tidy it into the one address we store.
 * @returns {{ url: string, source: 'bandcamp' | 'subvert' } | { error: string }}
 */
export function parseAlbumUrl(input) {
  let text = String(input || '').trim();
  if (!text) return { error: 'Paste the album’s Bandcamp or Subvert link.' };
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    return { error: 'That doesn’t look like a web address.' };
  }
  const source = musicSource(url.href);
  if (!source) return { error: 'Albums have to be on Bandcamp or Subvert, so we can check the release year.' };

  const path = url.pathname.replace(/\/+$/, '');
  if (source === 'bandcamp' && !/^\/album\/[^/]+$/.test(path)) {
    return { error: 'Use the album’s own page: yourband.bandcamp.com/album/its-name.' };
  }
  if (source === 'subvert' && !path) return { error: 'Use the album’s own page on Subvert, not the front page.' };

  // One spelling per album: https, lower-case host, no query string or fragment.
  return { url: `https://${url.hostname.toLowerCase()}${path}`, source };
}

/** A short stable id for an album address (document ids, cover file names). */
export const albumId = (url) => createHash('sha1').update(url).digest('hex').slice(0, 20);

/* ---------- reading an album page ---------- */

const decode = (s) =>
  String(s)
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

function meta(html, key) {
  const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, 'i'))?.[0]
    || html.match(new RegExp(`<meta[^>]+content=["'][^"']*["'][^>]+(?:property|name)=["']${key}["'][^>]*>`, 'i'))?.[0];
  const content = tag?.match(/content=["']([^"']*)["']/i)?.[1];
  return content ? decode(content).trim() : '';
}

/** Every JSON-LD object on the page, including ones nested in an @graph. */
function jsonLd(html) {
  const found = [];
  for (const match of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(match[1]);
      for (const item of [].concat(data)) found.push(item, ...[].concat(item?.['@graph'] || []));
    } catch {
      // Not valid JSON: ignore that block.
    }
  }
  return found.filter((item) => item && typeof item === 'object');
}

const isType = (item, type) => [].concat(item['@type'] || []).includes(type);
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const nameOf = (value) => text(value) || text(value?.name) || text([].concat(value || [])[0]?.name);
const imageOf = (value) => {
  const first = [].concat(value || [])[0];
  return text(first) || text(first?.url) || text(first?.contentUrl);
};

/** "02 Nov 2011 00:00:00 GMT" or "2011-11-02" → "2011-11-02", or '' if it isn't a date. */
function isoDate(value) {
  const raw = text(value);
  if (!raw) return '';
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00Z` : raw);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/**
 * Pull an album's details out of its page.
 * @param {string} html
 * @returns {{ title: string, artist: string, releaseDate: string, year: number, imageUrl: string } | { error: string }}
 */
export function extractAlbum(html) {
  // A bot check or error page instead of the album.
  if (/<title>[^<]*(security checkpoint|just a moment|attention required|access denied)/i.test(html)) {
    return { error: 'blocked' };
  }

  const album = jsonLd(html).find((item) => isType(item, 'MusicAlbum') || isType(item, 'MusicRelease'));
  const ogTitle = meta(html, 'og:title'); // Bandcamp: "Title, by Artist"
  const [ogName, ogArtist] = ogTitle.includes(', by ') ? ogTitle.split(/, by (?!.*, by )/) : [ogTitle, ''];

  const title = (album && nameOf(album.name)) || ogName;
  const artist = (album && nameOf(album.byArtist)) || ogArtist || meta(html, 'og:site_name');
  const releaseDate = isoDate(album?.datePublished) || isoDate(meta(html, 'music:release_date'));
  const imageUrl = (album && imageOf(album.image)) || meta(html, 'og:image');

  if (!title) return { error: 'notalbum' };
  if (!releaseDate) return { error: 'nodate' };
  return {
    title: title.slice(0, 200),
    artist: artist.slice(0, 200),
    releaseDate,
    year: Number(releaseDate.slice(0, 4)),
    imageUrl,
  };
}

/** Is this an https address on the open internet (not an IP, localhost or an internal name)? */
export function isPublicHttpsUrl(value) {
  try {
    const { protocol, hostname } = new URL(value);
    if (protocol !== 'https:') return false;
    if (/^[\d.]+$/.test(hostname) || hostname.includes(':') || !hostname.includes('.')) return false;
    return !/(^|\.)(localhost|local|internal|lan|home|corp|test|invalid|example)$/i.test(hostname);
  } catch {
    return false;
  }
}
