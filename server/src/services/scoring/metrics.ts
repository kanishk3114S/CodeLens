import { familyOf, stripCommentsAndStrings } from '../complexity/source.js';

/**
 * Deterministic code metrics the scoring rubric uses as evidence. They are facts about the text
 * (how deep blocks nest, how long lines and functions are, whether blocks repeat), not judgements
 * of style: naming and clarity are left to the AI review, whose findings are checked separately.
 */
export interface CodeMetrics {
  /** Block nesting beyond the language's usual baseline (a method in a Java class starts deeper). */
  excessNesting: number;
  deepestLine: number | null;
  longLines: number;
  /** A run of three or more substantial lines that appears again elsewhere. */
  duplicatedBlock: { first: number; second: number } | null;
}

const LONG_LINE = 120;

export function measure(language: string, source: string): CodeMetrics {
  const family = familyOf(language);
  const text = stripCommentsAndStrings(source, family);
  const lines = text.split('\n');

  let maxDepth = 0;
  let deepestLine: number | null = null;
  if (family === 'python') {
    const indents = lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length);
    const unit = indents.filter((n) => n > 0).reduce((m, n) => Math.min(m, n), Infinity);
    if (Number.isFinite(unit)) {
      lines.forEach((l, i) => {
        if (!l.trim()) return;
        const d = Math.floor((l.length - l.trimStart().length) / unit);
        if (d > maxDepth) {
          maxDepth = d;
          deepestLine = i + 1;
        }
      });
    }
  } else {
    let depth = 0;
    lines.forEach((l, i) => {
      for (const ch of l) {
        if (ch === '{') {
          depth++;
          if (depth > maxDepth) {
            maxDepth = depth;
            deepestLine = i + 1;
          }
        } else if (ch === '}') depth = Math.max(0, depth - 1);
      }
    });
  }
  // the body of a function is depth 1 (a method inside a Java class is depth 2): count what is beyond it
  const baseline = language === 'java' ? 2 : 1;

  const longLines = source.split('\n').filter((l) => l.length > LONG_LINE).length;

  // duplicated blocks: windows of three consecutive substantial lines, compared after squashing whitespace
  const norm = source.split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  const substantial = (l: string) => l.length >= 12 && !/^[{}();\s]*$/.test(l);
  const firstSeen = new Map<string, number>();
  let duplicatedBlock: CodeMetrics['duplicatedBlock'] = null;
  for (let i = 0; i + 2 < norm.length && !duplicatedBlock; i++) {
    if (!substantial(norm[i]) || !substantial(norm[i + 1]) || !substantial(norm[i + 2])) continue;
    const key = `${norm[i]}\n${norm[i + 1]}\n${norm[i + 2]}`;
    const prev = firstSeen.get(key);
    if (prev !== undefined && i - prev >= 3) duplicatedBlock = { first: prev + 1, second: i + 1 };
    else if (prev === undefined) firstSeen.set(key, i);
  }

  return { excessNesting: Math.max(0, maxDepth - baseline), deepestLine, longLines, duplicatedBlock };
}
