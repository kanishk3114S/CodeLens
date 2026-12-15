/**
 * The built web client (client/dist), served by the API process itself for a one-service deployment
 * (SERVE_CLIENT=true): the site and /api share one origin, which the refresh cookie (SameSite=Strict)
 * and the CORS policy are built around.
 *
 * Everything it needs comes from the client build, so a static host and this server can never
 * disagree: the security headers from dist/security-headers.json and the app routes from
 * dist/_redirects, both written by `npm run build` in client/.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express, { type RequestHandler } from 'express';

export interface SiteFiles {
  dir: string;
  headers: Record<string, string>;
  /** Paths the React app handles (each with its sub-paths): they serve app.html. */
  appRoutes: string[];
}

/** Files the static-host build writes for itself: never served from here. */
const BUILD_ONLY = new Set(['/_headers', '/_redirects', '/security-headers.json']);
/** A content-hashed build file (`main-BD_wMfun.css`): its name changes whenever its content does. */
const HASHED = /^\/(assets|static)\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

/** Reads and checks the built client; throws a message that says what to run when it is missing. */
export function loadSite(dir: string): SiteFiles {
  const root = resolve(dir);
  const need = ['index.html', 'app.html', 'security-headers.json', '_redirects'];
  const missing = need.filter((f) => !existsSync(join(root, f)));
  if (missing.length) {
    throw new Error(`the built client is incomplete in ${root} (missing ${missing.join(', ')}). Run "npm run build" in client/ first.`);
  }
  const headers = JSON.parse(readFileSync(join(root, 'security-headers.json'), 'utf8')) as Record<string, string>;
  if (!headers['Content-Security-Policy']) throw new Error(`${join(root, 'security-headers.json')} has no Content-Security-Policy.`);
  // "/route /app.html 200" and "/route/* /app.html 200": keep each route once
  const appRoutes = [
    ...new Set(
      readFileSync(join(root, '_redirects'), 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/))
        .filter(([from, to, status]) => from?.startsWith('/') && to === '/app.html' && status === '200')
        .map(([from]) => from!.replace(/\/\*$/, '')),
    ),
  ];
  if (!appRoutes.length) throw new Error(`${join(root, '_redirects')} lists no app routes.`);
  return { dir: root, headers, appRoutes };
}

/**
 * GET and HEAD for every path outside /api: app routes get app.html, other paths a file from the build,
 * anything else a plain 404. Every response carries the site's security headers. /api and other
 * methods pass through untouched to the API.
 */
export function siteHandler(site: SiteFiles): RequestHandler {
  const files = express.static(site.dir, {
    index: 'index.html',
    dotfiles: 'ignore',
    redirect: false,
    fallthrough: true,
    setHeaders: (res, path) => {
      const url = `/${path.slice(site.dir.length + 1).replace(/\\/g, '/')}`;
      res.setHeader(
        'Cache-Control',
        HASHED.test(url) ? 'public, max-age=31536000, immutable' : url.endsWith('.html') ? 'no-cache' : 'public, max-age=3600',
      );
    },
  });
  const appHtml = join(site.dir, 'app.html');
  const isAppRoute = (path: string) => site.appRoutes.some((r) => path === r || path.startsWith(`${r}/`));

  return (req, res, next) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.set(site.headers);
    if (BUILD_ONLY.has(req.path)) return notFound(res);
    if (isAppRoute(req.path)) {
      res.set('Cache-Control', 'no-cache');
      return res.sendFile(appHtml, (err) => err && next(err));
    }
    files(req, res, () => notFound(res));
  };
}

function notFound(res: express.Response) {
  res.status(404).set('Cache-Control', 'no-cache').type('text/plain').send('Not found');
}

/** The client build next to this server in the repository: <repo>/client/dist. */
export const DEFAULT_CLIENT_DIST = new URL('../../client/dist/', import.meta.url);
