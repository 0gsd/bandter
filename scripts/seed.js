// Fill the local emulators with made-up bands, entries, fans, claps and
// comments so there's something to look at. Run with `npm run seed` while
// `npm run dev` is running. Refuses to touch a real project.
//
// It also creates three sign-ins for local use (password: "bandter-dev"):
//   admin@example.test   site admin (see ADMIN_EMAILS in .env.dev)
//   band@example.test    admin of the seeded bands
//   fan@example.test     a superfan

import { auth, db } from '../src/firebase.js';
import { ensureUser } from '../src/data/users.js';
import * as bandsDb from '../src/data/bands.js';
import * as entriesDb from '../src/data/entries.js';
import { setClap } from '../src/data/claps.js';
import { crowdmates, billmates } from '../src/data/mates.js';
import { subscribe } from '../src/data/subscriptions.js';
import { addToShelf } from '../src/data/shelf.js';
import { albumSummary } from '../src/data/albums.js';
import { albumId } from '../src/lib/albums.js';
import { prepareFlier, storeFlier, fliersEnabled } from '../src/data/fliers.js';
import * as recordingsDb from '../src/data/recordings.js';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Seeding only runs against the emulators. Start `npm run dev` first.');
  process.exit(1);
}

export const DEV_PASSWORD = 'bandter-dev';

async function devUser(email) {
  let record;
  try {
    record = await auth.getUserByEmail(email);
  } catch {
    record = await auth.createUser({ email, emailVerified: true, password: DEV_PASSWORD });
  }
  const user = await ensureUser({ uid: record.uid, email });
  return { ...user, emailVerified: true };
}

const BANDS = [
  {
    name: 'The Monitor Wedges', slug: 'wedges', locality: 'Dayton, OH', formed: '1998', memberCount: 4,
    memberNames: ['Dot Matrix', 'Hank Reverb', 'Lou Cable', 'Pim'], websiteUrl: 'https://example.com/wedges',
    bandcampUrl: 'https://example.com/wedges-music',
  },
  { name: 'Soft Launch', slug: 'softlaunch', locality: 'Oakland, CA', formed: 'March 2003', memberCount: 3, memberNames: ['Ines', 'Joss', 'Mack'] },
  { name: 'Parking Lot Symphony', slug: 'pls', locality: 'Leeds, UK', formed: '2001' },
];

const ENTRIES = {
  wedges: [
    {
      showDate: '2005-06-11', title: 'The Rust Room', venue: 'The Rust Room', city: 'Columbus, OH',
      setlist: 'Feedback Is A Love Language\nDrop D For Dolores\nMy Other Van Is Also Broken\nSoundcheck (Reprise)\nEncore:\nEveryone Clap On One And Three',
      body: 'Hank opened with **"we are legally a band"** and it went downhill from there.\n\n> "This next one is about a parking ticket. Most of them are."\n\nLou broke a string during the quiet song, restrung it *during* the quiet song, and got the biggest applause of the night.',
    },
    {
      showDate: '2005-07-02', title: 'Basement show, somebody’s birthday', venue: 'Kyle’s basement', city: 'Dayton, OH',
      setlist: 'Happy Birthday (in 7/8)\nDrop D For Dolores\nThe Dryer Is Still Running',
      body: 'No stage, no monitors, one extension cord. Dot asked whose birthday it was and nobody knew.',
    },
    {
      showDate: '2006-01-20', title: 'Opening for nobody', venue: 'Ye Olde Listening Bar', city: 'Cincinnati, OH',
      setlist: '', body: 'Headliner cancelled. We played our set twice. The second time was better.\n\n- banter quality: 4/10\n- tuning breaks: 6\n- people who stayed: both of them',
    },
  ],
  softlaunch: [
    {
      showDate: '2004-10-31', title: 'Halloween covers set', venue: 'The Annex', city: 'Oakland, CA',
      setlist: 'Intro (Theremin)\nGhost Of A Chance\nMonster Mashed Potatoes\nEncore:\nGhost Of A Chance (again, by request)',
      body: 'We dressed as each other. Ines did Joss doing stage banter: "uh. thanks. this one’s new."',
    },
  ],
};

