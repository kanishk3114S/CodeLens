// The rubric score: deterministic, explainable, never produced without enough evidence.
import './helpers/env.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAgainstSource, type AiReview } from '../src/services/ai/index.js';
import { analyzeComplexity } from '../src/services/complexity/analyzer.js';
import { computeScore, WEIGHTS } from '../src/services/scoring/rubric.js';
import { measure } from '../src/services/scoring/metrics.js';
import { executionResult, reviewOutput } from './helpers/fakes.js';

const CODE = `def total(xs):
    s = 0
    for x in xs:
        s += x
    return s`;
const QUAD = `def has_dup(xs):
    for i in range(len(xs)):
        for j in range(len(xs)):
            if i != j and xs[i] == xs[j]:
                return True
    return False`;

const review = (code: string, over: Parameters<typeof reviewOutput>[0] = {}): AiReview => ({
  ...checkAgainstSource(reviewOutput(over), code),
  schemaVersion: '2.0',
  provider: 'anthropic',
  model: 'fake',
  generatedAt: new Date().toISOString(),
  coverage: { lines: code.split('\n').length, bytes: code.length, complete: true },
});

test('weights follow the PRD (35/25/20/20)', () => {
  assert.deepEqual(WEIGHTS, { efficiency: 0.35, implementation: 0.25, readability: 0.2, maintainability: 0.2 });
});

test('without the AI review the score is unavailable, with reasons', () => {
  const s = computeScore({ language: 'python', code: CODE, complexity: analyzeComplexity('python', CODE), execution: executionResult(), ai: null });
  assert.equal(s.status, 'unavailable');
  assert.equal(s.overall, null);
  assert.ok(s.categories.every((c) => c.score === null && c.status === 'insufficient_evidence'));
  assert.ok(s.reasons.length > 0);
});

test('clean code with a successful run scores 10, available', () => {
  const s = computeScore({ language: 'python', code: CODE, complexity: analyzeComplexity('python', CODE), execution: executionResult(), ai: review(CODE) });
  assert.equal(s.status, 'available');
  assert.equal(s.overall, 10);
});

test('no run makes the score provisional, never fabricated', () => {
  const s = computeScore({ language: 'python', code: CODE, complexity: analyzeComplexity('python', CODE), execution: null, ai: review(CODE) });
  assert.equal(s.status, 'provisional');
  assert.ok(s.reasons.some((r) => /not run/.test(r)));
});

test('the same evidence always gives the same score', () => {
  const input = {
    language: 'python',
    code: QUAD,
    complexity: analyzeComplexity('python', QUAD),
    execution: executionResult(),
    ai: review(QUAD, { optimizations: [{ title: 'Use a set', kind: 'asymptotic', priority: 'high', issue: 'Nested scan', whyItMatters: 'O(n^2)', suggestion: 'Track seen values in a set', tradeoffs: 'O(n) memory', exampleCode: null, lineStart: 2, lineEnd: 3, confidence: 'high' }] }),
  } as const;
  const a = computeScore(input);
  const b = computeScore(input);
  assert.deepEqual(a.categories.map((c) => c.score), b.categories.map((c) => c.score));
  const eff = a.categories.find((c) => c.id === 'efficiency')!;
  assert.equal(eff.score, 6); // one high-priority asymptotic optimization: -4
  assert.ok(eff.evidence.some((e) => e.source === 'review' && e.impact === 4 && e.line === 2));
});

test('a compile error caps implementation at 3; a runtime error costs 2', () => {
  const base = { language: 'python', code: CODE, complexity: analyzeComplexity('python', CODE), ai: review(CODE) };
  const ce = computeScore({ ...base, execution: executionResult({ status: 'compilation_error' }) });
  assert.equal(ce.categories.find((c) => c.id === 'implementation')!.score, 3);
  const re = computeScore({ ...base, execution: executionResult({ status: 'runtime_error' }) });
  assert.equal(re.categories.find((c) => c.id === 'implementation')!.score, 8);
});

test('unverified, unlocated findings count half; deductions per category are capped', () => {
  const issue = (sev: 'high' | 'medium' | 'low', evidence: string, lineStart: number | null) => ({
    category: 'readability' as const, severity: sev, title: 'x', description: 'd', evidence, recommendation: 'r', lineStart, lineEnd: lineStart,
  });
  const half = computeScore({ language: 'python', code: CODE, complexity: analyzeComplexity('python', CODE), execution: executionResult(), ai: review(CODE, { issues: [issue('high', 'quote that is not there', null)] }) });
  // 2.5 halved is 1.25, shown as 1.3; the score is 10 minus the impacts as shown, so they always add up
  assert.equal(half.categories.find((c) => c.id === 'readability')!.score, 8.7);
  const many = computeScore({ language: 'python', code: CODE, complexity: analyzeComplexity('python', CODE), execution: executionResult(), ai: review(CODE, { issues: Array.from({ length: 6 }, () => issue('high', 's += x', 4)) }) });
  assert.equal(many.categories.find((c) => c.id === 'readability')!.score, 4); // capped at -6
});

test('inconclusive complexity leaves efficiency unscored', () => {
  const code = `def f(n):
    return g(n)
def g(n):
    return f(n - 1) if n else 0`;
  const s = computeScore({ language: 'python', code, complexity: analyzeComplexity('python', code), execution: executionResult(), ai: review(code) });
  assert.equal(s.categories.find((c) => c.id === 'efficiency')!.status, 'insufficient_evidence');
  assert.equal(s.overall, null);
});

test('metrics: nesting, long lines and duplicated blocks are measured from the text', () => {
  const deep = `function f(a) {\n${'  if (a) {\n'.repeat(7)}  return 1;\n${'  }\n'.repeat(7)}}`;
  assert.ok(measure('javascript', deep).excessNesting >= 6);
  assert.equal(measure('python', `x = 1\n${'y'.repeat(130)}`).longLines, 1);
  const dup = `total = compute_total(items)\nprint_report(total, items)\nsave_to_disk(total, items)\nother = 1\ntotal = compute_total(items)\nprint_report(total, items)\nsave_to_disk(total, items)`;
  assert.deepEqual(measure('python', dup).duplicatedBlock, { first: 1, second: 5 });
});
