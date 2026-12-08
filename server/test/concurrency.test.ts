// The server-wide execution gate: caps runs in flight, queues a bounded number, and fails fast
// with 503 rather than piling up requests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Gate, gated } from '../src/services/execution/concurrency.js';
import type { ExecutionProvider, ExecutionResult } from '../src/services/execution/types.js';
import { AppError } from '../src/utils/errors.js';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

test('no more than maxActive runs are in flight; the rest wait their turn', async () => {
  const gate = new Gate(2, 10, 5_000);
  let inFlight = 0;
  let peak = 0;
  const releases = Array.from({ length: 5 }, deferred);
  const runs = releases.map((d) =>
    gate.run(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await d.promise;
      inFlight--;
    }),
  );
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(gate.stats, { active: 2, queued: 3 });
  for (const d of releases) {
    d.resolve();
    await new Promise((r) => setImmediate(r));
  }
  await Promise.all(runs);
  assert.equal(peak, 2);
  assert.deepEqual(gate.stats, { active: 0, queued: 0 });
});

test('a full queue is rejected at once with 503 execution_busy', async () => {
  const gate = new Gate(1, 1, 5_000);
  const hold = deferred();
  const first = gate.run(() => hold.promise);
  const second = gate.run(async () => 'second');
  await assert.rejects(gate.run(async () => 'third'), (e: unknown) => e instanceof AppError && e.status === 503 && e.code === 'execution_busy');
  hold.resolve();
  await first;
  assert.equal(await second, 'second');
});

test('a run that waits longer than maxWaitMs gives up with 503 and leaves the queue', async () => {
  const gate = new Gate(1, 5, 20);
  const hold = deferred();
  const first = gate.run(() => hold.promise);
  await assert.rejects(gate.run(async () => 1), (e: unknown) => e instanceof AppError && e.code === 'execution_busy');
  assert.equal(gate.stats.queued, 0);
  hold.resolve();
  await first;
  assert.deepEqual(gate.stats, { active: 0, queued: 0 });
});

test('a failing run frees its slot', async () => {
  const gate = new Gate(1, 5, 1_000);
  await assert.rejects(gate.run(async () => Promise.reject(new Error('boom'))), /boom/);
  assert.equal(await gate.run(async () => 'next'), 'next');
  assert.deepEqual(gate.stats, { active: 0, queued: 0 });
});

test('gated() routes run() through the gate and leaves languages() alone', async () => {
  const gate = new Gate(1, 0, 1_000);
  const hold = deferred();
  const inner: ExecutionProvider = {
    name: 'stub',
    languages: async () => [],
    run: async () => {
      await hold.promise;
      return { status: 'success' } as ExecutionResult;
    },
  };
  const p = gated(inner, gate);
  const first = p.run({ language: 'python', code: '', stdin: '' });
  await assert.rejects(p.run({ language: 'python', code: '', stdin: '' }), (e: unknown) => e instanceof AppError && e.code === 'execution_busy');
  assert.deepEqual(await p.languages(), []);
  hold.resolve();
  assert.equal((await first).status, 'success');
});
