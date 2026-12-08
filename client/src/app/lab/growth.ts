/**
 * The theoretical growth curves of the Complexity Visualizer, and the benchmark helpers.
 *
 * The curves are the mathematical functions of the analyzer's Big-O class, nothing measured:
 * f(n) = n^p · (log₂ n)^l, or base^n. Values are kept as log₁₀ so 2^n never overflows. The class is
 * read back from the analyzer's own strings exactly as the server does (services/complexity/classes.ts);
 * anything else is "unknown" and gets no curve.
 *
 * Pure module with type-only imports: the client tests import it directly.
 */

export type GrowthClass = { kind: 'poly'; p: number; l: number } | { kind: 'exp'; base: number };

const SUP: Record<string, number> = { '²': 2, '³': 3 };

export function parseClass(value: string | null | undefined): GrowthClass | null {
  if (!value) return null;
  const m = /^O\((.*)\)$/.exec(value.trim());
  if (!m) return null;
  const body = m[1].trim();
  const exp = /^(\d+)\^n$/.exec(body);
  if (exp) return Number(exp[1]) >= 2 ? { kind: 'exp', base: Number(exp[1]) } : null;
  if (body === '1') return { kind: 'poly', p: 0, l: 0 };
  let p = 0;
  let l = 0;
  let rest = body;
  const nPart = /^(√n|n(?:([²³])|\^(\d+(?:\.\d+)?))?)(?:\s+|$)/.exec(rest);
  if (nPart) {
    if (nPart[1] === '√n') p = 0.5;
    else p = nPart[2] ? SUP[nPart[2]] : nPart[3] ? Number(nPart[3]) : 1;
    rest = rest.slice(nPart[0].length);
  }
  if (rest) {
    const logPart = /^log(?:([²³])|\^(\d+))?\s+n$/.exec(rest);
    if (!logPart) return null;
    l = logPart[1] ? SUP[logPart[1]] : logPart[2] ? Number(logPart[2]) : 1;
  }
  if (!nPart && !l) return null;
  return { kind: 'poly', p, l };
}

const SUPER: Record<number, string> = { 2: '²', 3: '³' };
/** The label the analyzer would print for a class. */
export function classLabel(c: GrowthClass): string {
  if (c.kind === 'exp') return `O(${c.base}^n)`;
  if (c.p === 0 && c.l === 0) return 'O(1)';
  const n = c.p === 0 ? '' : c.p === 0.5 ? '√n' : c.p === 1 ? 'n' : SUPER[c.p] ? `n${SUPER[c.p]}` : `n^${c.p}`;
  const log = c.l === 0 ? '' : c.l === 1 ? 'log n' : SUPER[c.l] ? `log${SUPER[c.l]} n` : `log^${c.l} n`;
  return `O(${[n, log].filter(Boolean).join(' ')})`;
}

export const sameClass = (a: GrowthClass, b: GrowthClass) =>
  a.kind === 'exp' ? b.kind === 'exp' && a.base === b.base : b.kind === 'poly' && a.p === b.p && a.l === b.l;

/** log₁₀ f(n), for n ≥ 2 (so log₂ n ≥ 1 and every term is defined). */
export function log10Growth(c: GrowthClass, n: number): number {
  if (n < 2) throw new RangeError('Growth is plotted from n = 2.');
  if (c.kind === 'exp') return n * Math.log10(c.base);
  return c.p * Math.log10(n) + c.l * Math.log10(Math.log2(n));
}

/** The y-axis stops at 10^18 operations: past that a curve is cut, not squashed. */
export const MAX_LOG10 = 18;
export const N_MIN = 2;
export const N_MAX = 1_000_000;

export interface SeriesPoint { n: number; log10: number }

/** Log-spaced sample points from N_MIN to N_MAX; the curve stops where it leaves the chart. */
export function growthSeries(c: GrowthClass, samples = 64): { points: SeriesPoint[]; cutAt: number | null } {
  const points: SeriesPoint[] = [];
  const a = Math.log10(N_MIN);
  const b = Math.log10(N_MAX);
  let cutAt: number | null = null;
  for (let i = 0; i < samples; i++) {
    const n = i === samples - 1 ? N_MAX : Math.round(10 ** (a + ((b - a) * i) / (samples - 1)));
    if (points.length && points[points.length - 1].n === n) continue;
    const y = log10Growth(c, n);
    if (y > MAX_LOG10) {
      cutAt = n;
      break;
    }
    points.push({ n, log10: y });
  }
  return { points, cutAt };
}

/** The faint reference curves drawn behind the analyzer's class. */
export const REFERENCE_CLASSES: GrowthClass[] = [
  { kind: 'poly', p: 0, l: 0 },
  { kind: 'poly', p: 0, l: 1 },
  { kind: 'poly', p: 1, l: 0 },
  { kind: 'poly', p: 1, l: 1 },
  { kind: 'poly', p: 2, l: 0 },
  { kind: 'exp', base: 2 },
];

/** A readable count for a log₁₀ value: exact below a million, then powers of ten. */
export function formatCount(log10: number): string {
  if (log10 < 6) {
    const v = 10 ** log10;
    return v < 10 ? v.toFixed(v < 2 ? 2 : 1).replace(/\.?0+$/, '') : Math.round(v).toLocaleString('en-US');
  }
  const exp = Math.floor(log10);
  const mant = 10 ** (log10 - exp);
  return `${mant.toFixed(1)} × 10${String(exp).split('').map((d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]).join('')}`;
}

export function formatN(n: number): string {
  return n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1000 ? `${n / 1000}k` : String(n);
}

/* ---------------------------------------------------------------- benchmark helpers */

/**
 * Parses the sizes field ("100, 1000, 5000"): whole numbers, deduplicated and sorted. Returns the
 * problem instead of guessing when something does not parse.
 */
export function parseSizes(text: string, max: number, range: { min: number; max: number }): { sizes: number[]; error: string | null } {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return { sizes: [], error: 'Enter at least one input size.' };
  const sizes: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return { sizes: [], error: `“${part}” is not a whole number.` };
    const n = Number(part);
    if (n < range.min || n > range.max) return { sizes: [], error: `Sizes must be from ${range.min} to ${range.max} (the input contract's range).` };
    sizes.push(n);
  }
  const unique = [...new Set(sizes)].sort((a, b) => a - b);
  if (unique.length > max) return { sizes: [], error: `Choose at most ${max} sizes.` };
  return { sizes: unique, error: null };
}

/** Rounds a chart axis maximum up to a readable step (1, 2 or 5 × 10^k). */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const exp = Math.floor(Math.log10(value));
  const base = 10 ** exp;
  for (const m of [1, 2, 5, 10]) if (m * base >= value) return m * base;
  return 10 * base;
}
