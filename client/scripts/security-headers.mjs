// Security headers for the built site, generated from the build itself.
//
// The Content-Security-Policy allows scripts only from this origin plus the exact inline scripts in
// the built pages (by SHA-256 hash, computed here, so they can never drift from the HTML). Nothing
// is fetched from a CDN at run time except Google Fonts' CSS and font files. The API is reached through
// this origin (/api), so connections stay 'self'.
//
// Run after the build: writes dist/_headers (the format Netlify and Cloudflare Pages read) and
// dist/security-headers.json (for any other host). `vite preview` serves the same headers, so the
// policy is exercised before deploying.
//
// It also writes dist/_redirects: the app's client-side routes are served app.html (a 200 rewrite,
// the URL stays). Those hosts apply a rule only when no file matches the path, so static files keep
// being served as they are, and /api is never rewritten.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

/** Paths the React app (app.html) handles, each with its sub-paths. vite.config.ts uses the same list. */
export const APP_ROUTES = ['/login', '/register', '/workspace', '/history', '/share'];

/** The dist/_redirects rules: each app route and its sub-paths rewrite to /app.html with status 200. */
export function redirectRules() {
  return APP_ROUTES.flatMap((route) => [`${route} /app.html 200`, `${route}/* /app.html 200`]);
}

const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;

/** The 'sha256-…' sources of every inline script in the given HTML files. */
export function inlineScriptHashes(htmlFiles) {
  const hashes = new Set();
  for (const file of htmlFiles) {
    if (!existsSync(file)) continue;
    for (const [, body] of readFileSync(file, 'utf8').matchAll(INLINE_SCRIPT)) {
      if (body.trim()) hashes.add(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
    }
  }
  return [...hashes].sort();
}

/** The headers every page of the site is served with. */
export function securityHeaders(distDir, { https = true } = {}) {
  const hashes = inlineScriptHashes([join(distDir, 'index.html'), join(distDir, 'app.html')]);
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    // Monaco and React set inline styles; style attributes cannot run code.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    ...(https ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const headers = securityHeaders(dist);
  const lines = ['/*', ...Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`)];
  writeFileSync(join(dist, '_headers'), `${lines.join('\n')}\n`);
  writeFileSync(join(dist, 'security-headers.json'), `${JSON.stringify(headers, null, 2)}\n`);
  writeFileSync(join(dist, '_redirects'), `${redirectRules().join('\n')}\n`);
  console.log(`security headers and routes: dist/_headers, dist/security-headers.json and dist/_redirects (${inlineScriptHashes([join(dist, 'index.html'), join(dist, 'app.html')]).length} inline script hashes)`);
}
