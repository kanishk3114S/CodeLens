/**
 * Source preparation for the analyzer: comments and string literals are blanked out (replaced by spaces,
 * newlines kept) so structure can be read without being fooled by text, and offsets still map to lines.
 */

export type Family = 'c' | 'python';

export function familyOf(language: string): Family {
  return language === 'python' ? 'python' : 'c';
}

export function stripCommentsAndStrings(src: string, family: Family): string {
  const out = src.split('');
  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < out.length; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (family === 'c' && c === '/' && next === '/') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      blank(i, stop);
      i = stop;
    } else if (family === 'c' && c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      blank(i, stop);
      i = stop;
    } else if (family === 'python' && c === '#') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      blank(i, stop);
      i = stop;
    } else if (family === 'python' && (src.startsWith('"""', i) || src.startsWith("'''", i))) {
      const q = src.slice(i, i + 3);
      const end = src.indexOf(q, i + 3);
      const stop = end === -1 ? n : end + 3;
      blank(i + 1, stop - 1);
      i = stop;
    } else if (c === '"' || c === "'" || (family === 'c' && c === '`')) {
      let j = i + 1;
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') j++;
        else if (src[j] === '\n' && c !== '`') break;
        j++;
      }
      blank(i + 1, j);
      i = j + 1;
    } else {
      i++;
    }
  }
  return out.join('');
}

/** Index of the bracket matching the opening one at `open`, or -1. */
export function matchBracket(text: string, open: number): number {
  const o = text[open];
  const c = o === '(' ? ')' : o === '{' ? '}' : o === '[' ? ']' : '';
  if (!c) return -1;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === o) depth++;
    else if (text[i] === c && --depth === 0) return i;
  }
  return -1;
}

/** Offsets of every newline in `text`, ascending. */
export function newlineOffsets(text: string): Int32Array {
  let count = 0;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) count++;
  const out = new Int32Array(count);
  let k = 0;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) out[k++] = i;
  return out;
}

// The analyzer asks for many lines of the same text in a row: its newline offsets are kept for the
// most recent text, so each lookup is a binary search instead of a scan from the start.
let lastText: string | null = null;
let lastNewlines: Int32Array = new Int32Array(0);

/** 1-based line of `offset` (the number of newlines before it, plus one). */
export function lineOf(text: string, offset: number): number {
  if (text !== lastText) {
    lastText = text;
    lastNewlines = newlineOffsets(text);
  }
  // count the newlines at positions < offset
  let lo = 0;
  let hi = lastNewlines.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lastNewlines[mid] < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo + 1;
}

/**
 * Innermost-interval lookup over [bodyStart, bodyEnd) ranges: for a position, the containing range
 * with the greatest bodyStart, or null. Among ranges with the same bodyStart the first listed wins
 * (`ties: 'first'`) or the last (`'last'`). Each position's answer is painted once up front, so every
 * lookup afterwards is O(1).
 */
export function innermostLookup<T extends { bodyStart: number; bodyEnd: number }>(
  items: T[],
  length: number,
  ties: 'first' | 'last' = 'first',
): (pos: number) => T | null {
  const owner = new Int32Array(length + 1).fill(-1);
  // ascending bodyStart; among equal starts the winner is painted last
  const order = items.map((_, i) => i).sort((a, b) => items[a].bodyStart - items[b].bodyStart || (ties === 'first' ? b - a : a - b));
  for (const i of order) {
    const from = Math.max(0, items[i].bodyStart);
    const to = Math.min(length + 1, items[i].bodyEnd);
    if (from < to) owner.fill(i, from, to);
  }
  return (pos: number) => {
    if (pos >= 0 && pos <= length && Number.isInteger(pos)) {
      const i = owner[pos];
      return i === -1 ? null : items[i];
    }
    let best: T | null = null;
    for (const it of items) {
      if (pos >= it.bodyStart && pos < it.bodyEnd && (!best || it.bodyStart > best.bodyStart || (ties === 'last' && it.bodyStart === best.bodyStart))) best = it;
    }
    return best;
  };
}

export function balanced(text: string): boolean {
  let p = 0;
  let b = 0;
  let s = 0;
  for (const ch of text) {
    if (ch === '(') p++;
    else if (ch === ')') p--;
    else if (ch === '{') b++;
    else if (ch === '}') b--;
    else if (ch === '[') s++;
    else if (ch === ']') s--;
    if (p < 0 || b < 0 || s < 0) return false;
  }
  return p === 0 && b === 0 && s === 0;
}

/** Python: the end offset (exclusive) of the indented block that follows the line starting at `lineStart`. */
export function pythonBlockEnd(text: string, lineStart: number): number {
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const lineEnd = text.indexOf('\n', lineStart);
  if (lineEnd === -1) return text.length;
  const header = text.slice(lineStart, lineEnd);
  const base = indentOf(header);
  // A body on the header line itself (for x in y: total += x)
  const afterColon = header.slice(header.lastIndexOf(':') + 1).trim();
  if (afterColon) return lineEnd;
  let pos = lineEnd + 1;
  let end = lineEnd;
  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const stop = nl === -1 ? text.length : nl;
    const line = text.slice(pos, stop);
    if (line.trim() !== '') {
      if (indentOf(line) <= base) break;
      end = stop;
    }
    pos = stop + 1;
  }
  return end;
}
