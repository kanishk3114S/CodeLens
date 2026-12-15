// Integration tests for Phase 4 against a real MongoDB (opt-in): npm run test:integration
//
// Same isolation as db.test.ts: MONGODB_URI from server/.env, but the separate database
// codelens_integration_test; random @example.test accounts; everything created is deleted at the end.
// Execution goes to a stand-in provider (tests only), so benchmarks and test runs exercise the real
// routes, validation, ownership and persistence without a Judge0 instance (it prints the input's length).
// AI stays unconfigured.
process.env.NODE_ENV = 'test';
for (const name of ['EXECUTION_PROVIDER', 'JUDGE0_BASE_URL', 'JUDGE0_API_KEY', 'AI_PROVIDER', 'AI_API_KEY']) process.env[name] = '';

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { fakeProvider } from '../helpers/fakes.js';

const DB_NAME = 'codelens_integration_test';

let server: Server;
let base = '';
const createdEmails: string[] = [];

before(async () => {
  const { env } = await import('../../src/config/env.js');
  process.env.CLIENT_ORIGIN = env.CLIENT_ORIGIN;
  await mongoose.connect(env.MONGODB_URI, { dbName: DB_NAME, serverSelectionTimeoutMS: 10_000 });
  const models = await Promise.all([
    import('../../src/models/User.js'),
    import('../../src/models/RefreshToken.js'),
    import('../../src/models/AnalysisHistory.js'),
    import('../../src/models/CodeVersion.js'),
    import('../../src/models/BenchmarkRun.js'),
  ]);
  await Promise.all([models[0].User.syncIndexes(), models[1].RefreshToken.syncIndexes(), models[2].AnalysisHistory.syncIndexes(), models[3].CodeVersion.syncIndexes(), models[4].BenchmarkRun.syncIndexes()]);
  const { setExecutionProviderForTests } = await import('../../src/services/execution/index.js');
  setExecutionProviderForTests(fakeProvider((r) => ({ stdout: `${r.stdin.length}\n`, timeMs: 20 + Math.round(r.stdin.length / 50), memoryKb: 9000, runtime: 'Python 3.8.1' })).provider as never);
  const { createApp } = await import('../../src/app.js');
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  try {
    const { User } = await import('../../src/models/User.js');
    const { RefreshToken } = await import('../../src/models/RefreshToken.js');
    const { AnalysisHistory } = await import('../../src/models/AnalysisHistory.js');
    const { CodeVersion } = await import('../../src/models/CodeVersion.js');
    const { BenchmarkRun } = await import('../../src/models/BenchmarkRun.js');
    const ids = (await User.find({ email: mongoose.trusted({ $in: createdEmails }) }).select('_id').lean()).map((u) => u._id);
    const byUser = { userId: mongoose.trusted({ $in: ids }) };
    await Promise.all([BenchmarkRun.deleteMany(byUser), CodeVersion.deleteMany(byUser), AnalysisHistory.deleteMany(byUser), RefreshToken.deleteMany(byUser)]);
    await User.deleteMany({ _id: mongoose.trusted({ $in: ids }) });
    assert.equal(await CodeVersion.countDocuments(byUser), 0, 'every test version was removed');
  } finally {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await mongoose.disconnect();
  }
});

