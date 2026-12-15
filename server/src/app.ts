import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'node:url';
import { appOrigins, env } from './config/env.js';
import { api } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { requestContext } from './middleware/requestId.js';
import { globalIpLimiter } from './middleware/rateLimit.js';
import { DEFAULT_CLIENT_DIST, loadSite, siteHandler, type SiteFiles } from './site.js';

/** The built client to serve on the same origin (SERVE_CLIENT=true), or null when another host serves it. */
export function siteFromEnv(): SiteFiles | null {
  return env.SERVE_CLIENT ? loadSite(env.CLIENT_DIST ?? fileURLToPath(DEFAULT_CLIENT_DIST)) : null;
}

export function createApp(site: SiteFiles | null = null) {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestContext);
  // The web pages, with the site's own security headers; /api passes through to the API below.
  if (site) app.use(siteHandler(site));
  // The API only ever answers JSON: no document it serves may load anything or be framed.
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  // Responses carry private source code, reports and tokens: never stored by browsers or proxies.
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // Exactly the frontend's origin, with credentials (the refresh cookie); never a wildcard.
  // CORS headers only for the app's exact origin; any other origin gets none, so its browser blocks the read
  app.use(cors({ origin: (origin, done) => done(null, origin && appOrigins.has(origin) ? origin : false), credentials: true }));
  // the largest body is a test run: code and a reference (64 KB each) plus 12 cases with input and expected output (4 KB each)
  app.use(express.json({ limit: '320kb', strict: true }));
  app.use(cookieParser());

  app.use('/api', globalIpLimiter);
  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
