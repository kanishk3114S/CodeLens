import { astReady, readStructure } from './ast.js';
import { balanced, familyOf, innermostLookup, lineOf, matchBracket, pythonBlockEnd, stripCommentsAndStrings, type Family } from './source.js';
import { cmp, format, LOG, max, mul, N, NLOGN, ONE, SQRT, type Term } from './terms.js';

/**
 * Deterministic complexity estimation (PRD 9.2-9.5, Tier 1 and part of Tier 2).
 * The program's structure (function and method scopes, loops, comprehensions, call sites, declared
 * names) comes from a real syntax tree (ast.ts). Rules then read loop bounds, recursion shape, common
 * library calls and container growth from that structure. It is still an estimate, not a proof, and
 * every result says how confident it is and why. Code that does not parse cleanly falls back to text
 * rules for its structure, and the result says so.
 */

export const ANALYZER_VERSION = 'ast-0.4.0';

export type Confidence = 'high' | 'medium' | 'low' | 'inconclusive';
export interface Estimate {
  value: string;
  confidence: Confidence;
  reason: string;
}
export interface Evidence {
  line: number;
  detail: string;
}
export interface SpaceItem {
  line: number;
  detail: string;
  /** How the structure grows, as a Big-O term (O(1) for fixed-size storage). */
  growth: string;
}
export interface ComplexityResult {
  analyzerVersion: string;
  language: string;
  isEstimate: true;
  timeComplexity: Estimate;
  /** Auxiliary space: memory beyond the input (see spaceBreakdown.inputNote). */
  spaceComplexity: Estimate;
  recursion: { detected: boolean; functions: string[]; stackDepth: string | null };
  patterns: Array<{ name: string; evidence: string; line: number }>;
  observations: Array<{ message: string; line: number }>;
  evidence: Evidence[];
  /** The code regions that set the time bound: the costliest loop nests and the dominant recursion. */
  bottlenecks: Array<{ line: number; detail: string; cost: string }>;
  spaceBreakdown: { auxiliary: SpaceItem[]; recursionStack: string | null; inputNote: string };
  /** Structural facts used by the scoring rubric (deterministic, not a judgement). */
  structure: { functions: Array<{ name: string; line: number; lines: number }>; maxLoopNesting: number };
  limitations: string[];
}

interface Loop {
  start: number;
  bodyStart: number;
  bodyEnd: number;
  line: number;
  header: string;
  body: string;
  kind: 'for' | 'while' | 'foreach' | 'comprehension' | 'callback';
  parent: Loop | null;
  children: Loop[];
  factor: Term;
  note: string;
  confidence: Confidence;
  /** A while loop that drains a queue or stack (a BFS/DFS work list). */
  worklist?: boolean;
  /** A generator expression (from the syntax tree): it builds no collection. */
  lazy?: boolean;
}

interface Fn {
  name: string;
  start: number;
  bodyStart: number;
  bodyEnd: number;
  line: number;
  memoDecorated: boolean;
  /** Invoked by the language rather than by name (C++ operators, destructors): always reachable. */
  implicit?: boolean;
}

interface CallCost {
  pos: number;
  term: Term;
  detail: string;
  /** Linear work that reads as avoidable when it sits inside a loop. */
  flagInLoop: boolean;
}

const RANK: Record<Confidence, number> = { high: 3, medium: 2, low: 1, inconclusive: 0 };
const lower = (a: Confidence, b: Confidence): Confidence => (RANK[a] <= RANK[b] ? a : b);

const KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'do', 'sizeof', 'function', 'new', 'throw',
  'case', 'typeof', 'synchronized', 'try', 'finally', 'with', 'elif', 'not', 'and', 'or', 'in', 'of',
]);

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits on a separator at bracket depth 0. */
function splitTop(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === sep && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

const isLiteral = (s: string) => /^\s*-?\d+(\.\d+)?\s*$/.test(s);

// ------------------------------------------------------------------ loops

function cStatementEnd(text: string, pos: number): number {
  let i = pos;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] === '{') {
    const close = matchBracket(text, i);
    return close === -1 ? text.length : close + 1;
  }
  const kw = /^(for|while|if)\b\s*\(/.exec(text.slice(i, i + 12));
  if (kw) {
    const open = text.indexOf('(', i);
    const close = matchBracket(text, open);
    if (close === -1) return text.length;
    let end = cStatementEnd(text, close + 1);
    const rest = /^\s*else\b/.exec(text.slice(end));
    if (kw[1] === 'if' && rest) end = cStatementEnd(text, end + rest[0].length);
    return end;
  }
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) {
      if (depth === 0) return j;
      depth--;
    } else if (ch === ';' && depth === 0) return j + 1;
  }
  return text.length;
}

function findLoopsC(text: string, language: string): Loop[] {
  const loops: Loop[] = [];
  const skip = new Set<number>();
  const re = /\b(for|while|do)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const at = m.index;
    if (skip.has(at)) continue;
    if (m[1] === 'do') {
      const brace = text.slice(at + 2).search(/\S/) + at + 2;
      if (text[brace] !== '{') continue;
      const close = matchBracket(text, brace);
      if (close === -1) continue;
      const w = /^\s*while\s*\(/.exec(text.slice(close + 1));
      let header = '';
      if (w) {
        const wAt = close + 1 + w[0].indexOf('while');
        skip.add(wAt);
        const open = text.indexOf('(', wAt);
        header = text.slice(open + 1, Math.max(open + 1, matchBracket(text, open)));
      }
      loops.push(makeLoop(text, at, brace + 1, close, header, 'while'));
      continue;
    }
    const open = text.slice(at).search(/\(/) + at;
    if (!/^\s*$/.test(text.slice(at + m[1].length, open))) continue;
    const close = matchBracket(text, open);
    if (close === -1) continue;
    const header = text.slice(open + 1, close);
    const end = cStatementEnd(text, close + 1);
    let bodyStart = close + 1;
    while (bodyStart < end && /\s/.test(text[bodyStart])) bodyStart++;
    if (text[bodyStart] === '{') bodyStart++;
    const isForeach =
      m[1] === 'for' &&
      splitTop(header, ';').length < 3 &&
      (/[^:]:[^:]/.test(header) || (language === 'javascript' && /\b(of|in)\b/.test(header)));
    loops.push(makeLoop(text, at, bodyStart, end, header, m[1] === 'while' ? 'while' : isForeach ? 'foreach' : 'for'));
  }
  // Higher-order iteration over a collection: arr.forEach(...), .map(...), stream().map(...)
  const hof = /\.(forEach|map|filter|reduce|some|every|find|findIndex|flatMap|sum|anyMatch|allMatch)\s*\(/g;
  if (language === 'javascript' || language === 'java') {
    while ((m = hof.exec(text))) {
      const open = m.index + m[0].length - 1;
      const close = matchBracket(text, open);
      if (close === -1) continue;
      const inner = text.slice(open + 1, close);
      if (!/=>|->|function/.test(inner) && language === 'javascript') continue;
      loops.push(makeLoop(text, m.index, open + 1, close, `.${m[1]}(...)`, 'callback'));
    }
  }
  return loops;
}

function findLoopsPython(text: string): Loop[] {
  const loops: Loop[] = [];
  const lineRe = /^([ \t]*)(for|while)\b(.*)$/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text))) {
    const lineStart = m.index;
    const kwAt = lineStart + m[1].length;
    const lineEnd = text.indexOf('\n', lineStart) === -1 ? text.length : text.indexOf('\n', lineStart);
    const lineText = text.slice(kwAt, lineEnd);
    const colon = lineText.lastIndexOf(':');
    if (colon === -1) continue;
    const header = lineText.slice(m[2].length, colon).trim();
    const end = pythonBlockEnd(text, lineStart);
    const bodyStart = end === lineEnd ? kwAt + colon + 1 : lineEnd + 1;
    loops.push(makeLoop(text, kwAt, bodyStart, end, header, m[2] === 'while' ? 'while' : 'foreach'));
  }
  // Comprehensions and generator expressions: [f(x) for x in xs], sum(x for x in xs)
  const forRe = /\bfor\b/g;
  while ((m = forRe.exec(text))) {
    const at = m.index;
    const lineStart = text.lastIndexOf('\n', at) + 1;
    if (text.slice(lineStart, at).trim() === '') continue; // a for statement, handled above
    let depth = 0;
    let open = -1;
    for (let i = at - 1; i >= 0; i--) {
      const ch = text[i];
      if (')]}'.includes(ch)) depth++;
      else if ('([{'.includes(ch)) {
        if (depth === 0) {
          open = i;
          break;
        }
        depth--;
      }
    }
    if (open === -1) continue;
    const close = matchBracket(text, open);
    if (close === -1) continue;
    const tail = text.slice(at + 3, close);
    const header = tail.split(/\bfor\b|\bif\b/)[0].trim();
    // The first `for` of a comprehension owns the whole bracket; a later `for` in the same bracket nests in it.
    const first = !/\bfor\b/.test(text.slice(open + 1, at));
    loops.push(
      first
        ? makeLoop(text, open, open + 1, close, header, 'comprehension')
        : makeLoop(text, at, at + 3, close, header, 'comprehension'),
    );
  }
  return loops;
}

