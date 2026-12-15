// Phase 4 lab: the pure helpers are imported directly (Node strips the TypeScript types), and the
// honesty rules of the panels are checked from their source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dayRange } from '../src/app/pages/historyFilters.ts';
import { classLabel, formatCount, growthSeries, log10Growth, MAX_LOG10, niceMax, parseClass, parseSizes, sameClass } from '../src/app/lab/growth.ts';
import { contractProblems, defaultContract, profilesFor, sizeRange } from '../src/app/lab/contract.ts';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('growth: the analyzer’s own class strings parse, anything else is unknown', () => {
  assert.deepEqual(parseClass('O(1)'), { kind: 'poly', p: 0, l: 0 });
  assert.deepEqual(parseClass('O(n log n)'), { kind: 'poly', p: 1, l: 1 });
  assert.deepEqual(parseClass('O(n²)'), { kind: 'poly', p: 2, l: 0 });
  assert.deepEqual(parseClass('O(√n)'), { kind: 'poly', p: 0.5, l: 0 });
  assert.deepEqual(parseClass('O(log² n)'), { kind: 'poly', p: 0, l: 2 });
  assert.deepEqual(parseClass('O(2^n)'), { kind: 'exp', base: 2 });
  for (const bad of ['Unknown', 'O(n!)', 'O(V + E)', 'O(n * m)', '', null, 'O(1^n)']) assert.equal(parseClass(bad), null, String(bad));
  for (const s of ['O(1)', 'O(n log n)', 'O(n²)', 'O(√n)', 'O(2^n)', 'O(n³)']) assert.equal(classLabel(parseClass(s)), s);
});

test('growth: values are the exact functions, kept as log10 so exponentials never overflow', () => {
  assert.equal(log10Growth({ kind: 'poly', p: 2, l: 0 }, 1000), 6);
  assert.ok(Math.abs(log10Growth({ kind: 'poly', p: 1, l: 1 }, 1024) - Math.log10(1024 * 10)) < 1e-9);
  assert.equal(log10Growth({ kind: 'poly', p: 0, l: 0 }, 1e6), 0);
  assert.ok(Number.isFinite(log10Growth({ kind: 'exp', base: 2 }, 1e6)));
  assert.throws(() => log10Growth({ kind: 'poly', p: 1, l: 0 }, 1));
});

test('growth: a curve stops where it leaves the chart, it is never squashed', () => {
  const exp = growthSeries({ kind: 'exp', base: 2 });
  assert.ok(exp.cutAt !== null && exp.cutAt < 100);
  assert.ok(exp.points.every((p) => p.log10 <= MAX_LOG10));
  const lin = growthSeries({ kind: 'poly', p: 1, l: 0 });
  assert.equal(lin.cutAt, null);
  assert.equal(lin.points.at(-1).n, 1_000_000);
  const ns = lin.points.map((p) => p.n);
  assert.deepEqual(ns, [...new Set(ns)].sort((a, b) => a - b), 'sample sizes are increasing and unique');
});

test('growth: readable counts and axis maxima', () => {
  assert.equal(formatCount(3), '1,000');
  assert.equal(formatCount(9), '1.0 × 10⁹');
  assert.equal(formatCount(12.5), '3.2 × 10¹²');
  assert.equal(niceMax(37), 50);
  assert.equal(niceMax(0.3), 0.5);
  assert.equal(niceMax(0), 1);
  assert.ok(sameClass(parseClass('O(n)'), { kind: 'poly', p: 1, l: 0 }));
});

test('benchmark sizes: parsed, sorted and limited; bad input is an error, never guessed', () => {
  const range = { min: 1, max: 100_000 };
  assert.deepEqual(parseSizes('1000, 100 1000', 5, range), { sizes: [100, 1000], error: null });
  assert.match(parseSizes('', 5, range).error, /at least one/);
  assert.match(parseSizes('1e3', 5, range).error, /not a whole number/);
  assert.match(parseSizes('0', 5, range).error, /from 1 to 100000/);
  assert.match(parseSizes('1 2 3 4 5 6', 5, range).error, /at most 5/);
});

