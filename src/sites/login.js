// login.bandter.org — Google sign-in and sign-out for every bandter site.

import { startSession, endSession } from '../auth.js';
import { safeNext } from '../config.js';
import { loginPage } from '../views/login.js';

export default function loginRoutes(app) {
  // The sign-in page. ?next= is where to go afterwards (our own sites only).
  app.get('/', (c) =>
    c.html(loginPage(c, { next: safeNext(c.req.query('next')), bounce: Boolean(c.req.query('next')) })),
  );

  // The browser posts the Firebase ID token here after the Google popup.
  app.post('/session', async (c) => {
    try {
      const { idToken } = await c.req.json();
      const user = await startSession(c, String(idToken || ''));
      return c.json({ ok: true, fanName: user.fanName });
    } catch (err) {
      console.warn('sign-in rejected:', err.message);
      return c.json({ ok: false, error: 'Sign-in didn’t take. Try again.' }, 401);
    }
  });

  // Sign out. Posted to from the nav on any site.
  app.post('/logout', async (c) => {
    const form = await c.req.parseBody();
    endSession(c);
    return c.redirect(safeNext(form.next));
  });
}
