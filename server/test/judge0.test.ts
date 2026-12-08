// The Judge0 adapter against a stand-in Judge0 (global fetch replaced): how each Judge0 answer maps to
// an execution result, and how provider failures surface. No real code is executed by these tests.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { Judge0Provider } from '../src/services/execution/judge0.js';
import { AppError } from '../src/utils/errors.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const LANGS = [{ id: 54 }, { id: 71 }, { id: 62 }, { id: 63 }];

interface Seen {
  url: string;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
}

/** Answers /languages, and every submission with `submission` (or the result of calling it). */
function fakeJudge0(submission: unknown | ((n: number) => unknown), opts: { languages?: unknown; status?: number } = {}) {
  const seen: Seen[] = [];
  let n = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null, headers: (init?.headers ?? {}) as Record<string, string> });
    if (opts.status) return new Response('{}', { status: opts.status });
    const payload = url.endsWith('/languages') ? (opts.languages ?? LANGS) : typeof submission === 'function' ? (submission as (n: number) => unknown)(n++) : submission;
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return seen;
}

const run = (code = 'print(1)', stdin = '', language: 'python' | 'cpp' = 'python') =>
  new Judge0Provider('http://judge0.test', 'secret-token').run({ language, code, stdin });

test('a successful run returns real stdout, time and memory, and sends limits with no network', async () => {
  const seen = fakeJudge0({ status: { id: 3, description: 'Accepted' }, stdout: b64('42\n'), time: '0.012', memory: 3456 });
  const r = await run('print(int(input()) * 2)', '21\n');
  assert.equal(r.status, 'success');
  assert.equal(r.stdout, '42\n');
  assert.equal(r.timeMs, 12);
  assert.equal(r.memoryKb, 3456);
  const sub = seen.find((s) => s.url.includes('/submissions'))!;
  assert.equal(sub.body!.language_id, 71);
  assert.equal(Buffer.from(String(sub.body!.stdin), 'base64').toString(), '21\n', 'stdin is passed through');
  assert.equal(sub.body!.enable_network, false);
  assert.equal(sub.body!.cpu_time_limit, 5);
  assert.equal(sub.body!.memory_limit, 256000);
  assert.equal(sub.headers['x-auth-token'], 'secret-token');
});

test('a compilation error returns the real compiler diagnostics', async () => {
  fakeJudge0({ status: { id: 6, description: 'Compilation Error' }, compile_output: b64("main.cpp:1:1: error: expected ';'") });
  const r = await run('int main() { return 0 }', '', 'cpp');
  assert.equal(r.status, 'compilation_error');
  assert.match(r.compileOutput, /expected ';'/);
  assert.equal(r.stdout, '');
});

test('a runtime error keeps the status and stderr', async () => {
  fakeJudge0({ status: { id: 11, description: 'Runtime Error (NZEC)' }, stderr: b64('ZeroDivisionError: division by zero'), memory: 9000 });
  const r = await run('print(1/0)');
  assert.equal(r.status, 'runtime_error');
  assert.equal(r.statusDescription, 'Runtime Error (NZEC)');
  assert.match(r.stderr, /ZeroDivisionError/);
});

test('a time limit is reported as time_limit_exceeded', async () => {
  fakeJudge0({ status: { id: 5, description: 'Time Limit Exceeded' }, time: '5.001' });
  assert.equal((await run('while True: pass')).status, 'time_limit_exceeded');
});

test('a run that uses the whole memory budget is reported as memory_limit_exceeded', async () => {
  fakeJudge0({ status: { id: 11, description: 'Runtime Error (NZEC)' }, memory: 255_900 });
  assert.equal((await run('x = [0] * 10**10')).status, 'memory_limit_exceeded');
});

test('a program that prints nothing is a success with empty output, not an error', async () => {
  fakeJudge0({ status: { id: 3, description: 'Accepted' }, stdout: null, time: '0.001', memory: 100 });
  const r = await run('pass');
  assert.equal(r.status, 'success');
  assert.equal(r.stdout, '');
});

test('output beyond 64 KB is cut and flagged', async () => {
  fakeJudge0({ status: { id: 3, description: 'Accepted' }, stdout: b64('x'.repeat(70 * 1024)) });
  const r = await run();
  assert.equal(r.truncated, true);
  assert.equal(Buffer.byteLength(r.stdout), 64 * 1024);
});

test('an instance that answers with a token is polled until the run finishes', async () => {
  fakeJudge0((n: number) => (n === 0 ? { token: 'abc' } : n < 2 ? { token: 'abc', status: { id: 2, description: 'Processing' } } : { token: 'abc', status: { id: 3, description: 'Accepted' }, stdout: b64('ok') }));
  const r = await run();
  assert.equal(r.status, 'success');
  assert.equal(r.stdout, 'ok');
});

test('a language the instance does not offer is refused before submitting', async () => {
  const seen = fakeJudge0({}, { languages: [{ id: 71 }] });
  await assert.rejects(run('int main(){}', '', 'cpp'), (e: unknown) => e instanceof AppError && e.code === 'language_unavailable');
  assert.ok(!seen.some((s) => s.url.includes('/submissions')));
});

test('an unreachable provider is a 503 execution_unavailable, never a fabricated result', async () => {
  globalThis.fetch = (async () => {
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  await assert.rejects(run(), (e: unknown) => e instanceof AppError && e.status === 503 && e.code === 'execution_unavailable');
});

test('rejected credentials are reported as a provider problem, not a coding error', async () => {
  fakeJudge0({}, { status: 401 });
  await assert.rejects(run(), (e: unknown) => e instanceof AppError && e.code === 'execution_auth_failed');
});
