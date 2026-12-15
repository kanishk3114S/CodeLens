import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { gracefulShutdown } from '../src/shutdown.js';

// The pipeline reads the server configuration on import: give it a self-contained one (no server/.env
// needed, as in CI), with execution and AI off, before loading it.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/codelens-shutdown-unused';
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('base64url');
process.env.REFRESH_TOKEN_SECRET = randomBytes(48).toString('base64url');
for (const name of ['EXECUTION_PROVIDER', 'JUDGE0_BASE_URL', 'JUDGE0_API_KEY', 'AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL']) process.env[name] = '';
const { activeAnalysisCount, drainAnalyses, resumeAnalysesForTests, startAnalysis } = await import('../src/services/analysis/pipeline.js');

function fakeServer(closesAfterMs: number) {
  const events: string[] = [];
  return {
    events,
    server: {
      close(cb?: (err?: Error) => void) {
        events.push('close');
        setTimeout(() => cb?.(), closesAfterMs);
        return this as never;
      },
      closeIdleConnections() {
        events.push('closeIdle');
      },
      closeAllConnections() {
        events.push('closeAll');
      },
    },
  };
}

test('shutdown stops accepting connections, waits for analyses in flight, then closes the database', async () => {
  const { server, events } = fakeServer(5);
  let running = true;
  setTimeout(() => (running = false), 120);
  await gracefulShutdown({
    server,
    drain: async () => {
      events.push('drain');
      while (running) await new Promise((r) => setTimeout(r, 10));
      events.push('drained');
      return 0;
    },
    disconnect: async () => void events.push('disconnect'),
    timeoutMs: 2000,
  });
  assert.deepEqual(events, ['close', 'closeIdle', 'drain', 'drained', 'disconnect']);
});

test('shutdown is bounded: work that never finishes is cut off at the deadline', async () => {
  const { server, events } = fakeServer(60_000);
  const started = Date.now();
  await gracefulShutdown({ server, drain: async (ms) => (await new Promise((r) => setTimeout(r, ms)), 1), disconnect: async () => void events.push('disconnect'), timeoutMs: 150 });
  const took = Date.now() - started;
  assert.ok(took < 1000, `took ${took} ms`);
  assert.deepEqual(events, ['close', 'closeIdle', 'closeAll', 'disconnect']);
});

test('draining refuses new analyses and waits for running ones to finish', async () => {
  const { job } = startAnalysis('drain-test-user', { language: 'python', code: 'print(1)\n', stdin: '', save: false });
  assert.ok(activeAnalysisCount() >= 1 || job.status !== 'queued');
  const left = await drainAnalyses(5000);
  assert.equal(left, 0);
  assert.equal(activeAnalysisCount(), 0);
  assert.throws(
    () => startAnalysis('drain-test-user', { language: 'python', code: 'print(2)\n', stdin: '', save: false }),
    (e: { status?: number; code?: string }) => e.status === 503 && e.code === 'shutting_down',
  );
  resumeAnalysesForTests();
});
