// HTTP smoke tests of the real Express app for every path that answers before touching MongoDB:
// health, capabilities, auth guards, origin checks, validation of the token, and error shapes.
// The database-backed flows (register, login, history ownership) need a MongoDB instance and are
// not covered here.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type { Server } from 'node:http';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/codelens-smoke-unused';
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('base64url');
process.env.REFRESH_TOKEN_SECRET = randomBytes(48).toString('base64url');
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
for (const name of ['EXECUTION_PROVIDER', 'JUDGE0_BASE_URL', 'JUDGE0_API_KEY', 'AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL']) process.env[name] = '';

let server: Server;
let base = '';

before(async () => {
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});
after(() => new Promise<void>((resolve) => server.close(() => resolve())));

const call = async (path: string, init: RequestInit = {}) => {
  const res = await fetch(`${base}${path}`, init);
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
};
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('health reports a missing database as degraded', async () => {
  const r = await call('/health');
  assert.equal(r.status, 503);
  assert.deepEqual(r.body, { status: 'degraded', database: 'disconnected' });
});

test('capabilities: four languages, execution and AI honestly unconfigured, no score', async () => {
  const r = await call('/capabilities');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.languages.map((l: { id: string }) => l.id), ['cpp', 'python', 'java', 'javascript']);
  assert.ok(r.body.languages.every((l: { executable: boolean }) => l.executable === false));
  assert.equal(r.body.execution.status, 'unconfigured');
  assert.equal(r.body.ai.status, 'unconfigured');
  assert.equal(r.body.complexity.status, 'ready');
  assert.equal(r.body.scoring.status, 'ready');
  assert.match(r.body.scoring.rubricVersion, /^rubric-/);
});

test('security headers are set and the framework is not advertised', async () => {
  const r = await call('/capabilities');
  assert.equal(r.headers.get('x-powered-by'), null);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('CORS allows only the configured origin, with credentials', async () => {
  const ok = await call('/capabilities', { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(ok.headers.get('access-control-allow-credentials'), 'true');
  const other = await call('/capabilities', { headers: { Origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

for (const path of ['/executions', '/analysis/complexity', '/analysis/ai']) {
  test(`POST ${path} requires a bearer token`, async () => {
    const r = await post(path, { language: 'cpp', code: 'int main(){}' });
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'unauthorized');
  });
}

test('history and /me require a bearer token', async () => {
  for (const path of ['/sessions', '/sessions/65f1a0c2b4d3e5f6a7b8c9d0', '/auth/me']) {
    const r = await call(path);
    assert.equal(r.status, 401, path);
  }
});

test('a forged or malformed access token is rejected', async () => {
  const forged = ['eyJhbGciOiJub25lIn0', Buffer.from(JSON.stringify({ sub: 'x', tv: 0 })).toString('base64url'), ''].join('.');
  for (const token of ['not-a-jwt', forged]) {
    const r = await call('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(r.status, 401, token);
  }
});

test('refresh without the cookie is a 401 and never a token', async () => {
  const r = await post('/auth/refresh', {}, { Origin: 'http://localhost:5173' });
  assert.equal(r.status, 401);
  assert.equal(r.body.accessToken, undefined);
});

test('refresh and logout from another origin are refused', async () => {
  for (const path of ['/auth/refresh', '/auth/logout']) {
    const r = await post(path, {}, { Origin: 'https://evil.example', Cookie: 'cl_refresh=anything' });
    assert.equal(r.status, 403, path);
  }
});

test('invalid JSON is a 400 with the error shape', async () => {
  const r = await call('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'invalid_json');
});

test('register validates every field before touching the database', async () => {
  const r = await post('/auth/register', { name: '', email: 'nope', password: 'short' });
  assert.equal(r.status, 400);
  assert.deepEqual(Object.keys(r.body.error.details).sort(), ['email', 'name', 'password']);
});

test('login validates input before touching the database', async () => {
  const r = await post('/auth/login', { email: 'not-an-email' });
  assert.equal(r.status, 400);
  assert.ok(r.body.error.details.email);
});

test('an oversized body is refused', async () => {
  const r = await post('/auth/login', { email: 'a@b.co', password: 'x'.repeat(400 * 1024) });
  assert.equal(r.status, 413);
});

test('unknown endpoints answer 404 in the error shape', async () => {
  const r = await call('/nope');
  assert.equal(r.status, 404);
  assert.equal(r.body.error.code, 'not_found');
});

test('the full analysis endpoints require authentication', async () => {
  const start = await post('/analysis', { language: 'python', code: 'print(1)' });
  assert.equal(start.status, 401);
  assert.equal(typeof start.body.error.code, 'string');
  const poll = await call('/analysis/00000000-0000-4000-8000-000000000000');
  assert.equal(poll.status, 401);
});

test('every response carries a request id; a safe caller id is echoed, an unsafe one replaced', async () => {
  const a = await call('/health');
  assert.match(a.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
  const b = await call('/health', { headers: { 'X-Request-Id': 'client-req-12345' } });
  assert.equal(b.headers.get('x-request-id'), 'client-req-12345');
  const c = await call('/health', { headers: { 'X-Request-Id': 'bad id; injected=1' } });
  assert.notEqual(c.headers.get('x-request-id'), 'bad id; injected=1');
  assert.match(c.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
});

const LAB_ROUTES: Array<[string, string]> = [
  ['POST', '/intelligence/understand'],
  ['POST', '/test-lab/generate'],
  ['POST', '/test-lab/run'],
  ['POST', '/optimization/propose'],
  ['POST', '/optimization/compare'],
  ['POST', '/benchmarks'],
  ['GET', '/versions'],
  ['POST', '/versions'],
  ['POST', '/versions/compare'],
  ['GET', '/versions/0123456789abcdef01234567'],
  ['PATCH', '/versions/0123456789abcdef01234567'],
  ['DELETE', '/versions/0123456789abcdef01234567'],
];

for (const [method, path] of LAB_ROUTES) {
  test(`Phase 4: ${method} ${path} requires a bearer token`, async () => {
    const r = await call(path, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify({ language: 'python', code: 'print(1)' }) });
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'unauthorized');
  });
}

test('Phase 4: a forged token is refused on the lab endpoints', async () => {
  const r = await post('/test-lab/run', { language: 'python', code: 'print(1)', cases: [] }, { Authorization: 'Bearer not-a-real-token' });
  assert.equal(r.status, 401);
});

test('Phase 4: an oversized lab request is refused before anything runs', async () => {
  const r = await post('/test-lab/run', { language: 'python', code: 'x'.repeat(400 * 1024), cases: [] });
  assert.equal(r.status, 413);
  assert.equal(r.body.error.code, 'payload_too_large');
});

test('Phase 4: capabilities report the lab honestly when AI and execution are unconfigured', async () => {
  const r = await call('/capabilities');
  assert.equal(r.body.lab.understanding, 'unconfigured');
  assert.equal(r.body.lab.testRuns, 'unconfigured');
  assert.equal(r.body.lab.benchmarks, 'unconfigured');
  assert.equal(r.body.lab.versions, 'ready');
  assert.equal(r.body.lab.limits.testCases, 12);
});
