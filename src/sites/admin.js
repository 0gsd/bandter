// admin.bandter.org — approve or reject band registrations, suspend bands,
// remove comments, and take down reported recordings. Only accounts listed in ADMIN_EMAILS get in.

import { requireUser } from '../auth.js';
import * as bandsDb from '../data/bands.js';
import * as commentsDb from '../data/comments.js';
import * as entriesDb from '../data/entries.js';
import * as recordingsDb from '../data/recordings.js';
import * as usersDb from '../data/users.js';
import { bandSlugProblem } from '../lib/slug.js';
import { cleanString, LIMITS } from '../lib/validate.js';
import { errorPage } from '../views/common.js';
import { adminPage } from '../views/admin.js';

export default function adminRoutes(app) {
  // Everything here needs a signed-in site admin.
  app.use('*', async (c, next) => {
    const user = requireUser(c);
    if (user instanceof Response) return user;
    if (!user.isAdmin) return c.html(errorPage(c, { status: 403 }), 403);
    await next();
  });

  const render = async (c, extra = {}, status = 200) => {
    const [pending, bands, comments, fanCount, reports] = await Promise.all([
      bandsDb.listRegistrations('pending'),
      bandsDb.listAllBands(),
      commentsDb.recentComments(30),
      usersDb.countUsers(),
      recordingsDb.allOpen(),
    ]);
    // Show each requester's fan name next to their e-mail.
    const requesters = await Promise.all(pending.map((r) => usersDb.getUser(r.requesterUid)));
    const fanNames = new Map(requesters.filter(Boolean).map((u) => [u.uid, u.fanName]));
    return c.html(
      adminPage(c, { pending, bands, comments, reports, fanNames, fanCount, notice: c.req.query('done') || '', ...extra }),
      status,
    );
  };

  const done = (c, message) => c.redirect(`/?done=${encodeURIComponent(message)}`);

  app.get('/', (c) => render(c));

  // Approve or reject a registration request (the two buttons on its card).
  app.post('/registrations/:id', async (c) => {
    const form = await c.req.parseBody();
    const note = cleanString(form.note, LIMITS.note);

    if (form.decision === 'reject') {
      const result = await bandsDb.rejectRegistration(c.req.param('id'), note);
      return result.error ? render(c, { error: result.error }, 400) : done(c, 'Request rejected.');
    }
    if (form.decision !== 'approve') return render(c, { error: 'Pick approve or reject.' }, 400);

    const slug = cleanString(form.slug, 40).toLowerCase();
    if (slug && bandSlugProblem(slug)) return render(c, { error: bandSlugProblem(slug) }, 400);
    const result = await bandsDb.approveRegistration(c.req.param('id'), { slug: slug || undefined, note });
    return result.error
      ? render(c, { error: result.error }, 400)
      : done(c, `Approved. It is live at bandter.org/${result.slug}/`);
  });

  app.post('/bands/:slug/status', async (c) => {
    const form = await c.req.parseBody();
    const status = form.status === 'suspended' ? 'suspended' : 'approved';
    if (!(await bandsDb.getBand(c.req.param('slug')))) return c.html(errorPage(c, { status: 404 }), 404);
    await bandsDb.setBandStatus(c.req.param('slug'), status);
    return done(c, `bandter.org/${c.req.param('slug')}/ is now ${status}.`);
  });

  // Take a reported recording off its entry (the entry itself stays).
  app.post('/recordings/remove', async (c) => {
    const form = await c.req.parseBody();
    const entry = await entriesDb.getEntry(cleanString(form.band, 40), cleanString(form.slug, 200));
    if (!entry) return c.html(errorPage(c, { status: 404 }), 404);
    await entriesDb.setRecording(entry.band, entry.slug, null);
    await recordingsDb.forgetReports(entry.band, entry.slug);
    return done(c, `Recording removed from bandter.org/${entry.band}/${entry.slug}`);
  });

  app.post('/comments/:id/delete', async (c) => {
    await commentsDb.deleteComment(c.req.param('id'));
    return done(c, 'Comment deleted.');
  });
}
