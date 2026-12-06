// Custom banners for the top of a page. A band's is its "bandner"; a fan's is
// their "fandner". Same thing, two owners.
//
// Whatever is uploaded is cropped to the banner shape (lib/banner-image.js),
// which also makes a "glitched out" twin in the site's crunchy style. Both
// are kept, so the glitch can be switched on and off without uploading again:
//
//   banners/{kind}/{owner}/{id}/clean      kind = 'band' | 'fan'
//   banners/{kind}/{owner}/{id}/glitched   owner = band slug | user uid
//
// The glitched one is stored tiny (BANNER_SMALL) and always shown enlarged with
// crisp pixels, the same way the site's own textures are.
//
// The owner's document carries `banner: { id, glitch }`. A new upload gets a
// new id, so a banner's address never changes and can be cached for good.

import { randomBytes } from 'node:crypto';
import { db, uploadsBucket } from '../firebase.js';
import { makeBanner, BANNER_MAX_BYTES } from '../lib/banner-image.js';

/** What each kind of banner is called, because of course it is. */
export const BANNER_NAMES = { band: 'bandner', fan: 'fandner' };

const KINDS = { band: db.collection('bands'), fan: db.collection('users') };
const folder = (kind, owner, id) => `banners/${kind}/${owner}/${id}`;
const mimeOf = (data) => (data.subarray(0, 4).toString('latin1') === 'RIFF' ? 'image/webp' : 'image/png');

export const bannersEnabled = () => Boolean(uploadsBucket);

/** Web address of the banner image to show for an owner's `banner` record, or null. */
export function bannerUrl(kind, owner, banner) {
  return banner?.id ? `/uploads/banner/${kind}/${owner}/${banner.id}/${banner.glitch ? 'glitched' : 'clean'}` : null;
}

/**
 * Take an uploaded picture, make it a banner and put it up.
 * @param {'band'|'fan'} kind
 * @param {string} owner   band slug or user uid
 * @param {File} file
 * @param {boolean} glitch  show the glitched-out version
 * @param {object} [old]    the banner being replaced, to tidy away
 * @returns {Promise<string|null>} a message if the picture was no good
 */
export async function uploadBanner(kind, owner, file, glitch, old) {
  if (file.size > BANNER_MAX_BYTES) return 'That picture is over 15 MB. Try a smaller one.';
  const made = await makeBanner(Buffer.from(await file.arrayBuffer()));
  if (made.error) return made.error;

  const id = randomBytes(9).toString('base64url');
  const save = (name, data) =>
    uploadsBucket.file(`${folder(kind, owner, id)}/${name}`).save(data, { resumable: false, contentType: mimeOf(data) });
  await Promise.all([save('clean', made.clean), save('glitched', made.glitchedSmall)]);
  await KINDS[kind].doc(owner).update({ banner: { id, glitch: Boolean(glitch) } });
  await removeFiles(kind, owner, old);
  return null;
}

/** Switch the glitch on or off for the banner that's already there. */
export async function setBannerGlitch(kind, owner, banner, glitch) {
  if (banner?.id) await KINDS[kind].doc(owner).update({ banner: { id: banner.id, glitch: Boolean(glitch) } });
}

/** Take the banner down and go back to the default. */
export async function removeBanner(kind, owner, banner) {
  await KINDS[kind].doc(owner).update({ banner: null });
  await removeFiles(kind, owner, banner);
}

async function removeFiles(kind, owner, banner) {
  if (!banner?.id || !uploadsBucket) return;
  try {
    await uploadsBucket.deleteFiles({ prefix: `${folder(kind, owner, banner.id)}/` });
  } catch (err) {
    console.warn('could not delete banner files:', err.message);
  }
}

/** One of a banner's two files, or null. */
export async function readBanner(kind, owner, id, which) {
  if (!uploadsBucket || !KINDS[kind] || !['clean', 'glitched'].includes(which)) return null;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(owner) || !/^[A-Za-z0-9_-]{6,24}$/.test(id)) return null;
  try {
    const [data] = await uploadsBucket.file(`${folder(kind, owner, id)}/${which}`).download();
    return { data, contentType: mimeOf(data) };
  } catch {
    return null;
  }
}