test('contract: defaults are valid, problems are reported per field, custom formats cannot be benchmarked', () => {
  for (const kind of ['integer', 'integer_array', 'integer_array_with_target', 'string']) {
    assert.deepEqual(contractProblems(defaultContract(kind)), {}, kind);
    assert.ok(profilesFor(defaultContract(kind)).length > 0);
    assert.ok(sizeRange(defaultContract(kind)));
  }
  assert.deepEqual(profilesFor({ kind: 'custom', description: 'a graph' }), []);
  assert.equal(sizeRange({ kind: 'custom', description: 'a graph' }), null);
  assert.ok(contractProblems({ ...defaultContract('integer_array'), minLength: 10, maxLength: 5 }).maxLength);
  assert.ok(contractProblems({ ...defaultContract('integer'), valueMin: Number.NaN }).valueMin);
  assert.ok(contractProblems({ kind: 'custom', description: '  ' }).description);
});

test('edge lab: correctness is claimed only with an oracle, never as a pass rate', () => {
  const src = read('src/app/lab/EdgeLabPanel.tsx');
  assert.match(src, /Correctness not verified/);
  assert.doesNotMatch(src, /100%|all (tests|cases) passed|pass rate/i);
  assert.match(src, /never expected outputs/);
});

test('playground: apply needs a confirmation and is blocked when the editor changed', () => {
  const src = read('src/app/lab/PlaygroundPanel.tsx');
  assert.match(src, /window\.confirm\('Replace the code in the editor/);
  assert.match(src, /if \(!candidate \|\| stale\) return;/);
  assert.match(src, /Expected, not measured/);
  assert.match(src, /readOnly: true/);
});

test('charts: the theoretical curve and the measurements are labelled apart, and nothing is fitted', () => {
  const src = read('src/app/lab/charts.tsx');
  assert.match(src, /not a measurement/);
  assert.match(src, /Show table/);
  assert.doesNotMatch(src, /regression|polyfit|leastSquares|fitCurve/i);
});

test('workspace: lab panels are separate tabs, and editor replacements can be undone', () => {
  const src = read('src/app/pages/WorkspacePage.tsx');
  for (const label of ['Understand', 'Edge cases', 'Improve', 'Growth', 'Versions']) assert.match(src, new RegExp(`label: '${label}'`));
  assert.match(src, /setUndo\(\{ language, code, stdin, what \}\)/);
  assert.match(src, /\.mode-panel\[hidden\]|hidden=\{mode !== /);
});

test('safe highlight: Monaco-shaped markup passes, anything else falls back to plain text', async () => {
  const { safeHighlightHtml } = await import('../src/app/report/safeHtml.ts');
  const good = '<div class="monaco-tokenized-source"><span class="mtk1">if&nbsp;(a&nbsp;&lt;&nbsp;b)&nbsp;&amp;&amp;</span><br/><span style="color: #93a8ff;">x</span></div>';
  assert.equal(safeHighlightHtml(good), good);
  for (const bad of [
    '<div><img src=x onerror=alert(1)></div>',
    '<span onmouseover="alert(1)">x</span>',
    '<span class="mtk1">a</span><script>alert(1)</script>',
    '<a href="javascript:alert(1)">x</a>',
    '<span style="background:url(https://evil.example/x)">x</span>',
    '<span class="x" id="y">x</span>',
    '<span>a < b</span>',
    '<svg><use href="#x"/></svg>',
    '<span>&</span>',
  ]) assert.equal(safeHighlightHtml(bad), null, bad);
});

test('safe highlight: only colour and font formatting styles pass, never layout or overlay properties', async () => {
  const { safeHighlightHtml } = await import('../src/app/report/safeHtml.ts');
  // exactly what Monaco's colorizer emits
  for (const style of [
    'color: #93a8ff;',
    'color: #93A8FF;font-style: italic;font-weight: bold;text-decoration: underline line-through;',
    'color: rgb(10, 20, 30); background-color: #fff',
    'color: tomato',
  ]) {
    const html = `<span style="${style}">x</span>`;
    assert.equal(safeHighlightHtml(html), html, style);
  }
  for (const style of [
    'position: fixed; top: 0; left: 0; width: 100vw; height: 100vh',
    'color: red; position: absolute',
    'z-index: 9999',
    'display: block',
    'opacity: 0',
    'font-size: 500px',
    'color: red; margin-top: -9999px',
    'background: red',
    'background-color: url(https://evil.example/x)',
    'color: var(--x)',
    'font-weight: bold !important',
    'color',
  ]) assert.equal(safeHighlightHtml(`<span style="${style}">x</span>`), null, style);
});

test('security headers: the policy allows only this origin and hashed inline scripts', async () => {
  const { securityHeaders } = await import('../scripts/security-headers.mjs');
  const h = securityHeaders(new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const csp = h['Content-Security-Policy'];
  assert.match(csp, /script-src 'self'( 'sha256-[A-Za-z0-9+/=]+')*;/);
  assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline|\*/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.equal(h['X-Frame-Options'], 'DENY');
  assert.ok(h['Strict-Transport-Security']);
});

test('redirects: every app route and its sub-paths rewrite to app.html with 200; /api is never touched', async () => {
  const { APP_ROUTES, redirectRules } = await import('../scripts/security-headers.mjs');
  const rules = redirectRules();
  assert.deepEqual(APP_ROUTES, ['/login', '/register', '/workspace', '/history', '/share']);
  for (const route of APP_ROUTES) {
    assert.ok(rules.includes(`${route} /app.html 200`), route);
    assert.ok(rules.includes(`${route}/* /app.html 200`), `${route}/*`);
  }
  assert.equal(rules.length, APP_ROUTES.length * 2);
  assert.ok(rules.every((r) => !r.startsWith('/api') && !r.startsWith('/*') && !r.startsWith('/ ')), 'no catch-all, no API rule');
});

test('caddy site config: the same headers and app routes as the static-host files, HSTS kept off localhost', async () => {
  const { caddySite } = await import('../scripts/caddy-site.mjs');
  const { APP_ROUTES, securityHeaders } = await import('../scripts/security-headers.mjs');
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const site = caddySite(dist);
  const headers = securityHeaders(dist);
  for (const [name, value] of Object.entries(headers)) {
    if (name === 'Strict-Transport-Security') continue;
    assert.ok(site.includes(`\t${name} \`${value}\``), name);
  }
  assert.match(site, /^@public not host localhost 127\.0\.0\.1$/m);
  assert.ok(site.includes(`header @public Strict-Transport-Security \`${headers['Strict-Transport-Security']}\``));
  const app = site.match(/^@app path (.+)$/m)?.[1].split(' ');
  assert.deepEqual(app, APP_ROUTES.flatMap((r) => [r, `${r}/*`]));
  assert.match(site, /^rewrite @app \/app\.html$/m);
  assert.doesNotMatch(site, /\/api/);
});

test('history date filter: local whole days as ISO instants; impossible or reversed ranges are refused', () => {
  assert.deepEqual(dayRange('', ''), { from: undefined, to: undefined, error: null });
  const r = dayRange('2026-03-01', '2026-03-02');
  assert.equal(r.error, null);
  assert.equal(r.from, new Date(2026, 2, 1, 0, 0, 0, 0).toISOString());
  assert.equal(r.to, new Date(2026, 2, 2, 23, 59, 59, 999).toISOString());
  // one day: from its first to its last millisecond
  const one = dayRange('2026-03-01', '2026-03-01');
  assert.equal(new Date(one.to).getTime() - new Date(one.from).getTime(), 24 * 3600 * 1000 - 1 + (new Date(one.to).getTimezoneOffset() - new Date(one.from).getTimezoneOffset()) * 60_000);
  assert.equal(dayRange('2026-03-01', '').to, undefined);
  assert.equal(dayRange('', '2026-03-01').from, undefined);
  assert.equal(dayRange('2026-02-30', '').error, 'Enter a valid date.');
  assert.equal(dayRange('03/01/2026', '').error, 'Enter a valid date.');
  assert.equal(dayRange('2026-03-02', '2026-03-01').error, 'The start date is after the end date.');
});
