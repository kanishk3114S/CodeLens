import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeComplexity } from '../src/services/complexity/analyzer.js';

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

test('a 64 KB submission is analysed in well under two seconds', () => {
  const unit = `int f_X(vector<int>& a) { int s = 0; for (int i = 0; i < a.size(); i++) { for (int j = 0; j < i; j++) s += a[j]; } return s; }\n`;
  let code = '';
  for (let k = 0; Buffer.byteLength(code) + unit.length < 64 * 1024; k++) code += unit.replace('X', String(k));
  const started = Date.now();
  const r = t('cpp', code);
  assert.equal(r.timeComplexity.value, 'O(n²)');
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
});
