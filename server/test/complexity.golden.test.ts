import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeComplexity } from '../src/services/complexity/analyzer.js';
import { corpus } from './fixtures/complexity-corpus.js';

const ids = new Set<string>();
for (const fx of corpus) {
  assert.ok(!ids.has(fx.id), `duplicate fixture id ${fx.id}`);
  ids.add(fx.id);
}

for (const fx of corpus) {
  const name = `[${fx.language}] ${fx.id}: ${fx.description}`;
  const run = () => {
    const r = analyzeComplexity(fx.language, fx.code);
    assert.equal(r.timeComplexity.value, fx.time, `time for ${fx.id}`);
    assert.equal(r.spaceComplexity.value, fx.space, `space for ${fx.id}`);
    assert.ok(
      fx.confidence.includes(r.timeComplexity.confidence),
      `confidence for ${fx.id}: got ${r.timeComplexity.confidence}, expected one of ${fx.confidence.join('/')}`,
    );
    // An inconclusive estimate never carries a Big-O value, and a Big-O value is never inconclusive.
    assert.equal(r.timeComplexity.value === 'Inconclusive', r.timeComplexity.confidence === 'inconclusive');
    assert.ok(r.timeComplexity.reason.length > 0, 'every estimate explains itself');
    const names = r.patterns.map((p) => p.name);
    for (const c of fx.constructs ?? []) assert.ok(names.includes(c), `${fx.id} should report ${c}; got ${names.join(', ')}`);
    for (const c of fx.notConstructs ?? []) assert.ok(!names.includes(c), `${fx.id} should not report ${c}`);
    if (fx.limitation) {
      assert.ok(
        r.limitations.some((l) => l.toLowerCase().includes(fx.limitation!.toLowerCase())),
        `${fx.id} should state a limitation mentioning "${fx.limitation}"`,
      );
    }
    assert.equal(r.isEstimate, true);
  };
  if (fx.knownGap) test(name, { todo: fx.knownGap }, run);
  else test(name, run);
}

test('the corpus covers every supported language with at least five cases', () => {
  for (const lang of ['cpp', 'python', 'java', 'javascript']) {
    assert.ok(corpus.filter((f) => f.language === lang).length >= 5, lang);
  }
});

test('every corpus program that parses is analysed from its syntax tree, not the text fallback', () => {
  for (const fx of corpus) {
    if (fx.id === 'cpp-unbalanced') continue; // refused before any parsing
    const r = analyzeComplexity(fx.language, fx.code);
    assert.equal(r.analyzerVersion, 'ast-0.4.0');
    assert.ok(!r.limitations.some((l) => /parse cleanly|parser was unavailable/.test(l)), `${fx.id} fell back to text rules`);
  }
});
