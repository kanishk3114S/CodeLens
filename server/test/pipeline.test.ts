// The analysis pipeline with stand-in providers (no network, no database): stage independence,
// overall status, ownership, deduplication, and that source code is not kept after a job ends.
import './helpers/env.js';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setAiClientForTests } from '../src/services/ai/index.js';
import { setExecutionProviderForTests } from '../src/services/execution/index.js';
import { getAnalysis, startAnalysis, waitForAnalysis } from '../src/services/analysis/pipeline.js';
import { AppError } from '../src/utils/errors.js';
import { executionResult, fakeAiClient, reviewOutput } from './helpers/fakes.js';

afterEach(() => {
  setAiClientForTests(null);
  setExecutionProviderForTests(null);
});

const CODE = 'def f(xs):\n    return sum(xs)\nprint(f([1, 2]))';
let n = 0;
const input = (over = {}) => ({ language: 'python' as const, code: `${CODE}\n# ${n++}`, stdin: '', save: false, ...over });
const provider = (run: () => Promise<ReturnType<typeof executionResult>>) => ({
  name: 'fake',
  languages: async () => [],
  run,
});

async function finished(userId: string, id: string) {
  await waitForAnalysis(id);
  return getAnalysis(userId, id)!;
}

test('nothing configured: execution and AI skipped honestly, complexity done, overall partial, no score', async () => {
  const { job } = startAnalysis('u1', input());
  const r = await finished('u1', job.id);
  assert.equal(r.status, 'partial');
  assert.equal(r.stages.execution.status, 'skipped');
  assert.equal(r.stages.execution.error?.code, 'execution_unconfigured');
  assert.equal(r.stages.complexity.status, 'completed');
  assert.equal(r.stages.ai.status, 'skipped');
  assert.equal(r.score?.status, 'unavailable');
  assert.equal(r.history.status, 'not_requested');
});

test('everything works: completed, AI sees the run, score available', async () => {
  const ai = fakeAiClient([reviewOutput()]);
  setAiClientForTests(ai.client);
  setExecutionProviderForTests(provider(async () => executionResult()));
  const { job } = startAnalysis('u1', input());
  const r = await finished('u1', job.id);
  assert.equal(r.status, 'completed');
  assert.equal(r.score?.status, 'available');
  assert.match(ai.calls[0].user, /status: success/);
});

test('execution provider failure does not hide the analysis or the review', async () => {
  setAiClientForTests(fakeAiClient([reviewOutput()]).client);
  setExecutionProviderForTests(provider(async () => { throw new AppError(503, 'execution_unavailable', 'down'); }));
  const { job } = startAnalysis('u1', input());
  const r = await finished('u1', job.id);
  assert.equal(r.status, 'partial');
  assert.equal(r.stages.execution.status, 'failed');
  assert.equal(r.stages.execution.error?.code, 'execution_unavailable');
  assert.equal(r.stages.ai.status, 'completed');
  assert.equal(r.score?.status, 'provisional');
});

test('a compile error is a completed run with that status, separate from the overall status', async () => {
  setAiClientForTests(fakeAiClient([reviewOutput()]).client);
  setExecutionProviderForTests(provider(async () => executionResult({ status: 'compilation_error', stdout: '' })));
  const r = await finished('u1', startAnalysis('u1', input()).job.id);
  assert.equal(r.stages.execution.status, 'completed');
  assert.equal(r.stages.execution.data?.status, 'compilation_error');
  assert.equal(r.status, 'completed');
});

test('AI failure: partial, the rest intact, score unavailable', async () => {
  setAiClientForTests(fakeAiClient([{ bad: 1 }]).client);
  setExecutionProviderForTests(provider(async () => executionResult()));
  const r = await finished('u1', startAnalysis('u1', input()).job.id);
  assert.equal(r.status, 'partial');
  assert.equal(r.stages.ai.error?.code, 'ai_invalid_output');
  assert.equal(r.stages.execution.status, 'completed');
  assert.equal(r.score?.overall, null);
});

test('another user cannot read a job; an identical resubmission reuses the running one', async () => {
  let release!: () => void;
  setExecutionProviderForTests(provider(() => new Promise((res) => { release = () => res(executionResult()); })));
  const same = input();
  const first = startAnalysis('u2', same);
  const second = startAnalysis('u2', same);
  assert.equal(second.reused, true);
  assert.equal(second.job.id, first.job.id);
  assert.equal(getAnalysis('someone-else', first.job.id), null);
  await new Promise((r) => setTimeout(r, 20));
  release();
  await waitForAnalysis(first.job.id);
});

test('at most two analyses run per user at once', async () => {
  const releases: Array<() => void> = [];
  setExecutionProviderForTests(provider(() => new Promise((res) => { releases.push(() => res(executionResult())); })));
  const a = startAnalysis('u3', input());
  const b = startAnalysis('u3', input());
  assert.throws(() => startAnalysis('u3', input()), (e: unknown) => e instanceof AppError && e.code === 'analysis_busy');
  await new Promise((r) => setTimeout(r, 20));
  releases.forEach((r) => r());
  await Promise.all([waitForAnalysis(a.job.id), waitForAnalysis(b.job.id)]);
});

test('the public job never carries the source code', async () => {
  const r = await finished('u1', startAnalysis('u1', input()).job.id);
  assert.equal(JSON.stringify(r).includes('return sum(xs)'), false);
});
