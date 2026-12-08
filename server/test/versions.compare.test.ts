import './helpers/env.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSnapshots, sameFinding, type BenchmarkSnapshot, type VersionSnapshot } from '../src/services/versions/compare.js';
import { checkSummary, diffSummaryOutput } from '../src/services/versions/summary.js';
import { diffLines, toHunks } from '../src/utils/diff.js';

const est = (value: string, confidence: 'high' | 'medium' | 'low' | 'inconclusive' = 'high') => ({ value, confidence, reason: '' });

const v = (over: Partial<VersionSnapshot> = {}): VersionSnapshot => ({
  id: 'a',
  label: 'v1',
  createdAt: '2026-12-01T00:00:00.000Z',
  language: 'python',
  sourceCode: 'print(1)\n',
  stdin: '',
  staticAnalysis: { timeComplexity: est('O(n)'), spaceComplexity: est('O(1)'), observations: [] },
  execution: { status: 'success', timeMs: 40, memoryKb: 9000, provider: 'judge0', runtime: 'Python 3.8.1' },
  aiReview: null,
  score: null,
  ...over,
});
const none = { base: [], target: [] };

test('compare: worse time complexity is a definite regression; low confidence is only possible', () => {
  const c = compareSnapshots(v(), v({ id: 'b', staticAnalysis: { timeComplexity: est('O(n²)'), spaceComplexity: est('O(1)') } }), none, []);
  assert.equal(c.regressions[0].kind, 'time_complexity');
  assert.equal(c.regressions[0].certainty, 'definite');
  const low = compareSnapshots(v(), v({ id: 'b', staticAnalysis: { timeComplexity: est('O(n²)', 'low'), spaceComplexity: est('O(1)') } }), none, []);
  assert.equal(low.regressions[0].certainty, 'possible');
  const unknown = compareSnapshots(v(), v({ id: 'b', staticAnalysis: { timeComplexity: est('Unknown', 'inconclusive'), spaceComplexity: est('O(1)') } }), none, []);
  assert.equal(unknown.regressions.length, 0, 'an unknown estimate is never a regression');
});

test('compare: more auxiliary space and a compile failure are regressions', () => {
  const c = compareSnapshots(v(), v({ id: 'b', staticAnalysis: { timeComplexity: est('O(n)'), spaceComplexity: est('O(n)') }, execution: { status: 'compilation_error', timeMs: null, memoryKb: null, provider: 'judge0', runtime: 'Python 3.8.1' } }), none, []);
  assert.deepEqual(c.regressions.map((r) => r.kind).sort(), ['compilation', 'space_complexity']);
  assert.equal(c.regressions.find((r) => r.kind === 'compilation')?.certainty, 'definite');
});

test('compare: single-run times are never a definite change, and different input is not compared', () => {
  const slower = compareSnapshots(v(), v({ id: 'b', execution: { status: 'success', timeMs: 400, memoryKb: 9000, provider: 'judge0', runtime: 'Python 3.8.1' } }), none, []);
  assert.equal(slower.execution.time.change, 'slower');
  assert.equal(slower.regressions.find((r) => r.kind === 'execution_time')?.certainty, 'possible');
  const noise = compareSnapshots(v(), v({ id: 'b', execution: { status: 'success', timeMs: 48, memoryKb: 9000, provider: 'judge0', runtime: 'Python 3.8.1' } }), none, []);
  assert.equal(noise.execution.time.change, 'within_noise');
  const other = compareSnapshots(v(), v({ id: 'b', stdin: '5', execution: { status: 'success', timeMs: 900, memoryKb: 9000, provider: 'judge0', runtime: 'Python 3.8.1' } }), none, []);
  assert.equal(other.execution.comparable, false);
  assert.match(other.execution.reason, /different input/);
  assert.equal(other.regressions.length, 0, 'incomparable measurements are not a regression');
  const env = compareSnapshots(v(), v({ id: 'b', execution: { status: 'success', timeMs: 900, memoryKb: 9000, provider: 'judge0', runtime: 'PyPy' } }), none, []);
  assert.equal(env.execution.comparable, false);
});

const bench = (id: string, times: number[], over: Partial<BenchmarkSnapshot> = {}): BenchmarkSnapshot => ({
  id,
  measuredAt: '2026-12-01T00:00:00.000Z',
  contract: { kind: 'integer_array', lengthLine: true, minLength: 1, maxLength: 1000, valueMin: 0, valueMax: 9 },
  profile: 'random',
  seed: 7,
  sizes: [100, 1000],
  repetitions: 3,
  provider: 'judge0',
  runtime: 'Python 3.8.1',
  comparable: true,
  points: [100, 1000].map((size, i) => ({ size, inputBytes: 1, runs: [], status: 'measured' as const, medianTimeMs: times[i], minTimeMs: times[i] - 2, maxTimeMs: times[i] + 2, medianMemoryKb: 9000, outliers: [], note: null })),
  ...over,
});

