/**
 * A growth term n^p · (log n)^l, or an exponential b^n. Enough to compose loop nests, sorting and the
 * recursion shapes the analyzer recognises; anything outside it is reported as inconclusive instead.
 */
export interface Term {
  p: number;
  l: number;
  /** Base of an exponential term (2^n, 3^n); when set, p and l are ignored. */
  exp?: number;
}

export const ONE: Term = { p: 0, l: 0 };
export const N: Term = { p: 1, l: 0 };
export const LOG: Term = { p: 0, l: 1 };
export const SQRT: Term = { p: 0.5, l: 0 };
export const NLOGN: Term = { p: 1, l: 1 };

export function mul(a: Term, b: Term): Term {
  if (a.exp || b.exp) return { p: 0, l: 0, exp: Math.max(a.exp ?? 0, b.exp ?? 0) };
  return { p: a.p + b.p, l: a.l + b.l };
}

export function cmp(a: Term, b: Term): number {
  const ea = a.exp ?? 0;
  const eb = b.exp ?? 0;
  if (ea || eb) return ea - eb;
  return a.p !== b.p ? a.p - b.p : a.l - b.l;
}

export const max = (...terms: Term[]): Term => terms.reduce((m, t) => (cmp(t, m) > 0 ? t : m), ONE);

const SUP: Record<string, string> = { '2': '²', '3': '³' };

export function format(t: Term): string {
  if (t.exp) return `O(${t.exp}^n)`;
  const parts: string[] = [];
  if (t.p === 0.5) parts.push('√n');
  else if (t.p === 1) parts.push('n');
  else if (t.p > 1) parts.push(Number.isInteger(t.p) && SUP[String(t.p)] ? `n${SUP[String(t.p)]}` : `n^${t.p}`);
  if (t.l === 1) parts.push('log n');
  else if (t.l > 1) parts.push(`log${SUP[String(t.l)] ?? `^${t.l}`} n`);
  return `O(${parts.length ? parts.join(' ') : '1'})`;
}