async function main() {
  const [admin, band, fan] = await Promise.all(
    ['admin@example.test', 'band@example.test', 'fan@example.test'].map(devUser),
  );
  const moreFans = await Promise.all(['fan2@example.test', 'fan3@example.test'].map(devUser));

  for (const details of BANDS) {
    if (await bandsDb.getBand(details.slug)) continue;
    const { id, error } = await bandsDb.submitRegistration(band, {
      bandcampUrl: '', websiteUrl: '', formed: '', locality: '', memberCount: null, memberNames: [], adminEmails: [], ...details,
    });
    if (error) throw new Error(error);
    await bandsDb.approveRegistration(id, { note: 'seeded' });

    for (const values of ENTRIES[details.slug] || []) {
      const entry = await entriesDb.createEntry(details.slug, band, values, { publish: true });
      for (const [i, f] of [fan, ...moreFans].entries()) {
        await setClap(entry, f, Math.max(1, 11 - i * 3 - (values.title.length % 3)));
      }
      await db.collection('comments').add({
        entryId: entriesDb.entryId(entry.band, entry.slug), band: entry.band, slug: entry.slug, entryTitle: entry.title,
        uid: fan.uid, fanName: fan.fanName, body: 'I was there. Can confirm the banter.', createdAt: new Date(),
      });
      await db.collection('entries').doc(entriesDb.entryId(entry.band, entry.slug)).update({ commentCount: 1 });
    }
  }

  // An edit, so there is version history to look at…
  const first = await entriesDb.getEntry('wedges', '2005-06-11-the-rust-room');
  if (first && first.version === 1) {
    await entriesDb.saveEntry('wedges', first.slug, band, { ...first, body: `${first.body}\n\n*Edit: Lou says it was two strings.*` }, 'publish');
  }
  // …a draft…
  if (!(await entriesDb.listDrafts('wedges')).length) {
    await entriesDb.createEntry('wedges', band, { showDate: '2006-03-03', title: 'Untitled gig', venue: '', city: '', setlist: '', body: 'todo: remember what we said' }, { publish: false });
  }
  // …and a request waiting for the admin.
  if (!(await bandsDb.listRegistrations('pending')).length) {
    await bandsDb.submitRegistration(fan, {
      name: 'Cowbell Tax', slug: 'cowbelltax', bandcampUrl: '', websiteUrl: 'https://example.com/cowbell', formed: '2005',
      locality: 'Reno, NV', memberCount: 2, memberNames: ['Bea', 'Gus'], adminEmails: ['gus@example.test'],
    });
  }

  // Crowdmates (fan ↔ fan): one accepted, one request waiting for fan@example.test…
  await crowdmates.request(fan.uid, moreFans[0].uid);
  await crowdmates.accept(moreFans[0].uid, fan.uid);
  // …from someone who has already been declined twice, so "TAFLOC?" shows up.
  for (let i = 0; i < 2; i += 1) {
    await crowdmates.request(moreFans[1].uid, fan.uid);
    await crowdmates.remove(fan.uid, moreFans[1].uid);
  }
  await crowdmates.request(moreFans[1].uid, fan.uid);
  // Billmates (band ↔ band): one accepted, one third-time request waiting for The Monitor Wedges.
  await billmates.request('wedges', 'softlaunch');
  await billmates.accept('softlaunch', 'wedges');
  for (let i = 0; i < 2; i += 1) {
    await billmates.request('pls', 'wedges');
    await billmates.remove('wedges', 'pls');
  }
  await billmates.request('pls', 'wedges');

  // A flier on the first entry (a made-up poster, drawn as SVG), so there's one to look at.
  if (fliersEnabled() && first && !first.flier) {
    const poster = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" font-family="Impact, sans-serif" text-anchor="middle">
      <rect width="600" height="900" fill="#ffe600"/><rect x="24" y="24" width="552" height="852" fill="none" stroke="#111" stroke-width="10"/>
      <text x="300" y="150" font-size="52" fill="#111">ONE NIGHT ONLY</text>
      <text x="300" y="330" font-size="120" fill="#e6007e">THE MONITOR</text>
      <text x="300" y="460" font-size="120" fill="#e6007e">WEDGES</text>
      <text x="300" y="600" font-size="54" fill="#111">THE RUST ROOM · COLUMBUS</text>
      <text x="300" y="690" font-size="70" fill="#111">JUNE 11 · DOORS 8</text>
      <text x="300" y="800" font-size="40" fill="#111">$5 · ALL AGES · BRING EARPLUGS</text>
    </svg>`;
    const prepared = await prepareFlier(new File([poster], 'rust-room.svg', { type: 'image/svg+xml' }));
    await entriesDb.setFlier('wedges', first.slug, await storeFlier('wedges', first.slug, prepared));
  }

  // A recording on the first entry, and a fan saying it's the wrong show, so
  // the player and a problem report are there to look at. (The video is the
  // first one ever put on YouTube; it is not, in fact, The Monitor Wedges.)
  if (first && !first.recording) {
    const recording = { provider: 'youtube', id: 'jNQXAC9IVRw', kind: 'video' };
    await entriesDb.setRecording('wedges', first.slug, recording);
    await recordingsDb.addReport({ ...first, recording }, fan, 'wrong', 'That is an elephant enclosure.');
  }

  // Subscriptions: fan@example.test follows two bands, so /me/feed has something in it.
  await subscribe(fan.uid, 'wedges');
  await subscribe(fan.uid, 'softlaunch');

  // Albums: made-up records on fan@example.test's self-shelf, and a posted top-10.
  // (Written straight in: seeding never fetches from Bandcamp or Subvert.)
  const record = (n, year) => {
    const url = `https://example.bandcamp.com/album/made-up-record-${n}`;
    return { id: albumId(url), url, source: 'bandcamp', title: `Made-Up Record No. ${n}`, artist: `The Example ${n}s`, year, cover: false };
  };
  const thisYear = new Date().getFullYear();
  const records = Array.from({ length: 12 }, (_, i) => record(i + 1, i < 10 ? thisYear : thisYear - 1 - (i % 2)));
  for (const album of records) await addToShelf(fan.uid, album);
  await db.collection('yearLists').doc(`${fan.uid}_${thisYear}`).set({
    uid: fan.uid, year: thisYear, ranked: true, posted: true, postedAt: new Date(), createdAt: new Date(),
    // Nine from this year and one older one, so the "but new to me" flag is on show.
    albums: [...records.slice(0, 9), records[10]].map(albumSummary),
  });

  console.log(`Seeded. Sign in as ${admin.email}, ${band.email} or ${fan.email} (password: ${DEV_PASSWORD}).`);
}

await main();
process.exit(0);
