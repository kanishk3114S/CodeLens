import type { Estimate } from './analyzer.js';

/**
 * Reads the analyzer's Big-O strings back into comparable growth classes, so two estimates can be
 * ordered (for the playground's verdicts and version regressions). Only the shapes the analyzer
 * itself prints are understood; anything else is "not comparable", never guessed.
 */
export type GrowthClass = { kind: 'poly'; p: number; l: number } | { kind: 'exp'; base: number };

const SUP: Record<string, number> = { '²': 2, '³': 3 };

export function parseClass(value: string | null | undefined): GrowthClass | null {
  if (!value) return null;
  const m = /^O\((.*)\)$/.exec(value.trim());
  if (!m) return null;
  const body = m[1].trim();
  const exp = /^(\d+)\^n$/.exec(body);
  if (exp) return { kind: 'exp', base: Number(exp[1]) };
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

/** Negative when a grows slower than b, 0 when equal, positive when faster. */
export function compareClasses(a: GrowthClass, b: GrowthClass): number {
  if (a.kind === 'exp' || b.kind === 'exp') {
    const ea = a.kind === 'exp' ? a.base : 0;
    const eb = b.kind === 'exp' ? b.base : 0;
    return Math.sign(ea - eb);
  }
  return a.p !== b.p ? Math.sign(a.p - b.p) : Math.sign(a.l - b.l);
}

export type ClassChange = 'better' | 'worse' | 'same' | 'inconclusive';

export interface EstimateComparison {
  change: ClassChange;
  /** How sure the comparison is: low when either estimate is low confidence. */
  certainty: 'definite' | 'possible' | 'none';
  reason: string;
}

/** Compares two analyzer estimates (target relative to base). Unknown or unparseable estimates are never compared. */
export function compareEstimates(base: Estimate | null | undefined, target: Estimate | null | undefined, what = 'complexity'): EstimateComparison {
  if (!base || !target) return { change: 'inconclusive', certainty: 'none', reason: `No ${what} estimate for one of the two versions.` };
  if (base.confidence === 'inconclusive' || target.confidence === 'inconclusive') {
    return { change: 'inconclusive', certainty: 'none', reason: `The analyzer could not determine the ${what} of one of the two versions.` };
  }
  const a = parseClass(base.value);
  const b = parseClass(target.value);
  if (!a || !b) return { change: 'inconclusive', certainty: 'none', reason: `The two ${what} estimates cannot be ordered.` };
  const c = compareClasses(b, a);
  const low = base.confidence === 'low' || target.confidence === 'low';
  const certainty = low ? 'possible' : 'definite';
  const lowNote = low ? ' One of the estimates has low confidence.' : '';
  if (c === 0) return { change: 'same', certainty, reason: `Both are ${target.value}.${lowNote}` };
  return c < 0
    ? { change: 'better', certainty, reason: `${base.value} → ${target.value}.${lowNote}` }
    : { change: 'worse', certainty, reason: `${base.value} → ${target.value}.${lowNote}` };
}