function makeLoop(text: string, start: number, bodyStart: number, bodyEnd: number, header: string, kind: Loop['kind']): Loop {
  return {
    start,
    bodyStart,
    bodyEnd,
    line: lineOf(text, start),
    header: header.trim(),
    body: text.slice(bodyStart, bodyEnd),
    kind,
    parent: null,
    children: [],
    factor: N,
    note: '',
    confidence: 'high',
  };
}

function nest(loops: Loop[], length: number): void {
  loops.sort((a, b) => a.start - b.start || b.bodyEnd - a.bodyEnd);
  // A loop's parent is the loop whose body holds its keyword with the greatest bodyStart (the last
  // listed among equals). A loop's keyword always precedes its own body, so it is never its own parent.
  const enclosing = innermostLookup(loops, length, 'last');
  for (const loop of loops) {
    const best = enclosing(loop.start);
    loop.parent = best;
    best?.children.push(loop);
  }
}

const incremented = (body: string, v: string) =>
  new RegExp(`(\\b${reEscape(v)}\\s*(\\+\\+|--|\\+=\\s*\\d+|-=\\s*\\d+))|((\\+\\+|--)\\s*${reEscape(v)}\\b)`).test(body);

function classifyLoop(loop: Loop, family: Family, patterns: PatternSink): void {
  const h = loop.header;
  const b = loop.body;
  const logUpdate = /(\*=|\/=|<<=|>>=|\/\/=)\s*\w/;
  const set = (factor: Term, note: string, confidence: Confidence = 'high') => {
    loop.factor = factor;
    loop.note = note;
    loop.confidence = confidence;
  };

  if (loop.kind === 'callback') return set(N, `${h} iterates over a collection`, 'medium');

  if (loop.kind === 'for') {
    const [init = '', cond = '', update = ''] = splitTop(h, ';');
    const loopVar = /([A-Za-z_]\w*)\s*=(?!=)/.exec(init)?.[1];
    // i = i / 2, i = Math.floor(i / 2), i = i * 3, i = i >> 1: the variable is rescaled by a constant
    const rescaled =
      loopVar !== undefined &&
      new RegExp(`\\b${reEscape(loopVar)}\\s*=(?!=)[^;]*\\b${reEscape(loopVar)}\\b\\s*(?:[*/]\\s*\\d|>>\\s*\\d|<<\\s*\\d)`).test(update);
    if (logUpdate.test(update) || rescaled || /=\s*\w+\s*[*/]\s*\d/.test(update)) return set(LOG, 'the loop variable is multiplied or divided each step');
    if (/\w\s*\*\s*\w+\s*<=?/.test(cond)) return set(SQRT, 'the loop runs while i·i stays within the bound');
    const rhs = /(<=|<|>=|>|!=)\s*(.+)$/.exec(cond);
    const initValue = /=\s*(.+)$/.exec(init)?.[1] ?? '';
    if (rhs && isLiteral(rhs[2]) && (isLiteral(initValue) || init.trim() === '')) {
      return set(ONE, `a fixed number of iterations (bound ${rhs[2].trim()})`);
    }
    if (!cond.trim()) return set(N, 'a for loop with no condition: its exit is inside the body', 'low');
    return set(N, 'a counting loop whose bound grows with the input');
  }

  if (loop.kind === 'foreach' || loop.kind === 'comprehension') {
    if (family === 'python') {
      const rng = /\brange\s*\((.*)\)\s*$/.exec(h);
      if (rng) {
        const args = splitTop(rng[1], ',');
        if (args.every(isLiteral)) return set(ONE, `range over literal bounds (${rng[1].trim()})`);
        if (/\*\*\s*0?\.5|sqrt|isqrt/.test(rng[1])) return set(SQRT, 'range up to the square root of the bound');
        return set(N, 'range() whose bound grows with the input');
      }
      if (/^\s*\w+(\s*,\s*\w+)*\s+in\s+\[[^\]]*\]\s*$/.test(h) && !/\bfor\b/.test(h)) {
        const items = /\[([^\]]*)\]/.exec(h)?.[1] ?? '';
        if (splitTop(items, ',').length <= 8) return set(ONE, 'iterates over a short literal list');
      }
    }
    return set(N, 'iterates over a collection');
  }

  // while loops
  const binary = /\bmid\b|\bm\s*=/.test(b) && /(\/\s*2|>>\s*1|\/\/\s*2)/.test(b) && /<=?|>=?/.test(h);
  if (binary) {
    patterns.add('Binary search', 'The search range is halved around a midpoint on every iteration.', loop.line);
    return set(LOG, 'the search range halves each iteration (binary search)');
  }
  if (logUpdate.test(b) && h.trim() !== '') {
    const vars = h.match(/[A-Za-z_]\w*/g) ?? [];
    if (vars.some((v) => new RegExp(`\\b${reEscape(v)}\\s*(\\*=|\\/=|>>=|<<=|\\/\\/=)`).test(b) || new RegExp(`\\b${reEscape(v)}\\s*=\\s*${reEscape(v)}\\s*[*/]`).test(b))) {
      return set(LOG, 'the loop variable is multiplied or divided each iteration');
    }
  }
  const tp = /([A-Za-z_]\w*)\s*<=?\s*([A-Za-z_]\w*)/.exec(h);
  if (tp && incremented(b, tp[1]) && new RegExp(`\\b${reEscape(tp[2])}\\s*(--|-=)|--\\s*${reEscape(tp[2])}\\b`).test(b)) {
    patterns.add('Two pointers', `${tp[1]} and ${tp[2]} move toward each other until they meet.`, loop.line);
    return set(N, 'two pointers move toward each other; together they cross the range once');
  }
  const queueish = /!\s*\w+\.(empty|isEmpty)\(\)|\w+\.(length|size\(\))\s*(>\s*0)?\s*$|^\s*\w+\s*$|^\s*len\(\w+\)\s*(>\s*0)?\s*$/.test(h);
  if (queueish) {
    const queue = /\b(queue|deque|popleft|\.front\(\)|\.poll\(\)|\.shift\(\)|\bq\b)/i.test(b + h);
    if (queue) patterns.add('Breadth-first search', 'Items are taken from a queue until it is empty.', loop.line);
    else if (/\bstack\b|\.pop\(\)/i.test(b + h)) patterns.add('Depth-first search', 'Items are taken from an explicit stack until it is empty.', loop.line);
    loop.worklist = true;
    return set(N, 'processes a container until it is empty: assumes each element is added a bounded number of times', 'medium');
  }
  if (/^\s*(true|True|1)\s*$/.test(h)) return set(N, 'an unconditional loop whose exit is inside the body', 'low');
  const vars = h.match(/[A-Za-z_]\w*/g) ?? [];
  if (vars.some((v) => incremented(b, v))) return set(N, 'a while loop that steps its variable by a constant');
  return set(N, 'a while loop whose number of iterations could not be determined', 'low');
}

// ------------------------------------------------------------------ functions

