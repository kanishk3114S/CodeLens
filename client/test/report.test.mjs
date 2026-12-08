// Report and landing contracts, checked from the source (no browser needed). The browser checks in
// the Phase 3 report cover the rendered result; these keep the rules from regressing silently.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const report = read('src/app/report/Report.tsx');
const globals = read('src/styles/globals.css');

test('hero: the text group is centred by the grid, with no transform or offset hacks', () => {
  assert.match(globals, /\.hero--collage \.hero__grid > \.hero__text \{ align-self: center; \}/);
  const heroRules = globals.slice(globals.indexOf('hero collage'), globals.indexOf('tabs tour'));
  assert.doesNotMatch(heroRules, /hero__text[^{]*\{[^}]*(transform|translate|margin-top|padding-top|position:\s*absolute)/);
});

test('missing measurements read "Unavailable", never zero', () => {
  assert.match(report, /r\.timeMs === null \? 'Unavailable'/);
  assert.match(report, /r\.memoryKb === null \? 'Unavailable'/);
  assert.doesNotMatch(report, /timeMs \?\? 0|memoryKb \?\? 0|timeMs \|\| 0|memoryKb \|\| 0/);
});

test('an inconclusive bound reads "Unknown", distinct from a failed analysis', () => {
  assert.match(report, /est\.confidence === 'inconclusive' \? 'Unknown' : est\.value/);
  assert.match(report, /title="Complexity analysis failed"/);
});

test('every report section names where its content comes from', () => {
  for (const label of ['Execution evidence', 'Static analysis', 'AI observations', 'Scoring evidence']) assert.ok(report.includes(`label: '${label}'`), label);
  assert.match(report, /<SourceNote tab=\{t\.id\} \/>/);
});

test('generic AI advice is labelled and said not to affect the score', () => {
  assert.match(report, /General advice/);
  assert.match(report, /does not affect the score/);
});
