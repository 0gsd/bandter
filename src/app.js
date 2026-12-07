// One server, four sites. The Host header decides which site answers:
//
//   bandter.org          main    — the tree of blogs, every band's blog, fan pages
//   login.bandter.org    login   — Google sign-in / sign-out
//   admin.bandter.org    admin   — registration approvals and moderation
//   bestof.bandter.org   bestof  — the top 1% most-clapped entries

import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import { config, siteFromHost, siteUrl } from './config.js';
import { loadUser, ownOriginOnly } from './auth.js';
import { errorPage } from './views/common.js';
import { RECORDING_FRAME_HOSTS } from './lib/recordings.js';
import mainRoutes from './sites/main.js';
import loginRoutes from './sites/login.js';
import adminRoutes from './sites/admin.js';
import bestofRoutes from './sites/bestof.js';

/**
 * Content-Security-Policy. The login site also needs Google's sign-in scripts;
 * the main site frames the YouTube and Drive players for show recordings.
 */
function csp(site) {
  const self = "'self'";
  const policy = {
    'default-src': [self],
    'img-src': [self, 'data:'],
    'style-src': [self, "'unsafe-inline'"],
    'script-src': [self],
    'connect-src': [self],
    'frame-ancestors': ["'none'"],
    'base-uri': [self],
    'form-action': [self, ...['main', 'login', 'admin', 'bestof'].map((s) => siteUrl(s, '').replace(/\/$/, ''))],
  };
  if (site === 'main') policy['frame-src'] = [...RECORDING_FRAME_HOSTS];
  if (site === 'login') {
    policy['script-src'].push('https://www.gstatic.com', 'https://apis.google.com');
    policy['connect-src'].push('https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com');
    policy['frame-src'] = [`https://${config.firebaseWeb.authDomain}`];
    if (config.authEmulatorHost) {
      policy['connect-src'].push(`http://${config.authEmulatorHost}`);
      policy['frame-src'].push(`http://${config.authEmulatorHost}`);
    }
  }
  return Object.entries(policy).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

function createSite(site, registerRoutes) {
  const app = new Hono();
  const policy = csp(site);

  app.use('*', async (c, next) => {
    c.set('site', site);
    await next();
    // A route may have set a stricter policy of its own (flier files are sandboxed).
    if (!c.res.headers.has('Content-Security-Policy')) c.header('Content-Security-Policy', policy);
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    // The sign-in popup needs to talk back to the login page.
    if (site !== 'login') c.header('Cross-Origin-Opener-Policy', 'same-origin');
  });

  app.use(
    '/static/*',
    serveStatic({
      root: './public',
      rewriteRequestPath: (path) => path.replace(/^\/static/, ''),
      onFound: (_path, c) => c.header('Cache-Control', 'public, max-age=3600'),
    }),
  );
  app.get('/favicon.ico', serveStatic({ path: './public/img/bandter-favicon.png' }));
  app.get('/robots.txt', (c) =>
    c.text(site === 'main' || site === 'bestof' ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n'),
  );

  app.use('*', ownOriginOnly, loadUser);
  registerRoutes(app);

  app.notFound((c) => c.html(errorPage(c, { status: 404 }), 404));
  app.onError((err, c) => {
    console.error(err);
    return c.html(errorPage(c, { status: 500 }), 500);
  });
  return app;
}

const sites = {
  main: createSite('main', mainRoutes),
  login: createSite('login', loginRoutes),
  admin: createSite('admin', adminRoutes),
  bestof: createSite('bestof', bestofRoutes),
};

/** The fetch handler for the whole server. */
export function handle(request, env) {
  const url = new URL(request.url);
  const site = siteFromHost(request.headers.get('host') || url.host);
  if (site === 'www') return Response.redirect(siteUrl('main', url.pathname + url.search), 301);
  // Unknown hosts (the raw Cloud Run URL, health checks) get the main site.
  return sites[site || 'main'].fetch(request, env);
}
