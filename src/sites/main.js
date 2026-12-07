// bandter.org — the front page, every band's blog, fan profiles, and the
// forms bands use to register and write.

import { requireUser, blockedAs } from '../auth.js';
import * as bandsDb from '../data/bands.js';
import * as entriesDb from '../data/entries.js';
import * as clapsDb from '../data/claps.js';
import * as commentsDb from '../data/comments.js';
import * as usersDb from '../data/users.js';
import * as subsDb from '../data/subscriptions.js';
import * as fliersDb from '../data/fliers.js';
import { lookupAlbum, readCover } from '../data/albums.js';
import * as shelfDb from '../data/shelf.js';
import * as listsDb from '../data/year-lists.js';
import * as bannersDb from '../data/banners.js';
import { renderSetlistSquare } from '../lib/setlist-square.js';
import { parseSetlist } from '../lib/markdown.js';
import { hueOf } from '../views/common.js';
import { crowdmates, billmates, suggesters, applyMateAction, DECLINES_BEFORE_TAFLOC } from '../data/mates.js';
import * as suggestionsDb from '../data/suggestions.js';
import * as recordingsDb from '../data/recordings.js';
import { recordingKey } from '../lib/recordings.js';
import { cached } from '../lib/cache.js';
import { defaultShortlink } from '../lib/slug.js';
import { renderBanter } from '../lib/markdown.js';
import { diffVersions } from '../lib/history.js';
import {
  cleanBandDetails, cleanRegistration, cleanEntry, cleanComment, cleanSuggestion, cleanRecordingReport, cleanClaps, cleanString,
  hasErrors,
} from '../lib/validate.js';
import { errorPage } from '../views/common.js';
import * as views from '../views/main.js';
import { crowdmatesPage, billmatesPage, taflocPage, suggestionsPage } from '../views/mates.js';
import { topListPage, myTopPage } from '../views/albums.js';
import { bandFeed } from '../views/feed.js';

const BAND = ':band{[a-z][a-z0-9-]*}';
const ENTRY = ':entry{[0-9]{4}-[0-9]{2}-[0-9]{2}[a-z0-9-]*}';