function findFunctions(text: string, family: Family, raw: string): Fn[] {
  const fns: Fn[] = [];
  if (family === 'python') {
    const re = /^([ \t]*)def\s+([A-Za-z_]\w*)\s*\(/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const end = pythonBlockEnd(text, m.index);
      const lineEnd = text.indexOf('\n', m.index);
      const before = raw.slice(Math.max(0, m.index - 200), m.index);
      fns.push({
        name: m[2],
        start: m.index + m[1].length,
        bodyStart: lineEnd === -1 ? end : Math.min(lineEnd + 1, end),
        bodyEnd: end,
        line: lineOf(text, m.index),
        memoDecorated: /@(functools\.)?(lru_cache|cache)\b[^\n]*\n\s*$/.test(before),
      });
    }
    return fns;
  }
  const add = (name: string, start: number, brace: number) => {
    if (KEYWORDS.has(name)) return;
    const close = matchBracket(text, brace);
    if (close === -1) return;
    if (fns.some((f) => f.bodyStart === brace + 1)) return;
    fns.push({ name, start, bodyStart: brace + 1, bodyEnd: close, line: lineOf(text, start), memoDecorated: false });
  };
  const named = /\b([A-Za-z_$][\w$]*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?:const\s*)?(?:noexcept\s*)?(?:->\s*[\w:<>]+\s*)?(?:throws\s+[\w.,\s]+)?\{/g;
  const lambda = /\b([A-Za-z_$][\w$]*)\s*=\s*(?:\[[^\]]*\]\s*)?(?:async\s*)?\(([^()]*)\)\s*(?:->\s*[\w:<>]+\s*|mutable\s*)?(?:=>\s*)?\{/g;
  let m: RegExpExecArray | null;
  while ((m = named.exec(text))) add(m[1], m.index, m.index + m[0].length - 1);
  while ((m = lambda.exec(text))) add(m[1], m.index, m.index + m[0].length - 1);
  return fns;
}

/** Self-call sites inside a function body: their argument text and position. */
function selfCalls(text: string, fn: Fn): Array<{ pos: number; args: string }> {
  const out: Array<{ pos: number; args: string }> = [];
  const re = new RegExp(`(?<![\\w$.])(?:this\\.|self\\.)?${reEscape(fn.name)}\\s*\\(`, 'g');
  const body = text.slice(fn.bodyStart, fn.bodyEnd);
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const open = fn.bodyStart + m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    out.push({ pos: fn.bodyStart + m.index, args: close === -1 ? '' : text.slice(open + 1, close) });
  }
  return out;
}

// ------------------------------------------------------------------ calls with known cost

