// Entry point: start the HTTP server.

import { serve } from '@hono/node-server';
import { config, siteUrl } from './config.js';
import { handle } from './app.js';

serve({ fetch: handle, port: config.port }, () => {
  console.log(`bandter listening on :${config.port} — ${siteUrl('main')}`);
});
