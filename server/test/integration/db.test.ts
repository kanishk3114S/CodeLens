// Integration tests against a real MongoDB (opt-in): npm run test:integration
//
// Uses MONGODB_URI from server/.env but a separate database, codelens_integration_test, so real data
// is never read or written. Every account it creates has a random @example.test address, and every
// document it creates (users, refresh tokens, history) is deleted at the end, even when a test fails.
// Execution and AI are switched off: these tests cover auth, ownership and history integrity.
process.env.NODE_ENV = 'test';
for (const name of ['EXECUTION_PROVIDER', 'JUDGE0_BASE_URL', 'JUDGE0_API_KEY', 'AI_PROVIDER', 'AI_API_KEY']) process.env[name] = '';

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

const DB_NAME = 'codelens_integration_test';
const ORIGIN = 'http://localhost:5173';

let server: Server;
let base = '';
const createdEmails: string[] = [];

interface Account {
  email: string;
  token: string;
  cookie: string;
  id: string;
}

before(async () => {
  const { env } = await import('../../src/config/env.js');
  process.env.CLIENT_ORIGIN = env.CLIENT_ORIGIN;
  await mongoose.connect(env.MONGODB_URI, { dbName: DB_NAME, serverSelectionTimeoutMS: 10_000 });
  const { AnalysisHistory } = await import('../../src/models/AnalysisHistory.js');
  const { User } = await import('../../src/models/User.js');
  const { RefreshToken } = await import('../../src/models/RefreshToken.js');
  await Promise.all([AnalysisHistory.syncIndexes(), User.syncIndexes(), RefreshToken.syncIndexes()]);
  const { createApp } = await import('../../src/app.js');
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  try {
    const { User } = await import('../../src/models/User.js');
    const { AnalysisHistory } = await import('../../src/models/AnalysisHistory.js');
    const { RefreshToken } = await import('../../src/models/RefreshToken.js');
    const users = await User.find({ email: mongoose.trusted({ $in: createdEmails }) }).select('_id').lean();
    const ids = users.map((u) => u._id);
    await AnalysisHistory.deleteMany({ userId: mongoose.trusted({ $in: ids }) });
    await RefreshToken.deleteMany({ userId: mongoose.trusted({ $in: ids }) });
    await User.deleteMany({ _id: mongoose.trusted({ $in: ids }) });
    assert.equal(await User.countDocuments({ email: mongoose.trusted({ $in: createdEmails }) }), 0, 'every test account was removed');
  } finally {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await mongoose.disconnect();
  }
});

async function call(path: string, init: RequestInit & { token?: string; cookie?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
  if (init.cookie) headers.set('Cookie', init.cookie);
  const res = await fetch(`${base}${path}`, { ...init, headers });
  const text = await res.text();
  const setCookie = res.headers.get('set-cookie') ?? '';
  return { status: res.status, body: text ? JSON.parse(text) : null, cookie: /cl_refresh=([^;]*)/.exec(setCookie)?.[1] ?? null };
}

async function register(): Promise<Account> {
  const email = `it-${randomBytes(6).toString('hex')}@example.test`;
  createdEmails.push(email);
  const r = await call('/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Integration', email, password: `pw-${randomBytes(6).toString('hex')}1` }) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { email, token: r.body.accessToken, cookie: `cl_refresh=${r.cookie}`, id: r.body.user.id };
}

async function analyzeAndSave(a: Account, code: string, key?: string) {
  const headers: Record<string, string> = key ? { 'Idempotency-Key': key } : {};
  const r = await call('/analysis', { method: 'POST', token: a.token, headers, body: JSON.stringify({ language: 'python', code, stdin: '', save: true }) });
  assert.ok(r.status === 202 || r.status === 200, JSON.stringify(r.body));
  const id = r.body.analysis.id as string;
  for (let i = 0; i < 100; i++) {
    const p = await call(`/analysis/${id}`, { token: a.token });
    if (!['queued', 'running'].includes(p.body.analysis.status)) return p.body.analysis;
    await new Promise((res) => setTimeout(res, 50));
  }
  throw new Error('analysis did not finish');
}

test('history has the ownership indexes it relies on', async () => {
  const { AnalysisHistory } = await import('../../src/models/AnalysisHistory.js');
  const names = (await AnalysisHistory.collection.indexes()).map((i) => JSON.stringify(i.key));
  assert.ok(names.includes(JSON.stringify({ userId: 1, createdAt: -1 })));
  assert.ok(names.includes(JSON.stringify({ userId: 1, language: 1, createdAt: -1 })));
});