function findCallCosts(text: string, language: string, family: Family): CallCost[] {
  const costs: CallCost[] = [];
  const scan = (re: RegExp, term: Term, detail: string, flagInLoop: boolean, accept?: (m: RegExpExecArray) => boolean) => {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) if (!accept || accept(m)) costs.push({ pos: m.index, term, detail, flagInLoop });
  };
  const argsOf = (m: RegExpExecArray) => {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(text, open);
    return close === -1 ? '' : text.slice(open + 1, close);
  };

  // Sorting: O(n log n)
  if (family === 'python') scan(/\bsorted\s*\(|\.sort\s*\(/g, NLOGN, 'sorting', false);
  else if (language === 'cpp') scan(/\b(?:std::)?(?:sort|stable_sort)\s*\(/g, NLOGN, 'sorting', false);
  else scan(/\bArrays\.sort\s*\(|\bCollections\.sort\s*\(|\.sort\s*\(/g, NLOGN, 'sorting', false);

  // Linear library work
  if (family === 'python') {
    scan(/\.index\s*\(|\.count\s*\(|\.remove\s*\(/g, N, 'a linear search of a list or string', true);
    scan(/\.pop\s*\(\s*0\s*\)|\.insert\s*\(\s*0\s*,/g, N, 'removing or inserting at the front of a list shifts every element', true);
    scan(/(?<![\w.])(sum|max|min|list|reversed)\s*\(/g, N, 'a full pass over a collection', true, (m) => {
      const a = argsOf(m);
      return a.trim() !== '' && splitTop(a, ',').filter((p) => !/^\s*(key|default|start)\s*=/.test(p)).length === 1;
    });
    scan(/\w\[[^\]\n]*:[^\]\n]*\]/g, N, 'slicing copies part of the sequence', true);
    scan(/\.(copy|reverse)\s*\(\s*\)|\bcopy\.(?:deep)?copy\s*\(/g, N, 'copying or reversing a whole collection', true);
  } else if (language === 'javascript') {
    scan(/\.(indexOf|lastIndexOf|includes)\s*\(/g, N, 'a linear search of an array or string', true);
    scan(/\.(shift|unshift|splice)\s*\(/g, N, 'shifting elements at the front or middle of an array', true);
    scan(/\.(slice|concat)\s*\(|\[\s*\.\.\.\w+/g, N, 'copying an array', true);
    scan(/\bnew\s+(?:Set|Map)\s*\(\s*[A-Za-z_$[]|\bstructuredClone\s*\(|\.reverse\s*\(\s*\)/g, N, 'building or reversing a whole collection', true);
  } else if (language === 'java') {
    scan(/\.(indexOf|lastIndexOf)\s*\(|\.remove\s*\(\s*0\s*\)|\.add\s*\(\s*0\s*,/g, N, 'a linear search or shift in a list', true);
    scan(/\.(substring|toCharArray)\s*\(|\bArrays\.copyOf(Range)?\s*\(|\.clone\s*\(\s*\)/g, N, 'copying a string or array', true);
  } else {
    scan(/\b(?:std::)?(find|count|accumulate|max_element|min_element|reverse)\s*\(\s*\w+\.begin/g, N, 'a full pass over a range', true);
    scan(/\.substr\s*\(/g, N, 'copying part of a string', true);
    scan(/\.erase\s*\(\s*\w+\.begin\s*\(\s*\)\s*\)|\.insert\s*\(\s*\w+\.begin\s*\(\s*\)/g, N, 'erasing or inserting at the front of a vector shifts every element', true);
  }

  // Ordered containers and heaps: O(log n) per operation
  const logNames = new Set<string>();
  const decl =
    language === 'cpp'
      ? /\b(?:std::)?(?:priority_queue|set|map|multiset|multimap)\s*<[^;]*?>\s*(\w+)/g
      : language === 'java'
        ? /\b(?:PriorityQueue|TreeMap|TreeSet)\s*<[^;]*?>\s*(\w+)\s*=/g
        : null;
  if (decl) {
    let m: RegExpExecArray | null;
    while ((m = decl.exec(text))) logNames.add(m[1]);
  }
  for (const name of logNames) {
    scan(new RegExp(`\\b${reEscape(name)}\\s*\\.\\s*(push|pop|insert|erase|find|count|emplace|offer|poll|add|remove|put|get|containsKey|lower_bound|upper_bound)\\s*\\(`, 'g'), LOG, `an O(log n) operation on ${name}`, false);
  }
  if (family === 'python') scan(/\bheapq\.(heappush|heappop|heappushpop|heapreplace)\s*\(|\bheap(push|pop)\s*\(/g, LOG, 'a heap operation', false);
  if (language === 'cpp') scan(/\b(?:std::)?(lower_bound|upper_bound|binary_search)\s*\(/g, LOG, 'a binary search', false);
  if (family === 'python') scan(/\bbisect\.(bisect_left|bisect_right|bisect|insort)\s*\(|\bbisect_(left|right)\s*\(/g, LOG, 'a binary search', false);
  if (language === 'java') scan(/\b(Arrays|Collections)\.binarySearch\s*\(/g, LOG, 'a binary search', false);
  return costs;
}

// ------------------------------------------------------------------ patterns

class PatternSink {
  readonly list: Array<{ name: string; evidence: string; line: number }> = [];
  add(name: string, evidence: string, line: number) {
    if (!this.list.some((p) => p.name === name)) this.list.push({ name, evidence, line });
  }
}

// ------------------------------------------------------------------ the analysis

export function analyzeComplexity(language: string, source: string): ComplexityResult {
  const family = familyOf(language);
  const text = stripCommentsAndStrings(source, family);
  const patterns = new PatternSink();
  const observations: Array<{ message: string; line: number }> = [];
  const evidence: Evidence[] = [];
  const limitations: string[] = [
    'This is a static estimate read from the structure of the source. It does not run the code and is not a runtime measurement.',
    'Loop bounds are assumed to grow with the input size n unless they are numeric literals; n stands for the size of the largest input.',
    'Library calls are modelled only for common sorting, searching, heap and container operations.',
  ];

  const INPUT_NOTE =
    'Input storage is excluded: parameters and the collections passed in are not counted. Containers that hold input the program reads itself (for example from stdin) are counted, because the analyzer cannot tell them apart from working storage.';
  const result = (
    time: Estimate,
    space: Estimate,
    rec: ComplexityResult['recursion'],
    extra: Partial<Pick<ComplexityResult, 'bottlenecks' | 'spaceBreakdown' | 'structure'>> = {},
  ): ComplexityResult => ({
    analyzerVersion: ANALYZER_VERSION,
    language,
    isEstimate: true,
    timeComplexity: time,
    spaceComplexity: space,
    recursion: rec,
    patterns: patterns.list,
    observations,
    evidence,
    bottlenecks: extra.bottlenecks ?? [],
    spaceBreakdown: extra.spaceBreakdown ?? { auxiliary: [], recursionStack: null, inputNote: INPUT_NOTE },
    structure: extra.structure ?? { functions: [], maxLoopNesting: 0 },
    limitations,
  });

  if (!source.trim()) {
    const none: Estimate = { value: 'Inconclusive', confidence: 'inconclusive', reason: 'There is no code to analyze.' };
    return result(none, none, { detected: false, functions: [], stackDepth: null });
  }
  if (family === 'c' && !balanced(text)) {
    const none: Estimate = {
      value: 'Inconclusive',
      confidence: 'inconclusive',
      reason: 'The brackets in this code do not balance, so its structure cannot be read. Fix the syntax and analyze again.',
    };
    return result(none, none, { detected: false, functions: [], stackDepth: null });
  }

  // The structure, from the syntax tree when the code parses cleanly, else from the text rules
  const ast = readStructure(language, source, text);
  const tree = ast?.ok ? ast : null;
  if (!astReady()) {
    limitations.push('The syntax-tree parser was unavailable, so the structure was read with text rules, which can miss multi-line loop headers, unnamed closures and some call sites.');
  } else if (ast && !ast.ok) {
    limitations.push(`The code does not parse cleanly (the first problem is near line ${ast.errorLine}), so its structure was read with text rules instead of the syntax tree.`);
  }

  const fns: Fn[] = tree ? tree.fns.map((f) => ({ ...f, line: lineOf(text, f.start) })) : findFunctions(text, family, source);
  // The innermost function around a position: an O(1) lookup, painted once.
  const fnOf = innermostLookup(fns, text.length);

  // Loops, their nesting and their iteration factors
  const loops = tree
    ? tree.loops.map((l) => ({ ...makeLoop(text, l.start, l.bodyStart, l.bodyEnd, l.header, l.kind), lazy: l.lazy }))
    : family === 'python'
      ? findLoopsPython(text)
      : findLoopsC(text, language);
  nest(loops, text.length);
  for (const loop of loops) classifyLoop(loop, family, patterns);

  // Sliding window: an inner while that only ever advances a pointer declared outside the outer loop
  for (const loop of loops) {
    if (loop.kind !== 'while' || !loop.parent || loop.parent.factor === ONE) continue;
    const outer = loop.parent;
    // Candidates: variables the inner loop steps forward and uses as an index (the window's left edge)
    const stepped = [...loop.body.matchAll(/\b([A-Za-z_]\w*)\s*(?:\+\+|\+=\s*1\b)|\+\+\s*([A-Za-z_]\w*)/g)].map((x) => x[1] ?? x[2]);
    const vars = [...new Set(stepped)].filter(
      (v) => new RegExp(`\\[\\s*${reEscape(v)}\\s*\\]`).test(loop.body) || new RegExp(`\\b${reEscape(v)}\\b`).test(loop.header),
    );
    const advancing = vars.find((v) => {
      const resetInOuter = new RegExp(`\\b${reEscape(v)}\\s*=(?!=)`).test(outer.body);
      // declared earlier in the same function (or at top level): a pointer of another function does not count
      const scopeStart = fnOf(outer.start)?.bodyStart ?? 0;
      const declaredBefore = new RegExp(`\\b${reEscape(v)}\\s*=`).test(text.slice(scopeStart, outer.start));
      return !resetInOuter && declaredBefore;
    });
    if (advancing) {
      loop.factor = ONE;
      loop.confidence = 'medium';
      loop.note = `amortised: ${advancing} only moves forward, so across the whole outer loop this inner loop runs at most n times in total`;
      patterns.add('Sliding window', `The window's left edge (${advancing}) only advances inside the outer loop.`, loop.line);
    }
  }

  // Graph traversal: a loop over a vertex's neighbours inside a queue/stack work loop examines each
  // edge once over the whole traversal (aggregate analysis), so it adds O(V + E), not O(V · E).
  const ADJACENCY = /\badj\w*\b|\bgraph\b|\bg\s*\[|\bneighbou?rs?\b|\bedges?\b|\bchildren\b|\.get\s*\(\s*\w+\s*\)/;
  let graphTraversal = false;
  for (const loop of loops) {
    if (!(loop.kind === 'foreach' || loop.kind === 'for' || loop.kind === 'callback') || !ADJACENCY.test(loop.header)) continue;
    let anc = loop.parent;
    while (anc && !anc.worklist) anc = anc.parent;
    if (!anc || loop.parent !== anc) continue;
    loop.factor = ONE;
    loop.confidence = 'medium';
    loop.note = 'amortised: each vertex leaves the work list once, so across the whole traversal this loop examines every edge once (O(V + E))';
    graphTraversal = true;
  }
  if (graphTraversal) {
    limitations.push('For graph traversals n stands for V + E (vertices plus edges), assuming each vertex is added to the work list at most once (a visited set).');
  }

  const callCosts = findCallCosts(text, language, family);
  const confidence: { value: Confidence; reasons: string[] } = { value: 'high', reasons: [] };
  const lowerTo = (c: Confidence, why: string) => {
    if (RANK[c] < RANK.high) confidence.reasons.push(why);
    confidence.value = lower(confidence.value, c);
  };

  // The innermost loop around a position: an O(1) lookup, painted once.
  const innermostLoop = innermostLookup(loops, text.length);

  // One pass over every identifier in the code finds every mention of a user function (for
  // reachability, below). Calls to one come from the syntax tree: a call of the bare name, or of
  // this. / self. plus the name (a call on another object is someone else's method). Without a tree,
  // the same pass finds them as a name not preceded by [\w$.] (or preceded by this. / self. that is
  // not), followed by optional whitespace and "(". A call's position is the start of its this. /
  // self. prefix when there is one.
  const fnIndex = new Map<Fn, number>(fns.map((f, i) => [f, i]));
  const byName = new Map<string, Fn[]>();
  for (const f of fns) byName.set(f.name, [...(byName.get(f.name) ?? []), f]);
  const NOT_BEFORE = /[\w$.]/;
  const mentions: Array<{ at: number; targets: Fn[] }> = [];
  const callSites: Array<{ pos: number; fn: Fn; args: string | null }> = [];
  if (tree) {
    for (const c of tree.calls) for (const fn of byName.get(c.name) ?? []) callSites.push({ pos: c.pos, fn, args: text.slice(c.argsStart, c.argsEnd) });
  }
  for (const r of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const targets = byName.get(r[0]);
    if (!targets) continue;
    const at = r.index ?? 0;
    mentions.push({ at, targets });
    if (tree) continue;
    let after = at + r[0].length;
    while (after < text.length && /\s/.test(text[after])) after++;
    if (text[after] !== '(') continue;
    let pos = at;
    const prefix = text.slice(Math.max(0, at - 5), at);
    if ((prefix === 'this.' || prefix === 'self.') && at >= 5) pos = at - 5;
    else if (at > 0 && NOT_BEFORE.test(text[at - 1])) continue;
    if (pos > 0 && NOT_BEFORE.test(text[pos - 1])) continue;
    for (const f of targets) {
      if (pos === f.start || (pos >= f.start && pos < f.bodyStart)) continue; // the definition
      callSites.push({ pos, fn: f, args: null });
    }
  }
  // User-function calls (other than self-calls), by function then position
  const userCalls = callSites.sort((a, b) => fnIndex.get(a.fn)! - fnIndex.get(b.fn)! || a.pos - b.pos);

  // Recursion shape per function
  const recursion = new Map<Fn, { time: (body: Term) => Term | null; stack: Term; conf: Confidence; note: string }>();
  const recursiveNames: string[] = [];
  let stackTerm: Term = ONE;
  let stackNote = '';
  let timeOverride: Estimate | null = null;
  /** Reasons the time bound cannot be stated at all (unsupported recursion shapes). */
  const unsupported: string[] = [];

  for (const f of fns) {
    const calls = tree
      ? userCalls.filter((c) => c.fn === f && c.pos >= f.bodyStart && c.pos < f.bodyEnd).map((c) => ({ pos: c.pos, args: c.args ?? '' }))
      : selfCalls(text, f);
    if (!calls.length) continue;
    recursiveNames.push(f.name);
    const body = text.slice(f.bodyStart, f.bodyEnd);
    const allArgs = calls.map((c) => c.args).join(' ');
    const memo = f.memoDecorated || /\bmemo\b|\bcache\b|\bdp\s*\[|\bdp\.|\.has\s*\(|\.containsKey\s*\(|\bin\s+(memo|cache|dp)\b/.test(body);
    const structural = /\.left\b|\.right\b|->left|->right|\bchild(ren)?\b|\bneighbou?rs?\b|\badj\b|\bgraph\b|\bg\s*\[|\bedges\b|\.next\b|->next/.test(allArgs) ||
      calls.some((c) => {
        const l = innermostLoop(c.pos);
        return l !== null && l.start > f.bodyStart && /\badj|graph|\bg\s*\[|neighbou?r|children|edges/.test(l.header);
      });
    // Halving: an argument divides by two directly, or uses a variable the body computed by halving
    // (int m = (l + r) / 2). A parameter that merely happens to be called m does not count.
    const HALF = /\/\s*2\b|>>\s*1\b|\/\/\s*2\b/;
    const halfVars = [...body.matchAll(/\b([A-Za-z_]\w*)\s*=(?!=)([^;\n]*)/g)].filter((x) => HALF.test(x[2])).map((x) => x[1]);
    const halving = HALF.test(allArgs) || halfVars.some((v) => new RegExp(`\\b${reEscape(v)}\\b`).test(allArgs));
    // A recursive call nested in another recursive call's arguments (Ackermann-style) has no
    // recurrence shape this analyzer can solve.
    const nestedSelf = calls.some((c) => new RegExp(`(?<![\\w$.])(?:this\\.|self\\.)?${reEscape(f.name)}\\s*\\(`).test(c.args));
    const inLoop = calls.some((c) => {
      const l = innermostLoop(c.pos);
      return l !== null && l.start >= f.bodyStart && l.start < f.bodyEnd;
    });
    // Calls on mutually exclusive paths (each one is the whole of its own return statement, or
    // sits in an else branch) run at most once per invocation: binary search recursing left or
    // right is one call, not two.
    const exclusive =
      calls.length > 1 &&
      calls.every((c) => {
        const before = text.slice(Math.max(f.bodyStart, c.pos - 120), c.pos);
        const end = text.indexOf(family === 'python' ? '\n' : ';', c.pos);
        const stmt = text.slice(c.pos, end === -1 ? f.bodyEnd : end);
        // the call must be the whole statement, not part of an expression with another call
        const whole = /^[\w$.]+\s*\(.*\)\s*$/s.test(stmt.trim()) && calls.filter((o) => o.pos > c.pos && o.pos < c.pos + stmt.length).length === 0;
        if (!whole) return false;
        return (
          /\breturn\s+$/.test(before) ||
          /\belse\s*(?:\{\s*)?$|\belse\s*:\s*$/.test(before) ||
          /\bif\s*\([^;{}]*\)\s*\{?\s*$|\b(?:if|elif)\b[^\n:]*:\s*$/.test(before)
        );
      });
    const k = exclusive ? 1 : calls.length;
    if (exclusive) evidence.push({ line: f.line, detail: `${f.name}'s ${calls.length} recursive calls are on separate branches, so at most one runs per call` });
    evidence.push({ line: f.line, detail: `${f.name} calls itself ${calls.length === 1 ? 'once' : `${calls.length} times`} in its body` });
    patterns.add('Recursion', `${f.name} calls itself.`, f.line);

    if (nestedSelf) {
      recursion.set(f, {
        time: () => null,
        stack: N,
        conf: 'low',
        note: `${f.name} passes the result of a recursive call into another recursive call, a recurrence this analyzer cannot solve`,
      });
      unsupported.push(`${f.name} nests a recursive call inside another recursive call's arguments. Its growth (it can be faster than exponential) is not modelled.`);
      continue;
    }
    if (structural) {
      patterns.add('Depth-first search', `${f.name} recurses into child nodes or neighbours.`, f.line);
      recursion.set(f, {
        time: () => N,
        stack: N,
        conf: 'medium',
        note: `${f.name} visits each node or vertex once (O(V + E) on a graph, assuming visited nodes are not revisited)`,
      });
      continue;
    }
    if (memo) {
      patterns.add('Memoization', `${f.name} stores results it has already computed.`, f.line);
      patterns.add('Dynamic programming', `${f.name} solves overlapping subproblems once each.`, f.line);
      recursion.set(f, { time: () => null, stack: N, conf: 'low', note: `${f.name} is memoised` });
      continue;
    }
    if (inLoop && !halving) {
      patterns.add('Backtracking', `${f.name} recurses once for each choice inside a loop.`, f.line);
      recursion.set(f, { time: () => null, stack: N, conf: 'low', note: `${f.name} branches once per loop iteration (backtracking)` });
      continue;
    }
    if (k === 1 && halving) {
      recursion.set(f, {
        time: (b) => (cmp(b, ONE) > 0 ? mul(b, LOG) : LOG),
        stack: LOG,
        conf: 'medium',
        note: `${f.name} recurses once on half of its range`,
      });
      continue;
    }
    if (k === 1) {
      recursion.set(f, { time: (b) => mul(N, b), stack: N, conf: /[-+]\s*1\b/.test(allArgs) ? 'high' : 'medium', note: `${f.name} recurses once, shrinking its input by a constant` });
      continue;
    }
    if (halving) {
      patterns.add('Divide and conquer', `${f.name} splits its range in half and recurses on both halves.`, f.line);
      recursion.set(f, { time: (b) => (cmp(b, N) >= 0 ? NLOGN : N), stack: LOG, conf: 'medium', note: `${f.name} recurses on both halves of its range` });
      continue;
    }
    const base = Math.min(k, 3);
    recursion.set(f, { time: () => ({ p: 0, l: 0, exp: base }), stack: N, conf: 'medium', note: `${f.name} makes ${k} recursive calls per invocation without memoisation` });
  }

  // Mutual recursion is not modelled. callGraph.get(f) holds every function called anywhere in f's body.
  const callGraph = new Map<Fn, Set<Fn>>(fns.map((f) => [f, new Set<Fn>()]));
  for (const c of userCalls) for (const f of fns) if (c.pos >= f.bodyStart && c.pos < f.bodyEnd) callGraph.get(f)!.add(c.fn);
  for (const f of fns) {
    const callees = [...callGraph.get(f)!].sort((a, b) => fnIndex.get(a)! - fnIndex.get(b)!);
    for (const g of callees) {
      if (f === g) continue;
      if (callGraph.get(g)!.has(f) && f.name < g.name) {
        limitations.push(`${f.name} and ${g.name} call each other (mutual recursion), which this analyzer does not model.`);
        unsupported.push(`${f.name} and ${g.name} call each other (mutual recursion), so their combined recurrence is not modelled.`);
        if (!recursiveNames.includes(f.name)) recursiveNames.push(f.name);
        if (!recursiveNames.includes(g.name)) recursiveNames.push(g.name);
        patterns.add('Recursion', `${f.name} and ${g.name} call each other.`, f.line);
        lowerTo('low', 'mutual recursion');
      }
    }
  }

  // Cost composition
  const fnCost = new Map<Fn, Term | null>();
  const visiting = new Set<Fn>();

  // Loops, costed calls and user calls grouped by the function they sit in (null: top level), each in
  // its original order, so a region only looks at its own function's items.
  const byOwner = <T>(items: T[], posOf: (x: T) => number): Map<Fn | null, T[]> => {
    const out = new Map<Fn | null, T[]>();
    for (const x of items) {
      const owner = fnOf(posOf(x));
      const list = out.get(owner);
      if (list) list.push(x);
      else out.set(owner, [x]);
    }
    return out;
  };
  const loopsByOwner = byOwner(loops, (l) => l.start);
  const callCostsByOwner = byOwner(callCosts, (c) => c.pos);
  const userCallsByOwner = byOwner(userCalls, (c) => c.pos);

  const regionCost = (start: number, end: number, owner: Fn | null): Term | null => {
    // work inside [start, end) that is not inside a nested loop of the region
    let cost: Term | null = ONE;
    const directLoops = (loopsByOwner.get(owner) ?? []).filter(
      (l) => l.start >= start && l.start < end && (!l.parent || l.parent.start < start || l.parent.start >= end || fnOf(l.parent.start) !== owner),
    );
    for (const l of directLoops) {
      const c = loopCost(l, owner);
      cost = c === null || cost === null ? null : max(cost, c);
    }
    // (every item below already sits in `owner`)
    const inside = (pos: number) => pos >= start && pos < end && !directLoops.some((l) => pos >= l.start && pos < l.bodyEnd);
    for (const c of callCostsByOwner.get(owner) ?? []) if (inside(c.pos) && cost !== null) cost = max(cost, c.term);
    for (const c of userCallsByOwner.get(owner) ?? []) {
      if (!inside(c.pos) || c.fn === owner) continue;
      const callee = costOfFn(c.fn);
      cost = callee === null || cost === null ? null : max(cost, callee);
    }
    return cost;
  };

  const loopCost = (loop: Loop, owner: Fn | null): Term | null => {
    const inner = regionCost(loop.bodyStart, loop.bodyEnd, owner);
    return inner === null ? null : mul(loop.factor, inner);
  };

  function costOfFn(f: Fn): Term | null {
    if (fnCost.has(f)) return fnCost.get(f)!;
    if (visiting.has(f)) return ONE;
    visiting.add(f);
    const body = regionCost(f.bodyStart, f.bodyEnd, f);
    const rec = recursion.get(f);
    const total = rec ? (body === null ? null : rec.time(body)) : body;
    visiting.delete(f);
    fnCost.set(f, total);
    return total;
  }

  // Which functions actually run. Entry points are main, functions referenced from top-level
  // code, or (for a snippet with neither, such as a LeetCode-style class) every function no other
  // function refers to. A function only counts if an entry point can reach it. Any mention of its
  // name counts as a reference, so callbacks (arr.map(helper)) and method calls (obj.solve()) are
  // followed too.
  // Who mentions each function: one pass over every identifier in the code.
  const mentionedIn = new Map<Fn, Set<Fn | null>>(fns.map((f) => [f, new Set<Fn | null>()]));
  for (const { at, targets } of mentions) {
    const owner = fnOf(at);
    for (const to of targets) {
      if (at >= to.start && at < to.bodyStart) continue; // its own definition
      mentionedIn.get(to)!.add(owner);
    }
  }
  const refersTo = (from: Fn | null, to: Fn): boolean => mentionedIn.get(to)!.has(from);
  // the same relation read the other way: who each function (or top-level code, null) mentions, in fns order
  const mentionsBy = new Map<Fn | null, Fn[]>();
  for (const to of fns) for (const from of mentionedIn.get(to)!) mentionsBy.set(from, [...(mentionsBy.get(from) ?? []), to]);
  const referencedByOther = new Set<Fn>();
  for (const [from, tos] of mentionsBy) if (from) for (const to of tos) if (to !== from) referencedByOther.add(to);
  const entries = fns.filter((f) => /^main$/i.test(f.name) || f.implicit || refersTo(null, f));
  const roots = entries.length ? entries : fns.filter((f) => !referencedByOther.has(f));
  const reachable = new Set<Fn>();
  const queue = roots.length ? [...roots] : [...fns]; // a cycle with no way in: count everything
  while (queue.length) {
    const f = queue.pop()!;
    if (reachable.has(f)) continue;
    reachable.add(f);
    for (const g of mentionsBy.get(f) ?? []) if (g !== f && !reachable.has(g)) queue.push(g);
  }
  const unreachable = fns.filter((f) => !reachable.has(f));
  if (unreachable.length) {
    const one = unreachable.length === 1;
    limitations.push(
      `${unreachable.map((f) => f.name).join(', ')} ${one ? 'is' : 'are'} never called from the program's entry point, so ${one ? 'its' : 'their'} cost is not counted.`,
    );
  }

  let time: Term | null = regionCost(0, text.length, null);
  for (const f of fns) {
    if (!reachable.has(f)) continue;
    const c = costOfFn(f);
    time = c === null || time === null ? null : max(time, c);
  }

  const runsAt = (pos: number) => {
    const owner = fnOf(pos);
    return !owner || reachable.has(owner);
  };

  // Evidence and confidence from the loops that matter
  for (const loop of loops) {
    if (!runsAt(loop.start)) continue;
    if (loop.factor !== ONE || loop.note.startsWith('amortised')) {
      const depth = (() => {
        let d = 0;
        for (let p = loop.parent; p; p = p.parent) if (p.factor !== ONE) d++;
        return d;
      })();
      evidence.push({ line: loop.line, detail: `${depth ? `nested loop (depth ${depth + 1})` : 'loop'}: ${loop.note}` });
    }
    lowerTo(loop.confidence, `line ${loop.line}: ${loop.note}`);
    if (loop.parent && loop.factor !== ONE && loop.parent.factor !== ONE && cmp(loop.factor, N) === 0 && cmp(loop.parent.factor, N) === 0) {
      patterns.add('Nested loops', 'A loop over the input runs inside another loop over the input.', loop.parent.line);
    }
  }
  for (const c of callCosts) {
    if (!runsAt(c.pos)) continue;
    const l = innermostLoop(c.pos);
    const line = lineOf(text, c.pos);
    if (c.detail === 'sorting') {
      patterns.add('Sorting', 'The input is sorted.', line);
      if (l) observations.push({ message: `Sorting inside a loop (line ${l.line}) repeats O(n log n) work on every iteration.`, line });
    } else if (l && c.flagInLoop && l.factor !== ONE) {
      observations.push({ message: `Inside the loop on line ${l.line}: ${c.detail}, which is O(n) on every iteration.`, line });
      lowerTo('medium', `line ${line}: the cost of ${c.detail} depends on the collection's size`);
    }
    if (c.term === LOG && /heap|priority_queue|PriorityQueue/.test(c.detail + text)) patterns.add('Heap / priority queue', 'Elements are kept in a heap.', line);
  }

  // Patterns read from declarations and indexing
  const hashRe =
    language === 'cpp' ? /\bunordered_(map|set)\b/ : language === 'java' ? /\bHash(Map|Set)\b/ : language === 'javascript' ? /\bnew\s+(Map|Set)\s*\(|\.has\s*\(/ : /\b(dict|set|defaultdict|Counter)\s*\(|=\s*\{\s*\}|\bin\s+\w*(seen|map|dict|set|count)\w*\b/;
  const hm = hashRe.exec(text);
  if (hm) patterns.add('Hashing', 'A hash map or hash set gives average O(1) lookups.', lineOf(text, hm.index));
  const dpm = /\bdp\s*\[[^\]]*\]\s*(\[[^\]]*\]\s*)?=/.exec(text);
  if (dpm) patterns.add('Dynamic programming', 'A table of subproblem results (dp) is filled in.', lineOf(text, dpm.index));
  const pre = /\b(pre(fix)?\w*)\s*\[[^\]]*\]\s*=\s*\1\s*\[[^\]]*\]\s*\+/.exec(text);
  if (pre) patterns.add('Prefix sums', 'Running totals let any range sum be read in O(1).', lineOf(text, pre.index));

  // Recursion confidence and stack depth
  for (const [f, rec] of recursion) {
    if (!reachable.has(f)) continue;
    lowerTo(rec.conf, rec.note);
    if (cmp(rec.stack, stackTerm) > 0) {
      stackTerm = rec.stack;
      stackNote = `the recursion in ${f.name} can be ${format(rec.stack).slice(2, -1)} calls deep`;
    }
    evidence.push({ line: f.line, detail: rec.note });
  }

  let timeEstimate: Estimate;
  if (unsupported.length) {
    timeEstimate = {
      value: 'Inconclusive',
      confidence: 'inconclusive',
      reason: `${dedupe(unsupported).join(' ')} No Big-O bound is given rather than a guess.`,
    };
  } else if (time === null) {
    const memoFn = [...recursion.entries()].find(([, r]) => r.time(ONE) === null);
    timeOverride = {
      value: 'Inconclusive',
      confidence: 'inconclusive',
      reason: memoFn
        ? `${memoFn[1].note}. Its cost is the number of distinct states times the work per state, which this analyzer does not count. Estimate it as (number of distinct argument combinations) × (work per call).`
        : 'The control flow could not be reduced to a supported shape.',
    };
    if (memoFn && /backtracking/.test(memoFn[1].note)) {
      timeOverride.reason = `${memoFn[1].note}. Backtracking is usually exponential in the number of choices, but the exact bound depends on pruning, which this analyzer does not model.`;
    }
    timeEstimate = timeOverride;
  } else {
    const dominant = describeDominant(time, loops, recursion, callCosts);
    const why = confidence.reasons.length ? ` Confidence is ${confidence.value} because ${dedupe(confidence.reasons).slice(0, 2).join('; ')}.` : '';
    timeEstimate = {
      value: format(time),
      confidence: confidence.value,
      reason: `${dominant}${why}`,
    };
    if (!loops.length && !recursion.size && !callCosts.length) {
      timeEstimate.confidence = lower(confidence.value, 'medium');
      timeEstimate.reason = 'No loops, recursion or costly library calls were found, so the work does not grow with the input as far as this analyzer can see.';
    }
  }

  // Whether a use of `name` at usePos refers to the variable declared at declPos: the use must sit in
  // the declaring function (or one nested in it), with no closer function declaring its own `name`
  // (a parameter or local of the same name shadows it). Without a syntax tree only the nesting is checked.
  const declaredIn = new Map<string, Set<Fn | null>>();
  for (const d of tree?.decls ?? []) {
    const set = declaredIn.get(d.name) ?? new Set<Fn | null>();
    set.add(fnOf(d.pos));
    declaredIn.set(d.name, set);
  }
  const sameVariable = (name: string, declPos: number, usePos: number): boolean => {
    const home = fnOf(declPos);
    for (let f = fnOf(usePos); f !== home; f = fnOf(f.start)) {
      if (!f || declaredIn.get(name)?.has(f)) return false;
    }
    return true;
  };

  // Auxiliary space
  const space = analyzeSpace(text, language, loops, fns, recursion, innermostLoop, sameVariable);
  let spaceTerm = space.term;
  let spaceReason = space.reason;
  let spaceConf = space.confidence;
  if (unsupported.length && recursion.size === 0) {
    // mutual recursion: there is a call stack, but its depth is not modelled
    spaceConf = lower(spaceConf, 'low');
    spaceReason += ' Functions here call each other recursively; the depth of that call stack is not modelled.';
  }
  if (cmp(stackTerm, spaceTerm) > 0) {
    spaceTerm = stackTerm;
    spaceReason = `Dominated by the call stack: ${stackNote}.`;
    spaceConf = lower(spaceConf, 'medium');
  } else if (cmp(stackTerm, ONE) > 0) {
    spaceReason += ` The recursion stack adds ${format(stackTerm)}.`;
  }
  limitations.push('Space is auxiliary space: memory used beyond the input. Containers that hold input you read yourself (for example from stdin) are counted as auxiliary, because the analyzer cannot tell them apart.');
  if (recursion.size) limitations.push('Recursion depth assumes the worst case (for trees, an unbalanced tree).');

  // Bottlenecks: the outermost loop nests (per function) whose cost is the largest, plus the
  // recursion when it is what sets the bound. Costs are per call of the enclosing function.
  const bottlenecks: ComplexityResult['bottlenecks'] = [];
  if (!unsupported.length) {
    const outer = loops.filter((l) => runsAt(l.start) && (!l.parent || fnOf(l.parent.start) !== fnOf(l.start)));
    const costed = outer.map((l) => ({ l, cost: loopCost(l, fnOf(l.start)) })).filter((x): x is { l: Loop; cost: Term } => x.cost !== null);
    const top = costed.reduce<Term>((m, x) => (cmp(x.cost, m) > 0 ? x.cost : m), ONE);
    if (cmp(top, ONE) > 0) {
      for (const { l, cost } of costed) {
        if (cmp(cost, top) !== 0) continue;
        const owner = fnOf(l.start);
        bottlenecks.push({ line: l.line, cost: format(cost), detail: `${owner ? `In ${owner.name}: ` : ''}the loop starting here (${l.note})` });
      }
    }
    for (const [f, rec] of recursion) {
      const c = fnCost.get(f);
      if (c && time && cmp(c, time) === 0 && cmp(c, top) >= 0) bottlenecks.push({ line: f.line, cost: format(c), detail: rec.note });
    }
    for (const o of observations) bottlenecks.push({ line: o.line, cost: 'repeated work', detail: o.message });
  }

  let maxLoopNesting = 0;
  for (const l of loops) {
    let d = 1;
    for (let p = l.parent; p; p = p.parent) d++;
    maxLoopNesting = Math.max(maxLoopNesting, d);
  }

  return result(
    timeEstimate,
    { value: format(spaceTerm), confidence: spaceConf, reason: spaceReason },
    {
      detected: recursiveNames.length > 0,
      functions: recursiveNames,
      stackDepth: recursion.size ? format(stackTerm) : null,
    },
    {
      bottlenecks: bottlenecks.slice(0, 8),
      spaceBreakdown: {
        auxiliary: space.items.slice(0, 12),
        recursionStack: cmp(stackTerm, ONE) > 0 ? `${format(stackTerm)}: ${stackNote}` : null,
        inputNote: INPUT_NOTE,
      },
      structure: {
        functions: fns.map((f) => ({ name: f.name, line: f.line, lines: lineOf(text, f.bodyEnd) - f.line + 1 })),
        maxLoopNesting,
      },
    },
  );
}

const dedupe = (xs: string[]) => [...new Set(xs)];

function describeDominant(time: Term, loops: Loop[], recursion: Map<Fn, { note: string }>, calls: CallCost[]): string {
  if (time.exp) {
    const r = [...recursion.values()].find((x) => /recursive calls/.test(x.note));
    return `${r?.note ?? 'Recursion branches without memoisation'}, so the number of calls grows exponentially.`;
  }
  const outerLoops = loops.filter((l) => !l.parent);
  const deepest = (l: Loop): Loop[] => {
    if (!l.children.length) return [l];
    const paths = l.children.map(deepest);
    return [l, ...paths.reduce((a, b) => (b.filter((x) => x.factor !== ONE).length > a.filter((x) => x.factor !== ONE).length ? b : a))];
  };
  const chains = outerLoops.map(deepest).map((c) => c.filter((x) => x.factor !== ONE));
  const longest = chains.reduce<Loop[]>((a, b) => (b.length > a.length ? b : a), []);
  const recNotes = [...recursion.values()].map((r) => r.note);
  const parts: string[] = [];
  if (longest.length >= 2) parts.push(`${longest.length} nested loops that each grow with the input (lines ${longest.map((l) => l.line).join(', ')})`);
  else if (longest.length === 1) parts.push(`a loop on line ${longest[0].line}: ${longest[0].note}`);
  if (calls.some((c) => c.detail === 'sorting')) parts.push('a sort, O(n log n)');
  if (recNotes.length) parts.push(recNotes[0]);
  if (!parts.length) return `The estimate ${format(time)} comes from constant-size work only.`;
  return `The estimate ${format(time)} comes from ${parts.join(', and ')}.`;
}

function analyzeSpace(
  text: string,
  language: string,
  loops: Loop[],
  fns: Fn[],
  recursion: Map<Fn, unknown>,
  innermostLoop: (pos: number) => Loop | null,
  sameVariable: (name: string, declPos: number, usePos: number) => boolean,
): { term: Term; reason: string; confidence: Confidence; items: SpaceItem[] } {
  const found: Array<{ term: Term; line: number; detail: string; conf: Confidence }> = [];
  const add = (pos: number, term: Term, detail: string, conf: Confidence = 'high') => found.push({ term, line: lineOf(text, pos), detail, conf });
  const sizeTerm = (expr: string) => (isLiteral(expr) ? ONE : N);
  let m: RegExpExecArray | null;

  if (language === 'cpp') {
    const vec = /\bvector\s*<((?:[^<>;]|<(?:[^<>;]|<[^<>;]*>)*>)*)>\s*(\w+)\s*\(([^;{}]*)\)\s*;/g;
    while ((m = vec.exec(text))) {
      const args = splitTop(m[3], ',');
      const outer = sizeTerm(args[0] ?? '');
      const twoD = /vector/.test(m[1]) && /vector\s*<[^>]*>\s*\(([^,)]*)/.exec(m[3]);
      const term = twoD ? mul(outer, sizeTerm(twoD[1])) : outer;
      add(m.index, term, `vector ${m[2]} sized ${args[0]?.trim() || '?'}${twoD ? ` × ${twoD[1].trim()}` : ''}`);
    }
    const arr = /\bnew\s+\w+\s*\[([^\]]+)\]/g;
    while ((m = arr.exec(text))) add(m.index, sizeTerm(m[1]), `an array of ${m[1].trim()} elements`);
  } else if (language === 'java') {
    const arr = /\bnew\s+\w+\s*\[([^\]]+)\](\s*\[([^\]]+)\])?/g;
    while ((m = arr.exec(text))) add(m.index, m[3] ? mul(sizeTerm(m[1]), sizeTerm(m[3])) : sizeTerm(m[1]), `an array of ${m[1].trim()}${m[3] ? ` × ${m[3].trim()}` : ''} elements`);
  } else if (language === 'javascript') {
    const arr = /\bnew\s+Array\s*\(([^)]+)\)|\bArray\s*\(([^)]+)\)\s*\.fill|\bArray\.from\s*\(\s*\{\s*length\s*:\s*([^}]+)\}/g;
    while ((m = arr.exec(text))) {
      const size = m[1] ?? m[2] ?? m[3] ?? '';
      const after = text.slice(m.index, m.index + 160);
      const twoD = /=>\s*(new\s+Array|Array\s*\(|\[)/.test(after) || /\.map\s*\(\s*\(\s*\)\s*=>/.test(after);
      add(m.index, twoD ? mul(sizeTerm(size), N) : sizeTerm(size), `an array of ${size.trim()} elements${twoD ? ', each holding another array' : ''}`);
    }
    const copies = /\.(slice|map|filter|concat|split)\s*\(|\[\s*\.\.\.\w+|Array\.from\s*\(\s*\w/g;
    while ((m = copies.exec(text))) add(m.index, N, 'a copy of an array or string', 'medium');
  } else {
    const mulList = /\[\s*[^\[\]]*\]\s*\*\s*([^\n\]\)]+)/g;
    while ((m = mulList.exec(text))) {
      const l = innermostLoop(m.index);
      const inComp = l?.kind === 'comprehension';
      add(m.index, inComp ? mul(sizeTerm(m[1]), l!.factor) : sizeTerm(m[1]), `a list of ${m[1].trim()} elements${inComp ? ' for each element of a comprehension' : ''}`);
    }
    for (const l of loops) {
      if (l.kind !== 'comprehension') continue;
      if (found.some((f) => f.line === l.line)) continue;
      // A generator expression yields one item at a time; a later for clause of the same
      // comprehension is counted with its first clause, whose size is the product of all of them.
      if (l.lazy) continue;
      if (l.parent?.kind === 'comprehension' && l.parent.bodyEnd === l.bodyEnd) continue;
      let size = l.factor;
      for (let c = l.children.find((x) => x.kind === 'comprehension' && x.bodyEnd === l.bodyEnd); c; c = c.children.find((x) => x.kind === 'comprehension' && x.bodyEnd === c!.bodyEnd)) {
        size = mul(size, c.factor);
      }
      add(l.start, size, 'a list or set built by a comprehension', 'medium');
    }
    const copies = /\bsorted\s*\(|\blist\s*\(\s*\w|\w\[[^\]\n]*:[^\]\n]*\]/g;
    while ((m = copies.exec(text))) add(m.index, N, 'a copy of a sequence', 'medium');
  }

  // Copies of a whole collection: O(n) extra memory even though no size is written down
  const copyRe =
    language === 'cpp'
      ? /\b(?:std::)?(?:vector|string|deque|list|set|unordered_set|map|unordered_map|multiset)\s*(?:<(?:[^<>;]|<(?:[^<>;]|<[^<>;]*>)*>)*>)?\s+(\w+)\s*=\s*([A-Za-z_]\w*)\s*;/g
      : language === 'java'
        ? /\.clone\s*\(\s*\)|\bArrays\.copyOf(?:Range)?\s*\(|\bnew\s+(?:ArrayList|LinkedList|HashSet|HashMap|TreeSet|TreeMap|ArrayDeque)\s*<[^<>;]*>\s*\(\s*[A-Za-z_]\w*\s*\)/g
        : language === 'javascript'
          ? /\bstructuredClone\s*\(|\bJSON\.parse\s*\(\s*JSON\.stringify\s*\(|\bObject\.assign\s*\(\s*\[\s*\]|\bnew\s+(?:Set|Map)\s*\(\s*[A-Za-z_$[]/g
          : /\.copy\s*\(\s*\)|\bcopy\.(?:deep)?copy\s*\(/g;
  while ((m = copyRe.exec(text))) {
    if (language === 'cpp' && (isLiteral(m[2]) || /^(true|false|nullptr|NULL)$/.test(m[2]))) continue;
    add(m.index, N, language === 'cpp' ? `${m[1]} is a full copy of ${m[2]}` : 'a full copy of a collection', 'medium');
  }

  // Containers declared empty that grow inside a loop or a recursive function
  const declRe =
    language === 'cpp'
      ? /\b(?:std::)?(vector|unordered_map|unordered_set|map|set|multiset|multimap|deque|queue|stack|priority_queue|string)\s*(?:<(?:[^<>;]|<(?:[^<>;]|<[^<>;]*>)*>)*>)?\s+(\w+)\s*(?:;|=\s*\{\s*\}|\{\s*\})/g
      : language === 'java'
        ? /\b(?:List|ArrayList|LinkedList|Map|HashMap|TreeMap|Set|HashSet|TreeSet|Deque|ArrayDeque|Queue|PriorityQueue|Stack|StringBuilder)\b[^;=]*?\s(\w+)\s*=\s*new\b/g
        : language === 'javascript'
          ? /\b(?:const|let|var)\s+(\w+)\s*=\s*(?:\[[^\]\n]*\]|\{\s*\}|new\s+(?:Map|Set|Array)\s*\([^)\n]*\)|''|"")/g
          : /^[ \t]*(\w+)\s*=\s*(?:\[[^\]\n]*\]|\{[^}\n]*\}|set\([^)\n]*\)|dict\([^)\n]*\)|(?:collections\.)?deque\((?:[^()\n]|\([^()\n]*\))*\)|defaultdict\([^)\n]*\)|Counter\(\s*\)|''|"")/gm;
  while ((m = declRe.exec(text))) {
    const name = m[2] ?? m[1];
    const grow = new RegExp(
      `\\b${reEscape(name)}\\s*(\\.\\s*(push_back|emplace_back|push|emplace|insert|add|append|appendleft|put|set|offer|addLast|addFirst|extend)\\s*\\(|\\[[^\\]]+\\]\\s*(=(?!=)|\\+=|\\+\\+|-=)|\\+=)`,
      'g',
    );
    let g: RegExpExecArray | null;
    while ((g = grow.exec(text))) {
      if (!sameVariable(name, m.index, g.index)) continue;
      const inLoop = innermostLoop(g.index);
      const inRec = fns.some((f) => recursion.has(f) && g!.index >= f.bodyStart && g!.index < f.bodyEnd);
      // A loop grows the container with the input if it, or any loop around it, runs a growing
      // number of times; an amortised loop (sliding window, graph edges) runs n times in total.
      let growing = false;
      for (let l = inLoop; l && !growing; l = l.parent) growing = l.factor !== ONE || l.note.startsWith('amortised');
      if (growing || inRec) {
        add(m.index, N, `${name} grows by one entry per iteration${inRec && !inLoop ? ' or call' : ''}`, 'medium');
        break;
      }
    }
  }

  // one entry per line and growth, largest first, so the report lists each structure once
  const seen = new Set<string>();
  const items = found
    .slice()
    .sort((a, b) => cmp(b.term, a.term) || a.line - b.line)
    .filter((f) => {
      const key = `${f.line}:${format(f.term)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((f) => ({ line: f.line, detail: f.detail, growth: format(f.term) }));

  if (!found.length) {
    return { term: ONE, confidence: 'high', reason: 'No container or array that grows with the input was found; only a constant number of variables are used.', items };
  }
  const top = found.reduce((a, b) => (cmp(b.term, a.term) > 0 ? b : a));
  if (cmp(top.term, ONE) === 0) {
    return { term: ONE, confidence: 'high', reason: `Only fixed-size storage was found (${top.detail}, line ${top.line}).`, items };
  }
  return { term: top.term, confidence: top.conf, reason: `Dominated by ${top.detail} (line ${top.line}).`, items };
}