test('compare: benchmark regressions need comparable benchmarks and separated ranges', () => {
  const c = compareSnapshots(v(), v({ id: 'b' }), { base: [bench('x', [30, 60])], target: [bench('y', [31, 400])] }, []);
  assert.equal(c.benchmark.comparable, true);
  assert.deepEqual(c.benchmark.points.map((p) => p.change), ['within_noise', 'slower']);
  assert.equal(c.regressions.find((r) => r.kind === 'benchmark_time')?.certainty, 'definite');
  const incomparable = compareSnapshots(v(), v({ id: 'b' }), { base: [bench('x', [30, 60])], target: [bench('y', [31, 400], { seed: 8 })] }, []);
  assert.equal(incomparable.benchmark.comparable, false);
  assert.match(incomparable.benchmark.reason, /different generated inputs/);
  assert.equal(incomparable.regressions.length, 0);
});

test('compare: findings introduced, resolved and returned; AI findings only when both have a review', () => {
  const review = (titles: string[]) => ({ issues: titles.map((t) => ({ title: t, category: 'implementation', severity: 'medium' })), optimizations: [] });
  const base = v({ aiReview: review(['Off by one in the loop bound']) });
  const target = v({ id: 'b', aiReview: review(['Integer overflow when summing']) });
  const earlier = [{ source: 'ai_issue' as const, category: 'implementation', title: 'Possible integer overflow while summing' }];
  const c = compareSnapshots(base, target, none, earlier);
  assert.equal(c.findings.introduced.length, 1);
  assert.equal(c.findings.resolved.length, 1);
  assert.equal(c.findings.returned.length, 1);
  assert.equal(c.regressions.find((r) => r.kind === 'finding_returned')?.certainty, 'possible');
  const oneSided = compareSnapshots(v(), target, none, earlier);
  assert.equal(oneSided.findings.available, false);
  assert.equal(oneSided.findings.introduced.length, 0, 'a review on one side only is not a list of new findings');
});

test('compare: generic advice never counts as a finding change', () => {
  const c = compareSnapshots(v({ aiReview: { issues: [] } }), v({ id: 'b', aiReview: { issues: [{ title: 'Add comments', category: 'readability', generic: true }] } }), none, []);
  assert.equal(c.findings.introduced.length, 0);
});

test('compare: scores only across the same rubric', () => {
  const same = compareSnapshots(v({ score: { overall: 7.5, rubricVersion: 'rubric-1.1' } }), v({ id: 'b', score: { overall: 6, rubricVersion: 'rubric-1.1' } }), none, []);
  assert.equal(same.score.delta, -1.5);
  const diff = compareSnapshots(v({ score: { overall: 7.5, rubricVersion: 'rubric-1.0' } }), v({ id: 'b', score: { overall: 6, rubricVersion: 'rubric-1.1' } }), none, []);
  assert.equal(diff.score.comparable, false);
  assert.match(diff.score.reason, /different rubric/);
});

test('compare: the diff and order are reported', () => {
  const c = compareSnapshots(v(), v({ id: 'b', createdAt: '2026-11-01T00:00:00.000Z', sourceCode: 'print(2)\n' }), none, []);
  assert.equal(c.diff.added, 1);
  assert.equal(c.diff.removed, 1);
  assert.equal(c.chronological, false);
});

test('finding matching tolerates rewording within a category', () => {
  assert.equal(sameFinding({ source: 'ai_issue', category: 'implementation', title: 'Unchecked empty input' }, { source: 'ai_issue', category: 'implementation', title: 'Empty input is unchecked' }), true);
  assert.equal(sameFinding({ source: 'ai_issue', category: 'implementation', title: 'Unchecked empty input' }, { source: 'ai_issue', category: 'readability', title: 'Unchecked empty input' }), false);
});

test('diff summary: changes whose quote is not in the diff are dropped', () => {
  const hunks = toHunks(diffLines('for x in xs:\n    if x in ys:\n        n += 1\n', 's = set(ys)\nfor x in xs:\n    if x in s:\n        n += 1\n').lines!);
  const out = diffSummaryOutput.parse({
    overall: 'Uses a set.',
    changes: [
      { kind: 'data_structure', description: 'Builds a set once.', evidence: 's = set(ys)', side: 'added' },
      { kind: 'performance', description: 'Adds caching.', evidence: '@lru_cache', side: 'added' },
      { kind: 'algorithm', description: 'Removes the list lookup.', evidence: '-    if x in ys:', side: 'removed' },
    ],
    limitations: [],
  });
  const s = checkSummary(out, hunks);
  assert.deepEqual(s.changes.map((c) => c.kind), ['data_structure', 'algorithm']);
  assert.equal(s.droppedUnverified, 1);
});
