// bandter.org — the front page, every band's blog, fan profiles, and the
// forms bands use to register and write.

import { requireUser } from '../auth.js';
import * as bandsDb from '../data/bands.js';
import * as entriesDb from '../data/entries.js';
import * as clapsDb from '../data/claps.js';
import * as commentsDb from '../data/comments.js';
import * as usersDb from '../data/users.js';
import { crowdmates, billmates, applyMateAction } from '../data/mates.js';
import { cached } from '../lib/cache.js';
import { defaultShortlink } from '../lib/slug.js';
import { renderBanter } from '../lib/markdown.js';
import { diffVersions } from '../lib/history.js';
import {
  cleanBandDetails, cleanRegistration, cleanEntry, cleanComment, cleanClaps, cleanString, hasErrors,
} from '../lib/validate.js';
import { errorPage } from '../views/common.js';
import * as views from '../views/main.js';
import { crowdmatesPage, billmatesPage } from '../views/mates.js';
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
    return c.html(views.homePage(c, data));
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
    const [bands, registrations, fanStats, mates] = await Promise.all([
      bandsDb.bandsForUser(user),
      bandsDb.registrationsForUser(user.uid),
      fanStatsFor(user.uid),
      crowdmates.list(user.uid),
    ]);
    const mateCounts = { mates: mates.mates.length, incoming: mates.incoming.length };
    return c.html(views.mePage(c, { bands, registrations, fanStats, mateCounts, justRegistered: c.req.query('registered') === '1', ...extra }), status);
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

  /* ---------- fan profiles ---------- */

  app.get('/fan/:name', async (c) => {
    const fan = await usersDb.getUserByFanName(c.req.param('name'));
    if (!fan) return c.html(errorPage(c, { status: 404 }), 404);
    const user = c.get('user');
    const isOther = Boolean(user) && user.uid !== fan.uid;
    const [claps, comments, fanStats, bands, theirs, mine] = await Promise.all([
      clapsDb.clapsByUser(fan.uid),
      commentsDb.commentsByUser(fan.uid),
      fanStatsFor(fan.uid),
      bandsDb.listApprovedBands(),
      crowdmates.list(fan.uid),
      isOther ? crowdmates.list(user.uid) : null,
    ]);
    const bandNames = new Map(bands.map((b) => [b.slug, b.name]));

    // How the viewer and this fan stand, and whether they share a crowdmate.
    let relationship = 'none';
    let sharesAMate = false;
    if (mine) {
      if (mine.mates.includes(fan.uid)) relationship = 'mates';
      else if (mine.outgoing.includes(fan.uid)) relationship = 'outgoing';
      else if (mine.incoming.includes(fan.uid)) relationship = 'incoming';
      sharesAMate = mine.mates.some((uid) => theirs.mates.includes(uid));
    }
    const mates = await usersDb.getUsers(theirs.mates.slice(0, 200));
    return c.html(views.fanPage(c, {
      fan, claps, comments, fanStats, bandNames, mates, mateTotal: theirs.mates.length, relationship, sharesAMate,
    }));
  });

  /* ---------- crowdmates: fan ↔ fan ---------- */

  // Ask, accept, decline, cancel or remove. Always acts as the signed-in fan.
  app.post('/fan/:name/crowdmates', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const fan = await usersDb.getUserByFanName(c.req.param('name'));
    if (!fan) return c.html(errorPage(c, { status: 404 }), 404);
    const form = await c.req.parseBody();
    const problem = await applyMateAction(crowdmates, form.action, user.uid, fan.uid);
    if (problem) return c.redirect(`/me/crowdmates?oops=${problem}`);
    return c.redirect(form.back === '/me/crowdmates' ? '/me/crowdmates' : `/fan/${fan.fanName}`);
  });

  app.get('/me/crowdmates', async (c) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    const lists = await crowdmates.list(user.uid);
    const [mates, incoming, outgoing, bands] = await Promise.all([
      usersDb.getUsers(lists.mates),
      usersDb.getUsers(lists.incoming),
      usersDb.getUsers(lists.outgoing),
      bandsDb.listApprovedBands(),
    ]);
    const bandNames = new Map(bands.map((b) => [b.slug, b.name]));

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

    return c.html(crowdmatesPage(c, { mates, incoming, outgoing, feed, bandNames, error: c.req.query('oops') || '' }));
  });

  /** Comments link to their author by uid, so links survive a fan-name change. */
  app.get('/fan-id/:uid', async (c) => {
    const fan = await usersDb.getUser(c.req.param('uid'));
    return fan ? c.redirect(`/fan/${fan.fanName}`) : c.html(errorPage(c, { status: 404 }), 404);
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
    return { band, canEdit };
  }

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
    const [{ entries, hasMore }, years, mates, approved, myBands] = await Promise.all([
      entriesDb.listPublished(band.slug, { page, year }),
      entriesDb.archiveYears(band.slug),
      billmates.list(band.slug),
      bandsDb.listApprovedBands(),
      user ? bandsDb.bandsForUser(user) : [],
    ]);
    const bySlug = new Map(approved.map((b) => [b.slug, b]));
    const billmateBands = mates.mates.map((slug) => bySlug.get(slug)).filter(Boolean);

    // Someone who runs a different band can offer to be billmates, as that band.
    const offers = await Promise.all(
      myBands
        .filter((mine) => mine.slug !== band.slug && mine.status === 'approved')
        .map(async (mine) => ({ myBand: mine, relationship: await billmates.relationship(mine.slug, band.slug) })),
    );
    return c.html(views.bandPage(c, { band, entries, years, page, year, hasMore, canEdit, billmateBands, offers }));
  });

  app.get(`/${BAND}/feed.xml`, async (c) => {
    const loaded = await loadBand(c);
    if (loaded instanceof Response) return loaded;
    const { entries } = await entriesDb.listPublished(loaded.band.slug, {});
    return c.body(bandFeed(loaded.band, entries), 200, { 'Content-Type': 'application/atom+xml; charset=utf-8' });
  });

  /* ---------- billmates: band ↔ band, managed by band admins ---------- */

  app.get(`/${BAND}/billmates`, async (c) => {
    const loaded = await loadBand(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    const { band } = loaded;
    const [lists, approved] = await Promise.all([billmates.list(band.slug), bandsDb.listApprovedBands()]);
    const bySlug = new Map(approved.map((b) => [b.slug, b]));
    const toBands = (slugs) => slugs.map((slug) => bySlug.get(slug)).filter(Boolean);
    const taken = new Set([band.slug, ...lists.mates, ...lists.incoming, ...lists.outgoing]);
    return c.html(billmatesPage(c, {
      band,
      mates: toBands(lists.mates),
      incoming: toBands(lists.incoming),
      outgoing: toBands(lists.outgoing),
      candidates: approved.filter((b) => !taken.has(b.slug)),
      error: c.req.query('oops') || '',
    }));
  });

  // Ask, accept, decline, cancel or remove. Always acts as the band in the URL,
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
    if (problem) return c.redirect(`${manage}?oops=${problem}`);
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
    const publish = form.action === 'publish';
    const entry = await entriesDb.createEntry(loaded.band.slug, c.get('user'), values, { publish });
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
    return c.html(views.editorPage(c, { band, entry, values, errors: {}, saved: c.req.query('saved') === '1' }));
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
    let saved;
    try {
      saved = await entriesDb.saveEntry(band.slug, entry.slug, c.get('user'), values, action);
    } catch (err) {
      if (err instanceof entriesDb.ShortlinkTaken) return shortlinkTaken();
      throw err;
    }
    return c.redirect(
      saved.status === 'published' ? `/${band.slug}/${entry.slug}` : `/${band.slug}/${entry.slug}/edit?saved=1`,
    );
  });

  app.post(`/${BAND}/${ENTRY}/delete`, async (c) => {
    const loaded = await loadEntry(c, { mustEdit: true });
    if (loaded instanceof Response) return loaded;
    await entriesDb.deleteDraft(loaded.band.slug, loaded.entry.slug);
    return c.redirect(`/${loaded.band.slug}/drafts`);
  });

  /* ---------- reading an entry, its history, clapping, commenting ---------- */

  const entryPage = async (c, loaded, extra = {}, status = 200) => {
    const { band, entry, canEdit } = loaded;
    const user = c.get('user');
    const [comments, myClaps, years, neighbours] = await Promise.all([
      commentsDb.listComments(entry),
      user ? clapsDb.getClap(entry, user.uid) : 0,
      entriesDb.archiveYears(band.slug),
      entry.status === 'published' ? entriesDb.neighbours(entry) : { older: null, newer: null },
    ]);
    // Band members don't get to clap for their own shows.
    const canClap = Boolean(user) && !bandsDb.isBandAdmin(user, band);
    return c.html(views.entryPage(c, { band, entry, comments, myClaps, canEdit, canClap, years, neighbours, ...extra }), status);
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
