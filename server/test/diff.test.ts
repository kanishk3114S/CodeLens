import './helpers/env.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffLines, toHunks, unified } from '../src/utils/diff.js';
import { compareClasses, compareEstimates, parseClass } from '../src/services/complexity/classes.js';
import { UserCache } from '../src/utils/userCache.js';

test('diff: identical texts have no changes', () => {
  const d = diffLines('a\nb\nc\n', 'a\nb\nc');
  assert.equal(d.added, 0);
  assert.equal(d.removed, 0);
  assert.deepEqual(toHunks(d.lines!), []);
});

test('diff: an edited line is one removal and one addition, with correct line numbers', () => {
  const d = diffLines('one\ntwo\nthree\nfour', 'one\nTWO\nthree\nfour\nfive');
  assert.equal(d.added, 2);
  assert.equal(d.removed, 1);
  const del = d.lines!.find((l) => l.type === 'del')!;
  assert.deepEqual([del.text, del.oldLine, del.newLine], ['two', 2, null]);
  const adds = d.lines!.filter((l) => l.type === 'add').map((l) => [l.text, l.newLine]);
  assert.deepEqual(adds, [['TWO', 2], ['five', 5]]);
});

test('diff: hunks keep context and render as a unified diff', () => {
  const a = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
  const b = a.replace('line 10', 'line ten');
  const h = toHunks(diffLines(a, b).lines!, 2);
  assert.equal(h.length, 1);
  assert.equal(h[0].oldStart, 8);
  assert.equal(h[0].oldLines, 5);
  const u = unified(h);
  assert.match(u, /^@@ -8,5 \+8,5 @@/);
  assert.match(u, /\n-line 10\n\+line ten\n/);
});

test('diff: refuses unbounded work and says so', () => {
  const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join('\n');
  const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join('\n');
  const d = diffLines(a, b);
  assert.equal(d.tooLarge, true);
  assert.equal(d.added, null);
});

test('complexity classes: parse every shape the analyzer prints', () => {
  assert.deepEqual(parseClass('O(1)'), { kind: 'poly', p: 0, l: 0 });
  assert.deepEqual(parseClass('O(log n)'), { kind: 'poly', p: 0, l: 1 });
  assert.deepEqual(parseClass('O(n)'), { kind: 'poly', p: 1, l: 0 });
  assert.deepEqual(parseClass('O(n log n)'), { kind: 'poly', p: 1, l: 1 });
  assert.deepEqual(parseClass('O(n²)'), { kind: 'poly', p: 2, l: 0 });
  assert.deepEqual(parseClass('O(n³)'), { kind: 'poly', p: 3, l: 0 });
  assert.deepEqual(parseClass('O(log² n)'), { kind: 'poly', p: 0, l: 2 });
  assert.deepEqual(parseClass('O(√n)'), { kind: 'poly', p: 0.5, l: 0 });
  assert.deepEqual(parseClass('O(n^4)'), { kind: 'poly', p: 4, l: 0 });
  assert.deepEqual(parseClass('O(2^n)'), { kind: 'exp', base: 2 });
  for (const bad of ['', 'O(V + E)', 'Unknown', 'O(n m)', 'n²']) assert.equal(parseClass(bad), null, bad);
});

test('complexity classes: ordering, and unknown estimates are never compared', () => {
  const order = ['O(1)', 'O(log n)', 'O(√n)', 'O(n)', 'O(n log n)', 'O(n²)', 'O(n³)', 'O(2^n)'].map((v) => parseClass(v)!);
  for (let i = 1; i < order.length; i++) assert.equal(compareClasses(order[i - 1], order[i]), -1);
  const e = (value: string, confidence: 'high' | 'medium' | 'low' | 'inconclusive' = 'high') => ({ value, confidence, reason: '' });
  assert.equal(compareEstimates(e('O(n²)'), e('O(n)')).change, 'better');
  assert.equal(compareEstimates(e('O(n)'), e('O(n²)')).certainty, 'definite');
  assert.equal(compareEstimates(e('O(n)'), e('O(n²)', 'low')).certainty, 'possible');
  assert.equal(compareEstimates(e('O(n)'), e('O(n)')).change, 'same');
  assert.equal(compareEstimates(e('O(n)'), e('Unknown', 'inconclusive')).change, 'inconclusive');
  assert.equal(compareEstimates(null, e('O(n)')).change, 'inconclusive');
});

test('user cache: scoped by user, shares in-flight work, does not cache failures', async () => {
  const cache = new UserCache<number>(10, 60_000);
  let calls = 0;
  const make = async () => {
    calls++;
    return 42;
  };
  const [a, b] = await Promise.all([cache.getOrCreate('u1', ['x'], make), cache.getOrCreate('u1', ['x'], make)]);
  assert.equal(calls, 1);
  assert.equal(a.value, 42);
  assert.equal(b.cached, true);
  const other = await cache.getOrCreate('u2', ['x'], make);
  assert.equal(other.cached, false, 'another user never gets the first user’s entry');
  assert.equal(calls, 2);
  await assert.rejects(cache.getOrCreate('u1', ['fail'], async () => Promise.reject(new Error('boom'))));
  const retry = await cache.getOrCreate('u1', ['fail'], make);
  assert.equal(retry.cached, false);
});
