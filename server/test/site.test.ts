// One-service deployment: the API process serves the built client. A small fake build in a temp
// folder stands in for client/dist, so these tests do not depend on the client having been built.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/codelens-site-unused';
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('base64url');
process.env.REFRESH_TOKEN_SECRET = randomBytes(48).toString('base64url');
for (const name of ['EXECUTION_PROVIDER', 'JUDGE0_BASE_URL', 'JUDGE0_API_KEY', 'AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL']) process.env[name] = '';
const { createApp } = await import('../src/app.js');
const { loadSite } = await import('../src/site.js');

const SITE_CSP = "default-src 'self'; script-src 'self' 'sha256-abc='; frame-ancestors 'none'";
const dist = mkdtempSync(join(tmpdir(), 'codelens-site-'));
let server: Server;
let base = '';

before(async () => {
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>landing</title>');
  writeFileSync(join(dist, 'app.html'), '<!doctype html><title>app</title>');
  writeFileSync(join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(dist, 'assets', 'main-BD_wMfun.js'), 'console.log(1)');
  writeFileSync(join(dist, '.secret'), 'hidden');
  writeFileSync(join(dist, '_headers'), '/*\n  X-Test: 1\n');
  writeFileSync(join(dist, 'security-headers.json'), JSON.stringify({ 'Content-Security-Policy': SITE_CSP, 'X-Frame-Options': 'DENY' }));
  writeFileSync(join(dist, '_redirects'), ['/login', '/workspace', '/share'].flatMap((r) => [`${r} /app.html 200`, `${r}/* /app.html 200`]).join('\n'));
  server = createApp(loadSite(dist)).listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

after(() => {
  server?.close();
  rmSync(dist, { recursive: true, force: true });
});

const get = (path: string, init?: RequestInit) => fetch(`${base}${path}`, { redirect: 'manual', ...init });

test('site: the landing page and every app route are served with the site headers and revalidated', async () => {
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /landing/);
  assert.equal(home.headers.get('content-security-policy'), SITE_CSP);
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal(home.headers.get('cache-control'), 'no-cache');
  for (const path of ['/login', '/workspace', '/workspace/', '/share/dxPTN8y1FYGP5ge5xkfA_PIwnCSq_O-3fIvPtol1iMM']) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /<title>app<\/title>/, path);
    assert.equal(res.headers.get('content-security-policy'), SITE_CSP, path);
    assert.equal(res.headers.get('cache-control'), 'no-cache', path);
  }
  // a route name that merely starts like one is not an app route
  assert.equal((await get('/loginx')).status, 404);
});

test('site: hashed assets are cached for a year; other files briefly; HEAD works', async () => {
  const asset = await get('/assets/main-BD_wMfun.js');
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(asset.headers.get('content-security-policy'), SITE_CSP);
  const icon = await get('/favicon.svg', { method: 'HEAD' });
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('cache-control'), 'public, max-age=3600');
});

test('site: build-only files, dotfiles, unknown paths and traversal attempts are a plain 404', async () => {
  for (const path of ['/_headers', '/_redirects', '/security-headers.json', '/.secret', '/nope', '/assets', '/assets/', '/%2e%2e/package.json', '/..%2fpackage.json']) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
    assert.equal(await res.text(), 'Not found', path);
    assert.equal(res.headers.get('content-security-policy'), SITE_CSP, path);
  }
});

test('site: /api keeps the API behaviour and headers; other methods never reach the files', async () => {
  const missing = await get('/api/v1/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'not_found');
  assert.match(missing.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  const caps = await get('/api/v1/capabilities');
  assert.equal(caps.status, 200);
  assert.match(caps.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  const post = await get('/workspace', { method: 'POST' });
  assert.equal(post.status, 404);
  assert.equal((await post.json()).error.code, 'not_found');
});

test('site: an incomplete build is refused with a message that says what to run', () => {
  const empty = mkdtempSync(join(tmpdir(), 'codelens-empty-'));
  try {
    assert.throws(() => loadSite(empty), /missing index\.html, app\.html, security-headers\.json, _redirects.*npm run build/);
    writeFileSync(join(empty, 'index.html'), 'x');
    writeFileSync(join(empty, 'app.html'), 'x');
    writeFileSync(join(empty, 'security-headers.json'), '{}');
    writeFileSync(join(empty, '_redirects'), '/login /app.html 200');
    assert.throws(() => loadSite(empty), /no Content-Security-Policy/);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
