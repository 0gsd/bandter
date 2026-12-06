// Show fliers: one optional image or PDF per entry.
//
// Files live in a private Cloud Storage bucket and are only ever served by
// this server (see the /fliers/… route), so drafts stay private and we control
// the headers. Each upload gets a random id, so a file's address never changes
// and can be cached forever:
//
//   fliers/{band}/{entry}/{id}/original.{ext}   what "Download" hands out
//   fliers/{band}/{entry}/{id}/preview.webp     what the page shows (images only)
//
// The entry document carries a small `flier` record describing it.
//
// Safety notes:
// - The type is worked out from the file's contents, never from its name or
//   the browser's say-so.
// - Pages only ever show the re-encoded preview. That makes TIFF and SVG
//   viewable everywhere and means an SVG's scripts never run on our pages.
// - JPEG originals are re-saved without metadata: phone photos carry the
//   GPS position of wherever the flier was photographed.

import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { uploadsBucket as flierBucket } from '../firebase.js';

export const FLIER_MAX_BYTES = 15 * 1024 * 1024;
export const FLIER_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.avif,.tif,.tiff,.svg,.pdf';
export const FLIER_FORMATS = 'JPEG, PNG, GIF, WebP, AVIF, TIFF, SVG or PDF';

/** Longest side of the on-page preview, in pixels. */
const PREVIEW_MAX = 2000;

// Keep image work within a small server's memory: one at a time, nothing
// cached, and refuse absurdly large canvases (a poster scan is well under this).
sharp.concurrency(1);
sharp.cache(false);
const MAX_PIXELS = 80_000_000;

// What sharp calls a format → how we store and serve the original.
const IMAGE_TYPES = {
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  png: { ext: 'png', mime: 'image/png' },
  gif: { ext: 'gif', mime: 'image/gif' },
  webp: { ext: 'webp', mime: 'image/webp' },
  tiff: { ext: 'tiff', mime: 'image/tiff' },
  svg: { ext: 'svg', mime: 'image/svg+xml' },
  heif: { ext: 'avif', mime: 'image/avif' },
};

export const fliersEnabled = () => Boolean(flierBucket);

/**
 * Check an uploaded file and get it ready to store.
 * @param {File} file  from the editor form
 * @returns {Promise<{ error: string } | { kind: 'image'|'pdf', ext: string, mime: string,
 *   original: Buffer, preview: Buffer|null, width: number|null, height: number|null, name: string }>}
 */
export async function prepareFlier(file) {
  if (file.size > FLIER_MAX_BYTES) return { error: 'That file is over 15 MB. Try a smaller export.' };
  const input = Buffer.from(await file.arrayBuffer());
  const name = String(file.name || 'flier').slice(0, 120);

  if (input.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { kind: 'pdf', ext: 'pdf', mime: 'application/pdf', original: input, preview: null, width: null, height: null, name };
  }

  try {
    const meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
    const type = IMAGE_TYPES[meta.format];
    if (!type) throw new Error('unsupported');
    const moving = ['gif', 'webp'].includes(meta.format) && (meta.pages || 1) > 1;

    // The preview: any shape, fitted inside a square box, never enlarged.
    let pipeline = sharp(input, { animated: moving, density: meta.format === 'svg' ? 144 : undefined, limitInputPixels: MAX_PIXELS });
    if (!moving) pipeline = pipeline.rotate(); // honour the camera's orientation
    const preview = await pipeline
      .resize({ width: PREVIEW_MAX, height: PREVIEW_MAX, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true });

    const original = meta.format === 'jpeg'
      ? await sharp(input, { limitInputPixels: MAX_PIXELS }).rotate().keepIccProfile().jpeg({ quality: 95 }).toBuffer() // drops EXIF (location)
      : input;

    return {
      kind: 'image',
      ...type,
      original,
      preview: preview.data,
      width: preview.info.width,
      height: preview.info.pageHeight || preview.info.height,
      name,
    };
  } catch {
    return { error: `That doesn’t look like a flier we can show. Use ${FLIER_FORMATS}.` };
  }
}

const folder = (band, slug, id) => `fliers/${band}/${slug}/${id}`;

/**
 * Upload a prepared flier. Returns the record to keep on the entry.
 * @returns {Promise<{ id: string, kind: string, ext: string, mime: string, bytes: number,
 *   width: number|null, height: number|null, name: string }>}
 */
export async function storeFlier(band, slug, prepared) {
  const id = randomBytes(9).toString('base64url');
  const base = folder(band, slug, id);
  const save = (path, data, contentType) =>
    flierBucket.file(path).save(data, { resumable: false, contentType, metadata: { cacheControl: 'private, max-age=0' } });
  await Promise.all([
    save(`${base}/original.${prepared.ext}`, prepared.original, prepared.mime),
    prepared.preview ? save(`${base}/preview.webp`, prepared.preview, 'image/webp') : null,
  ]);
  return {
    id,
    kind: prepared.kind,
    ext: prepared.ext,
    mime: prepared.mime,
    bytes: prepared.original.length,
    width: prepared.width,
    height: prepared.height,
    name: prepared.name,
  };
}

/** Remove a flier's files. Never throws: a leftover file is not worth failing a save over. */
export async function deleteFlier(band, slug, flier) {
  if (!flier?.id || !flierBucket) return;
  try {
    await flierBucket.deleteFiles({ prefix: `${folder(band, slug, flier.id)}/` });
  } catch (err) {
    console.warn('could not delete flier files:', err.message);
  }
}

/**
 * Fetch one of a flier's two files.
 * @param {'preview'|'original'} which
 * @returns {Promise<{ data: Buffer, contentType: string } | null>}
 */
export async function readFlier(band, slug, flier, which) {
  if (!flier?.id || !flierBucket) return null;
  if (which === 'preview' && flier.kind !== 'image') return null;
  const path = which === 'preview'
    ? `${folder(band, slug, flier.id)}/preview.webp`
    : `${folder(band, slug, flier.id)}/original.${flier.ext}`;
  try {
    const [data] = await flierBucket.file(path).download();
    return { data, contentType: which === 'preview' ? 'image/webp' : flier.mime };
  } catch {
    return null;
  }
}

/** Web addresses of a flier's files, relative to the main site. */
export function flierUrls(band, slug, flier) {
  if (!flier?.id) return null;
  const base = `/fliers/${band}/${slug}/${flier.id}`;
  return {
    preview: flier.kind === 'image' ? `${base}/preview.webp` : null,
    original: `${base}/original.${flier.ext}`,
    download: `${base}/original.${flier.ext}?download=1`,
  };
}