async function call(path: string, init: RequestInit & { token?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
  const res = await fetch(`${base}${path}`, { ...init, headers });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

async function register(): Promise<{ token: string }> {
  const email = `it4-${randomBytes(6).toString('hex')}@example.test`;
  createdEmails.push(email);
  const r = await call('/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Integration', email, password: `pw-${randomBytes(6).toString('hex')}1` }) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { token: r.body.accessToken };
}

const QUADRATIC = 'n = int(input())\nxs = list(map(int, input().split()))\nc = 0\nfor i in range(n):\n    for j in range(n):\n        c += xs[i] * xs[j]\nprint(c)\n';
const LINEAR = 'n = int(input())\nxs = list(map(int, input().split()))\nprint(sum(xs) ** 2)\n';

const save = (token: string, label: string, code: string, extra: Record<string, unknown> = {}) =>
  call('/versions', { method: 'POST', token, body: JSON.stringify({ label, language: 'python', code, stdin: '3\n1 2 3\n', ...extra }) });

test('versions: save, list, open, rename and delete, all with the analyzer’s own estimate', async () => {
  const a = await register();
  const v1 = await save(a.token, 'First try', QUADRATIC, { note: 'nested loops' });
  assert.equal(v1.status, 201);
  assert.equal(v1.body.version.timeComplexity, 'O(n²)');
  const v2 = await save(a.token, 'Faster', LINEAR, { origin: 'playground' });
  assert.equal(v2.body.version.timeComplexity, 'O(n)');

  const list = await call('/versions', { token: a.token });
  assert.deepEqual(list.body.versions.map((v: { label: string }) => v.label), ['Faster', 'First try']);
  assert.ok(!('sourceCode' in list.body.versions[0]), 'the list carries summaries, not source');

  const open = await call(`/versions/${v1.body.version.id}`, { token: a.token });
  assert.equal(open.body.version.sourceCode, QUADRATIC, 'restoring gives back exactly the saved code');
  assert.equal(open.body.version.stdin, '3\n1 2 3\n');

  const renamed = await call(`/versions/${v1.body.version.id}`, { method: 'PATCH', token: a.token, body: JSON.stringify({ label: 'Baseline' }) });
  assert.equal(renamed.body.version.label, 'Baseline');

  assert.equal((await call(`/versions/${v2.body.version.id}`, { method: 'DELETE', token: a.token })).status, 204);
  assert.equal((await call(`/versions/${v2.body.version.id}`, { token: a.token })).status, 404);
});

test('versions: another user can neither see, change, delete nor compare them', async () => {
  const a = await register();
  const b = await register();
  const v = (await save(a.token, 'Private', QUADRATIC)).body.version.id as string;
  const w = (await save(a.token, 'Private 2', LINEAR)).body.version.id as string;
  assert.equal((await call('/versions', { token: b.token })).body.versions.length, 0);
  for (const [method, body] of [['GET', undefined], ['PATCH', JSON.stringify({ label: 'stolen' })], ['DELETE', undefined]] as const) {
    assert.equal((await call(`/versions/${v}`, { method, token: b.token, body })).status, 404, `${method} by another user`);
  }
  const mine = (await save(b.token, 'Mine', LINEAR)).body.version.id as string;
  assert.equal((await call('/versions/compare', { method: 'POST', token: b.token, body: JSON.stringify({ baseId: v, targetId: mine }) })).status, 404);
  assert.equal((await call(`/versions/${v}`, { token: a.token })).body.version.label, 'Private');
  assert.equal((await call('/versions/compare', { method: 'POST', token: a.token, body: JSON.stringify({ baseId: v, targetId: w }) })).status, 200);
});

test('versions: compare reports the diff and the complexity improvement; no AI summary unless asked', async () => {
  const a = await register();
  const v1 = (await save(a.token, 'v1', QUADRATIC)).body.version.id as string;
  const v2 = (await save(a.token, 'v2', LINEAR)).body.version.id as string;
  const r = await call('/versions/compare', { method: 'POST', token: a.token, body: JSON.stringify({ baseId: v1, targetId: v2 }) });
  assert.equal(r.status, 200);
  assert.equal(r.body.comparison.complexity.time.change, 'better');
  assert.equal(r.body.comparison.improvements[0].kind, 'time_complexity');
  assert.ok(r.body.comparison.diff.added > 0);
  assert.equal(r.body.summary.status, 'not_requested');
  const s = await call('/versions/compare', { method: 'POST', token: a.token, body: JSON.stringify({ baseId: v1, targetId: v2, summarize: true }) });
  assert.equal(s.body.summary.status, 'failed');
  assert.equal(s.body.summary.error.code, 'ai_unconfigured');
});

test('versions: compare counts against the AI limits only when an AI summary is actually requested from the provider', async () => {
  const { setXaiFetchForTests } = await import('../../src/services/ai/structured.js');
  // the hourly (w=3600) and daily (w=86400) AI limits announce themselves when they count a request
  const countedByAi = (r: { headers: Headers }) => /w=(3600|86400)\b/.test(r.headers.get('ratelimit-policy') ?? '');
  const a = await register();
  const b = await register();
  const v1 = (await save(a.token, 'v1', QUADRATIC)).body.version.id as string;
  const v2 = (await save(a.token, 'v2', LINEAR)).body.version.id as string;
  const same = (await save(a.token, 'same', QUADRATIC)).body.version.id as string;
  const js = (await save(a.token, 'js', 'console.log(1)\n', { language: 'javascript' })).body.version.id as string;
  const compare = (token: string, body: unknown) => call('/versions/compare', { method: 'POST', token, body: JSON.stringify(body) });
  let aiCalls = 0;
  const groq = async () => {
    aiCalls++;
    return new Response(JSON.stringify({ model: 'openai/gpt-oss-120b', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ overall: 'Replaces the nested loop with a single pass.', changes: [], limitations: [] }) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  setXaiFetchForTests(groq, 'groq');
  try {
    const refused = [
      [await compare(a.token, { baseId: 'nope', targetId: v2, summarize: true }), 400],
      [await compare(a.token, { baseId: v1, targetId: v1, summarize: true }), 400],
      [await compare(b.token, { baseId: v1, targetId: v2, summarize: true }), 404],
      [await compare(a.token, { baseId: v1, targetId: js, summarize: true }), 422],
    ] as const;
    for (const [r, status] of refused) {
      assert.equal(r.status, status, JSON.stringify(r.body));
      assert.equal(countedByAi(r), false, `a ${status} must not count against the AI limits`);
    }
    // identical code: nothing to summarise, so no AI request and nothing counted
    const nothing = await compare(a.token, { baseId: v1, targetId: same, summarize: true });
    assert.equal(nothing.body.summary.error.code, 'no_changes');
    assert.equal(countedByAi(nothing), false);
    // without summarize: never counted
    assert.equal(countedByAi(await compare(a.token, { baseId: v1, targetId: v2 })), false);
    assert.equal(aiCalls, 0);
    // a real summary: counted once, and the AI was called
    const ok = await compare(a.token, { baseId: v1, targetId: v2, summarize: true });
    assert.equal(ok.status, 200);
    assert.equal(countedByAi(ok), true);
    assert.equal(ok.body.summary.status, 'completed', JSON.stringify(ok.body.summary));
    assert.equal(aiCalls, 1);
  } finally {
    setXaiFetchForTests(null);
  }
});

test('versions: deleting a version never deletes history; a mismatched analysis cannot be attached', async () => {
  const { AnalysisHistory } = await import('../../src/models/AnalysisHistory.js');
  const a = await register();
  const me = await call('/auth/me', { token: a.token });
  const h = await AnalysisHistory.create({ userId: me.body.user.id, title: 'kept', language: 'python', sourceCode: QUADRATIC, stdin: '' });
  const bad = await save(a.token, 'x', LINEAR, { analysisId: String(h._id) });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.error.code, 'analysis_mismatch');
  const good = await save(a.token, 'linked', QUADRATIC, { analysisId: String(h._id), stdin: '' });
  assert.equal(good.status, 201);
  assert.equal(good.body.version.analysisId, String(h._id));
  await call(`/versions/${good.body.version.id}`, { method: 'DELETE', token: a.token });
  assert.ok(await AnalysisHistory.findById(h._id), 'the history entry is untouched');
});

test('benchmarks: run through the provider, save only to a version with the same code, compare as comparable', async () => {
  const a = await register();
  const v1 = (await save(a.token, 'v1', QUADRATIC)).body.version.id as string;
  const v2 = (await save(a.token, 'v2', LINEAR)).body.version.id as string;
  const contract = { kind: 'integer_array', lengthLine: true, minLength: 1, maxLength: 5000, valueMin: 0, valueMax: 99 };
  const body = (code: string, versionId?: string) => JSON.stringify({ language: 'python', code, contract, profile: 'random', sizes: [100, 1000], repetitions: 2, seed: 99, versionId });

  const mismatch = await call('/benchmarks', { method: 'POST', token: a.token, body: body(LINEAR, v1) });
  assert.equal(mismatch.status, 422);
  assert.equal(mismatch.body.error.code, 'benchmark_mismatch');

  const b1 = await call('/benchmarks', { method: 'POST', token: a.token, body: body(QUADRATIC, v1) });
  assert.equal(b1.status, 200, JSON.stringify(b1.body));
  assert.ok(b1.body.savedId);
  assert.equal(b1.body.benchmark.points.length, 2);
  assert.ok(b1.body.benchmark.points.every((p: { runs: unknown[] }) => p.runs.length === 2));
  await call('/benchmarks', { method: 'POST', token: a.token, body: body(LINEAR, v2) });

  const r = await call('/versions/compare', { method: 'POST', token: a.token, body: JSON.stringify({ baseId: v1, targetId: v2 }) });
  assert.equal(r.body.comparison.benchmark.comparable, true);
  const other = await register();
  const stolen = await call('/benchmarks', { method: 'POST', token: other.token, body: body(QUADRATIC, v1) });
  assert.equal(stolen.status, 404, 'saving to another user’s version is refused');
});

test('test lab: cases run end to end, with expected outputs compared and the rest unverified', async () => {
  const a = await register();
  const r = await call('/test-lab/run', {
    method: 'POST',
    token: a.token,
    body: JSON.stringify({ language: 'python', code: LINEAR, cases: [{ id: 'a', input: '1\n5\n', expectedOutput: '4' }, { id: 'b', input: '2\n1 2\n' }] }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.run.results.map((x: { correctness: string }) => x.correctness), ['matches_expected', 'not_verified']);
  assert.equal(r.body.run.mode, 'mixed');
  const tooMany = await call('/test-lab/run', { method: 'POST', token: a.token, body: JSON.stringify({ language: 'python', code: LINEAR, cases: Array.from({ length: 13 }, (_, i) => ({ id: `c${i}`, input: '1\n1\n' })) }) });
  assert.equal(tooMany.status, 400);
  const bigInput = await call('/test-lab/run', { method: 'POST', token: a.token, body: JSON.stringify({ language: 'python', code: LINEAR, cases: [{ id: 'x', input: '1 '.repeat(3000) }] }) });
  assert.equal(bigInput.status, 400);
});

test('history and versions paginate with a cursor (operators survive sanitizeFilter)', async () => {
  const { AnalysisHistory } = await import('../../src/models/AnalysisHistory.js');
  const a = await register();
  const me = await call('/auth/me', { token: a.token });
  for (let i = 0; i < 3; i++) {
    await AnalysisHistory.create({ userId: me.body.user.id, title: `s${i}`, language: 'python', sourceCode: `print(${i})`, stdin: '' });
    await save(a.token, `v${i}`, `print(${i})\n`);
    await new Promise((r) => setTimeout(r, 15));
  }
  const p1 = await call('/sessions?limit=2', { token: a.token });
  assert.equal(p1.body.sessions.length, 2);
  const p2 = await call(`/sessions?limit=2&cursor=${p1.body.nextCursor}`, { token: a.token });
  assert.equal(p2.status, 200);
  assert.deepEqual(p2.body.sessions.map((s: { title: string }) => s.title), ['s0']);
  const v1 = await call('/versions?limit=2', { token: a.token });
  const v2 = await call(`/versions?limit=2&cursor=${v1.body.nextCursor}`, { token: a.token });
  assert.deepEqual(v2.body.versions.map((v: { label: string }) => v.label), ['v0']);
});
