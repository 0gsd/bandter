// admin.bandter.org — approve or reject band registrations, suspend bands,
// and remove comments. Only accounts listed in ADMIN_EMAILS get in.

import { requireUser } from '../auth.js';
import * as bandsDb from '../data/bands.js';
import * as commentsDb from '../data/comments.js';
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
    const [pending, bands, comments] = await Promise.all([
      bandsDb.listRegistrations('pending'),
      bandsDb.listAllBands(),
      commentsDb.recentComments(30),
    ]);
    return c.html(adminPage(c, { pending, bands, comments, notice: c.req.query('done') || '', ...extra }), status);
  };

  app.get('/', (c) => render(c));

  app.post('/registrations/:id/approve', async (c) => {
    const form = await c.req.parseBody();
    const slug = cleanString(form.slug, 40).toLowerCase();
    const note = cleanString(form.note, LIMITS.note);
    if (slug && bandSlugProblem(slug)) return render(c, { error: bandSlugProblem(slug) }, 400);
    const result = await bandsDb.approveRegistration(c.req.param('id'), { slug: slug || undefined, note });
    if (result.error) return render(c, { error: result.error }, 400);
    return c.redirect(`/?done=${encodeURIComponent(`Approved /${result.slug}/`)}`);
  });

  app.post('/registrations/:id/reject', async (c) => {
    const form = await c.req.parseBody();
    const result = await bandsDb.rejectRegistration(c.req.param('id'), cleanString(form.note, LIMITS.note));
    if (result.error) return render(c, { error: result.error }, 400);
    return c.redirect('/?done=Rejected');
  });

  app.post('/bands/:slug/status', async (c) => {
    const form = await c.req.parseBody();
    const status = form.status === 'suspended' ? 'suspended' : 'approved';
    if (!(await bandsDb.getBand(c.req.param('slug')))) return c.html(errorPage(c, { status: 404 }), 404);
    await bandsDb.setBandStatus(c.req.param('slug'), status);
    return c.redirect(`/?done=${encodeURIComponent(`/${c.req.param('slug')}/ is now ${status}`)}`);
  });

  app.post('/comments/:id/delete', async (c) => {
    await commentsDb.deleteComment(c.req.param('id'));
    return c.redirect('/?done=Comment+deleted');
  });
}
