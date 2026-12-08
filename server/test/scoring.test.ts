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
  schemaVersion: '2.1',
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
    ai: review(QUAD, { optimizations: [{ title: 'Use a set', kind: 'asymptotic', priority: 'high', issue: 'Nested scan', evidence: '', whyItMatters: 'O(n^2)', suggestion: 'Track seen values in a set', tradeoffs: 'O(n) memory', exampleCode: null, lineStart: 2, lineEnd: 3, confidence: 'high' }] }),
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

const issue = (sev: 'high' | 'medium' | 'low', evidence: string, lineStart: number | null, over: Record<string, unknown> = {}) => ({
  category: 'readability' as const, severity: sev, title: 'x', description: 'd', evidence, impact: 'i', recommendation: 'r', lineStart, lineEnd: lineStart, ...over,
});
const opt = (over: Record<string, unknown> = {}) => ({
  title: 'Use a set', kind: 'asymptotic', priority: 'high', issue: 'Nested scan', evidence: 'for j in range(len(xs)):', whyItMatters: 'Quadratic', suggestion: 'Track seen values in a set', tradeoffs: 'O(n) memory', exampleCode: null, lineStart: 3, lineEnd: 3, confidence: 'high', ...over,
}) as never;
const score = (code: string, over: Parameters<typeof reviewOutput>[0], execution = executionResult()) =>
  computeScore({ language: 'python', code, complexity: analyzeComplexity('python', code), execution, ai: review(code, over) });
const cat = (s: ReturnType<typeof computeScore>, id: string) => s.categories.find((c) => c.id === id)!;

test('rule 1: a finding not tied to the code costs nothing; deductions per category are capped', () => {
  const loose = score(CODE, { issues: [issue('high', 'quote that is not there', null)] });
  assert.equal(cat(loose, 'readability').score, 10);
  assert.ok(cat(loose, 'readability').evidence.some((e) => e.impact === 0 && /not tied to the code/.test(e.text)));
  const many = score(CODE, { issues: Array.from({ length: 6 }, () => issue('high', 's += x', 4)) });
  assert.equal(cat(many, 'readability').score, 4); // capped at -6
});

test('rule 2: generic advice costs nothing, even with a line number', () => {
  const s = score(CODE, { issues: [issue('high', '', 2, { title: 'Add comments', recommendation: 'Add comments to explain the logic.' })] });
  assert.equal(cat(s, 'readability').score, 10);
  assert.ok(cat(s, 'readability').evidence.some((e) => /generic advice/.test(e.text)));
});

test('rule 3: low-severity style notes cost nothing; a medium grounded finding does', () => {
  assert.equal(cat(score(CODE, { issues: [issue('low', 's += x', 4)] }), 'readability').score, 10);
  assert.equal(cat(score(CODE, { issues: [issue('medium', 's += x', 4)] }), 'readability').score, 8.5);
  // a low-severity implementation risk still counts
  assert.equal(cat(score(CODE, { issues: [issue('low', 's += x', 4, { category: 'implementation' })] }), 'implementation').score, 9.5);
});

test('rule 4: unknown complexity is not inefficiency', () => {
  const code = `def f(n):
    return g(n)
def g(n):
    return f(n - 1) if n else 0`;
  const s = score(code, {});
  assert.equal(cat(s, 'efficiency').status, 'insufficient_evidence');
  assert.equal(cat(s, 'efficiency').score, null);
});

test('rule 5: only grounded asymptotic optimizations at medium or high confidence cost efficiency points', () => {
  assert.equal(cat(score(QUAD, { optimizations: [opt()] }), 'efficiency').score, 6);
  assert.equal(cat(score(QUAD, { optimizations: [opt({ priority: 'medium', confidence: 'medium' })] }), 'efficiency').score, 7.5);
  for (const over of [{ kind: 'constant_factor' }, { kind: 'memory' }, { confidence: 'low' }, { evidence: 'not in the code', lineStart: null, lineEnd: null }]) {
    const s = score(QUAD, { optimizations: [opt(over)] });
    assert.equal(cat(s, 'efficiency').score, 10, JSON.stringify(over));
    assert.ok(cat(s, 'efficiency').evidence.some((e) => e.source === 'review' && e.impact === 0 && /not counted/.test(e.text)));
  }
});

test('rule 6: the analyzer and the review flagging the same problem count once', () => {
  const code = `def f(xs, ys):
    c = 0
    for x in xs:
        if ys.count(x):
            c += 1
    return c`;
  const s = score(code, { optimizations: [opt({ evidence: 'if ys.count(x):', lineStart: 4, lineEnd: 4 })] });
  const eff = cat(s, 'efficiency');
  assert.equal(eff.score, 6); // the larger (review, -4) applies; the analyzer's -1.5 is shown as overlap
  assert.ok(eff.evidence.some((e) => e.source === 'analyzer' && e.impact === 0 && /overlaps/.test(e.text)));
});

test('rule 7: a clean run is not proof of correctness, and no run makes the score provisional, not lower', () => {
  const ran = score(CODE, {});
  assert.ok(cat(ran, 'implementation').evidence.some((e) => /does not prove/.test(e.text)));
  const notRun = computeScore({ language: 'python', code: CODE, complexity: analyzeComplexity('python', CODE), execution: null, ai: review(CODE) });
  assert.equal(notRun.status, 'provisional');
  assert.equal(notRun.overall, ran.overall);
});

test('rule 8: an execution-service failure costs the code nothing', () => {
  const s = score(CODE, {}, executionResult({ status: 'internal_error' }));
  assert.equal(s.overall, 10);
  assert.equal(s.status, 'provisional');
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
