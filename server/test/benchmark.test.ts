import './helpers/env.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { benchmarksComparable, planBenchmark, runBenchmark, summarizePoint, type BenchmarkRequest } from '../src/services/benchmark/benchmark.js';
import type { InputContract } from '../src/services/testlab/contract.js';
import { AppError } from '../src/utils/errors.js';
import { fakeProvider } from './helpers/fakes.js';

const ARRAY: InputContract = { kind: 'integer_array', lengthLine: true, minLength: 1, maxLength: 100_000, valueMin: 0, valueMax: 1_000_000 };
const req = (over: Partial<BenchmarkRequest> = {}): BenchmarkRequest => ({ language: 'python', code: 'print(1)', contract: ARRAY, profile: 'random', sizes: [100, 1000, 5000], repetitions: 3, seed: 42, ...over });
const rejectsWith = (fn: () => unknown, code: string) => assert.throws(fn, (e: unknown) => e instanceof AppError && e.code === code);

test('plan: sizes are sorted and deduplicated; inputs are reproducible from the seed', () => {
  const a = planBenchmark(req({ sizes: [1000, 100, 1000] }));
  assert.deepEqual(a.sizes, [100, 1000]);
  const b = planBenchmark(req({ sizes: [100, 1000] }));
  assert.deepEqual(a.inputs, b.inputs);
  assert.equal(a.seed, 42);
});

test('plan: limits on sizes, the contract range, profiles, custom formats and input size', () => {
  rejectsWith(() => planBenchmark(req({ sizes: [1, 2, 3, 4, 5, 6] })), 'invalid_sizes');
  rejectsWith(() => planBenchmark(req({ sizes: [0] })), 'invalid_sizes');
  rejectsWith(() => planBenchmark(req({ sizes: [200_000] })), 'invalid_sizes');
  rejectsWith(() => planBenchmark(req({ profile: 'value' })), 'invalid_profile');
  rejectsWith(() => planBenchmark(req({ contract: { kind: 'custom', description: 'a grid' } })), 'benchmark_unsupported');
  rejectsWith(() => planBenchmark(req({ sizes: [100_000] })), 'benchmark_input_too_large');
});

test('points: median, range and outliers come from the real runs', () => {
  const p = summarizePoint(1000, 10, [
    { status: 'success', timeMs: 40, memoryKb: 9000 },
    { status: 'success', timeMs: 44, memoryKb: 9100 },
    { status: 'success', timeMs: 120, memoryKb: 9000 },
  ]);
  assert.equal(p.status, 'measured');
  assert.equal(p.medianTimeMs, 44);
  assert.deepEqual([p.minTimeMs, p.maxTimeMs], [40, 120]);
  assert.deepEqual(p.outliers, [2]);
  assert.match(p.note!, /likely noise/);
});

test('points: missing measurements and sub-resolution times are never presented as valid', () => {
  const missing = summarizePoint(10, 5, [{ status: 'success', timeMs: null, memoryKb: null }]);
  assert.equal(missing.status, 'failed');
  assert.equal(missing.medianTimeMs, null);
  const tiny = summarizePoint(10, 5, [{ status: 'success', timeMs: 2, memoryKb: 1 }, { status: 'success', timeMs: 3, memoryKb: 1 }]);
  assert.equal(tiny.status, 'below_resolution');
  assert.match(tiny.note!, /start-up and timer resolution/);
});

test('run: repeated measurements per size, sequential, with provider context and honest notes', async () => {
  const p = fakeProvider((r) => ({ timeMs: Math.round(r.stdin.length / 100) + 20, memoryKb: 9000, runtime: 'Python 3.8.1' }));
  const b = await runBenchmark(p.provider, req());
  assert.equal(p.runs.length, 9);
  assert.equal(p.maxInFlight(), 1);
  assert.deepEqual(b.points.map((x) => x.runs.length), [3, 3, 3]);
  assert.equal(b.comparable, true);
  assert.equal(b.runtime, 'Python 3.8.1');
  assert.ok(b.reliabilityNotes.some((n) => /not a proof of any Big-O/.test(n)));
  assert.equal(b.codeHash.length, 64);
  assert.ok(!('fit' in b) && !('estimatedComplexity' in b), 'no curve fit and no Big-O from measurements');
});

test('run: a failing size stops the larger ones, and the benchmark is not comparable', async () => {
  const p = fakeProvider((r) => (r.stdin.length > 3000 ? { status: 'time_limit_exceeded', timeMs: 5000 } : { timeMs: 30 }));
  const b = await runBenchmark(p.provider, req());
  assert.deepEqual(b.points.map((x) => x.status), ['measured', 'failed', 'skipped']);
  assert.equal(b.points[1].runs.length, 1, 'a failed run is not repeated');
  assert.equal(b.comparable, false);
});

test('run: JIT runtimes and single repetitions carry their caveats', async () => {
  const p = fakeProvider(() => ({ timeMs: 50 }));
  const b = await runBenchmark(p.provider, req({ language: 'java', repetitions: 1, sizes: [10] }));
  assert.ok(b.reliabilityNotes.some((n) => /just in time/.test(n)));
  assert.ok(b.reliabilityNotes.some((n) => /one run per size/.test(n)));
});

test('comparability: identical inputs and environment only', () => {
  const base = { contract: ARRAY, profile: 'random' as const, seed: 1, sizes: [10, 20], repetitions: 3, provider: 'judge0', runtime: 'Python', comparable: true };
  assert.equal(benchmarksComparable(base, { ...base }).comparable, true);
  assert.match(benchmarksComparable(base, { ...base, runtime: 'PyPy' }).reason, /different environments/);
  assert.match(benchmarksComparable(base, { ...base, seed: 2 }).reason, /different generated inputs/);
  assert.match(benchmarksComparable(base, { ...base, sizes: [10] }).reason, /different input sizes/);
  assert.match(benchmarksComparable(base, { ...base, comparable: false }).reason, /without a measurement/);
});
