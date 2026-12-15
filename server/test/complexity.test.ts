import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeComplexity } from '../src/services/complexity/analyzer.js';
import { astLoadError, astReady, readStructure } from '../src/services/complexity/ast.js';
import { familyOf, stripCommentsAndStrings } from '../src/services/complexity/source.js';

const t = (lang: string, code: string) => analyzeComplexity(lang, code);

test('C++ brute-force two sum is O(n²) time, O(1) space', () => {
  const r = t('cpp', `vector<int> twoSum(vector<int>& nums, int target) {
  int n = nums.size();
  for (int i = 0; i < n; i++)
    for (int j = i + 1; j < n; j++)
      if (nums[i] + nums[j] == target) return {i, j};
  return {};
}`);
  assert.equal(r.timeComplexity.value, 'O(n²)');
  assert.equal(r.timeComplexity.confidence, 'high');
  assert.equal(r.spaceComplexity.value, 'O(1)');
  assert.ok(r.patterns.some((p) => p.name === 'Nested loops'));
});

test('Python linear search is O(n), O(1)', () => {
  const r = t('python', `def find_index(nums, target):
    for i in range(len(nums)):
        if nums[i] == target:
            return i
    return -1

nums = [4, 8, 15, 16, 23, 42]
print(find_index(nums, 16))`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.equal(r.spaceComplexity.value, 'O(1)');
});

test('hash-map two sum in Python is O(n) time and O(n) space', () => {
  const r = t('python', `def two_sum(nums, target):
    seen = {}
    for i, x in enumerate(nums):
        if target - x in seen:
            return [seen[target - x], i]
        seen[x] = i
    return []`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.equal(r.spaceComplexity.value, 'O(n)');
  assert.ok(r.patterns.some((p) => p.name === 'Hashing'));
});

test('iterative binary search is O(log n)', () => {
  const r = t('java', `class S { int search(int[] a, int x) {
  int lo = 0, hi = a.length - 1;
  while (lo <= hi) {
    int mid = lo + (hi - lo) / 2;
    if (a[mid] == x) return mid;
    if (a[mid] < x) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
} }`);
  assert.equal(r.timeComplexity.value, 'O(log n)');
  assert.ok(r.patterns.some((p) => p.name === 'Binary search'));
});

test('sorting then a scan is O(n log n)', () => {
  const r = t('javascript', `function hasDup(a) {
  a.sort((x, y) => x - y);
  for (let i = 1; i < a.length; i++) if (a[i] === a[i - 1]) return true;
  return false;
}`);
  assert.equal(r.timeComplexity.value, 'O(n log n)');
});

test('naive Fibonacci is exponential with O(n) stack', () => {
  const r = t('python', `def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)`);
  assert.equal(r.timeComplexity.value, 'O(2^n)');
  assert.equal(r.spaceComplexity.value, 'O(n)');
  assert.equal(r.recursion.detected, true);
});

test('memoised recursion is reported as inconclusive, not guessed', () => {
  const r = t('python', `from functools import lru_cache
@lru_cache(None)
def ways(n):
    if n <= 1:
        return 1
    return ways(n - 1) + ways(n - 2)`);
  assert.equal(r.timeComplexity.confidence, 'inconclusive');
});

test('merge sort is O(n log n)', () => {
  const r = t('cpp', `void mergeSort(vector<int>& a, int l, int r) {
  if (l >= r) return;
  int m = (l + r) / 2;
  mergeSort(a, l, m);
  mergeSort(a, m + 1, r);
  vector<int> tmp;
  int i = l, j = m + 1;
  while (i <= m && j <= r) tmp.push_back(a[i] <= a[j] ? a[i++] : a[j++]);
  while (i <= m) tmp.push_back(a[i++]);
  while (j <= r) tmp.push_back(a[j++]);
  for (int k = l; k <= r; k++) a[k] = tmp[k - l];
}`);
  assert.equal(r.timeComplexity.value, 'O(n log n)');
  assert.ok(r.patterns.some((p) => p.name === 'Divide and conquer'));
});

test('sliding window inner loop is amortised to O(n)', () => {
  const r = t('cpp', `int longest(string s) {
  unordered_map<char,int> cnt; int left = 0, best = 0;
  for (int right = 0; right < s.size(); right++) {
    cnt[s[right]]++;
    while (cnt[s[right]] > 1) { cnt[s[left]]--; left++; }
    best = max(best, right - left + 1);
  }
  return best;
}`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.ok(r.patterns.some((p) => p.name === 'Sliding window'));
});

test('constant-bound loops are O(1)', () => {
  const r = t('cpp', `int main() { int c[26] = {0}; for (int i = 0; i < 26; i++) c[i] = i; return 0; }`);
  assert.equal(r.timeComplexity.value, 'O(1)');
});

test('linear call inside a loop is flagged and counted', () => {
  const r = t('javascript', `function f(a) { const out = []; for (const x of a) { if (!out.includes(x)) out.push(x); } return out; }`);
  assert.equal(r.timeComplexity.value, 'O(n²)');
  assert.ok(r.observations.length > 0);
  assert.equal(r.spaceComplexity.value, 'O(n)');
});

test('tree DFS is O(n) with recursion stack', () => {
  const r = t('java', `int depth(TreeNode node) { if (node == null) return 0; return 1 + Math.max(depth(node.left), depth(node.right)); }`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.ok(r.patterns.some((p) => p.name === 'Depth-first search'));
});

test('comments and strings do not create loops', () => {
  const r = t('cpp', `// for (int i = 0; i < n; i++)\nint main() { const char* s = "while (true) {}"; return 0; }`);
  assert.equal(r.timeComplexity.value, 'O(1)');
});

test('unbalanced code is inconclusive', () => {
  const r = t('cpp', `int main() { for (int i = 0; i < n; i++) {`);
  assert.equal(r.timeComplexity.confidence, 'inconclusive');
});

test('2D DP table is O(n²) space', () => {
  const r = t('python', `def lcs(a, b):
    n, m = len(a), len(b)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            dp[i][j] = dp[i-1][j-1] + 1 if a[i-1] == b[j-1] else max(dp[i-1][j], dp[i][j-1])
    return dp[n][m]`);
  assert.equal(r.timeComplexity.value, 'O(n²)');
  assert.equal(r.spaceComplexity.value, 'O(n²)');
  assert.ok(r.patterns.some((p) => p.name === 'Dynamic programming'));
});

test('a 64 KB submission is analysed in well under a second', (ctx) => {
  const unit = `int f_X(vector<int>& a) { int s = 0; for (int i = 0; i < a.size(); i++) { for (int j = 0; j < i; j++) s += a[j]; } return s; }\n`;
  let code = '';
  for (let k = 0; Buffer.byteLength(code) + unit.length < 64 * 1024; k++) code += unit.replace('X', String(k));
  // best of three, so CPU contention from test files running in parallel does not fail it
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    const r = t('cpp', code);
    best = Math.min(best, performance.now() - started);
    assert.equal(r.timeComplexity.value, 'O(n²)');
  }
  // ~80 ms on its own and 200-500 ms with every test file running in parallel; the old per-function
  // scans took over 3 s here, so the limit still catches that coming back
  ctx.diagnostic(`best of three: ${Math.round(best)} ms`);
  assert.ok(best < 1000, `took ${Math.round(best)} ms`);
});

test('a 64 KB program of mutually calling functions is analysed quickly and reports the cycle', (ctx) => {
  let code = '';
  for (let k = 0; code.length < 60 * 1024; k++) code += `int g_${k}(int n) { int s = 0; for (int i = 0; i < n; i++) s += i; return n ? s + g_${k + 1}(n - 1) : s; }\n`;
  code += 'int g_ping(int n) { return n ? g_pong(n - 1) : 0; }\nint g_pong(int n) { return n ? g_ping(n - 1) : 1; }\nint main() { return g_0(3) + g_ping(4); }\n';
  let best = Infinity;
  let r = t('cpp', code);
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    r = t('cpp', code);
    best = Math.min(best, performance.now() - started);
  }
  assert.ok(r.limitations.some((l) => l.includes('g_ping and g_pong call each other')));
  ctx.diagnostic(`best of three: ${Math.round(best)} ms`);
  assert.ok(best < 1000, `took ${Math.round(best)} ms`);
});

test('lineOf counts the newlines before an offset, for any text and offset', async () => {
  const { lineOf, innermostLookup } = await import('../src/services/complexity/source.js');
  const naive = (text: string, offset: number) => {
    let line = 1;
    for (let i = 0; i < offset && i < text.length; i++) if (text[i] === '\n') line++;
    return line;
  };
  for (const text of ['', 'abc', '\n', 'a\nb\n\nc', '\n\nx\n', 'line1\r\nline2\n']) {
    for (let o = -2; o <= text.length + 2; o++) assert.equal(lineOf(text, o), naive(text, o), `${JSON.stringify(text)} @ ${o}`);
  }
  // innermost range: greatest bodyStart, the first listed among equals, null outside every range
  const items = [{ id: 'outer', bodyStart: 0, bodyEnd: 20 }, { id: 'a', bodyStart: 5, bodyEnd: 10 }, { id: 'b', bodyStart: 5, bodyEnd: 15 }, { id: 'tail', bodyStart: 18, bodyEnd: 25 }];
  const find = innermostLookup(items, 30);
  assert.equal(find(2)?.id, 'outer');
  assert.equal(find(7)?.id, 'a');
  assert.equal(find(12)?.id, 'b');
  assert.equal(find(19)?.id, 'tail');
  assert.equal(find(26), null);
  assert.equal(find(-1), null);
});

// ---------------------------------------------------------------- Phase 2: required cases and compositions

test('two sequential loops compose to O(n), not O(n²)', () => {
  const r = t('cpp', `long f(vector<int>& a) {
  int n = a.size(); long s = 0;
  for (int i = 0; i < n; i++) s += a[i];
  for (int j = 0; j < n; j++) s -= a[j];
  return s;
}`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.equal(r.timeComplexity.confidence, 'high');
  assert.ok(!r.patterns.some((p) => p.name === 'Nested loops'));
});

test('three nested loops are O(n³)', () => {
  const r = t('cpp', `int f(int n) { int c = 0;
  for (int i = 0; i < n; i++)
    for (int j = 0; j < n; j++)
      for (int k = 0; k < n; k++) c++;
  return c; }`);
  assert.equal(r.timeComplexity.value, 'O(n³)');
  assert.equal(r.structure.maxLoopNesting, 3);
});

test('a nested pair followed by a single loop is O(n²): the larger term wins', () => {
  const r = t('java', `class A { int f(int n) { int c = 0;
  for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) c++;
  for (int k = 0; k < n; k++) c++;
  return c; } }`);
  assert.equal(r.timeComplexity.value, 'O(n²)');
  assert.equal(r.bottlenecks[0]?.line, 2);
  assert.equal(r.bottlenecks[0]?.cost, 'O(n²)');
});

test('a linear loop around a doubling loop is O(n log n)', () => {
  const r = t('java', `class A { int f(int n) { int c = 0; for (int i = 0; i < n; i++) for (int j = 1; j < n; j *= 2) c++; return c; } }`);
  assert.equal(r.timeComplexity.value, 'O(n log n)');
});

test('repeated halving is O(log n) in every loop form', () => {
  assert.equal(t('cpp', `int f(int n) { int c = 0; while (n > 1) { n /= 2; c++; } return c; }`).timeComplexity.value, 'O(log n)');
  assert.equal(t('python', `def f(n):\n    c = 0\n    while n > 1:\n        n //= 2\n        c += 1\n    return c`).timeComplexity.value, 'O(log n)');
  assert.equal(t('javascript', `function f(n) { let c = 0; for (let i = n; i > 1; i = Math.floor(i / 2)) c++; return c; }`).timeComplexity.value, 'O(log n)');
});

test('simple linear recursion is O(n) time with an O(n) call stack', () => {
  const r = t('java', `class A { static long fact(int n) { if (n <= 1) return 1; return n * fact(n - 1); } }`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.equal(r.spaceComplexity.value, 'O(n)');
  assert.equal(r.recursion.stackDepth, 'O(n)');
  assert.match(r.spaceBreakdown.recursionStack ?? '', /O\(n\)/);
});

test('binary recursion without memoisation is exponential', () => {
  const r = t('javascript', `function fib(n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }`);
  assert.equal(r.timeComplexity.value, 'O(2^n)');
  assert.notEqual(r.timeComplexity.confidence, 'high');
});

test('a prefix array of n + 1 elements is O(n) auxiliary space, listed in the breakdown', () => {
  const r = t('java', `class A { int[] pre(int[] a) { int n = a.length; int[] p = new int[n + 1]; for (int i = 0; i < n; i++) p[i + 1] = p[i] + a[i]; return p; } }`);
  assert.equal(r.spaceComplexity.value, 'O(n)');
  assert.ok(r.spaceBreakdown.auxiliary.some((s) => s.growth === 'O(n)' && s.line === 1));
  assert.match(r.spaceBreakdown.inputNote, /Input storage is excluded/);
});

test('scanning the input in place is O(1) auxiliary space', () => {
  const r = t('python', `def mx(a):\n    best = a[0]\n    for x in a:\n        if x > best:\n            best = x\n    return best`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.equal(r.spaceComplexity.value, 'O(1)');
  assert.equal(r.spaceComplexity.confidence, 'high');
});

test('mutual recursion is inconclusive, never a confident guess', () => {
  const r = t('python', `def is_even(n):\n    if n == 0:\n        return True\n    return is_odd(n - 1)\n\ndef is_odd(n):\n    if n == 0:\n        return False\n    return is_even(n - 1)`);
  assert.equal(r.timeComplexity.value, 'Inconclusive');
  assert.equal(r.timeComplexity.confidence, 'inconclusive');
  assert.equal(r.recursion.detected, true);
  assert.equal(r.spaceComplexity.confidence, 'low');
});

test('a recursive call nested in recursive arguments (Ackermann) is inconclusive', () => {
  const r = t('cpp', `int ack(int m, int n) { if (m == 0) return n + 1; if (n == 0) return ack(m - 1, 1); return ack(m - 1, ack(m, n - 1)); }`);
  assert.equal(r.timeComplexity.confidence, 'inconclusive');
  assert.ok(!r.patterns.some((p) => p.name === 'Divide and conquer'), 'a parameter named m is not a midpoint');
});

test('BFS over an adjacency list is O(V + E) time and O(V) space', () => {
  const r = t('python', `from collections import deque
def bfs(adj, s):
    seen = {s}
    q = deque([s])
    while q:
        u = q.popleft()
        for v in adj[u]:
            if v not in seen:
                seen.add(v)
                q.append(v)
    return seen`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.equal(r.spaceComplexity.value, 'O(n)');
  assert.ok(r.patterns.some((p) => p.name === 'Breadth-first search'));
  assert.ok(r.limitations.some((l) => /V \+ E/.test(l)));
});

test('C++ BFS with a range-for over adj[u] is also O(V + E)', () => {
  const r = t('cpp', `vector<int> bfs(vector<vector<int>>& adj, int s) {
  vector<int> dist(adj.size(), -1); queue<int> q; q.push(s); dist[s] = 0;
  while (!q.empty()) { int u = q.front(); q.pop();
    for (int v : adj[u]) if (dist[v] == -1) { dist[v] = dist[u] + 1; q.push(v); } }
  return dist;
}`);
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.equal(r.spaceComplexity.value, 'O(n)');
});

test('every result carries the Phase 2 fields, even when inconclusive', () => {
  for (const r of [t('cpp', ''), t('cpp', 'int main() { for (;;) {')]) {
    assert.deepEqual(r.bottlenecks, []);
    assert.deepEqual(r.spaceBreakdown.auxiliary, []);
    assert.equal(r.structure.maxLoopNesting, 0);
  }
});

// ------------------------------------------------------------------ the syntax tree (ast.ts)

const structureOf = (lang: string, code: string) => {
  const s = readStructure(lang, code, stripCommentsAndStrings(code, familyOf(lang)));
  assert.ok(s && s.ok, 'the code parses');
  return s;
};

test('the grammars load from node_modules when the analyzer is imported', () => {
  assert.equal(astReady(), true, String(astLoadError()));
  assert.equal(t('python', 'x = 1').analyzerVersion, 'ast-0.4.0');
});

test('python: nested defs, a bound lambda, decorators under other decorators and self-calls come from the tree', () => {
  const code = `import functools\n\n@functools.cache\n@staticmethod\ndef ways(n):\n    def inner(k):\n        return k + 1\n    sq = lambda v: v * v\n    return ways(n - 1) + inner(n) + sq(2)\n`;
  const s = structureOf('python', code);
  assert.deepEqual(s.fns.map((f) => f.name), ['ways', 'inner', 'sq']);
  assert.equal(s.fns[0].memoDecorated, true);
  const inner = s.fns[1];
  assert.ok(inner.bodyStart > s.fns[0].bodyStart && inner.bodyEnd <= s.fns[0].bodyEnd, 'inner is nested in ways');
  assert.deepEqual(s.calls.map((c) => c.name), ['ways', 'inner', 'sq']);
  assert.equal(code.slice(s.calls[0].argsStart, s.calls[0].argsEnd), 'n - 1');
});

test('python: comprehension clauses nest in their bracket, and only generator expressions are lazy', () => {
  const s = structureOf('python', `pairs = [(a, b) for a in xs for b in ys if a < b]\ntotal = sum(x for x in xs)\n`);
  assert.deepEqual(s.loops.map((l) => [l.header, l.kind, !!l.lazy]), [
    ['a in xs', 'comprehension', false],
    ['b in ys', 'comprehension', false],
    ['x in xs', 'comprehension', true],
  ]);
  assert.equal(t('python', 'def f(xs):\n    return sum(x * x for x in xs)\n').spaceComplexity.value, 'O(1)');
  assert.equal(t('python', 'def f(xs):\n    return [x * x for x in xs]\n').spaceComplexity.value, 'O(n)');
});

test("javascript: a method called on another object is not a call to the user's function; this.f() is", () => {
  const s = structureOf('javascript', `class A {\n  size(xs) { return xs.length; }\n  run(xs) { return other.size(xs) + this.size(xs) + size(xs); }\n}\n`);
  assert.deepEqual(s.calls.map((c) => c.name), ['size', 'size']);
  // an anonymous callback is part of its caller, not a function of its own
  const cb = structureOf('javascript', `function f(xs) { return xs.map((x) => x * 2); }`);
  assert.deepEqual(cb.fns.map((f) => f.name), ['f']);
  assert.deepEqual(cb.loops.map((l) => l.kind), ['callback']);
});

test('c++: qualified and template names, operators (always reachable) and lambdas bound to names', () => {
  const s = structureOf('cpp', `struct P { int x; bool operator<(const P& o) const { return x < o.x; } };\nint Solution::best(vector<int>& a) { auto twice = [&](int v) { return v * 2; }; return twice(a[0]) + maxOf<int>(a); }\n`);
  assert.deepEqual(s.fns.map((f) => [f.name, f.implicit]), [['operator<', true], ['best', false], ['twice', false]]);
  assert.deepEqual(s.calls.map((c) => c.name), ['twice', 'maxOf']);
});

test('code that does not parse falls back to the text rules and says where parsing stopped', () => {
  const r = t('python', 'def f(xs):\n    total = 0\n    for x in xs:\n        total += x\n    return total +\n');
  assert.equal(r.timeComplexity.value, 'O(n)');
  assert.ok(r.limitations.some((l) => /does not parse cleanly \(the first problem is near line 5\)/.test(l)), r.limitations.join(' | '));
});