export default function mainRoutes(app) {
  /* ---------- front page and directory ---------- */

  app.get('/', async (c) => {
    // Everything the front page shows, gathered once and kept for half a minute.
    const data = await cached('home:data', 30_000, async () => {
      const [bands, latest, best] = await Promise.all([
        bandsDb.listApprovedBands(),
        entriesDb.recentEntries(60),
        entriesDb.bestOf(),
      ]);
      // The newest couple of entries per band, for the leaves of the tree.
      const leaves = new Map();
      for (const entry of [...latest].sort((a, b) => b.showDate.localeCompare(a.showDate))) {
        const list = leaves.get(entry.band) || [];
        if (list.length < 2) leaves.set(entry.band, [...list, entry]);
      }
      return {
        bands,
        recent: latest.slice(0, 10),
        leaves,
        best: best.entries.slice(0, 3),
        topBands: [...bands].sort((a, b) => (b.clapTotal || 0) - (a.clapTotal || 0)).slice(0, 8),
        stats: {
          bands: bands.length,
          entries: bands.reduce((sum, b) => sum + (b.entryCount || 0), 0),
          claps: bands.reduce((sum, b) => sum + (b.clapTotal || 0), 0),
        },
      };
    });
    const user = c.get('user');
    const yours = user ? await feedFor(c, 5) : null;
    return c.html(views.homePage(c, { ...data, yours }));
  });

  // "Next blog »" — hop to a random band, like the old blog navbars did.
  app.get('/next', async (c) => {
    const bands = await bandsDb.listApprovedBands();
    if (!bands.length) return c.redirect('/bands');
    return c.redirect(`/${bands[Math.floor(Math.random() * bands.length)].slug}/`);
  });

  app.get('/bands', async (c) => c.html(views.bandsPage(c, { bands: await bandsDb.listApprovedBands() })));

  /* ---------- registering a band ---------- */

  app.get('/register', (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    return c.html(views.registerPage(c, { values: {}, errors: {} }));
  });

  app.post('/register', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const form = await c.req.parseBody();
    const { values, errors } = cleanRegistration(form);
    if (!user.emailVerified) errors.form = 'Your Google account’s e-mail isn’t verified, so we can’t tie a band to it.';
    if (!hasErrors(errors)) {
      const result = await bandsDb.submitRegistration(user, values);
      if (!result.error) return c.redirect('/me?registered=1');
      errors[result.field || 'form'] = result.error;
    }
    return c.html(views.registerPage(c, { values: form, errors }), 400);
  });

  /* ---------- the signed-in fan's own page ---------- */

  const fanStatsFor = async (uid) => {
    const [clapStats, commentCount] = await Promise.all([clapsDb.clapStats(uid), commentsDb.commentCountByUser(uid)]);
    return { ...clapStats, commentCount };
  };

  const mePage = async (c, user, extra = {}, status = 200) => {
    const [bands, registrations, fanStats, mates, subscribed, me] = await Promise.all([
      bandsDb.bandsForUser(user),
      bandsDb.registrationsForUser(user.uid),
      fanStatsFor(user.uid),
      crowdmates.list(user.uid),
      subsDb.subscribedBands(user.uid),
      usersDb.getUser(user.uid),
    ]);
    const mateCounts = { mates: mates.mates.length, incoming: mates.incoming.length };
    return c.html(views.mePage(c, { bands, registrations, fanStats, mateCounts, subscribedCount: subscribed.length, banner: me?.banner, justRegistered: c.req.query('registered') === '1', ...extra }), status);
  };

  app.get('/me', (c) => {
    const user = requireUser(c);
    return user instanceof Response ? user : mePage(c, user);
  });

  app.post('/me/fan-name', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const fanName = cleanString((await c.req.parseBody()).fanName, 40).toLowerCase();
    const problem = await usersDb.renameFan(user.uid, fanName);
    if (problem) return mePage(c, user, { fanNameError: problem, fanNameTried: fanName }, 400);
    return c.redirect('/me');
  });

  /* ---------- subscriptions: a fan follows bands and reads them in one feed ---------- */

  /**
   * The signed-in fan's subscribed bands and their newest entries.
   * Leaves out suspended bands, and bands that have TAFLOC'd a band this fan runs.
   */
  async function feedFor(c, limit) {
    const user = c.get('user');
    const [slugs, approved, mine] = await Promise.all([
      subsDb.subscribedBands(user.uid),
      bandsDb.listApprovedBands(),
      bandSlugsOf(user.uid, user),
    ]);
    const hidden = new Set([
      ...(await Promise.all(mine.map((slug) => billmates.blockersOf(slug)))).flat(),
      ...(await suggesters.blockersOf(user.uid)),
    ]);
    const bySlug = new Map(approved.map((b) => [b.slug, b]));
    const bands = slugs.map((slug) => bySlug.get(slug)).filter((b) => b && !hidden.has(b.slug));
    const entries = bands.length ? await entriesDb.entriesFromBands(bands.map((b) => b.slug), limit) : [];
    return { bands, entries };
  }

  app.get('/me/feed', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    return c.html(views.feedPage(c, await feedFor(c, 40)));
  });

  /* ---------- fan profiles ---------- */

  /**
   * The fan a URL names, or a 404 Response: when there is no such fan, and also
   * when that fan has TAFLOC'd the viewer (to whom they no longer exist). The
   * viewer is whoever is signed in or, signed out, whoever this browser last was.
   */
  async function loadFan(c, lookup = usersDb.getUserByFanName(c.req.param('name'))) {
    const fan = await lookup;
    const viewer = blockedAs(c);
    const hidden = fan && viewer && !c.get('user')?.isAdmin && (await crowdmates.hasTaflocd(fan.uid, viewer));
    return fan && !hidden ? fan : c.html(errorPage(c, { status: 404 }), 404);
  }

  app.get('/fan/:name', async (c) => {
    const fan = await loadFan(c);
    return fan instanceof Response ? fan : fanProfile(c, fan);
  });

  /** Render a fan's profile. `extra` carries form errors when re-showing it after a failed add. */
  async function fanProfile(c, fan, extra = {}, status = 200) {
    const user = c.get('user');
    const isOther = Boolean(user) && user.uid !== fan.uid;
    const [claps, comments, fanStats, bands, theirs, mine, hiddenFromMe, shelf, topLists] = await Promise.all([
      clapsDb.clapsByUser(fan.uid),
      commentsDb.commentsByUser(fan.uid),
      fanStatsFor(fan.uid),
      bandsDb.listApprovedBands(),
      crowdmates.list(fan.uid),
      isOther ? crowdmates.list(user.uid) : null,
      blockedAs(c) && blockedAs(c) !== fan.uid && !user?.isAdmin ? crowdmates.blockersOf(blockedAs(c)) : [],
      shelfDb.shelfOf(fan.uid),
      listsDb.listsOf(fan.uid),
    ]);
    const bandNames = new Map(bands.map((b) => [b.slug, b.name]));

    // How the viewer and this fan stand, and whether they share a crowdmate.
    let relationship = 'none';
    let sharesAMate = false;
    let canTafloc = false;
    if (mine) {
      if (mine.mates.includes(fan.uid)) relationship = 'mates';
      else if (mine.outgoing.includes(fan.uid)) relationship = 'outgoing';
      else if (mine.incoming.includes(fan.uid)) relationship = 'incoming';
      sharesAMate = mine.mates.some((uid) => theirs.mates.includes(uid));
      canTafloc = relationship === 'incoming' && (await crowdmates.canTafloc(user.uid, fan.uid));
    }
    const shownMates = theirs.mates.filter((uid) => !hiddenFromMe.includes(uid));
    const mates = await usersDb.getUsers(shownMates.slice(0, 200));
    return c.html(
      views.fanPage(c, {
        fan, claps, comments, fanStats, bandNames, mates, mateTotal: shownMates.length, relationship, sharesAMate, canTafloc,
        shelf, topLists, openYear: listsDb.openYear(), ...extra,
      }),
      status,
    );
  }

  /* ---------- albums: the self-shelf and year-end lists ---------- */

  // Cover art we copied when an album was first looked up.
  app.get('/covers/:file{[a-f0-9]{20}\\.webp}', async (c) => {
    const data = await readCover(c.req.param('file').slice(0, 20));
    if (!data) return c.notFound();
    c.header('Content-Type', 'image/webp');
    c.header('Cache-Control', 'public, max-age=31536000, immutable');
    return c.body(data);
  });

  // Add an album to your own shelf (by Bandcamp/Subvert link), or take one off.
  app.post('/me/shelf', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const form = await c.req.parseBody();
    const mine = `/fan/${user.fanName}`;
    if (form.action === 'remove') {
      await shelfDb.removeFromShelf(user.uid, cleanString(form.albumId, 40));
      return c.redirect(`${mine}#shelf`);
    }
    const tried = cleanString(form.url, 300);
    const found = await lookupAlbum(tried, user.uid);
    const problem = found.error || (await shelfDb.addToShelf(user.uid, found.album));
    if (problem) return fanProfile(c, await usersDb.getUser(user.uid), { shelfError: problem, shelfTried: tried }, 400);
    return c.redirect(`${mine}#shelf-${found.album.year}`);
  });

  /** The signed-in fan's year-end lists page. */
  async function myTop(c, user, extra = {}, status = 200) {
    const openYear = listsDb.openYear();
    const all = await listsDb.listsOf(user.uid);
    return c.html(
      myTopPage(c, {
        openYear,
        list: all.find((l) => l.year === openYear) || null,
        past: all.filter((l) => l.year !== openYear),
        newToMe: c.req.query('newtome') || '',
        ...extra,
      }),
      status,
    );
  }

  app.get('/me/top', (c) => {
    const user = requireUser(c);
    return user instanceof Response ? user : myTop(c, user);
  });

  // Everything you can do to a year's list. All but "delete" only work in that December.
  app.post('/me/top/:year{[0-9]{4}}', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const year = Number(c.req.param('year'));
    const form = await c.req.parseBody();
    const id = cleanString(form.albumId, 40);
    let problem = null;
    let tried = '';
    switch (form.action) {
      case 'start':
        problem = await listsDb.startList(user.uid, year, form.ranked !== '0');
        break;
      case 'ranked':
        problem = await listsDb.setRanked(user.uid, year, form.ranked !== '0');
        break;
      case 'add': {
        tried = cleanString(form.url, 300);
        // Don't spend a lookup on a list that can't take it.
        if (!listsDb.isOpen(year)) { problem = `The ${year} list is locked.`; break; }
        const found = await lookupAlbum(tried, user.uid);
        problem = found.error || (await listsDb.addAlbum(user.uid, year, found.album));
        // Allowed, but out of the ordinary: point it out once it's on the list.
        if (!problem && found.album.year !== year) return c.redirect(`/me/top?newtome=${found.album.id}#list`);
        break;
      }
      case 'remove':
        problem = await listsDb.removeAlbum(user.uid, year, id);
        break;
      case 'up':
      case 'down':
        problem = await listsDb.moveAlbum(user.uid, year, id, form.action === 'up' ? -1 : 1);
        break;
      case 'post':
        problem = await listsDb.postList(user.uid, year);
        break;
      case 'delete':
        await listsDb.deleteList(user.uid, year);
        break;
      default:
        problem = 'Unknown action.';
    }
    if (problem) return myTop(c, user, { error: problem, tried: form.action === 'add' ? tried : '' }, 400);
    return c.redirect('/me/top#list');
  });

  // A fan's list for one year. Public once posted; before that only they can see it.
  app.get('/fan/:name/top/:year{[0-9]{4}}', async (c) => {
    const fan = await loadFan(c);
    if (fan instanceof Response) return fan;
    const year = Number(c.req.param('year'));
    const list = await listsDb.getList(fan.uid, year);
    const isSelf = c.get('user')?.uid === fan.uid;
    if (!list || (!list.posted && !isSelf)) return c.html(errorPage(c, { status: 404 }), 404);
    return c.html(topListPage(c, { fan, list, isSelf, open: listsDb.isOpen(year) }));
  });

  /* ---------- crowdmates: fan ↔ fan ---------- */

  // Ask, accept, decline, cancel, remove, TAFLOC or un-TAFLOC. Always acts as the signed-in fan.
  app.post('/fan/:name/crowdmates', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const fan = await loadFan(c);
    if (fan instanceof Response) return fan;
    const form = await c.req.parseBody();
    const problem = await applyMateAction(crowdmates, form.action, user.uid, fan.uid);
    if (problem) return c.redirect(`/me/crowdmates?oops=${problem}`);
    const toList = form.back === '/me/crowdmates' || ['tafloc', 'untafloc'].includes(form.action);
    return c.redirect(toList ? '/me/crowdmates' : `/fan/${fan.fanName}`);
  });

  // "TAFLOC?" leads here first: say what it means and ask if they're sure.
  app.get('/fan/:name/tafloc', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const fan = await loadFan(c);
    if (fan instanceof Response) return fan;
    if (!(await crowdmates.canTafloc(user.uid, fan.uid))) return c.redirect('/me/crowdmates?oops=early');
    return c.html(taflocPage(c, {
      kind: 'crowdmate',
      name: fan.fanName,
      action: `/fan/${fan.fanName}/crowdmates`,
      cancel: '/me/crowdmates',
    }));
  });

  app.get('/me/crowdmates', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const [lists, taflocdUids] = await Promise.all([crowdmates.list(user.uid), crowdmates.taflocdBy(user.uid)]);
    const [mates, incoming, outgoing, taflocd, declines, bands] = await Promise.all([
      usersDb.getUsers(lists.mates),
      usersDb.getUsers(lists.incoming),
      usersDb.getUsers(lists.outgoing),
      usersDb.getUsers(taflocdUids),
      crowdmates.declineCounts(user.uid, lists.incoming),
      bandsDb.listApprovedBands(),
    ]);
    const bandNames = new Map(bands.map((b) => [b.slug, b.name]));
    // Fans asking for a third time, after two declines, can be TAFLOC'd.
    const taflocable = new Set(incoming.filter((f) => declines.get(f.uid) >= DECLINES_BEFORE_TAFLOC).map((f) => f.fanName));

    // The feed: what crowdmates clapped for and commented on, newest first.
    const fanNames = new Map(mates.map((m) => [m.uid, m.fanName]));
    const uids = [...fanNames.keys()];
    const [claps, comments] = uids.length
      ? await Promise.all([clapsDb.clapsByUsers(uids), commentsDb.commentsByUsers(uids)])
      : [[], []];
    const feed = [
      ...claps.map((clap) => ({ kind: 'clap', at: clap.updatedAt, ...clap })),
      ...comments.map((comment) => ({ kind: 'comment', at: comment.createdAt, ...comment })),
    ]
      .filter((item) => bandNames.has(item.band)) // nothing from suspended bands
      .map((item) => ({ ...item, fanName: fanNames.get(item.uid) }))
      .sort((a, b) => (b.at?.toMillis() ?? 0) - (a.at?.toMillis() ?? 0))
      .slice(0, 50);

    return c.html(crowdmatesPage(c, {
      mates, incoming, outgoing, taflocd, taflocable, feed, bandNames, error: c.req.query('oops') || '',
    }));
  });

  /** Comments link to their author by uid, so links survive a fan-name change. */
  app.get('/fan-id/:uid', async (c) => {
    const fan = await loadFan(c, usersDb.getUser(c.req.param('uid')));
    return fan instanceof Response ? fan : c.redirect(`/fan/${fan.fanName}`);
  });

  /* ---------- small JSON helpers for the editor ---------- */

  // Live preview for the editor: Markdown in (plain text body), safe HTML out.
  app.post('/api/preview', async (c) => {
    if (!c.get('user')) return c.text('Sign in first.', 401);
    return c.html(renderBanter(cleanString(await c.req.text(), 50000)));
  });

  /* ---------- deleting a comment (author, band admin or site admin) ---------- */

  app.post('/comments/:id/delete', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const comment = await commentsDb.getComment(c.req.param('id'));
    if (!comment) return c.html(errorPage(c, { status: 404 }), 404);
    const band = await bandsDb.getBand(comment.band);
    if (comment.uid !== user.uid && !bandsDb.canEditBand(user, band)) {
      return c.html(errorPage(c, { status: 403 }), 403);
    }
    await commentsDb.deleteComment(comment.id);
    return c.redirect(`/${comment.band}/${comment.slug}#comments`);
  });

  /* ---------- a band's blog ---------- */

  /**
   * Load the band named in the URL. Returns { band, canEdit } or a Response
   * (not found / pending / suspended).
   */
  async function loadBand(c, { mustEdit = false } = {}) {
    const slug = c.req.param('band');
    const user = c.get('user');
    const band = await bandsDb.getBand(slug);
    if (!band) {
      const pending = await bandsDb.slugIsPending(slug);
      return c.html(errorPage(c, { status: 404, kind: pending ? 'pending' : undefined, slug }), 404);
    }
    const canEdit = bandsDb.canEditBand(user, band);
    if (band.status !== 'approved' && !user?.isAdmin) {
      return c.html(errorPage(c, { status: 410, kind: 'suspended', slug }), 410);
    }
    if (mustEdit && !canEdit) {
      return user ? c.html(errorPage(c, { status: 403 }), 403) : requireUser(c);
    }
    // TAFLOC: if this band has turned away the viewer (as a fan whose suggestions
    // it kept declining) or a band the viewer runs, the viewer
    // doesn't get to see it (blog, entries, history, feed): signed in, or signed
    // out on a browser they have signed in on.
    const viewer = blockedAs(c);
    if (viewer && !canEdit && !user?.isAdmin) {
      const mine = await bandSlugsOf(viewer, user);
      const turnedAway = (await suggesters.hasTaflocd(band.slug, viewer))
        || (mine.length > 0 && (await billmates.hasTaflocdAny(band.slug, mine)));
      if (turnedAway) return c.html(errorPage(c, { status: 404 }), 404);
    }
    return { band, canEdit };
  }

  /**
   * Slugs of the bands a fan runs. Asked on every band page, so kept for a minute.
   * `user` is the signed-in user if that's who it is; for a signed-out visitor
   * we only have the remembered uid and look the fan up.
   */
  const bandSlugsOf = (uid, user) =>
    cached(`bands:mine:${uid}`, 60_000, async () => {
      const who = user || (await usersDb.getUser(uid).then((u) => u && { email: u.email, emailVerified: true }));
      return who ? (await bandsDb.bandsForUser(who)).map((b) => b.slug) : [];
    });

  /** Load band + entry. Drafts are only visible to people who can edit the band. */
  async function loadEntry(c, opts) {
    const loaded = await loadBand(c, opts);
    if (loaded instanceof Response) return loaded;
    const entry = await entriesDb.getEntry(loaded.band.slug, c.req.param('entry'));
    if (!entry || (entry.status !== 'published' && !loaded.canEdit)) {
      return c.html(errorPage(c, { status: 404 }), 404);
    }
    return { ...loaded, entry };
  }

  app.get(`/${BAND}`, (c) => c.redirect(`/${c.req.param('band')}/`, 301));

  app.get(`/${BAND}/`, async (c) => {
    const loaded = await loadBand(c);
    if (loaded instanceof Response) return loaded;
    const { band, canEdit } = loaded;
    const page = Math.max(1, Math.min(500, Number.parseInt(c.req.query('page') || '1', 10) || 1));
    const year = /^\d{4}$/.test(c.req.query('year') || '') ? c.req.query('year') : null;
    const user = c.get('user');
    const [{ entries, hasMore }, years, mates, approved, myBands, subscribed] = await Promise.all([
      entriesDb.listPublished(band.slug, { page, year }),
      entriesDb.archiveYears(band.slug),
      billmates.list(band.slug),
      bandsDb.listApprovedBands(),
      user ? bandsDb.bandsForUser(user) : [],
      user ? subsDb.isSubscribed(user.uid, band.slug) : false,
    ]);
    const bySlug = new Map(approved.map((b) => [b.slug, b]));
    const billmateBands = mates.mates.map((slug) => bySlug.get(slug)).filter(Boolean);

    // Someone who runs a different band can offer to be billmates, as that band.
    const offers = await Promise.all(
      myBands
        .filter((mine) => mine.slug !== band.slug && mine.status === 'approved')
        .map(async (mine) => ({ myBand: mine, relationship: await billmates.relationship(mine.slug, band.slug) })),
    );
    return c.html(views.bandPage(c, { band, entries, years, page, year, hasMore, canEdit, billmateBands, offers, subscribed }));
  });

  app.get(`/${BAND}/feed.xml`, async (c) => {
    const loaded = await loadBand(c);
    if (loaded instanceof Response) return loaded;
    const { entries } = await entriesDb.listPublished(loaded.band.slug, {});
    return c.body(bandFeed(loaded.band, entries), 200, { 'Content-Type': 'application/atom+xml; charset=utf-8' });
  });

  // Subscribe to (or unsubscribe from) a band, as the signed-in fan.
  app.post(`/${BAND}/subscribe`, async (c) => {
    const loaded = await loadBand(c);
    if (loaded instanceof Response) return loaded;
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const { band } = loaded;
    const form = await c.req.parseBody();
    if (form.action === 'unsubscribe') await subsDb.unsubscribe(user.uid, band.slug);
    else await subsDb.subscribe(user.uid, band.slug);
    return c.redirect(form.back === '/me/feed' ? '/me/feed' : `/${band.slug}/`);
  });

  /* ---------- billmates: band ↔ band, managed by band admins ---------- */

  app.get(`/${BAND}/billmates`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const [lists, approved, taflocdSlugs, hiddenFromUs] = await Promise.all([
      billmates.list(band.slug),
      bandsDb.listApprovedBands(),
      billmates.taflocdBy(band.slug),
      billmates.blockersOf(band.slug),
    ]);
    const declines = await billmates.declineCounts(band.slug, lists.incoming);
    const [billInvites, billsOn] = await Promise.all([entriesDb.billInvitesFor(band.slug), entriesDb.billsWith(band.slug)]);
    const bySlug = new Map(approved.map((b) => [b.slug, b]));
    const toBands = (slugs) => slugs.map((slug) => bySlug.get(slug)).filter(Boolean);
    // Not askable: ourselves, anyone already on a list, anyone we TAFLOC'd, anyone who TAFLOC'd us.
    const taken = new Set([band.slug, ...lists.mates, ...lists.incoming, ...lists.outgoing, ...taflocdSlugs, ...hiddenFromUs]);
    return c.html(billmatesPage(c, {
      band,
      mates: toBands(lists.mates),
      incoming: toBands(lists.incoming),
      outgoing: toBands(lists.outgoing),
      taflocd: toBands(taflocdSlugs),
      taflocable: new Set(lists.incoming.filter((slug) => declines.get(slug) >= DECLINES_BEFORE_TAFLOC)),
      candidates: approved.filter((b) => !taken.has(b.slug)),
      // Shows other bands have put this band on (only from bands that are live).
      billInvites: billInvites.filter((e) => bySlug.has(e.band)),
      billsOn: billsOn.filter((e) => bySlug.has(e.band)),
      bandNames: new Map(approved.map((b) => [b.slug, b.name])),
      error: c.req.query('oops') || '',
    }));
  });

  // "TAFLOC?" leads here first: say what it means and ask if they're sure.
  app.get(`/${BAND}/billmates/tafloc`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const manage = `/${band.slug}/billmates`;
    const other = await bandsDb.getBand(cleanString(c.req.query('other'), 40));
    if (!other || !(await billmates.canTafloc(band.slug, other.slug))) return c.redirect(`${manage}?oops=early`);
    return c.html(taflocPage(c, {
      kind: 'billmate',
      name: other.name,
      action: manage,
      fields: { other: other.slug },
      cancel: manage,
      band,
    }));
  });

  // Ask, accept, decline, cancel, remove, TAFLOC or un-TAFLOC. Always acts as the band in the URL,
  // so only that band's admins get this far.
  app.post(`/${BAND}/billmates`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const form = await c.req.parseBody();
    const other = await bandsDb.getBand(cleanString(form.other, 40));
    const manage = `/${band.slug}/billmates`;
    if (!other || other.status !== 'approved') return c.redirect(`${manage}?oops=unknown`);
    const problem = await applyMateAction(billmates, form.action, band.slug, other.slug);
    // A band that TAFLOC'd us looks exactly like a band that doesn't exist.
    if (problem) return c.redirect(`${manage}?oops=${problem === 'gone' ? 'unknown' : problem}`);
    // "back" may only be the other band's blog (the offer box lives there).
    return c.redirect(form.back === `/${other.slug}/` ? form.back : manage);
  });

  /* ---------- band admins: settings, drafts, writing ---------- */

  app.get(`/${BAND}/settings`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    return c.html(views.bandSettingsPage(c, { band: loaded.band, values: null, errors: {}, saved: c.req.query('saved') === '1' }));
  });

  app.post(`/${BAND}/settings`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const user = c.get('user');
    const form = await c.req.parseBody();
    const { values, errors } = cleanBandDetails(form);
    if (hasErrors(errors)) {
      return c.html(views.bandSettingsPage(c, { band: loaded.band, values: form, errors, saved: false }), 400);
    }
    // A band admin can't remove themselves; a site admin helping out isn't added.
    const keepEmail = bandsDb.isBandAdmin(user, loaded.band) ? user.email : undefined;
    await bandsDb.updateBand(loaded.band.slug, values, { keepEmail });
    return c.redirect(`/${loaded.band.slug}/settings?saved=1`);
  });

  app.get(`/${BAND}/drafts`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    return c.html(views.draftsPage(c, { band: loaded.band, drafts: await entriesDb.listDrafts(loaded.band.slug) }));
  });

  /**
   * The flier chosen in the editor form, checked and ready to store.
   * Returns null when no file was chosen (or uploads are off), or { error }.
   */
  async function flierFromForm(form) {
    const file = form.flier;
    if (!fliersDb.fliersEnabled() || !(file instanceof File) || file.size === 0) return null;
    return fliersDb.prepareFlier(file);
  }

  /**
   * Apply the editor's recording link to an entry that has just been saved.
   * `entry` is the entry as it was before. Returns '' or, when the service
   * says other people can't play it, a warning code for the editor to show.
   */
  async function recordingFromForm(entry, values) {
    const now = values.recording;
    if (now === undefined) return '';
    const was = entry.recording || null;
    if (JSON.stringify(was) === JSON.stringify(now)) return '';
    await entriesDb.setRecording(entry.band, entry.slug, now);
    const changed = recordingKey(was) !== recordingKey(now);
    // Reports were about the old recording.
    if (was && changed) await recordingsDb.forgetReports(entry.band, entry.slug);
    if (!now || !changed) return '';
    const state = await recordingsDb.checkRecording(now);
    return state === 'private' || state === 'gone' ? `${now.provider}-${state}` : '';
  }

  app.get(`/${BAND}/new`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    return c.html(views.editorPage(c, { band: loaded.band, entry: null, values: {}, errors: {} }));
  });

  app.post(`/${BAND}/new`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const form = await c.req.parseBody();
    const { values, errors } = cleanEntry(form);
    if (hasErrors(errors)) {
      return c.html(views.editorPage(c, { band: loaded.band, entry: null, values: form, errors }), 400);
    }
    // Short link: use theirs if it's free; otherwise offer the show date (12-4-26) when that is.
    if (values.shortlink) {
      if (!(await entriesDb.shortlinkIsFree(loaded.band.slug, values.shortlink))) {
        errors.shortlink = 'Another entry already uses that short link.';
        return c.html(views.editorPage(c, { band: loaded.band, entry: null, values: form, errors }), 400);
      }
    } else {
      const byDate = defaultShortlink(values.showDate);
      if (await entriesDb.shortlinkIsFree(loaded.band.slug, byDate)) values.shortlink = byDate;
    }
    const flier = await flierFromForm(form);
    if (flier?.error) {
      errors.flier = flier.error;
      return c.html(views.editorPage(c, { band: loaded.band, entry: null, values: form, errors }), 400);
    }
    const publish = form.action === 'publish';
    const entry = await entriesDb.createEntry(loaded.band.slug, c.get('user'), values, { publish });
    if (flier) await entriesDb.setFlier(entry.band, entry.slug, await fliersDb.storeFlier(entry.band, entry.slug, flier));
    const tape = await recordingFromForm(entry, values);
    if (tape) return c.redirect(`/${entry.band}/${entry.slug}/edit?${publish ? '' : 'saved=1&'}tape=${tape}`);
    return c.redirect(publish ? `/${entry.band}/${entry.slug}` : `/${entry.band}/${entry.slug}/edit?saved=1`);
  });

  app.get(`/${BAND}/${ENTRY}/edit`, async (c) => {
    const loaded = await loadEntry(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band, entry } = loaded;
    const values = { ...entry };
    // Entries from before short links existed: suggest the show date, if it's free.
    if (entry.shortlink === undefined) {
      const byDate = defaultShortlink(entry.showDate);
      if (await entriesDb.shortlinkIsFree(band.slug, byDate)) values.shortlink = byDate;
    }
    return c.html(views.editorPage(c, {
      band, entry, values, errors: {}, saved: c.req.query('saved') === '1', tapeWarning: c.req.query('tape') || '',
    }));
  });

  app.post(`/${BAND}/${ENTRY}/edit`, async (c) => {
    const loaded = await loadEntry(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band, entry } = loaded;
    const form = await c.req.parseBody();
    const { values, errors } = cleanEntry(form);
    if (hasErrors(errors)) return c.html(views.editorPage(c, { band, entry, values: form, errors }), 400);
    const action = ['publish', 'unpublish'].includes(form.action) ? form.action : 'save';
    const shortlinkTaken = () => {
      errors.shortlink = 'Another entry already uses that short link.';
      return c.html(views.editorPage(c, { band, entry, values: form, errors }), 400);
    };
    if (values.shortlink && !(await entriesDb.shortlinkIsFree(band.slug, values.shortlink, entry.slug))) {
      return shortlinkTaken();
    }
    const flier = await flierFromForm(form);
    if (flier?.error) {
      errors.flier = flier.error;
      return c.html(views.editorPage(c, { band, entry, values: form, errors }), 400);
    }
    let saved;
    try {
      saved = await entriesDb.saveEntry(band.slug, entry.slug, c.get('user'), values, action);
    } catch (err) {
      if (err instanceof entriesDb.ShortlinkTaken) return shortlinkTaken();
      throw err;
    }
    // A new file replaces the old flier; the "remove" box takes it away.
    if (flier || form.removeFlier === '1') {
      await entriesDb.setFlier(band.slug, entry.slug, flier ? await fliersDb.storeFlier(band.slug, entry.slug, flier) : null);
      await fliersDb.deleteFlier(band.slug, entry.slug, entry.flier);
    }
    const tape = await recordingFromForm(entry, values);
    if (tape) return c.redirect(`/${band.slug}/${entry.slug}/edit?${saved.status === 'published' ? '' : 'saved=1&'}tape=${tape}`);
    return c.redirect(
      saved.status === 'published' ? `/${band.slug}/${entry.slug}` : `/${band.slug}/${entry.slug}/edit?saved=1`,
    );
  });

  app.post(`/${BAND}/${ENTRY}/delete`, async (c) => {
    const loaded = await loadEntry(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    if (await entriesDb.deleteDraft(loaded.band.slug, loaded.entry.slug)) {
      await fliersDb.deleteFlier(loaded.band.slug, loaded.entry.slug, loaded.entry.flier);
      await recordingsDb.forgetReports(loaded.band.slug, loaded.entry.slug);
    }
    return c.redirect(`/${loaded.band.slug}/drafts`);
  });

  /* ---------- reading an entry, its history, clapping, commenting ---------- */

  const entryPage = async (c, loaded, extra = {}, status = 200) => {
    const { band, entry, canEdit } = loaded;
    const user = c.get('user');
    const [allComments, hiddenFromMe, myClaps, years, neighbours] = await Promise.all([
      commentsDb.listComments(entry),
      // Whoever moderates this entry has to see everything.
      blockedAs(c) && !canEdit ? crowdmates.blockersOf(blockedAs(c)) : [],
      user ? clapsDb.getClap(entry, user.uid) : 0,
      entriesDb.archiveYears(band.slug),
      entry.status === 'published' ? entriesDb.neighbours(entry) : { older: null, newer: null },
    ]);
    const comments = allComments.filter((comment) => !hiddenFromMe.includes(comment.uid));
    // Band members don't get to clap for their own shows.
    const canClap = Boolean(user) && !bandsDb.isBandAdmin(user, band);

    // Suggestions: the band sees what's waiting on this entry; a fan sees their own.
    const waiting = canEdit ? (await suggestionsDb.openForBand(band.slug)).filter((sg) => sg.slug === entry.slug) : [];
    const suggestions = { waiting, taflocable: await taflocableSuggesters(band, waiting), mine: [] };
    if (user && !canEdit) suggestions.mine = await suggestionsDb.mineForEntry(entry, user.uid);

    // Problem reports about the recording: the band sees them all; a fan sees their own.
    const tape = { waiting: [], mine: null };
    if (entry.recording && canEdit) tape.waiting = (await recordingsDb.openForBand(band.slug)).filter((r) => r.slug === entry.slug);
    else if (entry.recording && user) tape.mine = await recordingsDb.mineForEntry(entry, user.uid);

    // The bill: other bands on this show. Pending ones are only shown to the band itself.
    const approved = await bandsDb.listApprovedBands();
    const bySlug = new Map(approved.map((b) => [b.slug, b]));
    const toBands = (slugs) => (slugs || []).map((slug) => bySlug.get(slug)).filter(Boolean);
    const onBill = new Set([band.slug, ...(entry.bill || []), ...(entry.billPending || [])]);
    const bill = {
      accepted: toBands(entry.bill),
      pending: canEdit ? toBands(entry.billPending) : [],
      candidates: canEdit ? approved.filter((b) => !onBill.has(b.slug)) : [],
    };

    return c.html(
      views.entryPage(c, { band, entry, comments, myClaps, canEdit, canClap, years, neighbours, suggestions, bill, tape, ...extra }),
      status,
    );
  };

  app.get(`/${BAND}/${ENTRY}`, async (c) => {
    const loaded = await loadEntry(c);
    return loaded instanceof Response ? loaded : entryPage(c, loaded);
  });

  app.get(`/${BAND}/${ENTRY}/history`, async (c) => {
    const loaded = await loadEntry(c);
    if (loaded instanceof Response) return loaded;
    const { band, entry } = loaded;
    const versions = await entriesDb.listVersions(entry); // newest first
    if (!versions.length) return c.html(errorPage(c, { status: 404 }), 404);

    // ?from=1&to=3 compares any two versions; by default the latest with the one before.
    const byNumber = new Map(versions.map((v) => [v.n, v]));
    const to = byNumber.get(Number(c.req.query('to'))) || versions[0];
    const from = byNumber.get(Number(c.req.query('from'))) || byNumber.get(to.n - 1) || null;
    const changes = from && from.n !== to.n ? diffVersions(from, to) : from ? [] : null;
    return c.html(views.historyPage(c, { band, entry, versions, from, to, changes }));
  });

  app.post(`/${BAND}/${ENTRY}/clap`, async (c) => {
    const loaded = await loadEntry(c);
    if (loaded instanceof Response) return loaded;
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const { band, entry } = loaded;
    const value = cleanClaps((await c.req.parseBody()).claps);
    if (entry.status === 'published' && value && !bandsDb.isBandAdmin(user, band)) {
      await clapsDb.setClap(entry, user, value);
    }
    return c.redirect(`/${band.slug}/${entry.slug}#claps`);
  });

  app.post(`/${BAND}/${ENTRY}/comments`, async (c) => {
    const loaded = await loadEntry(c);
    if (loaded instanceof Response) return loaded;
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const { band, entry } = loaded;
    const { values, errors } = cleanComment(await c.req.parseBody());
    if (!errors.body) {
      const result = await commentsDb.addComment(entry, user, values.body);
      if (!result.error) return c.redirect(`/${band.slug}/${entry.slug}#comment-${result.id}`);
      errors.body = result.error;
    }
    return entryPage(c, loaded, { commentError: errors.body, commentDraft: values.body }, 400);
  });

  /* ---------- suggestions: a fan's note to the band about an entry ---------- */

  /** Fan names (from these suggestions) the band has already said No Thanks to twice. */
  async function taflocableSuggesters(band, list) {
    const uids = [...new Set(list.map((sg) => sg.uid))];
    const declines = await suggesters.declineCounts(band.slug, uids);
    return new Set(list.filter((sg) => declines.get(sg.uid) >= DECLINES_BEFORE_TAFLOC).map((sg) => sg.fanName));
  }

  // Leave a suggestion. Any signed-in fan except the band's own admins (they can just edit).
  app.post(`/${BAND}/${ENTRY}/suggestions`, async (c) => {
    const loaded = await loadEntry(c);
    if (loaded instanceof Response) return loaded;
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const { band, entry, canEdit } = loaded;
    const here = `/${band.slug}/${entry.slug}`;
    if (canEdit || entry.status !== 'published') return c.redirect(here);
    const { values, errors } = cleanSuggestion(await c.req.parseBody());
    let problem = errors.section || errors.body;
    if (!problem) problem = (await suggestionsDb.addSuggestion(entry, user, values.section, values.body)).error;
    if (problem) return entryPage(c, loaded, { suggestError: problem, suggestDraft: values }, 400);
    return c.redirect(`${here}?suggested=1#suggest`);
  });

  // The band's inbox: everything waiting, across all its entries.
  app.get(`/${BAND}/suggestions`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const [waiting, taflocdUids, reports] = await Promise.all([
      suggestionsDb.openForBand(band.slug), suggesters.taflocdBy(band.slug), recordingsDb.openForBand(band.slug),
    ]);
    const [taflocable, taflocd] = await Promise.all([taflocableSuggesters(band, waiting), usersDb.getUsers(taflocdUids)]);
    return c.html(suggestionsPage(c, { band, waiting, taflocable, taflocd, reports, error: c.req.query('oops') || '' }));
  });

  // "TAFLOC?" on a suggester leads here first.
  app.get(`/${BAND}/suggestions/tafloc`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const inbox = `/${band.slug}/suggestions`;
    const fan = await usersDb.getUserByFanName(cleanString(c.req.query('fan'), 40));
    const declines = fan ? (await suggesters.declineCounts(band.slug, [fan.uid])).get(fan.uid) : 0;
    if (!fan || declines < DECLINES_BEFORE_TAFLOC) return c.redirect(`${inbox}?oops=early`);
    return c.html(taflocPage(c, { kind: 'suggester', name: fan.fanName, action: `${inbox}/tafloc`, fields: { fan: fan.fanName }, cancel: inbox, band }));
  });

  // TAFLOC a fan whose suggestions the band has declined twice, or let one back in.
  app.post(`/${BAND}/suggestions/tafloc`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const inbox = `/${band.slug}/suggestions`;
    const form = await c.req.parseBody();
    const fan = await usersDb.getUserByFanName(cleanString(form.fan, 40));
    if (!fan) return c.redirect(`${inbox}?oops=early`);
    if (form.action === 'untafloc') {
      await suggesters.untafloc(band.slug, fan.uid);
      return c.redirect(inbox);
    }
    const declines = (await suggesters.declineCounts(band.slug, [fan.uid])).get(fan.uid);
    if (declines < DECLINES_BEFORE_TAFLOC) return c.redirect(`${inbox}?oops=early`);
    await suggesters.block(band.slug, fan.uid);
    await suggestionsDb.declineAllFrom(band.slug, fan.uid);
    return c.redirect(inbox);
  });

  // Clear one suggestion: Thanks or No Thanks. (Acting on it is up to the band: edit the entry.)
  app.post(`/${BAND}/suggestions/:id`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const form = await c.req.parseBody();
    const suggestion = await suggestionsDb.getSuggestion(c.req.param('id'));
    if (!suggestion || suggestion.band !== band.slug) return c.html(errorPage(c, { status: 404 }), 404);
    const thanks = form.action === 'thanks';
    if (await suggestionsDb.resolveSuggestion(suggestion.id, thanks ? 'thanked' : 'declined')) {
      if (!thanks) await suggesters.noteDecline(band.slug, suggestion.uid);
    }
    const entryPath = `/${band.slug}/${suggestion.slug}`;
    return c.redirect(form.back === entryPath ? `${entryPath}#suggestions` : `/${band.slug}/suggestions`);
  });

  /* ---------- recordings: problem reports from fans ---------- */

  // "It won't play" / "it isn't this show". Any signed-in fan except the band's own admins.
  app.post(`/${BAND}/${ENTRY}/recording/report`, async (c) => {
    const loaded = await loadEntry(c);
    if (loaded instanceof Response) return loaded;
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const { band, entry, canEdit } = loaded;
    const here = `/${band.slug}/${entry.slug}`;
    if (canEdit || entry.status !== 'published' || !entry.recording) return c.redirect(here);
    const { values, errors } = cleanRecordingReport(await c.req.parseBody());
    let problem = errors.reason || errors.note;
    if (!problem) problem = (await recordingsDb.addReport(entry, user, values.reason, values.note)).error;
    if (problem) return entryPage(c, loaded, { reportError: problem, reportDraft: values }, 400);
    return c.redirect(`${here}?reported=1#recording`);
  });

  // A band admin has dealt with a report (fixed the link, or it was fine).
  app.post(`/${BAND}/recording-reports/:id`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const report = await recordingsDb.clearReport(c.req.param('id'), band.slug);
    if (!report) return c.html(errorPage(c, { status: 404 }), 404);
    const entryPath = `/${band.slug}/${report.slug}`;
    const back = (await c.req.parseBody()).back;
    return c.redirect(back === entryPath ? `${entryPath}#recording` : `/${band.slug}/suggestions#recordings`);
  });

  /* ---------- the bill: other bands on the same show ---------- */

  // The entry's band adds or removes a band on this show's bill.
  app.post(`/${BAND}/${ENTRY}/bill`, async (c) => {
    const loaded = await loadEntry(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band, entry } = loaded;
    const here = `/${band.slug}/${entry.slug}`;
    const form = await c.req.parseBody();
    const other = await bandsDb.getBand(cleanString(form.other, 40));
    if (!other || other.slug === band.slug) return c.redirect(`${here}#bill`);
    if (form.action === 'remove') {
      await entriesDb.removeFromBill(band.slug, entry.slug, other.slug);
      return c.redirect(`${here}#bill`);
    }
    // Can't invite a band that isn't live, or when either band has turned the other away.
    const blocked = other.status !== 'approved'
      || (await billmates.hasTaflocd(other.slug, band.slug))
      || (await billmates.hasTaflocd(band.slug, other.slug));
    if (!blocked) {
      // Billmates have already said yes to each other; everyone else gets asked.
      const accepted = (await billmates.relationship(band.slug, other.slug)) === 'mates';
      await entriesDb.addToBill(band.slug, entry.slug, other.slug, { accepted });
    }
    return c.redirect(`${here}#bill`);
  });

  // The invited band answers (or later takes itself off). Acts as the band in the URL.
  app.post(`/${BAND}/billmates/bill`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const form = await c.req.parseBody();
    const host = cleanString(form.host, 40);
    const slug = cleanString(form.entry, 120);
    if (form.action === 'accept') await entriesDb.answerBill(host, slug, band.slug, true);
    else if (form.action === 'reject') await entriesDb.answerBill(host, slug, band.slug, false);
    else if (form.action === 'leave') await entriesDb.removeFromBill(host, slug, band.slug).catch(() => {});
    return c.redirect(`/${band.slug}/billmates#bills`);
  });

  /* ---------- banners: a band's "bandner", a fan's "fandner" ---------- */

  // The banner images themselves. Public, and cacheable for good (new upload, new id).
  app.get('/uploads/banner/:kind/:owner/:id/:which', async (c) => {
    const { kind, owner, id, which } = c.req.param();
    const found = await bannersDb.readBanner(kind, owner, id, which);
    if (!found) return c.notFound();
    c.header('Content-Type', found.contentType);
    c.header('Cache-Control', 'public, max-age=31536000, immutable');
    return c.body(found.data);
  });

  /**
   * Handle a banner form: a new picture, the glitch switch, or removal.
   * Returns a message if the upload was refused.
   */
  async function saveBanner(kind, owner, current, form) {
    if (!bannersDb.bannersEnabled()) return 'Uploads are switched off on this server.';
    if (form.action === 'remove') {
      await bannersDb.removeBanner(kind, owner, current);
      return null;
    }
    const glitch = form.glitch === '1';
    const file = form.banner;
    if (file instanceof File && file.size > 0) return bannersDb.uploadBanner(kind, owner, file, glitch, current);
    if (!current?.id) return 'Choose a picture first.';
    await bannersDb.setBannerGlitch(kind, owner, current, glitch);
    return null;
  }

  app.post(`/${BAND}/bandner`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const problem = await saveBanner('band', band.slug, band.banner, await c.req.parseBody());
    bandsDb.forgetDirectoryCache();
    if (problem) {
      return c.html(views.bandSettingsPage(c, { band, values: null, errors: { banner: problem }, saved: false }), 400);
    }
    return c.redirect(`/${band.slug}/settings?saved=1#bandner`);
  });

  app.post('/me/fandner', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const me = await usersDb.getUser(user.uid);
    const problem = await saveBanner('fan', user.uid, me.banner, await c.req.parseBody());
    if (problem) return mePage(c, user, { bannerError: problem }, 400);
    return c.redirect('/me#fandner');
  });

  /* ---------- the setlist as a square picture, to share or download ---------- */

  // Rendering is quick but not free, so keep the last few (keyed by what's on them).
  const squares = new Map();

  app.get(`/${BAND}/${ENTRY}/setlist.png`, async (c) => {
    const loaded = await loadEntry(c);
    if (loaded instanceof Response) return loaded;
    const { band, entry } = loaded;
    const setlist = parseSetlist(entry.setlist);
    if (!setlist.length) return c.html(errorPage(c, { status: 404 }), 404);

    const names = new Map((await bandsDb.listApprovedBands()).map((b) => [b.slug, b.name]));
    const show = {
      bandName: band.name,
      title: entry.title,
      showDate: entry.showDate,
      venue: entry.venue,
      city: entry.city,
      withBands: (entry.bill || []).map((slug) => names.get(slug)).filter(Boolean),
      setlist,
      hue: hueOf(band.slug),
      address: `bandter.org/${band.slug}/${entry.shortlink || entry.slug}`,
    };
    const key = JSON.stringify(show);
    let png = squares.get(key);
    if (!png) {
      png = await renderSetlistSquare(show);
      if (squares.size >= 30) squares.delete(squares.keys().next().value);
      squares.set(key, png);
    }
    c.header('Content-Type', 'image/png');
    c.header('Cache-Control', entry.status === 'published' ? 'public, max-age=300' : 'private, no-store');
    if (c.req.query('download') === '1') {
      c.header('Content-Disposition', `attachment; filename="${band.slug}-${entry.showDate}-setlist.png"`);
    }
    return c.body(png);
  });

  /* ---------- fliers ---------- */

  // The two files behind an entry's flier: preview.webp (what pages show) and
  // original.<ext> (what "Download" hands out). Same visibility as the entry.
  app.get('/fliers/:band/:entry/:id/:file', async (c) => {
    const loaded = await loadEntry(c);
    if (loaded instanceof Response) return loaded;
    const { band, entry } = loaded;
    const flier = entry.flier;
    const file = c.req.param('file');
    const which = file === 'preview.webp' ? 'preview' : file === `original.${flier?.ext}` ? 'original' : null;
    const found = flier?.id === c.req.param('id') && which
      ? await fliersDb.readFlier(band.slug, entry.slug, flier, which)
      : null;
    if (!found) return c.html(errorPage(c, { status: 404 }), 404);

    // The id changes with every upload, so a published flier's address can be cached for good.
    c.header('Cache-Control', entry.status === 'published' ? 'public, max-age=31536000, immutable' : 'private, no-store');
    c.header('Content-Type', found.contentType);
    if (which === 'original') {
      // Originals are whatever was uploaded. Never let one run as a page on our
      // origin: no scripts, and SVG (which can carry them) only ever downloads.
      c.header('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
      const download = c.req.query('download') === '1' || flier.ext === 'svg';
      c.header('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${band.slug}-${entry.showDate}-flier.${flier.ext}"`);
    }
    return c.body(found.data);
  });

  /* ---------- short links ---------- */

  // bandter.org/<band>/<short> jumps to the entry's long address. Registered
  // last, so the band's own pages (new, drafts, settings…) always win.
  app.get(`/${BAND}/:short{[a-z0-9][a-z0-9-]*}`, async (c) => {
    const loaded = await loadBand(c);
    if (loaded instanceof Response) return loaded;
    const slug = await entriesDb.resolveShortlink(loaded.band.slug, c.req.param('short'));
    return slug ? c.redirect(`/${loaded.band.slug}/${slug}`) : c.html(errorPage(c, { status: 404 }), 404);
  });
}