test('saving, listing and reading are scoped to the owner; another user sees a 404', async () => {
  const a = await register();
  const b = await register();
  const job = await analyzeAndSave(a, 'def f(xs):\n    return sum(xs)\n');
  assert.equal(job.history.status, 'saved');
  const sessionId = job.history.sessionId as string;

  const mine = await call('/sessions', { token: a.token });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.sessions.some((s: { id: string }) => s.id === sessionId));
  const theirs = await call('/sessions', { token: b.token });
  assert.ok(!theirs.body.sessions.some((s: { id: string }) => s.id === sessionId));

  for (const [method, body] of [['GET', undefined], ['PATCH', JSON.stringify({ title: 'stolen' })], ['DELETE', undefined]] as const) {
    const r = await call(`/sessions/${sessionId}`, { method, token: b.token, body });
    assert.equal(r.status, 404, `${method} by another user`);
  }
  const still = await call(`/sessions/${sessionId}`, { token: a.token });
  assert.equal(still.status, 200);
  assert.notEqual(still.body.session.title, 'stolen');
});

test('a retried save with the same Idempotency-Key creates one history record', async () => {
  const a = await register();
  const code = `def g(xs):\n    return max(xs)\n# ${randomBytes(4).toString('hex')}\n`;
  const first = await analyzeAndSave(a, code, 'retry-key-0001');
  const second = await analyzeAndSave(a, code, 'retry-key-0001');
  assert.equal(second.id, first.id);
  const list = await call('/sessions', { token: a.token });
  assert.equal(list.body.sessions.length, 1);
});

test('unauthenticated, forged and expired access tokens are refused', async () => {
  const { env } = await import('../../src/config/env.js');
  const a = await register();
  assert.equal((await call('/sessions')).status, 401);
  assert.equal((await call('/sessions', { token: 'not-a-jwt' })).status, 401);
  const forged = jwt.sign({ tv: 0 }, 'some-other-secret-that-is-long-enough-000', { subject: a.id, expiresIn: 60 });
  assert.equal((await call('/sessions', { token: forged })).status, 401);
  const expired = jwt.sign({ tv: 0 }, env.JWT_ACCESS_SECRET, { algorithm: 'HS256', subject: a.id, expiresIn: -10 });
  assert.equal((await call('/sessions', { token: expired })).status, 401);
  assert.equal((await call('/sessions', { token: a.token })).status, 200);
});

test('refresh rotates the cookie; reusing an old one signs the whole family out', async () => {
  const a = await register();
  const first = await call('/auth/refresh', { method: 'POST', cookie: a.cookie, headers: { Origin: ORIGIN } });
  assert.equal(first.status, 200);
  assert.ok(first.cookie && `cl_refresh=${first.cookie}` !== a.cookie, 'a new refresh cookie is issued');
  const reuse = await call('/auth/refresh', { method: 'POST', cookie: a.cookie, headers: { Origin: ORIGIN } });
  assert.equal(reuse.status, 401, 'the rotated-out cookie no longer works');
  const after = await call('/auth/refresh', { method: 'POST', cookie: `cl_refresh=${first.cookie}`, headers: { Origin: ORIGIN } });
  assert.equal(after.status, 401, 'reuse detection revoked the newer cookie too');
});

test('logout-all revokes existing access tokens and refresh cookies', async () => {
  const a = await register();
  assert.equal((await call('/auth/logout-all', { method: 'POST', token: a.token })).status, 204);
  assert.equal((await call('/sessions', { token: a.token })).status, 401);
  assert.equal((await call('/auth/refresh', { method: 'POST', cookie: a.cookie, headers: { Origin: ORIGIN } })).status, 401);
});

test('deleting a session removes it for good', async () => {
  const a = await register();
  const job = await analyzeAndSave(a, 'print(1)\n');
  const id = job.history.sessionId as string;
  assert.equal((await call(`/sessions/${id}`, { method: 'DELETE', token: a.token })).status, 204);
  assert.equal((await call(`/sessions/${id}`, { token: a.token })).status, 404);
  assert.equal((await call(`/sessions/${id}`, { method: 'DELETE', token: a.token })).status, 404);
});

test('an unsaved analysis leaves no history record', async () => {
  const a = await register();
  const r = await call('/analysis', { method: 'POST', token: a.token, body: JSON.stringify({ language: 'python', code: 'print(2)\n', stdin: '', save: false }) });
  assert.equal(r.status, 202);
  for (let i = 0; i < 100; i++) {
    const p = await call(`/analysis/${r.body.analysis.id}`, { token: a.token });
    if (!['queued', 'running'].includes(p.body.analysis.status)) break;
    await new Promise((res) => setTimeout(res, 50));
  }
  const list = await call('/sessions', { token: a.token });
  assert.equal(list.body.sessions.length, 0);
});
