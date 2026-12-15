/**
 * Golden regression corpus for the static complexity analyzer.
 *
 * Each fixture states what a careful human reviewer would answer. `time` and `space` are exact
 * expected values in the analyzer's notation (Unicode superscripts: O(n²), O(log² n)).
 * `confidence` lists the confidence levels that are acceptable; `inconclusive` means the analyzer
 * must refuse to give a bound. `constructs` must all be reported as patterns; `notConstructs` must
 * not be. `limitation` is a substring one of the limitations must contain.
 *
 * `knownGap` marks a case the analyzer is known to get wrong. Those run as todo tests so the gap
 * stays visible without failing the suite; remove the flag when the analyzer is fixed.
 */
export type Confidence = 'high' | 'medium' | 'low' | 'inconclusive';

export interface ComplexityFixture {
  id: string;
  description: string;
  language: 'cpp' | 'python' | 'java' | 'javascript';
  code: string;
  time: string;
  space: string;
  confidence: Confidence[];
  constructs?: string[];
  notConstructs?: string[];
  limitation?: string;
  knownGap?: string;
}

const INCONCLUSIVE = 'Inconclusive';

export const corpus: ComplexityFixture[] = [
  // ---------------------------------------------------------------- C++
  {
    id: 'cpp-single-loop',
    description: 'One loop over the input',
    language: 'cpp',
    code: `int main(){ int n; cin >> n; long s = 0; for (int i = 0; i < n; i++) s += i; cout << s; }`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
    notConstructs: ['Nested loops'],
  },
  {
    id: 'cpp-sequential-loops',
    description: 'Two loops one after the other are O(n), not O(n²)',
    language: 'cpp',
    code: `int main(){ int n; cin>>n;\n for(int i=0;i<n;i++) cout<<i;\n for(int j=0;j<n;j++) cout<<j;\n}`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
    notConstructs: ['Nested loops'],
  },
  {
    id: 'cpp-nested-loops',
    description: 'A loop over the input inside another',
    language: 'cpp',
    code: `int main(){ int n; cin>>n;\n for(int i=0;i<n;i++)\n  for(int j=0;j<n;j++) cout<<i*j;\n}`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
    constructs: ['Nested loops'],
  },
  {
    id: 'cpp-triangular',
    description: 'Inner loop starts at the outer index: still quadratic',
    language: 'cpp',
    code: `int main(){ int n; cin>>n;\n for(int i=0;i<n;i++)\n  for(int j=i+1;j<n;j++) cout<<i+j;\n}`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-constant-bound',
    description: 'A loop with a literal bound does not grow with the input',
    language: 'cpp',
    code: `int main(){ for(int i=0;i<10;i++) cout<<i; }`,
    time: 'O(1)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'cpp-doubling',
    description: 'A loop whose counter doubles runs log n times',
    language: 'cpp',
    code: `int main(){ int n; cin>>n; for(int i=1;i<n;i*=2) cout<<i; }`,
    time: 'O(log n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-halving-while',
    description: 'A while loop that halves n',
    language: 'cpp',
    code: `int main(){ int n; cin>>n; int c=0; while(n>1){ n/=2; c++; } cout<<c; }`,
    time: 'O(log n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-linear-times-log',
    description: 'A log loop inside a linear loop',
    language: 'cpp',
    code: `int main(){ int n; cin>>n;\n for(int i=0;i<n;i++)\n  for(int j=1;j<n;j*=2) cout<<j;\n}`,
    time: 'O(n log n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-early-break',
    description: 'A break does not change the worst case',
    language: 'cpp',
    code: `int find(vector<int>& a, int t){\n for(int i=0;i<(int)a.size();i++){ if(a[i]==t) return i; }\n return -1;\n}`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-helper-in-loop',
    description: 'A linear helper called inside a linear loop',
    language: 'cpp',
    code: `int sum(vector<int>& a){ int s=0; for(int x: a) s+=x; return s; }\nint main(){ vector<int> a(100); int n; cin>>n; int t=0;\n for(int i=0;i<n;i++) t+=sum(a);\n cout<<t; }`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'cpp-helper-twice',
    description: 'A linear helper called twice in sequence is still linear',
    language: 'cpp',
    code: `int sum(vector<int>& a){ int s=0; for(int x: a) s+=x; return s; }\nint solve(vector<int>& a){ return sum(a) + sum(a); }`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-uncalled-helper',
    description: 'A function nothing calls does not set the bound',
    language: 'cpp',
    code: `void unused(int n){\n for(int i=0;i<n;i++)\n  for(int j=0;j<n;j++) cout<<i;\n}\nint main(){ int n; cin>>n;\n for(int i=0;i<n;i++) cout<<i;\n}`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
    limitation: 'never called',
  },
  {
    id: 'cpp-method-call-from-main',
    description: 'A method reached through obj.method() from main still counts',
    language: 'cpp',
    code: `class S { public: int go(int n){ int c=0; for(int i=0;i<n;i++) for(int j=0;j<n;j++) c++; return c; } };\nint main(){ S s; int n; cin>>n; cout<<s.go(n); }`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'cpp-factorial',
    description: 'Linear recursion: one call shrinking by one',
    language: 'cpp',
    code: `long long f(int n){\n if (n <= 1) return 1;\n return n * f(n - 1);\n}`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
    constructs: ['Recursion'],
  },
  {
    id: 'cpp-fibonacci',
    description: 'Two unmemoised recursive calls: exponential',
    language: 'cpp',
    code: `int fib(int n){\n if (n < 2) return n;\n return fib(n - 1) + fib(n - 2);\n}`,
    time: 'O(2^n)',
    space: 'O(n)',
    confidence: ['medium'],
    constructs: ['Recursion'],
  },
  {
    id: 'cpp-binary-search-recursive',
    description: 'Recursion into one half via mid ± 1 on exclusive branches',
    language: 'cpp',
    code: `int bs(vector<int>& a, int lo, int hi, int t){\n if (lo > hi) return -1;\n int mid = (lo + hi) / 2;\n if (a[mid] == t) return mid;\n if (a[mid] < t) return bs(a, mid + 1, hi, t);\n return bs(a, lo, mid - 1, t);\n}`,
    time: 'O(log n)',
    space: 'O(log n)',
    confidence: ['medium'],
    notConstructs: ['Divide and conquer'],
  },
  {
    id: 'cpp-binary-search-iterative',
    description: 'Iterative binary search',
    language: 'cpp',
    code: `int bs(vector<int>& a, int t){\n int lo=0, hi=a.size()-1;\n while(lo<=hi){ int mid=lo+(hi-lo)/2; if(a[mid]==t) return mid; if(a[mid]<t) lo=mid+1; else hi=mid-1; }\n return -1;\n}`,
    time: 'O(log n)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'cpp-merge-sort',
    description: 'Divide and conquer with a linear merge',
    language: 'cpp',
    code: `void merge(vector<int>& a, int l, int m, int r){\n vector<int> tmp;\n int i=l,j=m+1;\n while(i<=m&&j<=r){ if(a[i]<a[j]) tmp.push_back(a[i++]); else tmp.push_back(a[j++]); }\n while(i<=m) tmp.push_back(a[i++]);\n while(j<=r) tmp.push_back(a[j++]);\n for(int k=0;k<tmp.size();k++) a[l+k]=tmp[k];\n}\nvoid ms(vector<int>& a, int l, int r){\n if(l>=r) return;\n int m=(l+r)/2;\n ms(a,l,m);\n ms(a,m+1,r);\n merge(a,l,m,r);\n}`,
    time: 'O(n log n)',
    space: 'O(n)',
    confidence: ['medium'],
    constructs: ['Divide and conquer'],
  },
  {
    id: 'cpp-tree-height',
    description: 'Structural recursion over a tree visits every node once',
    language: 'cpp',
    code: `int height(Node* root){\n if (!root) return 0;\n return 1 + max(height(root->left), height(root->right));\n}`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['medium'],
    constructs: ['Depth-first search'],
  },
  {
    id: 'cpp-sort',
    description: 'std::sort dominates a linear pass',
    language: 'cpp',
    code: `int solve(vector<int>& a){ sort(a.begin(), a.end()); int s=0; for(int x: a) s+=x; return s; }`,
    time: 'O(n log n)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
    constructs: ['Sorting'],
  },
  {
    id: 'cpp-matrix',
    description: 'An n × n table',
    language: 'cpp',
    code: `int main(){ int n; cin>>n; vector<vector<int>> g(n, vector<int>(n, 0)); for(int i=0;i<n;i++) for(int j=0;j<n;j++) g[i][j]=i+j; }`,
    time: 'O(n²)',
    space: 'O(n²)',
    confidence: ['high'],
  },
  {
    id: 'cpp-hashmap',
    description: 'A hash map that grows once per element',
    language: 'cpp',
    code: `bool dup(vector<int>& a){ unordered_set<int> seen; for(int x: a){ if(seen.count(x)) return true; seen.insert(x); } return false; }`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
    constructs: ['Hashing'],
  },
  {
    id: 'cpp-copy',
    description: 'Copy construction of a vector costs O(n) memory',
    language: 'cpp',
    code: `int smallest(vector<int> a){\n vector<int> b = a;\n sort(b.begin(), b.end());\n return b[0];\n}`,
    time: 'O(n log n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'cpp-in-place',
    description: 'Swapping in place uses no extra memory',
    language: 'cpp',
    code: `void rev(vector<int>& a){ int i=0, j=a.size()-1; while(i<j){ swap(a[i], a[j]); i++; j--; } }`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'cpp-ackermann',
    description: 'A recursive call inside another call\'s arguments has no supported bound',
    language: 'cpp',
    code: `int A(int m, int n){\n if(m==0) return n+1;\n if(n==0) return A(m-1, 1);\n return A(m-1, A(m, n-1));\n}`,
    time: INCONCLUSIVE,
    space: 'O(n)',
    confidence: ['inconclusive'],
  },
  {
    id: 'cpp-unbalanced',
    description: 'Broken syntax is reported as unreadable, not guessed',
    language: 'cpp',
    code: `int main(){ for(int i=0;i<n;i++){ cout<<i; }`,
    time: INCONCLUSIVE,
    space: INCONCLUSIVE,
    confidence: ['inconclusive'],
  },

  // ---------------------------------------------------------------- Python
  {
    id: 'py-sequential',
    description: 'Two passes over a list',
    language: 'python',
    code: `def f(a):\n    for x in a:\n        print(x)\n    for x in a:\n        print(x)\n`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
    notConstructs: ['Nested loops'],
  },
  {
    id: 'py-nested',
    description: 'All pairs',
    language: 'python',
    code: `def f(a):\n    for x in a:\n        for y in a:\n            print(x + y)\n`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
    constructs: ['Nested loops'],
  },
  {
    id: 'py-helper-in-loop',
    description: 'A linear helper inside a loop',
    language: 'python',
    code: `def total(a):\n    s = 0\n    for x in a:\n        s += x\n    return s\n\ndef f(a):\n    out = 0\n    for _ in a:\n        out += total(a)\n    return out\n`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'py-in-operator-on-list',
    description: 'x in list inside a loop is a hidden linear scan',
    language: 'python',
    code: `def f(a, b):\n    out = 0\n    for x in a:\n        if b.count(x):\n            out += 1\n    return out\n`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['medium'],
  },
  {
    id: 'py-halving',
    description: 'Integer division by two in a while loop',
    language: 'python',
    code: `def f(n):\n    c = 0\n    while n > 1:\n        n //= 2\n        c += 1\n    return c\n`,
    time: 'O(log n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'py-sorted',
    description: 'sorted() makes an O(n) copy and costs O(n log n)',
    language: 'python',
    code: `def f(a):\n    b = sorted(a)\n    return b[0]\n`,
    time: 'O(n log n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
    constructs: ['Sorting'],
  },
  {
    id: 'py-copy-method',
    description: 'list.copy() is a full copy',
    language: 'python',
    code: `def f(a):\n    b = a.copy()\n    b.reverse()\n    return b\n`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'py-dict-counter',
    description: 'A dictionary filled once per element',
    language: 'python',
    code: `def f(a):\n    seen = {}\n    for x in a:\n        seen[x] = seen.get(x, 0) + 1\n    return seen\n`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
    constructs: ['Hashing'],
  },
  {
    id: 'py-memoised',
    description: 'Memoised recursion: the analyzer does not count states, so it refuses',
    language: 'python',
    code: `from functools import lru_cache\n\n@lru_cache(None)\ndef fib(n):\n    if n < 2:\n        return n\n    return fib(n - 1) + fib(n - 2)\n`,
    time: INCONCLUSIVE,
    space: 'O(n)',
    confidence: ['inconclusive'],
    constructs: ['Memoization'],
  },
  {
    id: 'py-binary-search-recursive',
    description: 'Python recursion into one half on exclusive branches',
    language: 'python',
    code: `def bs(a, lo, hi, t):\n    if lo > hi:\n        return -1\n    mid = (lo + hi) // 2\n    if a[mid] == t:\n        return mid\n    if a[mid] < t:\n        return bs(a, mid + 1, hi, t)\n    return bs(a, lo, mid - 1, t)\n`,
    time: 'O(log n)',
    space: 'O(log n)',
    confidence: ['medium'],
  },
  {
    id: 'py-mutual-recursion',
    description: 'Mutual recursion is not modelled and must say so',
    language: 'python',
    code: `def is_even(n):\n    if n == 0:\n        return True\n    return is_odd(n - 1)\n\ndef is_odd(n):\n    if n == 0:\n        return False\n    return is_even(n - 1)\n`,
    time: INCONCLUSIVE,
    space: 'O(1)',
    confidence: ['inconclusive'],
    limitation: 'mutual recursion',
  },

  // ---------------------------------------------------------------- Java
  {
    id: 'java-nested',
    description: 'All pairs in a method',
    language: 'java',
    code: `class S {\n  int f(int[] a){\n    int c = 0;\n    for (int i = 0; i < a.length; i++)\n      for (int j = 0; j < a.length; j++) c += a[i] * a[j];\n    return c;\n  }\n}`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'java-sequential',
    description: 'Two passes',
    language: 'java',
    code: `class S {\n  int f(int[] a){\n    int c = 0;\n    for (int x : a) c += x;\n    for (int x : a) c -= x;\n    return c;\n  }\n}`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'java-arrays-sort',
    description: 'Arrays.sort',
    language: 'java',
    code: `class S {\n  int f(int[] a){\n    Arrays.sort(a);\n    return a[0];\n  }\n}`,
    time: 'O(n log n)',
    space: 'O(1)',
    confidence: ['high', 'medium'],
    constructs: ['Sorting'],
  },
  {
    id: 'java-hashmap',
    description: 'HashMap filled once per element',
    language: 'java',
    code: `class S {\n  int f(int[] a){\n    Map<Integer,Integer> m = new HashMap<>();\n    for (int x : a) m.put(x, m.getOrDefault(x, 0) + 1);\n    return m.size();\n  }\n}`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
    constructs: ['Hashing'],
  },
  {
    id: 'java-clone',
    description: 'array.clone() is a full copy',
    language: 'java',
    code: `class S {\n  int[] f(int[] a){\n    int[] b = a.clone();\n    return b;\n  }\n}`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'java-dp-table',
    description: 'A 2D DP table',
    language: 'java',
    code: `class S {\n  int lcs(String a, String b){\n    int n = a.length(), m = b.length();\n    int[][] dp = new int[n + 1][m + 1];\n    for (int i = 1; i <= n; i++)\n      for (int j = 1; j <= m; j++)\n        dp[i][j] = a.charAt(i-1) == b.charAt(j-1) ? dp[i-1][j-1] + 1 : Math.max(dp[i-1][j], dp[i][j-1]);\n    return dp[n][m];\n  }\n}`,
    time: 'O(n²)',
    space: 'O(n²)',
    confidence: ['high', 'medium'],
    constructs: ['Dynamic programming'],
  },

  // ---------------------------------------------------------------- JavaScript
  {
    id: 'js-nested',
    description: 'All pairs',
    language: 'javascript',
    code: `function f(a){\n  let c = 0;\n  for (let i = 0; i < a.length; i++)\n    for (let j = 0; j < a.length; j++) c += a[i] * a[j];\n  return c;\n}`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'js-includes-in-loop',
    description: 'includes() inside a loop is a hidden linear scan',
    language: 'javascript',
    code: `function f(a, b){\n  let c = 0;\n  for (const x of a) if (b.includes(x)) c++;\n  return c;\n}`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['medium'],
  },
  {
    id: 'js-set',
    description: 'A Set makes membership O(1)',
    language: 'javascript',
    code: `function f(a, b){\n  const s = new Set(b);\n  let c = 0;\n  for (const x of a) if (s.has(x)) c++;\n  return c;\n}`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
    constructs: ['Hashing'],
  },
  {
    id: 'js-spread-copy',
    description: 'Spreading an array copies it',
    language: 'javascript',
    code: `function f(a){\n  const b = [...a];\n  b.sort((x, y) => x - y);\n  return b[0];\n}`,
    time: 'O(n log n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
  },
  {
    id: 'js-callback-helper',
    description: 'A helper passed as a callback is reached and counted',
    language: 'javascript',
    code: `function sq(x){ let s = 0; for (let i = 0; i < x; i++) s += x; return s; }\nconsole.log([1,2,3].map(sq));`,
    time: 'O(n)',
    space: 'O(n)',
    confidence: ['high', 'medium'],
  },
  // ---------------------------------------------------------------- syntax-tree cases (Phase 5)
  // Cases the text rules got wrong or could only reach by luck: they need real scopes, calls and headers.
  {
    id: 'py-multiline-loop-headers',
    description: 'Loop headers split across lines are still loops (the syntax tree reads them whole)',
    language: 'python',
    code: `def count_pairs(xs):
    n = len(xs)
    total = 0
    for i in range(
            n):
        for j in range(
                i + 1, n):
            if xs[i] + xs[j] == 0:
                total += 1
    return total

print(count_pairs([1, -1, 2, -2]))
`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
    constructs: ['Nested loops'],
  },
  {
    id: 'py-multiline-comprehension',
    description: 'A comprehension laid out over several lines, with two for clauses, builds n² pairs',
    language: 'python',
    code: `def ordered_pairs(xs):
    return [
        (a, b)
        for a in xs
        for b in xs
        if a < b
    ]

print(len(ordered_pairs([3, 1, 2])))
`,
    time: 'O(n²)',
    space: 'O(n²)',
    confidence: ['high'],
    constructs: ['Nested loops'],
  },
  {
    id: 'py-lambda-closure',
    description: 'A lambda bound to a name is a function: calling it per element multiplies its generator scan',
    language: 'python',
    code: `def count_smaller(xs):
    smaller = lambda x: sum(1 for y in xs if y < x)
    return [smaller(x) for x in xs]

print(count_smaller([5, 2, 6, 1]))
`,
    time: 'O(n²)',
    space: 'O(n)',
    confidence: ['high'],
  },
  {
    id: 'py-stacked-decorators-memo',
    description: 'lru_cache under another decorator still memoises: no exponential guess',
    language: 'python',
    code: `import functools

def trace(f):
    return f

@functools.lru_cache(maxsize=None)
@trace
def ways(n):
    if n < 2:
        return 1
    return ways(n - 1) + ways(n - 2)

print(ways(30))
`,
    time: INCONCLUSIVE,
    space: 'O(n)',
    confidence: ['inconclusive'],
    constructs: ['Memoization'],
  },
  {
    id: 'py-shadowed-container',
    description: 'A list in one function and a number of the same name in another: only the number grows in a loop',
    language: 'python',
    code: `def first_three(xs):
    res = []
    for i in range(3):
        res.append(xs[i])
    return res

def total(xs):
    res = 0
    for x in xs:
        res += x
    return res

print(total([1, 2, 3, 4]), first_three([4, 5, 6]))
`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-template-call-in-loop',
    description: 'An explicit template call maxOf<int>(v) inside a loop is a call, so its loop nests',
    language: 'cpp',
    code: `#include <bits/stdc++.h>
using namespace std;

template <typename T>
T maxOf(const vector<T>& a) {
    T best = a[0];
    for (const T& x : a) best = max(best, x);
    return best;
}

int main() {
    int n; cin >> n;
    vector<int> v(n);
    long long s = 0;
    for (int i = 0; i < n; i++) s += maxOf<int>(v);
    cout << s;
}
`,
    time: 'O(n²)',
    space: 'O(n)',
    confidence: ['high'],
  },
  {
    id: 'cpp-shadowed-accumulator',
    description: 'A vector filled three times and an unrelated long of the same name summed over the input',
    language: 'cpp',
    code: `#include <bits/stdc++.h>
using namespace std;

int firstThree(vector<int>& a) {
    vector<int> seen;
    for (int i = 0; i < 3; i++) seen.push_back(a[i]);
    return seen.size();
}

long long total(vector<int>& a) {
    long long seen = 0;
    for (int x : a) seen += x;
    return seen;
}

int main() {
    vector<int> a = {1, 2, 3, 4};
    cout << total(a) + firstThree(a);
}
`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'cpp-multiline-headers-templates',
    description: 'for headers over three lines each, with nested template types around them',
    language: 'cpp',
    code: `#include <bits/stdc++.h>
using namespace std;

int main() {
    int n; cin >> n;
    map<string, vector<pair<int, int>>> groups;
    vector<vector<int>> grid(n, vector<int>(n));
    for (int i = 0;
         i < n;
         ++i)
        for (int j = 0;
             j < n;
             ++j)
            grid[i][j] = i ^ j;
    cout << grid[n - 1][n - 1] << groups.size();
}
`,
    time: 'O(n²)',
    space: 'O(n²)',
    confidence: ['high'],
    constructs: ['Nested loops'],
  },
  {
    id: 'js-arrow-closure-without-parens',
    description: 'An arrow closure with a bare parameter (x => { ... }) called once per element',
    language: 'javascript',
    code: `function countSmaller(arr) {
  const smaller = x => {
    let c = 0;
    for (const y of arr) if (y < x) c++;
    return c;
  };
  let total = 0;
  for (const x of arr) total += smaller(x);
  return total;
}

console.log(countSmaller([3, 1, 2]));
`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'js-class-field-method',
    description: 'A class field holding an arrow function, called through this inside map',
    language: 'javascript',
    code: `class Ranker {
  countBelow = (arr, x) => {
    let c = 0;
    for (const y of arr) if (y < x) c++;
    return c;
  };

  ranks(arr) {
    return arr.map((x) => this.countBelow(arr, x));
  }
}

console.log(new Ranker().ranks([3, 1, 2]));
`,
    time: 'O(n²)',
    space: 'O(n)',
    confidence: ['medium', 'high'],
  },
  {
    id: 'js-function-expression-binding',
    description: 'A function expression bound to a const and called in a loop (selection sort)',
    language: 'javascript',
    code: `const indexOfMin = function (a, from) {
  let best = from;
  for (let k = from + 1; k < a.length; k++) if (a[k] < a[best]) best = k;
  return best;
};

function selectionSort(a) {
  for (let i = 0; i < a.length; i++) {
    const m = indexOfMin(a, i);
    [a[i], a[m]] = [a[m], a[i]];
  }
  return a;
}

console.log(selectionSort([3, 1, 2]));
`,
    time: 'O(n²)',
    space: 'O(1)',
    confidence: ['high'],
  },
  {
    id: 'java-generic-method-this-call',
    description: 'A generic method called through this. inside a counting loop',
    language: 'java',
    code: `import java.util.*;

class Solution {
    private <T extends Comparable<T>> int countLess(List<T> items, T pivot) {
        int c = 0;
        for (T item : items) if (item.compareTo(pivot) < 0) c++;
        return c;
    }

    public int[] ranks(List<Integer> items) {
        int[] out = new int[items.size()];
        for (int i = 0; i < items.size(); i++) {
            out[i] = this.countLess(items, items.get(i));
        }
        return out;
    }
}
`,
    time: 'O(n²)',
    space: 'O(n)',
    confidence: ['high'],
  },
  {
    id: 'java-call-on-other-object',
    description: "h.total(...) is another object's method, not this class's total, so it adds no loop",
    language: 'java',
    code: `class Counter {
    int total(int[] a) {
        int s = 0;
        for (int x : a) s += x;
        return s;
    }

    int scaled(int[] a, Helper h) {
        int s = 0;
        for (int i = 0; i < a.length; i++) s += h.total(a[i]);
        return s + total(a);
    }
}
`,
    time: 'O(n)',
    space: 'O(1)',
    confidence: ['high'],
  },
];
