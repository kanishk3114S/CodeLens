/**
 * Line diff (longest common subsequence, after trimming the common prefix and suffix). Used for the
 * optimization playground's change stats and for comparing saved versions. Bounded: when the changed
 * middle of the two files would need more than maxCells comparisons, the diff reports tooLarge
 * instead of spending unbounded CPU in the request.
 */

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
  /** 1-based line in the old file (null for added lines). */
  oldLine: number | null;
  /** 1-based line in the new file (null for removed lines). */
  newLine: number | null;
}

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface LineDiff {
  tooLarge: boolean;
  added: number | null;
  removed: number | null;
  unchanged: number | null;
  lines: DiffLine[] | null;
}

const split = (s: string) => {
  const lines = s.replace(/\r\n?/g, '\n').split('\n');
  // a trailing newline does not make an extra empty line
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
};

export function diffLines(oldText: string, newText: string, maxCells = 4_000_000): LineDiff {
  const a = split(oldText);
  const b = split(newText);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  const n = am.length;
  const m = bm.length;
  if ((n + 1) * (m + 1) > maxCells) return { tooLarge: true, added: null, removed: null, unchanged: null, lines: null };

  // lcs[i][j] = LCS length of am[i..] and bm[j..], in one flat array
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = am[i] === bm[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    }
  }

  const out: DiffLine[] = [];
  for (let k = 0; k < pre; k++) out.push({ type: 'same', text: a[k], oldLine: k + 1, newLine: k + 1 });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && am[i] === bm[j]) {
      out.push({ type: 'same', text: am[i], oldLine: pre + i + 1, newLine: pre + j + 1 });
      i++;
      j++;
    } else if (i < n && (j >= m || lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
      // removals before additions, as in a conventional diff
      out.push({ type: 'del', text: am[i], oldLine: pre + i + 1, newLine: null });
      i++;
    } else {
      out.push({ type: 'add', text: bm[j], oldLine: null, newLine: pre + j + 1 });
      j++;
    }
  }
  for (let k = 0; k < suf; k++) {
    out.push({ type: 'same', text: a[a.length - suf + k], oldLine: a.length - suf + k + 1, newLine: b.length - suf + k + 1 });
  }
  const added = out.filter((l) => l.type === 'add').length;
  const removed = out.filter((l) => l.type === 'del').length;
  return { tooLarge: false, added, removed, unchanged: out.length - added - removed, lines: out };
}

/** Groups a diff into hunks with `context` unchanged lines around each change. */
export function toHunks(lines: DiffLine[], context = 3): Hunk[] {
  const changed = lines.map((l, i) => (l.type === 'same' ? -1 : i)).filter((i) => i >= 0);
  if (changed.length === 0) return [];
  const ranges: Array<[number, number]> = [];
  for (const i of changed) {
    const lo = Math.max(0, i - context);
    const hi = Math.min(lines.length - 1, i + context);
    const last = ranges[ranges.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else ranges.push([lo, hi]);
  }
  return ranges.map(([lo, hi]) => {
    const slice = lines.slice(lo, hi + 1);
    const firstOld = slice.find((l) => l.oldLine !== null)?.oldLine ?? (lines.slice(0, lo).reverse().find((l) => l.oldLine !== null)?.oldLine ?? 0) + 1;
    const firstNew = slice.find((l) => l.newLine !== null)?.newLine ?? (lines.slice(0, lo).reverse().find((l) => l.newLine !== null)?.newLine ?? 0) + 1;
    return {
      oldStart: firstOld,
      oldLines: slice.filter((l) => l.type !== 'add').length,
      newStart: firstNew,
      newLines: slice.filter((l) => l.type !== 'del').length,
      lines: slice,
    };
  });
}

/** A unified-diff rendering of hunks (for the AI change summary, which reads only the real diff). */
export function unified(hunks: Hunk[]): string {
  return hunks
    .map((h) => [`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines.map((l) => `${l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '}${l.text}`)].join('\n'))
    .join('\n');
}
